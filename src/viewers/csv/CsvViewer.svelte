<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import Columns3 from '@lucide/svelte/icons/columns-3';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Printer from '@lucide/svelte/icons/printer';
  import Search from '@lucide/svelte/icons/search';
  import { toSafeFileBaseName } from '$lib/common/file-path';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { escapeHtml } from '$lib/services/export';
  import { handoffToDefaultAppAndClose } from '$lib/services/handoff';
  import {
    applyCsvPatches,
    DocumentIpcError,
    queryCsvPage,
    saveDocumentDialog,
    saveTextDocument,
  } from '$lib/services/ipc';
  import {
    clearCsvDraftPatches,
    getCsvDraft,
    recordCsvCellPatch,
    updateCsvDraftView,
  } from '$lib/state/csv-drafts';
  import { markTabSavedAsUtf8ById, syncTabModifiedTimeById } from '$lib/state/tabs.svelte';
  import type { CellPatch, TabularPage } from '$lib/types/document';
  import type { ViewerProps } from '$lib/types/viewer';
  import ContextToolbar from '../shared/ContextToolbar.svelte';
  import VirtualTable from '../shared/VirtualTable.svelte';
  import { buildInMemoryCsvPage, serializePatchedInMemoryCsv } from './csv-fallback';

  const CSV_PAGE_SIZE = 200;
  const SEARCH_DEBOUNCE_MS = 120;
  const ICON_STROKE = 1.85;

  let {
    tab,
    isReadOnly,
    onRegisterHandle,
    onDirtyChange,
    onNotify,
    onPrintDocument,
  }: ViewerProps = $props();

  let currentPage = $state<TabularPage | null>(null);
  let pageIndex = $state(1);
  let searchQuery = $state('');
  let isLoading = $state(false);
  let isAutoFitEnabled = $state(false);
  let patchedCellsSnapshot = $state<ReadonlyMap<string, string>>(new Map());
  let searchInputEl = $state<HTMLInputElement | null>(null);
  let virtualTableRef = $state<{ flushActiveEdit?: () => void } | null>(null);

  const runCsvQuery = createLatestOnly();
  let lastSourceKey = '';
  let searchTimerId: ReturnType<typeof setTimeout> | null = null;

  function clearSearchTimer(): void {
    if (searchTimerId) {
      clearTimeout(searchTimerId);
      searchTimerId = null;
    }
  }

  function scheduleCsvSearch(): void {
    clearSearchTimer();
    searchTimerId = setTimeout(() => {
      searchTimerId = null;
      void refreshCsvPage();
    }, SEARCH_DEBOUNCE_MS);
  }

  let totalPages = $derived(
    currentPage ? Math.max(1, Math.ceil(currentPage.totalMatchedRows / currentPage.pageSize)) : 1,
  );

  async function refreshCsvPage(): Promise<void> {
    let wasAborted = false;
    isLoading = true;
    try {
      if (tab.filePath) {
        currentPage = await runCsvQuery(async () =>
          queryCsvPage({
            filePath: tab.filePath as string,
            searchQuery,
            pageIndex,
            pageSize: CSV_PAGE_SIZE,
          }),
        );
      } else {
        currentPage = buildInMemoryCsvPage({
          text: tab.content,
          isTsv: tab.extension === 'tsv',
          searchQuery,
          pageIndex,
          pageSize: CSV_PAGE_SIZE,
        });
      }
    } catch (reason) {
      if (isAbortError(reason)) {
        wasAborted = true;
      } else {
        onNotify(String(reason), 'error');
      }
    } finally {
      if (!wasAborted) {
        isLoading = false;
      }
    }
  }

  function syncDraftSnapshot(tabId: string): void {
    const draft = getCsvDraft(tabId);
    patchedCellsSnapshot = new Map(draft.pendingPatches);
  }

  function handleCellCommit(edit: {
    rowIndex: number;
    colIndex: number;
    originalValue: string;
    value: string;
  }): void {
    const hasPending = recordCsvCellPatch(tab.id, {
      rowIndex: edit.rowIndex,
      colIndex: edit.colIndex,
      baselineValue: edit.originalValue,
      nextValue: edit.value,
    });
    syncDraftSnapshot(tab.id);
    onDirtyChange(hasPending);
  }

  async function saveCsvEdits(options?: { saveAs?: boolean }): Promise<boolean> {
    virtualTableRef?.flushActiveEdit?.();
    const isSaveAs = options?.saveAs ?? false;
    const draft = getCsvDraft(tab.id);
    const patchList: CellPatch[] = Array.from(draft.pendingPatches.entries()).map(([key, value]) => {
      const [rowStr, colStr] = key.split(':');
      return { rowIndex: Number(rowStr), colIndex: Number(colStr), value };
    });

    if (!tab.filePath) {
      const chosen = await saveDocumentDialog({
        title: isSaveAs ? t('save_as') : t('save'),
        defaultPath: `${toSafeFileBaseName(tab.title)}.${tab.extension || 'csv'}`,
        filters: [{ name: 'Delimited Text', extensions: ['csv', 'tsv'] }],
      });
      if (!chosen) return true;

      try {
        const serialized = serializePatchedInMemoryCsv({
          text: tab.content,
          isTsv: tab.extension === 'tsv',
          targetIsTsv: chosen.toLowerCase().endsWith('.tsv'),
          patches: patchList,
        });
        await saveTextDocument(chosen, serialized, {
          encoding: 'UTF-8',
          lineEnding: tab.lineEnding,
        });
        clearCsvDraftPatches(tab.id);
        syncDraftSnapshot(tab.id);
        markTabSavedAsUtf8ById(tab.id, chosen);
        await syncTabModifiedTimeById(tab.id, chosen);
        onNotify(t('saved'), 'success');
        await refreshCsvPage();
      } catch (reason) {
        if (reason instanceof DocumentIpcError && reason.code === 'FILE_LOCKED') {
          onNotify(t('error_locked'), 'error');
        } else {
          onNotify(`${t('error_save')}: ${String(reason)}`, 'error');
        }
      }
      return true;
    }

    let targetPath = tab.filePath;
    if (isSaveAs) {
      const chosen = await saveDocumentDialog({
        title: t('save_as'),
        defaultPath: `${toSafeFileBaseName(tab.title)}.${tab.extension || 'csv'}`,
        filters: [{ name: 'Delimited Text', extensions: ['csv', 'tsv'] }],
      });
      if (!chosen) return true;
      targetPath = chosen;
    }

    try {
      await applyCsvPatches({ sourcePath: tab.filePath, targetPath, patches: patchList });
      clearCsvDraftPatches(tab.id);
      syncDraftSnapshot(tab.id);
      if (targetPath !== tab.filePath || tab.isHeuristicEncoding) {
        markTabSavedAsUtf8ById(tab.id, targetPath);
      } else {
        onDirtyChange(false);
      }
      await syncTabModifiedTimeById(tab.id, targetPath);
      onNotify(t('saved'), 'success');
      await refreshCsvPage();
    } catch (reason) {
      if (reason instanceof DocumentIpcError && reason.code === 'FILE_LOCKED') {
        onNotify(t('error_locked'), 'error');
      } else {
        onNotify(`${t('error_save')}: ${String(reason)}`, 'error');
      }
    }
    return true;
  }

  function buildExportHtml(): string {
    if (!currentPage) return '';
    const headCells = currentPage.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('');
    const bodyRows = currentPage.rows
      .map((row) => {
        const cells = row.cells
          .map((cell, colIdx) => {
            const patched = patchedCellsSnapshot.get(`${row.rowIndex}:${colIdx}`) ?? cell;
            return `<td>${escapeHtml(patched)}</td>`;
          })
          .join('');
        return `<tr>${cells}</tr>`;
      })
      .join('');
    return `<table><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table>`;
  }

  function getPlainText(): string {
    if (!currentPage) return tab.content;
    const headerLine = currentPage.headers.join('\t');
    const rowLines = currentPage.rows.map((row) => row.cells.join('\t'));
    return [headerLine, ...rowLines].join('\n');
  }

  $effect(() => {
    const sourceKey = `${tab.id}:${tab.reloadVersion}:${tab.filePath ?? ''}:${tab.content.length}`;
    if (sourceKey !== lastSourceKey) {
      lastSourceKey = sourceKey;
      const draft = getCsvDraft(tab.id);
      pageIndex = draft.pageIndex;
      searchQuery = draft.searchQuery;
      patchedCellsSnapshot = new Map(draft.pendingPatches);
      untrack(() => refreshCsvPage());
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        searchInputEl?.focus();
        searchInputEl?.select();
      },
      save: saveCsvEdits,
      getExportHtml: buildExportHtml,
      getPlainText,
    });
  });

  onDestroy(() => {
    clearSearchTimer();
    onRegisterHandle(null);
  });
