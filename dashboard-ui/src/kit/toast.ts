// Toasts: short notices at the bottom of the page that hide by themselves after 4 s. At most five are shown.
import { createSignal } from 'solid-js';

export type ToastTone = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
}

const SHOWN_FOR_MS = 4000;
const MAX_TOASTS = 5;

const [toasts, setToasts] = createSignal<readonly Toast[]>([]);
let next = 1;

export { toasts };

export function dismissToast(id: number): void {
  setToasts((list) => list.filter((toast) => toast.id !== id));
}

/** Shows `text` (already translated) for 4 s. */
export function toast(text: string, tone: ToastTone = 'info'): void {
  const id = next++;
  setToasts((list) => [...list.slice(-(MAX_TOASTS - 1)), { id, text, tone }]);
  setTimeout(() => dismissToast(id), SHOWN_FOR_MS);
}
