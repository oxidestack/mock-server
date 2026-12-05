// Scenario states, as the Scenarios view shows them: names made readable, states in their natural order, the mocks
// bound to each state, and a small layered diagram of the states and the transitions seen. The server lists only
// names and current states; transitions come from the mocks (`scenarioState` → `newScenarioState`) and from what the
// view has watched happen.
import { isRecord } from './storage.ts';

export const STARTED = 'Started';
/** The state a generated LLM conversation ends in. */
export const DONE = '__done';
const LLM_PREFIX = '__llm_conv_';
const ISOLATION = '__iso=';

export interface ScenarioName {
  /** what to show */
  label: string;
  /** a conversation the server generated for an LLM mock */
  llm: boolean;
  /** `header:X-Session`: the conversation runs once per value of that header, query parameter or cookie */
  isolatedBy: string | undefined;
}

/** `__llm_conv_<uuid>[__iso=<kind>:<name>]` becomes the uuid's first 8 characters; any other name stays as it is. */
export function cleanName(name: string): ScenarioName {
  if (!name.startsWith(LLM_PREFIX)) return { label: name, llm: false, isolatedBy: undefined };
  let rest = name.slice(LLM_PREFIX.length);
  let isolatedBy: string | undefined;
  const at = rest.indexOf(ISOLATION);
  if (at >= 0) {
    isolatedBy = rest.slice(at + ISOLATION.length).replace(/^query_parameter:/, 'query:');
    rest = rest.slice(0, at);
  }
  return { label: rest.slice(0, 8) || rest, llm: true, isolatedBy };
}

function turn(state: string): number | undefined {
  const match = /^turn_(\d+)$/.exec(state);
  return match === null ? undefined : Number(match[1]);
}

/** Started first, then other names alphabetically, then `turn_N` by N, then `__done`. Duplicates dropped. */
export function orderStates(states: Iterable<string>): string[] {
  const rank = (s: string) => (s === STARTED ? 0 : s === DONE ? 3 : turn(s) === undefined ? 1 : 2);
  return [...new Set(states)].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 2) return turn(a)! - turn(b)!;
    return a.localeCompare(b);
  });
}

export interface BoundMock {
  id: string;
  /** `GET /path`, or the kind of mock when it has no HTTP request */
  label: string;
  /** the state the mock needs; undefined: any state */
  state: string | undefined;
  /** the state the mock moves the scenario to */
  next: string | undefined;
  value: Record<string, unknown>;
  truncated: boolean;
}

