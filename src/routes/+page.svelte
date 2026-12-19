<script lang="ts">
  import { onMount } from 'svelte';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { getLocale, t } from '$lib/i18n/index.svelte';
  import { copyPlainText, escapeHtml, printHtmlDocument } from '$lib/services/export';
  import { handoffToDefaultAppAndClose } from '$lib/services/handoff';
  import { openDocumentWindow, queryIsDirectory } from '$lib/services/ipc';
  import { createShortcutHandler } from '$lib/services/shortcuts';
  import { mountWindowLifecycle } from '$lib/services/window-boot';
  import {
    getInvisiblesVisible,
    getThemePreference,
    getWordWrapEnabled,
    isDarkTheme,
    MAX_SIDEBAR_WIDTH_PX,
    MIN_SIDEBAR_WIDTH_PX,
    toggleInvisiblesPreference,
    toggleThemePreference,
    toggleWordWrapPreference,
    updateLocalePreference,
  } from '$lib/state/preferences.svelte';
  import {
    canPersistSession,
    checkActiveTabExternalModification,
    closeAllTabs,
    closeOtherTabs,
    closeTab,
    createEmptyTab,
    cycleActiveTab,
    detachTabToNewWindow,
    getActiveOutlineHeadings,
    getActiveTab,
    getActiveTabId,
    getActiveViewerHandle,
    getTabs,
    hasAnyUnsavedTab,
    markSessionHydrated,
    openDocumentByPath,
    openDocumentViaDialog,
    openDroppedFiles,
    persistSessionTabs,
    registerDocumentOpenedListener,
    registerTabViewerHandle,
    reloadActiveTabFromDisk,
    reorderTabs,
    restoreSessionTabs,
    saveActiveTab,
    selectTab,
    togglePinTab,
    toggleTabLineEnding,
    toggleTabUserLock,
    updateTabCursorPosById,
    updateTabDirtyStateById,
    updateTabFilePathById,
    updateTabTextContentById,
  } from '$lib/state/tabs.svelte';
  import { getToasts, showToast } from '$lib/state/toast.svelte';
  import {
    createDirectoryInWorkspace,
    createFileInWorkspace,
    ensureWorkspaceForFile,
    expandDirectory,
    getSelectedTreePath,
    getVisibleTreeNodes,
    getWorkspaceRootName,
    getWorkspaceRootPath,
    getWorkspaceSidebarWidthPx,
    isRootDirectoryLoading,
    isWorkspaceSidebarOpen,
    openWorkspaceFolder,
    openWorkspaceViaDialog,
    refreshDirectory,
    renameWorkspaceEntryAction,
    selectTreeEntry,
    setWorkspaceSidebarWidth,
    toggleDirectoryExpanded,
    toggleWorkspaceSidebar,
  } from '$lib/state/workspace.svelte';
  import { assertViewerRegistryValid } from '$lib/viewers/registry';
  import CommandPalette, { type PaletteCommand } from '../shell/CommandPalette.svelte';
  import DropOverlay from '../shell/DropOverlay.svelte';
  import AboutModal from '../shell/modals/AboutModal.svelte';
  import ToastStack from '../shell/modals/ToastStack.svelte';
  import Sidebar from '../shell/Sidebar.svelte';
  import StatusBar from '../shell/StatusBar.svelte';
  import ViewerHost from '../shell/ViewerHost.svelte';
  import WindowResizeHandles from '../shell/WindowResizeHandles.svelte';
  import WorkbenchTitleBar from '../shell/WorkbenchTitleBar.svelte';
  import '../shell/theme.css';

  assertViewerRegistryValid();

  const SESSION_PERSIST_DEBOUNCE_MS = 300;

  let isAboutModalOpen = $state(false);
  let isDraggingFiles = $state(false);
  let isResizingSidebar = $state(false);
  let isWindowMaximized = $state(false);
  let isPaletteOpen = $state(false);
  let paletteMode = $state<'files' | 'commands'>('files');

  let workbenchBodyEl = $state<HTMLDivElement | null>(null);
  let pendingSidebarWidthPx = getWorkspaceSidebarWidthPx();
  let activeSplitterCleanup: (() => void) | null = null;

  let activeTab = $derived(getActiveTab());
  let windowTitle = $derived(
    activeTab ? `${activeTab.isDirty ? '● ' : ''}${activeTab.title} — BlinkDoc` : t('untitled_title'),
  );

  function openPalette(mode: 'files' | 'commands'): void {
    paletteMode = mode;
    isPaletteOpen = true;
  }

  let paletteCommands = $derived<PaletteCommand[]>([
    {
      id: 'open-file',
      label: t('cmd_open_file'),
      shortcut: 'Ctrl+O',
      execute: () => openDocumentViaDialog(),
    },
    {
      id: 'open-folder',
      label: t('cmd_open_folder'),
      execute: () => openWorkspaceViaDialog(),
    },
    {
      id: 'new-tab',
      label: t('cmd_new_tab'),
      shortcut: 'Ctrl+N',
      execute: () => createEmptyTab(),
    },
    {
      id: 'toggle-sidebar',
      label: t('cmd_toggle_sidebar'),
      shortcut: 'Ctrl+B',
      execute: () => toggleWorkspaceSidebar(),
    },
    {
      id: 'toggle-theme',
      label: t('cmd_toggle_theme'),
      execute: () => toggleThemePreference(),
    },
    {
      id: 'toggle-locale',
      label: t('cmd_toggle_locale'),
      execute: () => updateLocalePreference(getLocale() === 'zh-CN' ? 'en' : 'zh-CN'),
    },
    {
      id: 'toggle-wrap',
      label: t('cmd_toggle_word_wrap'),
      shortcut: 'Alt+Z',
      execute: () => {
        toggleWordWrapPreference();
      },
    },
    {
      id: 'print-doc',
      label: t('cmd_print_doc'),
      isAvailable: () => Boolean(activeTab),
      execute: () => handlePrintDocument(),
    },
    {
      id: 'handoff-default-app',
      label: t('cmd_handoff_default_app'),
      isAvailable: () => Boolean(activeTab?.filePath),
      execute: async () => {
        if (activeTab?.filePath) {
          await handoffToDefaultAppAndClose(activeTab.filePath);
        }
      },
    },
    {
      id: 'close-other-tabs',
      label: t('cmd_close_other_tabs'),
      isAvailable: () => getTabs().length > 1 && Boolean(activeTab),
      execute: () => (activeTab ? closeOtherTabs(activeTab.id) : undefined),
    },
  ]);

  const handleGlobalKeydown = createShortcutHandler({
    onOpenFile: openDocumentViaDialog,
    onSaveFile: () => saveActiveTab({ saveAs: false }),
    onSaveAs: () => saveActiveTab({ saveAs: true }),
    onNewTab: createEmptyTab,
    onNewWindow: () => openDocumentWindow(),
    onCloseActiveTab: () => activeTab && closeTab(activeTab.id),
    onFind: () => getActiveViewerHandle()?.triggerSearch?.(),
    onGotoLine: () => getActiveViewerHandle()?.triggerGotoLine?.(),
    onOpenFilePalette: () => openPalette('files'),
    onOpenCommandPalette: () => openPalette('commands'),
    onToggleSidebar: toggleWorkspaceSidebar,
    onToggleWordWrap: () => toggleWordWrapPreference(),
    onToggleInvisibles: () => toggleInvisiblesPreference(),
    onCycleTab: cycleActiveTab,
  });

  async function handleDroppedPaths(droppedPaths: string[]): Promise<void> {
    const filePaths: string[] = [];
    for (const candidatePath of droppedPaths) {
      const isDir = await queryIsDirectory(candidatePath).catch(() => false);
      if (isDir) {
        await openWorkspaceFolder(candidatePath);
      } else {
        filePaths.push(candidatePath);
      }
    }
    if (filePaths.length > 0) {
      await openDroppedFiles(filePaths);
    }
  }

  function handleSplitterPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !workbenchBodyEl) return;
    event.preventDefault();
    activeSplitterCleanup?.();
    isResizingSidebar = true;
    pendingSidebarWidthPx = getWorkspaceSidebarWidthPx();

    const bodyRect = workbenchBodyEl.getBoundingClientRect();

    const handlePointerMove = (moveEvent: PointerEvent): void => {
      if (!workbenchBodyEl) return;
      const rawWidth = Math.round(moveEvent.clientX - bodyRect.left);
      pendingSidebarWidthPx = Math.max(
        MIN_SIDEBAR_WIDTH_PX,
        Math.min(MAX_SIDEBAR_WIDTH_PX, rawWidth),
      );
      workbenchBodyEl.style.setProperty('--sidebar-width', `${pendingSidebarWidthPx}px`);
    };

    const finishResize = (): void => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
      activeSplitterCleanup = null;
      isResizingSidebar = false;
      setWorkspaceSidebarWidth(pendingSidebarWidthPx);
    };

    activeSplitterCleanup = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
      isResizingSidebar = false;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);
  }

  async function handlePrintDocument(): Promise<void> {
    if (!activeTab) return;
    const handle = getActiveViewerHandle();
    if (handle?.print) {
      await handle.print();
      return;
    }
    const bodyHtml =
      handle?.getExportHtml?.() || `<pre><code>${escapeHtml(activeTab.content)}</code></pre>`;
    await printHtmlDocument({ title: activeTab.title, bodyHtml });
  }

  function isMainSessionWindow(): boolean {
    if (typeof window === 'undefined') return false;
    const hasOpenParam = new URLSearchParams(window.location.search).has('open');
    if (hasOpenParam) return false;
    if ('__TAURI_INTERNALS__' in window && !('__BLINKDOC_TEST__' in window)) {
      try {
        return getCurrentWindow().label === 'main';
      } catch {
        return false;
      }
    }
    return true;
  }

  $effect(() => {
    void getTabs().map((tab) => [tab.id, tab.filePath, tab.content, tab.isDirty, tab.isPinned, tab.viewerId]);
    void getActiveTabId();
    if (!canPersistSession()) return;

    const timerId = setTimeout(() => {
      persistSessionTabs();
    }, SESSION_PERSIST_DEBOUNCE_MS);
    return () => {
      clearTimeout(timerId);
    };
  });

  onMount(() => {
    let isDisposed = false;
    let cleanup = () => {};
    registerDocumentOpenedListener(ensureWorkspaceForFile);

    void (async () => {
      const shouldManageSession = isMainSessionWindow();
      try {
        if (import.meta.env.DEV) {
          const { installDevBrowserMockIfNeeded } = await import('$lib/services/dev-browser-mock');
          await installDevBrowserMockIfNeeded({
            onOpenDocument: openDocumentByPath,
            onOpenWorkspace: openWorkspaceFolder,
          });
        }
        if (isDisposed) return;
        if (shouldManageSession) {
          await restoreSessionTabs();
          if (isDisposed) return;
          const restoredActive = getActiveTab();
          if (restoredActive?.filePath && !getWorkspaceRootPath()) {
            await ensureWorkspaceForFile(restoredActive.filePath);
          }
        }
        if (isDisposed) return;
        const lifecycleCleanup = await mountWindowLifecycle({
          onOpenFilePath: openDocumentByPath,
          onOpenDroppedPaths: handleDroppedPaths,
          onDragHoverChange: (isHovering) => (isDraggingFiles = isHovering),
          shouldConfirmClose: hasAnyUnsavedTab,
        });
        if (isDisposed) {
          lifecycleCleanup();
        } else {
          cleanup = lifecycleCleanup;
        }
      } finally {
        if (shouldManageSession && !isDisposed) {
          markSessionHydrated();
        }
      }
    })();

    return () => {
      isDisposed = true;
      activeSplitterCleanup?.();
      activeSplitterCleanup = null;
      registerDocumentOpenedListener(null);
      cleanup();
    };
  });
