<script lang="ts">
  import Hash from '@lucide/svelte/icons/hash';
  import { t } from '$lib/i18n/index.svelte';
  import type { OutlineHeading } from '$lib/types/document';
  import type { ViewerId } from '$lib/types/viewer';

  const BASE_INDENT_PX = 8;
  const LEVEL_INDENT_STEP_PX = 12;

  interface Props {
    headings: OutlineHeading[];
    activeViewerId: ViewerId;
    onSelectHeading: (heading: OutlineHeading) => void;
  }

  let { headings, activeViewerId, onSelectHeading }: Props = $props();

  let supportsOutline = $derived(activeViewerId === 'markdown' || activeViewerId === 'word');
</script>

<div class="outline-pane" role="navigation" aria-label={t('outline')}>
  {#if !supportsOutline}
    <div class="outline-empty-state">{t('outline_unsupported')}</div>
  {:else if headings.length === 0}
    <div class="outline-empty-state">{t('outline_empty')}</div>
  {:else}
    <ul class="outline-list">
      {#each headings as heading (heading.id)}
        <li>
          <button
            type="button"
            class="outline-row level-{Math.min(6, Math.max(1, heading.level))}"
            style="padding-left: {BASE_INDENT_PX + (Math.max(1, heading.level) - 1) * LEVEL_INDENT_STEP_PX}px;"
            title={heading.text}
            onclick={() => onSelectHeading(heading)}
          >
            <span class="outline-marker" aria-hidden="true">
              {#if heading.level <= 2}
                <Hash size={12} strokeWidth={1.9} />
              {:else}
                <span class="outline-dot"></span>
              {/if}
            </span>
            <span class="outline-label">{heading.text}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .outline-pane {
    font-family: var(--font-ui);
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 6px;
  }

  .outline-empty-state {
    padding: 24px 14px;
    text-align: center;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-muted);
  }

  .outline-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .outline-row {
    width: 100%;
    height: 28px;
    padding-right: 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 6px;
    text-align: left;
    font-size: 12px;
    cursor: pointer;
    transition: background-color 100ms ease, color 100ms ease;
  }

  .outline-row.level-1,
  .outline-row.level-2 {
    color: var(--text-primary);
    font-weight: 500;
  }

  .outline-row:hover {
    background: var(--control-hover-bg);
    color: var(--text-primary);
  }

  .outline-row:focus-visible {
    outline: 2px solid var(--accent-color);
    outline-offset: -1px;
  }

  .outline-marker {
    width: 14px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .outline-dot {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--text-muted);
  }

  .outline-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
