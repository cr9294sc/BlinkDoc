use crate::error::{AppError, ErrorCode};
use crate::io::atomic_write::{write_bytes_atomically, write_text_atomically};
use crate::io::probe::{get_file_modified_ms, probe_file_path, FileProbe};
use crate::io::text_window::{read_text_document, read_text_window, TextWindow};
use crate::io::{validate_existing_file, MAX_BINARY_FILE_BYTES};
use crate::parsers::docx_patcher::{patch_docx_paragraphs as apply_docx_patch, DocxParagraphEdit};

#[tauri::command]
pub async fn probe_file(path: String) -> Result<FileProbe, AppError> {
    run_blocking(move || probe_file_path(&path)).await
}

#[tauri::command]
pub async fn get_file_mtime(path: String) -> Result<u64, AppError> {
    run_blocking(move || get_file_modified_ms(&path)).await
}

#[tauri::command]
pub async fn patch_docx_paragraphs(
    source_path: String,
    target_path: Option<String>,
    edits: Vec<DocxParagraphEdit>,
) -> Result<(), AppError> {
    run_blocking(move || apply_docx_patch(&source_path, target_path.as_deref(), edits)).await
}

#[tauri::command]
pub async fn read_text_file(path: String) -> Result<String, AppError> {
    run_blocking(move || read_text_document(&path)).await
}

#[tauri::command]
pub async fn read_text_file_window(
    path: String,
    start_line: usize,
    line_count: usize,
) -> Result<TextWindow, AppError> {
    run_blocking(move || read_text_window(&path, start_line, line_count)).await
}

#[tauri::command]
pub async fn read_binary_file(path: String) -> Result<tauri::ipc::Response, AppError> {
    let bytes = run_blocking(move || {
        let valid_path = validate_existing_file(&path)?;
        let metadata = std::fs::metadata(&valid_path).map_err(AppError::from_io)?;
        let file_size_bytes = metadata.len();

        if file_size_bytes > MAX_BINARY_FILE_BYTES {
            return Err(AppError::new(
                ErrorCode::TooLarge,
                format!(
                    "File is too large ({:.1} MB). Maximum supported size is {:.0} MB.",
                    file_size_bytes as f64 / 1024.0 / 1024.0,
                    MAX_BINARY_FILE_BYTES as f64 / 1024.0 / 1024.0
                ),
            ));
        }

        std::fs::read(&valid_path).map_err(AppError::from_io)
    })
    .await?;

    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn save_text_file(path: String, content: String) -> Result<(), AppError> {
    run_blocking(move || write_text_atomically(&path, &content)).await
}

#[tauri::command]
pub async fn save_binary_file(request: tauri::ipc::Request<'_>) -> Result<(), AppError> {
    let encoded_path = request
        .headers()
        .get("x-file-path")
        .and_then(|header| header.to_str().ok())
        .ok_or_else(|| AppError::new(ErrorCode::InvalidPath, "Missing x-file-path header."))?;

    let target_path = decode_percent_utf8(encoded_path)?;

    let raw_bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        tauri::ipc::InvokeBody::Json(_) => {
            return Err(AppError::new(
                ErrorCode::InvalidPath,
                "Expected raw binary payload.",
            ));
        }
    };

    run_blocking(move || write_bytes_atomically(&target_path, &raw_bytes)).await
}

async fn run_blocking<T, F>(task: F) -> Result<T, AppError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, AppError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?
}

fn decode_percent_utf8(encoded: &str) -> Result<String, AppError> {
    let mut decoded_bytes = Vec::with_capacity(encoded.len());
    let raw = encoded.as_bytes();
    let mut idx = 0;

    while idx < raw.len() {
        if raw[idx] == b'%' {
            if idx + 2 >= raw.len() {
                return Err(AppError::new(
                    ErrorCode::InvalidPath,
                    "Malformed percent-encoded file path.",
                ));
            }
            let hex_slice = std::str::from_utf8(&raw[idx + 1..idx + 3])
                .map_err(|_| AppError::new(ErrorCode::InvalidPath, "Invalid path encoding."))?;
            let byte = u8::from_str_radix(hex_slice, 16)
                .map_err(|_| AppError::new(ErrorCode::InvalidPath, "Invalid hex escape in path."))?;
            decoded_bytes.push(byte);
            idx += 3;
        } else {
            decoded_bytes.push(raw[idx]);
            idx += 1;
        }
    }

    String::from_utf8(decoded_bytes)
        .map_err(|_| AppError::new(ErrorCode::InvalidPath, "File path is not valid UTF-8."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf8_and_space_file_paths() {
        let encoded = "C%3A%5CUsers%5C%E6%96%87%E6%A1%A3%202026%5Ctest.xlsx";
        let decoded = decode_percent_utf8(encoded).expect("decode");
        assert_eq!(decoded, "C:\\Users\\文档 2026\\test.xlsx");
    }
}
