<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '$lib/i18n/index.svelte';
  import { copyPlainText, escapeHtml, printHtmlDocument } from '$lib/services/export';
  import { openDocumentWindow, queryIsDirectory } from '$lib/services/ipc';
  import { createShortcutHandler } from '$lib/services/shortcuts';
  import { mountWindowLifecycle } from '$lib/services/window-boot';
  import {
    getInvisiblesVisible,
    getRecentDocuments,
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
    openDocumentByPath,
    openDocumentViaDialog,
    openDroppedFiles,
    persistSessionTabs,
    reloadActiveTabFromDisk,
    reorderTabs,
    restoreSessionTabs,
    saveActiveTab,
    selectTab,
    setActiveViewerHandle,
    togglePinTab,
    toggleTabLineEnding,
    toggleTabUserLock,
    updateTabBinaryBytes,
    updateTabCursorPos,
    updateTabDirtyState,
    updateTabFilePath,
    updateTabTextContent,
  } from '$lib/state/tabs.svelte';
  import { getToasts, showToast } from '$lib/state/toast.svelte';
  import {
    createDirectoryInWorkspace,
    createFileInWorkspace,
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
  import DropOverlay from '../shell/DropOverlay.svelte';
  import AboutModal from '../shell/modals/AboutModal.svelte';
  import ExportModal from '../shell/modals/ExportModal.svelte';
  import RecentsModal from '../shell/modals/RecentsModal.svelte';
  import ToastStack from '../shell/modals/ToastStack.svelte';
  import Sidebar from '../shell/Sidebar.svelte';
  import StatusBar from '../shell/StatusBar.svelte';
  import TabBar from '../shell/TabBar.svelte';
  import TitleBar from '../shell/TitleBar.svelte';
  import ViewerHost from '../shell/ViewerHost.svelte';
  import '../shell/theme.css';

  assertViewerRegistryValid();

  let isExportModalOpen = $state(false);
  let isRecentsModalOpen = $state(false);
  let isAboutModalOpen = $state(false);
  let isDraggingFiles = $state(false);
  let isResizingSidebar = $state(false);

  let workbenchBodyEl = $state<HTMLDivElement | null>(null);
  let pendingSidebarWidthPx = getWorkspaceSidebarWidthPx();

  let activeTab = $derived(getActiveTab());
  let windowTitle = $derived(
    activeTab ? `${activeTab.isDirty ? '● ' : ''}${activeTab.title} — BlinkDoc` : t('untitled_title'),
  );

  const handleGlobalKeydown = createShortcutHandler({
    onOpenFile: openDocumentViaDialog,
    onSaveFile: () => saveActiveTab({ saveAsCopy: false }),
    onSaveAsCopy: () => saveActiveTab({ saveAsCopy: true }),
    onNewTab: createEmptyTab,
    onNewWindow: () => openDocumentWindow(),
    onCloseActiveTab: () => activeTab && closeTab(activeTab.id),
    onFind: () => getActiveViewerHandle()?.triggerSearch?.(),
    onGotoLine: () => getActiveViewerHandle()?.triggerGotoLine?.(),
    onOpenExport: () => (isExportModalOpen = true),
    onOpenRecents: () => (isRecentsModalOpen = true),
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

    const handlePointerUp = (): void => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      isResizingSidebar = false;
      setWorkspaceSidebarWidth(pendingSidebarWidthPx);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  }

  async function handleExportPdf(): Promise<void> {
    if (!activeTab) return;
    const handle = getActiveViewerHandle();
    if (handle?.print) {
      await handle.print();
      return;
    }
    const bodyHtml =
      handle?.getExportHtml?.() || `<pre><code>${escapeHtml(activeTab.content)}</code></pre>`;
    printHtmlDocument({ title: activeTab.title, bodyHtml });
  }

  async function handleCopyText(): Promise<void> {
    if (!activeTab) return;
    const text = (await getActiveViewerHandle()?.getPlainText?.()) ?? activeTab.content;
    await copyPlainText(text);
    showToast(t('copied_text'), 'success');
  }

  $effect(() => {
    persistSessionTabs();
  });

  onMount(() => {
    let cleanup = () => {};
    void (async () => {
      if (import.meta.env.DEV) {
        const { installDevBrowserMockIfNeeded } = await import('$lib/services/dev-browser-mock');
        await installDevBrowserMockIfNeeded({
          onOpenDocument: openDocumentByPath,
          onOpenWorkspace: openWorkspaceFolder,
        });
      }
      await restoreSessionTabs();
      cleanup = await mountWindowLifecycle({
        onOpenFilePath: openDocumentByPath,
        onOpenDroppedPaths: handleDroppedPaths,
        onDragHoverChange: (isHovering) => (isDraggingFiles = isHovering),
        shouldConfirmClose: hasAnyUnsavedTab,
      });
    })();
    return () => cleanup();
  });
</script>

<svelte:window
  onkeydown={handleGlobalKeydown}
  onfocus={() => void checkActiveTabExternalModification()}
/>
<svelte:head><title>{windowTitle}</title></svelte:head>

<main class="app-shell" class:dark={isDarkTheme()} class:file-drop-glow={isDraggingFiles}>
  <DropOverlay isVisible={isDraggingFiles} />
  <TitleBar
    {windowTitle}
    {activeTab}
    isSidebarOpen={isWorkspaceSidebarOpen()}
    onToggleSidebar={toggleWorkspaceSidebar}
    onOpenFolder={openWorkspaceViaDialog}
    onOpenFile={openDocumentViaDialog}
    onSave={() => saveActiveTab({ saveAsCopy: false })}
    onOpenExport={() => (isExportModalOpen = true)}
    onOpenRecents={() => (isRecentsModalOpen = true)}
    onFind={() => getActiveViewerHandle()?.triggerSearch?.()}
  />
  <TabBar
    tabs={getTabs()}
    activeTabId={getActiveTabId()}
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
      tab={activeTab}
      isDark={isDarkTheme()}
      isWordWrapEnabled={getWordWrapEnabled()}
      isInvisiblesVisible={getInvisiblesVisible()}
      onRegisterHandle={setActiveViewerHandle}
      onContentChange={updateTabTextContent}
      onBinaryBytesChange={updateTabBinaryBytes}
      onDirtyChange={updateTabDirtyState}
      onFilePathChange={updateTabFilePath}
      onCursorChange={updateTabCursorPos}
      onNotify={showToast}
      onOpenExport={() => (isExportModalOpen = true)}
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
    onSaveAsCopy={() => saveActiveTab({ saveAsCopy: true })}
    onReloadFromDisk={() => void reloadActiveTabFromDisk()}
  />
  <ExportModal
    isVisible={isExportModalOpen}
    onClose={() => (isExportModalOpen = false)}
    onExportPdf={handleExportPdf}
    onCopyPlainText={handleCopyText}
    onSaveAsCopy={() => saveActiveTab({ saveAsCopy: true })}
  />
  <RecentsModal
    isVisible={isRecentsModalOpen}
    recentDocuments={getRecentDocuments()}
    onClose={() => (isRecentsModalOpen = false)}
    onOpenDocument={openDocumentByPath}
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
