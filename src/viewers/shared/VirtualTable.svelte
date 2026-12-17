<script lang="ts">
  import type { TabularRow } from '$lib/types/document';

  const VIRTUAL_ROW_HEIGHT_PX = 34;
  const VIRTUAL_OVERSCAN_ROWS = 8;

  interface Props {
    headers: string[];
    rows: TabularRow[];
    isEditable?: boolean;
    patchedCells?: ReadonlyMap<string, string>;
    onCellCommit?: (patch: { rowIndex: number; colIndex: number; value: string }) => void;
  }

  let {
    headers = [],
    rows = [],
    isEditable = false,
    patchedCells = new Map<string, string>(),
    onCellCommit = () => {},
  }: Props = $props();

  let scrollContainer: HTMLDivElement | null = $state(null);
  let scrollTopPx = $state(0);
  let viewportHeightPx = $state(600);

  let visibleRange = $derived.by(() => {
    const startIdx = Math.max(
      0,
      Math.floor(scrollTopPx / VIRTUAL_ROW_HEIGHT_PX) - VIRTUAL_OVERSCAN_ROWS,
    );
    const visibleCount = Math.ceil(viewportHeightPx / VIRTUAL_ROW_HEIGHT_PX) + VIRTUAL_OVERSCAN_ROWS * 2;
    const endIdx = Math.min(rows.length, startIdx + visibleCount);
    return {
      startIdx,
      endIdx,
      topSpacerPx: startIdx * VIRTUAL_ROW_HEIGHT_PX,
      bottomSpacerPx: Math.max(0, (rows.length - endIdx) * VIRTUAL_ROW_HEIGHT_PX),
    };
  });

  let visibleRows = $derived(rows.slice(visibleRange.startIdx, visibleRange.endIdx));

  function handleScroll(): void {
    if (!scrollContainer) return;
    scrollTopPx = scrollContainer.scrollTop;
    viewportHeightPx = scrollContainer.clientHeight;
  }

  function getDisplayCell(rowIndex: number, colIndex: number, rawValue: string): string {
    return patchedCells.get(`${rowIndex}:${colIndex}`) ?? rawValue;
  }

  $effect(() => {
    if (scrollContainer) {
      viewportHeightPx = scrollContainer.clientHeight || 600;
    }
  });
</script>

<div class="virtual-table-scroll" bind:this={scrollContainer} onscroll={handleScroll}>
  <table class="virtual-table">
    <thead>
      <tr>
        <th class="row-num-head">#</th>
        {#each headers as header, colIdx (colIdx)}
          <th>{header || `Col ${colIdx + 1}`}</th>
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
            {@const cellText = getDisplayCell(row.rowIndex, colIdx, row.cells[colIdx] ?? '')}
            {@const isPatched = patchedCells.has(`${row.rowIndex}:${colIdx}`)}
            <td class:patched-cell={isPatched}>
              {#if isEditable}
                <div
                  contenteditable="true"
                  class="editable-cell"
                  onblur={(event) => {
                    const nextValue = event.currentTarget.innerText;
                    if (nextValue !== cellText) {
                      onCellCommit({ rowIndex: row.rowIndex, colIndex: colIdx, value: nextValue });
                    }
                  }}
                >
                  {cellText}
                </div>
              {:else}
                <div class="readonly-cell">{cellText}</div>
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
    overflow: auto;
    position: relative;
  }

  .virtual-table {
    width: max-content;
    min-width: 100%;
    border-collapse: collapse;
    font-size: 13px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }

  .virtual-table thead th {
    position: sticky;
    top: 0;
    z-index: 2;
    background: var(--surface-secondary, #1e293b);
    color: var(--text-color, #e2e8f0);
    border-bottom: 1px solid var(--border-color, #334155);
    border-right: 1px solid var(--border-color, #334155);
    padding: 7px 12px;
    text-align: left;
    font-weight: 600;
    white-space: nowrap;
  }

  .row-num-head,
  .row-num-cell {
    width: 56px;
    min-width: 56px;
    text-align: right !important;
    color: #64748b;
    background: var(--surface-bg, #0f172a);
    user-select: none;
  }

  .data-row {
    height: 34px;
  }

  .data-row td {
    border-bottom: 1px solid var(--border-color, #1e293b);
    border-right: 1px solid var(--border-color, #1e293b);
    padding: 0;
    vertical-align: middle;
  }

  .readonly-cell,
  .editable-cell {
    padding: 6px 12px;
    min-width: 90px;
    max-width: 360px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    outline: none;
  }

  .editable-cell:focus {
    background: rgba(56, 189, 248, 0.12);
    box-shadow: inset 0 0 0 1px #38bdf8;
    white-space: pre-wrap;
  }

  .patched-cell {
    background: rgba(16, 185, 129, 0.14);
  }
</style>
