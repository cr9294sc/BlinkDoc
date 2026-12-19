use crate::error::{AppError, ErrorCode};
use crate::io::validate_existing_file;
use crate::parsers::{
    build_tabular_page, ensure_within_tabular_limit, map_lock_poison_error, ExcelSheetSummary,
    FileStamp, TabularCacheState, TabularPage,
};
use calamine::{open_workbook_auto, Data as ExcelCell, Reader, Sheets};
use std::collections::HashMap;
use std::fs::File;
use std::io::BufReader;
use std::path::Path;

pub struct CachedSheetTable {
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
    pub start_row: usize,
    pub start_col: usize,
}

pub struct CachedExcelWorkbook {
    pub stamp: FileStamp,
    pub sheet_names: Vec<String>,
    pub sheets: HashMap<String, CachedSheetTable>,
}

pub fn list_excel_sheets(
    cache_state: &TabularCacheState,
    raw_path: &str,
) -> Result<ExcelSheetSummary, AppError> {
    let valid_path = validate_existing_file(raw_path)?;
    let stamp = FileStamp::from_path(&valid_path, raw_path)?;
    ensure_within_tabular_limit(stamp.file_size_bytes)?;

    let mut guard = cache_state
        .excel_cache
        .lock()
        .map_err(|_| map_lock_poison_error())?;

    let is_cache_valid = guard.get_mut(raw_path).is_some_and(|cached| cached.stamp == stamp);
    if !is_cache_valid {
        let mut workbook = open_excel_workbook(&valid_path)?;
        let sheet_names = workbook.sheet_names();
        let mut sheets = HashMap::new();
        // Preload the first sheet from the already-open workbook so the immediate page query hits cache.
        if let Some(first_sheet_name) = sheet_names.first() {
            if let Ok(first_table) = read_sheet_table(&mut workbook, first_sheet_name) {
                sheets.insert(first_sheet_name.clone(), first_table);
            }
        }
        guard.insert(
            raw_path.to_string(),
            CachedExcelWorkbook {
                stamp,
                sheet_names,
                sheets,
            },
        );
    }

    let cached = guard
        .get_mut(raw_path)
        .ok_or_else(|| AppError::new(ErrorCode::ParseError, "Workbook cache unavailable."))?;
    let active_sheet = cached.sheet_names.first().cloned().unwrap_or_default();

    Ok(ExcelSheetSummary {
        sheet_names: cached.sheet_names.clone(),
        active_sheet,
    })
}

pub fn query_excel_page(
    cache_state: &TabularCacheState,
    raw_path: &str,
    sheet_name: &str,
    search_query: &str,
    page_index: usize,
    page_size: usize,
) -> Result<TabularPage, AppError> {
    let valid_path = validate_existing_file(raw_path)?;
    let stamp = FileStamp::from_path(&valid_path, raw_path)?;
    ensure_within_tabular_limit(stamp.file_size_bytes)?;

    let mut guard = cache_state
        .excel_cache
        .lock()
        .map_err(|_| map_lock_poison_error())?;

    let is_cache_valid = guard.get_mut(raw_path).is_some_and(|cached| cached.stamp == stamp);
    if !is_cache_valid {
        let workbook = open_excel_workbook(&valid_path)?;
        let sheet_names = workbook.sheet_names();
        guard.insert(
            raw_path.to_string(),
            CachedExcelWorkbook {
                stamp,
                sheet_names,
                sheets: HashMap::new(),
            },
        );
    }

    let cached = guard
        .get_mut(raw_path)
        .ok_or_else(|| AppError::new(ErrorCode::ParseError, "Workbook cache unavailable."))?;

    let target_sheet = if sheet_name.is_empty() {
        cached.sheet_names.first().cloned().unwrap_or_default()
    } else {
        sheet_name.to_string()
    };

    if target_sheet.is_empty() {
        return Ok(build_tabular_page(&[], &[], search_query, page_index, page_size));
    }

    if !cached.sheets.contains_key(&target_sheet) {
        let mut workbook = open_excel_workbook(&valid_path)?;
        let parsed_sheet = read_sheet_table(&mut workbook, &target_sheet)?;
        cached.sheets.insert(target_sheet.clone(), parsed_sheet);
    }

    let sheet_table = cached
        .sheets
        .get(&target_sheet)
        .ok_or_else(|| AppError::new(ErrorCode::ParseError, "Sheet not found in workbook."))?;

    let mut page = build_tabular_page(
        &sheet_table.headers,
        &sheet_table.rows,
        search_query,
        page_index,
        page_size,
    );
    page.sheet_start_row = sheet_table.start_row;
    page.sheet_start_col = sheet_table.start_col;
    Ok(page)
}

fn open_excel_workbook(path: &Path) -> Result<Sheets<BufReader<File>>, AppError> {
    open_workbook_auto(path).map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))
}

fn read_sheet_table(
    workbook: &mut Sheets<BufReader<File>>,
    sheet_name: &str,
) -> Result<CachedSheetTable, AppError> {
    let range = workbook
        .worksheet_range(sheet_name)
        .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;

    let (start_row_zero, start_col_zero) = range.start().unwrap_or((0, 0));
    let mut row_iter = range.rows();
    let headers: Vec<String> = match row_iter.next() {
        Some(first_row) => first_row.iter().map(format_excel_cell).collect(),
        None => Vec::new(),
    };

    let mut rows = Vec::new();
    for raw_row in row_iter {
        rows.push(raw_row.iter().map(format_excel_cell).collect());
    }

    Ok(CachedSheetTable {
        headers,
        rows,
        start_row: start_row_zero as usize + 1,
        start_col: start_col_zero as usize + 1,
    })
}

fn format_excel_cell(cell: &ExcelCell) -> String {
    match cell {
        ExcelCell::Empty => String::new(),
        ExcelCell::String(text) => text.clone(),
        ExcelCell::Int(num) => num.to_string(),
        ExcelCell::Float(num) => {
            if num.fract() == 0.0 && num.abs() < 1e15 {
                format!("{num:.0}")
            } else {
                num.to_string()
            }
        }
        ExcelCell::Bool(flag) => flag.to_string(),
        ExcelCell::DateTime(dt) => dt.to_string(),
        ExcelCell::DateTimeIso(iso) => iso.clone(),
        ExcelCell::DurationIso(iso) => iso.clone(),
        ExcelCell::Error(err) => format!("#{err:?}"),
    }
}
