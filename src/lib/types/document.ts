import type { ViewerId } from './viewer';

export type LineEndingStyle = 'CRLF' | 'LF';
export type ThemePreference = 'dark' | 'light';
export type LocaleCode = 'zh-CN' | 'en';
export type ReadOnlyReason =
  | 'pdf'
  | 'large-file'
  | 'legacy-binary'
  | 'permission-denied'
  | 'user-locked';

export interface CursorPosition {
  line: number;
  col: number;
  selectionLen: number;
}

export interface FileProbe {
  filePath: string;
  fileSizeBytes: number;
  isBinary: boolean;
  isLargeText: boolean;
  isReadOnly: boolean;
  modifiedMs: number;
  lineEnding: LineEndingStyle;
  estimatedLines: number;
}

export interface TextWindow {
  startLine: number;
  totalLines: number;
  lines: string[];
  hasMore: boolean;
}

export interface TabularRow {
  rowIndex: number;
  cells: string[];
}

export interface TabularPage {
  headers: string[];
  rows: TabularRow[];
  pageIndex: number;
  pageSize: number;
  totalRows: number;
  totalMatchedRows: number;
  totalColumns: number;
  sheetStartRow?: number;
  sheetStartCol?: number;
}

export interface XlsxCellEdit {
  sheetName: string;
  row: number;
  col: number;
  value: string;
}

export interface DocxParagraphEdit {
  paragraphIndex: number;
  originalText: string;
  newText: string;
}

export interface OutlineHeading {
  id: string;
  level: number;
  text: string;
  line?: number;
  paragraphIndex?: number;
}

export interface CellPatch {
  rowIndex: number;
  colIndex: number;
  value: string;
}

export interface ExcelSheetSummary {
  sheetNames: string[];
  activeSheet: string;
}

export interface WorkspaceFileEntry {
  name: string;
  relativePath: string;
  fullPath: string;
  ext: string;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isDir: boolean;
  ext: string;
  isHidden: boolean;
  isNoise: boolean;
}

export interface FlattenedTreeNode {
  entry: DirectoryEntry;
  depth: number;
  isExpanded: boolean;
  isLoading: boolean;
}

export interface DocumentTab {
  id: string;
  title: string;
  filePath: string | null;
  content: string;
  originalContent: string;
  binaryBytes: Uint8Array | null;
  extension: string;
  fileSizeBytes: number;
  isLargeText: boolean;
  isBinaryDocument: boolean;
  isFileReadOnly: boolean;
  isUserLocked: boolean;
  isDirty: boolean;
  isPinned: boolean;
  modifiedMs: number;
  hasExternalModification: boolean;
  reloadVersion: number;
  viewerId: ViewerId;
  lineEnding: LineEndingStyle;
  encoding: string;
  cursorPos: CursorPosition;
}
