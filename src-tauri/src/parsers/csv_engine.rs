use crate::error::{AppError, ErrorCode};
use crate::io::atomic_write::write_bytes_atomically;
use crate::io::{validate_existing_file, validate_writable_target};
use crate::parsers::{
    build_tabular_page, map_lock_poison_error, CellPatch, FileStamp, TabularCacheState, TabularPage,
};
use std::path::Path;

pub struct CachedCsvDocument {
    pub stamp: FileStamp,
    pub delimiter: u8,
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

pub fn query_csv_page(
    cache_state: &TabularCacheState,
    raw_path: &str,
    delimiter_hint: Option<u8>,
    search_query: &str,
    page_index: usize,
    page_size: usize,
) -> Result<TabularPage, AppError> {
    let valid_path = validate_existing_file(raw_path)?;
    let stamp = FileStamp::from_path(&valid_path, raw_path)?;
    let delimiter = delimiter_hint.unwrap_or_else(|| detect_delimiter(&valid_path));

    let mut guard = cache_state.csv_cache.lock().map_err(|_| map_lock_poison_error())?;
    let is_cache_valid = guard
        .as_ref()
        .is_some_and(|cached| cached.stamp == stamp && cached.delimiter == delimiter);

    if !is_cache_valid {
        *guard = Some(parse_csv_document(&valid_path, stamp, delimiter)?);
    }

    let cached = guard
        .as_ref()
        .ok_or_else(|| AppError::new(ErrorCode::ParseError, "CSV cache missing after parse."))?;
    Ok(build_tabular_page(
        &cached.headers,
        &cached.rows,
        search_query,
        page_index,
        page_size,
    ))
}

pub fn apply_csv_patches(
    cache_state: &TabularCacheState,
    source_path: &str,
    target_path: &str,
    patches: Vec<CellPatch>,
) -> Result<(), AppError> {
    let valid_source = validate_existing_file(source_path)?;
    let _ = validate_writable_target(target_path)?;
    let delimiter = detect_delimiter(&valid_source);
    let stamp = FileStamp::from_path(&valid_source, source_path)?;
    let mut parsed = parse_csv_document(&valid_source, stamp, delimiter)?;

    for patch in patches {
        if patch.row_index == 0 {
            ensure_column_capacity(&mut parsed.headers, patch.col_index + 1);
            parsed.headers[patch.col_index] = patch.value;
            continue;
        }
        let zero_row = patch.row_index - 1;
        while parsed.rows.len() <= zero_row {
            parsed.rows.push(vec![String::new(); parsed.headers.len()]);
        }
        ensure_column_capacity(&mut parsed.rows[zero_row], patch.col_index + 1);
        parsed.rows[zero_row][patch.col_index] = patch.value;
    }

    let serialized_bytes = serialize_csv_document(&parsed.headers, &parsed.rows, delimiter)?;
    write_bytes_atomically(target_path, &serialized_bytes)?;

    let mut guard = cache_state.csv_cache.lock().map_err(|_| map_lock_poison_error())?;
    *guard = None;
    Ok(())
}

fn detect_delimiter(path: &Path) -> u8 {
    let is_tsv = path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("tsv"));
    if is_tsv {
        b'\t'
    } else {
        b','
    }
}

fn ensure_column_capacity(row: &mut Vec<String>, required_len: usize) {
    if row.len() < required_len {
        row.resize(required_len, String::new());
    }
}

fn parse_csv_document(
    path: &Path,
    stamp: FileStamp,
    delimiter: u8,
) -> Result<CachedCsvDocument, AppError> {
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .flexible(true)
        .has_headers(false)
        .from_path(path)
        .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;

    let mut records = reader.records();
    let headers = match records.next() {
        Some(first_result) => first_result
            .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?
            .iter()
            .map(ToOwned::to_owned)
            .collect(),
        None => Vec::new(),
    };

    let mut rows = Vec::new();
    for record_result in records {
        let record = record_result
            .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;
        rows.push(record.iter().map(ToOwned::to_owned).collect());
    }

    Ok(CachedCsvDocument {
        stamp,
        delimiter,
        headers,
        rows,
    })
}

fn serialize_csv_document(
    headers: &[String],
    rows: &[Vec<String>],
    delimiter: u8,
) -> Result<Vec<u8>, AppError> {
    let mut writer = csv::WriterBuilder::new()
        .delimiter(delimiter)
        .flexible(true)
        .from_writer(Vec::new());

    if !headers.is_empty() {
        writer
            .write_record(headers)
            .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;
    }
    for row in rows {
        writer
            .write_record(row)
            .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;
    }
    writer
        .into_inner()
        .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_paginates_searches_and_patches_csv() {
        let dir = tempfile::tempdir().expect("tempdir");
        let csv_path = dir.path().join("metrics.csv");
        std::fs::write(
            &csv_path,
            "name,region,note\n\"Alpha, Inc\",APAC,ready\nBeta,EMEA,pending\nGamma,APAC,done\n",
        )
        .expect("write csv");

        let cache = TabularCacheState::default();
        let path_str = csv_path.to_str().expect("utf8");

        let filtered = query_csv_page(&cache, path_str, None, "APAC", 1, 10).expect("query");
        assert_eq!(filtered.headers, vec!["name", "region", "note"]);
        assert_eq!(filtered.total_rows, 3);
        assert_eq!(filtered.total_matched_rows, 2);
        assert_eq!(filtered.rows[0].row_index, 1);
        assert_eq!(filtered.rows[0].cells[0], "Alpha, Inc");
        assert_eq!(filtered.rows[1].row_index, 3);

        apply_csv_patches(
            &cache,
            path_str,
            path_str,
            vec![CellPatch {
                row_index: 3,
                col_index: 2,
                value: "verified".to_string(),
            }],
        )
        .expect("patch");

        let updated = query_csv_page(&cache, path_str, None, "Gamma", 1, 10).expect("requery");
        assert_eq!(updated.rows[0].cells[2], "verified");
    }
}
