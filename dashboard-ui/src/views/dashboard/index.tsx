// The live view: log messages, active expectations, received and proxied requests as the server's live feed brings
// them, in a 2 x 2 grid with splitters (one column on narrow windows), each panel with its own search and, for the log
// and the requests, its own follow; the request filter above them; why a request did not match.
import { createEffect, createMemo, createSignal, For, type JSX, lazy, onCleanup, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Confirm } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { reconcile, type Row } from '../../lib/frame.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import {
  actionTypes,
  type ExpectationFacts,
  expectationFacts,
  filterExpectations,
  holdExpectations,
  isExplainable,
  isForwarded,
  isUnmatched,
  type LogEntry,
  type LogRow,
  logRow,
  llmProviders,
  logText,
  metadataOf,
  type Pills,
  predicatesOf,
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
import { handToMocks } from '../../shell/handoff.ts';
import { navigate } from '../../shell/router.ts';
import { verificationQuery } from '../../lib/verification.ts';
import { CreateFromMenu } from '../../shell/CreateFrom.tsx';
import { CaptureDialog } from './Capture.tsx';
import { ExplainDialog } from './Explain.tsx';
import { FilterBar } from './FilterBar.tsx';
import { MismatchDialog } from './Mismatch.tsx';
import { Panel } from './Panel.tsx';
import { PressureBanner } from './Pressure.tsx';
import { StubDialog } from './Stub.tsx';
import { copy, pretty } from './copy.ts';
import { JsonTree } from './JsonTree.tsx';
import { Parts } from './Parts.tsx';

const LintDialog = lazy(() => import('../../tools/lint/index.tsx'));
const PlaygroundDialog = lazy(() => import('./PlaygroundDialog.tsx'));

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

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

/** The GraphQL and trace pills; a copy button for the trace only where it is not inside a row's own button. */
function PillChips(props: { pills: Pills; copyable?: boolean }) {
  return (
    <>
      <Show when={props.pills.operation !== undefined}>
        <span class="chip chip-graphql" title={t('live.pill.graphql')}>
          {'GraphQL'}
          {props.pills.operation === '' ? '' : ` ${props.pills.operation}`}
        </span>
      </Show>
      <Show when={props.pills.traceId}>
        {(id) => (
          <Show
            when={props.copyable}
            fallback={
              <span class="chip" title={t('live.pill.trace', { value: props.pills.traceParent ?? '' })}>
                {t('live.pill.traceShort', { id: id().slice(0, 8) })}
              </span>
            }
          >
            <button type="button" class="chip chip-button" title={t('live.pill.trace', { value: props.pills.traceParent ?? '' })} onClick={() => copy(props.pills.traceParent ?? id())}>
              {t('live.pill.traceShort', { id: id().slice(0, 8) })}
            </button>
          </Show>
        )}
      </Show>
    </>
  );
}

function entryText(entry: LogEntry): string {
  return [`${entry.fullTime} ${entry.type}`, ...entry.parts.map((p) => pretty(p.value))].join('\n');
}

/** Scrolls to a sibling entry in the open row and lights it for a moment. */
function showEntry(from: HTMLElement, key: string): void {
  const target = from.closest('.panel-detail')?.querySelector<HTMLElement>(`[data-entry-key="${CSS.escape(key)}"]`);
  if (target === null || target === undefined) return;
  target.scrollIntoView({ block: 'nearest' });
  target.classList.add('flash');
  setTimeout(() => target.classList.remove('flash'), 1200);
}

