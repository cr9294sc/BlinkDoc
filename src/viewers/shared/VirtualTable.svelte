<script lang="ts">
  import { tick } from 'svelte';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
  import type { TabularRow } from '$lib/types/document';

  const VIRTUAL_ROW_HEIGHT_PX = 34;
  const VIRTUAL_OVERSCAN_ROWS = 8;
  const DEFAULT_MIN_COL_WIDTH_PX = 100;
  const AUTOFIT_CHAR_PX = 8.2;
  const AUTOFIT_PADDING_PX = 30;
  const AUTOFIT_MAX_WIDTH_PX = 420;
  const AUTOFIT_SAMPLE_LIMIT = 150;

  type SortDirection = 'asc' | 'desc';

  interface Props {
    headers: string[];
    rows: TabularRow[];
    isEditable?: boolean;
    isAutoFitEnabled?: boolean;
    patchedCells?: ReadonlyMap<string, string>;
    onCellCommit?: (patch: {
      rowIndex: number;
      colIndex: number;
      originalValue: string;
      value: string;
    }) => void;
  }

  let {
    headers = [],
    rows = [],
    isEditable = false,
    isAutoFitEnabled = false,
    patchedCells = new Map<string, string>(),
    onCellCommit = () => {},
  }: Props = $props();

  const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  let scrollContainer: HTMLDivElement | null = $state(null);
  let scrollTopPx = $state(0);
  let viewportHeightPx = $state(600);

  let sortColumnIdx = $state<number | null>(null);
  let sortDirection = $state<SortDirection>('asc');
  let selectedCellKey = $state<string | null>(null);
  let editingCellKey = $state<string | null>(null);
  let editingDraftValue = $state('');
  let editInputEl = $state<HTMLInputElement | null>(null);
  let activeEditMeta: {
    rowIndex: number;
    colIndex: number;
    originalValue: string;
    currentValue: string;
  } | null = null;
  let isCancellingEdit = false;

  let sortedRows = $derived.by(() => {
    if (sortColumnIdx === null) return rows;
    const colIdx = sortColumnIdx;
    const multiplier = sortDirection === 'asc' ? 1 : -1;
    return [...rows].sort((leftRow, rightRow) => {
      const leftVal = patchedCells.get(`${leftRow.rowIndex}:${colIdx}`) ?? leftRow.cells[colIdx] ?? '';
      const rightVal =
        patchedCells.get(`${rightRow.rowIndex}:${colIdx}`) ?? rightRow.cells[colIdx] ?? '';
      return textCollator.compare(leftVal, rightVal) * multiplier;
    });
  });

  let columnWidthsPx = $derived.by(() => {
    if (!isAutoFitEnabled) return [];
    const sampleRows = sortedRows.slice(0, AUTOFIT_SAMPLE_LIMIT);
    return headers.map((header, colIdx) => {
      let maxChars = (header || `Col ${colIdx + 1}`).length + 2;
      for (const row of sampleRows) {
        const displayValue = getDisplayCell(row.rowIndex, colIdx, row.cells[colIdx] ?? '');
        if (displayValue.length > maxChars) {
          maxChars = displayValue.length;
        }
      }
      return Math.min(
        AUTOFIT_MAX_WIDTH_PX,
        Math.max(DEFAULT_MIN_COL_WIDTH_PX, Math.ceil(maxChars * AUTOFIT_CHAR_PX + AUTOFIT_PADDING_PX)),
      );
    });
  });

  let visibleRange = $derived.by(() => {
    const startIdx = Math.max(
      0,
      Math.floor(scrollTopPx / VIRTUAL_ROW_HEIGHT_PX) - VIRTUAL_OVERSCAN_ROWS,
    );
    const visibleCount =
      Math.ceil(viewportHeightPx / VIRTUAL_ROW_HEIGHT_PX) + VIRTUAL_OVERSCAN_ROWS * 2;
    const endIdx = Math.min(sortedRows.length, startIdx + visibleCount);
    return {
      startIdx,
      endIdx,
      topSpacerPx: startIdx * VIRTUAL_ROW_HEIGHT_PX,
      bottomSpacerPx: Math.max(0, (sortedRows.length - endIdx) * VIRTUAL_ROW_HEIGHT_PX),
    };
  });

  let visibleRows = $derived(sortedRows.slice(visibleRange.startIdx, visibleRange.endIdx));

  function handleScroll(): void {
    if (!scrollContainer) return;
    scrollTopPx = scrollContainer.scrollTop;
    viewportHeightPx = scrollContainer.clientHeight;
  }

  function getDisplayCell(rowIndex: number, colIndex: number, rawValue: string): string {
    return patchedCells.get(`${rowIndex}:${colIndex}`) ?? rawValue;
  }

  function toggleColumnSort(colIdx: number): void {
    if (sortColumnIdx !== colIdx) {
      sortColumnIdx = colIdx;
      sortDirection = 'asc';
      return;
    }
    if (sortDirection === 'asc') {
      sortDirection = 'desc';
      return;
    }
    sortColumnIdx = null;
  }

  async function beginCellEdit(
    origRowIndex: number,
    colIdx: number,
    rawOriginalValue: string,
    currentValue: string,
  ): Promise<void> {
    if (!isEditable) return;
    const key = `${origRowIndex}:${colIdx}`;
    selectedCellKey = key;
    editingCellKey = key;
    editingDraftValue = currentValue;
    activeEditMeta = {
      rowIndex: origRowIndex,
      colIndex: colIdx,
      originalValue: rawOriginalValue,
      currentValue,
    };
    isCancellingEdit = false;
    await tick();
    editInputEl?.focus();
    editInputEl?.select();
  }

  function commitCellEdit(
    origRowIndex: number,
    colIdx: number,
    rawOriginalValue: string,
    displayedValue: string,
  ): void {
    if (isCancellingEdit) {
      isCancellingEdit = false;
      editingCellKey = null;
      activeEditMeta = null;
      return;
    }
    const nextValue = editingDraftValue;
    editingCellKey = null;
    activeEditMeta = null;
    if (nextValue !== displayedValue) {
      onCellCommit({
        rowIndex: origRowIndex,
        colIndex: colIdx,
        originalValue: rawOriginalValue,
        value: nextValue,
      });
    }
  }

  export function flushActiveEdit(): void {
    if (editingCellKey === null || !activeEditMeta) return;
    const { rowIndex, colIndex, originalValue, currentValue } = activeEditMeta;
    commitCellEdit(rowIndex, colIndex, originalValue, currentValue);
  }

  function cancelCellEdit(): void {
    isCancellingEdit = true;
    editingCellKey = null;
    activeEditMeta = null;
  }

  $effect(() => {
    if (scrollContainer) {
      viewportHeightPx = scrollContainer.clientHeight || 600;
    }
  });
