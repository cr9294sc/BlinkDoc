use crate::error::AppError;
use crate::window::lifecycle;

#[tauri::command]
pub fn startup_args() -> Vec<String> {
    std::env::args().collect()
}

#[tauri::command]
pub async fn open_document_window(
    app: tauri::AppHandle,
    initial_path: Option<String>,
    x: Option<f64>,
    y: Option<f64>,
) -> Result<(), AppError> {
    lifecycle::open_document_window(&app, initial_path, x, y)
}
