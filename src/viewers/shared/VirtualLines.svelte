<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';

  const VIRTUAL_LINE_HEIGHT_PX = 22;
  const VIRTUAL_OVERSCAN_LINES = 24;

  interface Props {
    lines: string[];
    startLineOffset?: number;
    isWordWrapEnabled?: boolean;
    activeMatchLineIndex?: number;
    hasMoreLines?: boolean;
    isLoadingMore?: boolean;
    onLoadMore?: () => void;
  }

  let {
    lines = [],
    startLineOffset = 0,
    isWordWrapEnabled = false,
    activeMatchLineIndex = -1,
    hasMoreLines = false,
    isLoadingMore = false,
    onLoadMore = () => {},
  }: Props = $props();

  let scrollEl: HTMLDivElement | null = $state(null);
  let scrollTopPx = $state(0);
  let viewportHeightPx = $state(640);

  let visibleRange = $derived.by(() => {
    if (isWordWrapEnabled) {
      return {
        startIdx: 0,
        endIdx: Math.min(lines.length, 4000),
        topSpacerPx: 0,
        bottomSpacerPx: 0,
      };
    }
    const startIdx = Math.max(
      0,
      Math.floor(scrollTopPx / VIRTUAL_LINE_HEIGHT_PX) - VIRTUAL_OVERSCAN_LINES,
    );
    const count = Math.ceil(viewportHeightPx / VIRTUAL_LINE_HEIGHT_PX) + VIRTUAL_OVERSCAN_LINES * 2;
    const endIdx = Math.min(lines.length, startIdx + count);
    return {
      startIdx,
      endIdx,
      topSpacerPx: startIdx * VIRTUAL_LINE_HEIGHT_PX,
      bottomSpacerPx: Math.max(0, (lines.length - endIdx) * VIRTUAL_LINE_HEIGHT_PX),
    };
  });

  let visibleSlice = $derived(lines.slice(visibleRange.startIdx, visibleRange.endIdx));

  function handleScroll(): void {
    if (!scrollEl) return;
    scrollTopPx = scrollEl.scrollTop;
    viewportHeightPx = scrollEl.clientHeight;
  }

  export function scrollToLineIndex(lineIdx: number): void {
    if (!scrollEl || lineIdx < 0) return;
    const targetTop = Math.max(0, lineIdx * VIRTUAL_LINE_HEIGHT_PX - viewportHeightPx / 3);
    scrollEl.scrollTop = targetTop;
    scrollTopPx = targetTop;
  }

  $effect(() => {
    if (scrollEl) {
      viewportHeightPx = scrollEl.clientHeight || 640;
    }
  });
</script>

<div class="virtual-lines-container" bind:this={scrollEl} onscroll={handleScroll}>
  <div style="height: {visibleRange.topSpacerPx}px;"></div>
  {#each visibleSlice as lineText, idx (visibleRange.startIdx + idx)}
    {@const absoluteIdx = visibleRange.startIdx + idx}
    <div
      class="code-line"
      class:wrapped={isWordWrapEnabled}
      class:highlighted-line={absoluteIdx === activeMatchLineIndex}
    >
      <span class="line-gutter tabular-nums">{startLineOffset + absoluteIdx + 1}</span>
      <span class="line-body selectable-content">{lineText}</span>
    </div>
  {/each}
  <div style="height: {visibleRange.bottomSpacerPx}px;"></div>

  {#if hasMoreLines}
    <div class="load-more-bar">
      <button class="load-more-btn" disabled={isLoadingMore} onclick={onLoadMore}>
        {isLoadingMore ? t('loading_doc') : t('load_more_lines')}
      </button>
    </div>
  {/if}
</div>

<style>
  .virtual-lines-container {
    height: 100%;
    width: 100%;
    min-width: 0;
    min-height: 0;
    overflow: auto;
    padding: 10px 0;
    box-sizing: border-box;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 13.5px;
    line-height: 22px;
    background: var(--canvas-bg);
    color: var(--text-primary);
  }

  .code-line {
    display: flex;
    align-items: flex-start;
    min-height: 22px;
    padding: 0 16px 0 0;
    white-space: pre;
  }

  .code-line.wrapped {
    white-space: pre-wrap;
    word-break: break-word;
  }

  .code-line.highlighted-line {
    background: var(--accent-soft);
  }

  .line-gutter {
    width: 58px;
    min-width: 58px;
    padding-right: 12px;
    text-align: right;
    color: var(--text-muted);
    user-select: none;
    flex-shrink: 0;
  }

  .line-body {
    flex: 1;
  }

  .load-more-bar {
    display: flex;
    justify-content: center;
    padding: 14px;
  }

  .load-more-btn {
    background: var(--control-hover-bg);
    color: var(--text-primary);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    padding: 6px 16px;
    cursor: pointer;
    font-size: 12px;
  }

  .load-more-btn:hover {
    border-color: var(--accent-color);
    color: var(--accent-color);
  }
</style>
