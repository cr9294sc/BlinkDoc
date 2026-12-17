import type { Component } from 'svelte';
import type { CursorPosition, DocumentTab } from './document';

export type ViewerId =
  | 'text'
  | 'markdown'
  | 'csv'
  | 'excel'
  | 'word'
  | 'pdf'
  | 'json-tree'
  | 'web-preview'
  | 'env-inspector'
  | 'log-analyzer';

export type SavePolicy = 'direct' | 'copy-only' | 'none';

export interface ViewerHandle {
  triggerSearch?: () => void;
  triggerGotoLine?: () => void;
  save?: (options?: { saveAsCopy?: boolean }) => Promise<boolean>;
  getExportHtml?: () => string;
  getPlainText?: () => Promise<string> | string;
  print?: () => Promise<void>;
}

export interface ViewerProps {
  tab: DocumentTab;
  isEditing: boolean;
  isDark: boolean;
  isWordWrapEnabled: boolean;
  isInvisiblesVisible: boolean;
  onRegisterHandle: (handle: ViewerHandle | null) => void;
  onContentChange: (newContent: string) => void;
  onDirtyChange: (isDirty: boolean) => void;
  onFilePathChange: (newPath: string) => void;
  onCursorChange: (position: CursorPosition) => void;
  onRequestEditMode: (isEditing: boolean) => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

export interface ViewerPlugin {
  id: ViewerId;
  labelKey:
    | 'viewer_text'
    | 'viewer_markdown'
    | 'viewer_csv'
    | 'viewer_excel'
    | 'viewer_word'
    | 'viewer_pdf'
    | 'viewer_json_tree'
    | 'viewer_web_preview'
    | 'viewer_env_inspector'
    | 'viewer_log_analyzer';
  extensions: readonly string[];
  isDefaultForExtensions: readonly string[];
  supportsEdit: boolean;
  savePolicy: SavePolicy;
  load: () => Promise<{ default: Component<ViewerProps> }>;
}
