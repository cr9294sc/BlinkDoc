use crate::error::AppError;
#[cfg(target_os = "windows")]
use crate::error::ErrorCode;
use std::path::Path;

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path))
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
    }
    Ok(())
}

#[tauri::command]
pub fn open_parent_folder(path: String) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    {
        let candidate = Path::new(&path);
        let folder = if candidate.is_dir() {
            candidate
        } else {
            candidate.parent().unwrap_or(candidate)
        };
        std::process::Command::new("explorer")
            .arg(folder)
            .spawn()
            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = Path::new(&path);
    }
    Ok(())
}
