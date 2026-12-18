<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import {
    BookOpen,
    ChevronDown,
    ChevronRight,
    FileCode,
    FilePlus,
    FileSpreadsheet,
    FileText,
    Folder,
    FolderOpen,
    FolderPlus,
    FolderSearch,
    LoaderCircle,
    Pencil,
    RefreshCw,
  } from '@lucide/svelte';
  import { getParentDirectory } from '$lib/common/file-path';
  import { t } from '$lib/i18n/index.svelte';
  import { revealInExplorer } from '$lib/services/ipc';
  import type { DirectoryEntry, FlattenedTreeNode } from '$lib/types/document';

  const TREE_ROW_HEIGHT_PX = 28;
  const TREE_OVERSCAN_ROWS = 12;
  const TREE_INDENT_STEP_PX = 14;
  const TREE_BASE_PADDING_PX = 6;
  const DEFAULT_VIEWPORT_HEIGHT_PX = 520;
  const TREE_ICON_SIZE_PX = 14;
  const CHEVRON_ICON_SIZE_PX = 13;
  const ICON_STROKE = 1.75;

  const CODE_EXTENSIONS = new Set([
    'rs',
    'ts',
    'tsx',
    'js',
    'jsx',
    'svelte',
    'json',
    'yaml',
    'yml',
    'toml',
    'xml',
    'html',
    'htm',
    'css',
    'scss',
    'py',
    'c',
    'cpp',
    'h',
    'hpp',
    'sql',
    'sh',
    'bat',
    'ps1',
    'svg',
    'env',
    'ini',
    'conf',
  ]);

  type InlineEditAction =
    | { kind: 'create-file'; targetDir: string; depth: number }
    | { kind: 'create-dir'; targetDir: string; depth: number }
    | { kind: 'rename'; entry: DirectoryEntry; depth: number };

  type DisplayTreeRow =
    | {
        rowKey: string;
        kind: 'node';
        node: FlattenedTreeNode;
      }
    | {
        rowKey: string;
        kind: 'inline-create';
        action: Extract<InlineEditAction, { kind: 'create-file' | 'create-dir' }>;
      };

  interface Props {
    rootPath: string;
    nodes: FlattenedTreeNode[];
    selectedPath: string | null;
    activeFilePath: string | null;
    isRootLoading: boolean;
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
    nodes,
    selectedPath,
    activeFilePath,
    isRootLoading,
    onSelectEntry,
    onToggleDirectory,
    onExpandDirectory,
    onOpenFile,
    onCreateFile,
    onCreateDirectory,
    onRenameEntry,
    onRefreshDirectory,
  }: Props = $props();

  let scrollContainerEl = $state<HTMLDivElement | null>(null);
  let scrollTopPx = $state(0);
  let viewportHeightPx = $state(DEFAULT_VIEWPORT_HEIGHT_PX);

  let inlineAction = $state<InlineEditAction | null>(null);
  let inlineDraftValue = $state('');
  let inlineInputEl = $state<HTMLInputElement | null>(null);
  let isSubmittingInline = false;

  let contextMenu = $state<{
    visible: boolean;
    x: number;
    y: number;
    entry: DirectoryEntry | null;
    depth: number;
  }>({
    visible: false,
    x: 0,
    y: 0,
    entry: null,
    depth: 0,
  });

  let containerResizeObserver: ResizeObserver | null = null;

  let displayRows = $derived.by((): DisplayTreeRow[] => {
    const rows: DisplayTreeRow[] = nodes.map((node) => ({
      rowKey: node.entry.path,
      kind: 'node',
      node,
    }));

    if (
      inlineAction &&
      (inlineAction.kind === 'create-file' || inlineAction.kind === 'create-dir')
    ) {
      const createRow: DisplayTreeRow = {
        rowKey: `__inline_create__:${inlineAction.targetDir}`,
        kind: 'inline-create',
        action: inlineAction,
      };
      if (createRow.action.targetDir === rootPath) {
        rows.unshift(createRow);
      } else {
        const targetDir = createRow.action.targetDir;
        const parentIdx = rows.findIndex(
          (row) => row.kind === 'node' && row.node.entry.path === targetDir,
        );
        if (parentIdx !== -1) {
          rows.splice(parentIdx + 1, 0, createRow);
        } else {
          rows.unshift(createRow);
        }
      }
    }

    return rows;
  });

  let visibleRange = $derived.by(() => {
    const startIdx = Math.max(
      0,
      Math.floor(scrollTopPx / TREE_ROW_HEIGHT_PX) - TREE_OVERSCAN_ROWS,
    );
    const visibleCount =
      Math.ceil(viewportHeightPx / TREE_ROW_HEIGHT_PX) + TREE_OVERSCAN_ROWS * 2;
    const endIdx = Math.min(displayRows.length, startIdx + visibleCount);

    return {
      startIdx,
      endIdx,
      topSpacerPx: startIdx * TREE_ROW_HEIGHT_PX,
      bottomSpacerPx: Math.max(0, (displayRows.length - endIdx) * TREE_ROW_HEIGHT_PX),
    };
  });

  let visibleRows = $derived(displayRows.slice(visibleRange.startIdx, visibleRange.endIdx));

  function getFileIconKind(entry: DirectoryEntry): 'code' | 'markdown' | 'word' | 'sheet' | 'pdf' | 'plain' {
    const ext = entry.ext.toLowerCase();
    if (ext === 'pdf') return 'pdf';
    if (ext === 'xlsx' || ext === 'xls' || ext === 'xlsm' || ext === 'xlsb' || ext === 'ods' || ext === 'csv' || ext === 'tsv') {
      return 'sheet';
    }
    if (ext === 'docx' || ext === 'doc' || ext === 'rtf') return 'word';
    if (ext === 'md' || ext === 'markdown') return 'markdown';
    if (CODE_EXTENSIONS.has(ext)) return 'code';
    return 'plain';
  }

  function handleTreeScroll(): void {
    if (!scrollContainerEl) return;
    scrollTopPx = scrollContainerEl.scrollTop;
    viewportHeightPx = scrollContainerEl.clientHeight || DEFAULT_VIEWPORT_HEIGHT_PX;
  }

  function resolveTargetDirectoryForAction(entry: DirectoryEntry | null, depth: number): {
    targetDir: string;
    childDepth: number;
  } {
    if (!entry) {
      return { targetDir: rootPath, childDepth: 0 };
    }
    if (entry.isDir) {
      return { targetDir: entry.path, childDepth: depth + 1 };
    }
    const parent = getParentDirectory(entry.path) || rootPath;
    return { targetDir: parent, childDepth: Math.max(0, depth) };
  }

  export async function startCreateFile(
    targetEntry: DirectoryEntry | null = null,
    entryDepth = 0,
  ): Promise<void> {
    const { targetDir, childDepth } = resolveTargetDirectoryForAction(targetEntry, entryDepth);
    if (targetDir !== rootPath) {
      await onExpandDirectory(targetDir);
    }
    inlineDraftValue = '';
    inlineAction = { kind: 'create-file', targetDir, depth: childDepth };
    await focusInlineInput({ selectStemOnly: false });
  }

  export async function startCreateDirectory(
    targetEntry: DirectoryEntry | null = null,
    entryDepth = 0,
  ): Promise<void> {
    const { targetDir, childDepth } = resolveTargetDirectoryForAction(targetEntry, entryDepth);
    if (targetDir !== rootPath) {
      await onExpandDirectory(targetDir);
    }
    inlineDraftValue = '';
    inlineAction = { kind: 'create-dir', targetDir, depth: childDepth };
    await focusInlineInput({ selectStemOnly: false });
  }

  async function startRename(entry: DirectoryEntry, depth: number): Promise<void> {
    inlineDraftValue = entry.name;
    inlineAction = { kind: 'rename', entry, depth };
    await focusInlineInput({ selectStemOnly: !entry.isDir });
  }

  async function focusInlineInput(options: { selectStemOnly: boolean }): Promise<void> {
    await tick();
    if (!inlineInputEl) return;
    inlineInputEl.focus();
    if (options.selectStemOnly) {
      const dotIdx = inlineDraftValue.lastIndexOf('.');
      if (dotIdx > 0) {
        inlineInputEl.setSelectionRange(0, dotIdx);
        return;
      }
    }
    inlineInputEl.select();
  }

  function cancelInlineEdit(): void {
    inlineAction = null;
    inlineDraftValue = '';
  }

  async function commitInlineEdit(): Promise<void> {
    if (!inlineAction || isSubmittingInline) return;
    const action = inlineAction;
    const trimmedName = inlineDraftValue.trim();

    if (!trimmedName) {
      cancelInlineEdit();
      return;
    }

    isSubmittingInline = true;
    try {
      if (action.kind === 'create-file') {
        const created = await onCreateFile(action.targetDir, trimmedName);
        if (created) {
          cancelInlineEdit();
          await onOpenFile(created.path);
        }
      } else if (action.kind === 'create-dir') {
        const created = await onCreateDirectory(action.targetDir, trimmedName);
        if (created) {
          cancelInlineEdit();
        }
      } else if (action.kind === 'rename') {
        if (trimmedName === action.entry.name) {
          cancelInlineEdit();
          return;
        }
        const renamed = await onRenameEntry(action.entry, trimmedName);
        if (renamed) {
          cancelInlineEdit();
        }
      }
    } finally {
      isSubmittingInline = false;
    }
  }

  function handleInlineKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      void commitInlineEdit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelInlineEdit();
    }
  }

  function openNodeContextMenu(event: MouseEvent, node: FlattenedTreeNode): void {
    event.preventDefault();
    event.stopPropagation();
    onSelectEntry(node.entry.path);
    contextMenu = {
      visible: true,
      x: Math.min(event.clientX, window.innerWidth - 196),
      y: Math.min(event.clientY, window.innerHeight - 200),
      entry: node.entry,
      depth: node.depth,
    };
  }

  function closeContextMenu(): void {
    if (contextMenu.visible) {
      contextMenu = { ...contextMenu, visible: false };
    }
  }

  function mountInAppShell(node: HTMLElement) {
    const shell = node.closest('.app-shell');
    if (shell && node.parentElement !== shell) {
      shell.appendChild(node);
    }
    return {
      destroy() {
        node.remove();
      },
    };
  }

  function handleRowClick(node: FlattenedTreeNode): void {
    onSelectEntry(node.entry.path);
    if (node.entry.isDir) {
      void onToggleDirectory(node.entry.path);
    } else {
      void onOpenFile(node.entry.path);
    }
  }

  onMount(() => {
    if (scrollContainerEl && typeof ResizeObserver !== 'undefined') {
      viewportHeightPx = scrollContainerEl.clientHeight || DEFAULT_VIEWPORT_HEIGHT_PX;
      containerResizeObserver = new ResizeObserver(() => {
        if (scrollContainerEl) {
          viewportHeightPx = scrollContainerEl.clientHeight || DEFAULT_VIEWPORT_HEIGHT_PX;
        }
      });
      containerResizeObserver.observe(scrollContainerEl);
    }
  });

  onDestroy(() => {
    containerResizeObserver?.disconnect();
    containerResizeObserver = null;
  });