</script>

<svelte:window
  onkeydown={handleGlobalKeydown}
  onfocus={() => void checkActiveTabExternalModification()}
/>
<svelte:head><title>{windowTitle}</title></svelte:head>

<main class="app-shell" class:dark={isDarkTheme()} class:file-drop-glow={isDraggingFiles}>
  <WindowResizeHandles isMaximized={isWindowMaximized} />
  <DropOverlay isVisible={isDraggingFiles} />
  <WorkbenchTitleBar
    tabs={getTabs()}
    activeTabId={getActiveTabId()}
    {activeTab}
    isSidebarOpen={isWorkspaceSidebarOpen()}
    workspaceRootPath={getWorkspaceRootPath()}
    workspaceName={getWorkspaceRootName()}
    onToggleSidebar={toggleWorkspaceSidebar}
    onOpenFile={openDocumentViaDialog}
    onOpenFolder={openWorkspaceViaDialog}
    onSave={() => saveActiveTab({ saveAs: false })}
    onPrintDocument={() => void handlePrintDocument()}
    onSelectTab={selectTab}
    onCloseTab={closeTab}
    onNewTab={createEmptyTab}
    onCloseOthers={closeOtherTabs}
    onCloseAll={closeAllTabs}
    onTogglePin={togglePinTab}
    onCopyPath={async (id) => {
      const target = getTabs().find((entry) => entry.id === id);
      if (target?.filePath) {
        await copyPlainText(target.filePath);
        showToast(t('copied_text'));
      }
    }}
    onReorderTabs={reorderTabs}
    onDetachToNewWindow={detachTabToNewWindow}
    onNewWindow={() => openDocumentWindow()}
    onMaximizedChange={(maximized) => (isWindowMaximized = maximized)}
  />

  <div
    class="workbench-body"
    class:resizing-sidebar={isResizingSidebar}
    bind:this={workbenchBodyEl}
    style="--sidebar-width: {getWorkspaceSidebarWidthPx()}px;"
  >
    {#if isWorkspaceSidebarOpen()}
      <Sidebar
        rootPath={getWorkspaceRootPath()}
        rootName={getWorkspaceRootName()}
        nodes={getVisibleTreeNodes()}
        selectedPath={getSelectedTreePath()}
        activeFilePath={activeTab?.filePath ?? null}
        isRootLoading={isRootDirectoryLoading()}
        outlineHeadings={getActiveOutlineHeadings()}
        activeViewerId={activeTab?.viewerId ?? 'text'}
        onSelectHeading={(heading) => getActiveViewerHandle()?.scrollToHeading?.(heading)}
        onOpenFolder={openWorkspaceViaDialog}
        onSelectEntry={selectTreeEntry}
        onToggleDirectory={toggleDirectoryExpanded}
        onExpandDirectory={expandDirectory}
        onOpenFile={openDocumentByPath}
        onCreateFile={createFileInWorkspace}
        onCreateDirectory={createDirectoryInWorkspace}
        onRenameEntry={renameWorkspaceEntryAction}
        onRefreshDirectory={refreshDirectory}
      />
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="sidebar-splitter"
        class:dragging={isResizingSidebar}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Sidebar"
        onpointerdown={handleSplitterPointerDown}
      ></div>
    {/if}

    <ViewerHost
      tabs={getTabs()}
      activeTabId={getActiveTabId()}
      isDark={isDarkTheme()}
      isWordWrapEnabled={getWordWrapEnabled()}
      isInvisiblesVisible={getInvisiblesVisible()}
      onRegisterTabHandle={registerTabViewerHandle}
      onTabContentChange={updateTabTextContentById}
      onTabDirtyChange={updateTabDirtyStateById}
      onTabFilePathChange={updateTabFilePathById}
      onTabCursorChange={updateTabCursorPosById}
      onNotify={showToast}
      onPrintDocument={() => void handlePrintDocument()}
    />
  </div>

  <StatusBar
    {activeTab}
    theme={getThemePreference()}
    isWordWrapEnabled={getWordWrapEnabled()}
    onToggleWordWrap={toggleWordWrapPreference}
    onToggleLineEnding={toggleTabLineEnding}
    onToggleReadOnlyLock={toggleTabUserLock}
    onToggleTheme={toggleThemePreference}
    onLocaleChange={updateLocalePreference}
    onOpenAbout={() => (isAboutModalOpen = true)}
    onReloadFromDisk={() => void reloadActiveTabFromDisk()}
  />
  <CommandPalette
    isOpen={isPaletteOpen}
    initialMode={paletteMode}
    workspaceRootPath={getWorkspaceRootPath()}
    commands={paletteCommands}
    onClose={() => (isPaletteOpen = false)}
    onOpenFile={openDocumentByPath}
  />
  <AboutModal isVisible={isAboutModalOpen} onClose={() => (isAboutModalOpen = false)} />
  <ToastStack toasts={getToasts()} />
</main>

<style>
  .workbench-body {
    flex: 1;
    display: flex;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    position: relative;
  }

  .workbench-body.resizing-sidebar {
    cursor: col-resize;
  }

  .workbench-body.resizing-sidebar :global(.viewer-host) {
    pointer-events: none;
  }

  .sidebar-splitter {
    position: relative;
    width: 1px;
    height: 100%;
    align-self: stretch;
    background: var(--border-subtle);
    cursor: col-resize;
    flex-shrink: 0;
    z-index: 15;
    transition: background-color 110ms ease;
  }

  .sidebar-splitter::after {
    content: '';
    position: absolute;
    inset: 0 -2px;
    width: 5px;
  }

  .sidebar-splitter:hover,
  .sidebar-splitter.dragging {
    background: var(--accent-color);
  }
</style>
