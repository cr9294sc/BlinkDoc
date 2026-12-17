<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { openParentFolder, revealInExplorer } from '$lib/services/ipc';
  import type { DocumentTab } from '$lib/types/document';

  const DRAG_THRESHOLD_PX = 4;

  interface Props {
    tabs: DocumentTab[];
    activeTabId: string;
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
  }

  let {
    tabs,
    activeTabId,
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
  }: Props = $props();

  let draggingTabId = $state<string | null>(null);
  let dragStartIndex = $state(-1);
  let dragTargetIndex = $state(-1);
  let dragStartX = 0;
  let hasDragged = false;
  let scrollAreaEl = $state<HTMLDivElement | null>(null);

  let contextMenu = $state<{ visible: boolean; x: number; y: number; tabId: string | null }>({
    visible: false,
    x: 0,
    y: 0,
    tabId: null,
  });

  let menuTargetTab = $derived(tabs.find((tab) => tab.id === contextMenu.tabId));

  function handleTabPointerDown(event: PointerEvent, tabId: string, index: number): void {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.tab-close-btn')) return;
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

    const nodes = scrollAreaEl.querySelectorAll('.tab-item');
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
    if (hasDragged && dragStartIndex !== -1 && dragTargetIndex !== -1 && dragStartIndex !== dragTargetIndex) {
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
    contextMenu = { visible: true, x: event.clientX, y: event.clientY, tabId };
  }

  function closeContextMenu(): void {
    contextMenu.visible = false;
  }
</script>

<svelte:window onclick={closeContextMenu} />

<div class="tabbar-shell" role="tablist">
  <div class="tabs-scroll" bind:this={scrollAreaEl}>
    {#each tabs as tab, idx (tab.id)}
      <div
        class="tab-item"
        class:active={tab.id === activeTabId}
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
        {#if tab.isPinned}<span class="pin-badge">📌</span>{/if}
        <span class="tab-label" title={tab.filePath || tab.title}>
          {tab.isDirty ? '• ' : ''}{tab.title}
        </span>
        <button
          class="tab-close-btn"
          onclick={(event) => {
            event.stopPropagation();
            onCloseTab(tab.id);
          }}
          title={t('tab_close')}
        >
          &times;
        </button>
      </div>
    {/each}
  </div>

  <div class="tabbar-actions">
    <button class="action-btn" onclick={onNewTab} title="Ctrl+N">+</button>
    <button class="action-btn" onclick={onNewWindow} title={t('tab_new_window')}>❐</button>
  </div>
</div>

{#if contextMenu.visible && menuTargetTab}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="tab-context-menu" style="left: {contextMenu.x}px; top: {contextMenu.y}px;" onclick={(e) => e.stopPropagation()}>
    <button onclick={() => { onTogglePin(menuTargetTab.id); closeContextMenu(); }}>
      {menuTargetTab.isPinned ? t('tab_unpin') : t('tab_pin')}
    </button>
    {#if menuTargetTab.filePath}
      <button onclick={() => { onCopyPath(menuTargetTab.id); closeContextMenu(); }}>{t('tab_copy_path')}</button>
      <button onclick={() => { revealInExplorer(menuTargetTab.filePath as string); closeContextMenu(); }}>{t('tab_reveal')}</button>
      <button onclick={() => { openParentFolder(menuTargetTab.filePath as string); closeContextMenu(); }}>{t('tab_open_folder')}</button>
    {/if}
    <button onclick={() => { onDetachToNewWindow(menuTargetTab); closeContextMenu(); }}>{t('tab_move_window')}</button>
    <hr />
    <button onclick={() => { onCloseTab(menuTargetTab.id); closeContextMenu(); }}>{t('tab_close')}</button>
    <button onclick={() => { onCloseOthers(menuTargetTab.id); closeContextMenu(); }}>{t('tab_close_others')}</button>
    <button onclick={() => { onCloseAll(); closeContextMenu(); }}>{t('tab_close_all')}</button>
  </div>
{/if}

<style>
  .tabbar-shell {
    display: flex; align-items: center; justify-content: space-between;
    height: 32px; background: var(--tabbar-bg, #0b1120);
    border-bottom: 1px solid var(--border-color, #1e293b);
    user-select: none; flex-shrink: 0;
  }
  .tabs-scroll { display: flex; flex: 1; overflow-x: auto; height: 100%; }
  .tab-item {
    display: flex; align-items: center; gap: 6px; padding: 0 10px;
    min-width: 110px; max-width: 210px; height: 100%; font-size: 12px;
    color: #94a3b8; border-right: 1px solid var(--border-color, #1e293b);
    cursor: pointer; flex-shrink: 0;
  }
  .tab-item.active {
    background: var(--bg-color, #0f172a); color: var(--text-color, #f8fafc);
    border-top: 2px solid #38bdf8;
  }
  .tab-item.drop-target { box-shadow: inset 2px 0 0 #38bdf8; }
  .tab-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pin-badge { font-size: 10px; }
  .tab-close-btn {
    background: transparent; border: none; color: inherit; cursor: pointer;
    font-size: 14px; line-height: 1; padding: 0 3px; border-radius: 3px;
  }
  .tab-close-btn:hover { background: rgba(239, 68, 68, 0.25); color: #f87171; }
  .tabbar-actions { display: flex; align-items: center; gap: 2px; padding: 0 6px; }
  .action-btn {
    background: transparent; border: none; color: #94a3b8; cursor: pointer;
    padding: 3px 7px; border-radius: 4px; font-size: 13px;
  }
  .action-btn:hover { background: var(--button-hover, #1e293b); color: #f8fafc; }
  .tab-context-menu {
    position: fixed; z-index: 200; min-width: 170px; padding: 4px;
    background: var(--surface-secondary, #1e293b); border: 1px solid var(--border-color, #334155);
    border-radius: 6px; box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
    display: flex; flex-direction: column;
  }
  .tab-context-menu button {
    background: transparent; border: none; color: var(--text-color, #e2e8f0);
    text-align: left; padding: 6px 10px; font-size: 12px; border-radius: 4px; cursor: pointer;
  }
  .tab-context-menu button:hover { background: #0284c7; color: #ffffff; }
  .tab-context-menu hr { border: none; border-top: 1px solid var(--border-color, #334155); margin: 4px 0; }
</style>
