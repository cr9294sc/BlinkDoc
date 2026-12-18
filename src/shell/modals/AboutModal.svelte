<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { t } from '$lib/i18n/index.svelte';

  interface Props {
    isVisible: boolean;
    onClose: () => void;
  }

  let { isVisible, onClose }: Props = $props();
</script>

{#if isVisible}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-backdrop" onclick={onClose}>
    <div class="modal-box glass-floating" onclick={(event) => event.stopPropagation()}>
      <div class="modal-header">
        <h2>{t('about_title')}</h2>
        <button class="ghost-btn" onclick={onClose} aria-label={t('tab_close')}>
          <X size={15} strokeWidth={1.85} />
        </button>
      </div>
      <div class="modal-body">
        <p class="about-desc">{t('about_desc')}</p>
        <div class="meta-card">
          <div><strong>{t('about_app_name')}</strong> BlinkDoc v0.1.0</div>
          <div><strong>{t('about_author')}</strong> cr9294sc</div>
          <div><strong>{t('about_license')}</strong> MIT License</div>
          <div><strong>{t('about_arch')}</strong> Tauri v2 &middot; Rust &middot; Svelte 5</div>
        </div>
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
    width: 390px;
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
    padding: 14px 16px 16px;
    font-size: 12.5px;
    line-height: 1.6;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .about-desc {
    margin: 0;
    color: var(--text-secondary);
  }

  .meta-card {
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--control-hover-bg);
    color: var(--text-secondary);
    font-size: 11.5px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .meta-card strong {
    color: var(--text-primary);
  }
</style>
