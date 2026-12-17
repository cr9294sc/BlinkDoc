<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import { toSafeFileBaseName } from '$lib/common/file-path';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { saveBinaryDocument, saveDocumentDialog } from '$lib/services/ipc';
  import type { ViewerProps } from '$lib/types/viewer';
  import FindBar from '../shared/FindBar.svelte';
  import { printPdfDocument } from './pdf-print';

  const MIN_ZOOM_SCALE = 0.4;
  const MAX_ZOOM_SCALE = 3.0;
  const ZOOM_STEP = 0.2;

  let { tab, onRegisterHandle, onNotify }: ViewerProps = $props();

  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let viewportEl = $state<HTMLDivElement | null>(null);
  let findBarRef = $state<{ focusInput?: () => Promise<void> } | null>(null);

  let isLoading = $state(true);
  let errorMessage = $state<string | null>(null);
  let currentPage = $state(1);
  let totalPages = $state(0);
  let zoomScale = $state(1.0);
  let rotationDegrees = $state(0);

  let isFindVisible = $state(false);
  let searchQuery = $state('');
  let matchedPages = $state<number[]>([]);
  let activeMatchIdx = $state(0);

  let pdfDocument: any = null;
  let activeRenderTask: any = null;
  let lastSourceKey = '';
  const runPdfLoad = createLatestOnly();

  async function initializePdf(): Promise<void> {
    if (!tab.binaryBytes || tab.binaryBytes.length === 0) {
      isLoading = false;
      return;
    }

    isLoading = true;
    errorMessage = null;
    try {
      const loadedDoc = await runPdfLoad(async () => {
        const pdfjsLib = await import('pdfjs-dist');
        const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
        const copyBytes = new Uint8Array(tab.binaryBytes as Uint8Array);
        return pdfjsLib.getDocument({ data: copyBytes, cMapPacked: true }).promise;
      });

      pdfDocument?.destroy?.();
      pdfDocument = loadedDoc;
      totalPages = loadedDoc.numPages;
      currentPage = 1;
      await fitWidth();
    } catch (reason) {
      if (!isAbortError(reason)) {
        errorMessage = String(reason);
      }
    } finally {
      isLoading = false;
      await tick();
      await renderCurrentPage();
    }
  }

  async function renderCurrentPage(): Promise<void> {
    if (!pdfDocument || !canvasEl) return;
    if (activeRenderTask) {
      try {
        activeRenderTask.cancel();
      } catch {
        // Cancellation errors are expected during rapid page flips.
      }
      activeRenderTask = null;
    }

    try {
      const page = await pdfDocument.getPage(currentPage);
      const viewport = page.getViewport({ scale: zoomScale, rotation: rotationDegrees });
      const ctx = canvasEl.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      canvasEl.width = Math.floor(viewport.width * dpr);
      canvasEl.height = Math.floor(viewport.height * dpr);
      canvasEl.style.width = `${Math.floor(viewport.width)}px`;
      canvasEl.style.height = `${Math.floor(viewport.height)}px`;

      ctx.save();
      ctx.scale(dpr, dpr);
      activeRenderTask = page.render({ canvasContext: ctx, viewport });
      await activeRenderTask.promise;
      ctx.restore();
    } catch (reason: any) {
      if (reason?.name !== 'RenderingCancelledException') {
        errorMessage = String(reason);
      }
    }
  }

  async function fitWidth(): Promise<void> {
    if (!pdfDocument || !viewportEl) return;
    const page = await pdfDocument.getPage(currentPage);
    const baseViewport = page.getViewport({ scale: 1.0, rotation: rotationDegrees });
    const usableWidth = Math.max(240, viewportEl.clientWidth - 48);
    zoomScale = Math.max(MIN_ZOOM_SCALE, Math.min(2.2, Math.round((usableWidth / baseViewport.width) * 100) / 100));
    await renderCurrentPage();
  }

  async function fitPage(): Promise<void> {
    if (!pdfDocument || !viewportEl) return;
    const page = await pdfDocument.getPage(currentPage);
    const baseViewport = page.getViewport({ scale: 1.0, rotation: rotationDegrees });
    const usableHeight = Math.max(240, viewportEl.clientHeight - 48);
    zoomScale = Math.max(MIN_ZOOM_SCALE, Math.min(2.2, Math.round((usableHeight / baseViewport.height) * 100) / 100));
    await renderCurrentPage();
  }

  async function searchPdfText(query: string): Promise<void> {
    const clean = query.trim().toLowerCase();
    if (!clean || !pdfDocument) {
      matchedPages = [];
      activeMatchIdx = 0;
      return;
    }
    const found: number[] = [];
    for (let pageNum = 1; pageNum <= pdfDocument.numPages; pageNum++) {
      const page = await pdfDocument.getPage(pageNum);
      const textContent = await page.getTextContent();
      const text = textContent.items.map((entry: { str?: string }) => entry.str || '').join(' ').toLowerCase();
      if (text.includes(clean)) found.push(pageNum);
    }
    matchedPages = found;
    activeMatchIdx = 0;
    if (found.length > 0) {
      currentPage = found[0];
      await renderCurrentPage();
    }
  }

  async function extractPlainText(): Promise<string> {
    if (!pdfDocument) return '';
    const chunks: string[] = [];
    for (let pageNum = 1; pageNum <= pdfDocument.numPages; pageNum++) {
      const page = await pdfDocument.getPage(pageNum);
      const textContent = await page.getTextContent();
      const text = textContent.items.map((entry: { str?: string }) => entry.str || '').join(' ');
      chunks.push(`--- Page ${pageNum} ---\n${text}`);
    }
    return chunks.join('\n\n');
  }

  async function savePdfCopy(): Promise<boolean> {
    if (!tab.binaryBytes) return false;
    const chosen = await saveDocumentDialog({
      title: t('save_copy'),
      defaultPath: `${toSafeFileBaseName(tab.title)}_copy.pdf`,
      filters: [{ name: 'PDF Document (*.pdf)', extensions: ['pdf'] }],
    });
    if (!chosen) return true;
    await saveBinaryDocument(chosen, tab.binaryBytes);
    onNotify(t('saved'), 'success');
    return true;
  }

  $effect(() => {
    const sourceKey = `${tab.id}:${tab.binaryBytes?.byteLength ?? 0}`;
    if (sourceKey !== lastSourceKey) {
      lastSourceKey = sourceKey;
      untrack(() => initializePdf());
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        isFindVisible = true;
        findBarRef?.focusInput?.();
      },
      save: () => savePdfCopy(),
      print: async () => {
        if (pdfDocument) {
          await printPdfDocument({ pdfDoc: pdfDocument, title: tab.title, rotationDegrees });
        }
      },
      getPlainText: extractPlainText,
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
    activeRenderTask?.cancel?.();
    pdfDocument?.destroy?.();
  });
