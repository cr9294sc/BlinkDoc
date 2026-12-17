<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import type { RecentDocument } from '$lib/types/document';

  interface Props {
    isVisible: boolean;
    recentDocuments: RecentDocument[];
    onClose: () => void;
    onOpenDocument: (filePath: string) => void;
  }

  let { isVisible, recentDocuments, onClose, onOpenDocument }: Props = $props();
</script>

{#if isVisible}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-backdrop" onclick={onClose}>
    <div class="modal-box" onclick={(event) => event.stopPropagation()}>
      <div class="modal-header">
        <h2>{t('recent_title')}</h2>
        <button class="modal-close" onclick={onClose}>&times;</button>
      </div>
      <div class="modal-body">
        {#if recentDocuments.length === 0}
          <p class="empty-state">{t('recent_empty')}</p>
        {:else}
          {#each recentDocuments as doc (doc.filePath)}
            <button class="recent-entry" onclick={() => { onOpenDocument(doc.filePath); onClose(); }}>
              <strong>{doc.fileName}</strong>
              <small>{doc.filePath}</small>
            </button>
          {/each}
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed; inset: 0; z-index: 300;
    background: rgba(0, 0, 0, 0.55); display: flex; align-items: center; justify-content: center;
  }
  .modal-box {
    width: 480px; max-width: 92vw; max-height: 75vh; display: flex; flex-direction: column;
    background: var(--surface-secondary, #1e293b); color: var(--text-color, #f8fafc);
    border: 1px solid var(--border-color, #334155); border-radius: 10px; overflow: hidden;
  }
  .modal-header {
    display: flex; align-items: center; justify-content: space-between;
    padding: 12px 16px; border-bottom: 1px solid var(--border-color, #334155);
  }
  .modal-header h2 { margin: 0; font-size: 14px; }
  .modal-close { background: transparent; border: none; color: inherit; font-size: 18px; cursor: pointer; }
  .modal-body { padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
  .empty-state { text-align: center; color: #94a3b8; font-size: 13px; padding: 24px 0; }
  .recent-entry {
    display: flex; flex-direction: column; gap: 2px; text-align: left; width: 100%;
    padding: 8px 10px; background: var(--bg-color, #0f172a); color: inherit;
    border: 1px solid var(--border-color, #334155); border-radius: 6px; cursor: pointer;
  }
  .recent-entry:hover { border-color: #38bdf8; }
  .recent-entry strong { font-size: 12.5px; }
  .recent-entry small { font-size: 11px; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
