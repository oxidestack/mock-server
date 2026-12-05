import { onMount } from 'solid-js';
import { AppBar } from './shell/AppBar.tsx';
import { ShortcutsDialog } from './shell/ShortcutsDialog.tsx';
import { startShortcuts } from './shell/shortcuts.ts';
import { Toasts } from './shell/Toasts.tsx';
import { ViewHost } from './shell/ViewHost.tsx';

/** The app shell: the bar, the view area, the toasts and the dialogs mounted once. */
export function App() {
  onMount(() => {
    startShortcuts();
    performance.mark('shell-ready');
  });
  return (
    <>
      <AppBar />
      <main class="view-area">
        <ViewHost />
      </main>
      <Toasts />
      <ShortcutsDialog />
    </>
  );
}