</script>

<div class="csv-viewer-root">
  <ContextToolbar ariaLabel={t('viewer_csv')}>
    {#snippet left()}
      <div class="toolbar-group">
        {#if currentPage}
          <span class="csv-stats tabular-nums">
            <strong>{currentPage.totalMatchedRows.toLocaleString()}</strong>
            {t('rows')} &middot;
            <strong>{currentPage.totalColumns}</strong>
            {t('columns')}
          </span>
          <span class="toolbar-divider" aria-hidden="true"></span>
        {/if}

        <label class="search-field-wrap">
          <Search size={12} strokeWidth={ICON_STROKE} />
          <input
            bind:this={searchInputEl}
            type="text"
            value={searchQuery}
            placeholder={t('search_cells_ph')}
            class="csv-search"
            oninput={(event) => {
              searchQuery = event.currentTarget.value;
              pageIndex = 1;
              updateCsvDraftView(tab.id, { pageIndex, searchQuery });
              scheduleCsvSearch();
            }}
          />
        </label>

        {#if totalPages > 1}
          <span class="toolbar-divider" aria-hidden="true"></span>
          <button
            class="toolbar-pill"
            disabled={pageIndex <= 1 || isLoading}
            onclick={() => {
              clearSearchTimer();
              pageIndex = Math.max(1, pageIndex - 1);
              updateCsvDraftView(tab.id, { pageIndex });
              refreshCsvPage();
            }}
          >
            &larr; {t('prev')}
          </button>
          <span class="page-label tabular-nums">{pageIndex} {t('of')} {totalPages}</span>
          <button
            class="toolbar-pill"
            disabled={pageIndex >= totalPages || isLoading}
            onclick={() => {
              clearSearchTimer();
              pageIndex = Math.min(totalPages, pageIndex + 1);
              updateCsvDraftView(tab.id, { pageIndex });
              refreshCsvPage();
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
        {#if onPrintDocument}
          <button class="toolbar-pill" onclick={() => onPrintDocument?.()} title={t('print')}>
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

  {#if currentPage}
    <VirtualTable
      bind:this={virtualTableRef}
      headers={currentPage.headers}
      rows={currentPage.rows}
      isEditable={!isReadOnly}
      {isAutoFitEnabled}
      patchedCells={patchedCellsSnapshot}
      onCellCommit={handleCellCommit}
    />
  {/if}
</div>

<style>
  .csv-viewer-root {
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

  .csv-stats {
    font-size: 11.5px;
    color: var(--text-secondary);
    white-space: nowrap;
    padding: 0 2px;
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

  .csv-search {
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
</style>
