<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { t } from '$lib/i18n/index.svelte';
  import type { ViewerProps } from '$lib/types/viewer';
  import JsonTreeNode from './JsonTreeNode.svelte';

  let { tab, onRegisterHandle }: ViewerProps = $props();

  let searchQuery = $state('');
  let parsedTree = $state<unknown>(null);
  let parseError = $state<string | null>(null);
  let searchInputEl = $state<HTMLInputElement | null>(null);

  let isYaml = $derived(tab.extension === 'yaml' || tab.extension === 'yml');

  async function parseStructuredText(source: string, useYaml: boolean): Promise<void> {
    parseError = null;
    if (!source.trim()) {
      parsedTree = null;
      return;
    }
    try {
      if (useYaml) {
        const YAML = await import('yaml');
        parsedTree = YAML.parse(source);
      } else {
        parsedTree = JSON.parse(source);
      }
    } catch (reason) {
      parsedTree = null;
      parseError = `${useYaml ? 'YAML' : 'JSON'}: ${(reason as Error).message}`;
    }
  }

  $effect(() => {
    const content = tab.content;
    const yamlFlag = isYaml;
    untrack(() => parseStructuredText(content, yamlFlag));
  });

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

<div class="json-tree-root">
  <div class="tree-toolbar">
    <div class="toolbar-left">
      <span class="toolbar-title">{isYaml ? 'YAML' : 'JSON'} {t('viewer_json_tree')}</span>
      {#if parseError}
        <span class="badge error">Invalid</span>
      {:else if parsedTree !== null}
        <span class="badge">Valid</span>
      {/if}
    </div>
    <input
      bind:this={searchInputEl}
      type="text"
      bind:value={searchQuery}
      placeholder={t('search_ph')}
      class="search-input"
    />
  </div>

  <div class="tree-scroll">
    {#if parseError}
      <div class="error-box">⚠️ {parseError}</div>
      <pre class="raw-fallback">{tab.content}</pre>
    {:else if parsedTree === null}
      <div class="empty-note">{t('empty_doc')}</div>
    {:else if typeof parsedTree === 'object'}
      {#if Array.isArray(parsedTree)}
        {#each parsedTree as element, idx (idx)}
          <JsonTreeNode keyName={idx} nodeValue={element} depth={0} {searchQuery} />
        {/each}
      {:else}
        {#each Object.entries(parsedTree as Record<string, unknown>) as [entryKey, entryVal] (entryKey)}
          <JsonTreeNode keyName={entryKey} nodeValue={entryVal} depth={0} {searchQuery} />
        {/each}
      {/if}
    {:else}
      <JsonTreeNode keyName="value" nodeValue={parsedTree} depth={0} {searchQuery} />
    {/if}
  </div>
</div>

<style>
  .json-tree-root {
    display: flex; flex-direction: column; width: 100%; height: 100%;
    background: var(--bg-color, #0f172a); color: var(--text-color, #f8fafc);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
  .tree-toolbar {
    display: flex; align-items: center; justify-content: space-between;
    padding: 7px 14px; background: var(--surface-secondary, #1e293b);
    border-bottom: 1px solid var(--border-color, #334155); flex-shrink: 0;
  }
  .toolbar-left { display: flex; align-items: center; gap: 8px; }
  .toolbar-title { font-size: 12px; font-weight: 600; color: #38bdf8; }
  .badge { font-size: 10px; padding: 2px 7px; border-radius: 10px; background: rgba(16, 185, 129, 0.2); color: #34d399; }
  .badge.error { background: rgba(239, 68, 68, 0.2); color: #f87171; }
  .search-input {
    width: 190px; background: var(--bg-color, #0f172a); color: var(--text-color, #f8fafc);
    border: 1px solid var(--border-color, #475569); border-radius: 5px;
    padding: 4px 10px; font-size: 12px; outline: none;
  }
  .tree-scroll { flex: 1; overflow: auto; padding: 14px; }
  .error-box { color: #f87171; font-size: 12px; margin-bottom: 10px; }
  .raw-fallback { font-size: 12px; color: #94a3b8; white-space: pre-wrap; }
  .empty-note { text-align: center; color: #64748b; margin-top: 48px; }
</style>
