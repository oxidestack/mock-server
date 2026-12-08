// Trace: LLM traffic grouped into lanes, one per agent run. A request belongs to the conversation mock whose path it
// called (scenario names `__llm_conv_<name>`, with `__iso=<source>:<name>` when each session is told apart by a
// header, query parameter or cookie value), one lane per isolation value; else to its upstream host; else to the
// unscoped lane. A lane's conversation is merged across its requests (each request carries the conversation so far),
// two runs are compared structurally in the browser, and the server's call graph is written as Mermaid.
import { isRecord } from './storage.ts';
import { entries, headerValue, type TrafficRow } from './traffic.ts';
import { conversation, type Turn } from './trafficDetail.ts';

type Json = Record<string, unknown>;

export const CONVERSATION_PREFIX = '__llm_conv_';
export type IsolationSource = 'header' | 'query_parameter' | 'cookie';

export interface ConversationMock {
  scenario: string;
  /** the scenario name without its prefix and isolation suffix */
  name: string;
  path: string;
  isolation: { source: IsolationSource; name: string } | undefined;
}

/** The conversation mocks among the active expectations, one per scenario. */
export function conversationMocks(expectations: readonly unknown[]): ConversationMock[] {
  const out = new Map<string, ConversationMock>();
  for (const e of expectations) {
    if (!isRecord(e) || typeof e.scenarioName !== 'string' || !e.scenarioName.startsWith(CONVERSATION_PREFIX) || out.has(e.scenarioName)) continue;
    const request = isRecord(e.httpRequest) ? e.httpRequest : {};
    const iso = /__iso=(header|query_parameter|cookie):(.+)$/.exec(e.scenarioName);
    const name = e.scenarioName.slice(CONVERSATION_PREFIX.length).replace(/__iso=.*$/, '');
    out.set(e.scenarioName, {
      scenario: e.scenarioName,
      name,
      path: typeof request.path === 'string' ? request.path : '',
      isolation: iso === null ? undefined : { source: iso[1] as IsolationSource, name: iso[2]! },
    });
  }
  return [...out.values()];
}

function isolationValue(request: Json, isolation: { source: IsolationSource; name: string }): string {
  const wanted = isolation.name.toLowerCase();
  if (isolation.source === 'header') return headerValue(request, isolation.name);
  const pairs = entries(isolation.source === 'cookie' ? request.cookies : request.queryStringParameters);
  return pairs.find(([n]) => n.toLowerCase() === wanted)?.[1] ?? '';
}

export interface Lane {
  key: string;
  basis: 'scenario' | 'host' | 'unscoped';
  /** the scenario's name, or the host */
  name: string;
  /** the isolation value a scenario lane is for */
  isolationValue: string;
  isolation: { source: IsolationSource; name: string } | undefined;
  host: string;
  path: string;
  /** oldest first */
  rows: TrafficRow[];
  tokens: number;
}

function isLlm(row: TrafficRow): boolean {
  return row.kind !== 'http' && row.kind !== 'mcp';
}

/** The LLM rows as lanes, in the order their first request arrived. */
export function lanes(rows: readonly TrafficRow[], mocks: readonly ConversationMock[]): Lane[] {
  const out = new Map<string, Lane>();
  for (const row of rows) {
    if (!isLlm(row)) continue;
    const mock = mocks.find((m) => m.path !== '' && (m.path === row.path || safeRegex(m.path)?.test(row.path)));
    let key: string;
    let lane: Omit<Lane, 'rows' | 'tokens'>;
    if (mock !== undefined) {
      const value = mock.isolation === undefined ? '' : isolationValue(row.request, mock.isolation);
      key = `scenario:${mock.scenario}:${value}`;
      lane = { key, basis: 'scenario', name: mock.name, isolationValue: value, isolation: mock.isolation, host: row.host, path: row.path };
    } else if (row.host !== '') {
      key = `host:${row.host}`;
      lane = { key, basis: 'host', name: row.host, isolationValue: '', isolation: undefined, host: row.host, path: row.path };
    } else {
      key = 'unscoped';
      lane = { key, basis: 'unscoped', name: '', isolationValue: '', isolation: undefined, host: '', path: row.path };
    }
    const existing = out.get(key) ?? { ...lane, rows: [], tokens: 0 };
    existing.rows.push(row);
    existing.tokens += row.tokens?.total ?? 0;
    out.set(key, existing);
  }
  return [...out.values()];
}

