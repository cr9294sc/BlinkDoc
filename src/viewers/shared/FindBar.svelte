<script lang="ts">
  import { tick } from 'svelte';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import Search from '@lucide/svelte/icons/search';
  import X from '@lucide/svelte/icons/x';
  import { t } from '$lib/i18n/index.svelte';

  const FIND_NAV_ICON_SIZE_PX = 13;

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
  <div class="find-bar glass-floating">
    <span class="find-leading-icon" aria-hidden="true">
      <Search size={13} strokeWidth={1.85} />
    </span>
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
    <span class="find-counter tabular-nums">
      {#if matchCount > 0}
        {activeMatchIndex + 1} {t('of')} {matchCount}
      {:else if query.trim()}
        0 {t('matches')}
      {:else}
        0 / 0
      {/if}
    </span>
    <span class="find-divider" aria-hidden="true"></span>
    <button
      class="ghost-btn find-nav-btn"
      onclick={onPrevious}
      title="Shift+Enter"
      aria-label={t('prev')}
    >
      <ArrowUp size={FIND_NAV_ICON_SIZE_PX} strokeWidth={1.9} />
    </button>
    <button
      class="ghost-btn find-nav-btn"
      onclick={onNext}
      title="Enter"
      aria-label={t('next')}
    >
      <ArrowDown size={FIND_NAV_ICON_SIZE_PX} strokeWidth={1.9} />
    </button>
    <button
      class="ghost-btn find-nav-btn"
      onclick={onClose}
      title="Esc"
      aria-label={t('tab_close')}
    >
      <X size={FIND_NAV_ICON_SIZE_PX} strokeWidth={1.9} />
    </button>
  </div>
{/if}

<style>
  .find-bar {
    position: absolute;
    top: 10px;
    right: 14px;
    z-index: 25;
    display: flex;
    align-items: center;
    gap: 4px;
    height: 34px;
    padding: 0 8px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
  }

  .find-leading-icon {
    display: inline-flex;
    align-items: center;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .find-input {
    width: 175px;
    background: transparent;
    color: var(--text-primary);
    border: none;
    padding: 4px 4px;
    font-size: 12px;
    outline: none;
  }

  .find-input::placeholder {
    color: var(--text-muted);
  }

  .find-counter {
    font-size: 11px;
    color: var(--text-muted);
    min-width: 48px;
    text-align: center;
  }

  .find-divider {
    width: 1px;
    height: 14px;
    background: var(--border-subtle);
    margin: 0 2px;
  }

  .find-nav-btn {
    width: 22px;
    height: 22px;
  }
</style>
