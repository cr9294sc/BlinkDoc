<script lang="ts">
  import { t, getLocale } from '$lib/i18n/index.svelte';
  import type { DocumentTab, LocaleCode, ThemePreference } from '$lib/types/document';
  import type { ViewerId } from '$lib/types/viewer';
  import { getAvailableViewersForExtension, getViewerPlugin } from '$lib/viewers/registry';

  interface Props {
    windowTitle: string;
    activeTab: DocumentTab | undefined;
    theme: ThemePreference;
    onOpenFile: () => void;
    onSave: () => void;
    onOpenExport: () => void;
    onOpenRecents: () => void;
    onFind: () => void;
    onOpenAbout: () => void;
    onToggleTheme: () => void;
    onLocaleChange: (locale: LocaleCode) => void;
    onSelectViewer: (viewerId: ViewerId) => void;
    onToggleEditMode: () => void;
  }

  let {
    windowTitle,
    activeTab,
    theme,
    onOpenFile,
    onSave,
    onOpenExport,
    onOpenRecents,
    onFind,
    onOpenAbout,
    onToggleTheme,
    onLocaleChange,
    onSelectViewer,
    onToggleEditMode,
  }: Props = $props();

  let currentPlugin = $derived(activeTab ? getViewerPlugin(activeTab.viewerId) : null);
  let availableViewers = $derived(
    activeTab ? getAvailableViewersForExtension(activeTab.extension) : [],
  );
  let isEditToggleVisible = $derived(
    Boolean(activeTab && currentPlugin?.supportsEdit && !activeTab.isLargeText),
  );
</script>

<div data-tauri-drag-region class="titlebar">
  <div class="titlebar-group">
    <button onclick={onOpenFile} title="Ctrl+O">{t('open')}</button>
    {#if activeTab?.isEditing || activeTab?.isDirty}
      <button onclick={onSave} title="Ctrl+S">
        {currentPlugin?.savePolicy === 'copy-only' ? t('save_copy') : t('save')}
      </button>
    {/if}
    <button onclick={onOpenExport} title="Ctrl+E">{t('export')}</button>
    <button onclick={onOpenRecents} title="Ctrl+R">{t('recents')}</button>
    <button onclick={onFind} title="Ctrl+F">{t('find')}</button>
    <button onclick={onOpenAbout}>{t('about')}</button>
  </div>

  <div class="titlebar-title" data-tauri-drag-region>{windowTitle}</div>

  <div class="titlebar-group">
    {#if isEditToggleVisible && activeTab}
      <button
        class="edit-toggle-btn"
        class:editing={activeTab.isEditing}
        onclick={onToggleEditMode}
        title="Alt+E"
      >
        {activeTab.isEditing ? `✓ ${t('mode_read')}` : `✏️ ${t('mode_edit')}`}
      </button>
    {/if}

    {#if availableViewers.length > 1 && activeTab}
      <div class="viewer-switcher">
        {#each availableViewers as plugin (plugin.id)}
          <button
            class:active={activeTab.viewerId === plugin.id}
            onclick={() => onSelectViewer(plugin.id)}
          >
            {t(plugin.labelKey)}
          </button>
        {/each}
      </div>
    {/if}

    <button onclick={onToggleTheme} class="icon-btn" title="Theme">
      {theme === 'dark' ? '🌙' : '☀️'}
    </button>

    <select
      value={getLocale()}
      onchange={(event) => onLocaleChange(event.currentTarget.value as LocaleCode)}
      class="locale-select"
      aria-label="Language"
    >
      <option value="zh-CN">中文</option>
      <option value="en">EN</option>
    </select>
  </div>
</div>

<style>
  .titlebar {
    height: 36px;
    background: var(--titlebar-bg, #0f172a);
    color: var(--titlebar-text, #cbd5e1);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 10px;
    border-bottom: 1px solid var(--border-color, #1e293b);
    user-select: none;
    flex-shrink: 0;
  }

  .titlebar-group,
  .viewer-switcher {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .titlebar-title {
    font-size: 12px;
    color: #94a3b8;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 340px;
    padding: 0 8px;
  }

  button {
    background: transparent;
    color: inherit;
    border: 1px solid transparent;
    border-radius: 5px;
    padding: 3px 8px;
    font-size: 12px;
    cursor: pointer;
    white-space: nowrap;
  }

  button:hover {
    background: var(--button-hover, #1e293b);
  }

  button.active {
    background: #0284c7;
    color: #ffffff;
  }

  .edit-toggle-btn {
    border-color: var(--border-color, #334155);
  }

  .edit-toggle-btn.editing {
    background: rgba(16, 185, 129, 0.2);
    border-color: rgba(16, 185, 129, 0.5);
    color: #34d399;
  }

  .locale-select {
    background: var(--surface-secondary, #1e293b);
    color: var(--text-color, #e2e8f0);
    border: 1px solid var(--border-color, #334155);
    border-radius: 4px;
    padding: 2px 6px;
    font-size: 11px;
  }
</style>
