<script lang="ts">
  import { FilePlus, Folder, FolderOpen, FolderPlus, RefreshCw } from '@lucide/svelte';
  import { t } from '$lib/i18n/index.svelte';
  import type { DirectoryEntry, FlattenedTreeNode } from '$lib/types/document';
  import FileTree from './FileTree.svelte';

  const HEADER_ICON_SIZE_PX = 14;
  const HEADER_ACTION_SIZE_PX = 13;
  const ICON_STROKE = 1.75;

  interface Props {
    rootPath: string | null;
    rootName: string;
    nodes: FlattenedTreeNode[];
    selectedPath: string | null;
    activeFilePath: string | null;
    isRootLoading: boolean;
    onOpenFolder: () => Promise<void>;
    onSelectEntry: (entryPath: string) => void;
    onToggleDirectory: (dirPath: string) => Promise<void>;
    onExpandDirectory: (dirPath: string) => Promise<void>;
    onOpenFile: (filePath: string) => Promise<void>;
    onCreateFile: (parentDir: string, fileName: string) => Promise<DirectoryEntry | null>;
    onCreateDirectory: (parentDir: string, dirName: string) => Promise<DirectoryEntry | null>;
    onRenameEntry: (entry: DirectoryEntry, nextName: string) => Promise<DirectoryEntry | null>;
    onRefreshDirectory: (dirPath: string) => Promise<void>;
  }

  let {
    rootPath,
    rootName,
    nodes,
    selectedPath,
    activeFilePath,
    isRootLoading,
    onOpenFolder,
    onSelectEntry,
    onToggleDirectory,
    onExpandDirectory,
    onOpenFile,
    onCreateFile,
    onCreateDirectory,
    onRenameEntry,
    onRefreshDirectory,
  }: Props = $props();

  let fileTreeRef = $state<{
    startCreateFile?: (targetEntry?: DirectoryEntry | null, depth?: number) => Promise<void>;
    startCreateDirectory?: (targetEntry?: DirectoryEntry | null, depth?: number) => Promise<void>;
  } | null>(null);

  function findSelectedNode(): FlattenedTreeNode | undefined {
    if (!selectedPath) return undefined;
    return nodes.find((node) => node.entry.path === selectedPath);
  }
</script>

<aside class="workbench-sidebar glass-chrome" aria-label={t('explorer')}>
  <div class="sidebar-header">
    <div class="sidebar-title-group" title={rootPath || t('explorer')}>
      <span class="sidebar-title-icon">
        <Folder size={HEADER_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
      </span>
      <span class="sidebar-title-text">{rootName}</span>
    </div>

    <div class="sidebar-actions">
      {#if rootPath}
        <button
          class="ghost-btn sidebar-action-btn"
          onclick={() => {
            const selected = findSelectedNode();
            void fileTreeRef?.startCreateFile?.(selected?.entry ?? null, selected?.depth ?? 0);
          }}
          title={t('new_file')}
          aria-label={t('new_file')}
        >
          <FilePlus size={HEADER_ACTION_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button
          class="ghost-btn sidebar-action-btn"
          onclick={() => {
            const selected = findSelectedNode();
            void fileTreeRef?.startCreateDirectory?.(
              selected?.entry ?? null,
              selected?.depth ?? 0,
            );
          }}
          title={t('new_folder')}
          aria-label={t('new_folder')}
        >
          <FolderPlus size={HEADER_ACTION_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
        <button
          class="ghost-btn sidebar-action-btn"
          onclick={() => rootPath && void onRefreshDirectory(rootPath)}
          title={t('refresh_dir')}
          aria-label={t('refresh_dir')}
        >
          <RefreshCw size={HEADER_ACTION_SIZE_PX} strokeWidth={ICON_STROKE} />
        </button>
      {/if}
      <button
        class="ghost-btn sidebar-action-btn"
        onclick={() => void onOpenFolder()}
        title={t('open_folder')}
        aria-label={t('open_folder')}
      >
        <FolderOpen size={HEADER_ACTION_SIZE_PX} strokeWidth={ICON_STROKE} />
      </button>
    </div>
  </div>

  {#if rootPath}
    <FileTree
      bind:this={fileTreeRef}
      {rootPath}
      {nodes}
      {selectedPath}
      {activeFilePath}
      {isRootLoading}
      {onSelectEntry}
      {onToggleDirectory}
      {onExpandDirectory}
      {onOpenFile}
      {onCreateFile}
      {onCreateDirectory}
      {onRenameEntry}
      {onRefreshDirectory}
    />
  {:else}
    <div class="sidebar-empty">
      <p class="empty-title">{t('no_folder_open')}</p>
      <p class="empty-hint">{t('no_folder_hint')}</p>
      <button class="open-folder-cta" onclick={() => void onOpenFolder()}>
        <FolderOpen size={14} strokeWidth={1.85} />
        <span>{t('open_folder')}</span>
      </button>
    </div>
  {/if}
</aside>

<style>
  .workbench-sidebar {
    width: var(--sidebar-width, 240px);
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .sidebar-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 32px;
    padding: 0 8px 0 10px;
    border-bottom: 1px solid var(--border-subtle);
    flex-shrink: 0;
    gap: 6px;
  }

  .sidebar-title-group {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }

  .sidebar-title-icon {
    display: inline-flex;
    align-items: center;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .sidebar-title-text {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sidebar-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .sidebar-action-btn {
    width: 22px;
    height: 22px;
  }

  .sidebar-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px 18px;
    text-align: center;
    gap: 8px;
  }

  .empty-title {
    margin: 0;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .empty-hint {
    margin: 0 0 6px;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--text-secondary);
  }

  .open-folder-cta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 12px;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--accent-color);
    color: #ffffff;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }

  .open-folder-cta:hover {
    filter: brightness(1.06);
  }
</style>
