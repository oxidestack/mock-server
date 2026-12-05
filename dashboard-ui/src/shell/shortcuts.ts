// The keyboard shortcuts. `?` opens their list; Ctrl or Cmd with K searches the log messages (on the live view),
// with Shift and L asks to clear the logs, with Shift and F shows or hides the request filters. A shortcut with a
// modifier does nothing while the focus is in a field; `?` neither, as it is typed there.
import { createSignal } from 'solid-js';
import { navigate } from './router.ts';
import { emit } from './store.ts';

const [shortcutsOpen, setShortcutsOpen] = createSignal(false);
export { setShortcutsOpen, shortcutsOpen };

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function startShortcuts(): void {
  window.addEventListener('keydown', (event) => {
    if (typing(event.target) || event.altKey) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (!mod && event.key === '?') {
      event.preventDefault();
      setShortcutsOpen(true);
    } else if (mod && !event.shiftKey && key === 'k') {
      event.preventDefault();
      navigate('dashboard');
      // after the live view has mounted
      requestAnimationFrame(() => emit('focus-log-search'));
    } else if (mod && event.shiftKey && key === 'l') {
      event.preventDefault();
      emit('clear-logs');
    } else if (mod && event.shiftKey && key === 'f') {
      event.preventDefault();
      emit('toggle-filters');
    }
  });
}
