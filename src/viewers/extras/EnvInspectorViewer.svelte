<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '$lib/i18n/index.svelte';
  import type { ViewerProps } from '$lib/types/viewer';

  const SECRET_KEY_PATTERNS = ['pass', 'secret', 'key', 'token', 'auth', 'pwd', 'cred'];
  const COPIED_BADGE_TIMEOUT_MS = 1600;

  interface ConfigEntry {
    key: string;
    value: string;
    isSecret: boolean;
  }

  let { tab, onRegisterHandle }: ViewerProps = $props();

  let searchQuery = $state('');
  let isAllRevealed = $state(false);
  let revealedMap = $state<Record<string, boolean>>({});
  let copiedKey = $state<string | null>(null);
  let searchInputEl = $state<HTMLInputElement | null>(null);

  let entries = $derived.by(() => {
    const parsed: ConfigEntry[] = [];
    for (const rawLine of tab.content.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith(';')) continue;
      const eqPos = line.indexOf('=');
      const colPos = line.indexOf(':');
      const sepPos = eqPos !== -1 ? eqPos : colPos;
      if (sepPos === -1) continue;

      const key = line.slice(0, sepPos).trim();
      const value = line.slice(sepPos + 1).trim();
      const lowerKey = key.toLowerCase();
      const isSecret = SECRET_KEY_PATTERNS.some((pattern) => lowerKey.includes(pattern));
      parsed.push({ key, value, isSecret });
    }
    return parsed;
  });

  let filteredEntries = $derived.by(() => {
    const clean = searchQuery.trim().toLowerCase();
    if (!clean) return entries;
    return entries.filter(
      (entry) => entry.key.toLowerCase().includes(clean) || entry.value.toLowerCase().includes(clean),
    );
  });

  async function copyEntryValue(entry: ConfigEntry): Promise<void> {
    await navigator.clipboard.writeText(entry.value);
    copiedKey = entry.key;
    setTimeout(() => {
      if (copiedKey === entry.key) copiedKey = null;
    }, COPIED_BADGE_TIMEOUT_MS);
  }

  $effect(() => {
    onRegisterHandle({
      triggerSearch: () => {
        searchInputEl?.focus();
        searchInputEl?.select();
      },
      getPlainText: () => tab.content,
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="env-inspector-root">
  <div class="env-toolbar">
    <div class="toolbar-left">
      <span class="toolbar-title">{t('viewer_env_inspector')}</span>
      <span class="badge">{entries.length}</span>
    </div>
    <div class="toolbar-right">
      <input
        bind:this={searchInputEl}
        type="text"
        bind:value={searchQuery}
        placeholder={t('search_ph')}
        class="search-input"
      />
      <button class="tool-btn" onclick={() => (isAllRevealed = !isAllRevealed)}>
        {isAllRevealed ? 'Hide Secrets' : 'Reveal Secrets'}
      </button>
    </div>
  </div>

  <div class="table-scroll">
    <table class="env-table">
      <thead>
        <tr>
          <th style="width: 34%;">Key</th>
          <th>Value</th>
          <th style="width: 90px; text-align: center;">Actions</th>
        </tr>
      </thead>
      <tbody>
        {#each filteredEntries as entry (entry.key)}
          {@const isMasked = entry.isSecret && !isAllRevealed && !revealedMap[entry.key]}
          <tr>
            <td class="key-cell">
              <span>{entry.key}</span>
              {#if entry.isSecret}
                <span class="secret-pill">Secret</span>
              {/if}
            </td>
            <td class="val-cell">
              {#if isMasked}
                <span class="masked">&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</span>
              {:else}
                <span>{entry.value}</span>
              {/if}
            </td>
            <td class="actions-cell">
              {#if entry.isSecret}
                <button class="icon-btn" onclick={() => (revealedMap[entry.key] = !revealedMap[entry.key])}>
                  {revealedMap[entry.key] ? '🙈' : '👁️'}
                </button>
              {/if}
              <button class="icon-btn" onclick={() => copyEntryValue(entry)}>
                {copiedKey === entry.key ? '✓' : '📋'}
              </button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>

<style>
  .env-inspector-root { display: flex; flex-direction: column; width: 100%; height: 100%; background: var(--bg-color, #0f172a); color: var(--text-color, #f8fafc); }
  .env-toolbar { display: flex; align-items: center; justify-content: space-between; padding: 7px 14px; background: var(--surface-secondary, #1e293b); border-bottom: 1px solid var(--border-color, #334155); }
  .toolbar-left, .toolbar-right { display: flex; align-items: center; gap: 8px; }
  .toolbar-title { font-size: 12px; font-weight: 600; color: #38bdf8; }
  .badge { font-size: 11px; padding: 1px 7px; border-radius: 10px; background: rgba(56, 189, 248, 0.16); color: #38bdf8; }
  .search-input { width: 190px; background: var(--bg-color, #0f172a); color: inherit; border: 1px solid #475569; border-radius: 5px; padding: 4px 10px; font-size: 12px; }
  .tool-btn { background: #334155; color: #e2e8f0; border: 1px solid #475569; border-radius: 4px; padding: 4px 10px; font-size: 11px; cursor: pointer; }
  .table-scroll { flex: 1; overflow: auto; }
  .env-table { width: 100%; border-collapse: collapse; font-family: ui-monospace, monospace; font-size: 12.5px; }
  .env-table th { position: sticky; top: 0; background: var(--surface-secondary, #1e293b); text-align: left; padding: 8px 14px; border-bottom: 1px solid #334155; }
  .env-table td { padding: 7px 14px; border-bottom: 1px solid #1e293b; }
  .key-cell { color: #93c5fd; font-weight: 600; }
  .secret-pill { margin-left: 6px; font-size: 10px; padding: 1px 5px; border-radius: 3px; background: rgba(244, 63, 94, 0.2); color: #fb7185; }
  .masked { color: #64748b; }
  .actions-cell { text-align: center; }
  .icon-btn { background: transparent; border: none; color: inherit; cursor: pointer; font-size: 13px; }
</style>
