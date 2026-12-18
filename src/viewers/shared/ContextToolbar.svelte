<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    ariaLabel?: string;
    left?: Snippet;
    right?: Snippet;
  }

  let { ariaLabel = 'Document Toolbar', left, right }: Props = $props();
</script>

<div class="context-toolbar glass-toolbar" role="toolbar" aria-label={ariaLabel}>
  <div class="toolbar-slot toolbar-slot-left">
    {@render left?.()}
  </div>
  <div class="toolbar-slot toolbar-slot-right">
    {@render right?.()}
  </div>
</div>

<style>
  .context-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: 32px;
    padding: 0 10px;
    border-bottom: 1px solid var(--border-subtle);
    flex-shrink: 0;
    min-width: 0;
    user-select: none;
  }

  .toolbar-slot {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }

  .toolbar-slot-left {
    flex: 1;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }

  .toolbar-slot-left::-webkit-scrollbar {
    display: none;
  }

  .toolbar-slot-right {
    flex-shrink: 0;
  }

  .context-toolbar :global(.toolbar-group) {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .context-toolbar :global(.toolbar-divider) {
    width: 1px;
    height: 14px;
    background: var(--border-subtle);
    margin: 0 4px;
    flex-shrink: 0;
  }

  .context-toolbar :global(.toolbar-pill) {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background-color 110ms ease, color 110ms ease;
  }

  .context-toolbar :global(.toolbar-pill:hover:not(:disabled)) {
    background: var(--control-hover-bg);
    color: var(--text-primary);
  }

  .context-toolbar :global(.toolbar-pill.active) {
    background: var(--accent-soft);
    color: var(--accent-color);
  }

  .context-toolbar :global(.toolbar-pill:disabled) {
    opacity: 0.42;
    cursor: not-allowed;
  }

  .context-toolbar :global(.toolbar-segmented) {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border-radius: 7px;
    background: var(--control-hover-bg);
    border: 1px solid var(--border-subtle);
    gap: 2px;
    flex-shrink: 0;
  }

  .context-toolbar :global(.toolbar-seg-btn) {
    height: 20px;
    padding: 0 8px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--text-secondary);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 110ms ease, color 110ms ease;
  }

  .context-toolbar :global(.toolbar-seg-btn:hover:not(:disabled)) {
    color: var(--text-primary);
  }

  .context-toolbar :global(.toolbar-seg-btn.active) {
    background: var(--canvas-bg);
    color: var(--text-primary);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  }

  .context-toolbar :global(.toolbar-pill:focus-visible),
  .context-toolbar :global(.toolbar-seg-btn:focus-visible) {
    outline: 2px solid var(--accent-color);
    outline-offset: -1px;
  }

  @media (prefers-reduced-motion: reduce) {
    .context-toolbar :global(.toolbar-pill),
    .context-toolbar :global(.toolbar-seg-btn) {
      transition: none;
    }
  }
</style>
