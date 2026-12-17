import type { ViewerId } from './viewer';

export type LineEndingStyle = 'CRLF' | 'LF';
export type ThemePreference = 'dark' | 'light';
export type LocaleCode = 'zh-CN' | 'en';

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

export interface RecentDocument {
  filePath: string;
  fileName: string;
  openedAtMs: number;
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
  isDirty: boolean;
  isPinned: boolean;
  isEditing: boolean;
  viewerId: ViewerId;
  lineEnding: LineEndingStyle;
  encoding: string;
  cursorPos: CursorPosition;
}
