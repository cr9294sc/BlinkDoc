export interface ToastNotification {
  id: number;
  message: string;
  variant: 'success' | 'error';
}

const TOAST_DURATION_MS = 3200;

let toastSequence = 0;
let activeToasts = $state<ToastNotification[]>([]);

export function getToasts(): ToastNotification[] {
  return activeToasts;
}

export function showToast(message: string, variant: 'success' | 'error' = 'success'): void {
  const id = ++toastSequence;
  activeToasts.push({ id, message, variant });
  setTimeout(() => {
    dismissToast(id);
  }, TOAST_DURATION_MS);
}

export function dismissToast(toastId: number): void {
  const index = activeToasts.findIndex((entry) => entry.id === toastId);
  if (index !== -1) {
    activeToasts.splice(index, 1);
  }
}
