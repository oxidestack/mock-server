// What the live view shows of each row: the facts a one-line summary and the search need, read from the frame's
// shapes. Log rows are entries `{key, value: {description, style, messageParts, timestamp}}` or groups
// `{key, correlationId, group, value: entry[]}`; expectation rows `{key, description, value: expectation}`; request
// rows `{key, description, value: {httpRequest, httpResponse?}, timestamp, correlationId}`.
import type { Row } from './frame.ts';
import { isRecord } from './storage.ts';
import { bodyJson, headerValue, isGraphql } from './traffic.ts';

export interface MessagePart {
  key: string;
  value: unknown;
  json?: boolean;
  argument?: boolean;
  because?: boolean;
  /** where the feed cut the part's body short; see `truncationOf` */
  truncatedBody?: unknown;
}

/** What a message in the live feed says about the request's tracing and GraphQL operation. */
export interface Pills {
  /** the W3C trace id of a `traceparent` header */
  traceId: string | undefined;
  /** the whole `traceparent` value */
  traceParent: string | undefined;
  /** the GraphQL operation's name; `''` for an anonymous one; undefined when the request is no GraphQL call */
  operation: string | undefined;
}

/** `00-<trace id>-<parent id>-<flags>`: the trace id and the whole value, when the header is one. */
export function traceOf(request: Record<string, unknown>): { traceId: string; traceParent: string } | undefined {
  const value = headerValue(request, 'traceparent').trim();
  const match = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i.exec(value);
  return match === null ? undefined : { traceId: match[1]!.toLowerCase(), traceParent: value };
}

/** The GraphQL operation a request runs: `operationName`, else the name in its document; undefined when it is no GraphQL call. */
export function graphqlOperation(request: Record<string, unknown>): string | undefined {
  if (!isGraphql(request)) return undefined;
  const body = bodyJson(request.body);
  if (!isRecord(body)) return '';
  if (typeof body.operationName === 'string' && body.operationName !== '') return body.operationName;
  const named = typeof body.query === 'string' ? /\b(?:query|mutation|subscription)\s+([A-Za-z_]\w*)/.exec(body.query) : null;
  return named === null ? '' : named[1]!;
}

export function pillsOf(request: Record<string, unknown> | undefined): Pills {
  if (request === undefined) return { traceId: undefined, traceParent: undefined, operation: undefined };
  const trace = traceOf(request);
  return { traceId: trace?.traceId, traceParent: trace?.traceParent, operation: graphqlOperation(request) };
}

/** A part's truncation marker, when it has a well-formed one. */
export interface BodyMarker {
  logEntryId: string;
  part: string;
  originalLength: number;
  shownLength: number;
  loadable: boolean;
}

export function truncationOf(part: MessagePart): BodyMarker | undefined {
  const marker = part.truncatedBody;
  if (!isRecord(marker) || typeof marker.logEntryId !== 'string') return undefined;
  const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return { logEntryId: marker.logEntryId, part: text(marker.part), originalLength: number(marker.originalLength), shownLength: number(marker.shownLength), loadable: marker.loadable === true };
}

export interface LogEntry {
  key: string;
  /** `HH:mm:ss.SSS` */
  time: string;
  /** `MM-dd HH:mm:ss.SSS`, the full time the server gives */
  fullTime: string;
  /** the log entry type: `EXPECTATION_MATCHED`, `NO_MATCH_RESPONSE`, `INFO`, … */
  type: string;
  parts: MessagePart[];
  /** the colour the server gives the entry; forwarded entries are told apart by it */
  colour: string;
  /** the request the entry is about, when one of its parts is one */
  request: Record<string, unknown> | undefined;
  pills: Pills;
  /** one line about the entry: its request, or the start of its text */
  summary: string;
}

export interface LogRow {
  key: string;
  correlationId: string | undefined;
  /** newest first, as the server sends them; one for a lone entry */
  entries: LogEntry[];
}

