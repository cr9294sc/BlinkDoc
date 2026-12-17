<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '$lib/i18n/index.svelte';

  interface Props {
    isVisible: boolean;
    query: string;
    matchCount: number;
    activeMatchIndex: number;
    onQueryChange: (nextQuery: string) => void;
    onPrevious: () => void;
    onNext: () => void;
    onClose: () => void;
  }

  let {
    isVisible = false,
    query = '',
    matchCount = 0,
    activeMatchIndex = 0,
    onQueryChange = () => {},
    onPrevious = () => {},
    onNext = () => {},
    onClose = () => {},
  }: Props = $props();

  let inputEl: HTMLInputElement | null = $state(null);

  export async function focusInput(): Promise<void> {
    await tick();
    inputEl?.focus();
    inputEl?.select();
  }
</script>

{#if isVisible}
  <div class="find-bar">
    <input
      bind:this={inputEl}
      type="text"
      value={query}
      placeholder={t('search_ph')}
      class="find-input"
      oninput={(event) => onQueryChange(event.currentTarget.value)}
      onkeydown={(event) => {
        if (event.key === 'Enter') {
          if (event.shiftKey) onPrevious();
          else onNext();
        } else if (event.key === 'Escape') {
          onClose();
        }
      }}
    />
    <span class="find-counter">
      {#if matchCount > 0}
        {activeMatchIndex + 1} {t('of')} {matchCount}
      {:else if query.trim()}
        0 {t('matches')}
      {/if}
    </span>
    <button class="find-nav-btn" onclick={onPrevious} title="Shift+Enter">▲</button>
    <button class="find-nav-btn" onclick={onNext} title="Enter">▼</button>
    <button class="find-nav-btn" onclick={onClose} title="Esc">&times;</button>
  </div>
{/if}

<style>
  .find-bar {
    position: absolute;
    top: 10px;
    right: 18px;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    background: var(--surface-secondary, #1e293b);
    border: 1px solid var(--border-color, #334155);
    border-radius: 8px;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35);
  }

  .find-input {
    width: 190px;
    background: var(--bg-color, #0f172a);
    color: var(--text-color, #f8fafc);
    border: 1px solid var(--border-color, #475569);
    border-radius: 4px;
    padding: 4px 8px;
    font-size: 12px;
    outline: none;
  }

  .find-input:focus {
    border-color: #38bdf8;
  }

  .find-counter {
    font-size: 11px;
    color: #94a3b8;
    min-width: 56px;
    text-align: center;
  }

  .find-nav-btn {
    background: transparent;
    border: 1px solid transparent;
    color: var(--text-color, #e2e8f0);
    border-radius: 4px;
    padding: 2px 6px;
    cursor: pointer;
    font-size: 12px;
  }

  .find-nav-btn:hover {
    background: rgba(56, 189, 248, 0.18);
  }
</style>
