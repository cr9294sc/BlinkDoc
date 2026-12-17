<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { toSafeFileBaseName } from '$lib/common/file-path';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { fetchBinaryDocument, queryExcelPage, queryExcelSheets, saveBinaryDocument, saveDocumentDialog } from '$lib/services/ipc';
  import type { CellPatch, TabularPage } from '$lib/types/document';
  import type { ViewerProps } from '$lib/types/viewer';
  import FidelityBanner from '../shared/FidelityBanner.svelte';
  import VirtualTable from '../shared/VirtualTable.svelte';
  import { buildExcelExportHtml, toExcelPlainText } from './excel-export';

  const EXCEL_PAGE_SIZE = 200;

  let {
    tab,
    isEditing,
    onRegisterHandle,
    onDirtyChange,
    onFilePathChange,
    onNotify,
  }: ViewerProps = $props();

  let sheetNames = $state<string[]>([]);
  let activeSheet = $state('');
  let currentPage = $state<TabularPage | null>(null);
  let pageIndex = $state(1);
  let searchQuery = $state('');
  let isLoading = $state(true);
  let isSaving = $state(false);
  let errorMessage = $state<string | null>(null);
  let sheetPatches = $state<Map<string, Map<string, string>>>(new Map());
  let searchInputEl = $state<HTMLInputElement | null>(null);

  const runWorkbookLoad = createLatestOnly();
  let lastSourceKey = '';

  let activePatchedCells = $derived(sheetPatches.get(activeSheet) ?? new Map<string, string>());
  let totalPages = $derived(
    currentPage ? Math.max(1, Math.ceil(currentPage.totalMatchedRows / currentPage.pageSize)) : 1,
  );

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
      currentPage = await runWorkbookLoad(async () =>
        queryExcelPage({
          filePath: tab.filePath as string,
          sheetName: activeSheet,
          searchQuery,
          pageIndex,
          pageSize: EXCEL_PAGE_SIZE,
        }),
      );
    } catch (reason) {
      if (!isAbortError(reason)) {
        errorMessage = String(reason);
      }
    } finally {
      isLoading = false;
    }
  }

  function handleCellCommit(patch: CellPatch): void {
    if (!activeSheet) return;
    const nextSheets = new Map(sheetPatches);
    const nextSheetMap = new Map(nextSheets.get(activeSheet) ?? []);
    nextSheetMap.set(`${patch.rowIndex}:${patch.colIndex}`, patch.value);
    nextSheets.set(activeSheet, nextSheetMap);
    sheetPatches = nextSheets;
    onDirtyChange(true);
  }

  async function saveExcelAsCopy(): Promise<boolean> {
    if (!tab.filePath && !tab.binaryBytes) return false;
    isSaving = true;
    try {
      const chosenPath = await saveDocumentDialog({
        title: t('save_copy'),
        defaultPath: `${toSafeFileBaseName(tab.title)}_copy.xlsx`,
        filters: [{ name: 'Excel Workbook (*.xlsx)', extensions: ['xlsx'] }],
      });
      if (!chosenPath) return true;

      const sourceBytes = tab.binaryBytes ?? (await fetchBinaryDocument(tab.filePath as string));
      const { buildPatchedWorkbookBytes } = await import('./xlsx-writer');
      const outputBytes = await buildPatchedWorkbookBytes({ sourceBytes, sheetPatches });
      await saveBinaryDocument(chosenPath, outputBytes);

      sheetPatches = new Map();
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

  $effect(() => {
    const sourceKey = `${tab.id}:${tab.filePath ?? ''}`;
    if (sourceKey !== lastSourceKey) {
      lastSourceKey = sourceKey;
      sheetPatches = new Map();
      untrack(() => initializeWorkbook());
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        searchInputEl?.focus();
        searchInputEl?.select();
      },
      save: () => saveExcelAsCopy(),
      getExportHtml: () =>
        buildExcelExportHtml({ sheetName: activeSheet, page: currentPage, patchedCells: activePatchedCells }),
      getPlainText: () => toExcelPlainText(currentPage),
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="excel-viewer-root">
  {#if isEditing}
    <FidelityBanner {isSaving} onSaveCopy={saveExcelAsCopy} />
  {/if}

  <div class="excel-toolbar">
    <div class="sheet-tabs">
      {#each sheetNames as sheetName (sheetName)}
        <button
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

    <div class="excel-controls">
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
      {#if totalPages > 1}
        <button
          class="page-btn"
          disabled={pageIndex <= 1 || isLoading}
          onclick={() => {
            pageIndex = Math.max(1, pageIndex - 1);
            refreshExcelPage();
          }}
        >
          &larr; {t('prev')}
        </button>
        <span class="page-label">{pageIndex} {t('of')} {totalPages}</span>
        <button
          class="page-btn"
          disabled={pageIndex >= totalPages || isLoading}
          onclick={() => {
            pageIndex = Math.min(totalPages, pageIndex + 1);
            refreshExcelPage();
          }}
        >
          {t('next')} &rarr;
        </button>
      {/if}
    </div>
  </div>

  {#if errorMessage}
    <div class="state-message error">{errorMessage}</div>
  {:else if currentPage}
    <VirtualTable
      headers={currentPage.headers}
      rows={currentPage.rows}
      isEditable={isEditing}
      patchedCells={activePatchedCells}
      onCellCommit={handleCellCommit}
    />
  {:else if isLoading}
    <div class="state-message">{t('loading_doc')}</div>
  {/if}
</div>

<style>
  .excel-viewer-root {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    background: var(--bg-color, #0f172a);
    color: var(--text-color, #f8fafc);
  }

  .excel-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 14px;
    background: var(--surface-secondary, #1e293b);
    border-bottom: 1px solid var(--border-color, #334155);
    flex-shrink: 0;
  }

  .sheet-tabs,
  .excel-controls {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
  }

  .sheet-tab {
    background: transparent;
    border: 1px solid var(--border-color, #334155);
    color: #94a3b8;
    border-radius: 5px;
    padding: 3px 10px;
    font-size: 12px;
    cursor: pointer;
    white-space: nowrap;
  }

  .sheet-tab.active {
    background: #0284c7;
    border-color: #0284c7;
    color: #ffffff;
  }

  .excel-search {
    background: var(--bg-color, #0f172a);
    color: var(--text-color, #f8fafc);
    border: 1px solid var(--border-color, #475569);
    border-radius: 5px;
    padding: 4px 10px;
    font-size: 12px;
    width: 180px;
    outline: none;
  }

  .page-btn {
    background: var(--button-hover, #334155);
    color: var(--text-color, #e2e8f0);
    border: 1px solid var(--border-color, #475569);
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 11px;
    cursor: pointer;
  }

  .page-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .page-label {
    font-size: 11px;
    color: #94a3b8;
  }

  .state-message {
    padding: 40px;
    text-align: center;
    color: #94a3b8;
  }

  .state-message.error {
    color: #f87171;
  }
</style>
