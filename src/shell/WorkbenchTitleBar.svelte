<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import AppWindow from '@lucide/svelte/icons/app-window';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Copy from '@lucide/svelte/icons/copy';
  import FileCode from '@lucide/svelte/icons/file-code';
  import FilePlus2 from '@lucide/svelte/icons/file-plus-2';
  import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
  import FileText from '@lucide/svelte/icons/file-text';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Minus from '@lucide/svelte/icons/minus';
  import PanelLeft from '@lucide/svelte/icons/panel-left';
  import Pin from '@lucide/svelte/icons/pin';
  import Plus from '@lucide/svelte/icons/plus';
  import Printer from '@lucide/svelte/icons/printer';
  import Save from '@lucide/svelte/icons/save';
  import Square from '@lucide/svelte/icons/square';
  import X from '@lucide/svelte/icons/x';
  import { t } from '$lib/i18n/index.svelte';
  import { openParentFolder, revealInExplorer } from '$lib/services/ipc';
  import { isTabReadOnly } from '$lib/state/tabs.svelte';
  import type { DocumentTab } from '$lib/types/document';
  import { getViewerPlugin } from '$lib/viewers/registry';

  const DRAG_THRESHOLD_PX = 4;
  const TAB_EDGE_FADE_THRESHOLD_PX = 4;
  const CONTEXT_MENU_ESTIMATED_WIDTH_PX = 190;
  const CONTEXT_MENU_ESTIMATED_HEIGHT_PX = 220;
  const ACTION_ICON_SIZE_PX = 15;
  const TAB_ICON_SIZE_PX = 14;
  const TAB_CLOSE_ICON_SIZE_PX = 12;
  const WIN_CTRL_ICON_SIZE_PX = 13;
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

  interface Props {
    tabs: DocumentTab[];
    activeTabId: string;
    activeTab: DocumentTab | undefined;
    isSidebarOpen: boolean;
    workspaceRootPath: string | null;
    workspaceName: string;
    onToggleSidebar: () => void;
    onOpenFile: () => void;
    onOpenFolder: () => void;
    onSave: () => void;
    onPrintDocument: () => void;
    onSelectTab: (tabId: string) => void;
    onCloseTab: (tabId: string) => void;
    onNewTab: () => void;
    onCloseOthers: (tabId: string) => void;
    onCloseAll: () => void;
    onTogglePin: (tabId: string) => void;
    onCopyPath: (tabId: string) => void;
    onReorderTabs: (fromIndex: number, toIndex: number) => void;
    onDetachToNewWindow: (tab: DocumentTab) => void;
    onNewWindow: () => void;
    onMaximizedChange?: (isMaximized: boolean) => void;
  }

  let {
    tabs,
    activeTabId,
    activeTab,
    isSidebarOpen,
    workspaceRootPath,
    workspaceName,
    onToggleSidebar,
    onOpenFile,
    onOpenFolder,
    onSave,
    onPrintDocument,
    onSelectTab,
    onCloseTab,
    onNewTab,
    onCloseOthers,
    onCloseAll,
    onTogglePin,
    onCopyPath,
    onReorderTabs,
    onDetachToNewWindow,
    onNewWindow,
    onMaximizedChange = () => {},
  }: Props = $props();

  let draggingTabId = $state<string | null>(null);
  let dragStartIndex = $state(-1);
  let dragTargetIndex = $state(-1);
  let dragStartX = 0;
  let hasDragged = false;
  let scrollAreaEl = $state<HTMLDivElement | null>(null);
  let hasOverflowLeft = $state(false);
  let hasOverflowRight = $state(false);
  let isWindowMaximized = $state(false);

  let isMacOs = $derived(
    typeof navigator !== 'undefined' && /macintosh|mac os x/i.test(navigator.userAgent),
  );
  let canSaveActiveTab = $derived(
    Boolean(
      activeTab &&
        getViewerPlugin(activeTab.viewerId).supportsEdit &&
        !isTabReadOnly(activeTab),
    ),
  );

  let contextMenu = $state<{ visible: boolean; x: number; y: number; tabId: string | null }>({
    visible: false,
    x: 0,
    y: 0,
    tabId: null,
  });

  let menuTargetTab = $derived(tabs.find((tab) => tab.id === contextMenu.tabId));

  let tabStripResizeObserver: ResizeObserver | null = null;
  let unlistenWindowResize: (() => void) | null = null;
  let isDisposed = false;

  function isNativeTauriHost(): boolean {
    return (
      typeof window !== 'undefined' &&
      '__TAURI_INTERNALS__' in window &&
      !('__BLINKDOC_TEST__' in window)
    );
  }

  function updateTabEdgeFade(): void {
    if (!scrollAreaEl) return;
    hasOverflowLeft = scrollAreaEl.scrollLeft > TAB_EDGE_FADE_THRESHOLD_PX;
    hasOverflowRight =
      scrollAreaEl.scrollLeft + scrollAreaEl.clientWidth <
      scrollAreaEl.scrollWidth - TAB_EDGE_FADE_THRESHOLD_PX;
  }

  function handleTabWheel(event: WheelEvent): void {
    if (!scrollAreaEl) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.preventDefault();
      scrollAreaEl.scrollLeft += event.deltaY;
      updateTabEdgeFade();
    }
  }

  function handleTabScroll(): void {
    updateTabEdgeFade();
  }

  function handleTabPointerDown(event: PointerEvent, tabId: string, index: number): void {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.tab-trail-slot')) return;
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic pointer capture failures.
    }
    dragStartX = event.clientX;
    hasDragged = false;
    draggingTabId = tabId;
    dragStartIndex = index;
    dragTargetIndex = index;
  }

  function handleTabPointerMove(event: PointerEvent): void {
    if (!draggingTabId || !scrollAreaEl) return;
    if (!hasDragged && Math.abs(event.clientX - dragStartX) > DRAG_THRESHOLD_PX) {
      hasDragged = true;
    }
    if (!hasDragged) return;

    const nodes = scrollAreaEl.querySelectorAll('.tab-pill');
    let nextIdx = tabs.length - 1;
    for (let idx = 0; idx < nodes.length; idx++) {
      const rect = nodes[idx].getBoundingClientRect();
      if (event.clientX < rect.left + rect.width / 2) {
        nextIdx = idx;
        break;
      }
    }
    dragTargetIndex = nextIdx;
  }

  function handleTabPointerUp(event: PointerEvent, tabId: string): void {
    if (!draggingTabId) return;
    try {
      (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release errors.
    }
    if (
      hasDragged &&
      dragStartIndex !== -1 &&
      dragTargetIndex !== -1 &&
      dragStartIndex !== dragTargetIndex
    ) {
      onReorderTabs(dragStartIndex, dragTargetIndex);
    } else if (!hasDragged) {
      onSelectTab(tabId);
    }
    draggingTabId = null;
    dragStartIndex = -1;
    dragTargetIndex = -1;
    hasDragged = false;
  }

  function openContextMenu(event: MouseEvent, tabId: string): void {
    event.preventDefault();
    contextMenu = {
      visible: true,
      x: Math.min(event.clientX, window.innerWidth - CONTEXT_MENU_ESTIMATED_WIDTH_PX),
      y: Math.min(event.clientY, window.innerHeight - CONTEXT_MENU_ESTIMATED_HEIGHT_PX),
      tabId,
    };
  }

  function closeContextMenu(): void {
    contextMenu.visible = false;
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

  function getTabIconKind(tab: DocumentTab): 'code' | 'markdown' | 'word' | 'sheet' | 'pdf' | 'plain' {
    const ext = tab.extension.toLowerCase();
    if (tab.viewerId === 'pdf' || ext === 'pdf') return 'pdf';
    if (
      tab.viewerId === 'excel' ||
      tab.viewerId === 'csv' ||
      ext === 'xlsx' ||
      ext === 'xls' ||
      ext === 'csv' ||
      ext === 'tsv'
    ) {
      return 'sheet';
    }
    if (tab.viewerId === 'word' || ext === 'docx' || ext === 'doc' || ext === 'rtf') return 'word';
    if (tab.viewerId === 'markdown' || ext === 'md' || ext === 'markdown') return 'markdown';
    if (CODE_EXTENSIONS.has(ext)) return 'code';
    return 'plain';
  }

  async function syncMaximizedState(): Promise<void> {
    if (!isNativeTauriHost()) return;
    try {
      const nextMaximized = await getCurrentWindow().isMaximized();
      isWindowMaximized = nextMaximized;
      onMaximizedChange(nextMaximized);
    } catch {
      // Ignore query failures in non-native contexts.
    }
  }

  async function handleMinimizeWindow(): Promise<void> {
    if (!isNativeTauriHost()) return;
    await getCurrentWindow().minimize().catch(() => {});
  }

  async function handleToggleMaximizeWindow(): Promise<void> {
    if (!isNativeTauriHost()) {
      isWindowMaximized = !isWindowMaximized;
      onMaximizedChange(isWindowMaximized);
      return;
    }
    try {
      await getCurrentWindow().toggleMaximize();
      await syncMaximizedState();
    } catch {
      // Ignore maximize errors cleanly.
    }
  }

  async function handleCloseWindow(): Promise<void> {
    if (!isNativeTauriHost()) {
      onCloseAll();
      return;
    }
    await getCurrentWindow().close().catch(() => {});
  }

  async function handleDragRegionPointerDown(event: PointerEvent): Promise<void> {
    if (event.button !== 0 || event.detail >= 2 || !isNativeTauriHost()) return;
    try {
      await getCurrentWindow().startDragging();
    } catch {
      // Ignore drag failures in non-native contexts.
    }
  }

  onMount(() => {
    if (scrollAreaEl && typeof ResizeObserver !== 'undefined') {
      tabStripResizeObserver = new ResizeObserver(() => updateTabEdgeFade());
      tabStripResizeObserver.observe(scrollAreaEl);
    }
    requestAnimationFrame(updateTabEdgeFade);

    if (isNativeTauriHost()) {
      void (async () => {
        await syncMaximizedState();
        if (isDisposed) return;
        const unlisten = await getCurrentWindow()
          .onResized(() => {
            void syncMaximizedState();
          })
          .catch(() => null);
        if (isDisposed) {
          unlisten?.();
        } else {
          unlistenWindowResize = unlisten;
        }
      })();
    }
  });

  onDestroy(() => {
    isDisposed = true;
    tabStripResizeObserver?.disconnect();
    tabStripResizeObserver = null;
    unlistenWindowResize?.();
    unlistenWindowResize = null;
  });

  $effect(() => {
    void tabs.length;
    void activeTabId;
    requestAnimationFrame(updateTabEdgeFade);
  });
</script>

<svelte:window onclick={closeContextMenu} />

<header class="workbench-titlebar glass-chrome" class:mac-traffic-pad={isMacOs}>
  <div class="titlebar-left">
    <button
      class="ghost-btn"
      class:active={isSidebarOpen}
      onclick={onToggleSidebar}
      title={`${t('toggle_sidebar')} (Ctrl+B)`}
      aria-label={t('toggle_sidebar')}
    >
      <PanelLeft size={ACTION_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      onclick={onOpenFile}
      title={`${t('open')} (Ctrl+O)`}
      aria-label={t('open')}
    >
      <FilePlus2 size={ACTION_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      onclick={onOpenFolder}
      title={t('open_folder')}
      aria-label={t('open_folder')}
    >
      <FolderOpen size={ACTION_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      class:active={Boolean(activeTab?.isDirty)}
      disabled={!canSaveActiveTab}
      onclick={onSave}
      title={`${t('save')} (Ctrl+S)`}
      aria-label={t('save')}
    >
      <Save size={ACTION_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
    </button>
    <button
      class="ghost-btn"
      disabled={!activeTab}
      onclick={onPrintDocument}
      title={t('print')}
      aria-label={t('print')}
    >
      <Printer size={ACTION_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
    </button>

    {#if workspaceRootPath}
      <span class="titlebar-divider" aria-hidden="true"></span>
      <span class="workspace-badge" title={workspaceRootPath}>{workspaceName}</span>
    {/if}
  </div>

  <div class="titlebar-center" role="tablist">
    <div
      class="tabs-strip"
      class:fade-left={hasOverflowLeft && !hasOverflowRight}
      class:fade-right={!hasOverflowLeft && hasOverflowRight}
      class:fade-both={hasOverflowLeft && hasOverflowRight}
      bind:this={scrollAreaEl}
      onwheel={handleTabWheel}
      onscroll={handleTabScroll}
    >
      {#each tabs as tab, idx (tab.id)}
        {@const iconKind = getTabIconKind(tab)}
        <div
          class="tab-pill"
          class:active={tab.id === activeTabId}
          class:dirty={tab.isDirty}
          class:drop-target={draggingTabId !== null && dragTargetIndex === idx && dragStartIndex !== idx}
          role="tab"
          tabindex="0"
          aria-selected={tab.id === activeTabId}
          onpointerdown={(event) => handleTabPointerDown(event, tab.id, idx)}
          onpointermove={handleTabPointerMove}
          onpointerup={(event) => handleTabPointerUp(event, tab.id)}
          oncontextmenu={(event) => openContextMenu(event, tab.id)}
          onkeydown={(event) => event.key === 'Enter' && onSelectTab(tab.id)}
        >
          <span
            class="tab-leading-icon"
            class:icon-code={iconKind === 'code'}
            class:icon-markdown={iconKind === 'markdown'}
            class:icon-word={iconKind === 'word'}
            class:icon-sheet={iconKind === 'sheet'}
            class:icon-pdf={iconKind === 'pdf'}
          >
            {#if tab.isPinned}
              <Pin size={12} strokeWidth={ICON_STROKE} />
            {:else if iconKind === 'code'}
              <FileCode size={TAB_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {:else if iconKind === 'sheet'}
              <FileSpreadsheet size={TAB_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {:else if iconKind === 'pdf'}
              <BookOpen size={TAB_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {:else}
              <FileText size={TAB_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
            {/if}
          </span>

          <span class="tab-label" title={tab.filePath || tab.title}>{tab.title}</span>

          <button
            class="tab-trail-slot"
            onclick={(event) => {
              event.stopPropagation();
              onCloseTab(tab.id);
            }}
            title={`${t('tab_close')} (Ctrl+W)`}
            aria-label={t('tab_close')}
          >
            {#if tab.isDirty}
              <span class="tab-dirty-dot" aria-hidden="true"></span>
            {/if}
            <span class="tab-close-icon">
              <X size={TAB_CLOSE_ICON_SIZE_PX} strokeWidth={1.9} />
            </span>
          </button>
        </div>
      {/each}
    </div>

    <div class="tabbar-actions">
      <button
        class="ghost-btn"
        onclick={onNewTab}
        title="Ctrl+N"
        aria-label={t('untitled_doc')}
      >
        <Plus size={ACTION_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
      </button>
      <button
        class="ghost-btn"
        onclick={onNewWindow}
        title={`${t('tab_new_window')} (Ctrl+Shift+N)`}
        aria-label={t('tab_new_window')}
      >
        <AppWindow size={ACTION_ICON_SIZE_PX} strokeWidth={ICON_STROKE} />
      </button>
    </div>

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="drag-spacer"
      data-tauri-drag-region
      onpointerdown={(event) => void handleDragRegionPointerDown(event)}
      ondblclick={() => void handleToggleMaximizeWindow()}
    ></div>
  </div>

  <div class="titlebar-window-controls">
    <button
      class="win-ctrl-btn"
      onclick={() => void handleMinimizeWindow()}
      title={t('window_minimize')}
      aria-label={t('window_minimize')}
    >
      <Minus size={WIN_CTRL_ICON_SIZE_PX} strokeWidth={1.85} />
    </button>
    <button
      class="win-ctrl-btn"
      onclick={() => void handleToggleMaximizeWindow()}
      title={isWindowMaximized ? t('window_restore') : t('window_maximize')}
      aria-label={isWindowMaximized ? t('window_restore') : t('window_maximize')}
    >
      {#if isWindowMaximized}
        <Copy size={12} strokeWidth={1.8} />
      {:else}
        <Square size={11} strokeWidth={1.85} />
      {/if}
    </button>
    <button
      class="win-ctrl-btn win-close-btn"
      onclick={() => void handleCloseWindow()}
      title={t('window_close')}
      aria-label={t('window_close')}
    >
      <X size={WIN_CTRL_ICON_SIZE_PX} strokeWidth={1.85} />
    </button>
  </div>
</header>

{#if contextMenu.visible && menuTargetTab}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    use:mountInAppShell
    class="tab-context-menu glass-floating"
    style="left: {contextMenu.x}px; top: {contextMenu.y}px;"
    onclick={(event) => event.stopPropagation()}
  >
    <button onclick={() => { onTogglePin(menuTargetTab.id); closeContextMenu(); }}>
      {menuTargetTab.isPinned ? t('tab_unpin') : t('tab_pin')}
    </button>
    {#if menuTargetTab.filePath}
      <button onclick={() => { onCopyPath(menuTargetTab.id); closeContextMenu(); }}>
        {t('tab_copy_path')}
      </button>
      <button onclick={() => { revealInExplorer(menuTargetTab.filePath as string); closeContextMenu(); }}>
        {t('tab_reveal')}
      </button>
      <button onclick={() => { openParentFolder(menuTargetTab.filePath as string); closeContextMenu(); }}>
        {t('tab_open_folder')}
      </button>
      <button onclick={() => { onDetachToNewWindow(menuTargetTab); closeContextMenu(); }}>
        {t('tab_move_window')}
      </button>
    {/if}
    <hr />
    <button onclick={() => { onCloseTab(menuTargetTab.id); closeContextMenu(); }}>
      {t('tab_close')}
    </button>
    <button onclick={() => { onCloseOthers(menuTargetTab.id); closeContextMenu(); }}>
      {t('tab_close_others')}
    </button>
    <button onclick={() => { onCloseAll(); closeContextMenu(); }}>
      {t('tab_close_all')}
    </button>
  </div>
{/if}

<style>
  .workbench-titlebar {
    height: 36px;
    padding: 0 0 0 8px;
    display: flex;
    align-items: center;
    gap: 6px;
    border-bottom: 1px solid var(--border-subtle);
    color: var(--text-primary);
    user-select: none;
    flex-shrink: 0;
    min-width: 0;
  }

  .workbench-titlebar.mac-traffic-pad {
    padding-left: 76px;
  }

  .titlebar-left {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .titlebar-divider {
    width: 1px;
    height: 14px;
    background: var(--border-subtle);
    margin: 0 4px;
    flex-shrink: 0;
  }

  .workspace-badge {
    max-width: 120px;
    padding: 0 6px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .titlebar-center {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
  }

  .tabs-strip {
    display: flex;
    align-items: center;
    flex: 0 1 auto;
    min-width: 0;
    max-width: 100%;
    height: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    gap: 2px;
    padding: 3px 2px;
  }

  .tabs-strip::-webkit-scrollbar {
    display: none;
  }

  .tabs-strip.fade-left {
    mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 100%);
    -webkit-mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 100%);
  }

  .tabs-strip.fade-right {
    mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 22px), transparent 100%);
    -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 22px), transparent 100%);
  }

  .tabs-strip.fade-both {
    mask-image: linear-gradient(
      to right,
      transparent 0,
      #000 22px,
      #000 calc(100% - 22px),
      transparent 100%
    );
    -webkit-mask-image: linear-gradient(
      to right,
      transparent 0,
      #000 22px,
      #000 calc(100% - 22px),
      transparent 100%
    );
  }

  .tab-pill {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 7px 0 9px;
    min-width: 104px;
    max-width: 180px;
    border-radius: var(--radius-sm);
    font-size: 12px;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid transparent;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 110ms ease, color 110ms ease;
  }

  .tab-pill:hover {
    background: var(--control-hover-bg);
    color: var(--text-primary);
  }

  .tab-pill.active {
    background: var(--tab-active-bg);
    color: var(--text-primary);
    border-color: var(--border-subtle);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }

  .tab-pill.drop-target {
    box-shadow: inset 2px 0 0 var(--accent-color);
  }

  .tab-leading-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--text-secondary);
  }

  .tab-leading-icon.icon-code {
    color: var(--icon-code);
  }

  .tab-leading-icon.icon-markdown {
    color: var(--icon-markdown);
  }

  .tab-leading-icon.icon-word {
    color: var(--icon-word);
  }

  .tab-leading-icon.icon-sheet {
    color: var(--icon-sheet);
  }

  .tab-leading-icon.icon-pdf {
    color: var(--icon-pdf);
  }

  .tab-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-trail-slot {
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    cursor: pointer;
    color: var(--text-secondary);
  }

  .tab-trail-slot:hover {
    background: var(--control-active-bg);
    color: var(--text-primary);
  }

  .tab-dirty-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--accent-color);
    display: block;
  }

  .tab-close-icon {
    display: none;
    align-items: center;
    justify-content: center;
  }

  .tab-pill:hover .tab-close-icon,
  .tab-pill:focus-within .tab-close-icon,
  .tab-pill.active:not(.dirty) .tab-close-icon {
    display: inline-flex;
  }

  .tab-pill:hover .tab-dirty-dot,
  .tab-pill:focus-within .tab-dirty-dot {
    display: none;
  }

  .tabbar-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0 4px;
    flex-shrink: 0;
  }

  .drag-spacer {
    flex: 1;
    min-width: 24px;
    height: 100%;
  }

  .titlebar-window-controls {
    display: flex;
    align-items: stretch;
    height: 100%;
    flex-shrink: 0;
    border-left: 1px solid var(--border-subtle);
  }

  .win-ctrl-btn {
    width: 40px;
    height: 100%;
    border: none;
    background: transparent;
    color: var(--text-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color 110ms ease, color 110ms ease;
  }

  .win-ctrl-btn:hover {
    background: var(--control-hover-bg);
    color: var(--text-primary);
  }

  .win-ctrl-btn.win-close-btn:hover {
    background: #dc2626;
    color: #ffffff;
  }

  .win-ctrl-btn:focus-visible {
    outline: 2px solid var(--accent-color);
    outline-offset: -2px;
  }

  .tab-context-menu {
    position: fixed;
    z-index: 260;
    min-width: 180px;
    padding: 4px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    color: var(--text-primary);
  }

  .tab-context-menu button {
    background: transparent;
    border: none;
    color: var(--text-primary);
    text-align: left;
    padding: 6px 10px;
    font-size: 12px;
    border-radius: 5px;
    cursor: pointer;
  }

  .tab-context-menu button:hover {
    background: var(--accent-soft);
    color: var(--accent-color);
  }

  .tab-context-menu hr {
    border: none;
    border-top: 1px solid var(--border-subtle);
    margin: 4px 0;
  }
</style>
