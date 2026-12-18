use crate::error::{AppError, ErrorCode};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

pub fn open_document_window(
    app: &tauri::AppHandle,
    initial_path: Option<String>,
    pos_x: Option<f64>,
    pos_y: Option<f64>,
) -> Result<(), AppError> {
    let timestamp_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let window_label = format!("window-{timestamp_ms}");

    let entry_url = match initial_path {
        Some(ref path) if !path.trim().is_empty() => {
            format!("index.html?open={}", encode_query_component(path))
        }
        _ => "index.html".to_string(),
    };

    let mut builder = tauri::WebviewWindowBuilder::new(
        app,
        &window_label,
        tauri::WebviewUrl::App(entry_url.into()),
    )
    .title("BlinkDoc")
    .inner_size(1000.0, 700.0)
    .decorations(false)
    .shadow(true)
    .resizable(true);

    #[cfg(target_os = "windows")]
    {
        let (cursor_x, cursor_y) = crate::window::win32::cursor_position();
        let px = pos_x.unwrap_or_else(|| (cursor_x - 120).max(0) as f64);
        let py = pos_y.unwrap_or_else(|| (cursor_y - 30).max(0) as f64);
        builder = builder.position(px, py);
    }
    #[cfg(not(target_os = "windows"))]
    if let (Some(px), Some(py)) = (pos_x, pos_y) {
        builder = builder.position(px, py);
    }

    builder
        .build()
        .map_err(|err| AppError::new(ErrorCode::WindowError, err.to_string()))?;
    Ok(())
}

pub fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.unminimize();
        let _ = main_win.show();
        let _ = main_win.set_focus();
        #[cfg(target_os = "windows")]
        if let Ok(hwnd) = main_win.hwnd() {
            crate::window::win32::bring_hwnd_to_front(hwnd.0 as isize);
        }
    }
}

fn encode_query_component(raw: &str) -> String {
    let mut encoded = String::with_capacity(raw.len());
    for byte in raw.bytes() {
        let is_unreserved =
            byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~');
        if is_unreserved {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}
