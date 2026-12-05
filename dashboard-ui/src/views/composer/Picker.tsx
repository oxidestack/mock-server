// The existing mocks: every active expectation the live feed carries, searched by path or id. When the server holds
// more than the feed's window, the search asks the server itself (300 ms after the last keystroke): by path for a
// search that starts with `/`, else by id.
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import type { Row } from '../../lib/frame.ts';
import { type ExpectationFacts, expectationFacts } from '../../lib/rows.ts';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';

/** What a row says the expectation does: the status, where it forwards, or the action's name. */
export function actionSummary(facts: ExpectationFacts): string {
  const action = facts.value[facts.action];
  const record = typeof action === 'object' && action !== null ? (action as Record<string, unknown>) : {};
  if (facts.action === 'httpResponse') return String(record.statusCode ?? 200);
  if (facts.action === 'httpForward') return `→ ${String(record.host ?? '')}:${String(record.port ?? '')}`;
  if (facts.action === 'dnsResponse') {
    const answers = Array.isArray(record.answerRecords) ? record.answerRecords : [];
    const first = answers[0] as Record<string, unknown> | undefined;
    return first === undefined ? String(record.responseCode ?? '') : `→ ${String(first.value ?? '')}`;
  }
  return facts.action;
}

function facts(rows: readonly unknown[]): ExpectationFacts[] {
  return rows.map((row) => expectationFacts(row as Row)).filter((e): e is ExpectationFacts => e !== undefined);
}

export function Picker(props: { editing: string | undefined; onPick: (facts: ExpectationFacts) => void; onNew: () => void }) {
  const feed = useFeed();
  const [query, setQuery] = createSignal('');
  const [remote, setRemote] = createSignal<ExpectationFacts[] | undefined>();
  const [searching, setSearching] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const windowed = createMemo(() => facts(feed.data().activeExpectations));
  const total = () => Math.max(feed.data().activeExpectationsTotal, windowed().length);
  const truncated = () => total() > windowed().length;

  let timer: number | undefined;
  let asked = 0;
  createEffect(
    on([query, truncated], ([q, cut]) => {
      window.clearTimeout(timer);
      setRemote(undefined);
      setFailed(false);
      if (!cut || q.trim() === '') return;
      setSearching(true);
      const ask = ++asked;
      timer = window.setTimeout(async () => {
        const text = q.trim();
        const matcher = text.startsWith('/') ? { path: text } : { id: text };
        const answer = await call(feed.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT', body: JSON.stringify(matcher) });
        if (ask !== asked) return; // a later search took over
        setSearching(false);
        const found = json<unknown[]>(answer);
        if (answer.status !== 200 || !Array.isArray(found)) setFailed(true);
        else setRemote(facts(found.map((value, i) => ({ key: `remote-${i}`, value }))));
      }, 300);
    }),
  );
  onCleanup(() => window.clearTimeout(timer));

  const shown = createMemo(() => {
    const server = remote();
    if (server !== undefined) return server;
    const q = query().trim().toLowerCase();
    if (q === '') return windowed();
    return windowed().filter((e) => e.path.toLowerCase().includes(q) || e.id.toLowerCase().includes(q));
  });

  return (
    <aside class="picker" aria-label={t('mocks.picker.title')}>
      <header class="picker-head">
        <h2>{t('mocks.picker.title')}</h2>
        <span class="chip">{total()}</span>
        <button type="button" class="button" onClick={() => props.onNew()}>
          {t('mocks.new')}
        </button>
      </header>
      <input type="search" class="panel-search" aria-label={t('mocks.picker.search')} placeholder={t('mocks.picker.searchPlaceholder')} value={query()} onInput={(e) => setQuery(e.currentTarget.value)} />
      <Show when={truncated()}>
        <p class="muted">{t('mocks.picker.window', { shown: windowed().length, total: total() })}</p>
      </Show>
      <Show when={searching()}>
        <p class="muted">{t('mocks.picker.searching')}</p>
      </Show>
      <Show when={failed()}>
        <p role="alert">{t('mocks.picker.failed')}</p>
      </Show>
      <Show
        when={shown().length > 0}
        fallback={<p class="muted">{windowed().length === 0 && query() === '' ? t('mocks.picker.empty') : t('mocks.picker.noMatch')}</p>}
      >
        <ul class="picker-list">
          <For each={shown()}>
            {(e) => (
              <li>
                <button type="button" class="row-button" aria-current={props.editing === e.id ? 'true' : undefined} onClick={() => props.onPick(e)}>
                  <span class="muted id">{e.id.slice(0, 8)}</span>
                  <span class="method">{e.method || t('mocks.anyMethod')}</span>
                  <span class="path">{e.path}</span>
                  <span class="action">{actionSummary(e)}</span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </aside>
  );
}