/** The colour the server gives forwarded requests' log entries. */
export const FORWARDED_COLOUR = 'rgb(152,208,255)';

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function entryOf(row: unknown): LogEntry | undefined {
  if (!isRecord(row) || typeof row.key !== 'string' || !isRecord(row.value)) return undefined;
  const value = row.value;
  const description = text(value.description).trim();
  // "MM-dd HH:mm:ss.SSS TYPE"
  const words = description.split(/\s+/);
  const time = words[1] ?? '';
  const type = words.slice(2).join(' ');
  const parts = Array.isArray(value.messageParts) ? (value.messageParts.filter((p) => isRecord(p) && typeof p.key === 'string') as unknown as MessagePart[]) : [];
  const style = isRecord(value.style) ? value.style : {};
  const request = parts.find((p) => p.json && isRecord(p.value) && (typeof p.value.method === 'string' || typeof p.value.path === 'string'));
  const asked = request !== undefined && isRecord(request.value) ? request.value : undefined;
  return {
    key: row.key,
    time,
    fullTime: `${words[0] ?? ''} ${time}`.trim(),
    type,
    parts,
    colour: text(style.color).replace(/\s+/g, ''),
    request: asked,
    pills: pillsOf(asked),
    summary: entrySummary(asked, parts),
  };
}

const SUMMARY_MAX = 160;

/** One line about an entry: `METHOD path` of its request, else its text parts run together and cut. */
export function entrySummary(request: Record<string, unknown> | undefined, parts: readonly MessagePart[]): string {
  if (request !== undefined) {
    const line = `${text(request.method)} ${text(request.path)}`.trim();
    if (line !== '') return line;
  }
  const words = parts
    .filter((p) => typeof p.value === 'string' && !p.because)
    .map((p) => (p.value as string).replace(/^"|"$/g, '').trim())
    .filter((w) => w !== '')
    .join(' ')
    .replace(/\s+/g, ' ');
  return words.length > SUMMARY_MAX ? `${words.slice(0, SUMMARY_MAX - 1)}…` : words;
}

export function logRow(row: Row): LogRow | undefined {
  if (Array.isArray(row.value)) {
    const entries = row.value.map(entryOf).filter((e): e is LogEntry => e !== undefined);
    if (entries.length === 0) return undefined;
    return { key: row.key, correlationId: typeof row.correlationId === 'string' ? row.correlationId : undefined, entries };
  }
  const entry = entryOf(row);
  return entry === undefined ? undefined : { key: row.key, correlationId: undefined, entries: [entry] };
}

const UNMATCHED = new Set(['NO_MATCH_RESPONSE', 'EXPECTATION_NOT_MATCHED']);

/** A log row about a request nothing matched. */
export function isUnmatched(row: LogRow): boolean {
  return row.entries.some((entry) => UNMATCHED.has(entry.type));
}

/** Entry types the server's explain endpoint can say something about, for a row with a correlation id. */
const EXPLAINABLE = new Set(['RECEIVED_REQUEST', 'EXPECTATION_RESPONSE', 'FORWARDED_REQUEST', 'NO_MATCH_RESPONSE', 'EXPECTATION_NOT_MATCHED', 'EXPECTATION_MATCHED']);

/** A log row the Explain dialog can take: a group about one request. */
export function isExplainable(row: LogRow): boolean {
  return row.correlationId !== undefined && row.entries.some((entry) => EXPLAINABLE.has(entry.type));
}

export function isForwarded(row: LogRow): boolean {
  return row.entries.some((entry) => entry.colour === FORWARDED_COLOUR);
}

/** The text of a log row a search runs over: its types and its text parts. */
export function logText(row: LogRow): string {
  return row.entries.map((entry) => [entry.type, ...entry.parts.filter((p) => typeof p.value === 'string').map((p) => p.value)].join(' ')).join(' ');
}

export interface RequestFacts {
  key: string;
  method: string;
  path: string;
  host: string;
  status: number | undefined;
  time: string;
  correlationId: string | undefined;
  request: Record<string, unknown>;
  response: Record<string, unknown> | undefined;
  /** the server's one-line description (DNS and binary rows put their own words here) */
  description: string;
  pills: Pills;
}

function header(request: Record<string, unknown>, name: string): string {
  const headers = request.headers;
  if (isRecord(headers)) {
    for (const [key, values] of Object.entries(headers)) {
      if (key.toLowerCase() === name && Array.isArray(values)) return text(values[0]);
    }
  } else if (Array.isArray(headers)) {
    for (const item of headers) if (isRecord(item) && text(item.name).toLowerCase() === name && Array.isArray(item.values)) return text(item.values[0]);
  }
  return '';
}

export function requestFacts(row: Row): RequestFacts | undefined {
  const value = isRecord(row.value) ? row.value : undefined;
  const request = value !== undefined && isRecord(value.httpRequest) ? value.httpRequest : undefined;
  if (request === undefined) return undefined;
  const response = isRecord(value?.httpResponse) ? value.httpResponse : undefined;
  const timestamp = text(row.timestamp);
  return {
    key: row.key,
    method: text(request.method),
    path: text(request.path),
    host: header(request, 'host'),
    status: typeof response?.statusCode === 'number' ? response.statusCode : undefined,
    time: timestamp.split(' ')[1] ?? timestamp,
    correlationId: typeof row.correlationId === 'string' ? row.correlationId : undefined,
    request,
    response,
    description: text(row.description),
    pills: pillsOf(request),
  };
}

