// Trace: the LLM traffic of the live feed as lanes, one per agent run (a conversation mock's session, else an
// upstream host), each with its requests on a timeline, the run's merged conversation and, on demand, the server's
// call graph of the run as Mermaid. Compare puts two runs side by side: step by step in the browser, or as the
// server's prompt-level diff with token and cost deltas.
import { createMemo, createResource, createSignal, For, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { CostChip, ScriptedTurns } from '../../kit/Llm.tsx';
import { toast } from '../../kit/toast.ts';
import { laneCost } from '../../lib/llmCost.ts';
import { storedConversations } from '../../lib/llm.ts';
import { conversationNamed } from '../../lib/scripted.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { McpSession } from '../../lib/kinds.ts';
import {
  compareRuns,
  conversationMocks,
  explainArguments,
  type GraphLayout,
  type Lane,
  laneMatches,
  lanes as lanesOf,
  layoutGraph,
  BOX,
  mergedConversation,
  mermaidOf,
  readServerDiff,
} from '../../lib/sessions.ts';
import { isRecord } from '../../lib/storage.ts';
import type { Row } from '../../lib/frame.ts';
import { combineTraffic, masked, type TrafficRow, trafficRow } from '../../lib/traffic.ts';
import { conversation, type Turn } from '../../lib/trafficDetail.ts';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { createFilterPanel, LiveFilter, LiveNotices } from '../dashboard/Notices.tsx';
import './sessions.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

type Json = Record<string, unknown>;

function copy(text: string): void {
  void navigator.clipboard.writeText(text).then(
    () => toast(t('trace.copied'), 'success'),
    () => toast(t('trace.copyFailed'), 'error'),
  );
}

function laneTitle(lane: Lane): string {
  if (lane.basis === 'unscoped') return t('trace.unscoped');
  if (lane.basis === 'host') return t('trace.host', { host: lane.name });
  return lane.isolationValue === '' ? lane.name : t('trace.session', { name: lane.name, value: lane.isolationValue });
}

function Turns(props: { turns: Turn[] }) {
  return (
    <ol class="trace-turns">
      <For each={props.turns}>
        {(turn) => (
          <li class={`trace-turn trace-turn-${turn.role}`}>
            <span class="chip">{turn.role}</span>
            <Show when={turn.tool}>
              <span class="chip">{turn.tool}</span>
            </Show>
            <pre class="part-text">{turn.text}</pre>
          </li>
        )}
      </For>
    </ol>
  );
}

function RequestChip(props: { row: TrafficRow; open: boolean; toggle: () => void }) {
  return (
    <button type="button" class="chip chip-button trace-chip" aria-expanded={props.open} onClick={() => props.toggle()}>
      <span class="time">{props.row.time}</span>
      <Show when={props.row.status !== undefined}>
        <span class={`status status-${String(props.row.status).charAt(0)}xx`}>{props.row.status}</span>
      </Show>
      <Show when={props.row.tokens}>{(tokens) => <span class="muted">{t('trace.tokensShort', { total: tokens().total ?? 0 })}</span>}</Show>
    </button>
  );
}

const KINDS = ['user', 'assistant', 'tool', 'system', 'tool_call'];

/** The run's call graph as an SVG: messages down the left, each assistant message's tool calls on its right. */
function GraphDrawing(props: { layout: GraphLayout }) {
  const pad = 8;
  const clip = (text: string) => (text.length > 30 ? `${text.slice(0, 29)}…` : text);
  return (
    <div class="trace-graph-scroll">
      <svg
        class="trace-graph-svg"
        role="img"
        aria-label={t('trace.graph.drawn')}
        width={props.layout.width + pad * 2}
        height={props.layout.height + pad * 2}
        viewBox={`${-pad} ${-pad} ${props.layout.width + pad * 2} ${props.layout.height + pad * 2}`}
      >
        <defs>
          <marker id="trace-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" class="trace-arrow-head" />
          </marker>
        </defs>
        <For each={props.layout.links}>{(link) => <path class={`trace-link trace-link-${link.kind}`} d={link.path} marker-end="url(#trace-arrow)" />}</For>
        <For each={props.layout.boxes}>
          {(box) => (
            <g class={`trace-box trace-box-${KINDS.includes(box.kind) ? box.kind : 'other'}`} transform={`translate(${box.x} ${box.y})`}>
              <title>{`${box.kind}: ${box.label}`}</title>
              <rect width={BOX.width} height={BOX.height} rx="5" />
              <text x="9" y={BOX.height / 2} dominant-baseline="central">
                <tspan class="trace-box-kind">{box.kind.replace('_', ' ')} </tspan>
                {clip(box.label)}
              </text>
            </g>
          )}
        </For>
      </svg>
    </div>
  );
}

function Graph(props: { base: string; lane: Lane }) {
  const session = new McpSession(async (body, id) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (id !== undefined) headers['Mcp-Session-Id'] = id;
    const answer = await call(props.base, 'mcp', { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: answer.status, session: answer.headers.get('mcp-session-id'), json: json(answer) };
  });
  const [graph] = createResource(async (): Promise<{ ok: true; source: string; tools: string[]; layout: GraphLayout } | { ok: false; error: string }> => {
    try {
      const answer = await session.call('explain_agent_run', explainArguments(props.lane));
      const result = isRecord(answer) && isRecord(answer.result) ? answer.result : undefined;
      const text = Array.isArray(result?.content) ? result.content.find((c): c is Json => isRecord(c) && c.type === 'text') : undefined;
      const parsed = typeof text?.text === 'string' ? (JSON.parse(text.text) as unknown) : undefined;
      if (!isRecord(parsed)) return { ok: false, error: t('trace.graph.failed') };
      if (typeof parsed.error === 'string' || typeof parsed.message === 'string') return { ok: false, error: String(parsed.error ?? parsed.message) };
      return { ok: true, source: mermaidOf(parsed.callGraph), layout: layoutGraph(parsed.callGraph), tools: Array.isArray(parsed.toolCallSequence) ? parsed.toolCallSequence.map(String) : [] };
    } catch {
      return { ok: false, error: t('trace.graph.failed') };
    }
  });
  return (
    <section class="trace-graph" aria-label={t('trace.graph.title')}>
      <Show when={graph()} fallback={<p class="muted">{t('trace.loading')}</p>}>
        {(result) => (
          <Show when={((r) => (r.ok ? r : undefined))(result())} fallback={<p class="banner banner-bad" role="alert">{((r) => (r.ok ? '' : r.error))(result())}</p>}>
            {(ok) => (
              <>
                <p>{ok().tools.length === 0 ? t('trace.graph.noTools') : t('trace.graph.tools', { tools: ok().tools.join(' → ') })}</p>
                <Show when={ok().layout.boxes.length > 0}>
                  <GraphDrawing layout={ok().layout} />
                </Show>
                <p class="muted">{t('trace.graph.note')}</p>
                <div class="detail-actions">
                  <button type="button" class="button" onClick={() => copy(ok().source)}>
                    {t('trace.graph.copy')}
                  </button>
                </div>
                <pre class="part-json" aria-label={t('trace.graph.source')}>{ok().source}</pre>
              </>
            )}
          </Show>
        )}
      </Show>
    </section>
  );
}

function LaneView(props: { base: string; lane: Lane }) {
  const [openRow, setOpenRow] = createSignal<string | undefined>();
  const [showConversation, setShowConversation] = createSignal(false);
  const [showGraph, setShowGraph] = createSignal(false);
  const [showScript, setShowScript] = createSignal(false);
  const feed = useFeed();
  const script = createMemo(() => (props.lane.basis === 'scenario' ? conversationNamed(storedConversations(feed.data().activeExpectations.map((row) => row.value)), props.lane.name) : undefined));
  const cost = createMemo(() => laneCost(props.lane.rows));
  const merged = createMemo(() => mergedConversation(props.lane));
  const opened = () => props.lane.rows.find((r) => r.key === openRow());
  return (
    <section class="trace-lane" aria-label={laneTitle(props.lane)}>
      <header class="trace-lane-head">
        <h2 class="section-title">{laneTitle(props.lane)}</h2>
        <span class="chip">{t('trace.requests', { count: props.lane.rows.length })}</span>
        <span class="chip">{t('trace.tokens', { total: props.lane.tokens })}</span>
        <CostChip usd={cost().priced > 0 ? cost().usd : undefined} unpriced={cost().unpriced} />
        <button type="button" class="button" aria-pressed={showConversation()} onClick={() => setShowConversation(!showConversation())}>
          {t('trace.conversation')}
        </button>
        <Show when={script()}>
          <button type="button" class="button" aria-pressed={showScript()} onClick={() => setShowScript(!showScript())}>
            {t('trace.scripted')}
          </button>
        </Show>
        <button type="button" class="button" aria-pressed={showGraph()} onClick={() => setShowGraph(!showGraph())}>
          {t('trace.graph.open')}
        </button>
      </header>
      <div class="trace-timeline" role="group" aria-label={t('trace.timeline')}>
        <For each={props.lane.rows}>{(row) => <RequestChip row={row} open={openRow() === row.key} toggle={() => setOpenRow(openRow() === row.key ? undefined : row.key)} />}</For>
      </div>
      <Show when={opened()} keyed>
        {(row) => {
          const turns = conversation(row.request, row.response);
          return (
            <div class="trace-request">
              <p class="muted">
                <code>
                  {row.method} {row.path}
                </code>{' '}
                {row.model}
              </p>
              <Show when={turns.length > 0} fallback={<pre class="part-json">{JSON.stringify({ httpRequest: masked(row.request), httpResponse: row.response }, null, 2)}</pre>}>
                <Turns turns={turns} />
              </Show>
            </div>
          );
        }}
      </Show>
      <Show when={showConversation()}>
        <Show when={merged().divergedAt !== undefined}>
          <p class="banner banner-warn" role="status">
            {t('trace.diverged', { n: (merged().divergedAt ?? 0) + 1 })}
          </p>
        </Show>
        <Turns turns={merged().turns} />
      </Show>
      <Show when={showScript()}>
        <ScriptedTurns conversation={script()} class="trace-scripted" />
      </Show>
      <Show when={showGraph()}>
        <Graph base={props.base} lane={props.lane} />
      </Show>
    </section>
  );
}

function Compare(props: { base: string; lanes: Lane[] }) {
  const [first, setFirst] = createSignal(props.lanes[0]?.key ?? '');
  const [second, setSecond] = createSignal(props.lanes[1]?.key ?? '');
  const [mode, setMode] = createSignal<'structure' | 'server'>('structure');
  const a = () => props.lanes.find((l) => l.key === first());
  const b = () => props.lanes.find((l) => l.key === second());
  const structural = createMemo(() => (a() !== undefined && b() !== undefined ? compareRuns(a()!, b()!) : undefined));
  const [serverDiff, setServerDiff] = createSignal<ReturnType<typeof readServerDiff> | { error: string } | undefined>();
  const runServer = async () => {
    setServerDiff(undefined);
    const side = (lane: Lane | undefined) => (lane === undefined || lane.host === '' ? {} : { host: lane.host });
    const reply = await call(props.base, 'llm/diffRuns', { method: 'PUT', body: JSON.stringify({ before: side(a()), after: side(b()) }) });
    const read = reply.status === 200 ? readServerDiff(json(reply)) : undefined;
    setServerDiff(read ?? { error: reply.text.trim() || `HTTP ${reply.status}` });
  };
  const picker = (label: string, value: () => string, set: (key: string) => void) => (
    <label class="field">
      <span>{label}</span>
      <select value={value()} onChange={(e) => set(e.currentTarget.value)}>
        <For each={props.lanes}>{(lane) => <option value={lane.key}>{laneTitle(lane)}</option>}</For>
      </select>
    </label>
  );
  return (
    <Show when={props.lanes.length >= 2} fallback={<p class="muted">{t('trace.compare.needTwo')}</p>}>
      <div class="trace-compare-head">
        {picker(t('trace.compare.first'), first, setFirst)}
        {picker(t('trace.compare.second'), second, setSecond)}
        <div class="tabs" role="tablist" aria-label={t('trace.compare.mode')}>
          <button type="button" role="tab" class="tab" aria-selected={mode() === 'structure'} onClick={() => setMode('structure')}>
            {t('trace.compare.structure')}
          </button>
          <button type="button" role="tab" class="tab" aria-selected={mode() === 'server'} onClick={() => setMode('server')}>
            {t('trace.compare.server')}
          </button>
        </div>
      </div>
      <Show when={mode() === 'structure' && structural()}>
        {(result) => (
          <>
            <p class={`banner ${result().same ? 'banner-ok' : 'banner-warn'}`} role="status">
              {result().same ? t('trace.compare.same') : t('trace.compare.divergesAt', { n: (result().firstDivergence ?? 0) + 1 })}
            </p>
            <table class="table trace-steps">
              <thead>
                <tr>
                  <th scope="col">{t('trace.compare.step')}</th>
                  <th scope="col">{t('trace.compare.firstRun')}</th>
                  <th scope="col">{t('trace.compare.secondRun')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={result().steps}>
                  {(step, i) => (
                    <tr classList={{ 'trace-differs': step.differs }}>
                      <td>{i() + 1}</td>
                      <For each={[step.a, step.b]}>
                        {(side) => (
                          <td>
                            <Show when={side} fallback={<span class="muted">{t('trace.compare.none')}</span>}>
                              {(s) => (
                                <>
                                  <div>{s().tools === '' ? t('trace.compare.answer') : t('trace.compare.calls', { tools: s().tools })}</div>
                                  <div class="muted trace-prompt">{s().prompt}</div>
                                  <Show when={s().tokens !== undefined}>
                                    <div class="muted">{t('trace.tokens', { total: s().tokens ?? 0 })}</div>
                                  </Show>
                                </>
                              )}
                            </Show>
                          </td>
                        )}
                      </For>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </>
        )}
      </Show>
      <Show when={mode() === 'server'}>
        <p class="muted">{t('trace.compare.serverNote')}</p>
        <button type="button" class="button button-primary" onClick={() => void runServer()}>
          {t('trace.compare.run')}
        </button>
        <Show when={serverDiff()} keyed>
          {(diff) => (
            <Show when={!('error' in diff) && diff} fallback={<p class="banner banner-bad" role="alert">{'error' in diff ? diff.error : ''}</p>}>
              {(ok) => (
                <div class="trace-server-diff" role="region" aria-label={t('trace.compare.serverResult')}>
                  <p role="status">{ok().promptChanged ? t('trace.compare.promptChanged') : t('trace.compare.promptSame')}</p>
                  <Show when={ok().tokens}>
                    {(tokens) => (
                      <p>
                        {t('trace.compare.tokenDelta', {
                          inputBefore: tokens().inputBefore,
                          inputAfter: tokens().inputAfter,
                          outputBefore: tokens().outputBefore,
                          outputAfter: tokens().outputAfter,
                        })}{' '}
                        {t('trace.compare.costDelta', { before: tokens().costBefore, after: tokens().costAfter })}
                      </p>
                    )}
                  </Show>
                  <Show when={ok().toolCallsAdded.length > 0}>
                    <p>{t('trace.compare.toolsAdded', { tools: ok().toolCallsAdded.join(', ') })}</p>
                  </Show>
                  <Show when={ok().toolCallsRemoved.length > 0}>
                    <p>{t('trace.compare.toolsRemoved', { tools: ok().toolCallsRemoved.join(', ') })}</p>
                  </Show>
                  <Show when={ok().messageDiffs.some((d) => d.change !== 'UNCHANGED')}>
                    <table class="table">
                      <thead>
                        <tr>
                          <th scope="col">{t('trace.compare.role')}</th>
                          <th scope="col">{t('trace.compare.before')}</th>
                          <th scope="col">{t('trace.compare.after')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={ok().messageDiffs.filter((d) => d.change !== 'UNCHANGED')}>
                          {(d) => (
                            <tr>
                              <td>{d.role}</td>
                              <td class="diff-removed">{d.before ?? ''}</td>
                              <td class="diff-added">{d.after ?? ''}</td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </Show>
                </div>
              )}
            </Show>
          )}
        </Show>
      </Show>
    </Show>
  );
}

export default function Trace() {
  const feed = useFeed();
  const [tab, setTab] = createSignal<'traces' | 'compare'>('traces');
  const [filter, setFilter] = createSignal('');
  const filterPanel = createFilterPanel();
  // one traffic row per feed row object: an unchanged row is not read again
  const cache = new WeakMap<Row, TrafficRow | undefined>();
  const read = (row: Row, source: 'received' | 'proxied') => {
    if (!cache.has(row)) cache.set(row, trafficRow(row, source));
    return cache.get(row);
  };
  const rows = createMemo(() => combineTraffic(feed.data().recordedRequests, feed.data().proxiedRequests, read));
  const mocks = createMemo(() => conversationMocks(feed.data().activeExpectations.map((row) => row.value)));
  const all = createMemo(() => lanesOf(rows(), mocks()));
  const shown = createMemo(() => all().filter((lane) => laneMatches(lane, filter())));
  // lanes are drawn by key, so a lane keeps its open request and panels while new frames arrive
  const keys = createMemo(() => shown().map((lane) => lane.key), undefined, { equals: (a, b) => a.length === b.length && a.every((k, i) => k === b[i]) });
  return (
    <section class="page trace">
      <h1>{t('view.sessions.title')}</h1>
      <div class="tabs" role="tablist" aria-label={t('trace.tabs')}>
        <button type="button" role="tab" class="tab" aria-selected={tab() === 'traces'} onClick={() => setTab('traces')}>
          {t('trace.tab.traces')}
        </button>
        <button type="button" role="tab" class="tab" aria-selected={tab() === 'compare'} onClick={() => setTab('compare')}>
          {t('trace.tab.compare')}
        </button>
      </div>
      <LiveNotices panel={filterPanel} />
      <LiveFilter panel={filterPanel} />
      <Show when={tab() === 'traces'} fallback={<Compare base={feed.base} lanes={all()} />}>
        <div class="trace-head">
          <span class="chip">{t('trace.active', { count: all().length })}</span>
          <input type="search" aria-label={t('trace.filter')} placeholder={t('trace.filterHint')} value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
        </div>
        <Show when={shown().length > 0} fallback={<p class="muted">{all().length === 0 ? t('trace.empty') : t('trace.noMatch')}</p>}>
          <For each={keys()}>{(key) => <Show when={all().find((lane) => lane.key === key)}>{(lane) => <LaneView base={feed.base} lane={lane()} />}</Show>}</For>
        </Show>
      </Show>
    </section>
  );
}
