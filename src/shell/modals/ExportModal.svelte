<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy';
  import Printer from '@lucide/svelte/icons/printer';
  import Save from '@lucide/svelte/icons/save';
  import X from '@lucide/svelte/icons/x';
  import { t } from '$lib/i18n/index.svelte';

  const CARD_ICON_SIZE_PX = 18;
  const CARD_ICON_STROKE = 1.75;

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
    <div class="modal-box glass-floating" onclick={(event) => event.stopPropagation()}>
      <div class="modal-header">
        <h2>{t('export_title')}</h2>
        <button class="ghost-btn" onclick={onClose} aria-label={t('tab_close')}>
          <X size={15} strokeWidth={1.85} />
        </button>
      </div>
      <div class="modal-body">
        <button class="export-card" onclick={() => { onExportPdf(); onClose(); }}>
          <span class="export-icon">
            <Printer size={CARD_ICON_SIZE_PX} strokeWidth={CARD_ICON_STROKE} />
          </span>
          <span class="export-copy">
            <strong>{t('export_pdf_title')}</strong>
            <small>{t('export_pdf_desc')}</small>
          </span>
        </button>
        <button class="export-card" onclick={() => { onCopyPlainText(); onClose(); }}>
          <span class="export-icon">
            <Copy size={CARD_ICON_SIZE_PX} strokeWidth={CARD_ICON_STROKE} />
          </span>
          <span class="export-copy">
            <strong>{t('export_text_copy_title')}</strong>
            <small>{t('export_text_copy_desc')}</small>
          </span>
        </button>
        <button class="export-card" onclick={() => { onSaveAsCopy(); onClose(); }}>
          <span class="export-icon">
            <Save size={CARD_ICON_SIZE_PX} strokeWidth={CARD_ICON_STROKE} />
          </span>
          <span class="export-copy">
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
    width: 440px;
    max-width: 92vw;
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
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .export-card {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    width: 100%;
    text-align: left;
    background: var(--canvas-bg);
    color: var(--text-primary);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: border-color 110ms ease, background-color 110ms ease;
  }

  .export-card:hover {
    border-color: var(--accent-color);
    background: var(--accent-soft);
  }

  .export-icon {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-sm);
    background: var(--control-hover-bg);
    color: var(--accent-color);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .export-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .export-copy strong {
    font-size: 12.5px;
    font-weight: 600;
  }

  .export-copy small {
    font-size: 11px;
    color: var(--text-secondary);
  }
</style>
