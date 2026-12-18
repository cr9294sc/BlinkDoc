<script lang="ts">
  import X from '@lucide/svelte/icons/x';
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
    <div class="modal-box glass-floating" onclick={(event) => event.stopPropagation()}>
      <div class="modal-header">
        <h2>{t('recent_title')}</h2>
        <button class="ghost-btn" onclick={onClose} aria-label={t('tab_close')}>
          <X size={15} strokeWidth={1.85} />
        </button>
      </div>
      <div class="modal-body">
        {#if recentDocuments.length === 0}
          <p class="empty-state">{t('recent_empty')}</p>
        {:else}
          {#each recentDocuments as doc (doc.filePath)}
            <button
              class="recent-entry"
              onclick={() => {
                onOpenDocument(doc.filePath);
                onClose();
              }}
            >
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
    position: fixed;
    inset: 0;
    z-index: 300;
    background: rgba(0, 0, 0, 0.34);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }

  .modal-box {
    width: 480px;
    max-width: 92vw;
    max-height: 75vh;
    display: flex;
    flex-direction: column;
    color: var(--text-primary);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px 10px 16px;
    border-bottom: 1px solid var(--border-subtle);
  }

  .modal-header h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }

  .modal-body {
    padding: 10px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .empty-state {
    text-align: center;
    color: var(--text-muted);
    font-size: 12.5px;
    padding: 24px 0;
    margin: 0;
  }

  .recent-entry {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: left;
    width: 100%;
    padding: 8px 10px;
    background: var(--canvas-bg);
    color: var(--text-primary);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: border-color 110ms ease, background-color 110ms ease;
  }

  .recent-entry:hover {
    border-color: var(--accent-color);
    background: var(--accent-soft);
  }

  .recent-entry strong {
    font-size: 12.5px;
  }

  .recent-entry small {
    font-size: 11px;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
