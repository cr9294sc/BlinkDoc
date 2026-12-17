<script lang="ts">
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
    <div class="modal-box" onclick={(event) => event.stopPropagation()}>
      <div class="modal-header">
        <h2>{t('about_title')}</h2>
        <button class="modal-close" onclick={onClose}>&times;</button>
      </div>
      <div class="modal-body">
        <p><strong>{t('about_app_name')}</strong> BlinkDoc v0.1.0</p>
        <p><strong>{t('about_author')}</strong> cr9294sc</p>
        <p><strong>{t('about_license')}</strong> MIT License</p>
        <p><strong>{t('about_arch')}</strong> Tauri v2 + Rust + Svelte 5</p>
        <hr />
        <p class="about-desc">{t('about_desc')}</p>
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
    width: 420px; max-width: 92vw; background: var(--surface-secondary, #1e293b);
    color: var(--text-color, #f8fafc); border: 1px solid var(--border-color, #334155);
    border-radius: 10px; overflow: hidden;
  }
  .modal-header {
    display: flex; align-items: center; justify-content: space-between;
    padding: 12px 16px; border-bottom: 1px solid var(--border-color, #334155);
  }
  .modal-header h2 { margin: 0; font-size: 14px; }
  .modal-close { background: transparent; border: none; color: inherit; font-size: 18px; cursor: pointer; }
  .modal-body { padding: 16px; font-size: 13px; line-height: 1.6; }
  .modal-body p { margin: 6px 0; }
  .modal-body hr { border: none; border-top: 1px solid var(--border-color, #334155); margin: 12px 0; }
  .about-desc { color: #94a3b8; }
</style>
