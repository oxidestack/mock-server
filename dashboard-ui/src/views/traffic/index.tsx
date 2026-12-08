// Traffic: every request the server received or proxied, as one list beside the selected request's details. The list
// follows new traffic until scrolled or a row is chosen, holds the rows the server's window dropped while paused, and
// is searched with the operators; hosts are a facet. Rows are checked to compare two (the server's diff), to collect
// in a diff pool, or to clear them from the log; recorded traffic is promoted to mocks; a request is replayed (once,
// or repeated), captured, stubbed, verified or copied as curl.
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Confirm } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { reconcile, type Row } from '../../lib/frame.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { chipCount } from '../../lib/rows.ts';
import { matches, type Operator, parseSearch } from '../../lib/search.ts';
import { isRecord, KEYS } from '../../lib/storage.ts';
import { describeTarget } from '../../lib/target.ts';
import {
  clearMatcher,
  combineTraffic,
  curlOf,
  hosts as hostsOf,
  searchText,
  type TrafficRow,
  trafficRow,
  withBodies,
} from '../../lib/traffic.ts';
import { verificationQuery } from '../../lib/verification.ts';
import { CreateFromMenu } from '../../shell/CreateFrom.tsx';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { createFollow } from '../../shell/follow.ts';
import { navigate, query } from '../../shell/router.ts';
import { local } from '../../shell/store.ts';
import { activeTarget } from '../../shell/target.ts';
import { active, setSearch } from '../../shell/workspaces.ts';
import { CaptureDialog } from '../dashboard/Capture.tsx';
import { MismatchDialog } from '../dashboard/Mismatch.tsx';
import { createFilterPanel, LiveFilter, LiveNotices } from '../dashboard/Notices.tsx';
import { StubDialog } from '../dashboard/Stub.tsx';
import { Detail } from './Detail.tsx';
import { CompareDialog, copyText, PromoteDialog, ReplayDialog, RepeatDialog, UnmatchedDialog } from './Dialogs.tsx';
import './traffic.css';

// the live view's dialogs (why it did not match, stub, capture) bring their text with them
await Promise.all([
  loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' })),
  loadMessages(import.meta.glob<Messages>('../dashboard/i18n/*.json', { import: 'default' })),
]);

type Json = Record<string, unknown>;
type Whole = { request?: Json; response?: Json };

const ROW_HEIGHT = 30;
const OVERSCAN = 8;
const OPERATORS: readonly Operator[] = ['status', 'method', 'path', 'host', 'kind', 'model'];
const POOL_LIMIT = 20;
/** bodies loaded at a time by "search full bodies" */
const BODY_LOADS = 4;
const WIDTH = { min: 260, max: 900, initial: 420 };
/** shortened LLM bodies loaded at a time, and the longest loaded without asking */
const LLM_AUTOLOADS = 2;
const LLM_AUTOLOAD_MAX = 4 * 1024 * 1024;
/** log levels at which the server does not log a request nothing matched */
const QUIET_LEVELS = new Set(['WARN', 'ERROR', 'OFF']);

function readWidth(value: string | null): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= WIDTH.min && n <= WIDTH.max ? n : WIDTH.initial;
}

function label(row: TrafficRow): string {
  return `${row.time} ${row.method} ${row.path}`.trim();
}

