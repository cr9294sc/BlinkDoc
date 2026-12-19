use crate::error::{AppError, ErrorCode};
use crate::io::atomic_write::write_bytes_atomically;
use crate::io::encoding::{decode_text_bytes, encode_text_bytes, ENCODING_UTF8};
use crate::io::{validate_existing_file, validate_writable_target};
use crate::parsers::{
    build_tabular_page, ensure_within_tabular_limit, map_lock_poison_error, CellPatch, FileStamp,
    TabularCacheState, TabularPage,
};
use std::path::Path;

const CANDIDATE_DELIMITERS: &[u8] = &[b',', b';', b'\t', b'|'];

pub struct CachedCsvDocument {
    pub stamp: FileStamp,
    pub delimiter: u8,
    pub encoding: String,
    pub is_heuristic: bool,
    pub line_ending: &'static str,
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
    ensure_within_tabular_limit(stamp.file_size_bytes)?;

    let mut guard = cache_state.csv_cache.lock().map_err(|_| map_lock_poison_error())?;
    let is_cache_valid = guard.get_mut(raw_path).is_some_and(|cached| {
        cached.stamp == stamp && delimiter_hint.map_or(true, |hint| cached.delimiter == hint)
    });

    if !is_cache_valid {
        let parsed = parse_csv_document(&valid_path, stamp, delimiter_hint)?;
        guard.insert(raw_path.to_string(), parsed);
    }

    let cached = guard
        .get_mut(raw_path)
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
    let stamp = FileStamp::from_path(&valid_source, source_path)?;
    let mut parsed = parse_csv_document(&valid_source, stamp, None)?;

    let is_in_place = is_same_target_path(&valid_source, Path::new(target_path));
    if is_in_place && parsed.is_heuristic {
        return Err(AppError::new(
            ErrorCode::PermissionDenied,
            "Legacy heuristic encodings are read-only. Use Save As to write UTF-8.",
        ));
    }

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

    let output_delimiter =
        resolve_output_delimiter(&valid_source, Path::new(target_path), parsed.delimiter);
    let csv_text = serialize_csv_document(&parsed.headers, &parsed.rows, output_delimiter)?;
    let output_encoding = if is_in_place {
        parsed.encoding.as_str()
    } else {
        ENCODING_UTF8
    };
    let encoded_bytes = encode_text_bytes(&csv_text, output_encoding, Some(parsed.line_ending))?;
    write_bytes_atomically(target_path, &encoded_bytes)?;

    let mut guard = cache_state.csv_cache.lock().map_err(|_| map_lock_poison_error())?;
    guard.remove(source_path);
    guard.remove(target_path);
    Ok(())
}

fn has_extension(path: &Path, expected_ext: &str) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case(expected_ext))
}

fn is_same_target_path(source_path: &Path, target_path: &Path) -> bool {
    if source_path == target_path {
        return true;
    }
    match (
        std::fs::canonicalize(source_path),
        std::fs::canonicalize(target_path),
    ) {
        (Ok(canon_source), Ok(canon_target)) => canon_source == canon_target,
        _ => false,
    }
}

fn sniff_delimiter(path: &Path, decoded_text: &str) -> u8 {
    if has_extension(path, "tsv") {
        return b'\t';
    }

    let Some(sample_line) = decoded_text.lines().find(|line| !line.trim().is_empty()) else {
        return b',';
    };

    let mut counts = [0usize; CANDIDATE_DELIMITERS.len()];
    let mut is_quoted = false;
    let bytes = sample_line.as_bytes();
    let mut idx = 0usize;

    while idx < bytes.len() {
        let byte = bytes[idx];
        if byte == b'"' {
            if is_quoted && idx + 1 < bytes.len() && bytes[idx + 1] == b'"' {
                idx += 2;
                continue;
            }
            is_quoted = !is_quoted;
            idx += 1;
            continue;
        }
        if !is_quoted {
            if let Some(candidate_idx) = CANDIDATE_DELIMITERS.iter().position(|&cand| cand == byte)
            {
                counts[candidate_idx] += 1;
            }
        }
        idx += 1;
    }

    let mut best_delimiter = b',';
    let mut best_count = 0usize;
    for (candidate_idx, &candidate) in CANDIDATE_DELIMITERS.iter().enumerate() {
        if counts[candidate_idx] > best_count {
            best_count = counts[candidate_idx];
            best_delimiter = candidate;
        }
    }

    best_delimiter
}

fn resolve_output_delimiter(source_path: &Path, target_path: &Path, source_delimiter: u8) -> u8 {
    if has_extension(target_path, "tsv") {
        return b'\t';
    }
    if has_extension(source_path, "tsv") && has_extension(target_path, "csv") {
        return b',';
    }
    source_delimiter
}

fn ensure_column_capacity(row: &mut Vec<String>, required_len: usize) {
    if row.len() < required_len {
        row.resize(required_len, String::new());
    }
}

