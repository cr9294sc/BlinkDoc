import { getCurrentWindow } from '@tauri-apps/api/window';
import { t } from '$lib/i18n/index.svelte';
import { confirmActionDialog, fetchStartupArgs, listenOpenFileEvent } from '$lib/services/ipc';

export async function mountWindowLifecycle(options: {
  onOpenFilePath: (filePath: string) => Promise<void>;
  onOpenDroppedPaths: (paths: string[]) => Promise<void>;
  onDragHoverChange: (isHovering: boolean) => void;
  shouldConfirmClose: () => boolean;
}): Promise<() => void> {
  const openParam = new URLSearchParams(window.location.search).get('open');
  if (openParam) {
    await options.onOpenFilePath(openParam);
  } else {
    const cliArgs = await fetchStartupArgs().catch(() => []);
    if (cliArgs[1] && !cliArgs[1].startsWith('--')) {
      await options.onOpenFilePath(cliArgs[1]);
    }
  }

  const unlistenCli = await listenOpenFileEvent((filePath) => {
    void options.onOpenFilePath(filePath);
  }).catch(() => () => {});

  let appWindow: ReturnType<typeof getCurrentWindow> | null = null;
  try {
    appWindow = getCurrentWindow();
  } catch {
    appWindow = null;
  }

  if (appWindow) {
    await appWindow
      .onCloseRequested(async (event) => {
        if (!options.shouldConfirmClose()) return;
        event.preventDefault();
        if (await confirmActionDialog(t('close_dirty_prompt'), t('unsaved'))) {
          await appWindow.destroy();
        }
      })
      .catch(() => {});

    await appWindow
      .onDragDropEvent(async (event) => {
        options.onDragHoverChange(
          event.payload.type === 'enter' || event.payload.type === 'over',
        );
        if (event.payload.type === 'drop' && event.payload.paths?.length) {
          await options.onOpenDroppedPaths(event.payload.paths);
        }
      })
      .catch(() => {});
  }

  return unlistenCli;
}