function safeRegex(pattern: string): RegExp | undefined {
  try {
    return new RegExp(`^${pattern}$`);
  } catch {
    return undefined;
  }
}

/** True when the filter's words appear in the lane's name, isolation value or host. */
export function laneMatches(lane: Lane, filter: string): boolean {
  const words = filter.toLowerCase().split(/\s+/).filter((w) => w !== '');
  const text = `${lane.name} ${lane.isolationValue} ${lane.host}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

const sameTurn = (a: Turn, b: Turn) => a.role === b.role && a.text === b.text && a.tool === b.tool;

/**
 * The lane's conversation across its requests: each request sends the conversation so far, so the turns are the
 * longest request's with every answer after it. When a request's history is not an extension of the one before, the
 * run diverged (a retry or an edited history): `divergedAt` is the request's index.
 */
export function mergedConversation(lane: Lane): { turns: Turn[]; divergedAt: number | undefined } {
  let turns: Turn[] = [];
  let sent = 0;
  let divergedAt: number | undefined;
  lane.rows.forEach((row, index) => {
    const next = conversation(row.request, row.response);
    // what the previous request sent must open this one's history
    const shared = Math.min(sent, next.length);
    let prefix = 0;
    while (prefix < shared && sameTurn(turns[prefix]!, next[prefix]!)) prefix++;
    const diverged = index > 0 && prefix < shared;
    if (diverged && divergedAt === undefined) divergedAt = index;
    if (diverged || next.length >= turns.length) {
      turns = next;
      sent = row.response === undefined ? next.length : Math.max(0, next.length - 1);
    }
  });
  return { turns, divergedAt };
}

export interface RunStep {
  /** the tool calls the answer made, or '' for a plain answer */
  tools: string;
  /** the last user or tool turn the request sent */
  prompt: string;
  tokens: number | undefined;
}

/** One step per request: what was asked last, what the answer called, the tokens. */
export function runSteps(lane: Lane): RunStep[] {
  return lane.rows.map((row) => {
    const turns = conversation(row.request, row.response);
    const answerFrom = row.response === undefined ? turns.length : turns.length - 1;
    const asked = turns.slice(0, Math.max(0, answerFrom)).filter((t) => t.role !== 'assistant' && t.role !== 'system');
    const answer = row.response === undefined ? undefined : turns[turns.length - 1];
    return { tools: answer?.role === 'assistant' ? (answer.tool ?? '') : '', prompt: asked[asked.length - 1]?.text ?? '', tokens: row.tokens?.total };
  });
}

export interface RunComparison {
  same: boolean;
  /** the first step where the runs differ in prompt or tool calls, or in length */
  firstDivergence: number | undefined;
  steps: { a: RunStep | undefined; b: RunStep | undefined; differs: boolean }[];
}

/** Two runs step by step, in the browser. */
export function compareRuns(a: Lane, b: Lane): RunComparison {
  const left = runSteps(a);
  const right = runSteps(b);
  const steps: RunComparison['steps'] = [];
  let firstDivergence: number | undefined;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i];
    const y = right[i];
    const differs = x === undefined || y === undefined || x.tools !== y.tools || x.prompt !== y.prompt;
    if (differs && firstDivergence === undefined) firstDivergence = i;
    steps.push({ a: x, b: y, differs });
  }
  return { same: firstDivergence === undefined, firstDivergence, steps };
}

const MERMAID_SHAPES: Readonly<Record<string, [string, string]>> = { USER: ['([', '])'], ASSISTANT: ['[', ']'], TOOL: ['[[', ']]'], SYSTEM: ['{{', '}}'], TOOL_CALL: ['>', ']'] };

/** `explain_agent_run`'s `callGraph` (`nodes` with id, kind, label; `edges` with from, to, kind) as a Mermaid flowchart. */
export function mermaidOf(graph: unknown): string {
  if (!isRecord(graph) || !Array.isArray(graph.nodes)) return '';
  const lines = ['flowchart TB'];
  const quote = (text: string) => `"${text.replace(/"/g, '#quot;')}"`;
  for (const node of graph.nodes) {
    if (!isRecord(node) || typeof node.id !== 'string') continue;
    const [open, close] = MERMAID_SHAPES[String(node.kind).toUpperCase()] ?? ['[', ']'];
    lines.push(`  ${node.id}${open}${quote(`${String(node.kind ?? '').toLowerCase()}: ${String(node.label ?? '')}`)}${close}`);
  }
  for (const edge of Array.isArray(graph.edges) ? graph.edges : []) {
    if (!isRecord(edge) || typeof edge.from !== 'string' || typeof edge.to !== 'string') continue;
    const kind = typeof edge.kind === 'string' ? edge.kind.toLowerCase() : '';
    const arrow = kind === 'next' ? '-->' : `-. ${kind} .->`;
    lines.push(`  ${edge.from} ${arrow} ${edge.to}`);
  }
  return lines.join('\n');
}