/** The action fields an expectation may carry, in the order they are looked for. */
const ACTIONS = [
  'httpResponse',
  'httpResponseTemplate',
  'httpResponseClassCallback',
  'httpResponseObjectCallback',
  'httpForward',
  'httpForwardTemplate',
  'httpForwardClassCallback',
  'httpForwardObjectCallback',
  'httpOverrideForwardedRequest',
  'httpForwardWithFallback',
  'httpError',
  'httpSseResponse',
  'httpWebSocketResponse',
  'httpLlmResponse',
  'binaryResponse',
  'dnsResponse',
  'grpcStreamResponse',
] as const;

export interface ExpectationFacts {
  key: string;
  id: string;
  method: string;
  path: string;
  action: string;
  priority: number;
  value: Record<string, unknown>;
  description: string;
  /** the frame shortened the expectation: load it whole before copying or editing */
  truncated: boolean;
  llm: LlmFacts | undefined;
  /** a chaos profile, in words; undefined when the expectation has none */
  chaos: string | undefined;
  /** the expectation is no longer on the server; the row is kept in place for now */
  gone?: boolean;
}

/** An expectation's chaos profile in a few words, `''` for an empty one; undefined when there is none. */
export function chaosSummary(value: Record<string, unknown>): string | undefined {
  const profile = isRecord(value.chaos) ? value.chaos : isRecord(value.httpLlmResponse) && isRecord(value.httpLlmResponse.chaos) ? value.httpLlmResponse.chaos : undefined;
  if (profile === undefined || Object.keys(profile).length === 0) return undefined;
  const parts: string[] = [];
  if (typeof profile.errorStatus === 'number') parts.push(`${profile.errorStatus}`);
  if (typeof profile.errorProbability === 'number') parts.push(`${Math.round(profile.errorProbability * 100)}%`);
  if (typeof profile.retryAfter === 'string' && profile.retryAfter !== '') parts.push(`retry-after ${profile.retryAfter}`);
  if (typeof profile.seed === 'number') parts.push(`seed ${profile.seed}`);
  for (const key of ['latency', 'succeedFirst', 'failRequestCount', 'truncateMode']) if (profile[key] !== undefined && typeof profile[key] !== 'object') parts.push(`${key} ${String(profile[key])}`);
  return parts.length > 0 ? parts.join(' · ') : Object.keys(profile).join(', ');
}

/** The request matcher's parts that are set, as pills: `Method GET`, `Headers 2`, `Body JSON`, … */
export interface Predicate {
  field: string;
  /** a short value, or a count for a map */
  value: string;
}

export function predicatesOf(value: Record<string, unknown>): Predicate[] {
  const request = isRecord(value.httpRequest) ? value.httpRequest : {};
  const out: Predicate[] = [];
  const count = (v: unknown): number => (Array.isArray(v) ? v.length : isRecord(v) ? Object.keys(v).length : 0);
  for (const field of ['method', 'path', 'keepAlive', 'secure', 'protocol', 'dnsName', 'dnsType']) {
    const v = request[field];
    if (typeof v === 'string' && v !== '') out.push({ field, value: v });
    else if (typeof v === 'boolean') out.push({ field, value: String(v) });
  }
  for (const field of ['headers', 'queryStringParameters', 'pathParameters', 'cookies']) {
    const n = count(request[field]);
    if (n > 0) out.push({ field, value: String(n) });
  }
  const body = request.body;
  if (isRecord(body)) out.push({ field: 'body', value: text(body.type) || Object.keys(body).find((k) => k !== 'not' && k !== 'optional') || '' });
  else if (typeof body === 'string' && body !== '') out.push({ field: 'body', value: 'text' });
  if (isRecord(request.specUrlOrPayload) || typeof request.specUrlOrPayload === 'string') out.push({ field: 'openapi', value: text(request.operationId) });
  return out;
}

/** What an expectation says about itself besides its matcher and action. */
export interface Metadata {
  label: string;
  value: string;
}