fn parse_csv_document(
    path: &Path,
    stamp: FileStamp,
    delimiter_hint: Option<u8>,
) -> Result<CachedCsvDocument, AppError> {
    let raw_bytes = std::fs::read(path).map_err(AppError::from_io)?;
    let decoded = decode_text_bytes(&raw_bytes);
    let delimiter = delimiter_hint.unwrap_or_else(|| sniff_delimiter(path, &decoded.text));

    let mut reader = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .flexible(true)
        .has_headers(false)
        .from_reader(decoded.text.as_bytes());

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
        encoding: decoded.encoding,
        is_heuristic: decoded.is_heuristic,
        line_ending: decoded.line_ending,
        headers,
        rows,
    })
}

fn serialize_csv_document(
    headers: &[String],
    rows: &[Vec<String>],
    delimiter: u8,
) -> Result<String, AppError> {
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
    let raw_utf8 = writer
        .into_inner()
        .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
    String::from_utf8(raw_utf8).map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))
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

    #[test]
    fn preserves_utf8_bom_and_crlf_on_in_place_patch() {
        let dir = tempfile::tempdir().expect("tempdir");
        let csv_path = dir.path().join("bom.csv");
        let mut raw = vec![0xEF, 0xBB, 0xBF];
        raw.extend_from_slice("名称,状态\r\n方案A,草稿\r\n方案B,完成\r\n".as_bytes());
        std::fs::write(&csv_path, &raw).expect("write bom csv");

        let cache = TabularCacheState::default();
        let path_str = csv_path.to_str().expect("utf8");
        apply_csv_patches(
            &cache,
            path_str,
            path_str,
            vec![CellPatch {
                row_index: 1,
                col_index: 1,
                value: "已审核".to_string(),
            }],
        )
        .expect("patch bom csv");

        let saved = std::fs::read(&csv_path).expect("read saved");
        assert!(saved.starts_with(&[0xEF, 0xBB, 0xBF]));
        let saved_text = std::str::from_utf8(&saved[3..]).expect("utf8");
        assert!(saved_text.contains("\r\n"));
        assert!(saved_text.contains("方案A,已审核\r\n"));
    }

    #[test]
    fn sniffs_and_preserves_semicolon_delimiter() {
        let dir = tempfile::tempdir().expect("tempdir");
        let csv_path = dir.path().join("euro.csv");
        std::fs::write(&csv_path, "name;city;status\nAlice;Berlin;open\n").expect("write");

        let cache = TabularCacheState::default();
        let path_str = csv_path.to_str().expect("utf8");
        let page = query_csv_page(&cache, path_str, None, "", 1, 10).expect("query");
        assert_eq!(page.headers, vec!["name", "city", "status"]);
        assert_eq!(page.rows[0].cells, vec!["Alice", "Berlin", "open"]);

        apply_csv_patches(
            &cache,
            path_str,
            path_str,
            vec![CellPatch {
                row_index: 1,
                col_index: 2,
                value: "closed".to_string(),
            }],
        )
        .expect("patch semicolon");

        let saved = std::fs::read_to_string(&csv_path).expect("read");
        assert!(saved.contains("Alice;Berlin;closed"));
    }

    #[test]
    fn blocks_in_place_gbk_patch_but_allows_save_as_utf8() {
        let dir = tempfile::tempdir().expect("tempdir");
        let gbk_path = dir.path().join("legacy_gbk.csv");
        let target_path = dir.path().join("converted_utf8.csv");
        let (encoded, _, had_errors) =
            encoding_rs::GBK.encode("姓名,城市,备注\r\n张三,北京,这是中文测试数据\r\n");
        assert!(!had_errors);
        std::fs::write(&gbk_path, &encoded).expect("write gbk");

        let cache = TabularCacheState::default();
        let gbk_str = gbk_path.to_str().expect("utf8");
        let target_str = target_path.to_str().expect("utf8");

        let page = query_csv_page(&cache, gbk_str, None, "", 1, 10).expect("query gbk");
        assert!(page.rows[0].cells[2].contains("中文"));

        let err = apply_csv_patches(
            &cache,
            gbk_str,
            gbk_str,
            vec![CellPatch {
                row_index: 1,
                col_index: 1,
                value: "上海".to_string(),
            }],
        )
        .expect_err("must reject in-place GBK overwrite");
        assert_eq!(err.code, ErrorCode::PermissionDenied);

        apply_csv_patches(
            &cache,
            gbk_str,
            target_str,
            vec![CellPatch {
                row_index: 1,
                col_index: 1,
                value: "上海".to_string(),
            }],
        )
        .expect("save as utf8");

        let converted = std::fs::read_to_string(&target_path).expect("read utf8");
        assert!(converted.contains("张三,上海,这是中文测试数据\r\n"));
    }

    #[test]
    fn switches_delimiter_when_saving_tsv_as_csv() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tsv_path = dir.path().join("data.tsv");
        let csv_target = dir.path().join("data.csv");
        std::fs::write(&tsv_path, "col1\tcol2\nv1\tv2\n").expect("write tsv");

        let cache = TabularCacheState::default();
        apply_csv_patches(
            &cache,
            tsv_path.to_str().expect("utf8"),
            csv_target.to_str().expect("utf8"),
            vec![CellPatch {
                row_index: 1,
                col_index: 1,
                value: "v2_updated".to_string(),
            }],
        )
        .expect("convert tsv to csv");

        let saved = std::fs::read_to_string(&csv_target).expect("read csv");
        assert_eq!(saved, "col1,col2\nv1,v2_updated\n");
    }
}
