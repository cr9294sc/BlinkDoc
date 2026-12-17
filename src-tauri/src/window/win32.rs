#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Copy, Clone, Debug, Default)]
struct WinPoint {
    x: i32,
    y: i32,
}

#[cfg(target_os = "windows")]
extern "system" {
    fn GetCursorPos(lp_point: *mut WinPoint) -> i32;
    fn SetForegroundWindow(hwnd: isize) -> i32;
}

#[cfg(target_os = "windows")]
pub fn cursor_position() -> (i32, i32) {
    let mut point = WinPoint::default();
    // SAFETY: `point` is stack-allocated and valid for the duration of `GetCursorPos`.
    unsafe {
        GetCursorPos(&mut point);
    }
    (point.x, point.y)
}

#[cfg(target_os = "windows")]
pub fn bring_hwnd_to_front(hwnd: isize) {
    if hwnd == 0 {
        return;
    }
    // SAFETY: `hwnd` comes directly from Tauri's live window handle and is non-zero.
    unsafe {
        SetForegroundWindow(hwnd);
    }
}