export default function Traffic() {
  const feed = useFeed();
  const data = feed.data;
  const { following: follow, set: setFollow } = createFollow();
  const filterPanel = createFilterPanel();
  const [selected, setSelected] = createSignal<string | undefined>();
  const [checked, setChecked] = createSignal<ReadonlySet<string>>(new Set());
  const [pool, setPool] = createSignal<TrafficRow[]>([]);
  const [poolChecked, setPoolChecked] = createSignal<ReadonlySet<string>>(new Set());
  const [whole, setWhole] = createSignal<ReadonlyMap<string, Whole>>(new Map());
  const [loadingBodies, setLoadingBodies] = createSignal(false);
  const [width, setWidthSignal] = createSignal(readWidth(local.getItem(KEYS.trafficWidth)));
  const [scrollTop, setScrollTop] = createSignal(0);
  const [height, setHeight] = createSignal(400);
  const [logLevel, setLogLevel] = createSignal<string | undefined>();
  const [compare, setCompare] = createSignal<[TrafficRow, TrafficRow] | undefined>();
  const [replay, setReplay] = createSignal<Json | undefined>();
  const [repeating, setRepeating] = createSignal<Json | undefined>();
  const [promote, setPromote] = createSignal(false);
  const [unmatched, setUnmatched] = createSignal(false);
  const [mismatch, setMismatch] = createSignal<Json | undefined>();
  const [stub, setStub] = createSignal<Json | undefined>();
  const [capture, setCapture] = createSignal<TrafficRow | undefined>();
  const [confirmClear, setConfirmClear] = createSignal(false);
  let list: HTMLDivElement | undefined;
  let gesture = false;

  const fromLink = query().get('q');
  if (fromLink !== null) setSearch('traffic', fromLink);
  const search = () => active().search.traffic ?? '';

  // held rows per source, reconciled by key so an unchanged row keeps its object and its traffic row
  let heldReceived: Row[] = [];
  let heldProxied: Row[] = [];
  const cache = new WeakMap<Row, TrafficRow | undefined>();
  const read = (row: Row, source: 'received' | 'proxied') => {
    if (!cache.has(row)) cache.set(row, trafficRow(row, source));
    return cache.get(row);
  };
  const rows = createMemo(() => {
    heldReceived = reconcile(heldReceived, data().recordedRequests, { hold: !follow() });
    heldProxied = reconcile(heldProxied, data().proxiedRequests, { hold: !follow() });
    const loaded = whole();
    return combineTraffic(heldReceived, heldProxied, read).map((row) => withBodies(row, loaded.get(row.key)));
  });
  const parsed = createMemo(() => parseSearch(search(), OPERATORS));
  const facts = (row: TrafficRow) => ({ text: searchText(row), status: row.status, method: row.method, path: row.path, host: row.host, kind: row.kind, model: row.model });
  const shown = createMemo(() => {
    const q = parsed();
    const all = rows();
    if (q.words.length === 0 && q.regex === undefined && Object.keys(q.operators).length === 0) return all;
    return all.filter((row) => matches(q, facts(row)));
  });
  const hostList = createMemo(() => hostsOf(rows()));
  const unmatchedCount = createMemo(() => rows().filter((r) => r.status === 404 && !r.forwarded).length);
  const shortened = createMemo(() => rows().filter((r) => !whole().has(r.key) && ((r.truncated.request?.loadable ?? false) || (r.truncated.response?.loadable ?? false))));
  const current = createMemo(() => rows().find((r) => r.key === selected()));
  const checkedRows = createMemo(() => rows().filter((r) => checked().has(r.key)));

  // the window of rows drawn
  const first = () => Math.max(0, Math.floor(scrollTop() / ROW_HEIGHT) - OVERSCAN);
  const last = () => Math.min(shown().length, Math.ceil((scrollTop() + height()) / ROW_HEIGHT) + OVERSCAN);
  const windowed = createMemo(() => shown().slice(first(), last()).map((row, i) => ({ row, index: first() + i })));
  const pin = () => {
    if (list !== undefined) list.scrollTop = list.scrollHeight;
  };
  createEffect(on([shown, follow], () => follow() && queueMicrotask(pin)));
  onMount(() => {
    if (list === undefined) return;
    const observer = new ResizeObserver(() => {
      setHeight(list!.clientHeight);
      if (follow()) pin();
    });
    observer.observe(list);
    onCleanup(() => observer.disconnect());
  });
  const onScroll = () => {
    if (list === undefined) return;
    setScrollTop(list.scrollTop);
    if (!gesture) return;
    gesture = false;
    setFollow(list.scrollHeight - list.scrollTop - list.clientHeight < ROW_HEIGHT);
  };

  // the server's log level: requests nothing matched are logged at INFO
  void call(feed.base, 'configuration').then((answer) => {
    const config = json<Json>(answer);
    if (isRecord(config) && typeof config.logLevel === 'string') setLogLevel(config.logLevel.toUpperCase());
  });

  const select = (key: string | undefined) => {
    setSelected(key);
    if (key !== undefined) setFollow(false);
  };
  const move = (step: number) => {
    const list_ = shown();
    if (list_.length === 0) return;
    const at = list_.findIndex((r) => r.key === selected());
    const next = Math.min(list_.length - 1, Math.max(0, at < 0 ? (step > 0 ? 0 : list_.length - 1) : at + step));
    select(list_[next]!.key);
    const top = next * ROW_HEIGHT;
    if (list !== undefined && (top < list.scrollTop || top + ROW_HEIGHT > list.scrollTop + list.clientHeight)) list.scrollTop = top - list.clientHeight / 2;
    queueMicrotask(() => list?.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(list_[next]!.key)}"]`)?.focus());
  };
  const toggle = (key: string) =>
    setChecked((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const setWidth = (n: number) => {
    const clamped = Math.min(WIDTH.max, Math.max(WIDTH.min, Math.round(n)));
    setWidthSignal(clamped);
    local.setItem(KEYS.trafficWidth, String(clamped));
  };
  let dragStart = 0;
  let dragOrigin = 0;
  const drag = (event: PointerEvent) => setWidth(dragOrigin + event.clientX - dragStart);
  const stopDrag = () => {
    window.removeEventListener('pointermove', drag);
    window.removeEventListener('pointerup', stopDrag);
  };
  onCleanup(stopDrag);

  /** A body the feed shortened, fetched whole. */
  const loadBody = async (row: TrafficRow, part: 'request' | 'response'): Promise<void> => {
    const marker = row.truncated[part];
    if (marker === undefined || !marker.loadable) return;
    const answer = await call(feed.base, `logEntryBody?id=${encodeURIComponent(marker.logEntryId)}&part=${part}`);
    const body = json<Json>(answer);
    const message = isRecord(body) ? body[part === 'request' ? 'httpRequest' : 'httpResponse'] : undefined;
    if (answer.status !== 200 || !isRecord(message)) {
      toast(t('traffic.bodyGone'), 'error');
      return;
    }
    setWhole((previous) => new Map(previous).set(row.key, { ...previous.get(row.key), [part]: message }));
  };
  const loadAll = async () => {
    setLoadingBodies(true);
    const queue = [...shortened()];
    const worker = async () => {
      for (let row = queue.shift(); row !== undefined; row = queue.shift()) {
        if (row.truncated.request?.loadable) await loadBody(row, 'request');
        if (row.truncated.response?.loadable) await loadBody(row, 'response');
      }
    };
    await Promise.all(Array.from({ length: BODY_LOADS }, worker));
    setLoadingBodies(false);
  };
  // LLM calls are read for their conversation and tokens: their shortened bodies load by themselves, two at a time,
  // each once, and none over LLM_AUTOLOAD_MAX characters
  const attempted = new Set<string>();
  let autoLoading = 0;
  const autoLoad = () => {
    while (autoLoading < LLM_AUTOLOADS) {
      const row = rows().find(
        (r) =>
          r.kind !== 'http' &&
          !attempted.has(r.key) &&
          (['request', 'response'] as const).some((p) => r.truncated[p]?.loadable && r.truncated[p]!.originalLength <= LLM_AUTOLOAD_MAX),
      );
      if (row === undefined) return;
      attempted.add(row.key);
      autoLoading++;
      void (async () => {
        for (const part of ['request', 'response'] as const) {
          const marker = row.truncated[part];
          if (marker?.loadable && marker.originalLength <= LLM_AUTOLOAD_MAX) await loadBody(row, part);
        }
        autoLoading--;
        autoLoad();
      })();
    }
  };
  createEffect(on(rows, autoLoad));
  const withWhole = (row: TrafficRow): TrafficRow => withBodies(row, whole().get(row.key));
  /** Both rows with their whole bodies, then the diff. */
  const openCompare = async (a: TrafficRow, b: TrafficRow) => {
    await Promise.all([a, b].flatMap((row) => (['request', 'response'] as const).filter((p) => row.truncated[p]?.loadable && !whole().get(row.key)?.[p]).map((p) => loadBody(row, p))));
    setCompare([withWhole(a), withWhole(b)]);
  };
  const addToPool = (row: TrafficRow) => {
    if (pool().some((r) => r.key === row.key)) return;
    if (pool().length >= POOL_LIMIT) {
      toast(t('traffic.pool.full', { limit: POOL_LIMIT }), 'error');
      return;
    }
    setPool([...pool(), row]);
  };
  /** One clear per distinct request shape; every logged request of that shape goes. */
  const clearChecked = async () => {
    const shapes = new Map<string, Json>();
    for (const row of checkedRows()) {
      const matcher = clearMatcher(row.request);
      shapes.set(JSON.stringify(matcher), matcher);
    }
    const answers = await Promise.all([...shapes.values()].map((m) => call(feed.base, 'clear?type=log', { method: 'PUT', body: JSON.stringify(m) })));
    const failed = answers.filter((a) => a.status < 200 || a.status >= 300).length;
    if (failed === 0) toast(t('traffic.clear.done', { count: checkedRows().length }), 'success');
    else toast(t('traffic.clear.failed', { failed }), 'error');
    heldReceived = heldReceived.filter((r) => !checked().has(r.key));
    heldProxied = heldProxied.filter((r) => !checked().has(r.key));
    setChecked(new Set<string>());
  };
  const pinHost = (host: string) => {
    const rest = search()
      .split(/\s+/)
      .filter((token) => token !== '' && !token.toLowerCase().startsWith('host:'));
    setSearch('traffic', [...rest, `host:${host}`].join(' '));
  };

  return (
    <section class="page traffic">
      <div class="traffic-toolbar">
        <h1>{t('view.traffic.title')}</h1>
        <span class="chip" title={t('traffic.count')}>
          {shown().length === rows().length ? chipCount(rows().length) : `${chipCount(shown().length)} / ${chipCount(rows().length)}`}
        </span>
        <button type="button" class="chip chip-button" aria-pressed={follow()} onClick={() => setFollow(!follow())}>
          {follow() ? t('traffic.following') : t('traffic.paused')}
        </button>
        <Show when={unmatchedCount() > 0}>
          <button type="button" class="chip chip-button traffic-unmatched-chip" onClick={() => setUnmatched(true)}>
            {t('traffic.unmatched.chip', { count: unmatchedCount() })}
          </button>
        </Show>
        <input
          type="search"
          class="traffic-search"
          aria-label={t('traffic.search')}
          placeholder={t('traffic.searchHint')}
          value={search()}
          onInput={(e) => setSearch('traffic', e.currentTarget.value)}
        />
        <button type="button" class="button" onClick={() => setPromote(true)}>
          {t('traffic.promote.open')}
        </button>
      </div>
      <LiveNotices panel={filterPanel} />
      <LiveFilter panel={filterPanel} />
      <Show when={parsed().unsupported.length > 0 || parsed().badRegex}>
        <p class="panel-note" role="status">
          {parsed().badRegex ? t('traffic.badRegex') : t('traffic.unsupported', { operators: parsed().unsupported.map((o) => `${o}:`).join(' ') })}
        </p>
      </Show>
      <Show when={logLevel() !== undefined && QUIET_LEVELS.has(logLevel()!)}>
        <p class="banner banner-warn" role="status">
          {t('traffic.logLevel', { level: logLevel()! })}
        </p>
      </Show>
      <Show when={hostList().length > 1}>
        <div class="traffic-hosts" role="group" aria-label={t('traffic.hosts')}>
          <For each={hostList().slice(0, 12)}>
            {(host) => (
              <button type="button" class="chip chip-button" aria-pressed={parsed().operators.host === host} onClick={() => pinHost(host)}>
                {host}
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={shortened().length > 0 && (parsed().words.length > 0 || parsed().regex !== undefined)}>
        <p class="banner" role="status">
          {t('traffic.shortened', { count: shortened().length })}{' '}
          <button type="button" class="button" disabled={loadingBodies()} onClick={() => void loadAll()}>
            {loadingBodies() ? t('traffic.loading') : t('traffic.searchFull')}
          </button>
        </p>
      </Show>
      <Show when={checked().size > 0}>
        <div class="select-bar" role="toolbar" aria-label={t('traffic.checked.toolbar')}>
          <span>{t('traffic.checked.count', { count: checked().size })}</span>
          <button type="button" class="button button-primary" disabled={checked().size !== 2} onClick={() => void openCompare(checkedRows()[0]!, checkedRows()[1]!)}>
            {t('traffic.compare.open')}
          </button>
          <button type="button" class="button" onClick={() => checkedRows().forEach(addToPool)}>
            {t('traffic.pool.addChecked')}
          </button>
          <button type="button" class="button button-danger" onClick={() => setConfirmClear(true)}>
            {t('traffic.clear.open', { count: checked().size })}
          </button>
          <button type="button" class="button" onClick={() => setChecked(new Set<string>())}>
            {t('traffic.checked.none')}
          </button>
        </div>
      </Show>
      <Show when={pool().length > 0}>
        <details class="traffic-pool" open>
          <summary>{t('traffic.pool.title', { count: pool().length })}</summary>
          <ul>
            <For each={pool()}>
              {(row) => (
                <li>
                  <label class="field-inline">
                    <input
                      type="checkbox"
                      checked={poolChecked().has(row.key)}
                      onChange={() =>
                        setPoolChecked((previous) => {
                          const next = new Set(previous);
                          if (!next.delete(row.key)) next.add(row.key);
                          return next;
                        })
                      }
                    />
                    <span>{label(row)}</span>
                  </label>
                  <button
                    type="button"
                    class="link-button"
                    onClick={() => {
                      setPool(pool().filter((r) => r.key !== row.key));
                      setPoolChecked((previous) => new Set([...previous].filter((k) => k !== row.key)));
                    }}
                  >
                    {t('traffic.pool.remove')}
                  </button>
                </li>
              )}
            </For>
          </ul>
          <button
            type="button"
            class="button"
            disabled={poolChecked().size !== 2}
            onClick={() => {
              const [a, b] = pool().filter((r) => poolChecked().has(r.key));
              void openCompare(a!, b!);
            }}
          >
            {t('traffic.pool.compare')}
          </button>
          <button
            type="button"
            class="link-button"
            onClick={() => {
              setPool([]);
              setPoolChecked(new Set<string>());
            }}
          >
            {t('traffic.pool.clear')}
          </button>
        </details>
      </Show>
      <div class="traffic-layout" style={{ '--traffic-list': `${width()}px` }}>
        <div
          ref={list}
          class="traffic-list"
          role="listbox"
          aria-label={t('traffic.list')}
          onScroll={onScroll}
          onWheel={() => (gesture = true)}
          onTouchMove={() => (gesture = true)}
          onPointerDown={() => (gesture = true)}
          onKeyDown={(event) => {
            gesture = true;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              move(event.key === 'ArrowDown' ? 1 : -1);
            }
          }}
        >
          <Show
            when={shown().length > 0}
            fallback={
              <div class="panel-empty">
                <Show when={rows().length === 0} fallback={<p>{t('traffic.noMatch')}</p>}>
                  <p>{t('traffic.empty', { target: describeTarget(activeTarget()) })}</p>
                  <pre class="part-json">{`curl -x http://${activeTarget().host}:${activeTarget().port} http://example.com/`}</pre>
                </Show>
              </div>
            }
          >
            <div class="panel-spacer" style={{ height: `${shown().length * ROW_HEIGHT}px` }}>
              <For each={windowed()}>
                {(item) => (
                  <div class="row traffic-row" classList={{ selected: selected() === item.row.key }} style={{ transform: `translateY(${item.index * ROW_HEIGHT}px)` }}>
                    <input type="checkbox" class="row-check" aria-label={t('traffic.check', { request: label(item.row) })} checked={checked().has(item.row.key)} onChange={() => toggle(item.row.key)} />
                    <button
                      type="button"
                      role="option"
                      class="row-button"
                      data-key={item.row.key}
                      aria-selected={selected() === item.row.key}
                      tabindex={selected() === item.row.key || (selected() === undefined && item.index === 0) ? 0 : -1}
                      onClick={() => select(selected() === item.row.key ? undefined : item.row.key)}
                    >
                      <span class="time">{item.row.time}</span>
                      <Show when={item.row.kind !== 'http'}>
                        <span class="chip chip-llm">{t(`traffic.kind.${item.row.kind}`)}</span>
                      </Show>
                      <span class="method">{item.row.method}</span>
                      <span class="path">
                        <Show when={item.row.host}>
                          <span class="muted">{item.row.host}</span>
                        </Show>
                        {item.row.path}
                      </span>
                      <Show when={item.row.graphql}>
                        <span class="chip">{t('traffic.graphql')}</span>
                      </Show>
                      <Show when={item.row.model}>
                        <span class="chip">{item.row.model}</span>
                      </Show>
                      <Show when={item.row.tokens}>{(tokens) => <span class="muted">{t('traffic.tokensShort', { total: tokens().total ?? 0 })}</span>}</Show>
                      <Show when={item.row.status !== undefined}>
                        <span class={`status status-${String(item.row.status).charAt(0)}xx`}>{item.row.status}</span>
                      </Show>
                      <Show when={item.row.timing?.total !== undefined}>
                        <span class="muted">{t('traffic.ms', { ms: item.row.timing!.total! })}</span>
                      </Show>
                    </button>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </div>
        <div
          class="splitter splitter-col traffic-splitter"
          role="separator"
          tabindex="0"
          aria-label={t('traffic.splitter')}
          aria-orientation="vertical"
          aria-valuemin={WIDTH.min}
          aria-valuemax={WIDTH.max}
          aria-valuenow={width()}
          onPointerDown={(event) => {
            dragStart = event.clientX;
            dragOrigin = width();
            window.addEventListener('pointermove', drag);
            window.addEventListener('pointerup', stopDrag);
          }}
          onKeyDown={(event) => {
            const step = { ArrowLeft: -20, ArrowRight: 20 }[event.key];
            if (step === undefined) return;
            event.preventDefault();
            setWidth(width() + step);
          }}
        />
        <div class="traffic-detail" role="region" aria-label={t('traffic.details')}>
          <Show when={current()} keyed fallback={<p class="muted">{t('traffic.pick')}</p>}>
            {(row) => (
              <Detail
                row={row}
                whole={whole().get(row.key)}
                load={(part) => void loadBody(row, part)}
                actions={
                  <>
                    <Show when={row.status === 404 && !row.forwarded}>
                      <button type="button" class="button" onClick={() => setMismatch(withWhole(row).request)}>
                        {t('traffic.action.whyNot')}
                      </button>
                      <button type="button" class="button" onClick={() => setStub(withWhole(row).request)}>
                        {t('traffic.action.stub')}
                      </button>
                    </Show>
                    <button type="button" class="button" onClick={() => setReplay(withWhole(row).request)}>
                      {t('traffic.action.replay')}
                    </button>
                    <button type="button" class="button" onClick={() => setRepeating(withWhole(row).request)}>
                      {t('traffic.action.repeat')}
                    </button>
                    <button type="button" class="button" onClick={() => setCapture(withWhole(row))}>
                      {t('traffic.action.capture')}
                    </button>
                    <CreateFromMenu request={withWhole(row).request} status={row.status} />
                    <button type="button" class="button" onClick={() => navigate('verification', verificationQuery(withWhole(row).request))}>
                      {t('traffic.action.verify')}
                    </button>
                    <button type="button" class="button" disabled={pool().some((r) => r.key === row.key)} onClick={() => addToPool(row)}>
                      {t('traffic.action.pool')}
                    </button>
                    <button type="button" class="button" onClick={() => copyText(curlOf(withWhole(row).request))}>
                      {t('traffic.action.curl')}
                    </button>
                  </>
                }
              />
            )}
          </Show>
        </div>
      </div>
      <Show when={compare()} keyed>
        {([a, b]) => <CompareDialog base={feed.base} expected={a.request} actual={b.request} labels={[label(a), label(b)]} onClose={() => setCompare(undefined)} />}
      </Show>
      <Show when={replay()} keyed>
        {(request) => <ReplayDialog base={feed.base} request={request} onClose={() => setReplay(undefined)} />}
      </Show>
      <Show when={repeating()} keyed>
        {(request) => <RepeatDialog base={feed.base} request={request} onClose={() => setRepeating(undefined)} />}
      </Show>
      <Show when={promote()}>
        <PromoteDialog base={feed.base} method={parsed().operators.method ?? ''} path={parsed().operators.path ?? ''} onClose={() => setPromote(false)} />
      </Show>
      <Show when={unmatched()}>
        <UnmatchedDialog base={feed.base} onClose={() => setUnmatched(false)} />
      </Show>
      <Show when={mismatch()} keyed>
        {(request) => <MismatchDialog base={feed.base} request={request} onClose={() => setMismatch(undefined)} />}
      </Show>
      <Show when={stub()} keyed>
        {(request) => <StubDialog base={feed.base} request={request} onClose={() => setStub(undefined)} />}
      </Show>
      <Show when={capture()} keyed>
        {(row) => <CaptureDialog base={feed.base} request={row.request} response={row.response} onClose={() => setCapture(undefined)} />}
      </Show>
      <Confirm
        open={confirmClear()}
        title={t('traffic.clear.title')}
        message={t('traffic.clear.confirm', { count: checked().size })}
        confirm={t('traffic.clear.open', { count: checked().size })}
        danger
        onConfirm={() => void clearChecked()}
        onClose={() => setConfirmClear(false)}
      />
    </section>
  );
}
