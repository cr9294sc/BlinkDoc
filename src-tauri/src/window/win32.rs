#[cfg(target_os = "windows")]
use crate::error::{AppError, ErrorCode};
#[cfg(target_os = "windows")]
use std::ffi::c_void;
#[cfg(target_os = "windows")]
use std::os::windows::ffi::OsStrExt;
#[cfg(target_os = "windows")]
use std::path::Path;

#[cfg(target_os = "windows")]
const SW_SHOWNORMAL: i32 = 1;
#[cfg(target_os = "windows")]
const COINIT_APARTMENTTHREADED: u32 = 0x2;
#[cfg(target_os = "windows")]
const COINIT_DISABLE_OLE1DDE: u32 = 0x4;
#[cfg(target_os = "windows")]
const S_OK: i32 = 0;
#[cfg(target_os = "windows")]
const S_FALSE: i32 = 1;
#[cfg(target_os = "windows")]
const SHELL_EXECUTE_SUCCESS_FLOOR: isize = 32;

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
#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(
        hwnd: isize,
        lp_operation: *const u16,
        lp_file: *const u16,
        lp_parameters: *const u16,
        lp_directory: *const u16,
        n_show_cmd: i32,
    ) -> isize;
    fn ILCreateFromPathW(psz_path: *const u16) -> *mut c_void;
    fn ILFree(pidl: *mut c_void);
    fn SHOpenFolderAndSelectItems(
        pidl_folder: *const c_void,
        cidl: u32,
        apidl: *const *const c_void,
        dw_flags: u32,
    ) -> i32;
}

#[cfg(target_os = "windows")]
#[link(name = "ole32")]
extern "system" {
    fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> i32;
    fn CoUninitialize();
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

#[cfg(target_os = "windows")]
pub fn shell_open_path(target_path: &Path) -> Result<(), AppError> {
    let operation = to_wide_null("open");
    let file_wide = path_to_wide_null(target_path);

    // SAFETY: Both `operation` and `file_wide` are NUL-terminated UTF-16 buffers that remain
    // alive for the synchronous `ShellExecuteW` call; null optional pointers are permitted by Win32.
    let result_code = unsafe {
        ShellExecuteW(
            0,
            operation.as_ptr(),
            file_wide.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };

    if result_code <= SHELL_EXECUTE_SUCCESS_FLOOR {
        return Err(AppError::new(
            ErrorCode::IoError,
            format!("ShellExecuteW failed with status code {result_code}."),
        ));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn reveal_path_in_explorer(target_path: &Path) -> Result<(), AppError> {
    let wide_path = path_to_wide_null(target_path);

    // SAFETY: `CoInitializeEx` initializes COM on the current blocking worker thread; we track
    // whether S_OK or S_FALSE was returned so `CoUninitialize` balances it on every exit path.
    let init_hr = unsafe {
        CoInitializeEx(
            std::ptr::null_mut(),
            COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE,
        )
    };
    let should_uninitialize = init_hr == S_OK || init_hr == S_FALSE;

    // SAFETY: `wide_path` is a valid NUL-terminated UTF-16 path buffer.
    let pidl = unsafe { ILCreateFromPathW(wide_path.as_ptr()) };
    if pidl.is_null() {
        if should_uninitialize {
            // SAFETY: Balances the successful `CoInitializeEx` call on this thread.
            unsafe {
                CoUninitialize();
            }
        }
        return Err(AppError::new(
            ErrorCode::IoError,
            "Failed to resolve shell item identifier for path.",
        ));
    }

    // SAFETY: `pidl` is non-null and owned by this function until `ILFree` below.
    let hr = unsafe { SHOpenFolderAndSelectItems(pidl, 0, std::ptr::null(), 0) };

    // SAFETY: `pidl` was returned by `ILCreateFromPathW` and is freed exactly once.
    unsafe {
        ILFree(pidl);
    }
    if should_uninitialize {
        // SAFETY: Balances the successful `CoInitializeEx` call on this thread.
        unsafe {
            CoUninitialize();
        }
    }

    if hr < 0 {
        return Err(AppError::new(
            ErrorCode::IoError,
            format!("SHOpenFolderAndSelectItems failed with HRESULT 0x{:08X}.", hr as u32),
        ));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn to_wide_null(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(target_os = "windows")]
fn path_to_wide_null(path: &Path) -> Vec<u16> {
    path.as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}
