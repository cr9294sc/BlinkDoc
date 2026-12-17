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
  onOpenRecents: () => void;
  onToggleEditMode: () => void;
  onToggleWordWrap: () => void;
  onToggleInvisibles: () => void;
  onCycleTab: (direction: 'next' | 'prev') => void;
}

export function createShortcutHandler(actions: ShortcutActions): (event: KeyboardEvent) => void {
  return (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();

    if (event.ctrlKey && event.shiftKey && key === 'n') {
      event.preventDefault();
      actions.onNewWindow();
      return;
    }
    if (event.ctrlKey && event.shiftKey && key === 's') {
      event.preventDefault();
      actions.onSaveAsCopy();
      return;
    }
    if (event.ctrlKey && key === 'n') {
      event.preventDefault();
      actions.onNewTab();
      return;
    }
    if (event.ctrlKey && key === 'o') {
      event.preventDefault();
      actions.onOpenFile();
      return;
    }
    if (event.ctrlKey && key === 's') {
      event.preventDefault();
      actions.onSaveFile();
      return;
    }
    if (event.ctrlKey && key === 'w') {
      event.preventDefault();
      actions.onCloseActiveTab();
      return;
    }
    if (event.ctrlKey && key === 'f') {
      event.preventDefault();
      actions.onFind();
      return;
    }
    if (event.ctrlKey && key === 'g') {
      event.preventDefault();
      actions.onGotoLine();
      return;
    }
    if (event.ctrlKey && key === 'e') {
      event.preventDefault();
      actions.onOpenExport();
      return;
    }
    if (event.ctrlKey && key === 'r') {
      event.preventDefault();
      actions.onOpenRecents();
      return;
    }
    if (event.altKey && key === 'e') {
      event.preventDefault();
      actions.onToggleEditMode();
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
