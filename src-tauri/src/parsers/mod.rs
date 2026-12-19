pub mod csv_engine;
pub mod excel_engine;

use crate::error::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::Path;
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

pub const DEFAULT_PAGE_SIZE_ROWS: usize = 200;
pub const MAX_TABULAR_FILE_BYTES: u64 = 100 * 1024 * 1024;
const MAX_CACHED_TABULAR_ENTRIES: usize = 6;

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

pub struct BoundedLruCache<V> {
    capacity: usize,
    entries: VecDeque<(String, V)>,
}

impl<V> BoundedLruCache<V> {
    pub fn new(capacity: usize) -> Self {
        Self {
            capacity: capacity.max(1),
            entries: VecDeque::new(),
        }
    }

    pub fn get_mut(&mut self, key: &str) -> Option<&mut V> {
        let hit_pos = self.entries.iter().position(|(k, _)| k == key)?;
        if hit_pos > 0 {
            if let Some(entry) = self.entries.remove(hit_pos) {
                self.entries.push_front(entry);
            }
        }
        self.entries.front_mut().map(|(_, value)| value)
    }

    pub fn insert(&mut self, key: String, value: V) {
        if let Some(existing_pos) = self.entries.iter().position(|(k, _)| k == &key) {
            self.entries.remove(existing_pos);
        } else if self.entries.len() >= self.capacity {
            self.entries.pop_back();
        }
        self.entries.push_front((key, value));
    }

    pub fn remove(&mut self, key: &str) {
        if let Some(existing_pos) = self.entries.iter().position(|(k, _)| k == key) {
            self.entries.remove(existing_pos);
        }
    }
}

pub struct TabularCacheState {
    pub csv_cache: Mutex<BoundedLruCache<csv_engine::CachedCsvDocument>>,
    pub excel_cache: Mutex<BoundedLruCache<excel_engine::CachedExcelWorkbook>>,
}

impl Default for TabularCacheState {
    fn default() -> Self {
        Self {
            csv_cache: Mutex::new(BoundedLruCache::new(MAX_CACHED_TABULAR_ENTRIES)),
            excel_cache: Mutex::new(BoundedLruCache::new(MAX_CACHED_TABULAR_ENTRIES)),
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

    let (total_matched_rows, safe_page, paged_rows) = if normalized_query.is_empty() {
        let total = all_rows.len();
        let total_pages = total.max(1).div_ceil(clamped_size);
        let page = page_index.clamp(1, total_pages);
        let slice_start = (page - 1) * clamped_size;
        let slice_end = (slice_start + clamped_size).min(total);
        let rows = all_rows[slice_start..slice_end]
            .iter()
            .enumerate()
            .map(|(offset, cells)| TabularRow {
                row_index: slice_start + offset + 1,
                cells: cells.clone(),
            })
            .collect();
        (total, page, rows)
    } else {
        let matched_indices: Vec<usize> = all_rows
            .iter()
            .enumerate()
            .filter_map(|(zero_idx, cells)| {
                let matches = cells
                    .iter()
                    .any(|cell| cell.to_lowercase().contains(&normalized_query));
                matches.then_some(zero_idx)
            })
            .collect();
        let total = matched_indices.len();
        let total_pages = total.max(1).div_ceil(clamped_size);
        let page = page_index.clamp(1, total_pages);
        let slice_start = (page - 1) * clamped_size;
        let slice_end = (slice_start + clamped_size).min(total);
        let rows = matched_indices[slice_start..slice_end]
            .iter()
            .map(|&zero_idx| TabularRow {
                row_index: zero_idx + 1,
                cells: all_rows[zero_idx].clone(),
            })
            .collect();
        (total, page, rows)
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

pub fn ensure_within_tabular_limit(file_size_bytes: u64) -> Result<(), AppError> {
    if file_size_bytes > MAX_TABULAR_FILE_BYTES {
        return Err(AppError::new(
            ErrorCode::TooLarge,
            format!(
                "Tabular file ({:.1} MB) exceeds maximum supported size ({:.0} MB).",
                file_size_bytes as f64 / 1024.0 / 1024.0,
                MAX_TABULAR_FILE_BYTES as f64 / 1024.0 / 1024.0
            ),
        ));
    }
    Ok(())
}

pub fn map_lock_poison_error() -> AppError {
    AppError::new(ErrorCode::IoError, "Internal parser cache lock failed.")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_lru_promotes_hits_and_evicts_oldest() {
        let mut cache = BoundedLruCache::new(2);
        cache.insert("a".to_string(), 1);
        cache.insert("b".to_string(), 2);

        // Accessing "a" promotes it above "b", so inserting "c" must evict "b".
        assert_eq!(cache.get_mut("a").copied(), Some(1));
        cache.insert("c".to_string(), 3);

        assert_eq!(cache.get_mut("a").copied(), Some(1));
        assert_eq!(cache.get_mut("b").copied(), None);
        assert_eq!(cache.get_mut("c").copied(), Some(3));

        cache.remove("a");
        assert_eq!(cache.get_mut("a").copied(), None);
    }

    #[test]
    fn builds_tabular_pages_for_unfiltered_and_filtered_queries() {
        let headers = vec!["id".to_string(), "tag".to_string()];
        let rows: Vec<Vec<String>> = (1..=6)
            .map(|idx| {
                vec![
                    idx.to_string(),
                    if idx % 2 == 0 {
                        "even".to_string()
                    } else {
                        "odd".to_string()
                    },
                ]
            })
            .collect();

        let page2 = build_tabular_page(&headers, &rows, "", 2, 2);
        assert_eq!(page2.total_matched_rows, 6);
        assert_eq!(page2.rows.len(), 2);
        assert_eq!(page2.rows[0].row_index, 3);
        assert_eq!(page2.rows[1].row_index, 4);

        let filtered = build_tabular_page(&headers, &rows, "even", 2, 2);
        assert_eq!(filtered.total_matched_rows, 3);
        assert_eq!(filtered.rows.len(), 1);
        assert_eq!(filtered.rows[0].row_index, 6);
    }
}
