<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '$lib/i18n/index.svelte';
  import { copyPlainText, escapeHtml, printHtmlDocument } from '$lib/services/export';
  import { openDocumentWindow } from '$lib/services/ipc';
  import { createShortcutHandler } from '$lib/services/shortcuts';
  import { mountWindowLifecycle } from '$lib/services/window-boot';
  import {
    getInvisiblesVisible,
    getRecentDocuments,
    getThemePreference,
    getWordWrapEnabled,
    isDarkTheme,
    toggleInvisiblesPreference,
    toggleThemePreference,
    toggleWordWrapPreference,
    updateLocalePreference,
  } from '$lib/state/preferences.svelte';
  import {
    closeAllTabs,
    closeOtherTabs,
    closeTab,
    createEmptyTab,
    cycleActiveTab,
    detachTabToNewWindow,
    getActiveTab,
    getActiveTabId,
    getActiveViewerHandle,
    getTabs,
    hasAnyUnsavedTab,
    openDocumentByPath,
    openDocumentViaDialog,
    openDroppedFiles,
    persistSessionTabs,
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
  import { assertViewerRegistryValid } from '$lib/viewers/registry';
  import DropOverlay from '../shell/DropOverlay.svelte';
  import AboutModal from '../shell/modals/AboutModal.svelte';
  import ExportModal from '../shell/modals/ExportModal.svelte';
  import RecentsModal from '../shell/modals/RecentsModal.svelte';
  import ToastStack from '../shell/modals/ToastStack.svelte';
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
    onToggleWordWrap: () => toggleWordWrapPreference(),
    onToggleInvisibles: () => toggleInvisiblesPreference(),
    onCycleTab: cycleActiveTab,
  });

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
        });
      }
      await restoreSessionTabs();
      cleanup = await mountWindowLifecycle({
        onOpenFilePath: openDocumentByPath,
        onOpenDroppedPaths: openDroppedFiles,
        onDragHoverChange: (isHovering) => (isDraggingFiles = isHovering),
        shouldConfirmClose: hasAnyUnsavedTab,
      });
    })();
    return () => cleanup();
  });
</script>

<svelte:window onkeydown={handleGlobalKeydown} />
<svelte:head><title>{windowTitle}</title></svelte:head>

<main class="app-shell" class:dark={isDarkTheme()} class:file-drop-glow={isDraggingFiles}>
  <DropOverlay isVisible={isDraggingFiles} />
  <TitleBar
    {windowTitle}
    {activeTab}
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
  />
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
