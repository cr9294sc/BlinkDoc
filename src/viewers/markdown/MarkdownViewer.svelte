<script lang="ts">
  import type { Component } from 'svelte';
  import { onDestroy, untrack } from 'svelte';
  import { t } from '$lib/i18n/index.svelte';
  import type { ViewerProps } from '$lib/types/viewer';
  import FindBar from '../shared/FindBar.svelte';

  let {
    tab,
    isReadOnly,
    isDark,
    isWordWrapEnabled,
    isInvisiblesVisible,
    onRegisterHandle,
    onContentChange,
    onCursorChange,
  }: ViewerProps = $props();

  let renderedHtml = $state('');
  let editorPaneComponent = $state<Component<any> | null>(null);
  let editorPaneHandle = $state<{ triggerSearch: () => void; triggerGotoLine: () => void } | null>(
    null,
  );
  let previewContainer = $state<HTMLDivElement | null>(null);
  let findBarRef = $state<{ focusInput?: () => Promise<void> } | null>(null);

  let isFindVisible = $state(false);
  let searchQuery = $state('');
  let matchCount = $state(0);
  let activeMatchIdx = $state(0);

  async function renderMarkdown(source: string): Promise<void> {
    const [{ marked }, DOMPurifyModule] = await Promise.all([
      import('marked'),
      import('dompurify'),
    ]);
    const rawHtml = await marked.parse(source, { gfm: true, breaks: true });
    renderedHtml = DOMPurifyModule.default.sanitize(typeof rawHtml === 'string' ? rawHtml : '');
  }

  async function ensureEditorLoaded(): Promise<void> {
    if (editorPaneComponent) return;
    const mod = await import('../text/CodeMirrorPane.svelte');
    editorPaneComponent = mod.default;
  }

  function highlightMatches(query: string): void {
    if (!previewContainer) return;
    const cleanQuery = query.trim().toLowerCase();
    if (!cleanQuery) {
      matchCount = 0;
      return;
    }
    const text = previewContainer.innerText.toLowerCase();
    let count = 0;
    let cursor = 0;
    while ((cursor = text.indexOf(cleanQuery, cursor)) !== -1) {
      count += 1;
      cursor += cleanQuery.length;
    }
    matchCount = count;
    activeMatchIdx = 0;
  }

  $effect(() => {
    const currentText = tab.content;
    if (isReadOnly) {
      untrack(() => renderMarkdown(currentText));
    } else {
      untrack(() => ensureEditorLoaded());
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        if (!isReadOnly && editorPaneHandle) {
          editorPaneHandle.triggerSearch();
          return;
        }
        isFindVisible = true;
        findBarRef?.focusInput?.();
      },
      triggerGotoLine: () => editorPaneHandle?.triggerGotoLine(),
      getExportHtml: () => renderedHtml,
      getPlainText: () => tab.content,
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="markdown-viewer-root">
  {#if !isReadOnly && editorPaneComponent}
    {@const ActiveCodeMirror = editorPaneComponent}
    <ActiveCodeMirror
      content={tab.content}
      extension="md"
      {isDark}
      {isWordWrapEnabled}
      {isInvisiblesVisible}
      {onContentChange}
      {onCursorChange}
      onRegisterPaneHandle={(
        handle: { triggerSearch: () => void; triggerGotoLine: () => void } | null,
      ) => (editorPaneHandle = handle)}
    />
  {:else}
    <FindBar
      bind:this={findBarRef}
      isVisible={isFindVisible}
      query={searchQuery}
      {matchCount}
      activeMatchIndex={activeMatchIdx}
      onQueryChange={(nextQuery) => {
        searchQuery = nextQuery;
        highlightMatches(nextQuery);
      }}
      onPrevious={() => {
        if (matchCount > 0) activeMatchIdx = (activeMatchIdx - 1 + matchCount) % matchCount;
      }}
      onNext={() => {
        if (matchCount > 0) activeMatchIdx = (activeMatchIdx + 1) % matchCount;
      }}
      onClose={() => {
        isFindVisible = false;
        searchQuery = '';
        matchCount = 0;
      }}
    />
    <div class="markdown-scroll" bind:this={previewContainer}>
      {#if !tab.content.trim()}
        <p class="empty-note">{t('empty_doc')}</p>
      {:else}
        <article class="markdown-body selectable-content">{@html renderedHtml}</article>
      {/if}
    </div>
  {/if}
</div>

<style>
  .markdown-viewer-root {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--canvas-bg);
  }

  .markdown-scroll {
    width: 100%;
    height: 100%;
    overflow-y: auto;
  }

  .empty-note {
    text-align: center;
    color: var(--text-muted);
    margin-top: 64px;
  }
</style>
