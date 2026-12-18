pub mod csv_engine;
pub mod docx_patcher;
pub mod excel_engine;

use crate::error::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

pub const DEFAULT_PAGE_SIZE_ROWS: usize = 200;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabularRow {
    pub row_index: usize,
    pub cells: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabularPage {
    pub headers: Vec<String>,
    pub rows: Vec<TabularRow>,
    pub page_index: usize,
    pub page_size: usize,
    pub total_rows: usize,
    pub total_matched_rows: usize,
    pub total_columns: usize,
    pub sheet_start_row: usize,
    pub sheet_start_col: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CellPatch {
    pub row_index: usize,
    pub col_index: usize,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExcelSheetSummary {
    pub sheet_names: Vec<String>,
    pub active_sheet: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileStamp {
    pub file_path: String,
    pub file_size_bytes: u64,
    pub modified_nanos: u128,
}

impl FileStamp {
    pub fn from_path(path: &Path, raw_path: &str) -> Result<Self, AppError> {
        let metadata = std::fs::metadata(path).map_err(AppError::from_io)?;
        let modified_nanos = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|dur| dur.as_nanos())
            .unwrap_or(0);
        Ok(Self {
            file_path: raw_path.to_string(),
            file_size_bytes: metadata.len(),
            modified_nanos,
        })
    }
}

pub struct TabularCacheState {
    pub csv_cache: Mutex<Option<csv_engine::CachedCsvDocument>>,
    pub excel_cache: Mutex<Option<excel_engine::CachedExcelWorkbook>>,
}

impl Default for TabularCacheState {
    fn default() -> Self {
        Self {
            csv_cache: Mutex::new(None),
            excel_cache: Mutex::new(None),
        }
    }
}

pub fn build_tabular_page(
    headers: &[String],
    all_rows: &[Vec<String>],
    search_query: &str,
    page_index: usize,
    page_size: usize,
) -> TabularPage {
    let clamped_size = page_size.max(1);
    let normalized_query = search_query.trim().to_lowercase();

    let matched_rows: Vec<TabularRow> = all_rows
        .iter()
        .enumerate()
        .filter(|(_, cells)| {
            if normalized_query.is_empty() {
                return true;
            }
            cells
                .iter()
                .any(|cell| cell.to_lowercase().contains(&normalized_query))
        })
        .map(|(zero_idx, cells)| TabularRow {
            row_index: zero_idx + 1,
            cells: cells.clone(),
        })
        .collect();

    let total_matched_rows = matched_rows.len();
    let total_pages = (total_matched_rows.max(1)).div_ceil(clamped_size);
    let safe_page = page_index.clamp(1, total_pages);
    let slice_start = (safe_page - 1) * clamped_size;
    let slice_end = (slice_start + clamped_size).min(total_matched_rows);

    let paged_rows = if slice_start < slice_end {
        matched_rows[slice_start..slice_end].to_vec()
    } else {
        Vec::new()
    };

    TabularPage {
        headers: headers.to_vec(),
        rows: paged_rows,
        page_index: safe_page,
        page_size: clamped_size,
        total_rows: all_rows.len(),
        total_matched_rows,
        total_columns: headers.len(),
        sheet_start_row: 1,
        sheet_start_col: 1,
    }
}

pub fn map_lock_poison_error() -> AppError {
    AppError::new(ErrorCode::IoError, "Internal parser cache lock failed.")
}
