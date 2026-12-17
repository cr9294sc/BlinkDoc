<script lang="ts">
  import { onMount } from 'svelte';
  import JsonTreeNode from './JsonTreeNode.svelte';

  const AUTO_EXPAND_DEPTH_LIMIT = 2;

  interface Props {
    keyName: string | number;
    nodeValue: unknown;
    depth?: number;
    searchQuery?: string;
  }

  let { keyName = '', nodeValue = null, depth = 0, searchQuery = '' }: Props = $props();

  let isExpanded = $state(false);
  onMount(() => {
    isExpanded = depth < AUTO_EXPAND_DEPTH_LIMIT;
  });

  function getValueKind(candidate: unknown): string {
    if (candidate === null) return 'null';
    if (Array.isArray(candidate)) return 'array';
    return typeof candidate;
  }

  let valueKind = $derived(getValueKind(nodeValue));
  let isExpandable = $derived(valueKind === 'object' || valueKind === 'array');
  let childEntries = $derived.by((): Array<[string | number, unknown]> => {
    if (!isExpandable || nodeValue === null) return [];
    if (Array.isArray(nodeValue)) {
      return nodeValue.map((element, index) => [index, element]);
    }
    return Object.entries(nodeValue as Record<string, unknown>);
  });

  function doesEntryMatch(entryKey: string | number, entryValue: unknown, query: string): boolean {
    if (!query) return true;
    const lowerQuery = query.toLowerCase();
    if (String(entryKey).toLowerCase().includes(lowerQuery)) return true;
    if (typeof entryValue === 'string' || typeof entryValue === 'number' || typeof entryValue === 'boolean') {
      return String(entryValue).toLowerCase().includes(lowerQuery);
    }
    return false;
  }
</script>

<div class="tree-node" style="padding-left: {depth > 0 ? 16 : 0}px;">
  <button
    type="button"
    class="node-row"
    class:expandable={isExpandable}
    onclick={() => isExpandable && (isExpanded = !isExpanded)}
  >
    {#if isExpandable}
      <span class="toggle-icon">{isExpanded ? '▼' : '▶'}</span>
    {:else}
      <span class="spacer">&bull;</span>
    {/if}

    {#if keyName !== ''}
      <span class="key-label">"{keyName}":</span>
    {/if}

    {#if isExpandable}
      <span class="type-badge {valueKind}">{valueKind}[{childEntries.length}]</span>
      {#if !isExpanded}
        <span class="preview-summary">
          {valueKind === 'array' ? `[${childEntries.length}]` : `{${childEntries.length}}`}
        </span>
      {/if}
    {:else if valueKind === 'string'}
      <span class="type-badge string">str</span>
      <span class="val-string">"{String(nodeValue)}"</span>
    {:else if valueKind === 'number'}
      <span class="type-badge number">num</span>
      <span class="val-number">{String(nodeValue)}</span>
    {:else if valueKind === 'boolean'}
      <span class="type-badge boolean">bool</span>
      <span class="val-boolean">{String(nodeValue)}</span>
    {:else}
      <span class="type-badge null">null</span>
      <span class="val-null">null</span>
    {/if}
  </button>

  {#if isExpandable && isExpanded}
    <div>
      {#each childEntries as [childKey, childValue] (childKey)}
        {#if !searchQuery || doesEntryMatch(childKey, childValue, searchQuery)}
          <JsonTreeNode
            keyName={childKey}
            nodeValue={childValue}
            depth={depth + 1}
            {searchQuery}
          />
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .tree-node { user-select: text; }
  .node-row {
    display: flex; align-items: center; gap: 6px; padding: 2px 6px;
    border: none; background: transparent; color: inherit; font: inherit;
    font-size: 12px; border-radius: 4px; width: 100%; text-align: left;
  }
  .node-row.expandable { cursor: pointer; }
  .node-row.expandable:hover { background: var(--button-hover, rgba(255, 255, 255, 0.06)); }
  .toggle-icon, .spacer { width: 12px; text-align: center; font-size: 9px; color: #64748b; }
  .key-label { color: #93c5fd; font-weight: 500; }
  .type-badge { font-size: 10px; padding: 1px 5px; border-radius: 3px; font-weight: 600; }
  .type-badge.object { background: rgba(168, 85, 247, 0.15); color: #c084fc; }
  .type-badge.array { background: rgba(245, 158, 11, 0.15); color: #fbbf24; }
  .type-badge.string { background: rgba(16, 185, 129, 0.15); color: #34d399; }
  .type-badge.number { background: rgba(56, 189, 248, 0.15); color: #38bdf8; }
  .type-badge.boolean { background: rgba(244, 63, 94, 0.15); color: #fb7185; }
  .type-badge.null { background: rgba(100, 116, 139, 0.2); color: #94a3b8; }
  .preview-summary { color: #64748b; font-size: 11px; }
  .val-string { color: #34d399; word-break: break-word; }
  .val-number { color: #38bdf8; }
  .val-boolean { color: #fb7185; font-weight: 600; }
  .val-null { color: #94a3b8; font-style: italic; }
</style>
