<script lang="ts">
  import Info from '@lucide/svelte/icons/info';
  import Lock from '@lucide/svelte/icons/lock';
  import Moon from '@lucide/svelte/icons/moon';
  import PenLine from '@lucide/svelte/icons/pen-line';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Sun from '@lucide/svelte/icons/sun';
  import { getLocale, t } from '$lib/i18n/index.svelte';
  import { getTabReadOnlyReason } from '$lib/state/tabs.svelte';
  import type { DocumentTab, LocaleCode, ThemePreference } from '$lib/types/document';

  const BYTES_PER_UNIT = 1024;
  const SIZE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;
  const STATUS_ICON_SIZE_PX = 12;
  const ACTION_ICON_SIZE_PX = 13;
  const INSTANT_WORD_COUNT_MAX_CHARS = 20_000;
  const WORD_COUNT_DEBOUNCE_MS = 150;

  interface Props {
    activeTab: DocumentTab | undefined;
    theme: ThemePreference;
    isWordWrapEnabled: boolean;
    onToggleWordWrap: () => void;
    onToggleLineEnding: () => void;
    onToggleReadOnlyLock: () => void;
    onToggleTheme: () => void;
    onLocaleChange: (locale: LocaleCode) => void;
    onOpenAbout: () => void;
    onReloadFromDisk: () => void;
  }

  let {
    activeTab,
    theme,
    isWordWrapEnabled,
    onToggleWordWrap,
    onToggleLineEnding,
    onToggleReadOnlyLock,
    onToggleTheme,
    onLocaleChange,
    onOpenAbout,
    onReloadFromDisk,
  }: Props = $props();

  let readOnlyReason = $derived(getTabReadOnlyReason(activeTab));
  let isReadOnly = $derived(readOnlyReason !== null);

  let readOnlyLabel = $derived.by(() => {
    switch (readOnlyReason) {
      case 'pdf':
        return t('readonly_pdf');
      case 'office-readonly':
        return t('readonly_office');
      case 'large-file':
        return t('readonly_large');
      case 'legacy-binary':
        return t('readonly_legacy');
      case 'legacy-encoding':
        return t('readonly_encoding');
      case 'permission-denied':
        return t('readonly_permission');
      case 'user-locked':
        return t('user_locked');
      default:
        return t('direct_edit');
    }
  });

  let wordCount = $state(0);

  function countWords(text: string): number {
    let count = 0;
    let inWord = false;
    for (let idx = 0; idx < text.length; idx++) {
      const code = text.charCodeAt(idx);
      const isSpace =
        code === 32 ||
        code === 9 ||
        code === 10 ||
        code === 13 ||
        code === 11 ||
        code === 12 ||
        code === 160;
      if (isSpace) {
        inWord = false;
      } else if (!inWord) {
        inWord = true;
        count += 1;
      }
    }
    return count;
  }

  $effect(() => {
    const content = activeTab?.isBinaryDocument || activeTab?.isLargeText
      ? ''
      : (activeTab?.content ?? '');
    if (content.length <= INSTANT_WORD_COUNT_MAX_CHARS) {
      wordCount = countWords(content);
      return;
    }
    const timerId = setTimeout(() => {
      wordCount = countWords(content);
    }, WORD_COUNT_DEBOUNCE_MS);
    return () => {
      clearTimeout(timerId);
    };
  });

  function formatByteSize(bytes: number): string {
    if (bytes <= 0) return '0 B';
    const unitIndex = Math.min(
      SIZE_UNITS.length - 1,
      Math.floor(Math.log(bytes) / Math.log(BYTES_PER_UNIT)),
    );
    const scaled = bytes / Math.pow(BYTES_PER_UNIT, unitIndex);
    return `${parseFloat(scaled.toFixed(1))} ${SIZE_UNITS[unitIndex]}`;
  }

  function handleLocaleToggle(): void {
    const nextLocale: LocaleCode = getLocale() === 'zh-CN' ? 'en' : 'zh-CN';
    onLocaleChange(nextLocale);
  }
</script>

