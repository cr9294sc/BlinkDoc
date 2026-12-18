<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import Search from '@lucide/svelte/icons/search';
  import { toSafeFileBaseName } from '$lib/common/file-path';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { saveBinaryDocument, saveDocumentDialog } from '$lib/services/ipc';
  import type { ViewerProps } from '$lib/types/viewer';
  import FindBar from '../shared/FindBar.svelte';

  const MIN_FONT_SCALE_PCT = 70;
  const MAX_FONT_SCALE_PCT = 160;
  const FONT_SCALE_STEP_PCT = 10;

  let {
    tab,
    isReadOnly,
    onRegisterHandle,
    onBinaryBytesChange,
    onDirtyChange,
    onFilePathChange,
    onNotify,
  }: ViewerProps = $props();

  let renderedHtml = $state('');
  let isLoading = $state(true);
  let errorMessage = $state<string | null>(null);
  let fontScalePct = $state(100);
  let wordPageEl = $state<HTMLDivElement | null>(null);
  let findBarRef = $state<{ focusInput?: () => Promise<void> } | null>(null);

  let isFindVisible = $state(false);
  let searchQuery = $state('');
  let matchCount = $state(0);
  let activeMatchIdx = $state(0);

  const runParse = createLatestOnly();
  let lastSourceKey = '';

  let isLegacyBinaryFormat = $derived(tab.extension === 'doc' || tab.extension === 'rtf');
  let canEditWord = $derived(!isReadOnly && !isLegacyBinaryFormat);

  async function parseDocxBytes(): Promise<void> {
    if (isLegacyBinaryFormat || !tab.binaryBytes || tab.binaryBytes.length === 0) {
      isLoading = false;
      return;
    }

    isLoading = true;
    errorMessage = null;
    try {
      const sanitized = await runParse(async () => {
        const [mammoth, DOMPurifyModule] = await Promise.all([
          import('mammoth'),
          import('dompurify'),
        ]);
        const bytes = tab.binaryBytes as Uint8Array;
        const buffer = bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer;
        const converted = await mammoth.convertToHtml({ arrayBuffer: buffer });
        return DOMPurifyModule.default.sanitize(converted.value || `<p>${t('empty_doc')}</p>`);
      });
      renderedHtml = sanitized;
    } catch (reason) {
      if (!isAbortError(reason)) {
        errorMessage = String(reason);
      }
    } finally {
      isLoading = false;
    }
  }

  function updateSearchMatchCount(query: string): void {
    const clean = query.trim().toLowerCase();
    if (!clean || !wordPageEl) {
      matchCount = 0;
      return;
    }
    const text = (wordPageEl.innerText || '').toLowerCase();
    let count = 0;
    let pos = 0;
    while ((pos = text.indexOf(clean, pos)) !== -1) {
      count += 1;
      pos += clean.length;
    }
    matchCount = count;
    activeMatchIdx = 0;
  }

  async function saveWordDocument(options?: { saveAsCopy?: boolean }): Promise<boolean> {
    if (!wordPageEl || isLegacyBinaryFormat) return false;
    const saveAsCopy = options?.saveAsCopy ?? false;

    try {
      let targetPath = !saveAsCopy && tab.filePath ? tab.filePath : null;
      if (!targetPath) {
        targetPath = await saveDocumentDialog({
          title: saveAsCopy ? t('save_copy') : t('save'),
          defaultPath: `${toSafeFileBaseName(tab.title)}${saveAsCopy ? '_copy' : ''}.docx`,
          filters: [{ name: 'Word Document (*.docx)', extensions: ['docx'] }],
        });
        if (!targetPath) return true;
      }

      const currentHtml = wordPageEl.innerHTML;
      const { buildDocxBytesFromHtml } = await import('./docx-writer');
      const outputBytes = await buildDocxBytesFromHtml(currentHtml);
      await saveBinaryDocument(targetPath, outputBytes);

      renderedHtml = currentHtml;
      lastSourceKey = `${tab.id}:${outputBytes.byteLength}`;
      onBinaryBytesChange(outputBytes);
      onDirtyChange(false);
      if (targetPath !== tab.filePath) {
        onFilePathChange(targetPath);
      }
      onNotify(t('saved'), 'success');
    } catch (reason) {
      onNotify(`${t('error_save')}: ${String(reason)}`, 'error');
    }
    return true;
  }

  function bindEditableContent(node: HTMLDivElement, htmlContent: string) {
    wordPageEl = node;
    node.innerHTML = htmlContent;
    return {
      update(nextHtml: string) {
        if (!canEditWord && node.innerHTML !== nextHtml) {
          node.innerHTML = nextHtml;
        }
      },
      destroy() {
        if (wordPageEl === node) wordPageEl = null;
      },
    };
  }

  $effect(() => {
    const sourceKey = `${tab.id}:${tab.binaryBytes?.byteLength ?? 0}`;
    if (sourceKey !== lastSourceKey) {
      lastSourceKey = sourceKey;
      untrack(() => parseDocxBytes());
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        isFindVisible = true;
        findBarRef?.focusInput?.();
      },
      save: (options) => saveWordDocument(options),
      getExportHtml: () => wordPageEl?.innerHTML ?? renderedHtml,
      getPlainText: () => wordPageEl?.innerText ?? '',
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="word-viewer-root">
  <div class="word-toolbar glass-toolbar">
    <div class="scale-controls">
      <button
        class="ghost-btn"
        onclick={() =>
          (fontScalePct = Math.max(MIN_FONT_SCALE_PCT, fontScalePct - FONT_SCALE_STEP_PCT))}
        title="-"
        aria-label="Zoom out"
      >
        <Minus size={14} strokeWidth={1.85} />
      </button>
      <button class="scale-readout tabular-nums" onclick={() => (fontScalePct = 100)}>
        {fontScalePct}%
      </button>
      <button
        class="ghost-btn"
        onclick={() =>
          (fontScalePct = Math.min(MAX_FONT_SCALE_PCT, fontScalePct + FONT_SCALE_STEP_PCT))}
        title="+"
        aria-label="Zoom in"
      >
        <Plus size={14} strokeWidth={1.85} />
      </button>
    </div>

    <button
      class="ghost-btn"
      onclick={() => {
        isFindVisible = true;
        findBarRef?.focusInput?.();
      }}
      title={`${t('find')} (Ctrl+F)`}
      aria-label={t('find')}
    >
      <Search size={14} strokeWidth={1.85} />
    </button>
  </div>

  <div class="word-viewport">
    <FindBar
      bind:this={findBarRef}
      isVisible={isFindVisible}
      query={searchQuery}
      {matchCount}
      activeMatchIndex={activeMatchIdx}
      onQueryChange={(nextQuery) => {
        searchQuery = nextQuery;
        updateSearchMatchCount(nextQuery);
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

    {#if isLegacyBinaryFormat}
      <div class="legacy-notice">{t('legacy_word_notice')}</div>
    {:else if isLoading}
      <div class="state-message">{t('loading_doc')}</div>
    {:else if errorMessage}
      <div class="state-message error">{errorMessage}</div>
    {:else}
      <div
        use:bindEditableContent={renderedHtml}
        class="word-page selectable-content"
        style="font-size: {fontScalePct}%"
        contenteditable={canEditWord ? 'true' : 'false'}
        oninput={() => {
          if (canEditWord) onDirtyChange(true);
        }}
      ></div>
    {/if}
  </div>
</div>

<style>
  .word-viewer-root {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
    background: var(--workspace-backdrop);
  }

  .word-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 32px;
    padding: 0 10px;
    border-bottom: 1px solid var(--border-subtle);
    flex-shrink: 0;
  }

  .scale-controls {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .scale-readout {
    min-width: 44px;
    height: 22px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--text-secondary);
    font-size: 11.5px;
    cursor: pointer;
  }

  .scale-readout:hover {
    background: var(--control-hover-bg);
    color: var(--text-primary);
  }

  .word-viewport {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 28px 20px;
  }

  .word-page {
    max-width: 820px;
    margin: 0 auto;
    padding: 44px 52px;
    border-radius: 10px;
    background: var(--paper-bg);
    color: var(--text-primary);
    line-height: 1.7;
    box-shadow: var(--paper-shadow);
    outline: none;
  }

  .legacy-notice,
  .state-message {
    max-width: 540px;
    margin: 60px auto;
    text-align: center;
    color: var(--text-muted);
    font-size: 13.5px;
  }

  .state-message.error {
    color: var(--danger-color);
  }
</style>
