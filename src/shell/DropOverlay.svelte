<script lang="ts">
  import FolderInput from '@lucide/svelte/icons/folder-input';
  import { t } from '$lib/i18n/index.svelte';

  let { isVisible = false }: { isVisible: boolean } = $props();
</script>

{#if isVisible}
  <div class="drop-banner glass-floating">
    <FolderInput size={15} strokeWidth={1.85} />
    <span>{t('drop_prompt')}</span>
  </div>
{/if}

<style>
  .drop-banner {
    position: fixed;
    top: 44px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 500;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    background: var(--accent-color);
    color: var(--on-accent-text);
    font-size: 12.5px;
    font-weight: 600;
    padding: 6px 16px;
    border-radius: 999px;
    box-shadow: 0 10px 28px rgba(37, 99, 235, 0.35);
    pointer-events: none;
  }
</style>
