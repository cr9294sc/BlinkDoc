use crate::error::{AppError, ErrorCode};
use crate::io::{validate_entry_name, validate_existing_directory, validate_existing_path};
use serde::Serialize;
use std::cmp::Ordering;
use std::collections::VecDeque;
use std::fs::OpenOptions;
use std::path::{Path, PathBuf};

const MAX_WORKSPACE_SCAN_DEPTH: usize = 6;
const MAX_WORKSPACE_SCAN_FILES: usize = 2_000;
const FILTERED_SYSTEM_ENTRIES: &[&str] = &[".git", ".DS_Store", "Thumbs.db", "desktop.ini"];
const NOISE_DIRECTORY_NAMES: &[&str] = &[
    "node_modules",
    "target",
    "dist",
    "build",
    ".svelte-kit",
    ".next",
    "__pycache__",
];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub ext: String,
    pub is_hidden: bool,
    pub is_noise: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFileEntry {
    pub name: String,
    pub relative_path: String,
    pub full_path: String,
    pub ext: String,
}

#[tauri::command]
pub async fn read_dir_entries(path: String) -> Result<Vec<DirectoryEntry>, AppError> {
    run_workspace_blocking(move || read_single_directory(&path)).await
}

#[tauri::command]
pub async fn scan_workspace_files(root_path: String) -> Result<Vec<WorkspaceFileEntry>, AppError> {
    run_workspace_blocking(move || scan_workspace_tree(&root_path)).await
}

#[tauri::command]
pub async fn is_directory(path: String) -> Result<bool, AppError> {
    run_workspace_blocking(move || {
        let valid_path = validate_existing_path(&path)?;
        Ok(valid_path.is_dir())
    })
    .await
}

#[tauri::command]
pub async fn create_file(parent_dir: String, file_name: String) -> Result<DirectoryEntry, AppError> {
    run_workspace_blocking(move || create_single_file(&parent_dir, &file_name)).await
}

#[tauri::command]
pub async fn create_dir(parent_dir: String, dir_name: String) -> Result<DirectoryEntry, AppError> {
    run_workspace_blocking(move || create_single_directory(&parent_dir, &dir_name)).await
}

#[tauri::command]
pub async fn rename_entry(old_path: String, new_name: String) -> Result<DirectoryEntry, AppError> {
    run_workspace_blocking(move || rename_single_entry(&old_path, &new_name)).await
}

async fn run_workspace_blocking<T, F>(task: F) -> Result<T, AppError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, AppError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?
}

pub(crate) fn read_single_directory(raw_path: &str) -> Result<Vec<DirectoryEntry>, AppError> {
    let valid_dir = validate_existing_directory(raw_path)?;
    let dir_reader = std::fs::read_dir(&valid_dir).map_err(AppError::from_io)?;
    let mut entries = Vec::new();

    for entry_result in dir_reader {
        let Ok(dir_entry) = entry_result else {
            continue;
        };
        let entry_path = dir_entry.path();
        let entry_name = dir_entry.file_name().to_string_lossy().into_owned();
        if FILTERED_SYSTEM_ENTRIES.contains(&entry_name.as_str()) {
            continue;
        }
        let is_dir = dir_entry
            .file_type()
            .map(|kind| kind.is_dir())
            .unwrap_or_else(|_| entry_path.is_dir());

        entries.push(build_directory_entry(&entry_path, entry_name, is_dir));
    }

    entries.sort_by(|left, right| {
        right
            .is_dir
            .cmp(&left.is_dir)
            .then_with(|| compare_natural_case_insensitive(&left.name, &right.name))
    });

    Ok(entries)
}

