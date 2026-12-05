// The Breakpoints view's model: the callback WebSocket's frames read into what the server holds, the decisions sent
// back, the matcher form turned into a registration, and the scope box's operators turned into the form. Every frame
// is `{type, value}`, `value` a JSON string.
import { parseSearch } from './search.ts';

export const PHASES = ['REQUEST', 'RESPONSE', 'RESPONSE_STREAM', 'INBOUND_STREAM'] as const;
export type Phase = (typeof PHASES)[number];
export const FRAME_ACTIONS = ['CONTINUE', 'MODIFY', 'DROP', 'INJECT', 'CLOSE'] as const;
export type FrameAction = (typeof FRAME_ACTIONS)[number];

/** At most this many held items are kept; the oldest go first. */
export const MAX_HELD = 500;

const TYPE = {
  clientId: 'org.mockserver.serialization.model.WebSocketClientIdDTO',
  request: 'org.mockserver.model.HttpRequest',
  response: 'org.mockserver.model.HttpResponse',
  exchange: 'org.mockserver.model.HttpRequestAndHttpResponse',
  frame: 'org.mockserver.serialization.model.PausedStreamFrameDTO',
  decision: 'org.mockserver.serialization.model.StreamFrameDecisionDTO',
  released: 'org.mockserver.serialization.model.BreakpointReleasedDTO',
} as const;

export const CORRELATION = 'WebSocketCorrelationId';
export const BREAKPOINT_ID = 'X-MockServer-BreakpointId';

type Json = Record<string, unknown>;

/** A held request (`REQUEST`) or response (`RESPONSE`). */
export interface Exchange {
  correlationId: string;
  phase: 'REQUEST' | 'RESPONSE';
  breakpointId: string | undefined;
  request: Json;
  response: Json | undefined;
  /** epoch ms the server held it at, else when it arrived */
  at: number;
}

/** A held stream frame. */
export interface StreamFrame {
  correlationId: string;
  phase: string;
  direction: string;
  streamId: string;
  sequence: number;
  method: string | undefined;
  path: string | undefined;
  breakpointId: string | undefined;
  /** the frame's bytes, Base64 */
  body: string;
  at: number;
}

export type Incoming =
  | { kind: 'client'; clientId: string }
  | { kind: 'exchange'; exchange: Exchange }
  | { kind: 'frame'; frame: StreamFrame }
  | { kind: 'released'; correlationId: string; reason: string; message: string | undefined };

function object(value: unknown): Json | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : undefined;
}

/** A header's first value; headers come as `{name: [values]}` or `[{name, values}]`, names case-insensitive. */
export function header(message: Json, name: string): string | undefined {
  const headers = message.headers;
  const wanted = name.toLowerCase();
  if (Array.isArray(headers)) {
    for (const entry of headers) {
      const h = object(entry);
      if (h !== undefined && String(h.name).toLowerCase() === wanted) {
        const values = h.values;
        return Array.isArray(values) ? String(values[0] ?? '') : values === undefined ? undefined : String(values);
      }
    }
    return undefined;
  }
  const map = object(headers);
  if (map === undefined) return undefined;
  const key = Object.keys(map).find((k) => k.toLowerCase() === wanted);
  if (key === undefined) return undefined;
  const values = map[key];
  return Array.isArray(values) ? String(values[0] ?? '') : String(values);
}

/** `message` with header `name` set to `value`, in the shape its headers already have. */
export function withHeader(message: Json, name: string, value: string): Json {
  const headers = message.headers;
  const wanted = name.toLowerCase();
  if (Array.isArray(headers)) {
    const kept = headers.filter((h) => String(object(h)?.name).toLowerCase() !== wanted);
    return { ...message, headers: [...kept, { name, values: [value] }] };
  }
  const map = { ...(object(headers) ?? {}) };
  for (const key of Object.keys(map)) if (key.toLowerCase() === wanted) delete map[key];
  map[name] = [value];
  return { ...message, headers: map };
}

function timestamp(message: Json, now: number): number {
  const stamp = Number(header(message, 'X-MockServer-RequestTimestamp'));
  return Number.isFinite(stamp) && stamp > 0 ? stamp : now;
}

