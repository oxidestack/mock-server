// The log-pressure banner: the server's metrics (`GET /mockserver/metrics`, every 15 s while the view is shown; nothing
// when metrics are off) say whether its event log dropped events or evicted entries, by cause, with the setting that
// fixes each. A dismissal lasts until a count grows; a restarted server starts afresh.
import { createSignal, For, onCleanup, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { parsePrometheus } from '../../lib/prometheus.ts';
import { type Dismissed, droppedTotal, type Pressure, pressureLevel, readPressure, restarted } from '../../lib/pressure.ts';
import { call, poll } from '../../shell/api.ts';

const EVERY_MS = 15_000;
/** Dismissals per server, for the page's lifetime. */
const dismissals = new Map<string, Dismissed>();
const FIXES: Readonly<Record<string, string>> = { ring_full: 'ringBufferSize', in_flight_bytes: 'maxEventLogSizeInBytes' };

export function PressureBanner(props: { base: string }) {
  const [pressure, setPressure] = createSignal<Pressure | undefined>();
  const [dismissed, setDismissed] = createSignal<Dismissed | undefined>(dismissals.get(props.base));
  const stop = poll(async () => {
    const answer = await call(props.base, 'metrics');
    if (answer.status !== 200) {
      setPressure(undefined);
      return;
    }
    const next = readPressure(parsePrometheus(answer.text));
    const before = dismissed();
    if (before !== undefined && restarted(next, before)) {
      dismissals.delete(props.base);
      setDismissed(undefined);
    }
    setPressure(next);
  }, EVERY_MS);
  onCleanup(stop);
  const level = () => {
    const value = pressure();
    return value === undefined ? 'none' : pressureLevel(value, dismissed());
  };
  const dismiss = () => {
    const value = pressure();
    if (value === undefined) return;
    const counts = { dropped: droppedTotal(value), evicted: value.evicted };
    dismissals.set(props.base, counts);
    setDismissed(counts);
  };
  return (
    <Show when={level() !== 'none' && pressure()}>
      {(value) => (
        <div class={`banner live-banner ${level() === 'warning' ? 'banner-warn' : ''}`} role="status">
          <p>
            <strong>{level() === 'warning' ? t('live.pressure.dropped', { count: droppedTotal(value()) }) : t('live.pressure.evicted', { count: value().evicted })}</strong>
          </p>
          <ul>
            <For each={Object.entries(value().dropped).filter(([, n]) => n > 0)}>
              {([reason, n]) => (
                <li>
                  {t('live.pressure.cause', { cause: reason, count: n })}{' '}
                  <Show when={FIXES[reason]}>{(setting) => <span class="muted">{t('live.pressure.raise', { setting: setting() })}</span>}</Show>
                </li>
              )}
            </For>
            <Show when={value().evicted > 0}>
              <li>
                {t('live.pressure.evictedCause', { count: value().evicted, max: value().maxEntries ?? 0 })}{' '}
                <span class="muted">{t('live.pressure.raiseEvicted')}</span>
              </li>
            </Show>
          </ul>
          <div class="banner-actions">
            <button type="button" class="button" onClick={dismiss}>
              {t('live.pressure.dismiss')}
            </button>
          </div>
        </div>
      )}
    </Show>
  );
}
