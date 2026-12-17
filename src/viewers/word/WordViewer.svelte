<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { toSafeFileBaseName } from '$lib/common/file-path';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { saveBinaryDocument, saveDocumentDialog } from '$lib/services/ipc';
  import type { ViewerProps } from '$lib/types/viewer';
  import FidelityBanner from '../shared/FidelityBanner.svelte';
  import FindBar from '../shared/FindBar.svelte';

  const MIN_FONT_SCALE_PCT = 70;
  const MAX_FONT_SCALE_PCT = 160;
  const FONT_SCALE_STEP_PCT = 10;

  let {
    tab,
    isEditing,
    isDark,
    onRegisterHandle,
    onDirtyChange,
    onFilePathChange,
    onNotify,
  }: ViewerProps = $props();

  let renderedHtml = $state('');
  let isLoading = $state(true);
  let isSaving = $state(false);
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

  async function saveWordAsCopy(): Promise<boolean> {
    if (!wordPageEl || isLegacyBinaryFormat) return false;
    isSaving = true;
    try {
      const chosenPath = await saveDocumentDialog({
        title: t('save_copy'),
        defaultPath: `${toSafeFileBaseName(tab.title)}_copy.docx`,
        filters: [{ name: 'Word Document (*.docx)', extensions: ['docx'] }],
      });
      if (!chosenPath) return true;

      const currentHtml = wordPageEl.innerHTML;
      const { buildDocxBytesFromHtml } = await import('./docx-writer');
      const outputBytes = await buildDocxBytesFromHtml(currentHtml);
      await saveBinaryDocument(chosenPath, outputBytes);

      renderedHtml = currentHtml;
      onDirtyChange(false);
      onFilePathChange(chosenPath);
      onNotify(t('saved'), 'success');
    } catch (reason) {
      onNotify(`${t('error_save')}: ${String(reason)}`, 'error');
    } finally {
      isSaving = false;
    }
    return true;
  }

  function bindEditableContent(node: HTMLDivElement, htmlContent: string) {
    wordPageEl = node;
    node.innerHTML = htmlContent;
    return {
      update(nextHtml: string) {
        if (!isEditing && node.innerHTML !== nextHtml) {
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
      save: () => saveWordAsCopy(),
      getExportHtml: () => wordPageEl?.innerHTML ?? renderedHtml,
      getPlainText: () => wordPageEl?.innerText ?? '',
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="word-viewer-root" class:light-paper={!isDark}>
  {#if isEditing && !isLegacyBinaryFormat}
    <FidelityBanner {isSaving} onSaveCopy={saveWordAsCopy} />
  {/if}

  <div class="word-toolbar">
    <div class="scale-controls">
      <button
        class="tool-btn"
        onclick={() => (fontScalePct = Math.max(MIN_FONT_SCALE_PCT, fontScalePct - FONT_SCALE_STEP_PCT))}
      >
        A-
      </button>
      <button class="tool-btn" onclick={() => (fontScalePct = 100)}>{fontScalePct}%</button>
      <button
        class="tool-btn"
        onclick={() => (fontScalePct = Math.min(MAX_FONT_SCALE_PCT, fontScalePct + FONT_SCALE_STEP_PCT))}
      >
        A+
      </button>
    </div>
    <button
      class="tool-btn"
      onclick={() => {
        isFindVisible = true;
        findBarRef?.focusInput?.();
      }}
    >
      🔍 {t('find')}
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
        class="word-page"
        class:dark-sheet={isDark}
        class:editable-sheet={isEditing}
        style="font-size: {fontScalePct}%"
        contenteditable={isEditing ? 'true' : 'false'}
        oninput={() => {
          if (isEditing) onDirtyChange(true);
        }}
      ></div>
    {/if}
  </div>
</div>

<style>
  .word-viewer-root { display: flex; flex-direction: column; width: 100%; height: 100%; background: var(--bg-color, #0b1120); }
  .word-toolbar { display: flex; align-items: center; justify-content: space-between; padding: 7px 14px; background: var(--surface-secondary, #1e293b); border-bottom: 1px solid var(--border-color, #334155); flex-shrink: 0; }
  .scale-controls { display: flex; gap: 6px; }
  .tool-btn { background: var(--button-hover, #334155); color: var(--text-color, #e2e8f0); border: 1px solid var(--border-color, #475569); border-radius: 5px; padding: 3px 10px; font-size: 12px; cursor: pointer; }
  .word-viewport { position: relative; flex: 1; overflow-y: auto; padding: 28px 20px; }
  .word-page { max-width: 820px; margin: 0 auto; padding: 40px 48px; border-radius: 8px; background: #ffffff; color: #0f172a; line-height: 1.7; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.25); outline: none; }
  .word-page.dark-sheet { background: #111827; color: #e2e8f0; border: 1px solid #334155; }
  .word-page.editable-sheet { box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.45); }
  .legacy-notice, .state-message { max-width: 540px; margin: 60px auto; text-align: center; color: #94a3b8; font-size: 14px; }
  .state-message.error { color: #f87171; }
</style>
