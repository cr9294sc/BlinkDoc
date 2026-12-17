use crate::error::{AppError, ErrorCode};
use crate::io::validate_writable_target;
use std::io::Write;
use std::path::Path;
use std::time::Duration;
use tempfile::NamedTempFile;

const LOCK_RETRY_LIMIT: usize = 3;
const LOCK_RETRY_DELAY_MS: u64 = 80;
const WIN_ERROR_SHARING_VIOLATION: i32 = 32;
const WIN_ERROR_LOCK_VIOLATION: i32 = 33;

pub fn write_text_atomically(raw_path: &str, content: &str) -> Result<(), AppError> {
    write_bytes_atomically(raw_path, content.as_bytes())
}

pub fn write_bytes_atomically(raw_path: &str, bytes: &[u8]) -> Result<(), AppError> {
    let target_path = validate_writable_target(raw_path)?;
    let parent_dir = target_path.parent().ok_or_else(|| {
        AppError::new(ErrorCode::InvalidPath, "Target path has no parent directory.")
    })?;

    let mut staging_file = create_staging_file(parent_dir, bytes)?;

    for attempt in 0..=LOCK_RETRY_LIMIT {
        match staging_file.persist(&target_path) {
            Ok(_) => return Ok(()),
            Err(persist_err) => {
                let raw_code = persist_err.error.raw_os_error();
                let is_windows_lock = matches!(
                    raw_code,
                    Some(WIN_ERROR_SHARING_VIOLATION | WIN_ERROR_LOCK_VIOLATION)
                );

                if is_windows_lock && attempt < LOCK_RETRY_LIMIT {
                    staging_file = persist_err.file;
                    std::thread::sleep(Duration::from_millis(
                        LOCK_RETRY_DELAY_MS * (attempt as u64 + 1),
                    ));
                    continue;
                }

                if is_windows_lock {
                    return Err(AppError::new(
                        ErrorCode::FileLocked,
                        "File is locked by another application. Save as a copy instead.",
                    ));
                }
                return Err(AppError::from_io(persist_err.error));
            }
        }
    }

    Err(AppError::new(
        ErrorCode::FileLocked,
        "File is locked by another application.",
    ))
}

fn create_staging_file(parent_dir: &Path, bytes: &[u8]) -> Result<NamedTempFile, AppError> {
    let mut staging_file = NamedTempFile::new_in(parent_dir).map_err(AppError::from_io)?;
    staging_file.write_all(bytes).map_err(AppError::from_io)?;
    staging_file.as_file().sync_all().map_err(AppError::from_io)?;
    Ok(staging_file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_overwrites_atomically() {
        let dir = tempfile::tempdir().expect("tempdir");
        let target = dir.path().join("doc.txt");
        let target_str = target.to_str().expect("utf8");

        write_text_atomically(target_str, "first version").expect("initial write");
        assert_eq!(std::fs::read_to_string(&target).expect("read"), "first version");

        write_text_atomically(target_str, "second version").expect("overwrite");
        assert_eq!(std::fs::read_to_string(&target).expect("read"), "second version");
    }

    #[test]
    fn rejects_relative_path() {
        let err = write_text_atomically("relative.txt", "abc").expect_err("should fail");
        assert_eq!(err.code, ErrorCode::InvalidPath);
    }
}
