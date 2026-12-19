<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Maximize2 from '@lucide/svelte/icons/maximize-2';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import Printer from '@lucide/svelte/icons/printer';
  import Search from '@lucide/svelte/icons/search';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { handoffToDefaultAppAndClose } from '$lib/services/handoff';
  import { fetchBinaryDocument } from '$lib/services/ipc';
  import { deleteTabBinaryBytes, getTabBinaryBytes } from '$lib/state/binary-store';
  import { setTabOutlineHeadings } from '$lib/state/tabs.svelte';
  import type { OutlineHeading } from '$lib/types/document';
  import type { ViewerProps } from '$lib/types/viewer';
  import ContextToolbar from '../shared/ContextToolbar.svelte';
  import FindBar from '../shared/FindBar.svelte';

  interface OutlineParagraphMeta {
    paragraphIndex: number;
    normalizedText: string;
    headingLevel: number | null;
  }

  const MIN_ZOOM_PCT = 60;
  const MAX_ZOOM_PCT = 180;
  const ZOOM_STEP_PCT = 10;
  const TOOLBAR_ICON_SIZE_PX = 14;
  const ICON_STROKE = 1.85;
  const WORD_NAMESPACE = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

  let { tab, onRegisterHandle, onPrintDocument }: ViewerProps = $props();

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

  let renderedElementsByIndex = new Map<number, HTMLElement>();
  const runRender = createLatestOnly();
  let lastSourceKey = '';

  let isLegacyBinaryFormat = $derived(tab.extension === 'doc' || tab.extension === 'rtf');

  function normalizeText(value: string): string {
    return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function detectHeadingLevel(paragraphEl: Element): number | null {
    const styleEl = paragraphEl.getElementsByTagNameNS(WORD_NAMESPACE, 'pStyle')[0];
    const styleVal = styleEl?.getAttribute('w:val') ?? styleEl?.getAttribute('val') ?? '';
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

  function extractParagraphText(paragraphEl: Element): string {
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

  async function parseDocxOutlineHeadings(buffer: ArrayBuffer): Promise<{
    paragraphs: OutlineParagraphMeta[];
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

    const paragraphs: OutlineParagraphMeta[] = [];
    const headings: OutlineHeading[] = [];

    paragraphNodes.forEach((pNode, paragraphIndex) => {
      const normalizedText = normalizeText(extractParagraphText(pNode));
      const headingLevel = detectHeadingLevel(pNode);
      if (!headingLevel || !normalizedText) return;

      paragraphs.push({
        paragraphIndex,
        normalizedText,
        headingLevel,
      });
      headings.push({
        id: `word-heading-${paragraphIndex}`,
        level: headingLevel,
        text: normalizedText,
        paragraphIndex,
      });
    });

    return { paragraphs, headings };
  }

  function bindHeadingElements(paragraphs: OutlineParagraphMeta[]): void {
    if (!stageHostEl) return;
    const domParagraphs = Array.from(stageHostEl.querySelectorAll<HTMLElement>('p'));
    let domCursor = 0;

    for (const meta of paragraphs) {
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
      matchedEl.id = `word-heading-${meta.paragraphIndex}`;
    }
  }

  async function renderDocxPreview(): Promise<void> {
    if (isLegacyBinaryFormat) {
      isLoading = false;
      setTabOutlineHeadings(tab.id, []);
      return;
    }

    isLoading = true;
    errorMessage = null;
    renderedElementsByIndex.clear();

    try {
      const parsed = await runRender(async () => {
        let bytes = getTabBinaryBytes(tab.id);
        if (!bytes && tab.filePath) {
          bytes = await fetchBinaryDocument(tab.filePath);
        }
        if (!bytes || bytes.length === 0) {
          return null;
        }
        const buffer = bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer;

        const [{ renderAsync }, outlineMeta] = await Promise.all([
          import('docx-preview'),
          parseDocxOutlineHeadings(buffer),
        ]);
        return { buffer, renderAsync, outlineMeta };
      });

      if (!parsed) {
        isLoading = false;
        setTabOutlineHeadings(tab.id, []);
        return;
      }

      isLoading = false;
      await tick();
      if (!stageHostEl) return;

      stageHostEl.innerHTML = '';
      await parsed.renderAsync(parsed.buffer, stageHostEl, undefined, {
        className: 'blinkdoc-docx',
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreFonts: false,
        breakPages: true,
        useBase64URL: true,
      });

      setTabOutlineHeadings(tab.id, parsed.outlineMeta.headings);
      bindHeadingElements(parsed.outlineMeta.paragraphs);
    } catch (reason) {
      if (!isAbortError(reason)) {
        errorMessage = String(reason);
      }
      setTabOutlineHeadings(tab.id, []);
      isLoading = false;
    }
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

  $effect(() => {
    const sourceKey = `${tab.id}:${tab.reloadVersion}:${tab.filePath ?? ''}`;
    if (sourceKey !== lastSourceKey) {
      lastSourceKey = sourceKey;
      untrack(() => renderDocxPreview());
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        isFindVisible = true;
        findBarRef?.focusInput?.();
      },
      getExportHtml: () => stageHostEl?.innerHTML ?? '',
      getPlainText: () => stageHostEl?.innerText ?? '',
      scrollToHeading,
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
    if (tab.filePath) {
      deleteTabBinaryBytes(tab.id);
    }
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
      </div>
    {/snippet}

    {#snippet right()}
      <div class="toolbar-group">
        {#if onPrintDocument && !isLegacyBinaryFormat}
          <button
            class="toolbar-pill"
            disabled={isLoading || Boolean(errorMessage)}
            onclick={() => onPrintDocument?.()}
            title={t('print')}
          >
            <Printer size={13} strokeWidth={ICON_STROKE} />
            <span>{t('print')}</span>
          </button>
        {/if}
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
      <div class="word-stage-scaler" style="zoom: {zoomPct / 100};">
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