/** A frame from the callback WebSocket, or undefined for one this view does not use. */
export function readIncoming(data: string, now = Date.now()): Incoming | undefined {
  let envelope: Json | undefined;
  let value: Json | undefined;
  try {
    envelope = object(JSON.parse(data));
    value = object(typeof envelope?.value === 'string' ? JSON.parse(envelope.value) : envelope?.value);
  } catch {
    return undefined;
  }
  if (envelope === undefined || value === undefined) return undefined;
  switch (envelope.type) {
    case TYPE.clientId:
      return typeof value.clientId === 'string' ? { kind: 'client', clientId: value.clientId } : undefined;
    case TYPE.request: {
      const correlationId = header(value, CORRELATION);
      if (correlationId === undefined) return undefined;
      return {
        kind: 'exchange',
        exchange: { correlationId, phase: 'REQUEST', breakpointId: header(value, BREAKPOINT_ID), request: value, response: undefined, at: timestamp(value, now) },
      };
    }
    case TYPE.exchange: {
      const request = object(value.httpRequest) ?? {};
      const correlationId = header(request, CORRELATION);
      if (correlationId === undefined) return undefined;
      return {
        kind: 'exchange',
        exchange: {
          correlationId,
          phase: 'RESPONSE',
          breakpointId: header(request, BREAKPOINT_ID),
          request,
          response: object(value.httpResponse) ?? {},
          at: timestamp(request, now),
        },
      };
    }
    case TYPE.frame:
      if (typeof value.correlationId !== 'string') return undefined;
      return {
        kind: 'frame',
        frame: {
          correlationId: value.correlationId,
          phase: String(value.phase ?? ''),
          direction: String(value.direction ?? ''),
          streamId: String(value.streamId ?? ''),
          sequence: typeof value.sequenceNumber === 'number' ? value.sequenceNumber : 0,
          method: typeof value.requestMethod === 'string' ? value.requestMethod : undefined,
          path: typeof value.requestPath === 'string' ? value.requestPath : undefined,
          breakpointId: typeof value.breakpointId === 'string' ? value.breakpointId : undefined,
          body: typeof value.body === 'string' ? value.body : '',
          at: now,
        },
      };
    case TYPE.released:
      return typeof value.correlationId === 'string'
        ? {
            kind: 'released',
            correlationId: value.correlationId,
            reason: String(value.reason ?? ''),
            message: typeof value.message === 'string' ? value.message : undefined,
          }
        : undefined;
    default:
      return undefined;
  }
}

function envelope(type: string, value: unknown): string {
  return JSON.stringify({ type, value: JSON.stringify(value) });
}

/** Lets a held request go on as `request` (itself, or changed). */
export function requestDecision(exchange: Exchange, request: Json = exchange.request): string {
  return envelope(TYPE.request, withHeader(request, CORRELATION, exchange.correlationId));
}

/** Answers a held request with `response` (an abort is a 503), or writes `response` for a held response. */
export function responseDecision(exchange: Exchange, response: Json): string {
  return envelope(TYPE.response, withHeader(response, CORRELATION, exchange.correlationId));
}

export function abortResponse(): Json {
  return { statusCode: 503, reasonPhrase: 'Service Unavailable' };
}

/** The decision on a held frame; `body` (Base64) for MODIFY and INJECT. */
export function frameDecision(correlationId: string, action: FrameAction, body?: string): string {
  return envelope(TYPE.decision, { correlationId, action, ...(body === undefined ? {} : { body }) });
}

/** `list` with `item` added at the end, the oldest dropped past MAX_HELD, a repeat of a correlation id replaced. */
export function hold<T extends { correlationId: string }>(list: readonly T[], item: T): T[] {
  const next = [...list.filter((i) => i.correlationId !== item.correlationId), item];
  return next.length > MAX_HELD ? next.slice(next.length - MAX_HELD) : next;
}

export function utf8ToBase64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The frame's bytes as text when they decode as UTF-8, else undefined (binary). */
export function base64ToUtf8(base64: string): string | undefined {
  let raw: string;
  try {
    raw = atob(base64);
  } catch {
    return undefined;
  }
  const octets = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) octets[i] = raw.charCodeAt(i);
  const strict = new TextDecoder('utf-8', { fatal: true });
  try {
    return strict.decode(octets);
  } catch {
    return undefined; // not UTF-8: a binary frame
  }
}

export interface MatcherForm {
  method: string;
  path: string;
  /** `name: value` per line */
  headers: string;
  /** `name=value` per line or `&`-separated */
  query: string;
  /** `name=value` per line or `;`-separated */
  cookies: string;
  skip: string;
  statusMin: string;
  statusMax: string;
  phases: Phase[];
}

export function emptyMatcher(): MatcherForm {
  return { method: '', path: '', headers: '', query: '', cookies: '', skip: '', statusMin: '', statusMax: '', phases: ['REQUEST'] };
}

function pairs(text: string, separator: RegExp, between: string): { name: string; value: string }[] {
  return text
    .split(separator)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => {
      const at = line.indexOf(between);
      return at < 0 ? { name: line, value: '.*' } : { name: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
    })
    .filter((p) => p.name !== '');
}

/** What is wrong with the form, as message key suffixes. */
export function matcherProblems(form: MatcherForm): string[] {
  const found: string[] = [];
  if (form.phases.length === 0) found.push('phases');
  const whole = (text: string) => text.trim() === '' || (Number.isInteger(Number(text)) && Number(text) >= 0);
  if (!whole(form.skip)) found.push('skip');
  const status = (text: string) => text.trim() === '' || (Number.isInteger(Number(text)) && Number(text) >= 100 && Number(text) <= 599);
  if (!status(form.statusMin) || !status(form.statusMax)) found.push('status');
  else if (form.statusMin.trim() !== '' && form.statusMax.trim() !== '' && Number(form.statusMin) > Number(form.statusMax)) found.push('statusOrder');
  if (form.path.trim() !== '') {
    try {
      new RegExp(form.path);
    } catch {
      found.push('path');
    }
  }
  return found;
}

