<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';

  interface Props {
    isVisible: boolean;
    onClose: () => void;
    onExportPdf: () => void;
    onCopyPlainText: () => void;
    onSaveAsCopy: () => void;
  }

  let { isVisible, onClose, onExportPdf, onCopyPlainText, onSaveAsCopy }: Props = $props();
</script>

{#if isVisible}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-backdrop" onclick={onClose}>
    <div class="modal-box" onclick={(event) => event.stopPropagation()}>
      <div class="modal-header">
        <h2>{t('export_title')}</h2>
        <button class="modal-close" onclick={onClose}>&times;</button>
      </div>
      <div class="modal-body">
        <button class="export-card" onclick={() => { onExportPdf(); onClose(); }}>
          <span class="export-icon">📄</span>
          <span>
            <strong>{t('export_pdf_title')}</strong>
            <small>{t('export_pdf_desc')}</small>
          </span>
        </button>
        <button class="export-card" onclick={() => { onCopyPlainText(); onClose(); }}>
          <span class="export-icon">📋</span>
          <span>
            <strong>{t('export_text_copy_title')}</strong>
            <small>{t('export_text_copy_desc')}</small>
          </span>
        </button>
        <button class="export-card" onclick={() => { onSaveAsCopy(); onClose(); }}>
          <span class="export-icon">💾</span>
          <span>
            <strong>{t('export_save_copy_title')}</strong>
            <small>{t('export_save_copy_desc')}</small>
          </span>
        </button>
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
    width: 440px; max-width: 92vw; background: var(--surface-secondary, #1e293b);
    color: var(--text-color, #f8fafc); border: 1px solid var(--border-color, #334155);
    border-radius: 10px; overflow: hidden; box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
  }
  .modal-header {
    display: flex; align-items: center; justify-content: space-between;
    padding: 12px 16px; border-bottom: 1px solid var(--border-color, #334155);
  }
  .modal-header h2 { margin: 0; font-size: 14px; }
  .modal-close { background: transparent; border: none; color: inherit; font-size: 18px; cursor: pointer; }
  .modal-body { padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .export-card {
    display: flex; align-items: center; gap: 12px; padding: 12px; width: 100%; text-align: left;
    background: var(--bg-color, #0f172a); color: inherit; border: 1px solid var(--border-color, #334155);
    border-radius: 8px; cursor: pointer;
  }
  .export-card:hover { border-color: #38bdf8; }
  .export-icon { font-size: 20px; }
  .export-card span { display: flex; flex-direction: column; gap: 2px; }
  .export-card strong { font-size: 13px; }
  .export-card small { font-size: 11px; color: #94a3b8; }
</style>
