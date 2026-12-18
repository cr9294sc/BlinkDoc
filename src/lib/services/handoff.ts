import { getCurrentWindow } from '@tauri-apps/api/window';
import { t } from '$lib/i18n/index.svelte';
import { confirmActionDialog, openWithDefaultApp } from '$lib/services/ipc';
import { hasAnyUnsavedTab } from '$lib/state/tabs.svelte';
import { showToast } from '$lib/state/toast.svelte';

const HANDOFF_EXIT_DELAY_MS = 120;

export async function handoffToDefaultAppAndClose(filePath: string): Promise<boolean> {
  if (!filePath) return false;

  if (hasAnyUnsavedTab()) {
    const shouldDiscardAndExit = await confirmActionDialog(
      t('handoff_dirty_prompt'),
      t('unsaved'),
    );
    if (!shouldDiscardAndExit) {
      return false;
    }
  }

  try {
    await openWithDefaultApp(filePath);
  } catch (reason) {
    showToast(`${t('error_open')}: ${String(reason)}`, 'error');
    return false;
  }

  const isDevBrowserMock = typeof window !== 'undefined' && '__BLINKDOC_TEST__' in window;
  if (!isDevBrowserMock && typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, HANDOFF_EXIT_DELAY_MS);
    });
    await getCurrentWindow().destroy();
    return true;
  }

  if (typeof document !== 'undefined') {
    document.documentElement.dataset.handoffExited = filePath;
  }
  showToast(t('handoff_closing_toast'), 'success');
  return true;
}
