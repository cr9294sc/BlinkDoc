mod commands;
mod error;
mod io;
mod parsers;
mod window;

use parsers::TabularCacheState;
use tauri::Emitter;
use window::lifecycle::focus_main_window;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(TabularCacheState::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            focus_main_window(app);
            if let Some(file_path) = args.get(1) {
                let _ = app.emit("open-file-from-cli", file_path.clone());
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::fs::probe_file,
            commands::fs::get_file_mtime,
            commands::fs::read_text_file,
            commands::fs::read_text_file_window,
            commands::fs::read_binary_file,
            commands::fs::save_text_file,
            commands::fs::save_binary_file,
            commands::fs::patch_docx_paragraphs,
            commands::tabular::query_csv_page,
            commands::tabular::apply_csv_patches,
            commands::tabular::list_excel_sheets,
            commands::tabular::query_excel_page,
            commands::tabular::patch_xlsx_cells,
            commands::window::startup_args,
            commands::window::open_document_window,
            commands::shell::reveal_in_explorer,
            commands::shell::open_parent_folder,
            commands::shell::open_with_default_app,
            commands::workspace::read_dir_entries,
            commands::workspace::scan_workspace_files,
            commands::workspace::is_directory,
            commands::workspace::create_file,
            commands::workspace::create_dir,
            commands::workspace::rename_entry
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
