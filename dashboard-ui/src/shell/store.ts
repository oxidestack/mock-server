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
