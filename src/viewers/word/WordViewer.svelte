<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import FilePlus2 from '@lucide/svelte/icons/file-plus-2';
  import Maximize2 from '@lucide/svelte/icons/maximize-2';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import Save from '@lucide/svelte/icons/save';
  import Search from '@lucide/svelte/icons/search';
  import Undo2 from '@lucide/svelte/icons/undo-2';
  import { toSafeFileBaseName } from '$lib/common/file-path';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { handoffToDefaultAppAndClose } from '$lib/services/handoff';
  import {
    DocumentIpcError,
    fetchBinaryDocument,
    patchDocxParagraphs,
    saveBinaryDocument,
    saveDocumentDialog,
  } from '$lib/services/ipc';
  import { setTabOutlineHeadings, syncTabModifiedTime } from '$lib/state/tabs.svelte';
  import type { DocxParagraphEdit, OutlineHeading } from '$lib/types/document';
  import type { ViewerProps } from '$lib/types/viewer';
  import ContextToolbar from '../shared/ContextToolbar.svelte';
  import FindBar from '../shared/FindBar.svelte';

  interface XmlParagraphMeta {
    paragraphIndex: number;
    originalText: string;
    normalizedText: string;
    isSafeToPatch: boolean;
    headingLevel: number | null;
  }

  interface UndoSnapshot {
    paragraphIndex: number;
    previousText: string;
  }

  const MIN_ZOOM_PCT = 60;
  const MAX_ZOOM_PCT = 180;
  const ZOOM_STEP_PCT = 10;
  const TOOLBAR_ICON_SIZE_PX = 14;
  const ICON_STROKE = 1.85;
  const WORD_NAMESPACE = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const UNSAFE_LOCAL_TAGS = new Set([
    'drawing',
    'pict',
    'fldChar',
    'instrText',
    'AlternateContent',
    'object',
  ]);

  let {
    tab,
    isReadOnly,
    onRegisterHandle,
    onBinaryBytesChange,
    onDirtyChange,
    onFilePathChange,
    onNotify,
  }: ViewerProps = $props();

  let viewportEl = $state<HTMLDivElement | null>(null);
  let stageHostEl = $state<HTMLDivElement | null>(null);
  let findBarRef = $state<{ focusInput?: () => Promise<void> } | null>(null);

  let isLoading = $state(true);
  let errorMessage = $state<string | null>(null);
  let zoomPct = $state(100);
  let isFindVisible = $state(false);
  let searchQuery = $state('');
  let matchCount = $state(0);
  let activeMatchIdx = $state(0);

  let paragraphMetaByIndex = new Map<number, XmlParagraphMeta>();
  let renderedElementsByIndex = new Map<number, HTMLElement>();
  let pendingEdits = $state<Map<number, DocxParagraphEdit>>(new Map());
  let undoStack = $state<UndoSnapshot[]>([]);
  let activeParagraphDraftBeforeInput = new Map<number, string>();

  const runRender = createLatestOnly();
  let lastSourceKey = '';

  let isLegacyBinaryFormat = $derived(tab.extension === 'doc' || tab.extension === 'rtf');
  let canEditParagraphs = $derived(!isReadOnly && !isLegacyBinaryFormat);
  let hasPendingEdits = $derived(pendingEdits.size > 0);
  let canUndo = $derived(undoStack.length > 0 && canEditParagraphs);

  function normalizeText(value: string): string {
    return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function detectHeadingLevel(paragraphEl: Element): number | null {
    const styleEl = paragraphEl.getElementsByTagNameNS(WORD_NAMESPACE, 'pStyle')[0];
    const styleVal =
      styleEl?.getAttribute('w:val') ?? styleEl?.getAttribute('val') ?? '';
    const headingMatch = /^(?:Heading|heading|标题)\s*([1-6])$/i.exec(styleVal.trim());
    if (headingMatch) {
      return Number(headingMatch[1]);
    }
    if (/^Title$/i.test(styleVal.trim())) return 1;
    if (/^Subtitle$/i.test(styleVal.trim())) return 2;

    const outlineLvlEl = paragraphEl.getElementsByTagNameNS(WORD_NAMESPACE, 'outlineLvl')[0];
    const outlineRaw =
      outlineLvlEl?.getAttribute('w:val') ?? outlineLvlEl?.getAttribute('val');
    if (outlineRaw !== null && outlineRaw !== undefined && outlineRaw !== '') {
      const parsed = Number(outlineRaw);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 5) {
        return parsed + 1;
      }
    }
    return null;
  }

  function hasUnsafeDescendant(paragraphEl: Element): boolean {
    const nestedParagraphs = paragraphEl.getElementsByTagNameNS(WORD_NAMESPACE, 'p');
    if (nestedParagraphs.length > 0) return true;

    const allNodes = paragraphEl.getElementsByTagName('*');
    for (let idx = 0; idx < allNodes.length; idx++) {
      const node = allNodes[idx];
      const localName = node.localName || node.nodeName.split(':').pop() || '';
      if (UNSAFE_LOCAL_TAGS.has(localName)) {
        return true;
      }
    }
    return false;
  }

  function extractParagraphRawText(paragraphEl: Element): string {
    const chunks: string[] = [];
    const walk = (node: Node): void => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;
        const localName = el.localName || el.nodeName.split(':').pop() || '';
        if (localName === 'tab') {
          chunks.push('\t');
          return;
        }
        if (localName === 't') {
          chunks.push(el.textContent ?? '');
          return;
        }
      }
      const children = node.childNodes;
      for (let idx = 0; idx < children.length; idx++) {
        walk(children[idx]);
      }
    };
    walk(paragraphEl);
    return chunks.join('');
  }

  async function parseDocxXmlMetadata(buffer: ArrayBuffer): Promise<{
    paragraphs: XmlParagraphMeta[];
    headings: OutlineHeading[];
  }> {
    const JSZipModule = await import('jszip');
    const zip = await JSZipModule.default.loadAsync(buffer);
    const documentEntry = zip.file('word/document.xml');
    if (!documentEntry) {
      return { paragraphs: [], headings: [] };
    }

    const xmlText = await documentEntry.async('text');
    const xmlDoc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const paragraphNodes = Array.from(xmlDoc.getElementsByTagNameNS(WORD_NAMESPACE, 'p'));

    const paragraphs: XmlParagraphMeta[] = [];
    const headings: OutlineHeading[] = [];

    paragraphNodes.forEach((pNode, paragraphIndex) => {
      const originalText = extractParagraphRawText(pNode);
      const normalizedText = normalizeText(originalText);
      const hasTextNodes = pNode.getElementsByTagNameNS(WORD_NAMESPACE, 't').length > 0;
      const isSafeToPatch =
        hasTextNodes && normalizedText.length > 0 && !hasUnsafeDescendant(pNode);
      const headingLevel = detectHeadingLevel(pNode);

      paragraphs.push({
        paragraphIndex,
        originalText,
        normalizedText,
        isSafeToPatch,
        headingLevel,
      });

      if (headingLevel && normalizedText) {
        headings.push({
          id: `word-heading-${paragraphIndex}`,
          level: headingLevel,
          text: normalizedText,
          paragraphIndex,
        });
      }
    });

    return { paragraphs, headings };
  }

  async function renderDocxPreview(): Promise<void> {
    if (isLegacyBinaryFormat || !tab.binaryBytes || tab.binaryBytes.length === 0) {
      isLoading = false;
      setTabOutlineHeadings(tab.id, []);
      return;
    }

    isLoading = true;
    errorMessage = null;
    pendingEdits = new Map();
    undoStack = [];
    activeParagraphDraftBeforeInput.clear();
    paragraphMetaByIndex.clear();
    renderedElementsByIndex.clear();

    try {
      const bytes = tab.binaryBytes as Uint8Array;
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;

      const parsed = await runRender(async () => {
        const [{ renderAsync }, xmlMeta] = await Promise.all([
          import('docx-preview'),
          parseDocxXmlMetadata(buffer),
        ]);
        return { renderAsync, xmlMeta };
      });

      isLoading = false;
      await tick();
      if (!stageHostEl) return;

      stageHostEl.innerHTML = '';
      await parsed.renderAsync(buffer, stageHostEl, undefined, {
        className: 'blinkdoc-docx',
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreFonts: false,
        breakPages: true,
        useBase64URL: true,
      });

      for (const meta of parsed.xmlMeta.paragraphs) {
        paragraphMetaByIndex.set(meta.paragraphIndex, meta);
      }
      setTabOutlineHeadings(tab.id, parsed.xmlMeta.headings);
      bindRenderedParagraphs(parsed.xmlMeta.paragraphs);
    } catch (reason) {
      if (!isAbortError(reason)) {
        errorMessage = String(reason);
      }
      setTabOutlineHeadings(tab.id, []);
      isLoading = false;
    }
  }

  function bindRenderedParagraphs(paragraphs: XmlParagraphMeta[]): void {
    if (!stageHostEl) return;
    const domParagraphs = Array.from(stageHostEl.querySelectorAll<HTMLElement>('p'));
    let domCursor = 0;

    for (const meta of paragraphs) {
      if (!meta.normalizedText) continue;

      let matchedEl: HTMLElement | null = null;
      for (let probeIdx = domCursor; probeIdx < domParagraphs.length; probeIdx++) {
        const candidate = domParagraphs[probeIdx];
        const candidateText = normalizeText(candidate.innerText || candidate.textContent || '');
        if (candidateText === meta.normalizedText) {
          matchedEl = candidate;
          domCursor = probeIdx + 1;
          break;
        }
      }

      if (!matchedEl) continue;
      renderedElementsByIndex.set(meta.paragraphIndex, matchedEl);
      matchedEl.dataset.paragraphIndex = String(meta.paragraphIndex);
      if (meta.headingLevel) {
        matchedEl.id = `word-heading-${meta.paragraphIndex}`;
      }

      if (meta.isSafeToPatch) {
        matchedEl.classList.add('safe-micro-editable');
        matchedEl.contentEditable = canEditParagraphs ? 'true' : 'false';
        matchedEl.spellcheck = false;
        matchedEl.onfocus = () => {
          activeParagraphDraftBeforeInput.set(
            meta.paragraphIndex,
            matchedEl?.innerText ?? meta.originalText,
          );
        };
        matchedEl.oninput = () => {
          if (!canEditParagraphs || !matchedEl) return;
          const prevText =
            activeParagraphDraftBeforeInput.get(meta.paragraphIndex) ?? meta.originalText;
          const nextText = matchedEl.innerText.replace(/\r?\n/g, ' ');
          if (nextText !== prevText) {
            undoStack = [...undoStack, { paragraphIndex: meta.paragraphIndex, previousText: prevText }];
            activeParagraphDraftBeforeInput.set(meta.paragraphIndex, nextText);
          }
          updatePendingEdit(meta, nextText);
        };
      }
    }
  }

  function syncEditableAttributes(): void {
    for (const [paragraphIndex, element] of renderedElementsByIndex.entries()) {
      const meta = paragraphMetaByIndex.get(paragraphIndex);
      if (!meta?.isSafeToPatch) continue;
      element.contentEditable = canEditParagraphs ? 'true' : 'false';
    }
  }

  function updatePendingEdit(meta: XmlParagraphMeta, nextText: string): void {
    const nextMap = new Map(pendingEdits);
    if (normalizeText(nextText) === meta.normalizedText) {
      nextMap.delete(meta.paragraphIndex);
    } else {
      nextMap.set(meta.paragraphIndex, {
        paragraphIndex: meta.paragraphIndex,
        originalText: meta.originalText,
        newText: nextText,
      });
    }
    pendingEdits = nextMap;
    onDirtyChange(nextMap.size > 0);
  }

  function undoLastMicroEdit(): void {
    if (!canUndo) return;
    const latest = undoStack[undoStack.length - 1];
    undoStack = undoStack.slice(0, -1);

    const meta = paragraphMetaByIndex.get(latest.paragraphIndex);
    const domEl = renderedElementsByIndex.get(latest.paragraphIndex);
    if (!meta || !domEl) return;

    domEl.innerText = latest.previousText;
    activeParagraphDraftBeforeInput.set(latest.paragraphIndex, latest.previousText);
    updatePendingEdit(meta, latest.previousText);
  }

  function fitWidth(): void {
    if (!viewportEl || !stageHostEl) return;
    const pageEl = stageHostEl.querySelector<HTMLElement>('section.blinkdoc-docx');
    const naturalWidth = pageEl?.offsetWidth ?? 794;
    const availableWidth = Math.max(280, viewportEl.clientWidth - 48);
    const computedPct = Math.round(((availableWidth / naturalWidth) * 100) / 5) * 5;
    zoomPct = Math.max(MIN_ZOOM_PCT, Math.min(MAX_ZOOM_PCT, computedPct));
  }

  function scrollToHeading(heading: OutlineHeading): void {
    if (!stageHostEl) return;
    const target =
      heading.paragraphIndex !== undefined
        ? renderedElementsByIndex.get(heading.paragraphIndex)
        : stageHostEl.querySelector<HTMLElement>(`#${CSS.escape(heading.id)}`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updateSearchMatchCount(query: string): void {
    const clean = query.trim().toLowerCase();
    if (!clean || !stageHostEl) {
      matchCount = 0;
      return;
    }
    const text = (stageHostEl.innerText || '').toLowerCase();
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
    if (isLegacyBinaryFormat) return false;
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

      if (tab.filePath) {
        await patchDocxParagraphs({
          sourcePath: tab.filePath,
          targetPath: targetPath === tab.filePath ? null : targetPath,
          edits: Array.from(pendingEdits.values()),
        });
        const reloadedBytes = await fetchBinaryDocument(targetPath);
        lastSourceKey = `${tab.id}:${tab.reloadVersion}:${reloadedBytes.byteLength}`;
        onBinaryBytesChange(reloadedBytes);
      } else if (tab.binaryBytes) {
        await saveBinaryDocument(targetPath, tab.binaryBytes);
      } else {
        return false;
      }

      pendingEdits = new Map();
      undoStack = [];
      onDirtyChange(false);
      if (targetPath !== tab.filePath) {
        onFilePathChange(targetPath);
      }
      await syncTabModifiedTime(targetPath);
      onNotify(t('saved'), 'success');
    } catch (reason) {
      if (reason instanceof DocumentIpcError && reason.code === 'PARSE_ERROR') {
        onNotify(t('word_patch_unsafe'), 'error');
      } else if (reason instanceof DocumentIpcError && reason.code === 'FILE_LOCKED') {
        onNotify(t('error_locked'), 'error');
      } else {
        onNotify(`${t('error_save')}: ${String(reason)}`, 'error');
      }
    }
    return true;
  }

  $effect(() => {
    const sourceKey = `${tab.id}:${tab.reloadVersion}:${tab.binaryBytes?.byteLength ?? 0}`;
    if (sourceKey !== lastSourceKey) {
      lastSourceKey = sourceKey;
      untrack(() => renderDocxPreview());
    }
  });

  $effect(() => {
    void canEditParagraphs;
    untrack(() => syncEditableAttributes());
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        isFindVisible = true;
        findBarRef?.focusInput?.();
      },
      save: (options) => saveWordDocument(options),
      getExportHtml: () => stageHostEl?.innerHTML ?? '',
      getPlainText: () => stageHostEl?.innerText ?? '',
      scrollToHeading,
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="word-viewer-root">
  <ContextToolbar ariaLabel={t('viewer_word')}>
    {#snippet left()}
      <div class="toolbar-group">
        <button
          class="ghost-btn"
          onclick={() => (zoomPct = Math.max(MIN_ZOOM_PCT, zoomPct - ZOOM_STEP_PCT))}
          title="-"
          aria-label="Zoom out"
        >
          <Minus size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button class="toolbar-pill tabular-nums" onclick={() => (zoomPct = 100)}>
          {zoomPct}%
        </button>
        <button
          class="ghost-btn"
          onclick={() => (zoomPct = Math.min(MAX_ZOOM_PCT, zoomPct + ZOOM_STEP_PCT))}
          title="+"
          aria-label="Zoom in"
        >
          <Plus size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button class="toolbar-pill" onclick={fitWidth} title={t('fit_width')}>
          <Maximize2 size={12} strokeWidth={ICON_STROKE} />
          <span>{t('fit_width')}</span>
        </button>
        <span class="toolbar-divider" aria-hidden="true"></span>
        <button
          class="ghost-btn"
          onclick={() => {
            isFindVisible = true;
            findBarRef?.focusInput?.();
          }}
          title={`${t('find')} (Ctrl+F)`}
          aria-label={t('find')}
        >
          <Search size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button
          class="ghost-btn"
          disabled={!canUndo}
          onclick={undoLastMicroEdit}
          title={t('undo_edits')}
          aria-label={t('undo_edits')}
        >
          <Undo2 size={TOOLBAR_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
      </div>
    {/snippet}

    {#snippet right()}
      <div class="toolbar-group">
        <button
          class="toolbar-pill"
          disabled={isLegacyBinaryFormat || isReadOnly || !hasPendingEdits}
          onclick={() => void saveWordDocument({ saveAsCopy: false })}
          title={`${t('save')} (Ctrl+S)`}
        >
          <Save size={13} strokeWidth={ICON_STROKE} />
          <span>{t('save')}</span>
        </button>
        <button
          class="toolbar-pill"
          disabled={isLegacyBinaryFormat}
          onclick={() => void saveWordDocument({ saveAsCopy: true })}
          title={t('save_copy')}
        >
          <FilePlus2 size={13} strokeWidth={ICON_STROKE} />
          <span>{t('save_copy')}</span>
        </button>
        {#if tab.filePath}
          <span class="toolbar-divider" aria-hidden="true"></span>
          <button
            class="toolbar-pill"
            onclick={() => tab.filePath && void handoffToDefaultAppAndClose(tab.filePath)}
            title={t('open_default_app')}
          >
            <ExternalLink size={13} strokeWidth={ICON_STROKE} />
            <span>{t('open_default_app')}</span>
          </button>
        {/if}
      </div>
    {/snippet}
  </ContextToolbar>

  <div class="word-viewport" bind:this={viewportEl}>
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
        class="word-stage-scaler"
        style="zoom: {zoomPct / 100};"
      >
        <div class="word-stage selectable-content" bind:this={stageHostEl}></div>
      </div>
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

  .word-viewport {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: auto;
    padding: 20px 16px;
    contain: layout style;
  }

  .word-stage-scaler {
    display: flex;
    justify-content: center;
    min-width: min-content;
  }

  .word-stage :global(div.blinkdoc-docx-wrapper) {
    background: transparent;
    padding: 8px 0 28px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
  }

  .word-stage :global(.blinkdoc-docx-wrapper > section.blinkdoc-docx) {
    background: var(--word-paper-bg);
    color: var(--word-paper-ink);
    box-shadow: var(--paper-shadow);
    border-radius: 6px;
    margin-bottom: 0;
  }

  .word-stage :global(.safe-micro-editable[contenteditable='true']) {
    border-radius: 3px;
    transition: background-color 100ms ease, box-shadow 100ms ease;
    cursor: text;
    outline: none;
  }

  .word-stage :global(.safe-micro-editable[contenteditable='true']:hover) {
    background: rgba(37, 99, 235, 0.06);
  }

  .word-stage :global(.safe-micro-editable[contenteditable='true']:focus) {
    background: rgba(37, 99, 235, 0.10);
    box-shadow: 0 0 0 1.5px var(--accent-color);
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
