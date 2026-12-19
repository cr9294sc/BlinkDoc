pub mod atomic_write;
pub mod encoding;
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

pub fn validate_existing_directory(raw_path: &str) -> Result<PathBuf, AppError> {
    let candidate = Path::new(raw_path);
    if !candidate.is_absolute() {
        return Err(AppError::new(
            ErrorCode::InvalidPath,
            "Only absolute directory paths are allowed.",
        ));
    }
    if !candidate.exists() {
        return Err(AppError::new(ErrorCode::NotFound, "Directory not found."));
    }
    if !candidate.is_dir() {
        return Err(AppError::new(
            ErrorCode::NotADirectory,
            "Path is not a directory.",
        ));
    }
    Ok(candidate.to_path_buf())
}

pub fn validate_existing_path(raw_path: &str) -> Result<PathBuf, AppError> {
    let candidate = Path::new(raw_path);
    if !candidate.is_absolute() {
        return Err(AppError::new(
            ErrorCode::InvalidPath,
            "Only absolute paths are allowed.",
        ));
    }
    if !candidate.exists() {
        return Err(AppError::new(ErrorCode::NotFound, "Path not found."));
    }
    Ok(candidate.to_path_buf())
}

pub fn validate_entry_name(raw_name: &str) -> Result<String, AppError> {
    let trimmed = raw_name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err(AppError::new(
            ErrorCode::InvalidPath,
            "Entry name cannot be empty or relative traversal.",
        ));
    }
    let has_forbidden_char = trimmed.chars().any(|ch| {
        matches!(
            ch,
            '/' | '\\' | '\0' | ':' | '*' | '?' | '"' | '<' | '>' | '|'
        ) || ch.is_control()
    });
    if has_forbidden_char {
        return Err(AppError::new(
            ErrorCode::InvalidPath,
            "Entry name contains forbidden path characters.",
        ));
    }
    Ok(trimmed.to_string())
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