pub(crate) fn scan_workspace_tree(raw_root: &str) -> Result<Vec<WorkspaceFileEntry>, AppError> {
    let valid_root = validate_existing_directory(raw_root)?;
    let mut queue: VecDeque<(PathBuf, usize)> = VecDeque::new();
    queue.push_back((valid_root.clone(), 0));

    let mut files: Vec<WorkspaceFileEntry> = Vec::new();

    while let Some((current_dir, depth)) = queue.pop_front() {
        if files.len() >= MAX_WORKSPACE_SCAN_FILES {
            break;
        }
        let Ok(dir_reader) = std::fs::read_dir(&current_dir) else {
            continue;
        };

        for entry_result in dir_reader {
            if files.len() >= MAX_WORKSPACE_SCAN_FILES {
                break;
            }
            let Ok(dir_entry) = entry_result else {
                continue;
            };
            let Ok(file_type) = dir_entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() {
                continue;
            }

            let entry_name = dir_entry.file_name().to_string_lossy().into_owned();
            if FILTERED_SYSTEM_ENTRIES.contains(&entry_name.as_str()) {
                continue;
            }

            let entry_path = dir_entry.path();
            if file_type.is_dir() {
                if NOISE_DIRECTORY_NAMES.contains(&entry_name.as_str()) {
                    continue;
                }
                if depth + 1 < MAX_WORKSPACE_SCAN_DEPTH {
                    queue.push_back((entry_path, depth + 1));
                }
                continue;
            }

            if !file_type.is_file() {
                continue;
            }

            let relative_path = entry_path
                .strip_prefix(&valid_root)
                .map(|rel| rel.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| entry_name.clone());
            let ext = entry_path
                .extension()
                .and_then(|value| value.to_str())
                .map(|value| value.to_ascii_lowercase())
                .unwrap_or_default();

            files.push(WorkspaceFileEntry {
                name: entry_name,
                relative_path,
                full_path: entry_path.to_string_lossy().into_owned(),
                ext,
            });
        }
    }

    files.sort_by(|left, right| {
        compare_natural_case_insensitive(&left.relative_path, &right.relative_path)
    });
    Ok(files)
}

fn create_single_file(raw_parent_dir: &str, raw_file_name: &str) -> Result<DirectoryEntry, AppError> {
    let valid_parent = validate_existing_directory(raw_parent_dir)?;
    let valid_name = validate_entry_name(raw_file_name)?;
    let target_path = valid_parent.join(&valid_name);

    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target_path)
        .map_err(AppError::from_io)?;

    Ok(build_directory_entry(&target_path, valid_name, false))
}

fn create_single_directory(
    raw_parent_dir: &str,
    raw_dir_name: &str,
) -> Result<DirectoryEntry, AppError> {
    let valid_parent = validate_existing_directory(raw_parent_dir)?;
    let valid_name = validate_entry_name(raw_dir_name)?;
    let target_path = valid_parent.join(&valid_name);

    if target_path.exists() {
        return Err(AppError::new(
            ErrorCode::AlreadyExists,
            "A file or folder with that name already exists.",
        ));
    }

    std::fs::create_dir(&target_path).map_err(AppError::from_io)?;
    Ok(build_directory_entry(&target_path, valid_name, true))
}

fn rename_single_entry(raw_old_path: &str, raw_new_name: &str) -> Result<DirectoryEntry, AppError> {
    let valid_old_path = validate_existing_path(raw_old_path)?;
    let valid_new_name = validate_entry_name(raw_new_name)?;
    let parent_dir = valid_old_path.parent().ok_or_else(|| {
        AppError::new(ErrorCode::InvalidPath, "Cannot rename root directory.")
    })?;

    let old_name = valid_old_path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let is_dir = valid_old_path.is_dir();

    if old_name == valid_new_name {
        return Ok(build_directory_entry(&valid_old_path, valid_new_name, is_dir));
    }

    let target_path = parent_dir.join(&valid_new_name);
    let is_case_only_rename = old_name.eq_ignore_ascii_case(&valid_new_name);
    if target_path.exists() && !is_case_only_rename {
        return Err(AppError::new(
            ErrorCode::AlreadyExists,
            "Target name already exists in this folder.",
        ));
    }

    std::fs::rename(&valid_old_path, &target_path).map_err(AppError::from_io)?;
    Ok(build_directory_entry(&target_path, valid_new_name, is_dir))
}