function Entry(props: { entry: LogEntry; siblings: readonly LogEntry[]; base: string }) {
  return (
    <div class="log-entry" data-entry-key={props.entry.key}>
      <div class="log-entry-head">
        <span class="time" title={props.entry.fullTime}>
          {props.entry.time}
        </span>{' '}
        <span class="colour-dot" style={{ background: props.entry.colour }} aria-hidden="true" />
        <span class="type">{props.entry.type}</span>
        <PillChips pills={props.entry.pills} copyable />
        <Show when={props.entry.summary}>
          <span class="muted entry-summary">{props.entry.summary}</span>
        </Show>
        <button type="button" class="chip chip-button" onClick={() => copy(entryText(props.entry))}>
          {t('live.copy')}
        </button>
      </div>
      <Show when={props.siblings.length > 0}>
        <div class="related" role="group" aria-label={t('live.related')}>
          <span class="muted">{t('live.related')}</span>
          <For each={props.siblings}>
            {(other) => (
              <button type="button" class="chip chip-button" title={t('live.related.go', { time: other.time })} onClick={(event) => showEntry(event.currentTarget, other.key)}>
                {other.type}
              </button>
            )}
          </For>
        </div>
      </Show>
      <Parts parts={props.entry.parts} base={props.base} />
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
  const [explain, setExplain] = createSignal<string | undefined>();
  const [stub, setStub] = createSignal<Record<string, unknown> | undefined>();
  const [capture, setCapture] = createSignal<RequestFacts | undefined>();
  const [lint, setLint] = createSignal(false);
  const [selecting, setSelecting] = createSignal(false);
  const [chosen, setChosen] = createSignal<ReadonlySet<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = createSignal(false);
  let shownExpectations: readonly ExpectationFacts[] = [];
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
  // expectations keep the server's order (by priority), first at the top; while the panel is scrolled or a row is open
  // they stay where they are (rows that went are marked, new ones come last) until the user asks for the fresh list
  const [holdingExpectations, setHoldingExpectations] = createSignal(false);
  const [released, setReleased] = createSignal(0);
  const [heldChanges, setHeldChanges] = createSignal(0);
  const [actionFilter, setActionFilter] = createSignal('');
  const [providerFilter, setProviderFilter] = createSignal('');
  const [playground, setPlayground] = createSignal<Record<string, unknown> | undefined>();
  let lastRelease = 0;
  /** ids the user deleted from this panel: not kept as "removed" while rows are held */
  const deletedHere = new Set<string>();
  const expectations = createMemo<ExpectationFacts[]>((previous) => {
    const fresh = data().activeExpectations.map(expectationFacts).filter((e): e is ExpectationFacts => e !== undefined);
    const release = released();
    const hold = holdingExpectations() && release === lastRelease;
    lastRelease = release;
    const held = holdExpectations(previous ?? [], fresh, hold, deletedHere);
    setHeldChanges(held.changes);
    return held.rows;
  }, []);
  const actions = createMemo(() => actionTypes(expectations()));
  const providers = createMemo(() => llmProviders(expectations()));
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
    if (answer.status >= 200 && answer.status < 300) {
      toast(t('live.expectation.deleted'), 'success');
      deletedHere.add(id);
      setReleased((n) => n + 1);
    }
    else toast(t('live.expectation.deleteFailed', { status: answer.status }), 'error');
  };
  /** The expectation as the server keeps it: fetched whole when the feed shortened it. */
  const whole = async (facts: ExpectationFacts): Promise<Record<string, unknown> | undefined> => {
    if (!facts.truncated) return facts.value;
    const answer = await call(feed.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT', body: JSON.stringify({ id: facts.id }) });
    const found = json<Record<string, unknown>[]>(answer)?.[0];
    if (found === undefined) toast(t('live.expectation.loadFailed'), 'error');
    return found;
  };
  const testExpectation = async (facts: ExpectationFacts) => {
    const value = await whole(facts);
    if (value !== undefined) setPlayground(value);
  };
  const copyExpectation = async (facts: ExpectationFacts) => {
    const value = await whole(facts);
    if (value !== undefined) copy(pretty(value));
  };
  const editExpectation = async (facts: ExpectationFacts, duplicate: boolean) => {
    const value = await whole(facts);
    if (value === undefined) return;
    if (!duplicate) return handToMocks({ expectation: value, kind: 'edit' });
    const { id: _id, ...rest } = value;
    handToMocks({ expectation: rest, kind: 'draft' });
  };
  const toggleChosen = (key: string) =>
    setChosen((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const chosenFacts = () => expectations().filter((e) => chosen().has(e.key));
  /** One call per id; the ones the server refused are counted. */
  const deleteChosen = async () => {
    const ids = chosenFacts().map((e) => e.id);
    const answers = await Promise.all(ids.map((id) => call(feed.base, 'clear?type=expectations', { method: 'PUT', body: JSON.stringify({ id }) })));
    const failed = answers.filter((a) => a.status < 200 || a.status >= 300).length;
    if (failed === 0) toast(t('live.select.deleted', { count: ids.length }), 'success');
    else toast(t('live.select.partial', { failed, count: ids.length }), 'error');
    for (const id of ids) deletedHere.add(id);
    setChosen(new Set<string>());
    setSelecting(false);
    setReleased((n) => n + 1);
  };

  const requestRow = (facts: RequestFacts): JSX.Element => (
    <>
      <span class="time">{facts.time}</span>
      <span class="method">{facts.method || facts.description}</span>
      <span class="path">{facts.path}</span>
      <PillChips pills={facts.pills} />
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
          <button type="button" class="button" onClick={() => setStub(facts.request)}>
            {t('live.stub.open')}
          </button>
        </Show>
        <button type="button" class="button" onClick={() => setCapture(facts)}>
          {t('live.capture.open')}
        </button>
        <button type="button" class="button" onClick={() => navigate('verification', verificationQuery(facts.request))}>
          {t('live.verify')}
        </button>
        <CreateFromMenu request={facts.request} status={facts.status} onMock={() => setCapture(facts)} />
        <button type="button" class="button" onClick={() => copy(pretty(facts.request))}>
          {t('live.copy')}
        </button>
      </div>
      <JsonTree value={facts.request} />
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
      <Show when={selecting()}>
        <div class="select-bar" role="toolbar" aria-label={t('live.select.toolbar')}>
          <span>{t('live.select.count', { count: chosen().size })}</span>
          <button type="button" class="button" onClick={() => setChosen(new Set(shownExpectations.map((e) => e.key)))}>
            {t('live.select.all')}
          </button>
          <button type="button" class="button" disabled={chosen().size === 0} onClick={() => setChosen(new Set<string>())}>
            {t('live.select.none')}
          </button>
          <button type="button" class="button button-danger" disabled={chosen().size === 0} onClick={() => setConfirmDelete(true)}>
            {t('live.select.delete', { count: chosen().size })}
          </button>
        </div>
      </Show>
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
          operators={['operation', 'method', 'path']}
          facts={(r) => {
            const asked = r.entries.find((e) => e.request)?.request;
            return { text: logText(r), operation: r.entries.find((e) => e.pills.operation !== undefined)?.pills.operation, method: String(asked?.method ?? ''), path: String(asked?.path ?? '') };
          }}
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
              <PillChips pills={r.entries.find((e) => e.pills.operation !== undefined || e.pills.traceId !== undefined)?.pills ?? { traceId: undefined, traceParent: undefined, operation: undefined }} />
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
                <Show when={isExplainable(r) && r.correlationId}>
                  {(id) => (
                    <button type="button" class="button" onClick={() => setExplain(id())}>
                      {t('live.explain.open')}
                    </button>
                  )}
                </Show>
                <Show when={r.entries.find((e) => e.request)?.request}>
                  {(request) => (
                    <>
                      <button type="button" class="button" onClick={() => navigate('verification', verificationQuery(request()))}>
                        {t('live.verify')}
                      </button>
                      <CreateFromMenu request={request()} />
                    </>
                  )}
                </Show>
                <Show when={isUnmatched(r) && r.entries.find((e) => e.request)}>
                  {(entry) => (
                    <>
                      <button type="button" class="button" onClick={() => setMismatch(entry().request)}>
                        {t('live.whyNot')}
                      </button>
                      <button type="button" class="button" onClick={() => setStub(entry().request)}>
                        {t('live.stub.open')}
                      </button>
                    </>
                  )}
                </Show>
                <button type="button" class="button" onClick={() => copy(r.entries.map((e) => [`${e.time} ${e.type}`, ...e.parts.map((p) => pretty(p.value))].join('\n')).join('\n\n'))}>
                  {t('live.copy')}
                </button>
              </div>
              <For each={r.entries}>{(entry) => <Entry entry={entry} siblings={r.entries.filter((other) => other !== entry)} base={feed.base} />}</For>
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
          onShown={(rows) => (shownExpectations = rows)}
          onHold={setHoldingExpectations}
          rowFilter={(e) => filterExpectations([e], actionFilter(), providerFilter()).length > 0}
          selection={{
            on: selecting,
            has: (key) => chosen().has(key),
            toggle: toggleChosen,
            label: (e) => t('live.select.one', { expectation: `${e.method} ${e.path}`.trim() || e.id }),
          }}
          actions={
            <>
              <Show when={heldChanges() > 0}>
                <button type="button" class="chip chip-button" onClick={() => setReleased((n) => n + 1)}>
                  {t('live.expectation.held', { count: heldChanges() })}
                </button>
              </Show>
              <Show when={actions().length > 1}>
                <select class="chip-select" aria-label={t('live.filter.action')} value={actionFilter()} onChange={(e) => setActionFilter(e.currentTarget.value)}>
                  <option value="">{t('live.filter.anyAction')}</option>
                  <For each={actions()}>{(a) => <option value={a}>{a}</option>}</For>
                </select>
              </Show>
              <Show when={providers().length > 0}>
                <select class="chip-select" aria-label={t('live.filter.provider')} value={providerFilter()} onChange={(e) => setProviderFilter(e.currentTarget.value)}>
                  <option value="">{t('live.filter.anyProvider')}</option>
                  <For each={providers()}>{(p) => <option value={p}>{p}</option>}</For>
                </select>
              </Show>
              <button
                type="button"
                class="chip chip-button"
                aria-pressed={selecting()}
                onClick={() => {
                  setSelecting(!selecting());
                  setChosen(new Set<string>());
                }}
              >
                {t('live.select.mode')}
              </button>
              <button type="button" class="chip chip-button" onClick={() => setLint(true)}>
                {t('live.lint')}
              </button>
            </>
          }
          summary={(e) => (
            <>
              <span class="muted id">{e.id.slice(0, 8)}</span>
              <span class="method">{e.method}</span>
              <span class="path">{e.path}</span>
              <span class="action">{e.action}</span>
              <Show when={e.chaos !== undefined}>
                <span class="chip chip-chaos" title={t('live.expectation.chaosTitle', { profile: e.chaos ?? '' })}>
                  {t('live.expectation.chaos')}
                </span>
              </Show>
              <Show when={e.gone}>
                <span class="chip severity-warning">{t('live.expectation.gone')}</span>
              </Show>
              <Show when={e.priority !== 0}>
                <span class="chip">{t('live.expectation.priority', { priority: e.priority })}</span>
              </Show>
              <Show when={e.llm}>
                {(llm) => (
                  <>
                    <Show when={llm().provider}>
                      <span class="chip chip-llm">{llm().provider}</span>
                    </Show>
                    <Show when={llm().model}>
                      <span class="chip">{llm().model}</span>
                    </Show>
                    <Show when={llm().streaming}>
                      <span class="chip">{t('live.llm.stream')}</span>
                    </Show>
                    <Show when={llm().tools > 0}>
                      <span class="chip">{t('live.llm.tools', { count: llm().tools })}</span>
                    </Show>
                    <Show when={llm().turn !== undefined}>
                      <span class="chip">{t('live.llm.turn', { n: llm().turn! })}</span>
                    </Show>
                  </>
                )}
              </Show>
            </>
          )}
          detail={(e) => (
            <>
              <div class="detail-actions">
                <button type="button" class="button" onClick={() => void editExpectation(e, false)}>
                  {t('live.expectation.edit')}
                </button>
                <button type="button" class="button" onClick={() => void editExpectation(e, true)}>
                  {t('live.expectation.duplicate')}
                </button>
                <button type="button" class="button" onClick={() => void testExpectation(e)}>
                  {t('live.expectation.test')}
                </button>
                <button type="button" class="button" onClick={() => void copyExpectation(e)}>
                  {t('live.copy')}
                </button>
                <button type="button" class="button button-danger" onClick={() => void deleteExpectation(e.id)}>
                  {t('live.expectation.delete')}
                </button>
              </div>
              <Show when={e.gone}>
                <p class="muted">{t('live.expectation.goneNote')}</p>
              </Show>
              <Show when={e.truncated}>
                <p class="muted">{t('live.expectation.truncated')}</p>
              </Show>
              <div class="pills" aria-label={t('live.expectation.predicates')}>
                <For each={predicatesOf(e.value)}>
                  {(p) => (
                    <span class="chip">
                      <span class="muted">{p.field}</span> {p.value}
                    </span>
                  )}
                </For>
              </div>
              <dl class="meta">
                <For each={metadataOf(e.value)}>
                  {(m) => (
                    <>
                      <dt>{m.label}</dt>
                      <dd>{m.value}</dd>
                    </>
                  )}
                </For>
              </dl>
              <JsonTree value={e.value} />
            </>
          )}
          empty={() => (
            <p>
              {t('live.empty.expectations')} <a href="#/composer">{t('live.empty.toMocks')}</a>{' '}
              <a href="#/composer?import=openapi">{t('live.empty.toImport')}</a>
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
          operators={['status', 'method', 'path', 'host', 'operation']}
          facts={(r) => ({ text: `${r.method} ${r.path} ${r.host} ${r.status ?? ''} ${r.description}`, status: r.status, method: r.method, path: r.path, host: r.host, operation: r.pills.operation })}
          search={search('received')}
          setSearch={searchSetter('received')}
          summary={requestRow}
          detail={(r) => requestDetail(r, true)}
          empty={() => (
            <>
              <p>{t('live.empty.received', { target: describeTarget(activeTarget()) })}</p>
              <pre class="part-json">{proxyExample()}</pre>
              <button type="button" class="button" onClick={() => copy(proxyExample())}>
                {t('live.empty.copyExample')}
              </button>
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
          operators={['status', 'method', 'path', 'host', 'operation']}
          facts={(r) => ({ text: `${r.method} ${r.path} ${r.host} ${r.status ?? ''} ${r.description}`, status: r.status, method: r.method, path: r.path, host: r.host, operation: r.pills.operation })}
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
      <Show when={explain()} keyed>
        {(id) => <ExplainDialog base={feed.base} correlationId={id} onClose={() => setExplain(undefined)} />}
      </Show>
      <Show when={stub()} keyed>
        {(request) => <StubDialog base={feed.base} request={request} onClose={() => setStub(undefined)} />}
      </Show>
      <Show when={capture()} keyed>
        {(facts) => <CaptureDialog base={feed.base} request={facts.request} response={facts.response} onClose={() => setCapture(undefined)} />}
      </Show>
      <Show when={playground()} keyed>
        {(draft) => <PlaygroundDialog draft={draft} onClose={() => setPlayground(undefined)} />}
      </Show>
      <Show when={lint()}>
        <LintDialog base={feed.base} onClose={() => setLint(false)} onEdit={(id) => {
          setLint(false);
          const facts = expectations().find((e) => e.id === id);
          if (facts !== undefined) void editExpectation(facts, false);
        }} />
      </Show>
      <Confirm
        open={confirmDelete()}
        title={t('live.select.confirmTitle')}
        message={t('live.select.confirm', { count: chosen().size })}
        confirm={t('live.select.delete', { count: chosen().size })}
        danger
        onConfirm={() => void deleteChosen()}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
