<script lang="ts">
  import { FilePlus2, FolderOpen, History, PanelLeft, Save, Search, Share } from '@lucide/svelte';
  import { t } from '$lib/i18n/index.svelte';
  import type { DocumentTab } from '$lib/types/document';

  const TOOLBAR_ICON_SIZE_PX = 15;
  const TOOLBAR_ICON_STROKE = 1.75;

  interface Props {
    windowTitle: string;
    activeTab: DocumentTab | undefined;
    isSidebarOpen: boolean;
    onToggleSidebar: () => void;
    onOpenFolder: () => void;
    onOpenFile: () => void;
    onSave: () => void;
    onOpenExport: () => void;
    onOpenRecents: () => void;
    onFind: () => void;
  }

  let {
    windowTitle,
    activeTab,
    isSidebarOpen,
    onToggleSidebar,
    onOpenFolder,
    onOpenFile,
    onSave,
    onOpenExport,
    onOpenRecents,
    onFind,
  }: Props = $props();
</script>

<header data-tauri-drag-region class="titlebar glass-chrome">
  <div class="titlebar-group">
    <button
      class="ghost-btn"
      class:active={isSidebarOpen}
      onclick={onToggleSidebar}
      title={`${t('toggle_sidebar')} (Ctrl+B)`}
      aria-label={t('toggle_sidebar')}
    >
      <PanelLeft size={TOOLBAR_ICON_SIZE_PX} strokeWidth={TOOLBAR_ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      onclick={onOpenFile}
      title={`${t('open')} (Ctrl+O)`}
      aria-label={t('open')}
    >
      <FilePlus2 size={TOOLBAR_ICON_SIZE_PX} strokeWidth={TOOLBAR_ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      onclick={onOpenFolder}
      title={t('open_folder')}
      aria-label={t('open_folder')}
    >
      <FolderOpen size={TOOLBAR_ICON_SIZE_PX} strokeWidth={TOOLBAR_ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      class:active={Boolean(activeTab?.isDirty)}
      onclick={onSave}
      title={`${t('save')} (Ctrl+S)`}
      aria-label={t('save')}
    >
      <Save size={TOOLBAR_ICON_SIZE_PX} strokeWidth={TOOLBAR_ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      onclick={onOpenExport}
      title={`${t('export')} (Ctrl+E)`}
      aria-label={t('export')}
    >
      <Share size={TOOLBAR_ICON_SIZE_PX} strokeWidth={TOOLBAR_ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      onclick={onOpenRecents}
      title={`${t('recents')} (Ctrl+R)`}
      aria-label={t('recents')}
    >
      <History size={TOOLBAR_ICON_SIZE_PX} strokeWidth={TOOLBAR_ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      onclick={onFind}
      title={`${t('find')} (Ctrl+F)`}
      aria-label={t('find')}
    >
      <Search size={TOOLBAR_ICON_SIZE_PX} strokeWidth={TOOLBAR_ICON_STROKE} />
    </button>
  </div>

  <div class="titlebar-title" data-tauri-drag-region>{windowTitle}</div>

  <div class="titlebar-spacer" data-tauri-drag-region></div>
</header>

<style>
  .titlebar {
    height: 36px;
    color: var(--text-primary);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 10px;
    border-bottom: 1px solid var(--border-subtle);
    user-select: none;
    flex-shrink: 0;
    min-width: 0;
    gap: 8px;
  }

  .titlebar-group {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .titlebar-title {
    font-size: 12px;
    font-weight: 500;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
    text-align: center;
    flex: 1;
    padding: 0 8px;
  }

  .titlebar-spacer {
    width: 168px;
    flex-shrink: 0;
  }
</style>