export function metadataOf(value: Record<string, unknown>): Metadata[] {
  const out: Metadata[] = [];
  const add = (label: string, v: unknown) => {
    if (v !== undefined && v !== null && v !== '') out.push({ label, value: typeof v === 'object' ? JSON.stringify(v) : String(v) });
  };
  add('id', value.id);
  add('priority', value.priority);
  if (isRecord(value.times)) add('times', value.times.unlimited === true ? '∞' : value.times.remainingTimes);
  if (isRecord(value.timeToLive)) add('timeToLive', value.timeToLive.unlimited === true ? '∞' : `${String(value.timeToLive.timeToLive)} ${text(value.timeToLive.timeUnit)}`.trim());
  add('scenarioName', value.scenarioName);
  add('scenarioState', value.scenarioState);
  add('newScenarioState', value.newScenarioState);
  add('namespace', value.namespace);
  add('created', value.created ?? value.createdAt);
  return out;
}

/** What an LLM expectation's badges show. */
export interface LlmFacts {
  provider: string;
  model: string;
  streaming: boolean;
  tools: number;
  /** the conversation turn, from a `turn_<n>` scenario state */
  turn: number | undefined;
}

function llmFacts(value: Record<string, unknown>): LlmFacts | undefined {
  const llm = value.httpLlmResponse;
  if (!isRecord(llm)) return undefined;
  const completion = isRecord(llm.completion) ? llm.completion : {};
  const turn = /^turn_(\d+)$/.exec(text(value.scenarioState));
  return {
    provider: text(llm.provider),
    model: text(llm.model),
    streaming: completion.streaming === true,
    tools: Array.isArray(completion.toolCalls) ? completion.toolCalls.length : 0,
    turn: turn === null ? undefined : Number(turn[1]),
  };
}

export function expectationFacts(row: Row): ExpectationFacts | undefined {
  if (!isRecord(row.value)) return undefined;
  const value = row.value;
  const request = isRecord(value.httpRequest) ? value.httpRequest : {};
  return {
    key: row.key,
    id: text(value.id) || row.key,
    // a DNS mock shows its question: the record type where the method goes, the name where the path goes
    method: typeof request.dnsName === 'string' ? `DNS ${text(request.dnsType)}`.trim() : text(request.method),
    path: typeof request.dnsName === 'string' ? request.dnsName : text(request.path),
    action: ACTIONS.find((action) => value[action] !== undefined && value[action] !== null) ?? '',
    priority: typeof value.priority === 'number' ? value.priority : 0,
    value,
    description: text(row.description),
    truncated: row.truncatedExpectation !== undefined && row.truncatedExpectation !== null,
    llm: llmFacts(value),
    chaos: chaosSummary(value),
  };
}

/** A count for a chip: `999+` past 999. */
export function chipCount(n: number): string {
  return n > 999 ? '999+' : String(n);
}

/** The action types an expectation list holds (`httpResponse`, `httpForward`, …), in first-seen order. */
export function actionTypes(rows: readonly ExpectationFacts[]): string[] {
  return [...new Set(rows.map((e) => e.action).filter((a) => a !== ''))].sort();
}

/** The LLM providers an expectation list holds. */
export function llmProviders(rows: readonly ExpectationFacts[]): string[] {
  return [...new Set(rows.map((e) => e.llm?.provider ?? '').filter((p) => p !== ''))].sort();
}

/** The expectations a filter by action type and LLM provider leaves; an empty choice is any. */
export function filterExpectations(rows: readonly ExpectationFacts[], action: string, provider: string): readonly ExpectationFacts[] {
  if (action === '' && provider === '') return rows;
  return rows.filter((e) => (action === '' || e.action === action) && (provider === '' || e.llm?.provider === provider));
}

/**
 * The expectations list while a panel holds its rows in place (scrolled away from the top, or a row open): the rows it
 * had stay where they are with their fresh content, the ones the server dropped stay marked `gone`, new ones go to the
 * end. `changes` counts the rows that came or went, for the "refresh" the panel offers.
 */
export function holdExpectations(previous: readonly ExpectationFacts[], next: readonly ExpectationFacts[], hold: boolean, deleted: ReadonlySet<string> = new Set()): { rows: ExpectationFacts[]; changes: number } {
  if (!hold) return { rows: [...next], changes: 0 };
  const fresh = new Map(next.map((e) => [e.key, e]));
  const kept = new Set(previous.map((e) => e.key));
  // rows the user deleted from here are not kept as "removed": they were meant to go
  const rows = previous.flatMap((e) => (fresh.has(e.key) ? [fresh.get(e.key)!] : deleted.has(e.id) ? [] : [{ ...e, gone: true }]));
  const added = next.filter((e) => !kept.has(e.key));
  return { rows: [...rows, ...added], changes: rows.filter((e) => e.gone).length + added.length };
}
