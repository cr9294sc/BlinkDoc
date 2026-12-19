use crate::error::AppError;
use crate::io::encoding::decode_text_bytes;
use crate::io::{validate_existing_file, BINARY_PROBE_BYTES, MAX_FULL_TEXT_BYTES};
use serde::Serialize;
use std::fs::{File, Metadata};
use std::io::Read;
#[cfg(unix)]
use std::os::unix::ffi::OsStrExt;
use std::path::Path;
use std::time::UNIX_EPOCH;

#[cfg(unix)]
const POSIX_WRITE_OK: std::ffi::c_int = 2;

#[cfg(unix)]
extern "C" {
    fn access(path: *const std::ffi::c_char, mode: std::ffi::c_int) -> std::ffi::c_int;
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileProbe {
    pub file_path: String,
    pub file_size_bytes: u64,
    pub is_binary: bool,
    pub is_large_text: bool,
    pub is_read_only: bool,
    pub modified_ms: u64,
    pub line_ending: &'static str,
    pub encoding: String,
    pub is_heuristic_encoding: bool,
    pub estimated_lines: usize,
}

pub fn has_binary_bytes(sample: &[u8]) -> bool {
    if sample.len() <= 4 {
        return false;
    }
    let check_len = sample.len().min(BINARY_PROBE_BYTES);
    let is_utf16_bom = (sample.len() >= 2 && sample[0] == 0xFF && sample[1] == 0xFE)
        || (sample.len() >= 2 && sample[0] == 0xFE && sample[1] == 0xFF);
    !is_utf16_bom && sample[..check_len].contains(&0)
}

pub fn probe_file_path(raw_path: &str) -> Result<FileProbe, AppError> {
    let valid_path = validate_existing_file(raw_path)?;
    probe_existing_file(&valid_path, raw_path)
}

pub fn get_file_modified_ms(raw_path: &str) -> Result<u64, AppError> {
    let valid_path = validate_existing_file(raw_path)?;
    let metadata = std::fs::metadata(&valid_path).map_err(AppError::from_io)?;
    Ok(read_modified_ms(&metadata))
}

fn read_modified_ms(metadata: &Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

fn probe_existing_file(valid_path: &Path, raw_path: &str) -> Result<FileProbe, AppError> {
    let metadata = std::fs::metadata(valid_path).map_err(AppError::from_io)?;
    let file_size_bytes = metadata.len();
    let modified_ms = read_modified_ms(&metadata);

    let mut file = File::open(valid_path).map_err(AppError::from_io)?;
    let mut sample = vec![0u8; BINARY_PROBE_BYTES.min(file_size_bytes as usize)];
    let bytes_read = file.read(&mut sample).map_err(AppError::from_io)?;
    let sample_slice = &sample[..bytes_read];

    let is_binary = has_binary_bytes(sample_slice);
    let is_large_text = !is_binary && file_size_bytes > MAX_FULL_TEXT_BYTES;
    let is_read_only = is_file_read_only(valid_path, &metadata);

    let (line_ending, encoding, is_heuristic_encoding, estimated_lines) = if is_binary {
        ("CRLF", String::new(), false, 0)
    } else if is_large_text {
        let decoded = decode_text_bytes(sample_slice);
        (
            decoded.line_ending,
            decoded.encoding,
            decoded.is_heuristic,
            estimate_line_count(file_size_bytes, sample_slice),
        )
    } else {
        // Read <=5 MB text once so ASCII headers with legacy-encoded bodies past byte 8192 are detected.
        let mut full_bytes = sample;
        full_bytes.truncate(bytes_read);
        if (bytes_read as u64) < file_size_bytes {
            file.read_to_end(&mut full_bytes).map_err(AppError::from_io)?;
        }
        let decoded = decode_text_bytes(&full_bytes);
        let exact_lines = decoded.text.lines().count().max(1);
        (
            decoded.line_ending,
            decoded.encoding,
            decoded.is_heuristic,
            exact_lines,
        )
    };

    Ok(FileProbe {
        file_path: raw_path.to_string(),
        file_size_bytes,
        is_binary,
        is_large_text,
        is_read_only,
        modified_ms,
        line_ending,
        encoding,
        is_heuristic_encoding,
        estimated_lines,
    })
}

fn is_file_read_only(path: &Path, metadata: &Metadata) -> bool {
    if metadata.permissions().readonly() {
        return true;
    }
    #[cfg(unix)]
    {
        // On Unix, query effective write access via `access(W_OK)` instead of opening a writable
        // descriptor so file watchers do not receive spurious IN_CLOSE_WRITE events.
        let Ok(c_path) = std::ffi::CString::new(path.as_os_str().as_bytes()) else {
            return true;
        };
        // SAFETY: `c_path` is a valid NUL-terminated buffer that stays alive for the syscall.
        unsafe { access(c_path.as_ptr(), POSIX_WRITE_OK) != 0 }
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        false
    }
}

fn estimate_line_count(file_size_bytes: u64, sample: &[u8]) -> usize {
    if sample.is_empty() {
        return 0;
    }
    let newlines_in_sample = sample.iter().filter(|&&byte| byte == b'\n').count().max(1);
    let avg_bytes_per_line = (sample.len() as f64) / (newlines_in_sample as f64);
    ((file_size_bytes as f64) / avg_bytes_per_line).ceil() as usize
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn probe_detects_text_and_binary_files() {
        let dir = tempfile::tempdir().expect("tempdir");
        let text_path = dir.path().join("sample.txt");
        let mut text_file = File::create(&text_path).expect("create text");
        write!(text_file, "line1\r\nline2\r\nline3").expect("write text");

        let text_probe = probe_file_path(text_path.to_str().expect("utf8")).expect("probe text");
        assert!(!text_probe.is_binary);
        assert!(!text_probe.is_large_text);
        assert!(!text_probe.is_read_only);
        assert_eq!(text_probe.line_ending, "CRLF");
        assert_eq!(text_probe.encoding, "UTF-8");
        assert!(!text_probe.is_heuristic_encoding);
        assert_eq!(text_probe.estimated_lines, 3);

        let readonly_path = dir.path().join("readonly.txt");
        std::fs::write(&readonly_path, "locked content").expect("write readonly");
        let mut perms = std::fs::metadata(&readonly_path)
            .expect("readonly meta")
            .permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&readonly_path, perms).expect("set readonly");
        let readonly_probe =
            probe_file_path(readonly_path.to_str().expect("utf8")).expect("probe readonly");
        assert!(readonly_probe.is_read_only);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&readonly_path, PermissionsExt::from_mode(0o644))
                .expect("restore writable");
        }
        #[cfg(not(unix))]
        {
            let mut restore_perms = std::fs::metadata(&readonly_path)
                .expect("restore meta")
                .permissions();
            restore_perms.set_readonly(false);
            std::fs::set_permissions(&readonly_path, restore_perms).expect("restore writable");
        }

        let bin_path = dir.path().join("sample.bin");
        std::fs::write(&bin_path, [0x25, 0x50, 0x44, 0x46, 0x00, 0x01]).expect("write bin");
        let bin_probe = probe_file_path(bin_path.to_str().expect("utf8")).expect("probe bin");
        assert!(bin_probe.is_binary);
    }
}
