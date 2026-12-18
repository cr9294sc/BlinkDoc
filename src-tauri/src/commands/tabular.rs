use crate::error::{AppError, ErrorCode};
use crate::parsers::{
    csv_engine, excel_engine, excel_engine::XlsxCellEdit, CellPatch, ExcelSheetSummary,
    TabularCacheState, TabularPage, DEFAULT_PAGE_SIZE_ROWS,
};
use tauri::Manager;

#[tauri::command]
pub async fn query_csv_page(
    app: tauri::AppHandle,
    path: String,
    search_query: Option<String>,
    page_index: Option<usize>,
    page_size: Option<usize>,
) -> Result<TabularPage, AppError> {
    let query_text = search_query.unwrap_or_default();
    let target_page = page_index.unwrap_or(1);
    let rows_per_page = page_size.unwrap_or(DEFAULT_PAGE_SIZE_ROWS);

    run_blocking(move || {
        let cache_state = app.state::<TabularCacheState>();
        csv_engine::query_csv_page(
            &cache_state,
            &path,
            None,
            &query_text,
            target_page,
            rows_per_page,
        )
    })
    .await
}

#[tauri::command]
pub async fn apply_csv_patches(
    app: tauri::AppHandle,
    source_path: String,
    target_path: String,
    patches: Vec<CellPatch>,
) -> Result<(), AppError> {
    run_blocking(move || {
        let cache_state = app.state::<TabularCacheState>();
        csv_engine::apply_csv_patches(&cache_state, &source_path, &target_path, patches)
    })
    .await
}

#[tauri::command]
pub async fn list_excel_sheets(
    app: tauri::AppHandle,
    path: String,
) -> Result<ExcelSheetSummary, AppError> {
    run_blocking(move || {
        let cache_state = app.state::<TabularCacheState>();
        excel_engine::list_excel_sheets(&cache_state, &path)
    })
    .await
}

#[tauri::command]
pub async fn query_excel_page(
    app: tauri::AppHandle,
    path: String,
    sheet_name: Option<String>,
    search_query: Option<String>,
    page_index: Option<usize>,
    page_size: Option<usize>,
) -> Result<TabularPage, AppError> {
    let target_sheet = sheet_name.unwrap_or_default();
    let query_text = search_query.unwrap_or_default();
    let target_page = page_index.unwrap_or(1);
    let rows_per_page = page_size.unwrap_or(DEFAULT_PAGE_SIZE_ROWS);

    run_blocking(move || {
        let cache_state = app.state::<TabularCacheState>();
        excel_engine::query_excel_page(
            &cache_state,
            &path,
            &target_sheet,
            &query_text,
            target_page,
            rows_per_page,
        )
    })
    .await
}

#[tauri::command]
pub async fn patch_xlsx_cells(
    app: tauri::AppHandle,
    source_path: String,
    target_path: Option<String>,
    edits: Vec<XlsxCellEdit>,
) -> Result<(), AppError> {
    run_blocking(move || {
        let cache_state = app.state::<TabularCacheState>();
        excel_engine::patch_xlsx_cells(&cache_state, &source_path, target_path.as_deref(), edits)
    })
    .await
}

async fn run_blocking<T, F>(task: F) -> Result<T, AppError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, AppError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?
}
