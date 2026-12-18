<script lang="ts">
  import Info from '@lucide/svelte/icons/info';
  import Lock from '@lucide/svelte/icons/lock';
  import Moon from '@lucide/svelte/icons/moon';
  import PenLine from '@lucide/svelte/icons/pen-line';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Sun from '@lucide/svelte/icons/sun';
  import X from '@lucide/svelte/icons/x';
  import { getLocale, t } from '$lib/i18n/index.svelte';
  import { getTabReadOnlyReason } from '$lib/state/tabs.svelte';
  import type { DocumentTab, LocaleCode, ThemePreference } from '$lib/types/document';

  const BYTES_PER_UNIT = 1024;
  const SIZE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;
  const STATUS_ICON_SIZE_PX = 12;
  const ACTION_ICON_SIZE_PX = 13;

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
    onSaveAsCopy: () => void;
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
    onSaveAsCopy,
    onReloadFromDisk,
  }: Props = $props();

  let isCompatPopoverOpen = $state(false);

  let readOnlyReason = $derived(getTabReadOnlyReason(activeTab));
  let isReadOnly = $derived(readOnlyReason !== null);
  let isOfficeDocument = $derived(
    activeTab?.viewerId === 'word' || activeTab?.viewerId === 'excel',
  );

  let readOnlyLabel = $derived.by(() => {
    switch (readOnlyReason) {
      case 'pdf':
        return t('readonly_pdf');
      case 'large-file':
        return t('readonly_large');
      case 'legacy-binary':
        return t('readonly_legacy');
      case 'permission-denied':
        return t('readonly_permission');
      case 'user-locked':
        return t('user_locked');
      default:
        return t('direct_edit');
    }
  });

  let wordCount = $derived.by(() => {
    const trimmed = activeTab?.content.trim() ?? '';
    return trimmed ? trimmed.split(/\s+/).length : 0;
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

  function handleWindowClick(): void {
    if (isCompatPopoverOpen) {
      isCompatPopoverOpen = false;
    }
  }

  $effect(() => {
    void activeTab?.id;
    isCompatPopoverOpen = false;
  });
</script>

<svelte:window onclick={handleWindowClick} />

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

      {#if isOfficeDocument}
        <button
          class="status-pill"
          onclick={(event) => {
            event.stopPropagation();
            isCompatPopoverOpen = !isCompatPopoverOpen;
          }}
          title={t('office_compat_title')}
        >
          <Info size={STATUS_ICON_SIZE_PX} strokeWidth={1.85} />
          <span>{t('office_compat_badge')}</span>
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

{#if isCompatPopoverOpen && isOfficeDocument}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="compat-popover glass-floating" onclick={(event) => event.stopPropagation()}>
    <div class="compat-header">
      <strong>{t('office_compat_title')}</strong>
      <button
        class="ghost-btn compat-close-btn"
        onclick={() => (isCompatPopoverOpen = false)}
        aria-label={t('tab_close')}
      >
        <X size={13} strokeWidth={1.9} />
      </button>
    </div>
    <p class="compat-desc">{t('office_compat_desc')}</p>
    <div class="compat-actions">
      <button
        class="compat-primary-btn"
        onclick={() => {
          isCompatPopoverOpen = false;
          onSaveAsCopy();
        }}
      >
        {t('save_copy')}
      </button>
    </div>
  </div>
{/if}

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

  .compat-popover {
    position: fixed;
    left: 12px;
    bottom: 30px;
    z-index: 260;
    width: 310px;
    max-width: calc(100vw - 24px);
    padding: 12px;
    border-radius: 10px;
    border: 1px solid var(--border-subtle);
    color: var(--text-primary);
    font-size: 12px;
  }

  .compat-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 6px;
  }

  .compat-close-btn {
    width: 20px;
    height: 20px;
  }

  .compat-desc {
    margin: 0 0 10px;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--text-secondary);
  }

  .compat-actions {
    display: flex;
    gap: 6px;
  }

  .compat-primary-btn {
    flex: 1;
    height: 26px;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--accent-color);
    color: var(--on-accent-text);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
  }

  .compat-primary-btn:hover {
    filter: brightness(1.06);
  }
</style>
