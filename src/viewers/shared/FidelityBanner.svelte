<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';

  interface Props {
    onSaveCopy: () => void;
    isSaving?: boolean;
  }

  let { onSaveCopy = () => {}, isSaving = false }: Props = $props();
</script>

<div class="fidelity-banner">
  <span class="notice-text">⚠️ {t('fidelity_notice')}</span>
  <button class="copy-save-btn" disabled={isSaving} onclick={onSaveCopy}>
    💾 {t('save_copy')}
  </button>
</div>

<style>
  .fidelity-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 14px;
    background: rgba(245, 158, 11, 0.14);
    border-bottom: 1px solid rgba(245, 158, 11, 0.35);
    color: #fbbf24;
    font-size: 12px;
    flex-shrink: 0;
  }

  .notice-text {
    line-height: 1.4;
  }

  .copy-save-btn {
    background: #0284c7;
    color: #ffffff;
    border: none;
    border-radius: 5px;
    padding: 4px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .copy-save-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
</style>
