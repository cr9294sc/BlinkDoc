<script lang="ts">
  import type { ToastNotification } from '$lib/state/toast.svelte';

  let { toasts }: { toasts: ToastNotification[] } = $props();
</script>

{#if toasts.length > 0}
  <div class="toast-stack">
    {#each toasts as toast (toast.id)}
      <div
        class="toast-card"
        class:success={toast.variant === 'success'}
        class:error={toast.variant === 'error'}
      >
        <span>{toast.variant === 'success' ? '✓' : '✕'}</span>
        <span>{toast.message}</span>
      </div>
    {/each}
  </div>
{/if}

<style>
  .toast-stack {
    position: fixed;
    bottom: 34px;
    right: 18px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    z-index: 600;
    pointer-events: none;
  }

  .toast-card {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 500;
    color: #ffffff;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
  }

  .toast-card.success {
    background: #10b981;
  }

  .toast-card.error {
    background: #ef4444;
  }
</style>
