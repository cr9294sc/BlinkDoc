<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import Columns3 from '@lucide/svelte/icons/columns-3';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Search from '@lucide/svelte/icons/search';
  import Share from '@lucide/svelte/icons/share';
  import { toSafeFileBaseName } from '$lib/common/file-path';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { handoffToDefaultAppAndClose } from '$lib/services/handoff';
  import {
    DocumentIpcError,
    patchXlsxCells,
    queryExcelPage,
    queryExcelSheets,
    saveDocumentDialog,
  } from '$lib/services/ipc';
  import { syncTabModifiedTime } from '$lib/state/tabs.svelte';
  import type { CellPatch, TabularPage, XlsxCellEdit } from '$lib/types/document';
  import type { ViewerProps } from '$lib/types/viewer';
  import ContextToolbar from '../shared/ContextToolbar.svelte';
  import VirtualTable from '../shared/VirtualTable.svelte';
  import { buildExcelExportHtml, toExcelPlainText } from './excel-export';

  const EXCEL_PAGE_SIZE = 200;
  const ICON_STROKE = 1.85;

  let {
    tab,
    isReadOnly,
    onRegisterHandle,
    onDirtyChange,
    onFilePathChange,
    onNotify,
    onOpenExport,
  }: ViewerProps = $props();

  let sheetNames = $state<string[]>([]);
  let activeSheet = $state('');
  let currentPage = $state<TabularPage | null>(null);
  let pageIndex = $state(1);
  let searchQuery = $state('');
  let isLoading = $state(true);
  let isAutoFitEnabled = $state(false);
  let errorMessage = $state<string | null>(null);
  let sheetPatches = $state<Map<string, Map<string, string>>>(new Map());
  let sheetOrigins = new Map<string, { startRow: number; startCol: number }>();
  let searchInputEl = $state<HTMLInputElement | null>(null);

  const runWorkbookLoad = createLatestOnly();
  let lastSourceKey = '';

  let activePatchedCells = $derived(sheetPatches.get(activeSheet) ?? new Map<string, string>());
  let totalPages = $derived(
    currentPage ? Math.max(1, Math.ceil(currentPage.totalMatchedRows / currentPage.pageSize)) : 1,
  );
  let isPatchableXlsx = $derived(tab.extension === 'xlsx' || tab.extension === 'xlsm');

  async function initializeWorkbook(): Promise<void> {
    if (!tab.filePath) {
      errorMessage = t('empty_doc');
      isLoading = false;
      return;
    }

    isLoading = true;
    errorMessage = null;
    try {
      const summary = await runWorkbookLoad(async () => queryExcelSheets(tab.filePath as string));
      sheetNames = summary.sheetNames;
      activeSheet = summary.activeSheet;
      pageIndex = 1;
      await refreshExcelPage();
    } catch (reason) {
      if (!isAbortError(reason)) {
        errorMessage = String(reason);
      }
    } finally {
      isLoading = false;
    }
  }

  async function refreshExcelPage(): Promise<void> {
    if (!tab.filePath || !activeSheet) return;
    isLoading = true;
    try {
      const page = await runWorkbookLoad(async () =>
        queryExcelPage({
          filePath: tab.filePath as string,
          sheetName: activeSheet,
          searchQuery,
          pageIndex,
          pageSize: EXCEL_PAGE_SIZE,
        }),
      );
      sheetOrigins.set(activeSheet, {
        startRow: page.sheetStartRow ?? 1,
        startCol: page.sheetStartCol ?? 1,
      });
      currentPage = page;
    } catch (reason) {
      if (!isAbortError(reason)) {
        errorMessage = String(reason);
      }
    } finally {
      isLoading = false;
    }
  }

  function handleCellCommit(patch: CellPatch): void {
    if (!activeSheet || isReadOnly) return;
    if (!isPatchableXlsx) {
      onNotify(t('excel_legacy_save_hint'), 'error');
      return;
    }
    const nextSheets = new Map(sheetPatches);
    const nextSheetMap = new Map(nextSheets.get(activeSheet) ?? []);
    nextSheetMap.set(`${patch.rowIndex}:${patch.colIndex}`, patch.value);
    nextSheets.set(activeSheet, nextSheetMap);
    sheetPatches = nextSheets;
    onDirtyChange(true);
  }

  function buildXlsxEdits(): XlsxCellEdit[] {
    const edits: XlsxCellEdit[] = [];
    for (const [sheetName, cellMap] of sheetPatches.entries()) {
      const origin = sheetOrigins.get(sheetName) ?? { startRow: 1, startCol: 1 };
      for (const [key, value] of cellMap.entries()) {
        const [origRowStr, colIdxStr] = key.split(':');
        const origRow = Number(origRowStr);
        const colIdx = Number(colIdxStr);
        edits.push({
          sheetName,
          row: origin.startRow + origRow,
          col: origin.startCol + colIdx,
          value,
        });
      }
    }
    return edits;
  }

  async function saveExcelWorkbook(options?: { saveAsCopy?: boolean }): Promise<boolean> {
    if (!tab.filePath) return false;
    if (!isPatchableXlsx) {
      onNotify(t('excel_legacy_save_hint'), 'error');
      return true;
    }
    const saveAsCopy = options?.saveAsCopy ?? false;

    try {
      let targetPath = !saveAsCopy ? tab.filePath : null;
      if (!targetPath) {
        targetPath = await saveDocumentDialog({
          title: saveAsCopy ? t('save_copy') : t('save'),
          defaultPath: `${toSafeFileBaseName(tab.title)}${saveAsCopy ? '_copy' : ''}.xlsx`,
          filters: [{ name: 'Excel Workbook (*.xlsx)', extensions: ['xlsx'] }],
        });
        if (!targetPath) return true;
      }

      const edits = buildXlsxEdits();
      await patchXlsxCells({
        sourcePath: tab.filePath,
        targetPath: targetPath === tab.filePath ? null : targetPath,
        edits,
      });

      sheetPatches = new Map();
      onDirtyChange(false);
      if (targetPath !== tab.filePath) {
        onFilePathChange(targetPath);
      }
      await syncTabModifiedTime(targetPath);
      onNotify(t('saved'), 'success');
      await refreshExcelPage();
    } catch (reason) {
      if (reason instanceof DocumentIpcError && reason.code === 'FILE_LOCKED') {
        onNotify(t('error_locked'), 'error');
      } else {
        onNotify(`${t('error_save')}: ${String(reason)}`, 'error');
      }
    }
    return true;
  }

  $effect(() => {
    const sourceKey = `${tab.id}:${tab.reloadVersion}:${tab.filePath ?? ''}`;
    if (sourceKey !== lastSourceKey) {
      lastSourceKey = sourceKey;
      sheetPatches = new Map();
      sheetOrigins.clear();
      untrack(() => initializeWorkbook());
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        searchInputEl?.focus();
        searchInputEl?.select();
      },
      save: (options) => saveExcelWorkbook(options),
      getExportHtml: () =>
        buildExcelExportHtml({
          sheetName: activeSheet,
          page: currentPage,
          patchedCells: activePatchedCells,
        }),
      getPlainText: () => toExcelPlainText(currentPage),
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="excel-viewer-root">
  <ContextToolbar ariaLabel={t('viewer_excel')}>
    {#snippet left()}
      <div class="toolbar-group">
        <label class="search-field-wrap">
          <Search size={12} strokeWidth={ICON_STROKE} />
          <input
            bind:this={searchInputEl}
            type="text"
            value={searchQuery}
            placeholder={t('search_cells_ph')}
            class="excel-search"
            oninput={(event) => {
              searchQuery = event.currentTarget.value;
              pageIndex = 1;
              refreshExcelPage();
            }}
          />
        </label>

        {#if totalPages > 1}
          <span class="toolbar-divider" aria-hidden="true"></span>
          <button
            class="toolbar-pill"
            disabled={pageIndex <= 1 || isLoading}
            onclick={() => {
              pageIndex = Math.max(1, pageIndex - 1);
              refreshExcelPage();
            }}
          >
            &larr; {t('prev')}
          </button>
          <span class="page-label tabular-nums">{pageIndex} {t('of')} {totalPages}</span>
          <button
            class="toolbar-pill"
            disabled={pageIndex >= totalPages || isLoading}
            onclick={() => {
              pageIndex = Math.min(totalPages, pageIndex + 1);
              refreshExcelPage();
            }}
          >
            {t('next')} &rarr;
          </button>
        {/if}

        <span class="toolbar-divider" aria-hidden="true"></span>
        <button
          class="toolbar-pill"
          class:active={isAutoFitEnabled}
          onclick={() => (isAutoFitEnabled = !isAutoFitEnabled)}
          title={t('auto_fit_cols')}
        >
          <Columns3 size={13} strokeWidth={ICON_STROKE} />
          <span>{t('auto_fit_cols')}</span>
        </button>
      </div>
    {/snippet}

    {#snippet right()}
      <div class="toolbar-group">
        {#if onOpenExport}
          <button
            class="toolbar-pill"
            onclick={() => onOpenExport?.()}
            title={t('export')}
          >
            <Share size={13} strokeWidth={ICON_STROKE} />
            <span>{t('export')}</span>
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

  {#if errorMessage}
    <div class="state-message error">{errorMessage}</div>
  {:else if currentPage}
    <VirtualTable
      headers={currentPage.headers}
      rows={currentPage.rows}
      isEditable={!isReadOnly && isPatchableXlsx}
      {isAutoFitEnabled}
      patchedCells={activePatchedCells}
      onCellCommit={handleCellCommit}
    />
  {:else if isLoading}
    <div class="state-message">{t('loading_doc')}</div>
  {/if}

  {#if sheetNames.length > 0}
    <div class="sheet-tabs-bar glass-chrome" role="tablist" aria-label={t('viewer_excel')}>
      {#each sheetNames as sheetName (sheetName)}
        <button
          role="tab"
          aria-selected={sheetName === activeSheet}
          class="sheet-tab"
          class:active={sheetName === activeSheet}
          onclick={() => {
            activeSheet = sheetName;
            pageIndex = 1;
            refreshExcelPage();
          }}
        >
          {sheetName}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .excel-viewer-root {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
    background: var(--canvas-bg);
    color: var(--text-primary);
  }

  .search-field-wrap {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 7px;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    background: var(--canvas-bg);
    color: var(--text-muted);
  }

  .search-field-wrap:focus-within {
    border-color: var(--accent-color);
    color: var(--text-primary);
  }

  .excel-search {
    background: transparent;
    color: var(--text-primary);
    border: none;
    padding: 0;
    font-size: 11.5px;
    width: 155px;
    outline: none;
  }

  .page-label {
    font-size: 11px;
    color: var(--text-secondary);
    padding: 0 4px;
  }

  .sheet-tabs-bar {
    height: 26px;
    padding: 0 8px;
    display: flex;
    align-items: center;
    gap: 4px;
    border-top: 1px solid var(--border-subtle);
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    flex-shrink: 0;
  }

  .sheet-tabs-bar::-webkit-scrollbar {
    display: none;
  }

  .sheet-tab {
    background: transparent;
    border: none;
    color: var(--text-secondary);
    border-radius: 4px;
    height: 20px;
    padding: 0 10px;
    font-size: 11px;
    cursor: pointer;
    white-space: nowrap;
  }

  .sheet-tab:hover {
    background: var(--control-hover-bg);
    color: var(--text-primary);
  }

  .sheet-tab.active {
    background: var(--accent-soft);
    color: var(--accent-color);
    font-weight: 600;
  }

  .state-message {
    padding: 40px;
    text-align: center;
    color: var(--text-muted);
  }

  .state-message.error {
    color: var(--danger-color);
  }
</style>
