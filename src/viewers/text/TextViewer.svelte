<script lang="ts">
  import type { Component } from 'svelte';
  import { onDestroy, untrack } from 'svelte';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { fetchTextWindow } from '$lib/services/ipc';
  import type { ViewerProps } from '$lib/types/viewer';
  import FindBar from '../shared/FindBar.svelte';
  import VirtualLines from '../shared/VirtualLines.svelte';
  import type { CodeMirrorPaneHandle, CodeMirrorPaneProps } from './CodeMirrorPane.svelte';

  const LARGE_TEXT_WINDOW_LINES = 2000;

  let {
    tab,
    isReadOnly,
    isDark,
    isWordWrapEnabled,
    isInvisiblesVisible,
    onRegisterHandle,
    onContentChange,
    onCursorChange,
    onNotify,
  }: ViewerProps = $props();

  let editorPaneComponent = $state<Component<CodeMirrorPaneProps> | null>(null);
  let editorPaneHandle = $state<CodeMirrorPaneHandle | null>(null);
  let virtualLinesRef = $state<{ scrollToLineIndex?: (idx: number) => void } | null>(null);
  let findBarRef = $state<{ focusInput?: () => Promise<void> } | null>(null);

  let windowedLines = $state<string[]>([]);
  let hasMoreWindowLines = $state(false);
  let isLoadingMore = $state(false);
  let loadedFilePath = '';

  let isFindVisible = $state(false);
  let searchQuery = $state('');
  let activeMatchIdx = $state(0);

  const runWindowLoad = createLatestOnly();

  let isDirectEditable = $derived(!isReadOnly && !tab.isLargeText);

  let readOnlyLines = $derived.by(() => {
    if (tab.isLargeText) return windowedLines;
    return tab.content ? tab.content.split(/\r?\n/) : [''];
  });

  let matchedLineIndices = $derived.by(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    const matches: number[] = [];
    for (let idx = 0; idx < readOnlyLines.length; idx++) {
      if (readOnlyLines[idx].toLowerCase().includes(query)) {
        matches.push(idx);
      }
    }
    return matches;
  });

  let activeMatchLine = $derived(
    matchedLineIndices.length > 0 ? (matchedLineIndices[activeMatchIdx] ?? -1) : -1,
  );

  async function loadInitialWindow(filePath: string): Promise<void> {
    try {
      const windowSlice = await runWindowLoad(async () =>
        fetchTextWindow(filePath, 0, LARGE_TEXT_WINDOW_LINES),
      );
      windowedLines = windowSlice.lines;
      hasMoreWindowLines = windowSlice.hasMore;
    } catch (reason) {
      if (!isAbortError(reason)) {
        windowedLines = [String(reason)];
      }
    }
  }

  async function loadNextWindow(): Promise<void> {
    if (!tab.filePath || !hasMoreWindowLines || isLoadingMore) return;
    const expectedPath = tab.filePath;
    const expectedReloadVersion = tab.reloadVersion;
    isLoadingMore = true;
    try {
      const nextSlice = await fetchTextWindow(
        expectedPath,
        windowedLines.length,
        LARGE_TEXT_WINDOW_LINES,
      );
      if (tab.filePath !== expectedPath || tab.reloadVersion !== expectedReloadVersion) {
        return;
      }
      windowedLines = [...windowedLines, ...nextSlice.lines];
      hasMoreWindowLines = nextSlice.hasMore;
    } catch (reason) {
      onNotify(String(reason), 'error');
    } finally {
      isLoadingMore = false;
    }
  }

  async function ensureEditorLoaded(): Promise<void> {
    if (editorPaneComponent) return;
    const mod = await import('./CodeMirrorPane.svelte');
    editorPaneComponent = mod.default;
  }

  function stepMatch(delta: number): void {
    if (matchedLineIndices.length === 0) return;
    activeMatchIdx = (activeMatchIdx + delta + matchedLineIndices.length) % matchedLineIndices.length;
    virtualLinesRef?.scrollToLineIndex?.(matchedLineIndices[activeMatchIdx]);
  }

  $effect(() => {
    const loadKey = `${tab.filePath ?? ''}:${tab.reloadVersion}`;
    if (tab.isLargeText && tab.filePath && loadKey !== loadedFilePath) {
      loadedFilePath = loadKey;
      untrack(() => loadInitialWindow(tab.filePath as string));
    }
  });

  $effect(() => {
    if (isDirectEditable) {
      untrack(() => ensureEditorLoaded());
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        if (isDirectEditable && editorPaneHandle) {
          editorPaneHandle.triggerSearch();
          return;
        }
        isFindVisible = true;
        findBarRef?.focusInput?.();
      },
      triggerGotoLine: () => {
        editorPaneHandle?.triggerGotoLine();
      },
      getPlainText: () => (tab.isLargeText ? windowedLines.join('\n') : tab.content),
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="text-viewer-root">
  {#if isDirectEditable && editorPaneComponent}
    {@const ActiveCodeMirror = editorPaneComponent}
    <ActiveCodeMirror
      content={tab.content}
      extension={tab.extension}
      {isDark}
      {isWordWrapEnabled}
      {isInvisiblesVisible}
      {onContentChange}
      {onCursorChange}
      onRegisterPaneHandle={(handle) => (editorPaneHandle = handle)}
    />
  {:else}
    <FindBar
      bind:this={findBarRef}
      isVisible={isFindVisible}
      query={searchQuery}
      matchCount={matchedLineIndices.length}
      activeMatchIndex={activeMatchIdx}
      onQueryChange={(nextQuery) => {
        searchQuery = nextQuery;
        activeMatchIdx = 0;
        if (matchedLineIndices.length > 0) {
          virtualLinesRef?.scrollToLineIndex?.(matchedLineIndices[0]);
        }
      }}
      onPrevious={() => stepMatch(-1)}
      onNext={() => stepMatch(1)}
      onClose={() => {
        isFindVisible = false;
        searchQuery = '';
      }}
    />
    <VirtualLines
      bind:this={virtualLinesRef}
      lines={readOnlyLines}
      {isWordWrapEnabled}
      activeMatchLineIndex={activeMatchLine}
      hasMoreLines={tab.isLargeText && hasMoreWindowLines}
      {isLoadingMore}
      onLoadMore={loadNextWindow}
    />
  {/if}
</div>

<style>
  .text-viewer-root {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--canvas-bg);
  }
</style>
