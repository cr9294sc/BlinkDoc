use crate::error::{AppError, ErrorCode};
use crate::io::validate_existing_path;
use std::path::Path;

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
        launch_default_application(&valid_path)
    })
    .await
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
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", valid_path.display()))
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
        Ok(())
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
        let file_uri = format!("file://{}", valid_path.display());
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
        std::process::Command::new("explorer")
            .arg(folder)
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
        Ok(())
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
        std::process::Command::new("cmd")
            .args(["/C", "start", ""])
            .arg(target_path)
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
        Ok(())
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
