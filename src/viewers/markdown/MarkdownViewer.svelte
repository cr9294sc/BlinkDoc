<script lang="ts">
  import type { Component } from 'svelte';
  import { onDestroy, tick, untrack } from 'svelte';
  import Bold from '@lucide/svelte/icons/bold';
  import Code2 from '@lucide/svelte/icons/code-2';
  import Heading1 from '@lucide/svelte/icons/heading-1';
  import Heading2 from '@lucide/svelte/icons/heading-2';
  import Heading3 from '@lucide/svelte/icons/heading-3';
  import Italic from '@lucide/svelte/icons/italic';
  import List from '@lucide/svelte/icons/list';
  import Printer from '@lucide/svelte/icons/printer';
  import Quote from '@lucide/svelte/icons/quote';
  import Table2 from '@lucide/svelte/icons/table-2';
  import { t } from '$lib/i18n/index.svelte';
  import { setTabOutlineHeadings } from '$lib/state/tabs.svelte';
  import type { OutlineHeading } from '$lib/types/document';
  import type { ViewerProps } from '$lib/types/viewer';
  import ContextToolbar from '../shared/ContextToolbar.svelte';
  import FindBar from '../shared/FindBar.svelte';
  import type {
    CodeMirrorPaneHandle,
    CodeMirrorPaneProps,
    MarkdownFormatCommand,
  } from '../text/CodeMirrorPane.svelte';

  type MarkdownViewMode = 'source' | 'split' | 'preview';

  const PREVIEW_DEBOUNCE_MS = 100;
  const OUTLINE_DEBOUNCE_MS = 150;
  const TOOLBAR_ICON_SIZE_PX = 14;
  const ICON_STROKE = 1.85;

  let {
    tab,
    isReadOnly,
    isDark,
    isWordWrapEnabled,
    isInvisiblesVisible,
    onRegisterHandle,
    onContentChange,
    onCursorChange,
    onPrintDocument,
  }: ViewerProps = $props();

  let viewMode = $state<MarkdownViewMode>('split');
  let renderedHtml = $state('');
  let editorPaneComponent = $state<Component<CodeMirrorPaneProps> | null>(null);
  let editorPaneHandle = $state<CodeMirrorPaneHandle | null>(null);
  let previewContainer = $state<HTMLDivElement | null>(null);
  let findBarRef = $state<{ focusInput?: () => Promise<void> } | null>(null);

  let isFindVisible = $state(false);
  let searchQuery = $state('');
  let matchCount = $state(0);
  let activeMatchIdx = $state(0);
  let debounceTimerId: ReturnType<typeof setTimeout> | null = null;
  let outlineTimerId: ReturnType<typeof setTimeout> | null = null;
  let lastTabId = '';
  let lastOutlineTabId = '';

  let effectiveMode = $derived<MarkdownViewMode>(isReadOnly ? 'preview' : viewMode);
  let isFormattingDisabled = $derived(isReadOnly || effectiveMode === 'preview');

  function extractMarkdownHeadings(source: string): OutlineHeading[] {
    const lines = source.split(/\r?\n/);
    const headings: OutlineHeading[] = [];
    let activeFenceChar: string | null = null;

    for (let idx = 0; idx < lines.length; idx++) {
      const lineText = lines[idx];
      const trimmed = lineText.trimStart();
      if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
        const fenceChar = trimmed[0];
        if (!activeFenceChar) {
          activeFenceChar = fenceChar;
        } else if (activeFenceChar === fenceChar) {
          activeFenceChar = null;
        }
        continue;
      }
      if (activeFenceChar) continue;

      const match = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
      if (!match) continue;
      headings.push({
        id: `md-heading-${headings.length}`,
        level: match[1].length,
        text: match[2].trim(),
        line: idx + 1,
      });
    }

    return headings;
  }

  async function renderMarkdown(source: string): Promise<void> {
    const [{ marked }, DOMPurifyModule] = await Promise.all([
      import('marked'),
      import('dompurify'),
    ]);
    const rawHtml = await marked.parse(source, { gfm: true, breaks: true });
    renderedHtml = DOMPurifyModule.default.sanitize(typeof rawHtml === 'string' ? rawHtml : '');
    await tick();
    stampPreviewHeadingIds();
  }

  function stampPreviewHeadingIds(): void {
    if (!previewContainer) return;
    const domHeadings = previewContainer.querySelectorAll('h1, h2, h3, h4, h5, h6');
    domHeadings.forEach((headingEl, idx) => {
      headingEl.id = `md-heading-${idx}`;
    });
  }

  function schedulePreviewRender(source: string): void {
    if (debounceTimerId) {
      clearTimeout(debounceTimerId);
    }
    debounceTimerId = setTimeout(() => {
      debounceTimerId = null;
      void renderMarkdown(source);
    }, PREVIEW_DEBOUNCE_MS);
  }

  async function ensureEditorLoaded(): Promise<void> {
    if (editorPaneComponent) return;
    const mod = await import('../text/CodeMirrorPane.svelte');
    editorPaneComponent = mod.default;
  }

  function handleFormat(command: MarkdownFormatCommand): void {
    if (isFormattingDisabled) return;
    editorPaneHandle?.applyMarkdownFormat(command);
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

  function scrollToHeading(heading: OutlineHeading): void {
    if (heading.line && effectiveMode !== 'preview') {
      editorPaneHandle?.scrollToLine(heading.line);
    }
    if (previewContainer && effectiveMode !== 'source') {
      const targetEl = previewContainer.querySelector<HTMLElement>(`#${CSS.escape(heading.id)}`);
      targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  $effect(() => {
    if (tab.id !== lastTabId) {
      lastTabId = tab.id;
      viewMode = isReadOnly ? 'preview' : 'split';
    }
  });

  function scheduleOutlineUpdate(tabId: string, source: string): void {
    if (outlineTimerId) {
      clearTimeout(outlineTimerId);
    }
    outlineTimerId = setTimeout(() => {
      outlineTimerId = null;
      setTabOutlineHeadings(tabId, extractMarkdownHeadings(source));
    }, OUTLINE_DEBOUNCE_MS);
  }

  $effect(() => {
    const currentText = tab.content;
    const mode = effectiveMode;
    const currentTabId = tab.id;

    untrack(() => {
      if (lastOutlineTabId !== currentTabId) {
        lastOutlineTabId = currentTabId;
        setTabOutlineHeadings(currentTabId, extractMarkdownHeadings(currentText));
      } else {
        scheduleOutlineUpdate(currentTabId, currentText);
      }
    });

    if (mode !== 'preview') {
      untrack(() => ensureEditorLoaded());
    }
    if (mode !== 'source') {
      const hasPreviewHtml = untrack(() => Boolean(renderedHtml));
      if (!hasPreviewHtml) {
        untrack(() => renderMarkdown(currentText));
      } else {
        untrack(() => schedulePreviewRender(currentText));
      }
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        if (effectiveMode !== 'preview' && editorPaneHandle) {
          editorPaneHandle.triggerSearch();
          return;
        }
        isFindVisible = true;
        findBarRef?.focusInput?.();
      },
      triggerGotoLine: () => editorPaneHandle?.triggerGotoLine(),
      getExportHtml: () => renderedHtml,
      getPlainText: () => tab.content,
      scrollToHeading,
    });
  });

  onDestroy(() => {
    if (debounceTimerId) {
      clearTimeout(debounceTimerId);
    }
    if (outlineTimerId) {
      clearTimeout(outlineTimerId);
    }
    onRegisterHandle(null);
  });
</script>

<div class="markdown-viewer-root">
  <ContextToolbar ariaLabel={t('viewer_markdown')}>
    {#snippet left()}
      <div class="toolbar-group">
        <button
          class="ghost-btn"
          disabled={isFormattingDisabled}
          onclick={() => handleFormat('h1')}
          title={t('md_h1')}
          aria-label={t('md_h1')}
        >
          <Heading1 size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button
          class="ghost-btn"
          disabled={isFormattingDisabled}
          onclick={() => handleFormat('h2')}
          title={t('md_h2')}
          aria-label={t('md_h2')}
        >
          <Heading2 size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button
          class="ghost-btn"
          disabled={isFormattingDisabled}
          onclick={() => handleFormat('h3')}
          title={t('md_h3')}
          aria-label={t('md_h3')}
        >
          <Heading3 size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <span class="toolbar-divider" aria-hidden="true"></span>
        <button
          class="ghost-btn"
          disabled={isFormattingDisabled}
          onclick={() => handleFormat('bold')}
          title={t('md_bold')}
          aria-label={t('md_bold')}
        >
          <Bold size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button
          class="ghost-btn"
          disabled={isFormattingDisabled}
          onclick={() => handleFormat('italic')}
          title={t('md_italic')}
          aria-label={t('md_italic')}
        >
          <Italic size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <span class="toolbar-divider" aria-hidden="true"></span>
        <button
          class="ghost-btn"
          disabled={isFormattingDisabled}
          onclick={() => handleFormat('list')}
          title={t('md_list')}
          aria-label={t('md_list')}
        >
          <List size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button
          class="ghost-btn"
          disabled={isFormattingDisabled}
          onclick={() => handleFormat('quote')}
          title={t('md_quote')}
          aria-label={t('md_quote')}
        >
          <Quote size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button
          class="ghost-btn"
          disabled={isFormattingDisabled}
          onclick={() => handleFormat('code')}
          title={t('md_code')}
          aria-label={t('md_code')}
        >
          <Code2 size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button
          class="ghost-btn"
          disabled={isFormattingDisabled}
          onclick={() => handleFormat('table')}
          title={t('md_table')}
          aria-label={t('md_table')}
        >
          <Table2 size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
      </div>
    {/snippet}

    {#snippet right()}
      <div class="toolbar-group">
        {#if !isReadOnly}
          <div class="toolbar-segmented" role="group" aria-label={t('viewer_markdown')}>
            <button
              class="toolbar-seg-btn"
              class:active={effectiveMode === 'source'}
              onclick={() => (viewMode = 'source')}
            >
              {t('md_mode_source')}
            </button>
            <button
              class="toolbar-seg-btn"
              class:active={effectiveMode === 'split'}
              onclick={() => (viewMode = 'split')}
            >
              {t('md_mode_split')}
            </button>
            <button
              class="toolbar-seg-btn"
              class:active={effectiveMode === 'preview'}
              onclick={() => (viewMode = 'preview')}
            >
              {t('md_mode_preview')}
            </button>
          </div>
        {/if}

        {#if onPrintDocument}
          <button
            class="toolbar-pill"
            onclick={() => onPrintDocument?.()}
            title={t('print')}
            aria-label={t('print')}
          >
            <Printer size={13} strokeWidth={ICON_STROKE} />
            <span>{t('print')}</span>
          </button>
        {/if}
      </div>
    {/snippet}
  </ContextToolbar>

  <div class="markdown-workspace" class:split={effectiveMode === 'split'}>
    {#if effectiveMode !== 'preview'}
      <div class="markdown-editor-pane">
        {#if editorPaneComponent}
          {@const ActiveCodeMirror = editorPaneComponent}
          <ActiveCodeMirror
            content={tab.content}
            extension="md"
            {isDark}
            {isWordWrapEnabled}
            {isInvisiblesVisible}
            {onContentChange}
            {onCursorChange}
            onRegisterPaneHandle={(handle) => (editorPaneHandle = handle)}
          />
        {/if}
      </div>
    {/if}

    {#if effectiveMode !== 'source'}
      <div class="markdown-preview-pane">
        {#if effectiveMode === 'preview'}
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
        {/if}
        <div class="markdown-scroll" bind:this={previewContainer}>
          {#if !tab.content.trim()}
            <p class="empty-note">{t('empty_doc')}</p>
          {:else}
            <article class="markdown-body selectable-content">{@html renderedHtml}</article>
          {/if}
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  .markdown-viewer-root {
    display: flex;
    flex-direction: column;
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--canvas-bg);
  }

  .markdown-workspace {
    flex: 1;
    display: flex;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .markdown-editor-pane,
  .markdown-preview-pane {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .markdown-workspace.split .markdown-editor-pane {
    border-right: 1px solid var(--border-subtle);
  }

  .markdown-scroll {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    overflow-x: auto;
  }

  .empty-note {
    text-align: center;
    color: var(--text-muted);
    margin-top: 64px;
    font-size: 13px;
  }
</style>