fn build_directory_entry(path: &Path, name: String, is_dir: bool) -> DirectoryEntry {
    let ext = if is_dir {
        String::new()
    } else {
        path.extension()
            .and_then(|value| value.to_str())
            .map(|value| value.to_ascii_lowercase())
            .unwrap_or_default()
    };
    let is_hidden = name.starts_with('.');
    let is_noise = is_dir && NOISE_DIRECTORY_NAMES.contains(&name.as_str());

    DirectoryEntry {
        name,
        path: path.to_string_lossy().into_owned(),
        is_dir,
        ext,
        is_hidden,
        is_noise,
    }
}

fn compare_natural_case_insensitive(left: &str, right: &str) -> Ordering {
    let left_bytes = left.as_bytes();
    let right_bytes = right.as_bytes();
    let mut left_idx = 0usize;
    let mut right_idx = 0usize;

    while left_idx < left_bytes.len() && right_idx < right_bytes.len() {
        let left_is_digit = left_bytes[left_idx].is_ascii_digit();
        let right_is_digit = right_bytes[right_idx].is_ascii_digit();

        if left_is_digit && right_is_digit {
            let left_start = left_idx;
            while left_idx < left_bytes.len() && left_bytes[left_idx].is_ascii_digit() {
                left_idx += 1;
            }
            let right_start = right_idx;
            while right_idx < right_bytes.len() && right_bytes[right_idx].is_ascii_digit() {
                right_idx += 1;
            }

            let left_trimmed = trim_leading_zeros(&left_bytes[left_start..left_idx]);
            let right_trimmed = trim_leading_zeros(&right_bytes[right_start..right_idx]);

            let numeric_order = left_trimmed
                .len()
                .cmp(&right_trimmed.len())
                .then_with(|| left_trimmed.cmp(right_trimmed));
            if numeric_order != Ordering::Equal {
                return numeric_order;
            }
            let raw_len_order = (left_idx - left_start).cmp(&(right_idx - right_start));
            if raw_len_order != Ordering::Equal {
                return raw_len_order;
            }
            continue;
        }

        let char_order = left_bytes[left_idx]
            .to_ascii_lowercase()
            .cmp(&right_bytes[right_idx].to_ascii_lowercase());
        if char_order != Ordering::Equal {
            return char_order;
        }
        left_idx += 1;
        right_idx += 1;
    }

    left_bytes
        .len()
        .cmp(&right_bytes.len())
        .then_with(|| left.cmp(right))
}

