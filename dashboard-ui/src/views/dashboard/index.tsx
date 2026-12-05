// The live view: log messages, active expectations, received and proxied requests as the server's live feed brings
// them, in a 2 x 2 grid with splitters (one column on narrow windows), each panel with its own search and, for the log
// and the requests, its own follow; the request filter above them; why a request did not match.
import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import { reconcile, type Row } from '../../lib/frame.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import {
  type ExpectationFacts,
  expectationFacts,
  isForwarded,
  isUnmatched,
  type LogEntry,
  type LogRow,
  logRow,
  logText,
  type RequestFacts,
  requestFacts,
} from '../../lib/rows.ts';
import { KEYS, readSplit } from '../../lib/storage.ts';
import { describeTarget } from '../../lib/target.ts';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { local, shellEvents, takeLogSearchRequest } from '../../shell/store.ts';
import { activeTarget } from '../../shell/target.ts';
import { active, setSearch } from '../../shell/workspaces.ts';
import { FilterBar } from './FilterBar.tsx';
import { MismatchDialog } from './Mismatch.tsx';
import { Panel } from './Panel.tsx';
import { PressureBanner } from './Pressure.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

function pretty(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

function copy(text: string): void {
  void navigator.clipboard.writeText(text).then(
    () => toast(t('live.copied'), 'success'),
    () => toast(t('live.copyFailed'), 'error'),
  );
}

/** A panel's held rows: reconciled by key with the previous ones, holding what the window dropped while paused. */
function held<T>(source: () => readonly Row[], hold: () => boolean, read: (row: Row) => T | undefined) {
  let previous: Row[] = [];
  const cache = new WeakMap<Row, T | undefined>();
  return createMemo(() => {
    previous = reconcile(previous, source(), { hold: hold() });
    const out: T[] = [];
    // console order: oldest first, newest at the bottom
    for (let i = previous.length - 1; i >= 0; i--) {
      const row = previous[i]!;
      if (!cache.has(row)) cache.set(row, read(row));
      const facts = cache.get(row);
      if (facts !== undefined) out.push(facts);
    }
    return out;
  });
}

function Entry(props: { entry: LogEntry }) {
  return (
    <div class="log-entry">
      <div class="log-entry-head">
        <span class="time">{props.entry.time}</span> <span class="type">{props.entry.type}</span>
      </div>
      <For each={props.entry.parts}>
        {(part) => (
          <Show
            when={part.because}
            fallback={
              <Show when={part.json} fallback={<p class="part-text">{pretty(part.value)}</p>}>
                <pre class="part-json">{pretty(part.value)}</pre>
              </Show>
            }
          >
            <details class="because" open>
              <summary>{t('live.because')}</summary>
              <pre>{(Array.isArray(part.value) ? part.value : [part.value]).map(String).join('\n').trim()}</pre>
            </details>
          </Show>
        )}
      </For>
    </div>
  );
}

function Splitter(props: { axis: 'col' | 'row'; value: () => number; set: (n: number) => void; label: string }) {
  let start = 0;
  let size = 1;
  let origin = 0;
  const move = (event: PointerEvent) => {
    const delta = ((props.axis === 'col' ? event.clientX : event.clientY) - start) / size * 100;
    props.set(Math.min(85, Math.max(15, origin + delta)));
  };
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
  };
  onCleanup(stop);
  return (
    <div
      class={`splitter splitter-${props.axis}`}
      role="separator"
      tabindex="0"
      aria-label={props.label}
      aria-orientation={props.axis === 'col' ? 'vertical' : 'horizontal'}
      aria-valuemin="15"
      aria-valuemax="85"
      aria-valuenow={Math.round(props.value())}
      onPointerDown={(event) => {
        const grid = (event.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
        start = props.axis === 'col' ? event.clientX : event.clientY;
        size = props.axis === 'col' ? grid.width : grid.height;
        origin = props.value();
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', stop);
      }}
      onKeyDown={(event) => {
        const step = { ArrowLeft: -2, ArrowUp: -2, ArrowRight: 2, ArrowDown: 2 }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        props.set(Math.min(85, Math.max(15, props.value() + step)));
      }}
    />
  );
}

export default function LiveView() {
  const feed = useFeed();
  const data = feed.data;
  const [followLogs, setFollowLogs] = createSignal(true);
  const [followReceived, setFollowReceived] = createSignal(true);
  const [followProxied, setFollowProxied] = createSignal(true);
  const [showForwarded, setShowForwarded] = createSignal(true);
  const [filtersOpen, setFiltersOpen] = createSignal(false);
  const [mismatch, setMismatch] = createSignal<Record<string, unknown> | undefined>();
  const [col, setColSignal] = createSignal(readSplit(local.getItem(KEYS.gridCol)) ?? 50);
  const [row, setRowSignal] = createSignal(readSplit(local.getItem(KEYS.gridRow)) ?? 50);
  const setCol = (n: number) => {
    setColSignal(n);
    local.setItem(KEYS.gridCol, String(Math.round(n)));
  };
  const setRow = (n: number) => {
    setRowSignal(n);
    local.setItem(KEYS.gridRow, String(Math.round(n)));
  };
  let logSearch: HTMLInputElement | undefined;
  const focusSearch = () => {
    if (takeLogSearchRequest()) logSearch?.focus();
  };
  onMount(focusSearch);
  const toggleFilters = () => setFiltersOpen((open) => !open);
  shellEvents.addEventListener('focus-log-search', focusSearch);
  shellEvents.addEventListener('toggle-filters', toggleFilters);
  onCleanup(() => {
    shellEvents.removeEventListener('focus-log-search', focusSearch);
    shellEvents.removeEventListener('toggle-filters', toggleFilters);
  });

  const logs = held(() => data().logMessages, () => !followLogs(), logRow);
  const visibleLogs = createMemo(() => (showForwarded() ? logs() : logs().filter((row) => !isForwarded(row))));
  const received = held(() => data().recordedRequests, () => !followReceived(), requestFacts);
  const proxied = held(() => data().proxiedRequests, () => !followProxied(), requestFacts);
  // expectations keep the server's order (by priority), first at the top
  const expectations = createMemo<ExpectationFacts[]>(() => data().activeExpectations.map(expectationFacts).filter((e): e is ExpectationFacts => e !== undefined));
  // the first frame drawn: what the first-live-rows budget measures
  let firstRendered = false;
  createEffect(() => {
    if (firstRendered || data().frames === 0) return;
    firstRendered = true;
    performance.mark('first-frame-rendered');
  });

  const search = (panel: string) => () => active().search[panel] ?? '';
  const searchSetter = (panel: string) => (text: string) => setSearch(panel, text);

  const deleteExpectation = async (id: string) => {
    const answer = await call(feed.base, 'clear?type=expectations', { method: 'PUT', body: JSON.stringify({ id }) });
    if (answer.status >= 200 && answer.status < 300) toast(t('live.expectation.deleted'), 'success');
    else toast(t('live.expectation.deleteFailed', { status: answer.status }), 'error');
  };
  const copyExpectation = async (facts: ExpectationFacts) => {
    if (!facts.truncated) return copy(pretty(facts.value));
    // the feed shortened it: the whole one from the server
    const answer = await call(feed.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT', body: JSON.stringify({ id: facts.id }) });
    const whole = json<unknown[]>(answer)?.[0];
    if (whole === undefined) toast(t('live.copyFailed'), 'error');
    else copy(pretty(whole));
  };

  const requestRow = (facts: RequestFacts): JSX.Element => (
    <>
      <span class="time">{facts.time}</span>
      <span class="method">{facts.method || facts.description}</span>
      <span class="path">{facts.path}</span>
      <Show when={facts.status !== undefined}>
        <span class={`status status-${String(facts.status).charAt(0)}xx`}>{facts.status}</span>
      </Show>
    </>
  );
  const requestDetail = (facts: RequestFacts, unmatchedCheck: boolean): JSX.Element => (
    <>
      <div class="detail-actions">
        <Show when={unmatchedCheck && facts.status === 404}>
          <button type="button" class="button" onClick={() => setMismatch(facts.request)}>
            {t('live.whyNot')}
          </button>
        </Show>
        <button type="button" class="button" onClick={() => copy(pretty(facts.request))}>
          {t('live.copy')}
        </button>
      </div>
      <pre class="part-json">{pretty(facts.request)}</pre>
    </>
  );
  const proxyExample = () => {
    const target = activeTarget();
    return `curl -x http://${target.host}:${target.port} http://example.com/`;
  };

  return (
    <div class="live">
      <div class="live-toolbar">
        <button type="button" class="button" aria-expanded={filtersOpen()} onClick={toggleFilters}>
          {t('live.filter.title')}
        </button>
        <Show when={data().frameLimitReached || data().logMessagesLimitReached}>
          <p class="banner live-banner" role="status">
            {data().logMessagesLimitReached ? t('live.limit.logs') : t('live.limit.rows')}
          </p>
        </Show>
        <Show when={data().error}>{(error) => <p class="banner banner-bad live-banner" role="alert">{t('live.filterRefused', { error: error() })}</p>}</Show>
        <PressureBanner base={feed.base} />
      </div>
      <Show when={filtersOpen()}>
        <FilterBar showForwarded={showForwarded} setShowForwarded={setShowForwarded} />
      </Show>
      <div class="live-grid" style={{ '--col': `${col()}%`, '--row': `${row()}%` }}>
        <Panel<LogRow>
          id="logs"
          title={t('live.panel.logs')}
          rows={visibleLogs}
          follows
          following={followLogs}
          setFollowing={setFollowLogs}
          operators={[]}
          facts={(r) => ({ text: logText(r) })}
          search={search('logs')}
          setSearch={searchSetter('logs')}
          live
          searchRef={(input) => (logSearch = input)}
          summary={(r) => (
            <>
              <span class="time">{r.entries[0]!.time}</span>
              <span class="type" classList={{ unmatched: isUnmatched(r) }}>
                {r.entries[0]!.type}
              </span>
              <Show when={r.entries.length > 1}>
                <span class="chip" title={r.correlationId}>
                  {t('live.group', { count: r.entries.length })}
                </span>
              </Show>
              <span class="path">{String(r.entries.find((e) => e.request)?.request?.path ?? (r.entries[0]!.parts.find((p) => typeof p.value === 'string')?.value as string | undefined) ?? '')}</span>
            </>
          )}
          detail={(r) => (
            <>
              <div class="detail-actions">
                <Show when={r.correlationId}>
                  {(id) => (
                    <button type="button" class="chip chip-button" title={id()} onClick={() => copy(id())}>
                      {id().slice(0, 8)}
                    </button>
                  )}
                </Show>
                <Show when={isUnmatched(r) && r.entries.find((e) => e.request)}>
                  {(entry) => (
                    <button type="button" class="button" onClick={() => setMismatch(entry().request)}>
                      {t('live.whyNot')}
                    </button>
                  )}
                </Show>
                <button type="button" class="button" onClick={() => copy(r.entries.map((e) => [`${e.time} ${e.type}`, ...e.parts.map((p) => pretty(p.value))].join('\n')).join('\n\n'))}>
                  {t('live.copy')}
                </button>
              </div>
              <For each={r.entries}>{(entry) => <Entry entry={entry} />}</For>
            </>
          )}
          empty={() => t('live.empty.logs')}
        />
        <Splitter axis="col" value={col} set={setCol} label={t('live.splitter.columns')} />
        <Panel<ExpectationFacts>
          id="expectations"
          title={t('live.panel.expectations')}
          rows={expectations}
          total={() => data().activeExpectationsTotal}
          follows={false}
          following={() => false}
          setFollowing={() => {}}
          operators={['method', 'path']}
          facts={(e) => ({ text: `${e.id} ${e.method} ${e.path} ${e.action}`, method: e.method, path: e.path })}
          search={search('expectations')}
          setSearch={searchSetter('expectations')}
          summary={(e) => (
            <>
              <span class="muted id">{e.id.slice(0, 8)}</span>
              <span class="method">{e.method}</span>
              <span class="path">{e.path}</span>
              <span class="action">{e.action}</span>
              <Show when={e.priority !== 0}>
                <span class="chip">{t('live.expectation.priority', { priority: e.priority })}</span>
              </Show>
            </>
          )}
          detail={(e) => (
            <>
              <div class="detail-actions">
                <button type="button" class="button" onClick={() => void copyExpectation(e)}>
                  {t('live.copy')}
                </button>
                <button type="button" class="button button-danger" onClick={() => void deleteExpectation(e.id)}>
                  {t('live.expectation.delete')}
                </button>
              </div>
              <Show when={e.truncated}>
                <p class="muted">{t('live.expectation.truncated')}</p>
              </Show>
              <pre class="part-json">{pretty(e.value)}</pre>
            </>
          )}
          empty={() => (
            <p>
              {t('live.empty.expectations')} <a href="#/composer">{t('live.empty.toMocks')}</a>
            </p>
          )}
        />
        <Splitter axis="row" value={row} set={setRow} label={t('live.splitter.rows')} />
        <Panel<RequestFacts>
          id="received"
          title={t('live.panel.received')}
          rows={received}
          follows
          following={followReceived}
          setFollowing={setFollowReceived}
          operators={['status', 'method', 'path', 'host']}
          facts={(r) => ({ text: `${r.method} ${r.path} ${r.host} ${r.status ?? ''} ${r.description}`, status: r.status, method: r.method, path: r.path, host: r.host })}
          search={search('received')}
          setSearch={searchSetter('received')}
          summary={requestRow}
          detail={(r) => requestDetail(r, true)}
          empty={() => (
            <>
              <p>{t('live.empty.received', { target: describeTarget(activeTarget()) })}</p>
              <pre class="part-json">{proxyExample()}</pre>
            </>
          )}
        />
        <Panel<RequestFacts>
          id="proxied"
          title={t('live.panel.proxied')}
          rows={proxied}
          follows
          following={followProxied}
          setFollowing={setFollowProxied}
          operators={['status', 'method', 'path', 'host']}
          facts={(r) => ({ text: `${r.method} ${r.path} ${r.host} ${r.status ?? ''} ${r.description}`, status: r.status, method: r.method, path: r.path, host: r.host })}
          search={search('proxied')}
          setSearch={searchSetter('proxied')}
          summary={requestRow}
          detail={(r) => requestDetail(r, false)}
          empty={() => t('live.empty.proxied')}
        />
      </div>
      <Show when={mismatch()} keyed>
        {(request) => <MismatchDialog base={feed.base} request={request} onClose={() => setMismatch(undefined)} />}
      </Show>
    </div>
  );
}
