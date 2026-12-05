// The browser storage the shell reads and writes, with every refusal swallowed (src/lib/storage.ts).
import { safe } from '../lib/storage.ts';

export const local = safe(() => localStorage);
export const session = safe(() => sessionStorage);

/** Shell-wide events views listen to: the keyboard shortcuts and the app bar's actions. */
export type ShellEvent = 'focus-log-search' | 'toggle-filters' | 'clear-logs';
export const shellEvents = new EventTarget();

export function emit(event: ShellEvent): void {
  shellEvents.dispatchEvent(new Event(event));
}

let searchRequested = false;

/**
 * Asks the live view to focus its log search. The view may still be loading, so the request waits until the view takes
 * it, on mount or on the event.
 */
export function requestLogSearch(): void {
  searchRequested = true;
  emit('focus-log-search');
}

/** True once per request: the caller focuses the search. */
export function takeLogSearchRequest(): boolean {
  const requested = searchRequested;
  searchRequested = false;
  return requested;
}
