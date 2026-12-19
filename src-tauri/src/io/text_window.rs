use crate::error::{AppError, ErrorCode};
use crate::io::encoding::decode_text_bytes;
use crate::io::probe::has_binary_bytes;
use crate::io::{validate_existing_file, MAX_FULL_TEXT_BYTES};
use serde::Serialize;
use std::fs::File;
use std::io::{BufRead, BufReader};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextWindow {
    pub start_line: usize,
    pub total_lines: usize,
    pub lines: Vec<String>,
    pub has_more: bool,
}

pub fn read_text_document(raw_path: &str) -> Result<String, AppError> {
    let valid_path = validate_existing_file(raw_path)?;
    let metadata = std::fs::metadata(&valid_path).map_err(AppError::from_io)?;
    let file_size_bytes = metadata.len();

    if file_size_bytes > MAX_FULL_TEXT_BYTES {
        return Err(AppError::new(
            ErrorCode::TooLarge,
            format!(
                "File ({:.1} MB) exceeds direct edit limit ({:.0} MB). Opened in windowed read-only mode.",
                file_size_bytes as f64 / 1024.0 / 1024.0,
                MAX_FULL_TEXT_BYTES as f64 / 1024.0 / 1024.0
            ),
        ));
    }

    let bytes = std::fs::read(&valid_path).map_err(AppError::from_io)?;
    if has_binary_bytes(&bytes) {
        return Err(AppError::new(
            ErrorCode::BinaryFile,
            "This appears to be a binary file and cannot be opened as text.",
        ));
    }

    Ok(decode_text_bytes(&bytes).text)
}

pub fn read_text_window(
    raw_path: &str,
    start_line: usize,
    line_count: usize,
) -> Result<TextWindow, AppError> {
    let valid_path = validate_existing_file(raw_path)?;
    let file = File::open(&valid_path).map_err(AppError::from_io)?;
    let mut reader = BufReader::new(file);

    let clamped_count = line_count.max(1);
    let end_line = start_line.saturating_add(clamped_count);
    let mut collected_lines = Vec::with_capacity(clamped_count.min(2048));
    let mut current_line = 0usize;
    let mut raw_buf = Vec::new();
    let mut reached_eof = false;

    while current_line < end_line {
        raw_buf.clear();
        let bytes_read = reader.read_until(b'\n', &mut raw_buf).map_err(AppError::from_io)?;
        if bytes_read == 0 {
            reached_eof = true;
            break;
        }
        if current_line >= start_line {
            let trimmed = trim_line_endings(&raw_buf);
            collected_lines.push(String::from_utf8_lossy(trimmed).into_owned());
        }
        current_line += 1;
    }

    let has_more = if reached_eof {
        false
    } else {
        reader
            .fill_buf()
            .map_err(AppError::from_io)
            .map(|buf| !buf.is_empty())?
    };

    Ok(TextWindow {
        start_line,
        total_lines: current_line,
        lines: collected_lines,
        has_more,
    })
}

fn trim_line_endings(bytes: &[u8]) -> &[u8] {
    let mut end = bytes.len();
    if end > 0 && bytes[end - 1] == b'\n' {
        end -= 1;
    }
    if end > 0 && bytes[end - 1] == b'\r' {
        end -= 1;
    }
    &bytes[..end]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn reads_paginated_text_window() {
        let dir = tempfile::tempdir().expect("tempdir");
        let file_path = dir.path().join("window.log");
        let mut file = File::create(&file_path).expect("create log");
        for idx in 1..=10 {
            writeln!(file, "entry-{idx}").expect("write line");
        }

        let path_str = file_path.to_str().expect("utf8");
        let window = read_text_window(path_str, 2, 3).expect("read window");
        assert_eq!(window.start_line, 2);
        assert_eq!(window.total_lines, 5);
        assert_eq!(window.lines, vec!["entry-3", "entry-4", "entry-5"]);
        assert!(window.has_more);

        let tail = read_text_window(path_str, 8, 5).expect("read tail");
        assert_eq!(tail.lines, vec!["entry-9", "entry-10"]);
        assert!(!tail.has_more);
    }
}
