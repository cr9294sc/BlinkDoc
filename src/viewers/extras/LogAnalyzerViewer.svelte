<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { t } from '$lib/i18n/index.svelte';
  import { fetchTextWindow } from '$lib/services/ipc';
  import type { ViewerProps } from '$lib/types/viewer';

  type SeverityLevel = 'ALL' | 'ERROR' | 'WARN' | 'INFO' | 'DEBUG';

  interface LogRecord {
    lineNumber: number;
    text: string;
    level: Exclude<SeverityLevel, 'ALL'> | 'OTHER';
  }

  const LOG_WINDOW_LINES = 2500;
  const VISIBLE_CHUNK_STEP = 1000;

  let { tab, onRegisterHandle }: ViewerProps = $props();

  let severityFilter = $state<SeverityLevel>('ALL');
  let searchQuery = $state('');
  let visibleLimit = $state(VISIBLE_CHUNK_STEP);
  let loadedLines = $state<string[]>([]);
  let hasMoreFileLines = $state(false);
  let searchInputEl = $state<HTMLInputElement | null>(null);

  const runLogWindow = createLatestOnly();
  let lastSourceKey = '';

  function classifyLogLevel(line: string): LogRecord['level'] {
    const upper = line.toUpperCase();
    if (upper.includes('ERROR') || upper.includes('FATAL') || upper.includes('FAIL') || upper.includes('EXCEPTION')) return 'ERROR';
    if (upper.includes('WARN')) return 'WARN';
    if (upper.includes('INFO')) return 'INFO';
    if (upper.includes('DEBUG') || upper.includes('TRACE')) return 'DEBUG';
    return 'OTHER';
  }

  let parsedRecords = $derived.by(() => {
    const sourceLines = tab.isLargeText ? loadedLines : tab.content.split(/\r?\n/);
    const records: LogRecord[] = [];
    for (let idx = 0; idx < sourceLines.length; idx++) {
      const line = sourceLines[idx];
      if (!line) continue;
      records.push({ lineNumber: idx + 1, text: line, level: classifyLogLevel(line) });
    }
    return records;
  });

  let filteredRecords = $derived.by(() => {
    const clean = searchQuery.trim().toLowerCase();
    return parsedRecords.filter((record) => {
      if (severityFilter !== 'ALL' && record.level !== severityFilter) return false;
      if (clean && !record.text.toLowerCase().includes(clean)) return false;
      return true;
    });
  });

  let visibleRecords = $derived(filteredRecords.slice(0, visibleLimit));

  async function loadInitialWindow(filePath: string): Promise<void> {
    try {
      const slice = await runLogWindow(async () => fetchTextWindow(filePath, 0, LOG_WINDOW_LINES));
      loadedLines = slice.lines;
      hasMoreFileLines = slice.hasMore;
    } catch (reason) {
      if (!isAbortError(reason)) {
        loadedLines = [String(reason)];
      }
    }
  }

  async function loadMoreFileLines(): Promise<void> {
    if (!tab.filePath || !hasMoreFileLines) return;
    const nextSlice = await fetchTextWindow(tab.filePath, loadedLines.length, LOG_WINDOW_LINES);
    loadedLines = [...loadedLines, ...nextSlice.lines];
    hasMoreFileLines = nextSlice.hasMore;
    visibleLimit += LOG_WINDOW_LINES;
  }

  $effect(() => {
    const sourceKey = `${tab.id}:${tab.filePath ?? ''}:${tab.isLargeText}`;
    if (sourceKey !== lastSourceKey) {
      lastSourceKey = sourceKey;
      visibleLimit = VISIBLE_CHUNK_STEP;
      if (tab.isLargeText && tab.filePath) {
        untrack(() => loadInitialWindow(tab.filePath as string));
      }
    }
  });

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        searchInputEl?.focus();
        searchInputEl?.select();
      },
      getPlainText: () => (tab.isLargeText ? loadedLines.join('\n') : tab.content),
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="log-analyzer-root">
  <div class="log-toolbar">
    <div class="severity-pills">
      {#each ['ALL', 'ERROR', 'WARN', 'INFO', 'DEBUG'] as level (level)}
        <button
          class="pill"
          class:active={severityFilter === level}
          onclick={() => {
            severityFilter = level as SeverityLevel;
            visibleLimit = VISIBLE_CHUNK_STEP;
          }}
        >
          {level}
        </button>
      {/each}
    </div>
    <input
      bind:this={searchInputEl}
      type="text"
      bind:value={searchQuery}
      placeholder={t('search_ph')}
      class="search-input"
    />
  </div>

  <div class="log-list">
    {#each visibleRecords as record (record.lineNumber)}
      <div class="log-row">
        <span class="line-num">{record.lineNumber}</span>
        <span class="level-badge {record.level.toLowerCase()}">{record.level}</span>
        <span class="log-text">{record.text}</span>
      </div>
    {/each}
  </div>

  {#if visibleRecords.length < filteredRecords.length || (tab.isLargeText && hasMoreFileLines)}
    <div class="log-footer">
      {#if visibleRecords.length < filteredRecords.length}
        <button class="more-btn" onclick={() => (visibleLimit += VISIBLE_CHUNK_STEP)}>
          + {VISIBLE_CHUNK_STEP}
        </button>
      {/if}
      {#if tab.isLargeText && hasMoreFileLines}
        <button class="more-btn" onclick={loadMoreFileLines}>{t('load_more_lines')}</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .log-analyzer-root { display: flex; flex-direction: column; width: 100%; height: 100%; background: var(--bg-color, #0f172a); color: var(--text-color, #f8fafc); }
  .log-toolbar { display: flex; align-items: center; justify-content: space-between; padding: 7px 14px; background: var(--surface-secondary, #1e293b); border-bottom: 1px solid var(--border-color, #334155); }
  .severity-pills { display: flex; gap: 6px; }
  .pill { background: transparent; border: 1px solid #334155; color: #94a3b8; border-radius: 12px; padding: 2px 10px; font-size: 11px; cursor: pointer; }
  .pill.active { background: #0284c7; border-color: #0284c7; color: #fff; }
  .search-input { width: 190px; background: var(--bg-color, #0f172a); color: inherit; border: 1px solid #475569; border-radius: 5px; padding: 4px 10px; font-size: 12px; }
  .log-list { flex: 1; overflow: auto; font-family: ui-monospace, monospace; font-size: 12.5px; }
  .log-row { display: flex; align-items: flex-start; gap: 10px; padding: 4px 14px; border-bottom: 1px solid rgba(30, 41, 59, 0.5); }
  .line-num { min-width: 44px; text-align: right; color: #64748b; user-select: none; }
  .level-badge { font-size: 10px; font-weight: 700; min-width: 48px; text-align: center; border-radius: 3px; padding: 1px 4px; }
  .level-badge.error { background: rgba(239, 68, 68, 0.2); color: #f87171; }
  .level-badge.warn { background: rgba(245, 158, 11, 0.2); color: #fbbf24; }
  .level-badge.info { background: rgba(56, 189, 248, 0.2); color: #38bdf8; }
  .level-badge.debug { background: rgba(168, 85, 247, 0.2); color: #c084fc; }
  .log-text { white-space: pre-wrap; word-break: break-word; flex: 1; }
  .log-footer { display: flex; justify-content: center; gap: 10px; padding: 8px; border-top: 1px solid #334155; background: var(--surface-secondary, #1e293b); }
  .more-btn { background: #334155; color: #e2e8f0; border: 1px solid #475569; border-radius: 5px; padding: 4px 14px; font-size: 12px; cursor: pointer; }
</style>