fn trim_leading_zeros(digits: &[u8]) -> &[u8] {
    let first_nonzero = digits
        .iter()
        .position(|&byte| byte != b'0')
        .unwrap_or(digits.len());
    &digits[first_nonzero..]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_single_layer_sorted_with_noise_and_hidden_flags() {
        let dir = tempfile::tempdir().expect("tempdir");
        std::fs::create_dir(dir.path().join(".git")).expect("git dir");
        std::fs::create_dir(dir.path().join("node_modules")).expect("node_modules");
        std::fs::create_dir(dir.path().join("target")).expect("target");
        std::fs::create_dir(dir.path().join("src")).expect("src");
        std::fs::write(dir.path().join("node_modules/nested.js"), "ignored").expect("nested");
        std::fs::write(dir.path().join(".DS_Store"), "").expect("ds_store");
        std::fs::write(dir.path().join("file10.md"), "10").expect("file10");
        std::fs::write(dir.path().join("file2.md"), "2").expect("file2");
        std::fs::write(dir.path().join(".env"), "KEY=1").expect("env");

        let root_str = dir.path().to_str().expect("utf8");
        let entries = read_single_directory(root_str).expect("read entries");
        let names: Vec<&str> = entries.iter().map(|entry| entry.name.as_str()).collect();

        assert_eq!(
            names,
            vec!["node_modules", "src", "target", ".env", "file2.md", "file10.md"]
        );
        assert!(entries[0].is_dir && entries[0].is_noise);
        assert!(entries[1].is_dir && !entries[1].is_noise);
        assert!(entries[2].is_dir && entries[2].is_noise);
        assert!(!entries[3].is_dir && entries[3].is_hidden && entries[3].ext.is_empty());
        assert_eq!(entries[4].ext, "md");
    }

    #[test]
    fn reads_blinkdoc_repo_root_without_git_or_recursion() {
        let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
        let repo_root = manifest_dir.parent().expect("repo root");
        let entries = read_single_directory(repo_root.to_str().expect("utf8")).expect("read repo");

        assert!(!entries.iter().any(|entry| entry.name == ".git"));
        assert!(entries.iter().any(|entry| entry.name == "src" && entry.is_dir));
        assert!(entries
            .iter()
            .any(|entry| entry.name == "package.json" && !entry.is_dir));
    }

    #[test]
    fn creates_and_renames_entries_while_blocking_unsafe_names() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root_str = dir.path().to_str().expect("utf8");

        let created_file = create_single_file(root_str, "notes.md").expect("create file");
        assert_eq!(created_file.name, "notes.md");
        assert_eq!(created_file.ext, "md");
        assert!(!created_file.is_dir);

        let created_dir = create_single_directory(root_str, "docs").expect("create dir");
        assert_eq!(created_dir.name, "docs");
        assert!(created_dir.is_dir);

        let renamed = rename_single_entry(&created_file.path, "guide.md").expect("rename");
        assert_eq!(renamed.name, "guide.md");
        assert!(Path::new(&renamed.path).exists());
        assert!(!Path::new(&created_file.path).exists());

        let duplicate_err = create_single_file(root_str, "guide.md").expect_err("duplicate");
        assert_eq!(duplicate_err.code, ErrorCode::AlreadyExists);

        let traversal_err = create_single_file(root_str, "../evil.txt").expect_err("traversal");
        assert_eq!(traversal_err.code, ErrorCode::InvalidPath);

        let relative_err = read_single_directory("relative/dir").expect_err("relative path");
        assert_eq!(relative_err.code, ErrorCode::InvalidPath);
    }

    #[test]
    fn scans_workspace_files_with_noise_skip_and_depth_cap() {
        let dir = tempfile::tempdir().expect("tempdir");
        std::fs::create_dir_all(dir.path().join("src/shell")).expect("src/shell");
        std::fs::create_dir_all(dir.path().join("node_modules/pkg")).expect("node_modules");
        std::fs::create_dir_all(dir.path().join(".git/objects")).expect("git");
        std::fs::create_dir_all(dir.path().join("d1/d2/d3/d4/d5/d6/d7")).expect("deep dirs");

        std::fs::write(dir.path().join("README.md"), "# Hi").expect("readme");
        std::fs::write(dir.path().join("src/shell/Title.svelte"), "<div/>").expect("svelte");
        std::fs::write(dir.path().join("node_modules/pkg/index.js"), "ignored").expect("nm");
        std::fs::write(dir.path().join(".git/config"), "ignored").expect("git config");
        std::fs::write(dir.path().join("d1/d2/d3/d4/d5/within_cap.txt"), "ok").expect("cap ok");
        std::fs::write(dir.path().join("d1/d2/d3/d4/d5/d6/d7/too_deep.txt"), "no").expect("too deep");

        let scanned =
            scan_workspace_tree(dir.path().to_str().expect("utf8")).expect("scan workspace");
        let relative_paths: Vec<&str> = scanned
            .iter()
            .map(|entry| entry.relative_path.as_str())
            .collect();

        assert!(relative_paths.contains(&"README.md"));
        assert!(relative_paths.contains(&"src/shell/Title.svelte"));
        assert!(relative_paths.contains(&"d1/d2/d3/d4/d5/within_cap.txt"));
        assert!(!relative_paths.iter().any(|path| path.contains("node_modules")));
        assert!(!relative_paths.iter().any(|path| path.contains(".git")));
        assert!(!relative_paths.iter().any(|path| path.contains("too_deep.txt")));
    }
}
