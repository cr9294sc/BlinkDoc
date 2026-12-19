<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import Columns3 from '@lucide/svelte/icons/columns-3';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Printer from '@lucide/svelte/icons/printer';
  import Search from '@lucide/svelte/icons/search';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { handoffToDefaultAppAndClose } from '$lib/services/handoff';
  import { queryExcelPage, queryExcelSheets } from '$lib/services/ipc';
  import type { TabularPage } from '$lib/types/document';
  import type { ViewerProps } from '$lib/types/viewer';
  import ContextToolbar from '../shared/ContextToolbar.svelte';
  import VirtualTable from '../shared/VirtualTable.svelte';
  import { buildExcelExportHtml, toExcelPlainText } from './excel-export';

  const EXCEL_PAGE_SIZE = 200;
  const SEARCH_DEBOUNCE_MS = 120;
  const ICON_STROKE = 1.85;

  const EMPTY_PATCH_MAP = new Map<string, string>();

  let {
    tab,
    onRegisterHandle,
    onPrintDocument,
  }: ViewerProps = $props();

  let sheetNames = $state<string[]>([]);
  let activeSheet = $state('');
  let currentPage = $state<TabularPage | null>(null);
  let pageIndex = $state(1);
  let searchQuery = $state('');
  let isLoading = $state(true);
  let isAutoFitEnabled = $state(false);
  let errorMessage = $state<string | null>(null);
  let searchInputEl = $state<HTMLInputElement | null>(null);

  const runWorkbookLoad = createLatestOnly();
  let lastSourceKey = '';
  let searchTimerId: ReturnType<typeof setTimeout> | null = null;

  function clearSearchTimer(): void {
    if (searchTimerId) {
      clearTimeout(searchTimerId);
      searchTimerId = null;
    }
  }

  function scheduleExcelSearch(): void {
    clearSearchTimer();
    searchTimerId = setTimeout(() => {
      searchTimerId = null;
      void refreshExcelPage();
    }, SEARCH_DEBOUNCE_MS);
  }

  let totalPages = $derived(
    currentPage ? Math.max(1, Math.ceil(currentPage.totalMatchedRows / currentPage.pageSize)) : 1,
  );

  async function initializeWorkbook(): Promise<void> {
    if (!tab.filePath) {
      errorMessage = t('empty_doc');
      isLoading = false;
      return;
    }

    let wasAborted = false;
    isLoading = true;
    errorMessage = null;
    try {
      const summary = await runWorkbookLoad(async () => queryExcelSheets(tab.filePath as string));
      sheetNames = summary.sheetNames;
      activeSheet = summary.activeSheet;
      pageIndex = 1;
      await refreshExcelPage();
    } catch (reason) {
      if (isAbortError(reason)) {
        wasAborted = true;
      } else {
        errorMessage = String(reason);
      }
    } finally {
      if (!wasAborted) {
        isLoading = false;
      }
    }
  }

  async function refreshExcelPage(): Promise<void> {
    if (!tab.filePath || !activeSheet) return;
    let wasAborted = false;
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
      currentPage = page;
    } catch (reason) {
      if (isAbortError(reason)) {
        wasAborted = true;
      } else {
        errorMessage = String(reason);
      }
    } finally {
      if (!wasAborted) {
        isLoading = false;
      }
    }
  }

  $effect(() => {
    const sourceKey = `${tab.id}:${tab.reloadVersion}:${tab.filePath ?? ''}`;
    if (sourceKey !== lastSourceKey) {
      lastSourceKey = sourceKey;
      untrack(() => initializeWorkbook());
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        searchInputEl?.focus();
        searchInputEl?.select();
      },
      getExportHtml: () =>
        buildExcelExportHtml({
          sheetName: activeSheet,
          page: currentPage,
          patchedCells: EMPTY_PATCH_MAP,
        }),
      getPlainText: () => toExcelPlainText(currentPage),
    });
  });

  onDestroy(() => {
    clearSearchTimer();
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
              scheduleExcelSearch();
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
              clearSearchTimer();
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
        {#if onPrintDocument}
          <button
            class="toolbar-pill"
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

  {#if errorMessage}
    <div class="state-message error">{errorMessage}</div>
  {:else if currentPage}
    <VirtualTable
      headers={currentPage.headers}
      rows={currentPage.rows}
      isEditable={false}
      {isAutoFitEnabled}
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
            clearSearchTimer();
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
