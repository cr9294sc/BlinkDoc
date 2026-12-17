<script lang="ts">
  import type { Component } from 'svelte';
  import { untrack } from 'svelte';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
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
    onDirtyChange: (isDirty: boolean) => void;
    onFilePathChange: (newPath: string) => void;
    onCursorChange: (position: CursorPosition) => void;
    onRequestEditMode: (isEditing: boolean) => void;
    onNotify: (message: string, variant?: 'success' | 'error') => void;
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

<div class="viewer-host">
  {#if loadError}
    <div class="host-state error">{loadError}</div>
  {:else if props.tab && activeViewerComponent}
    {@const ActiveViewer = activeViewerComponent}
    <ActiveViewer
      tab={props.tab}
      isEditing={props.tab.isEditing}
      isDark={props.isDark}
      isWordWrapEnabled={props.isWordWrapEnabled}
      isInvisiblesVisible={props.isInvisiblesVisible}
      onRegisterHandle={props.onRegisterHandle}
      onContentChange={props.onContentChange}
      onDirtyChange={props.onDirtyChange}
      onFilePathChange={props.onFilePathChange}
      onCursorChange={props.onCursorChange}
      onRequestEditMode={props.onRequestEditMode}
      onNotify={props.onNotify}
    />
  {:else}
    <div class="host-state">{t('loading_doc')}</div>
  {/if}
</div>

<style>
  .viewer-host {
    flex: 1;
    width: 100%;
    overflow: hidden;
    position: relative;
  }

  .host-state {
    padding: 48px;
    text-align: center;
    color: #94a3b8;
    font-size: 13px;
  }

  .host-state.error {
    color: #f87171;
  }
</style>