/** The arguments of `explain_agent_run` for a lane: its path, and its isolation when it has one. */
export function explainArguments(lane: Lane): Json {
  const args: Json = { provider: 'AUTO' };
  if (lane.path !== '') args.path = lane.path;
  if (lane.isolation !== undefined && lane.isolationValue !== '') {
    args.isolationType = lane.isolation.source;
    args.isolationKey = lane.isolation.name;
    args.isolationValue = lane.isolationValue;
  }
  return args;
}

export interface ServerRunDiff {
  promptChanged: boolean;
  messageDiffs: { change: string; role: string; before: string | undefined; after: string | undefined }[];
  toolCallsAdded: string[];
  toolCallsRemoved: string[];
  tokens: { inputBefore: number; inputAfter: number; outputBefore: number; outputAfter: number; costBefore: number; costAfter: number } | undefined;
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);
const n = (value: unknown): number => (typeof value === 'number' ? value : 0);

/** `PUT /mockserver/llm/diffRuns`'s answer. */
export function readServerDiff(answer: unknown): ServerRunDiff | undefined {
  if (!isRecord(answer) || typeof answer.promptChanged !== 'boolean') return undefined;
  const t = isRecord(answer.tokenDelta) ? answer.tokenDelta : undefined;
  return {
    promptChanged: answer.promptChanged,
    messageDiffs: (Array.isArray(answer.messageDiffs) ? answer.messageDiffs : []).filter(isRecord).map((d) => ({
      change: String(d.changeType ?? ''),
      role: String(d.role ?? ''),
      before: typeof d.beforeText === 'string' ? d.beforeText : undefined,
      after: typeof d.afterText === 'string' ? d.afterText : undefined,
    })),
    toolCallsAdded: strings(answer.toolCallsAdded),
    toolCallsRemoved: strings(answer.toolCallsRemoved),
    tokens:
      t === undefined
        ? undefined
        : { inputBefore: n(t.inputTokensBefore), inputAfter: n(t.inputTokensAfter), outputBefore: n(t.outputTokensBefore), outputAfter: n(t.outputTokensAfter), costBefore: n(t.costUsdBefore), costAfter: n(t.costUsdAfter) },
  };
}

