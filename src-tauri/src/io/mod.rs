pub mod atomic_write;
pub mod probe;
pub mod text_window;

use crate::error::{AppError, ErrorCode};
use std::path::{Path, PathBuf};

pub const MAX_FULL_TEXT_BYTES: u64 = 5 * 1024 * 1024;
pub const MAX_BINARY_FILE_BYTES: u64 = 50 * 1024 * 1024;
pub const BINARY_PROBE_BYTES: usize = 8192;

pub fn validate_existing_file(raw_path: &str) -> Result<PathBuf, AppError> {
    let candidate = Path::new(raw_path);
    if !candidate.is_absolute() {
        return Err(AppError::new(
            ErrorCode::InvalidPath,
            "Only absolute file paths are allowed.",
        ));
    }
    if !candidate.exists() {
        return Err(AppError::new(ErrorCode::NotFound, "File not found."));
    }
    if !candidate.is_file() {
        return Err(AppError::new(ErrorCode::NotAFile, "Path is not a file."));
    }
    Ok(candidate.to_path_buf())
}

pub fn validate_writable_target(raw_path: &str) -> Result<PathBuf, AppError> {
    let candidate = Path::new(raw_path);
    if !candidate.is_absolute() {
        return Err(AppError::new(
            ErrorCode::InvalidPath,
            "Only absolute file paths are allowed.",
        ));
    }
    let parent_dir = candidate.parent().ok_or_else(|| {
        AppError::new(ErrorCode::InvalidPath, "Target path has no parent directory.")
    })?;
    if !parent_dir.exists() {
        return Err(AppError::new(
            ErrorCode::NotFound,
            "Parent directory does not exist.",
        ));
    }
    Ok(candidate.to_path_buf())
}
