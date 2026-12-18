export interface ShortcutActions {
  onOpenFile: () => void;
  onSaveFile: () => void;
  onSaveAsCopy: () => void;
  onNewTab: () => void;
  onNewWindow: () => void;
  onCloseActiveTab: () => void;
  onFind: () => void;
  onGotoLine: () => void;
  onOpenExport: () => void;
  onOpenFilePalette: () => void;
  onOpenCommandPalette: () => void;
  onToggleSidebar: () => void;
  onToggleWordWrap: () => void;
  onToggleInvisibles: () => void;
  onCycleTab: (direction: 'next' | 'prev') => void;
}

export function createShortcutHandler(actions: ShortcutActions): (event: KeyboardEvent) => void {
  return (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    const isPrimaryMod = event.ctrlKey || event.metaKey;

    if (isPrimaryMod && event.shiftKey && key === 'p') {
      event.preventDefault();
      actions.onOpenCommandPalette();
      return;
    }
    if (isPrimaryMod && key === 'p') {
      event.preventDefault();
      actions.onOpenFilePalette();
      return;
    }
    if (isPrimaryMod && event.shiftKey && key === 'n') {
      event.preventDefault();
      actions.onNewWindow();
      return;
    }
    if (isPrimaryMod && event.shiftKey && key === 's') {
      event.preventDefault();
      actions.onSaveAsCopy();
      return;
    }
    if (isPrimaryMod && key === 'n') {
      event.preventDefault();
      actions.onNewTab();
      return;
    }
    if (isPrimaryMod && key === 'o') {
      event.preventDefault();
      actions.onOpenFile();
      return;
    }
    if (isPrimaryMod && key === 's') {
      event.preventDefault();
      actions.onSaveFile();
      return;
    }
    if (isPrimaryMod && key === 'w') {
      event.preventDefault();
      actions.onCloseActiveTab();
      return;
    }
    if (isPrimaryMod && key === 'f') {
      event.preventDefault();
      actions.onFind();
      return;
    }
    if (isPrimaryMod && key === 'g') {
      event.preventDefault();
      actions.onGotoLine();
      return;
    }
    if (isPrimaryMod && key === 'e') {
      event.preventDefault();
      actions.onOpenExport();
      return;
    }
    if (isPrimaryMod && key === 'b') {
      event.preventDefault();
      actions.onToggleSidebar();
      return;
    }
    if (event.altKey && key === 'z') {
      event.preventDefault();
      actions.onToggleWordWrap();
      return;
    }
    if (event.altKey && key === 'w') {
      event.preventDefault();
      actions.onToggleInvisibles();
      return;
    }
    if (event.ctrlKey && event.key === 'Tab') {
      event.preventDefault();
      actions.onCycleTab(event.shiftKey ? 'prev' : 'next');
    }
  };
}
