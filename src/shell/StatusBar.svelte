<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import type { DocumentTab } from '$lib/types/document';

  const BYTES_PER_UNIT = 1024;
  const SIZE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;

  interface Props {
    activeTab: DocumentTab | undefined;
    isWordWrapEnabled: boolean;
    onToggleWordWrap: () => void;
    onToggleLineEnding: () => void;
  }

  let { activeTab, isWordWrapEnabled, onToggleWordWrap, onToggleLineEnding }: Props = $props();

  let wordCount = $derived.by(() => {
    const trimmed = activeTab?.content.trim() ?? '';
    return trimmed ? trimmed.split(/\s+/).length : 0;
  });

  function formatByteSize(bytes: number): string {
    if (bytes <= 0) return '0 B';
    const unitIndex = Math.min(
      SIZE_UNITS.length - 1,
      Math.floor(Math.log(bytes) / Math.log(BYTES_PER_UNIT)),
    );
    const scaled = bytes / Math.pow(BYTES_PER_UNIT, unitIndex);
    return `${parseFloat(scaled.toFixed(1))} ${SIZE_UNITS[unitIndex]}`;
  }
</script>

<footer class="status-bar" aria-label="Status Bar">
  <div class="status-group">
    {#if activeTab}
      <span class="status-pill" class:dirty={activeTab.isDirty}>
        {activeTab.isDirty ? t('unsaved') : t('saved_state')}
      </span>
      <span class="status-pill" class:editing={activeTab.isEditing}>
        {activeTab.isLargeText
          ? t('large_file_badge')
          : activeTab.isEditing
            ? t('editing_state')
            : t('read_only')}
      </span>
      {#if activeTab.filePath}
        <span class="file-path" title={activeTab.filePath}>{activeTab.filePath}</span>
      {/if}
    {/if}
  </div>

  <div class="status-group">
    {#if activeTab && !activeTab.isBinaryDocument && !activeTab.isLargeText}
      {#if activeTab.isEditing}
        <span>{t('ln')} {activeTab.cursorPos.line}, {t('col')} {activeTab.cursorPos.col}</span>
      {/if}
      <span>{wordCount} {t('words')} &bull; {activeTab.content.length} {t('chars')}</span>
      <button class="status-btn" onclick={onToggleWordWrap}>
        {t('wrap')}: {isWordWrapEnabled ? t('on') : t('off')}
      </button>
      <button class="status-btn" onclick={onToggleLineEnding}>{activeTab.lineEnding}</button>
    {/if}

    {#if activeTab && activeTab.fileSizeBytes > 0}
      <span>{formatByteSize(activeTab.fileSizeBytes)}</span>
    {/if}
    <span class="ext-pill">{(activeTab?.extension || 'txt').toUpperCase()}</span>
  </div>
</footer>

<style>
  .status-bar {
    height: 24px;
    padding: 0 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: var(--status-bg, #0f172a);
    border-top: 1px solid var(--border-color, #1e293b);
    color: #94a3b8;
    font-size: 11px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    user-select: none;
    flex-shrink: 0;
  }

  .status-group {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .status-pill,
  .ext-pill {
    background: var(--surface-secondary, #1e293b);
    padding: 1px 6px;
    border-radius: 4px;
    color: #cbd5e1;
  }

  .status-pill.dirty {
    color: #fbbf24;
    background: rgba(245, 158, 11, 0.2);
  }

  .status-pill.editing {
    color: #34d399;
    background: rgba(16, 185, 129, 0.18);
  }

  .file-path {
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .status-btn {
    background: transparent;
    border: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    padding: 1px 5px;
    border-radius: 3px;
  }

  .status-btn:hover {
    background: var(--button-hover, #1e293b);
    color: #f8fafc;
  }
</style>