/** True when the matcher would pause every exchange: nothing narrows it. */
export function catchAll(form: MatcherForm): boolean {
  return [form.method, form.path, form.headers, form.query, form.cookies].every((f) => f.trim() === '');
}

/** The body of `PUT /mockserver/breakpoint/matcher`. */
export function registration(form: MatcherForm, clientId: string): Json {
  const httpRequest: Json = {};
  if (form.method.trim() !== '') httpRequest.method = form.method.trim().toUpperCase();
  if (form.path.trim() !== '') httpRequest.path = form.path.trim();
  const headers = pairs(form.headers, /\n/, ':');
  if (headers.length > 0) httpRequest.headers = headers.map((h) => ({ name: h.name, values: [h.value] }));
  const query = pairs(form.query, /[\n&]/, '=');
  if (query.length > 0) httpRequest.queryStringParameters = query.map((q) => ({ name: q.name, values: [q.value] }));
  const cookies = pairs(form.cookies, /[\n;]/, '=');
  if (cookies.length > 0) httpRequest.cookies = cookies.map((c) => ({ name: c.name, value: c.value }));
  const body: Json = { httpRequest, phases: PHASES.filter((p) => form.phases.includes(p)), clientId };
  if (form.skip.trim() !== '') body.skipCount = Number(form.skip);
  if (form.statusMin.trim() !== '') body.responseStatusCodeMin = Number(form.statusMin);
  if (form.statusMax.trim() !== '') body.responseStatusCodeMax = Number(form.statusMax);
  return body;
}

/** A path glob from the scope box (`/orders/*`) as the regular expression a matcher's path is. */
function globToRegex(glob: string): string {
  return glob
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
}

/**
 * The form with the scope box applied: `method:`, `path:` (a glob) and `status:` (`500`, `5xx`, `>=500`, `<400`,
 * `400-499`). A status exists only once there is a response, so a `status:` makes the phase RESPONSE only.
 */
export function applyScope(form: MatcherForm, scope: string): MatcherForm {
  const { operators } = parseSearch(scope, ['method', 'path', 'status']);
  const next = { ...form };
  if (operators.method !== undefined) next.method = operators.method.toUpperCase();
  if (operators.path !== undefined) next.path = globToRegex(operators.path);
  const status = operators.status;
  if (status !== undefined) {
    let min = '';
    let max = '';
    let match: RegExpExecArray | null;
    if ((match = /^([1-5])xx$/i.exec(status)) !== null) [min, max] = [`${match[1]}00`, `${match[1]}99`];
    else if ((match = /^(\d{3})-(\d{3})$/.exec(status)) !== null) [min, max] = [match[1]!, match[2]!];
    else if ((match = /^>=(\d{3})$/.exec(status)) !== null) min = match[1]!;
    else if ((match = /^>(\d{3})$/.exec(status)) !== null) min = String(Number(match[1]) + 1);
    else if ((match = /^<=(\d{3})$/.exec(status)) !== null) max = match[1]!;
    else if ((match = /^<(\d{3})$/.exec(status)) !== null) max = String(Number(match[1]) - 1);
    else if (/^\d{3}$/.test(status)) [min, max] = [status, status];
    if (min !== '' || max !== '') {
      next.statusMin = min;
      next.statusMax = max;
      next.phases = ['RESPONSE'];
    }
  }
  return next;
}

/** A registered matcher as `GET /mockserver/breakpoint/matchers` lists it. */
export interface Registered {
  id: string;
  request: Json;
  phases: string[];
  clientId: string;
  skip: number | undefined;
  statusMin: number | undefined;
  statusMax: number | undefined;
}

export function readMatchers(value: unknown): Registered[] | undefined {
  const list = object(value)?.matchers;
  if (!Array.isArray(list)) return undefined;
  return list.flatMap((entry) => {
    const m = object(entry);
    if (m === undefined || typeof m.id !== 'string') return [];
    const number = (v: unknown) => (typeof v === 'number' ? v : undefined);
    return [
      {
        id: m.id,
        request: object(m.httpRequest) ?? {},
        phases: Array.isArray(m.phases) ? m.phases.map(String) : [],
        clientId: String(m.clientId ?? ''),
        skip: number(m.skipCount),
        statusMin: number(m.responseStatusCodeMin),
        statusMax: number(m.responseStatusCodeMax),
      },
    ];
  });
}

/** A one-line summary of a matcher's request: `GET /orders/.*`, plus its other fields' names. */
export function summary(request: Json): string {
  const parts = [typeof request.method === 'string' ? request.method : '*', typeof request.path === 'string' ? request.path : '*'];
  for (const field of ['headers', 'queryStringParameters', 'cookies', 'body']) if (request[field] !== undefined) parts.push(`+${field}`);
  return parts.join(' ');
}

/** The reconnect delay after `attempt` failures: 3 s more each time, at most 15 s. */
export function reconnectDelay(attempt: number): number {
  return Math.min(15_000, 3_000 * Math.max(1, attempt));
}
