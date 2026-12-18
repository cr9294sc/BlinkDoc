<script lang="ts">
  import AlertCircle from '@lucide/svelte/icons/circle-exclamation-point';
  import Check from '@lucide/svelte/icons/check';
  import type { ToastNotification } from '$lib/state/toast.svelte';

  let { toasts }: { toasts: ToastNotification[] } = $props();
</script>

{#if toasts.length > 0}
  <div class="toast-stack">
    {#each toasts as toast (toast.id)}
      <div
        class="toast-card glass-floating"
        class:success={toast.variant === 'success'}
        class:error={toast.variant === 'error'}
      >
        <span class="toast-icon">
          {#if toast.variant === 'success'}
            <Check size={14} strokeWidth={2.2} />
          {:else}
            <AlertCircle size={14} strokeWidth={2} />
          {/if}
        </span>
        <span>{toast.message}</span>
      </div>
    {/each}
  </div>
{/if}

<style>
  .toast-stack {
    position: fixed;
    bottom: 34px;
    right: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    z-index: 600;
    pointer-events: none;
  }

  .toast-card {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    font-size: 12px;
    font-weight: 500;
    color: var(--text-primary);
  }

  .toast-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .toast-card.success .toast-icon {
    color: var(--success-color);
  }

  .toast-card.error .toast-icon {
    color: var(--danger-color);
  }
</style>
