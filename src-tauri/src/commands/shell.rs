use crate::error::{AppError, ErrorCode};
use crate::io::validate_existing_path;
use std::path::Path;

const BLOCKED_EXECUTABLE_EXTENSIONS: &[&str] = &[
    "exe", "bat", "cmd", "com", "msi", "msp", "ps1", "vbs", "vbe", "js", "jse", "wsf", "wsh",
    "hta", "scr", "pif", "lnk", "reg", "cpl", "dll",
];

#[tauri::command]
pub async fn reveal_in_explorer(path: String) -> Result<(), AppError> {
    run_shell_blocking(move || {
        let valid_path = validate_existing_path(&path)?;
        reveal_path_in_os(&valid_path)
    })
    .await
}

#[tauri::command]
pub async fn open_parent_folder(path: String) -> Result<(), AppError> {
    run_shell_blocking(move || {
        let valid_path = validate_existing_path(&path)?;
        let folder = if valid_path.is_dir() {
            valid_path.as_path()
        } else {
            valid_path.parent().unwrap_or(valid_path.as_path())
        };
        open_directory_in_os(folder)
    })
    .await
}

#[tauri::command]
pub async fn open_with_default_app(path: String) -> Result<(), AppError> {
    run_shell_blocking(move || {
        let valid_path = validate_existing_path(&path)?;
        ensure_not_executable_target(&valid_path)?;
        launch_default_application(&valid_path)
    })
    .await
}

fn ensure_not_executable_target(target_path: &Path) -> Result<(), AppError> {
    let ext = target_path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_default();

    if BLOCKED_EXECUTABLE_EXTENSIONS.contains(&ext.as_str()) {
        return Err(AppError::new(
            ErrorCode::PermissionDenied,
            "Launching executable or script files directly is blocked for safety.",
        ));
    }
    Ok(())
}

async fn run_shell_blocking<F>(task: F) -> Result<(), AppError>
where
    F: FnOnce() -> Result<(), AppError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?
}

fn reveal_path_in_os(valid_path: &Path) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    {
        crate::window::win32::reveal_path_in_explorer(valid_path)
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(valid_path)
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let file_uri = encode_file_uri(valid_path);
        let dbus_arg = format!("[\"{}\"]", file_uri.replace('"', "\\\""));
        let gdbus_ok = std::process::Command::new("gdbus")
            .args([
                "call",
                "--session",
                "--dest",
                "org.freedesktop.FileManager1",
                "--object-path",
                "/org/freedesktop/FileManager1",
                "--method",
                "org.freedesktop.FileManager1.ShowItems",
                &dbus_arg,
                "",
            ])
            .output()
            .map(|output| output.status.success())
            .unwrap_or(false);

        if gdbus_ok {
            return Ok(());
        }
        let parent_dir = if valid_path.is_dir() {
            valid_path
        } else {
            valid_path.parent().unwrap_or(valid_path)
        };
        open_directory_in_os(parent_dir)
    }
}

fn open_directory_in_os(folder: &Path) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    {
        crate::window::win32::shell_open_path(folder)
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(folder)
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(folder)
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
        Ok(())
    }
}

fn launch_default_application(target_path: &Path) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    {
        crate::window::win32::shell_open_path(target_path)
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(target_path)
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(target_path)
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
        Ok(())
    }
}

#[cfg(any(all(unix, not(target_os = "macos")), test))]
fn encode_file_uri(path: &Path) -> String {
    let raw_bytes = path.to_string_lossy().into_owned().into_bytes();
    let mut encoded = String::with_capacity("file://".len() + raw_bytes.len());
    encoded.push_str("file://");
    for byte in raw_bytes {
        let is_safe_uri_byte = byte.is_ascii_alphanumeric()
            || matches!(byte, b'/' | b'-' | b'_' | b'.' | b'~');
        if is_safe_uri_byte {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_encodes_spaces_reserved_chars_and_utf8_in_file_uri() {
        let path = Path::new("/tmp/文档 2026/a#b?c%d.pdf");
        assert_eq!(
            encode_file_uri(path),
            "file:///tmp/%E6%96%87%E6%A1%A3%202026/a%23b%3Fc%25d.pdf"
        );
    }

    #[test]
    fn blocks_executable_and_script_extensions() {
        assert!(ensure_not_executable_target(Path::new("/tmp/run.bat")).is_err());
        assert!(ensure_not_executable_target(Path::new("/tmp/run.PS1")).is_err());
        assert!(ensure_not_executable_target(Path::new("/tmp/report.pdf")).is_ok());
        assert!(ensure_not_executable_target(Path::new("/tmp/notes.md")).is_ok());
    }
}
