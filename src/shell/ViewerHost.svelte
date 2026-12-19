<script lang="ts">
  import type { Component } from 'svelte';
  import { untrack } from 'svelte';
  import { t } from '$lib/i18n/index.svelte';
  import { isTabReadOnly } from '$lib/state/tabs.svelte';
  import type { CursorPosition, DocumentTab } from '$lib/types/document';
  import type { ViewerHandle, ViewerId, ViewerProps } from '$lib/types/viewer';
  import { getViewerPlugin } from '$lib/viewers/registry';

  const MAX_KEEP_ALIVE_TABS = 5;

  interface Props {
    tabs: DocumentTab[];
    activeTabId: string;
    isDark: boolean;
    isWordWrapEnabled: boolean;
    isInvisiblesVisible: boolean;
    onRegisterTabHandle: (tabId: string, handle: ViewerHandle | null) => void;
    onTabContentChange: (tabId: string, newContent: string) => void;
    onTabBinaryBytesChange: (tabId: string, nextBytes: Uint8Array) => void;
    onTabDirtyChange: (tabId: string, isDirty: boolean) => void;
    onTabFilePathChange: (tabId: string, newPath: string) => void;
    onTabCursorChange: (tabId: string, position: CursorPosition) => void;
    onNotify: (message: string, variant?: 'success' | 'error') => void;
    onPrintDocument?: () => void;
  }

  let props: Props = $props();

  let componentByViewerId = $state<Partial<Record<ViewerId, Component<ViewerProps>>>>({});
  let loadErrorByViewerId = $state<Partial<Record<ViewerId, string>>>({});
  let lruKeepAliveIds = $state<string[]>([]);
  const loadingViewerIds = new Set<ViewerId>();

  function isLightweightKeepAliveTab(candidate: DocumentTab): boolean {
    if (candidate.isLargeText) return false;
    return (
      candidate.viewerId === 'text' ||
      candidate.viewerId === 'markdown' ||
      candidate.viewerId === 'word'
    );
  }

  async function ensureViewerLoaded(viewerId: ViewerId): Promise<void> {
    if (componentByViewerId[viewerId] || loadingViewerIds.has(viewerId)) return;
    loadingViewerIds.add(viewerId);
    try {
      const plugin = getViewerPlugin(viewerId);
      const mod = await plugin.load();
      componentByViewerId = { ...componentByViewerId, [viewerId]: mod.default };
    } catch (reason) {
      loadErrorByViewerId = { ...loadErrorByViewerId, [viewerId]: String(reason) };
    } finally {
      loadingViewerIds.delete(viewerId);
    }
  }

  let mountedTabs = $derived.by(() => {
    const keepSet = new Set(lruKeepAliveIds);
    return props.tabs.filter(
      (candidate) =>
        candidate.id === props.activeTabId ||
        (isLightweightKeepAliveTab(candidate) && keepSet.has(candidate.id)),
    );
  });

  $effect(() => {
    const currentId = props.activeTabId;
    const validTabIds = new Set(props.tabs.map((candidate) => candidate.id));
    const lightweightById = new Set(
      props.tabs.filter(isLightweightKeepAliveTab).map((candidate) => candidate.id),
    );

    untrack(() => {
      const pruned = lruKeepAliveIds.filter(
        (id) => id !== currentId && validTabIds.has(id) && lightweightById.has(id),
      );
      if (lightweightById.has(currentId)) {
        lruKeepAliveIds = [currentId, ...pruned].slice(0, MAX_KEEP_ALIVE_TABS);
      } else {
        lruKeepAliveIds = pruned.slice(0, MAX_KEEP_ALIVE_TABS);
      }
    });
  });

  $effect(() => {
    const neededViewerIds = new Set(mountedTabs.map((candidate) => candidate.viewerId));
    for (const viewerId of neededViewerIds) {
      if (!componentByViewerId[viewerId]) {
        untrack(() => void ensureViewerLoaded(viewerId));
      }
    }
  });
</script>

<section class="viewer-host">
  {#if mountedTabs.length === 0}
    <div class="host-state">{t('loading_doc')}</div>
  {:else}
    {#each mountedTabs as mountedTab (mountedTab.id)}
      {@const isActive = mountedTab.id === props.activeTabId}
      {@const viewerComponent = componentByViewerId[mountedTab.viewerId]}
      {@const viewerError = loadErrorByViewerId[mountedTab.viewerId]}
      <div class="viewer-pane-slot" class:hidden-pane={!isActive}>
        {#if viewerError}
          <div class="host-state error">{viewerError}</div>
        {:else if viewerComponent}
          {@const ActiveViewer = viewerComponent}
          <ActiveViewer
            tab={mountedTab}
            isReadOnly={isTabReadOnly(mountedTab)}
            isDark={props.isDark}
            isWordWrapEnabled={props.isWordWrapEnabled}
            isInvisiblesVisible={props.isInvisiblesVisible}
            onRegisterHandle={(handle) => props.onRegisterTabHandle(mountedTab.id, handle)}
            onContentChange={(nextContent) => props.onTabContentChange(mountedTab.id, nextContent)}
            onBinaryBytesChange={(nextBytes) => props.onTabBinaryBytesChange(mountedTab.id, nextBytes)}
            onDirtyChange={(isDirty) => props.onTabDirtyChange(mountedTab.id, isDirty)}
            onFilePathChange={(newPath) => props.onTabFilePathChange(mountedTab.id, newPath)}
            onCursorChange={(pos) => props.onTabCursorChange(mountedTab.id, pos)}
            onNotify={props.onNotify}
            onPrintDocument={props.onPrintDocument}
          />
        {:else}
          <div class="host-state">{t('loading_doc')}</div>
        {/if}
      </div>
    {/each}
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

  .viewer-pane-slot {
    flex: 1;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .viewer-pane-slot.hidden-pane {
    display: none;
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