</script>

<div class="pdf-viewer-root">
  <div class="pdf-toolbar">
    <div class="toolbar-group">
      <button class="tool-btn" disabled={currentPage <= 1} onclick={() => { currentPage -= 1; renderCurrentPage(); }}>◀</button>
      <span class="page-readout">{currentPage} {t('of')} {totalPages}</span>
      <button class="tool-btn" disabled={currentPage >= totalPages} onclick={() => { currentPage += 1; renderCurrentPage(); }}>▶</button>
    </div>
    <div class="toolbar-group">
      <button class="tool-btn" onclick={() => { zoomScale = Math.max(MIN_ZOOM_SCALE, Math.round((zoomScale - ZOOM_STEP) * 10) / 10); renderCurrentPage(); }}>-</button>
      <span class="zoom-readout">{Math.round(zoomScale * 100)}%</span>
      <button class="tool-btn" onclick={() => { zoomScale = Math.min(MAX_ZOOM_SCALE, Math.round((zoomScale + ZOOM_STEP) * 10) / 10); renderCurrentPage(); }}>+</button>
      <button class="tool-btn" onclick={fitWidth}>{t('fit_width')}</button>
      <button class="tool-btn" onclick={fitPage}>{t('fit_page')}</button>
      <button class="tool-btn" onclick={() => { rotationDegrees = (rotationDegrees + 90) % 360; renderCurrentPage(); }}>↻ {t('rotate')}</button>
    </div>
    <div class="toolbar-group">
      <button class="tool-btn" onclick={() => pdfDocument && printPdfDocument({ pdfDoc: pdfDocument, title: tab.title, rotationDegrees })}>🖨️ {t('print')}</button>
    </div>
  </div>

  <div class="pdf-viewport" bind:this={viewportEl}>
    <FindBar
      bind:this={findBarRef}
      isVisible={isFindVisible}
      query={searchQuery}
      matchCount={matchedPages.length}
      activeMatchIndex={activeMatchIdx}
      onQueryChange={(next) => { searchQuery = next; searchPdfText(next); }}
      onPrevious={() => {
        if (matchedPages.length === 0) return;
        activeMatchIdx = (activeMatchIdx - 1 + matchedPages.length) % matchedPages.length;
        currentPage = matchedPages[activeMatchIdx];
        renderCurrentPage();
      }}
      onNext={() => {
        if (matchedPages.length === 0) return;
        activeMatchIdx = (activeMatchIdx + 1) % matchedPages.length;
        currentPage = matchedPages[activeMatchIdx];
        renderCurrentPage();
      }}
      onClose={() => { isFindVisible = false; searchQuery = ''; matchedPages = []; }}
    />
    {#if isLoading}
      <div class="state-message">{t('loading_doc')}</div>
    {:else if errorMessage}
      <div class="state-message error">{errorMessage}</div>
    {:else}
      <div class="canvas-stage"><canvas bind:this={canvasEl}></canvas></div>
    {/if}
  </div>
</div>

<style>
  .pdf-viewer-root { display: flex; flex-direction: column; width: 100%; height: 100%; background: #0b1120; }
  .pdf-toolbar {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 7px 14px; background: var(--surface-secondary, #1e293b);
    border-bottom: 1px solid var(--border-color, #334155); flex-shrink: 0;
  }
  .toolbar-group { display: flex; align-items: center; gap: 6px; }
  .tool-btn {
    background: var(--button-hover, #334155); color: var(--text-color, #e2e8f0);
    border: 1px solid var(--border-color, #475569); border-radius: 4px;
    padding: 3px 9px; font-size: 12px; cursor: pointer;
  }
  .tool-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .page-readout, .zoom-readout { font-size: 12px; color: #94a3b8; min-width: 52px; text-align: center; }
  .pdf-viewport { position: relative; flex: 1; overflow: auto; padding: 20px; }
  .canvas-stage { display: flex; justify-content: center; }
  canvas { box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45); background: #fff; }
  .state-message { padding: 48px; text-align: center; color: #94a3b8; }
  .state-message.error { color: #f87171; }
</style>