export interface GraphBox {
  id: string;
  kind: string;
  label: string;
  x: number;
  y: number;
}
export interface GraphLink {
  kind: 'next' | 'invokes' | 'result';
  /** an SVG path from one box's edge to the other's */
  path: string;
}
export interface GraphLayout {
  boxes: GraphBox[];
  links: GraphLink[];
  width: number;
  height: number;
}

export const BOX = { width: 230, height: 30, gapY: 18, gapX: 70 } as const;

/**
 * `explain_agent_run`'s `callGraph` laid out for an SVG: the messages run down the left column in order, and each
 * assistant message's tool calls stand to its right, one row apiece; a result edge returns from a call to the tool
 * message that answered it.
 */
export function layoutGraph(graph: unknown): GraphLayout {
  const empty: GraphLayout = { boxes: [], links: [], width: 0, height: 0 };
  if (!isRecord(graph) || !Array.isArray(graph.nodes)) return empty;
  const nodes = graph.nodes.filter((n): n is Json & { id: string } => isRecord(n) && typeof n.id === 'string');
  const edges = (Array.isArray(graph.edges) ? graph.edges : []).filter((e): e is Json & { from: string; to: string } => isRecord(e) && typeof e.from === 'string' && typeof e.to === 'string');
  const isCall = (n: Json) => String(n.kind).toUpperCase() === 'TOOL_CALL';
  const callsOf = (id: string) => edges.filter((e) => e.from === id && String(e.kind).toUpperCase() === 'INVOKES').map((e) => e.to);
  const pitch = BOX.height + BOX.gapY;
  const boxes = new Map<string, GraphBox>();
  let row = 0;
  for (const node of nodes) {
    if (isCall(node)) continue;
    const calls = callsOf(node.id);
    boxes.set(node.id, { id: node.id, kind: String(node.kind ?? '').toLowerCase(), label: String(node.label ?? ''), x: 0, y: row * pitch });
    calls.forEach((call, i) => {
      const target = nodes.find((n) => n.id === call);
      if (target !== undefined) boxes.set(call, { id: call, kind: 'tool_call', label: String(target.label ?? ''), x: BOX.width + BOX.gapX, y: (row + i) * pitch });
    });
    row += Math.max(1, calls.length);
  }
  // a call nobody invokes (not produced by the server today) still gets a row, so no node is dropped
  for (const node of nodes) {
    if (boxes.has(node.id)) continue;
    boxes.set(node.id, { id: node.id, kind: String(node.kind ?? '').toLowerCase(), label: String(node.label ?? ''), x: BOX.width + BOX.gapX, y: row++ * pitch });
  }
  const links: GraphLink[] = [];
  for (const edge of edges) {
    const a = boxes.get(edge.from);
    const b = boxes.get(edge.to);
    if (a === undefined || b === undefined) continue;
    const kind = String(edge.kind).toLowerCase();
    const mid = (box: GraphBox) => box.y + BOX.height / 2;
    if (a.x === b.x) {
      links.push({ kind: 'next', path: `M${a.x + BOX.width / 2} ${a.y + BOX.height}V${b.y}` });
    } else if (a.x < b.x) {
      links.push({ kind: 'invokes', path: `M${a.x + BOX.width} ${mid(a)}H${b.x}` });
    } else {
      // a result: from the call's left edge round to the message's right edge
      const x1 = a.x;
      const x2 = b.x + BOX.width;
      const half = (x1 - x2) / 2;
      links.push({ kind: kind === 'result' ? 'result' : 'next', path: `M${x1} ${mid(a)}C${x1 - half} ${mid(a)} ${x2 + half} ${mid(b)} ${x2} ${mid(b)}` });
    }
  }
  const all = [...boxes.values()];
  const wide = all.some((b) => b.x > 0);
  return {
    boxes: all,
    links,
    width: wide ? BOX.width * 2 + BOX.gapX : BOX.width,
    height: all.length === 0 ? 0 : Math.max(...all.map((b) => b.y)) + BOX.height,
  };
}
