use crate::error::{AppError, ErrorCode};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::Manager;

static NEXT_WINDOW_SEQ: AtomicU64 = AtomicU64::new(1);

pub fn open_document_window(
    app: &tauri::AppHandle,
    initial_path: Option<String>,
    pos_x: Option<f64>,
    pos_y: Option<f64>,
) -> Result<(), AppError> {
    let seq = NEXT_WINDOW_SEQ.fetch_add(1, Ordering::Relaxed);
    let window_label = format!("window-{seq}");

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

pub fn focus_target_window(app: &tauri::AppHandle) -> Option<String> {
    let target_win = app.get_webview_window("main").or_else(|| {
        let mut windows: Vec<_> = app.webview_windows().into_iter().collect();
        windows.sort_by(|(left_label, _), (right_label, _)| left_label.cmp(right_label));
        windows.into_iter().next().map(|(_, window)| window)
    })?;

    let _ = target_win.unminimize();
    let _ = target_win.show();
    let _ = target_win.set_focus();
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = target_win.hwnd() {
        crate::window::win32::bring_hwnd_to_front(hwnd.0 as isize);
    }
    Some(target_win.label().to_string())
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
