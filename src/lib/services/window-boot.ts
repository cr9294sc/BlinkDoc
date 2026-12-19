import type { UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { t } from '$lib/i18n/index.svelte';
import { confirmActionDialog, fetchStartupArgs, listenOpenFileEvent } from '$lib/services/ipc';

export async function mountWindowLifecycle(options: {
  onOpenFilePath: (filePath: string) => Promise<void>;
  onOpenDroppedPaths: (paths: string[]) => Promise<void>;
  onDragHoverChange: (isHovering: boolean) => void;
  shouldConfirmClose: () => boolean;
}): Promise<() => void> {
  let appWindow: ReturnType<typeof getCurrentWindow> | null = null;
  try {
    appWindow = getCurrentWindow();
  } catch {
    // Browser-only dev sessions do not run inside a native Tauri window container.
    appWindow = null;
  }

  const openParam = new URLSearchParams(window.location.search).get('open');
  const isMainWindow = !appWindow || appWindow.label === 'main';
  if (openParam) {
    await options.onOpenFilePath(openParam);
  } else if (isMainWindow) {
    // Non-Tauri browser dev preview lacks `startup_args`; fall back cleanly to empty args.
    const cliArgs = await fetchStartupArgs().catch(() => []);
    if (cliArgs[1] && !cliArgs[1].startsWith('--')) {
      await options.onOpenFilePath(cliArgs[1]);
    }
  }

  const unlisteners: UnlistenFn[] = [];

  // Event listener registration can fail under stripped browser mocks; return a no-op unlisten.
  const unlistenCli = await listenOpenFileEvent((filePath) => {
    void options.onOpenFilePath(filePath);
  }).catch(() => () => {});
  unlisteners.push(unlistenCli);

  if (appWindow) {
    const unlistenClose = await appWindow
      .onCloseRequested(async (event) => {
        if (!options.shouldConfirmClose()) return;
        event.preventDefault();
        if (await confirmActionDialog(t('close_dirty_prompt'), t('unsaved'))) {
          await appWindow.destroy();
        }
      })
      // Window close hooks are unsupported in browser mock windows.
      .catch(() => null);
    if (unlistenClose) {
      unlisteners.push(unlistenClose);
    }

    const unlistenDragDrop = await appWindow
      .onDragDropEvent(async (event) => {
        options.onDragHoverChange(
          event.payload.type === 'enter' || event.payload.type === 'over',
        );
        if (event.payload.type === 'drop' && event.payload.paths?.length) {
          await options.onOpenDroppedPaths(event.payload.paths);
        }
      })
      // Native drag-drop events are unavailable outside the Tauri webview host.
      .catch(() => null);
    if (unlistenDragDrop) {
      unlisteners.push(unlistenDragDrop);
    }
  }

  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}
