import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { ask, open, save } from '@tauri-apps/plugin-dialog';
import type {
  CellPatch,
  DirectoryEntry,
  DocxParagraphEdit,
  ExcelSheetSummary,
  FileProbe,
  TabularPage,
  TextWindow,
  WorkspaceFileEntry,
  XlsxCellEdit,
} from '$lib/types/document';

export type IpcErrorCode =
  | 'INVALID_PATH'
  | 'NOT_FOUND'
  | 'NOT_A_FILE'
  | 'NOT_A_DIRECTORY'
  | 'ALREADY_EXISTS'
  | 'BINARY_FILE'
  | 'TOO_LARGE'
  | 'FILE_LOCKED'
  | 'PERMISSION_DENIED'
  | 'PARSE_ERROR'
  | 'WINDOW_ERROR'
  | 'IO_ERROR';

export class DocumentIpcError extends Error {
  readonly code: IpcErrorCode;

  constructor(code: IpcErrorCode, message: string) {
    super(message);
    this.name = 'DocumentIpcError';
    this.code = code;
  }
}

function toDocumentIpcError(reason: unknown): DocumentIpcError {
  if (reason instanceof DocumentIpcError) {
    return reason;
  }
  if (typeof reason === 'object' && reason !== null && 'message' in reason) {
    const candidate = reason as { code?: string; message?: unknown };
    const code = (candidate.code || 'IO_ERROR') as IpcErrorCode;
    return new DocumentIpcError(code, String(candidate.message || 'Unknown error'));
  }
  if (typeof reason === 'string') {
    try {
      const parsed = JSON.parse(reason) as { code?: string; message?: string };
      if (parsed && typeof parsed.message === 'string') {
        return new DocumentIpcError((parsed.code || 'IO_ERROR') as IpcErrorCode, parsed.message);
      }
    } catch {
      return new DocumentIpcError('IO_ERROR', reason);
    }
  }
  return new DocumentIpcError('IO_ERROR', String(reason));
}

async function invokeChecked<T>(command: string, payload?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, payload);
  } catch (reason) {
    throw toDocumentIpcError(reason);
  }
}

export async function fetchFileProbe(filePath: string): Promise<FileProbe> {
  return invokeChecked<FileProbe>('probe_file', { path: filePath });
}

export async function fetchFileMtime(filePath: string): Promise<number> {
  return invokeChecked<number>('get_file_mtime', { path: filePath });
}

export async function fetchTextDocument(filePath: string): Promise<string> {
  return invokeChecked<string>('read_text_file', { path: filePath });
}

export async function fetchTextWindow(
  filePath: string,
  startLine: number,
  lineCount: number,
): Promise<TextWindow> {
  return invokeChecked<TextWindow>('read_text_file_window', {
    path: filePath,
    startLine,
    lineCount,
  });
}

export async function fetchBinaryDocument(filePath: string): Promise<Uint8Array> {
  try {
    const buffer = await invoke<ArrayBuffer>('read_binary_file', { path: filePath });
    return new Uint8Array(buffer);
  } catch (reason) {
    throw toDocumentIpcError(reason);
  }
}

export async function saveTextDocument(filePath: string, content: string): Promise<void> {
  await invokeChecked<void>('save_text_file', { path: filePath, content });
}

export async function saveBinaryDocument(filePath: string, bytes: Uint8Array): Promise<void> {
  try {
    await invoke<void>('save_binary_file', bytes, {
      headers: {
        'x-file-path': encodeURIComponent(filePath),
      },
    });
  } catch (reason) {
    throw toDocumentIpcError(reason);
  }
}

export async function queryCsvPage(options: {
  filePath: string;
  searchQuery?: string;
  pageIndex?: number;
  pageSize?: number;
}): Promise<TabularPage> {
  return invokeChecked<TabularPage>('query_csv_page', {
    path: options.filePath,
    searchQuery: options.searchQuery ?? '',
    pageIndex: options.pageIndex ?? 1,
    pageSize: options.pageSize ?? 200,
  });
}

export async function applyCsvPatches(options: {
  sourcePath: string;
  targetPath: string;
  patches: CellPatch[];
}): Promise<void> {
  await invokeChecked<void>('apply_csv_patches', {
    sourcePath: options.sourcePath,
    targetPath: options.targetPath,
    patches: options.patches,
  });
}

export async function queryExcelSheets(filePath: string): Promise<ExcelSheetSummary> {
  return invokeChecked<ExcelSheetSummary>('list_excel_sheets', { path: filePath });
}