</script>

<div class="virtual-table-scroll" bind:this={scrollContainer} onscroll={handleScroll}>
  <table class="virtual-table" role="grid">
    {#if isAutoFitEnabled && columnWidthsPx.length > 0}
      <colgroup>
        <col style="width: 56px;" />
        {#each columnWidthsPx as widthPx, colIdx (colIdx)}
          <col style="width: {widthPx}px; min-width: {widthPx}px;" />
        {/each}
      </colgroup>
    {/if}
    <thead>
      <tr>
        <th scope="col" class="row-num-head">#</th>
        {#each headers as header, colIdx (colIdx)}
          <th
            scope="col"
            aria-sort={sortColumnIdx === colIdx
              ? sortDirection === 'asc'
                ? 'ascending'
                : 'descending'
              : undefined}
          >
            <button
              type="button"
              class="sort-header-btn"
              class:sorted={sortColumnIdx === colIdx}
              onclick={() => toggleColumnSort(colIdx)}
            >
              <span class="header-label">{header || `Col ${colIdx + 1}`}</span>
              <span class="sort-icon" aria-hidden="true">
                {#if sortColumnIdx === colIdx && sortDirection === 'asc'}
                  <ArrowUp size={12} strokeWidth={2} />
                {:else if sortColumnIdx === colIdx && sortDirection === 'desc'}
                  <ArrowDown size={12} strokeWidth={2} />
                {:else}
                  <ArrowUpDown size={11} strokeWidth={1.7} />
                {/if}
              </span>
            </button>
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#if visibleRange.topSpacerPx > 0}
        <tr style="height: {visibleRange.topSpacerPx}px;"><td colspan={headers.length + 1}></td></tr>
      {/if}

      {#each visibleRows as row (row.rowIndex)}
        <tr class="data-row">
          <td class="row-num-cell">{row.rowIndex}</td>
          {#each headers as _, colIdx (colIdx)}
            {@const cellKey = `${row.rowIndex}:${colIdx}`}
            {@const rawCellText = row.cells[colIdx] ?? ''}
            {@const cellText = getDisplayCell(row.rowIndex, colIdx, rawCellText)}
            {@const isPatched = patchedCells.has(cellKey)}
            {@const isSelected = selectedCellKey === cellKey}
            {@const isEditing = editingCellKey === cellKey}
            <td
              class:patched-cell={isPatched}
              class:selected-cell={isSelected}
              onclick={() => (selectedCellKey = cellKey)}
              ondblclick={() => void beginCellEdit(row.rowIndex, colIdx, rawCellText, cellText)}
            >
              {#if isEditing}
                <input
                  bind:this={editInputEl}
                  bind:value={editingDraftValue}
                  type="text"
                  class="cell-editor-input selectable-content"
                  onblur={() => commitCellEdit(row.rowIndex, colIdx, rawCellText, cellText)}
                  onkeydown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      event.currentTarget.blur();
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      cancelCellEdit();
                    }
                  }}
                />
              {:else}
                <div
                  role="gridcell"
                  class="cell-display selectable-content"
                  class:editable={isEditable}
                  tabindex={isSelected ? 0 : -1}
                  onkeydown={(event) => {
                    if (isEditable && event.key === 'Enter') {
                      event.preventDefault();
                      void beginCellEdit(row.rowIndex, colIdx, rawCellText, cellText);
                    }
                  }}
                >
                  {cellText}
                </div>
              {/if}
            </td>
          {/each}
        </tr>
      {/each}

      {#if visibleRange.bottomSpacerPx > 0}
        <tr style="height: {visibleRange.bottomSpacerPx}px;"><td colspan={headers.length + 1}></td></tr>
      {/if}
    </tbody>
  </table>
</div>

<style>
  .virtual-table-scroll {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: auto;
    position: relative;
    contain: layout style;
  }

  .virtual-table {
    width: max-content;
    min-width: 100%;
    border-collapse: collapse;
    font-size: 13px;
    font-family: var(--font-mono);
  }

  .virtual-table thead th {
    position: sticky;
    top: 0;
    z-index: 2;
    background: var(--workspace-backdrop);
    color: var(--text-primary);
    border-bottom: 1px solid var(--border-subtle);
    border-right: 1px solid var(--border-subtle);
    padding: 0;
    text-align: left;
    font-weight: 600;
    white-space: nowrap;
  }

  .virtual-table thead th.row-num-head {
    padding: 7px 12px;
  }

  .sort-header-btn {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 12px;
    border: none;
    background: transparent;
    color: inherit;
    font-family: var(--font-ui);
    font-size: 12px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }

  .sort-header-btn:hover {
    background: var(--control-hover-bg);
  }

  .sort-header-btn.sorted {
    color: var(--accent-color);
  }

  .sort-icon {
    display: inline-flex;
    align-items: center;
    opacity: 0.45;
    flex-shrink: 0;
  }

  .sort-header-btn.sorted .sort-icon,
  .sort-header-btn:hover .sort-icon {
    opacity: 1;
  }

  .row-num-head,
  .row-num-cell {
    width: 56px;
    min-width: 56px;
    text-align: right;
    color: var(--text-muted);
    background: var(--canvas-bg);
    user-select: none;
    font-variant-numeric: tabular-nums;
  }

  .row-num-cell {
    padding: 0 12px;
  }

  .data-row {
    height: 34px;
  }

  .data-row td {
    border-bottom: 1px solid var(--border-subtle);
    border-right: 1px solid var(--border-subtle);
    padding: 0;
    vertical-align: middle;
  }

  .cell-display {
    padding: 6px 12px;
    min-width: 90px;
    max-width: 360px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    outline: none;
  }

  .cell-display.editable {
    cursor: cell;
  }

  .selected-cell {
    box-shadow: inset 0 0 0 1.5px var(--accent-color);
  }

  .cell-editor-input {
    width: 100%;
    height: 32px;
    padding: 0 11px;
    border: none;
    background: var(--accent-soft);
    color: var(--text-primary);
    font-family: var(--font-mono);
    font-size: 13px;
    outline: none;
  }

  .patched-cell {
    background: rgba(16, 185, 129, 0.14);
  }
</style>
