<script lang="ts">
  import type { Component } from 'svelte';
  import { untrack } from 'svelte';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { isTabReadOnly } from '$lib/state/tabs.svelte';
  import type { CursorPosition, DocumentTab } from '$lib/types/document';
  import type { ViewerHandle, ViewerId, ViewerProps } from '$lib/types/viewer';
  import { getViewerPlugin } from '$lib/viewers/registry';

  interface Props {
    tab: DocumentTab | undefined;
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

  let props: Props = $props();

  const loadedComponentCache = new Map<ViewerId, Component<ViewerProps>>();
  const runViewerLoad = createLatestOnly();

  let activeViewerComponent = $state<Component<ViewerProps> | null>(null);
  let loadError = $state<string | null>(null);
  let lastLoadedViewerId = $state<ViewerId | null>(null);

  async function resolveViewerComponent(viewerId: ViewerId): Promise<void> {
    const cached = loadedComponentCache.get(viewerId);
    if (cached) {
      activeViewerComponent = cached;
      loadError = null;
      return;
    }

    loadError = null;
    try {
      const loaded = await runViewerLoad(async () => {
        const plugin = getViewerPlugin(viewerId);
        const mod = await plugin.load();
        return mod.default;
      });
      loadedComponentCache.set(viewerId, loaded);
      activeViewerComponent = loaded;
    } catch (reason) {
      if (!isAbortError(reason)) {
        loadError = String(reason);
      }
    }
  }

  $effect(() => {
    const targetViewerId = props.tab?.viewerId;
    if (!targetViewerId || targetViewerId === lastLoadedViewerId) return;
    lastLoadedViewerId = targetViewerId;
    untrack(() => resolveViewerComponent(targetViewerId));
  });
</script>

<section class="viewer-host">
  {#if loadError}
    <div class="host-state error">{loadError}</div>
  {:else if props.tab && activeViewerComponent}
    {@const ActiveViewer = activeViewerComponent}
    <ActiveViewer
      tab={props.tab}
      isReadOnly={isTabReadOnly(props.tab)}
      isDark={props.isDark}
      isWordWrapEnabled={props.isWordWrapEnabled}
      isInvisiblesVisible={props.isInvisiblesVisible}
      onRegisterHandle={props.onRegisterHandle}
      onContentChange={props.onContentChange}
      onBinaryBytesChange={props.onBinaryBytesChange}
      onDirtyChange={props.onDirtyChange}
      onFilePathChange={props.onFilePathChange}
      onCursorChange={props.onCursorChange}
      onNotify={props.onNotify}
      onOpenExport={props.onOpenExport}
    />
  {:else}
    <div class="host-state">{t('loading_doc')}</div>
  {/if}
</section>

<style>
  .viewer-host {
    flex: 1;
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    position: relative;
    background: var(--canvas-bg);
  }

  .host-state {
    padding: 48px;
    text-align: center;
    color: var(--text-muted);
    font-size: 13px;
  }

  .host-state.error {
    color: var(--danger-color);
  }
</style>
