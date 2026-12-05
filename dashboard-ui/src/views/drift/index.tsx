// Drift: where forwarded responses departed from the stubs that match the same requests, newest first, read every
// 5 seconds while the view is shown. A filter narrows it to one expectation; Clear empties the server's store after a
// confirmation; an expectation still active opens in Mocks.
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Confirm } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { type Drift, driftPath, knownType, readDrifts } from '../../lib/drift.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json, poll } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { handToMocks } from '../../shell/handoff.ts';
import './drift.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const POLL_MS = 5_000;

type Load = { kind: 'loading' } | { kind: 'ok'; drifts: Drift[] } | { kind: 'unavailable' } | { kind: 'failed'; message: string };

function Value(props: { value: string | undefined }) {
  return (
    <Show when={props.value !== undefined} fallback={<span class="muted">{t('drift.none')}</span>}>
      <code class="drift-value">{props.value}</code>
    </Show>
  );
}

export default function DriftView() {
  const feed = useFeed();
  const [load, setLoad] = createSignal<Load>({ kind: 'loading' });
  const [filter, setFilter] = createSignal('');
  const [auto, setAuto] = createSignal(true);
  const [asking, setAsking] = createSignal(false);

  const refresh = async () => {
    const asked = filter();
    const answer = await call(feed.base, driftPath(asked));
    if (asked !== filter()) return; // a newer filter's answer is on its way
    if (answer.status === 404) {
      setLoad({ kind: 'unavailable' });
      return;
    }
    const drifts = answer.status === 200 ? readDrifts(json(answer)) : undefined;
    if (drifts === undefined) {
      setLoad({ kind: 'failed', message: answer.status === 0 ? t('drift.unreachable') : answer.text.trim() || `HTTP ${answer.status}` });
      return;
    }
    // One expectation's records come oldest first; the list always shows the newest first.
    setLoad({ kind: 'ok', drifts: [...drifts].sort((a, b) => b.epochTimeMs - a.epochTimeMs) });
  };
  let stop: (() => void) | undefined;
  const startPolling = () => {
    stop?.();
    stop = auto() ? poll(refresh, POLL_MS) : undefined;
    if (!auto()) void refresh();
  };
  startPolling();
  onCleanup(() => stop?.());

  let typing: number | undefined;
  const changeFilter = (value: string) => {
    setFilter(value);
    window.clearTimeout(typing);
    typing = window.setTimeout(() => void refresh(), 300);
  };
  onCleanup(() => window.clearTimeout(typing));

  const drifts = createMemo(() => {
    const state = load();
    return state.kind === 'ok' ? state.drifts : [];
  });

  const clear = async () => {
    const answer = await call(feed.base, 'drift/clear', { method: 'PUT' });
    if (answer.status === 200) toast(t('drift.cleared'), 'success');
    else toast(t('drift.clearFailed', { status: answer.status }), 'error');
    await refresh();
  };

  const edit = async (id: string) => {
    const answer = await call(feed.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT', body: JSON.stringify({ id }) });
    const found = json<Record<string, unknown>[]>(answer)?.[0];
    if (found === undefined) toast(t('drift.gone', { id }), 'error');
    else handToMocks({ expectation: found, kind: 'edit' });
  };

  return (
    <section class="page drift">
      <h1>{t('view.drift.title')}</h1>
      <div class="drift-head">
        <span class="chip" role="status">
          {t('drift.count', { count: drifts().length })}
        </span>
        <label class="field-inline drift-filter">
          <span>{t('drift.filter')}</span>
          <input type="search" value={filter()} placeholder={t('drift.filterHint')} onInput={(e) => changeFilter(e.currentTarget.value)} />
        </label>
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('drift.refresh')}
        </button>
        <label class="field-inline">
          <input
            type="checkbox"
            checked={auto()}
            onChange={(e) => {
              setAuto(e.currentTarget.checked);
              startPolling();
            }}
          />
          <span>{t('drift.auto')}</span>
        </label>
        <button type="button" class="button button-danger" disabled={drifts().length === 0} onClick={() => setAsking(true)}>
          {t('drift.clear')}
        </button>
      </div>
      <Confirm
        open={asking()}
        title={t('drift.clearTitle')}
        message={t('drift.clearConfirm', { count: drifts().length })}
        confirm={t('drift.clearAction')}
        danger
        onConfirm={() => void clear()}
        onClose={() => setAsking(false)}
      />
      <Show when={load().kind === 'unavailable'}>
        <div class="banner banner-warn" role="status">
          <p>{t('drift.unavailable')}</p>
        </div>
      </Show>
      <Show when={(() => { const state = load(); return state.kind === 'failed' ? state.message : undefined; })()}>
        {(message) => (
          <div class="banner banner-bad" role="alert">
            <p>{t('drift.failed')}</p>
            <pre>{message()}</pre>
            <div class="banner-actions">
              <button type="button" class="button" onClick={() => void refresh()}>
                {t('drift.retry')}
              </button>
            </div>
          </div>
        )}
      </Show>
      <Show when={load().kind === 'ok' && drifts().length === 0}>
        <div class="panel-empty">
          <p>{filter().trim() === '' ? t('drift.empty') : t('drift.emptyFiltered', { id: filter().trim() })}</p>
        </div>
      </Show>
      <Show when={drifts().length > 0}>
        <div class="drift-scroll">
          <table class="table drift-table">
            <thead>
              <tr>
                <th scope="col">{t('drift.col.expectation')}</th>
                <th scope="col">{t('drift.col.type')}</th>
                <th scope="col">{t('drift.col.field')}</th>
                <th scope="col">{t('drift.col.expected')}</th>
                <th scope="col">{t('drift.col.actual')}</th>
                <th scope="col">{t('drift.col.confidence')}</th>
                <th scope="col">{t('drift.col.severity')}</th>
                <th scope="col">{t('drift.col.time')}</th>
              </tr>
            </thead>
            <tbody>
              <For each={drifts()}>
                {(drift) => (
                  <tr>
                    <td>
                      <button type="button" class="link-button" title={t('drift.edit')} onClick={() => void edit(drift.expectationId)}>
                        <code>{drift.expectationId}</code>
                      </button>
                    </td>
                    <td>{knownType(drift.type) === undefined ? drift.type : t(`drift.type.${drift.type}`)}</td>
                    <td>
                      <code>{drift.field}</code>
                    </td>
                    <td>
                      <Value value={drift.expected} />
                    </td>
                    <td>
                      <Value value={drift.actual} />
                    </td>
                    <td>{t('drift.confidence', { value: Math.round(drift.confidence * 100) })}</td>
                    <td>
                      <span
                        class={`chip drift-severity drift-${drift.severity.toLowerCase()}`}
                        title={drift.explanation ?? (drift.semantic ? undefined : t('drift.structural'))}
                      >
                        {t(`drift.severity.${drift.severity}`)}
                      </span>
                      <Show when={drift.explanation}>{(why) => <p class="drift-why">{why()}</p>}</Show>
                    </td>
                    <td>{t('drift.time', { time: new Date(drift.epochTimeMs) })}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </section>
  );
}
