<script module lang="ts">
  export interface PaletteCommand {
    id: string;
    label: string;
    shortcut?: string;
    isAvailable?: () => boolean;
    execute: () => void | Promise<void>;
  }
</script>

<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import FileCode from '@lucide/svelte/icons/file-code';
  import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
  import FileText from '@lucide/svelte/icons/file-text';
  import Search from '@lucide/svelte/icons/search';
  import Terminal from '@lucide/svelte/icons/terminal';
  import X from '@lucide/svelte/icons/x';
  import { t } from '$lib/i18n/index.svelte';
  import { scanWorkspaceFiles } from '$lib/services/ipc';
  import type { WorkspaceFileEntry } from '$lib/types/document';

  const MAX_DISPLAY_RESULTS = 60;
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
    'css',
    'py',
    'c',
    'cpp',
    'sql',
    'sh',
  ]);

  type PaletteMode = 'files' | 'commands';

  interface Props {
    isOpen: boolean;
    initialMode: PaletteMode;
    workspaceRootPath: string | null;
    commands: PaletteCommand[];
    onClose: () => void;
    onOpenFile: (filePath: string) => Promise<void>;
  }

  let {
    isOpen,
    initialMode,
    workspaceRootPath,
    commands,
    onClose,
    onOpenFile,
  }: Props = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLUListElement | null>(null);

  let query = $state('');
  let selectedIndex = $state(0);
  let workspaceFiles = $state<WorkspaceFileEntry[]>([]);
  let isScanningFiles = $state(false);
  let scannedRootPath: string | null = null;
  let pointerPressedOutside = false;

  let activeMode = $derived<PaletteMode>(
    initialMode === 'commands' || query.startsWith('>') ? 'commands' : 'files',
  );
  let effectiveQuery = $derived(
    activeMode === 'commands' && query.startsWith('>')
      ? query.slice(1).trim().toLowerCase()
      : query.trim().toLowerCase(),
  );

  function computeFuzzyScore(candidate: string, needle: string): number {
    if (!needle) return 1;
    const hay = candidate.toLowerCase();
    const directIdx = hay.indexOf(needle);
    if (directIdx !== -1) {
      return 1000 - directIdx - hay.length * 0.1;
    }

    let score = 0;
    let needleIdx = 0;
    let consecutive = 0;
    for (let hayIdx = 0; hayIdx < hay.length && needleIdx < needle.length; hayIdx++) {
      if (hay[hayIdx] === needle[needleIdx]) {
        needleIdx += 1;
        consecutive += 1;
        score += 10 + consecutive * 4;
      } else {
        consecutive = 0;
      }
    }
    return needleIdx === needle.length ? score : -1;
  }

  let filteredCommands = $derived.by(() => {
    if (activeMode !== 'commands') return [];
    const available = commands.filter((cmd) => (cmd.isAvailable ? cmd.isAvailable() : true));
    if (!effectiveQuery) return available;
    return available
      .map((cmd) => ({
        cmd,
        score: Math.max(
          computeFuzzyScore(cmd.label, effectiveQuery),
          computeFuzzyScore(cmd.shortcut ?? '', effectiveQuery),
        ),
      }))
      .filter((entry) => entry.score > 0)
      .sort((left, right) => right.score - left.score)
      .map((entry) => entry.cmd);
  });

  let filteredFiles = $derived.by(() => {
    if (activeMode !== 'files' || !workspaceRootPath) return [];
    if (!effectiveQuery) return workspaceFiles.slice(0, MAX_DISPLAY_RESULTS);
    return workspaceFiles
      .map((fileEntry) => ({
        fileEntry,
        score: Math.max(
          computeFuzzyScore(fileEntry.name, effectiveQuery) + 40,
          computeFuzzyScore(fileEntry.relativePath, effectiveQuery),
        ),
      }))
      .filter((entry) => entry.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, MAX_DISPLAY_RESULTS)
      .map((entry) => entry.fileEntry);
  });

  let resultCount = $derived(
    activeMode === 'commands' ? filteredCommands.length : filteredFiles.length,
  );

  function getFileBadgeKind(ext: string): 'code' | 'sheet' | 'plain' {
    if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'tsv') return 'sheet';
    if (CODE_EXTENSIONS.has(ext)) return 'code';
    return 'plain';
  }

  async function ensureWorkspaceFilesLoaded(): Promise<void> {
    if (!workspaceRootPath) {
      workspaceFiles = [];
      return;
    }
    if (scannedRootPath === workspaceRootPath && workspaceFiles.length > 0) {
      return;
    }
    isScanningFiles = true;
    try {
      const files = await scanWorkspaceFiles(workspaceRootPath);
      workspaceFiles = files;
      scannedRootPath = workspaceRootPath;
    } catch {
      workspaceFiles = [];
    } finally {
      isScanningFiles = false;
    }
  }

  function closePalette(): void {
    if (dialogEl?.open) {
      dialogEl.close();
    } else {
      onClose();
    }
  }

  async function executeSelectedItem(index = selectedIndex): Promise<void> {
    if (activeMode === 'commands') {
      const target = filteredCommands[index];
      if (!target) return;
      closePalette();
      await target.execute();
      return;
    }
    const targetFile = filteredFiles[index];
    if (!targetFile) return;
    closePalette();
    await onOpenFile(targetFile.fullPath);
  }

  function handleDialogKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (resultCount > 0) {
        selectedIndex = (selectedIndex + 1) % resultCount;
        scrollSelectedIntoView();
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (resultCount > 0) {
        selectedIndex = (selectedIndex - 1 + resultCount) % resultCount;
        scrollSelectedIntoView();
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      void executeSelectedItem();
    }
  }

  function scrollSelectedIntoView(): void {
    void tick().then(() => {
      const activeEl = listEl?.querySelector<HTMLElement>('.palette-item.selected');
      activeEl?.scrollIntoView({ block: 'nearest' });
    });
  }

  function isPointerOutsideDialog(event: PointerEvent): boolean {
    if (!dialogEl) return false;
    const rect = dialogEl.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }

  function handleBackdropPointerDown(event: PointerEvent): void {
    if ('closedBy' in HTMLDialogElement.prototype) return;
    pointerPressedOutside = isPointerOutsideDialog(event);
  }

  function handleBackdropPointerUp(event: PointerEvent): void {
    if ('closedBy' in HTMLDialogElement.prototype) return;
    if (pointerPressedOutside && isPointerOutsideDialog(event)) {
      closePalette();
    }
    pointerPressedOutside = false;
  }

  $effect(() => {
    const shouldOpen = isOpen;
    if (!dialogEl) return;

    if (shouldOpen && !dialogEl.open) {
      query = '';
      selectedIndex = 0;
      scannedRootPath = null;
      dialogEl.showModal();
      void untrack(async () => {
        if (initialMode === 'files') {
          await ensureWorkspaceFilesLoaded();
        }
        await tick();
        inputEl?.focus();
      });
    } else if (!shouldOpen && dialogEl.open) {
      dialogEl.close();
    }
  });

  $effect(() => {
    void effectiveQuery;
    selectedIndex = 0;
  });

  onMount(() => {
    if (!dialogEl) return;
    const handleNativeClose = () => onClose();
    dialogEl.addEventListener('close', handleNativeClose);
    return () => {
      dialogEl?.removeEventListener('close', handleNativeClose);
    };
  });

  onDestroy(() => {
    if (dialogEl?.open) {
      dialogEl.close();
    }
  });