</script>

<svelte:window onclick={closeContextMenu} />

<div
  class="file-tree-scroll"
  role="tree"
  aria-label={t('explorer')}
  bind:this={scrollContainerEl}
  onscroll={handleTreeScroll}
>
  {#if isRootLoading && displayRows.length === 0}
    <div class="tree-empty-state">{t('loading_doc')}</div>
  {:else if displayRows.length === 0}
    <div class="tree-empty-state">{t('empty_folder')}</div>
  {:else}
    <div style="height: {visibleRange.topSpacerPx}px;"></div>

    {#each visibleRows as row (row.rowKey)}
      {#if row.kind === 'inline-create'}
        <div
          class="tree-row inline-editing"
          style="padding-left: {TREE_BASE_PADDING_PX + row.action.depth * TREE_INDENT_STEP_PX}px;"
        >
          <span class="tree-chevron"></span>
          <span class="tree-entry-icon">
            {#if row.action.kind === 'create-dir'}
              <Folder size={TREE_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {:else}
              <FileText size={TREE_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {/if}
          </span>
          <input
            bind:this={inlineInputEl}
            bind:value={inlineDraftValue}
            type="text"
            class="inline-tree-input"
            placeholder={row.action.kind === 'create-dir'
              ? t('create_dir_placeholder')
              : t('create_file_placeholder')}
            onkeydown={handleInlineKeydown}
            onblur={cancelInlineEdit}
          />
        </div>
      {:else}
        {@const node = row.node}
        {@const entry = node.entry}
        {@const isActiveTab = !entry.isDir && activeFilePath === entry.path}
        {@const isSelected = selectedPath === entry.path}
        {@const isRenamingThis =
          inlineAction?.kind === 'rename' && inlineAction.entry.path === entry.path}
        {@const fileIconKind = getFileIconKind(entry)}
        <div
          class="tree-row"
          class:active-file={isActiveTab}
          class:selected={isSelected}
          class:noise={entry.isNoise}
          class:hidden-entry={entry.isHidden && !entry.isNoise}
          style="padding-left: {TREE_BASE_PADDING_PX + node.depth * TREE_INDENT_STEP_PX}px;"
          role="treeitem"
          tabindex="0"
          aria-expanded={entry.isDir ? node.isExpanded : undefined}
          aria-selected={isActiveTab || isSelected}
          title={entry.path}
          onclick={() => handleRowClick(node)}
          oncontextmenu={(event) => openNodeContextMenu(event, node)}
          onkeydown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              handleRowClick(node);
            }
          }}
        >
          <span class="tree-chevron">
            {#if entry.isDir}
              {#if node.isLoading}
                <LoaderCircle size={12} strokeWidth={2} class="spin-icon" />
              {:else if node.isExpanded}
                <ChevronDown size={CHEVRON_ICON_SIZE_PX} strokeWidth={1.9} />
              {:else}
                <ChevronRight size={CHEVRON_ICON_SIZE_PX} strokeWidth={1.9} />
              {/if}
            {/if}
          </span>

          <span class="tree-entry-icon {entry.isDir ? 'dir-icon' : `icon-${fileIconKind}`}">
            {#if entry.isDir}
              {#if node.isExpanded}
                <FolderOpen size={TREE_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
              {:else}
                <Folder size={TREE_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
              {/if}
            {:else if fileIconKind === 'code'}
              <FileCode size={TREE_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {:else if fileIconKind === 'sheet'}
              <FileSpreadsheet size={TREE_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {:else if fileIconKind === 'pdf'}
              <BookOpen size={TREE_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {:else}
              <FileText size={TREE_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {/if}
          </span>

          {#if isRenamingThis}
            <input
              bind:this={inlineInputEl}
              bind:value={inlineDraftValue}
              type="text"
              class="inline-tree-input"
              onclick={(event) => event.stopPropagation()}
              onkeydown={handleInlineKeydown}
              onblur={cancelInlineEdit}
            />
          {:else}
            <span class="tree-label">{entry.name}</span>
            {#if entry.isNoise}
              <span class="lazy-badge">{t('lazy_dir_badge')}</span>
            {/if}
          {/if}
        </div>
      {/if}
    {/each}

    <div style="height: {visibleRange.bottomSpacerPx}px;"></div>
  {/if}
</div>

{#if contextMenu.visible && contextMenu.entry}
  {@const targetEntry = contextMenu.entry}
  {@const targetDepth = contextMenu.depth}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    use:mountInAppShell
    class="tree-context-menu glass-floating"
    style="left: {contextMenu.x}px; top: {contextMenu.y}px;"
    onclick={(event) => event.stopPropagation()}
  >
    <button
      onclick={() => {
        closeContextMenu();
        void startCreateFile(targetEntry, targetDepth);
      }}
    >
      <FilePlus size={13} strokeWidth={1.8} />
      <span>{t('new_file')}</span>
    </button>
    <button
      onclick={() => {
        closeContextMenu();
        void startCreateDirectory(targetEntry, targetDepth);
      }}
    >
      <FolderPlus size={13} strokeWidth={1.8} />
      <span>{t('new_folder')}</span>
    </button>
    <button
      onclick={() => {
        closeContextMenu();
        void startRename(targetEntry, targetDepth);
      }}
    >
      <Pencil size={13} strokeWidth={1.8} />
      <span>{t('rename')}</span>
    </button>
    <hr />
    <button
      onclick={() => {
        closeContextMenu();
        void revealInExplorer(targetEntry.path);
      }}
    >
      <FolderSearch size={13} strokeWidth={1.8} />
      <span>{t('tab_reveal')}</span>
    </button>
    <button
      onclick={() => {
        closeContextMenu();
        const refreshDir = targetEntry.isDir
          ? targetEntry.path
          : getParentDirectory(targetEntry.path) || rootPath;
        void onRefreshDirectory(refreshDir);
      }}
    >
      <RefreshCw size={13} strokeWidth={1.8} />
      <span>{t('refresh_dir')}</span>
    </button>
  </div>
{/if}

<style>
  .file-tree-scroll {
    font-family: var(--font-ui);
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 6px;
  }

  .tree-empty-state {
    padding: 24px 12px;
    text-align: center;
    font-size: 12px;
    color: var(--text-muted);
  }

  .tree-row {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding-right: 8px;
    border-radius: var(--radius-sm);
    font-size: 12.5px;
    color: var(--text-primary);
    cursor: pointer;
    user-select: none;
    transition: background-color 100ms ease, color 100ms ease;
  }

  .tree-row:hover {
    background: var(--control-hover-bg);
  }

  .tree-row.selected:not(.active-file) {
    background: var(--control-active-bg);
  }

  .tree-row.active-file {
    background: var(--accent-soft);
    color: var(--accent-color);
    font-weight: 500;
  }

  .tree-row.noise {
    color: var(--text-muted);
    opacity: 0.72;
  }

  .tree-row.hidden-entry {
    color: var(--text-secondary);
  }

  .tree-row:focus-visible {
    outline: 2px solid var(--accent-color);
    outline-offset: -1px;
  }

  .tree-chevron {
    width: 14px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--text-muted);
  }

  .tree-entry-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--text-secondary);
  }

  .tree-entry-icon.icon-code {
    color: #3b82f6;
  }

  .tree-entry-icon.icon-markdown {
    color: #10b981;
  }

  .tree-entry-icon.icon-word {
    color: #2563eb;
  }

  .tree-entry-icon.icon-sheet {
    color: #059669;
  }

  .tree-entry-icon.icon-pdf {
    color: #ef4444;
  }

  .tree-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lazy-badge {
    font-size: 10px;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--control-hover-bg);
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .inline-tree-input {
    flex: 1;
    min-width: 0;
    height: 22px;
    padding: 0 6px;
    border-radius: 4px;
    border: 1px solid var(--accent-color);
    background: var(--canvas-bg);
    color: var(--text-primary);
    font-size: 12px;
    outline: none;
  }

  :global(.spin-icon) {
    animation: treeSpin 900ms linear infinite;
  }

  @keyframes treeSpin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .tree-context-menu {
    position: fixed;
    z-index: 250;
    min-width: 188px;
    padding: 4px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    color: var(--text-primary);
  }

  .tree-context-menu button {
    display: flex;
    align-items: center;
    gap: 8px;
    background: transparent;
    border: none;
    color: var(--text-primary);
    text-align: left;
    padding: 6px 8px;
    font-size: 12px;
    border-radius: 5px;
    cursor: pointer;
  }

  .tree-context-menu button:hover {
    background: var(--accent-soft);
    color: var(--accent-color);
  }

  .tree-context-menu hr {
    border: none;
    border-top: 1px solid var(--border-subtle);
    margin: 4px 0;
  }
</style>
