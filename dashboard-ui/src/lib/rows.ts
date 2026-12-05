// What the live view shows of each row: the facts a one-line summary and the search need, read from the frame's
// shapes. Log rows are entries `{key, value: {description, style, messageParts, timestamp}}` or groups
// `{key, correlationId, group, value: entry[]}`; expectation rows `{key, description, value: expectation}`; request
// rows `{key, description, value: {httpRequest, httpResponse?}, timestamp, correlationId}`.
import type { Row } from './frame.ts';
import { isRecord } from './storage.ts';

export interface MessagePart {
  key: string;
  value: unknown;
  json?: boolean;
  argument?: boolean;
  because?: boolean;
}

export interface LogEntry {
  key: string;
  /** `HH:mm:ss.SSS` */
  time: string;
  /** the log entry type: `EXPECTATION_MATCHED`, `NO_MATCH_RESPONSE`, `INFO`, … */
  type: string;
  parts: MessagePart[];
  /** the colour the server gives the entry; forwarded entries are told apart by it */
  colour: string;
  /** the request the entry is about, when one of its parts is one */
  request: Record<string, unknown> | undefined;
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
  return {
    key: row.key,
    time,
    type,
    parts,
    colour: text(style.color).replace(/\s+/g, ''),
    request: request !== undefined && isRecord(request.value) ? request.value : undefined,
  };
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
  };
}

/** A count for a chip: `999+` past 999. */
export function chipCount(n: number): string {
  return n > 999 ? '999+' : String(n);
}
