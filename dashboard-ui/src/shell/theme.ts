// The theme: dark by default, light, or the system's (`prefers-color-scheme`), kept under `mockserver-theme`.
import { createRoot, createSignal } from 'solid-js';
import { KEYS, readTheme, type ThemeChoice } from '../lib/storage.ts';
import { local } from './store.ts';

const [theme, setThemeSignal] = createSignal<ThemeChoice>(readTheme(local.getItem(KEYS.theme)));
export { theme };

const light = window.matchMedia('(prefers-color-scheme: light)');

function apply(): void {
  const choice = theme();
  document.documentElement.dataset.theme = choice === 'system' ? (light.matches ? 'light' : 'dark') : choice;
}

export function setTheme(choice: ThemeChoice): void {
  setThemeSignal(choice);
  local.setItem(KEYS.theme, choice);
  apply();
}

createRoot(() => {
  apply();
  light.addEventListener('change', apply);
  // Another tab's choice applies here too.
  window.addEventListener('storage', (event) => {
    if (event.key !== KEYS.theme) return;
    setThemeSignal(readTheme(event.newValue));
    apply();
  });
});
