use crate::error::{AppError, ErrorCode};
use crate::io::atomic_write::write_bytes_atomically;
use crate::io::validate_existing_file;
use crate::parsers::{
    build_tabular_page, map_lock_poison_error, ExcelSheetSummary, FileStamp, TabularCacheState,
    TabularPage,
};
use calamine::{open_workbook_auto, Data as ExcelCell, Reader, Sheets};
use serde::Deserialize;
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Cursor};
use std::path::Path;

pub struct CachedSheetTable {
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
    pub start_row: usize,
    pub start_col: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct XlsxCellEdit {
    pub sheet_name: String,
    pub row: u32,
    pub col: u32,
    pub value: String,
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

    let mut guard = cache_state
        .excel_cache
        .lock()
        .map_err(|_| map_lock_poison_error())?;

    let is_cache_valid = guard.as_ref().is_some_and(|cached| cached.stamp == stamp);
    if !is_cache_valid {
        let workbook = open_excel_workbook(&valid_path)?;
        let sheet_names = workbook.sheet_names();
        *guard = Some(CachedExcelWorkbook {
            stamp,
            sheet_names,
            sheets: HashMap::new(),
        });
    }

    let cached = guard
        .as_ref()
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

    let mut guard = cache_state
        .excel_cache
        .lock()
        .map_err(|_| map_lock_poison_error())?;

    let is_cache_valid = guard.as_ref().is_some_and(|cached| cached.stamp == stamp);
    if !is_cache_valid {
        let workbook = open_excel_workbook(&valid_path)?;
        let sheet_names = workbook.sheet_names();
        *guard = Some(CachedExcelWorkbook {
            stamp,
            sheet_names,
            sheets: HashMap::new(),
        });
    }

    let cached = guard
        .as_mut()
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

pub fn patch_xlsx_cells(
    cache_state: &TabularCacheState,
    source_path: &str,
    target_path: Option<&str>,
    edits: Vec<XlsxCellEdit>,
) -> Result<(), AppError> {
    let valid_source = validate_existing_file(source_path)?;
    let lower_ext = valid_source
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_default();

    if lower_ext != "xlsx" && lower_ext != "xlsm" {
        return Err(AppError::new(
            ErrorCode::ParseError,
            "Only .xlsx and .xlsm workbooks support lossless in-place cell patching.",
        ));
    }

    let mut workbook = umya_spreadsheet::reader::xlsx::read(&valid_source)
        .map_err(|err| AppError::new(ErrorCode::ParseError, format!("Failed to read workbook: {err}")))?;

    for edit in edits {
        if edit.row == 0 || edit.col == 0 {
            return Err(AppError::new(
                ErrorCode::ParseError,
                "Excel cell coordinates must be 1-based.",
            ));
        }
        let sheet = workbook.get_sheet_by_name_mut(&edit.sheet_name).ok_or_else(|| {
            AppError::new(
                ErrorCode::ParseError,
                format!("Sheet '{}' not found in workbook.", edit.sheet_name),
            )
        })?;
        let cell = sheet.get_cell_mut((edit.col, edit.row));
        apply_cell_edit_value(cell, &edit.value);
    }

    let mut cursor = Cursor::new(Vec::new());
    umya_spreadsheet::writer::xlsx::write_writer(&workbook, &mut cursor).map_err(|err| {
        AppError::new(ErrorCode::IoError, format!("Failed to serialize workbook: {err}"))
    })?;

    let dest_path = target_path.unwrap_or(source_path);
    write_bytes_atomically(dest_path, &cursor.into_inner())?;

    let mut guard = cache_state
        .excel_cache
        .lock()
        .map_err(|_| map_lock_poison_error())?;
    *guard = None;

    Ok(())
}

fn apply_cell_edit_value(cell: &mut umya_spreadsheet::Cell, raw_value: &str) {
    if let Some(formula_body) = raw_value.strip_prefix('=') {
        cell.set_formula(formula_body);
        return;
    }

    cell.set_formula("");
    if raw_value.is_empty() {
        cell.set_value("");
        return;
    }

    if is_plain_numeric_literal(raw_value) {
        if let Ok(parsed) = raw_value.parse::<f64>() {
            if parsed.is_finite() {
                cell.set_value_number(parsed);
                return;
            }
        }
    }

    cell.set_value(raw_value);
}

fn is_plain_numeric_literal(candidate: &str) -> bool {
    let trimmed = candidate.trim();
    if trimmed != candidate || trimmed.is_empty() {
        return false;
    }
    let unsigned = trimmed.strip_prefix('-').unwrap_or(trimmed);
    if unsigned.starts_with('0') && unsigned.len() > 1 && !unsigned.starts_with("0.") {
        return false;
    }
    true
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patch_xlsx_cells_preserves_styles_and_untouched_formulas() {
        let dir = tempfile::tempdir().expect("tempdir");
        let xlsx_path = dir.path().join("budget.xlsx");
        let path_str = xlsx_path.to_str().expect("utf8");

        let mut book = umya_spreadsheet::new_file();
        let sheet = book.get_sheet_by_name_mut("Sheet1").expect("Sheet1");
        sheet.get_cell_mut((1, 1)).set_value("Metric");
        sheet.get_cell_mut((2, 1)).set_value("Value");
        sheet.get_cell_mut((1, 2)).set_value("Revenue");
        {
            let styled_cell = sheet.get_cell_mut((2, 2));
            styled_cell.set_value_number(10.0);
            styled_cell.get_style_mut().get_font_mut().set_bold(true);
            styled_cell
                .get_style_mut()
                .set_background_color("FFFF00");
        }
        sheet.get_cell_mut((2, 3)).set_value_number(5.0);
        sheet.get_cell_mut((2, 4)).set_formula("SUM(B2:B3)");
        umya_spreadsheet::writer::xlsx::write(&book, &xlsx_path).expect("write xlsx");

        let cache = TabularCacheState::default();
        patch_xlsx_cells(
            &cache,
            path_str,
            None,
            vec![XlsxCellEdit {
                sheet_name: "Sheet1".to_string(),
                row: 2,
                col: 2,
                value: "42".to_string(),
            }],
        )
        .expect("patch xlsx");

        let reloaded = umya_spreadsheet::reader::xlsx::read(&xlsx_path).expect("reload xlsx");
        let reloaded_sheet = reloaded.get_sheet_by_name("Sheet1").expect("Sheet1");
        let b2 = reloaded_sheet.get_cell((2, 2)).expect("B2");
        assert_eq!(b2.get_value(), "42");
        assert_eq!(b2.get_style().get_font().expect("font").get_bold(), &true);
        assert_eq!(
            b2.get_style()
                .get_background_color()
                .expect("bg")
                .get_argb(),
            "FFFF00"
        );
        let b4 = reloaded_sheet.get_cell((2, 4)).expect("B4");
        assert_eq!(b4.get_formula(), "SUM(B2:B3)");

        let page = query_excel_page(&cache, path_str, "Sheet1", "", 1, 50).expect("query page");
        assert_eq!(page.rows[0].cells[1], "42");
    }
}
