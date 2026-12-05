import { For } from 'solid-js';
import { t } from '../i18n/index.ts';
import { Dialog } from '../kit/Dialog.tsx';
import { LanguagePicker } from './LanguagePicker.tsx';
import { setShortcutsOpen, shortcutsOpen } from './shortcuts.ts';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? '⌘' : 'Ctrl';

const ROWS: readonly { keys: readonly string[]; label: string }[] = [
  { keys: ['?'], label: 'shell.shortcuts.help' },
  { keys: [MOD, 'K'], label: 'shell.shortcuts.search' },
  { keys: [MOD, 'Shift', 'L'], label: 'shell.shortcuts.clearLogs' },
  { keys: [MOD, 'Shift', 'F'], label: 'shell.shortcuts.filters' },
];

/** The list of keyboard shortcuts, and the language picker. */
export function ShortcutsDialog() {
  return (
    <Dialog open={shortcutsOpen()} onClose={() => setShortcutsOpen(false)} title={t('shell.shortcuts.title')}>
      <table class="shortcuts">
        <tbody>
          <For each={ROWS}>
            {(row) => (
              <tr>
                <td>
                  <For each={row.keys}>{(key) => <kbd>{key}</kbd>}</For>
                </td>
                <td>{t(row.label)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <p class="muted">{t('shell.shortcuts.note')}</p>
      <label class="field-inline">
        <span>{t('shell.language.label')}</span>
        <LanguagePicker />
      </label>
    </Dialog>
  );
}