<footer class="status-bar glass-chrome tabular-nums" aria-label="Status Bar">
  <div class="status-group status-left">
    {#if activeTab}
      <span class="file-path" title={activeTab.filePath || activeTab.title}>
        {activeTab.filePath || activeTab.title}
      </span>

      <button
        class="status-pill"
        class:warn={isReadOnly}
        onclick={onToggleReadOnlyLock}
        title={t('toggle_lock_hint')}
      >
        {#if isReadOnly}
          <Lock size={STATUS_ICON_SIZE_PX} strokeWidth={1.9} />
        {:else}
          <PenLine size={STATUS_ICON_SIZE_PX} strokeWidth={1.9} />
        {/if}
        <span>{readOnlyLabel}</span>
      </button>

      {#if activeTab.hasExternalModification}
        <button
          class="status-pill warn"
          onclick={onReloadFromDisk}
          title={t('external_change_dirty')}
        >
          <RefreshCw size={STATUS_ICON_SIZE_PX} strokeWidth={1.9} />
          <span>{t('external_change_dirty')}</span>
        </button>
      {/if}
    {/if}
  </div>

  <div class="status-group status-right">
    {#if activeTab && !activeTab.isBinaryDocument && !activeTab.isLargeText}
      <span class="status-metric">
        {t('ln')} {activeTab.cursorPos.line}, {t('col')} {activeTab.cursorPos.col}
      </span>
      <span class="status-metric">
        {wordCount} {t('words')} &middot; {activeTab.content.length} {t('chars')}
      </span>
      <button class="status-btn" onclick={onToggleWordWrap}>
        {t('wrap')}: {isWordWrapEnabled ? t('on') : t('off')}
      </button>
      <button class="status-btn" onclick={onToggleLineEnding}>{activeTab.lineEnding}</button>
      <span class="status-metric">{activeTab.encoding || 'UTF-8'}</span>
    {:else if activeTab && !activeTab.isBinaryDocument && activeTab.encoding}
      <span class="status-metric">{activeTab.encoding}</span>
    {/if}

    {#if activeTab && activeTab.fileSizeBytes > 0}
      <span class="status-metric">{formatByteSize(activeTab.fileSizeBytes)}</span>
    {/if}

    <span class="ext-pill">{(activeTab?.extension || 'txt').toUpperCase()}</span>
    <span class="status-divider" aria-hidden="true"></span>

    <button
      class="status-icon-btn"
      onclick={onToggleTheme}
      title={t('toggle_theme')}
      aria-label={t('toggle_theme')}
    >
      {#if theme === 'dark'}
        <Sun size={ACTION_ICON_SIZE_PX} strokeWidth={1.8} />
      {:else}
        <Moon size={ACTION_ICON_SIZE_PX} strokeWidth={1.8} />
      {/if}
    </button>

    <button
      class="status-btn locale-btn"
      onclick={handleLocaleToggle}
      title={t('toggle_locale')}
      aria-label={t('toggle_locale')}
    >
      {getLocale() === 'zh-CN' ? '中' : 'EN'}
    </button>

    <button
      class="status-icon-btn"
      onclick={onOpenAbout}
      title={t('about')}
      aria-label={t('about')}
    >
      <Info size={ACTION_ICON_SIZE_PX} strokeWidth={1.8} />
    </button>
  </div>
</footer>

<style>
  .status-bar {
    height: 24px;
    padding: 0 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    border-top: 1px solid var(--border-subtle);
    color: var(--text-secondary);
    font-size: 11px;
    user-select: none;
    flex-shrink: 0;
    min-width: 0;
  }

  .status-group {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .status-left {
    min-width: 0;
    overflow: hidden;
  }

  .status-right {
    flex-shrink: 0;
  }

  .file-path {
    max-width: 240px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 18px;
    padding: 0 6px;
    border-radius: 4px;
    border: none;
    background: var(--control-hover-bg);
    color: var(--text-secondary);
    font: inherit;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 110ms ease, color 110ms ease;
  }

  .status-pill:hover {
    background: var(--control-active-bg);
    color: var(--text-primary);
  }

  .status-pill.warn {
    background: var(--badge-warn-bg);
    color: var(--badge-warn-text);
  }

  .status-metric {
    white-space: nowrap;
    color: var(--text-secondary);
  }

  .ext-pill {
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--control-hover-bg);
    color: var(--text-primary);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 10.5px;
  }

  .status-divider {
    width: 1px;
    height: 12px;
    background: var(--border-subtle);
  }

  .status-btn,
  .status-icon-btn {
    background: transparent;
    border: none;
    color: var(--text-secondary);
    font: inherit;
    cursor: pointer;
    height: 18px;
    border-radius: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background-color 110ms ease, color 110ms ease;
  }

  .status-btn {
    padding: 0 5px;
    white-space: nowrap;
  }

  .status-icon-btn {
    width: 20px;
    padding: 0;
  }

  .locale-btn {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-weight: 500;
  }

  .status-btn:hover,
  .status-icon-btn:hover {
    background: var(--control-hover-bg);
    color: var(--text-primary);
  }

  .status-btn:focus-visible,
  .status-icon-btn:focus-visible,
  .status-pill:focus-visible {
    outline: 2px solid var(--accent-color);
    outline-offset: -1px;
  }
</style>
