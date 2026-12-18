import type { Component } from 'svelte';
import type { CursorPosition, DocumentTab, OutlineHeading } from './document';

export type ViewerId = 'text' | 'markdown' | 'csv' | 'excel' | 'word' | 'pdf';

export type SavePolicy = 'direct' | 'copy-only' | 'none';

export interface ViewerHandle {
  triggerSearch?: () => void;
  triggerGotoLine?: () => void;
  save?: (options?: { saveAsCopy?: boolean }) => Promise<boolean>;
  getExportHtml?: () => string;
  getPlainText?: () => Promise<string> | string;
  print?: () => Promise<void>;
  scrollToHeading?: (heading: OutlineHeading) => void;
}

export interface ViewerProps {
  tab: DocumentTab;
  isReadOnly: boolean;
  isDark: boolean;
  isWordWrapEnabled: boolean;
  isInvisiblesVisible: boolean;
  onRegisterHandle: (handle: ViewerHandle | null) => void;
  onContentChange: (newContent: string) => void;
  onBinaryBytesChange: (nextBytes: Uint8Array) => void;
  onDirtyChange: (isDirty: boolean) => void;
  onFilePathChange: (newPath: string) => void;
  onCursorChange: (position: CursorPosition) => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
  onOpenExport?: () => void;
}

export interface ViewerPlugin {
  id: ViewerId;
  labelKey:
    | 'viewer_text'
    | 'viewer_markdown'
    | 'viewer_csv'
    | 'viewer_excel'
    | 'viewer_word'
    | 'viewer_pdf';
  extensions: readonly string[];
  isDefaultForExtensions: readonly string[];
  supportsEdit: boolean;
  savePolicy: SavePolicy;
  load: () => Promise<{ default: Component<ViewerProps> }>;
}