export interface ExpectationLike {
  id: string;
  value: Record<string, unknown>;
  truncated: boolean;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function label(value: Record<string, unknown>): string {
  const request = isRecord(value.httpRequest) ? value.httpRequest : undefined;
  if (request === undefined) return Object.keys(value).find((k) => /^(dns|grpc|binary)/.test(k)) ?? '';
  const part = (v: unknown) => (typeof v === 'string' ? v : isRecord(v) ? `${v.not === true ? '!' : ''}${String(v.value ?? '')}` : '');
  return `${part(request.method)} ${part(request.path)}`.trim();
}

/** The mocks bound to each scenario, by scenario name. */
export function boundMocks(expectations: readonly ExpectationLike[]): Map<string, BoundMock[]> {
  const out = new Map<string, BoundMock[]>();
  for (const e of expectations) {
    const name = text(e.value.scenarioName);
    if (name === undefined) continue;
    const mock: BoundMock = { id: e.id, label: label(e.value), state: text(e.value.scenarioState), next: text(e.value.newScenarioState), value: e.value, truncated: e.truncated };
    const list = out.get(name);
    if (list === undefined) out.set(name, [mock]);
    else list.push(mock);
  }
  return out;
}

export interface Transition {
  from: string;
  to: string;
}

/** Each state the scenario is known to have, with its mocks (a mock for any state is listed under every state). */
export function statesOf(current: string, mocks: readonly BoundMock[], seen: readonly Transition[] = []): { state: string; mocks: BoundMock[] }[] {
  const names = new Set<string>([STARTED, current]);
  for (const m of mocks) {
    if (m.state !== undefined) names.add(m.state);
    if (m.next !== undefined) names.add(m.next);
  }
  for (const t of seen) names.add(t.from).add(t.to);
  return orderStates(names).map((state) => ({ state, mocks: mocks.filter((m) => m.state === undefined || m.state === state) }));
}

/** The transitions the mocks declare, then the ones seen, each once. */
export function transitionsOf(mocks: readonly BoundMock[], seen: readonly Transition[] = []): Transition[] {
  const out: Transition[] = [];
  const keys = new Set<string>();
  const add = (from: string, to: string) => {
    const key = `${from}\u0000${to}`;
    if (from === to || keys.has(key)) return;
    keys.add(key);
    out.push({ from, to });
  };
  for (const m of mocks) if (m.state !== undefined && m.next !== undefined) add(m.state, m.next);
  for (const t of seen) add(t.from, t.to);
  return out;
}

export interface GraphNode {
  state: string;
  x: number;
  y: number;
}

export interface Graph {
  nodes: GraphNode[];
  edges: (Transition & { back: boolean })[];
  width: number;
  height: number;
}

export const NODE_WIDTH = 120;
export const NODE_HEIGHT = 32;
const GAP_X = 48;
const GAP_Y = 20;

/**
 * Layers by the distance from Started over the transitions (breadth first, so cycles end), one column per layer, the
 * states of a layer stacked in their natural order. A state nothing reaches sits in the column after the last.
 */
export function layout(states: readonly string[], transitions: readonly Transition[]): Graph {
  const order = orderStates(states);
  const layer = new Map<string, number>();
  const start = order.includes(STARTED) ? STARTED : order[0];
  if (start !== undefined) {
    layer.set(start, 0);
    const queue = [start];
    while (queue.length > 0) {
      const s = queue.shift()!;
      for (const t of transitions) {
        if (t.from !== s || layer.has(t.to) || !order.includes(t.to)) continue;
        layer.set(t.to, layer.get(s)! + 1);
        queue.push(t.to);
      }
    }
  }
  const last = Math.max(-1, ...layer.values());
  for (const s of order) if (!layer.has(s)) layer.set(s, last + 1);
  const columns = new Map<number, string[]>();
  for (const s of order) {
    const l = layer.get(s)!;
    const column = columns.get(l);
    if (column === undefined) columns.set(l, [s]);
    else column.push(s);
  }
  const nodes: GraphNode[] = [];
  for (const [l, column] of columns) column.forEach((state, i) => nodes.push({ state, x: l * (NODE_WIDTH + GAP_X), y: i * (NODE_HEIGHT + GAP_Y) }));
  const at = new Map(nodes.map((n) => [n.state, n]));
  const edges = transitions.filter((t) => at.has(t.from) && at.has(t.to)).map((t) => ({ ...t, back: at.get(t.to)!.x <= at.get(t.from)!.x }));
  const width = Math.max(NODE_WIDTH, ...nodes.map((n) => n.x + NODE_WIDTH));
  const height = Math.max(NODE_HEIGHT, ...nodes.map((n) => n.y + NODE_HEIGHT));
  return { nodes, edges, width, height };
}

/** A timed transition the view scheduled: what it moves to, and when. */
export interface Pending {
  next: string;
  /** epoch milliseconds */
  at: number;
}

/** Seconds left, with one decimal, never below zero. */
export function secondsLeft(pending: Pending, now: number): string {
  return (Math.max(0, pending.at - now) / 1000).toFixed(1);
}

/** The body of `PUT /mockserver/scenario/<name>`: the state, and a timed transition when both delay and next are set. */
export function setStateBody(state: string, delayMs: string, next: string): Record<string, unknown> {
  const body: Record<string, unknown> = { state: state.trim() };
  const delay = Number(delayMs.trim());
  if (delayMs.trim() !== '' && Number.isInteger(delay) && delay > 0 && next.trim() !== '') {
    body.transitionAfterMs = delay;
    body.nextState = next.trim();
  }
  return body;
}

/** `scenario/<name>` with the name escaped for a path segment. */
export function scenarioPath(name: string, trigger = false): string {
  return `scenario/${encodeURIComponent(name)}${trigger ? '/trigger' : ''}`;
}
