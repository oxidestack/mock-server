// The server clock: the time the mocks see (templates, TTLs, delays), live or frozen. Freeze it now, move a frozen
// clock on by an amount, or return to the real time. Read every second while the dialog is open.
import { createSignal, For, onCleanup, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json, poll } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const UNITS = { ms: 1, s: 1_000, min: 60_000, h: 3_600_000 } as const;
type Unit = keyof typeof UNITS;

interface Clock {
  currentInstant: string;
  frozen: boolean;
}

export default function ClockDialog(props: ToolProps) {
  const [clock, setClock] = createSignal<Clock | undefined>();
  const [amount, setAmount] = createSignal('1');
  const [unit, setUnit] = createSignal<Unit>('min');
  const read = async () => {
    const value = json<Partial<Clock>>(await call(props.base, 'clock'));
    if (typeof value?.currentInstant === 'string') setClock({ currentInstant: value.currentInstant, frozen: value.frozen === true });
  };
  onCleanup(poll(read, 1_000));

  const act = async (body: Record<string, unknown>, done: string) => {
    const answer = await call(props.base, 'clock', { method: 'PUT', body: JSON.stringify(body) });
    if (answer.status === 200) toast(done, 'success');
    else toast(json<{ error?: string }>(answer)?.error ?? t('clock.failed'), 'error');
    await read();
  };
  const millis = () => {
    const n = Number(amount());
    return Number.isFinite(n) && n > 0 ? Math.round(n * UNITS[unit()]) : undefined;
  };

  return (
    <Dialog open title={t('clock.title')} onClose={props.onClose}>
      <Show when={clock()} fallback={<p class="muted">{t('clock.reading')}</p>}>
        {(c) => (
          <div class="mock-form">
            <p>
              <span class="chip">{c().frozen ? t('clock.frozen') : t('clock.live')}</span>
            </p>
            <p aria-label={t('clock.now')}>
              <code>{c().currentInstant}</code>
            </p>
            <p class="muted">{t('clock.about')}</p>
            <div class="filter-row">
              <button type="button" class="button" disabled={c().frozen} onClick={() => void act({ action: 'freeze' }, t('clock.frozenNow'))}>
                {t('clock.freeze')}
              </button>
              <button type="button" class="button" disabled={!c().frozen} onClick={() => void act({ action: 'reset' }, t('clock.liveNow'))}>
                {t('clock.reset')}
              </button>
            </div>
            <form
              class="filter-row"
              aria-label={t('clock.advance')}
              onSubmit={(e) => {
                e.preventDefault();
                const ms = millis();
                if (ms !== undefined) void act({ action: 'advance', durationMillis: ms }, t('clock.advanced'));
              }}
            >
              <label class="field">
                <span>{t('clock.amount')}</span>
                <input inputMode="decimal" value={amount()} disabled={!c().frozen} onInput={(e) => setAmount(e.currentTarget.value)} />
              </label>
              <label class="field">
                <span>{t('clock.unit')}</span>
                <select value={unit()} disabled={!c().frozen} onChange={(e) => setUnit(e.currentTarget.value as Unit)}>
                  <For each={Object.keys(UNITS) as Unit[]}>{(u) => <option value={u}>{t(`clock.unit.${u}`)}</option>}</For>
                </select>
              </label>
              <button type="submit" class="button button-primary" disabled={!c().frozen || millis() === undefined}>
                {t('clock.advance')}
              </button>
            </form>
            <Show when={!c().frozen}>
              <p class="muted">{t('clock.advanceHint')}</p>
            </Show>
          </div>
        )}
      </Show>
    </Dialog>
  );
}