</script>

<!-- Native modal dialog per Modern Web Guidance (`closedby="any"` + pointer-bounds fallback). -->
<dialog
  bind:this={dialogEl}
  class="command-palette-dialog glass-floating"
  closedby="any"
  aria-label={activeMode === 'commands' ? t('palette_commands_placeholder') : t('palette_files_placeholder')}
  onpointerdown={handleBackdropPointerDown}
  onpointerup={handleBackdropPointerUp}
  onkeydown={handleDialogKeydown}
>
  <div class="palette-search-row">
    <span class="palette-search-icon" aria-hidden="true">
      {#if activeMode === 'commands'}
        <Terminal size={14} strokeWidth={1.85} />
      {:else}
        <Search size={14} strokeWidth={1.85} />
      {/if}
    </span>
    <input
      bind:this={inputEl}
      bind:value={query}
      type="text"
      class="palette-input"
      placeholder={activeMode === 'commands'
        ? t('palette_commands_placeholder')
        : t('palette_files_placeholder')}
      aria-label={activeMode === 'commands'
        ? t('palette_commands_placeholder')
        : t('palette_files_placeholder')}
    />
    <button
      type="button"
      class="ghost-btn palette-close-btn"
      onclick={closePalette}
      aria-label={t('window_close')}
    >
      <X size={14} strokeWidth={1.85} />
    </button>
  </div>

  <ul class="palette-results" bind:this={listEl} role="listbox">
    {#if activeMode === 'files' && !workspaceRootPath}
      <li class="palette-empty">{t('palette_no_workspace')}</li>
    {:else if activeMode === 'files' && isScanningFiles && workspaceFiles.length === 0}
      <li class="palette-empty">{t('loading_doc')}</li>
    {:else if resultCount === 0}
      <li class="palette-empty">{t('palette_no_results')}</li>
    {:else if activeMode === 'commands'}
      {#each filteredCommands as cmd, idx (cmd.id)}
        <li>
          <button
            type="button"
            role="option"
            aria-selected={idx === selectedIndex}
            class="palette-item"
            class:selected={idx === selectedIndex}
            onmouseenter={() => (selectedIndex = idx)}
            onclick={() => void executeSelectedItem(idx)}
          >
            <span class="palette-item-main">
              <Terminal size={13} strokeWidth={1.8} />
              <span class="palette-item-title">{cmd.label}</span>
            </span>
            {#if cmd.shortcut}
              <kbd class="palette-kbd">{cmd.shortcut}</kbd>
            {/if}
          </button>
        </li>
      {/each}
    {:else}
      {#each filteredFiles as fileEntry, idx (fileEntry.fullPath)}
        {@const badgeKind = getFileBadgeKind(fileEntry.ext)}
        <li>
          <button
            type="button"
            role="option"
            aria-selected={idx === selectedIndex}
            class="palette-item"
            class:selected={idx === selectedIndex}
            onmouseenter={() => (selectedIndex = idx)}
            onclick={() => void executeSelectedItem(idx)}
          >
            <span class="palette-item-main">
              {#if badgeKind === 'code'}
                <FileCode size={13} strokeWidth={1.8} />
              {:else if badgeKind === 'sheet'}
                <FileSpreadsheet size={13} strokeWidth={1.8} />
              {:else}
                <FileText size={13} strokeWidth={1.8} />
              {/if}
              <span class="palette-item-title">{fileEntry.name}</span>
              <span class="palette-item-path">{fileEntry.relativePath}</span>
            </span>
          </button>
        </li>
      {/each}
    {/if}
  </ul>
</dialog>

<style>
  .command-palette-dialog {
    margin: 72px auto auto;
    padding: 0;
    width: min(560px, calc(100vw - 32px));
    max-height: 420px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border-strong);
    color: var(--text-primary);
    overflow: hidden;
  }

  .command-palette-dialog[open] {
    display: flex;
    flex-direction: column;
  }

  .command-palette-dialog:modal {
    overscroll-behavior: contain;
  }

  .command-palette-dialog::backdrop {
    background: rgba(0, 0, 0, 0.36);
    overflow: hidden;
    overscroll-behavior: contain;
  }

  .palette-search-row {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 42px;
    padding: 0 10px 0 12px;
    border-bottom: 1px solid var(--border-subtle);
    flex-shrink: 0;
  }

  .palette-search-icon {
    display: inline-flex;
    align-items: center;
    color: var(--accent-color);
    flex-shrink: 0;
  }

  .palette-input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--text-primary);
    font-size: 13px;
    outline: none;
  }

  .palette-close-btn {
    width: 24px;
    height: 24px;
  }

  .palette-results {
    list-style: none;
    margin: 0;
    padding: 6px;
    overflow-y: auto;
    max-height: 360px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .palette-empty {
    padding: 24px 12px;
    text-align: center;
    font-size: 12px;
    color: var(--text-muted);
  }

  .palette-item {
    width: 100%;
    padding: 7px 10px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-primary);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
  }

  .palette-item.selected,
  .palette-item:hover {
    background: var(--accent-soft);
    color: var(--accent-color);
  }

  .palette-item-main {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }

  .palette-item-title {
    font-weight: 500;
    white-space: nowrap;
  }

  .palette-item-path {
    flex: 1;
    min-width: 0;
    font-size: 11px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .palette-kbd {
    font-family: var(--font-mono);
    font-size: 10.5px;
    padding: 1px 6px;
    border-radius: 4px;
    border: 1px solid var(--border-subtle);
    background: var(--control-hover-bg);
    color: var(--text-secondary);
    flex-shrink: 0;
  }
</style>
