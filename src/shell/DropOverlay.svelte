<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';

  let { isVisible = false }: { isVisible: boolean } = $props();
</script>

{#if isVisible}
  <div class="drop-banner">
    <span>📂 {t('drop_prompt')}</span>
  </div>
{/if}

<style>
  .drop-banner {
    position: fixed;
    top: 42px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 500;
    background: #0284c7;
    color: #ffffff;
    font-size: 13px;
    font-weight: 600;
    padding: 6px 18px;
    border-radius: 20px;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
    pointer-events: none;
  }
</style>