export async function queryExcelPage(options: {
  filePath: string;
  sheetName?: string;
  searchQuery?: string;
  pageIndex?: number;
  pageSize?: number;
}): Promise<TabularPage> {
  return invokeChecked<TabularPage>('query_excel_page', {
    path: options.filePath,
    sheetName: options.sheetName ?? '',
    searchQuery: options.searchQuery ?? '',
    pageIndex: options.pageIndex ?? 1,
    pageSize: options.pageSize ?? 200,
  });
}

export async function patchXlsxCells(options: {
  sourcePath: string;
  targetPath?: string | null;
  edits: XlsxCellEdit[];
}): Promise<void> {
  await invokeChecked<void>('patch_xlsx_cells', {
    sourcePath: options.sourcePath,
    targetPath: options.targetPath ?? null,
    edits: options.edits,
  });
}

export async function patchDocxParagraphs(options: {
  sourcePath: string;
  targetPath?: string | null;
  edits: DocxParagraphEdit[];
}): Promise<void> {
  await invokeChecked<void>('patch_docx_paragraphs', {
    sourcePath: options.sourcePath,
    targetPath: options.targetPath ?? null,
    edits: options.edits,
  });
}

export async function fetchStartupArgs(): Promise<string[]> {
  return invokeChecked<string[]>('startup_args');
}

export async function openDocumentWindow(options?: {
  initialPath?: string | null;
  x?: number | null;
  y?: number | null;
}): Promise<void> {
  await invokeChecked<void>('open_document_window', {
    initialPath: options?.initialPath ?? null,
    x: options?.x ?? null,
    y: options?.y ?? null,
  });
}

export async function revealInExplorer(filePath: string): Promise<void> {
  await invokeChecked<void>('reveal_in_explorer', { path: filePath });
}

export async function openParentFolder(filePath: string): Promise<void> {
  await invokeChecked<void>('open_parent_folder', { path: filePath });
}

export async function openWithDefaultApp(filePath: string): Promise<void> {
  await invokeChecked<void>('open_with_default_app', { path: filePath });
}

export async function queryDirectoryEntries(directoryPath: string): Promise<DirectoryEntry[]> {
  return invokeChecked<DirectoryEntry[]>('read_dir_entries', { path: directoryPath });
}

export async function scanWorkspaceFiles(rootPath: string): Promise<WorkspaceFileEntry[]> {
  return invokeChecked<WorkspaceFileEntry[]>('scan_workspace_files', { rootPath });
}

export async function queryIsDirectory(targetPath: string): Promise<boolean> {
  return invokeChecked<boolean>('is_directory', { path: targetPath });
}

export async function createWorkspaceFile(
  parentDir: string,
  fileName: string,
): Promise<DirectoryEntry> {
  return invokeChecked<DirectoryEntry>('create_file', { parentDir, fileName });
}

export async function createWorkspaceDirectory(
  parentDir: string,
  dirName: string,
): Promise<DirectoryEntry> {
  return invokeChecked<DirectoryEntry>('create_dir', { parentDir, dirName });
}

export async function renameWorkspaceEntry(
  oldPath: string,
  newName: string,
): Promise<DirectoryEntry> {
  return invokeChecked<DirectoryEntry>('rename_entry', { oldPath, newName });
}

export async function openFolderDialog(title: string): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title,
  });
  return typeof selected === 'string' ? selected : null;
}

export async function openDocumentDialog(title: string): Promise<string | null> {
  const selected = await open({
    multiple: false,
    title,
    filters: [
      {
        name: 'Supported Documents',
        extensions: [
          'md', 'markdown', 'txt', 'json', 'yaml', 'yml', 'toml', 'xml',
          'csv', 'tsv', 'log', 'ini', 'env', 'conf', 'js', 'ts', 'jsx',
          'tsx', 'html', 'htm', 'css', 'scss', 'py', 'rs', 'c', 'cpp', 'h',
          'hpp', 'sql', 'sh', 'bat', 'ps1', 'svg', 'pdf', 'xlsx', 'xls',
          'docx', 'doc', 'rtf',
        ],
      },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function saveDocumentDialog(options: {
  title: string;
  defaultPath: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}): Promise<string | null> {
  const selected = await save({
    title: options.title,
    defaultPath: options.defaultPath,
    filters: options.filters,
  });
  return typeof selected === 'string' ? selected : null;
}

export async function confirmActionDialog(message: string, title: string): Promise<boolean> {
  return ask(message, { title, kind: 'warning' });
}

export async function listenOpenFileEvent(
  onFilePath: (filePath: string) => void,
): Promise<UnlistenFn> {
  return listen<string>('open-file-from-cli', (event) => {
    if (event.payload) {
      onFilePath(event.payload);
    }
  });
}
