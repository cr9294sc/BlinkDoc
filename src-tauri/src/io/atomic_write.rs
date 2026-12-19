use crate::error::{AppError, ErrorCode};
use crate::io::encoding::encode_text_bytes;
use crate::io::validate_writable_target;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tempfile::NamedTempFile;

const LOCK_RETRY_LIMIT: usize = 3;
const LOCK_RETRY_DELAY_MS: u64 = 80;
const WIN_ERROR_SHARING_VIOLATION: i32 = 32;
const WIN_ERROR_LOCK_VIOLATION: i32 = 33;

pub fn write_encoded_text_atomically(
    raw_path: &str,
    content: &str,
    encoding: &str,
    line_ending: Option<&str>,
) -> Result<(), AppError> {
    let encoded_bytes = encode_text_bytes(content, encoding, line_ending)?;
    write_bytes_atomically(raw_path, &encoded_bytes)
}

#[cfg(test)]
pub fn write_text_atomically(raw_path: &str, content: &str) -> Result<(), AppError> {
    write_bytes_atomically(raw_path, content.as_bytes())
}

pub fn write_bytes_atomically(raw_path: &str, bytes: &[u8]) -> Result<(), AppError> {
    let target_path = validate_writable_target(raw_path)?;
    let resolved_target = resolve_symlink_target(&target_path)?;
    let existing_permissions = std::fs::metadata(&resolved_target)
        .ok()
        .map(|meta| meta.permissions());
    let parent_dir = resolved_target.parent().ok_or_else(|| {
        AppError::new(ErrorCode::InvalidPath, "Target path has no parent directory.")
    })?;

    let mut staging_file = create_staging_file(parent_dir, bytes, existing_permissions)?;

    for attempt in 0..=LOCK_RETRY_LIMIT {
        match staging_file.persist(&resolved_target) {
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
                        "File is locked by another application. Use Save As instead.",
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

fn resolve_symlink_target(target_path: &Path) -> Result<PathBuf, AppError> {
    match std::fs::symlink_metadata(target_path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            std::fs::canonicalize(target_path).map_err(AppError::from_io)
        }
        _ => Ok(target_path.to_path_buf()),
    }
}

fn create_staging_file(
    parent_dir: &Path,
    bytes: &[u8],
    existing_permissions: Option<std::fs::Permissions>,
) -> Result<NamedTempFile, AppError> {
    let mut staging_file = NamedTempFile::new_in(parent_dir).map_err(AppError::from_io)?;
    staging_file.write_all(bytes).map_err(AppError::from_io)?;
    if let Some(permissions) = existing_permissions {
        staging_file
            .as_file()
            .set_permissions(permissions)
            .map_err(AppError::from_io)?;
    }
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

    #[cfg(unix)]
    #[test]
    fn preserves_unix_permissions_and_follows_symlinks() {
        use std::os::unix::fs::{symlink, PermissionsExt};

        let dir = tempfile::tempdir().expect("tempdir");
        let real_path = dir.path().join("script.sh");
        std::fs::write(&real_path, "#!/bin/sh\necho old\n").expect("write script");
        std::fs::set_permissions(&real_path, std::fs::Permissions::from_mode(0o755))
            .expect("chmod 755");

        let link_path = dir.path().join("script-link.sh");
        symlink(&real_path, &link_path).expect("create symlink");

        write_bytes_atomically(
            link_path.to_str().expect("utf8"),
            b"#!/bin/sh\necho new\n",
        )
        .expect("atomic write via symlink");

        assert!(
            std::fs::symlink_metadata(&link_path)
                .expect("link meta")
                .file_type()
                .is_symlink()
        );
        assert_eq!(
            std::fs::read_to_string(&real_path).expect("read target"),
            "#!/bin/sh\necho new\n"
        );
        let mode = std::fs::metadata(&real_path)
            .expect("target meta")
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o755);
    }

    #[test]
    fn rejects_relative_path() {
        let err = write_text_atomically("relative.txt", "abc").expect_err("should fail");
        assert_eq!(err.code, ErrorCode::InvalidPath);
    }
}
