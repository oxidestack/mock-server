// Traffic: the received and proxied requests of the live feed as one list, one row per request (a request the server
// both received and forwarded is shown once, by its correlation id), ordered by time; DNS and binary rows are left
// out. Each row knows its kind (plain HTTP, an LLM provider's API, MCP), its model and token use when it is an LLM
// call, whether it is GraphQL, its timing, and which of its bodies the feed shortened. Also: secret headers masked,
// curl, the request shape a "clear these rows" matcher uses, the bodies `PUT /mockserver/diff` compares, and the
// repeat runner behind "Repeat…".
import type { Row } from './frame.ts';
import { isRecord } from './storage.ts';

type Json = Record<string, unknown>;

export const TRAFFIC_KINDS = ['http', 'openai', 'anthropic', 'bedrock', 'gemini', 'ollama', 'mcp'] as const;
export type TrafficKind = (typeof TRAFFIC_KINDS)[number];

/** Where the feed cut a body short: `GET /mockserver/logEntryBody?id=…&part=…` returns it whole when loadable. */
export interface Truncation {
  logEntryId: string;
  part: string;
  originalLength: number;
  loadable: boolean;
}

export interface Tokens {
  input: number | undefined;
  output: number | undefined;
  total: number | undefined;
}

/** A response's `timing` block, in milliseconds. */
export interface Timing {
  connect: number | undefined;
  /** time to first byte, connection included */
  firstByte: number | undefined;
  total: number | undefined;
  chaos: number | undefined;
  delay: number | undefined;
  breakpoint: number | undefined;
}

export interface TrafficRow {
  key: string;
  /** received by the server (and maybe forwarded), or seen only as a proxied request */
  source: 'received' | 'proxied';
  forwarded: boolean;
  /** `yyyy-MM-dd HH:mm:ss.SSS`, as the server writes it; sorts as text */
  timestamp: string;
  time: string;
  method: string;
  path: string;
  host: string;
  status: number | undefined;
  correlationId: string | undefined;
  request: Json;
  response: Json | undefined;
  kind: TrafficKind;
  model: string;
  tokens: Tokens | undefined;
  graphql: boolean;
  timing: Timing | undefined;
  truncated: { request: Truncation | undefined; response: Truncation | undefined };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** The first value of a header, in either form the server writes headers. */
export function headerValue(message: Json | undefined, name: string): string {
  const headers = message?.headers;
  const wanted = name.toLowerCase();
  if (isRecord(headers)) {
    for (const [key, values] of Object.entries(headers)) if (key.toLowerCase() === wanted) return text(Array.isArray(values) ? values[0] : values);
  } else if (Array.isArray(headers)) {
    for (const item of headers) if (isRecord(item) && text(item.name).toLowerCase() === wanted && Array.isArray(item.values)) return text(item.values[0]);
  }
  return '';
}

function decodeBase64(value: string): string {
  try {
    const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

/** A body as text: a string, a JSON body's JSON, a string or XML body's text, a binary body's bytes decoded as UTF-8. */
export function bodyText(body: unknown): string {
  if (body === undefined || body === null) return '';
  if (typeof body === 'string') return body;
  if (!isRecord(body)) return JSON.stringify(body);
  if (body.type === 'JSON' || (body.type === undefined && body.json !== undefined)) return typeof body.json === 'string' ? body.json : JSON.stringify(body.json);
  for (const field of ['string', 'xml', 'rawBytes']) if (typeof body[field] === 'string') return body[field] as string;
  if (typeof body.base64Bytes === 'string') return decodeBase64(body.base64Bytes);
  if (body.type === undefined) return JSON.stringify(body);
  return '';
}

/** A body read as JSON, when it is JSON. */
export function bodyJson(body: unknown): unknown {
  if (isRecord(body) && body.json !== undefined && typeof body.json !== 'string') return body.json;
  const raw = bodyText(body).trim();
  if (!raw.startsWith('{') && !raw.startsWith('[')) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** The kind of API a request calls, from its host, its path and its body. */
export function trafficKind(request: Json): TrafficKind {
  const path = text(request.path);
  const host = headerValue(request, 'host').toLowerCase();
  const body = bodyJson(request.body);
  if (isRecord(body) && body.jsonrpc === '2.0' && typeof body.method === 'string') return 'mcp';
  if (host.includes('anthropic') || /\/v1\/messages$/.test(path)) return 'anthropic';
  if (host.includes('bedrock') || /^\/model\/[^/]+\/(invoke|converse)/.test(path)) return 'bedrock';
  if (host.includes('generativelanguage') || /:(stream)?generateContent$/i.test(path)) return 'gemini';
  if (/^\/api\/(chat|generate|embed)/.test(path)) return 'ollama';
  if (host.includes('openai') || /\/(chat\/completions|completions|responses|embeddings)$/.test(path)) return 'openai';
  return 'http';
}

/** The model an LLM call names: in its body, else in its path (Bedrock, Gemini). */
export function modelOf(request: Json): string {
  const body = bodyJson(request.body);
  if (isRecord(body) && typeof body.model === 'string') return body.model;
  const path = text(request.path);
  const bedrock = /^\/model\/([^/]+)\//.exec(path);
  if (bedrock !== null) return decodeURIComponent(bedrock[1]!);
  const gemini = /\/models\/([^/:]+):/.exec(path);
  return gemini === null ? '' : gemini[1]!;
}

/** Token use from a response body, in the shapes the providers write it (a streamed body is not read). */
export function tokensOf(response: Json | undefined): Tokens | undefined {
  const body = bodyJson(response?.body);
  if (!isRecord(body)) return undefined;
  const usage = isRecord(body.usage) ? body.usage : isRecord(body.usageMetadata) ? body.usageMetadata : undefined;
  let input: number | undefined;
  let output: number | undefined;
  let total: number | undefined;
  if (usage !== undefined) {
    input = num(usage.prompt_tokens) ?? num(usage.input_tokens) ?? num(usage.inputTokens) ?? num(usage.promptTokenCount);
    output = num(usage.completion_tokens) ?? num(usage.output_tokens) ?? num(usage.outputTokens) ?? num(usage.candidatesTokenCount);
    total = num(usage.total_tokens) ?? num(usage.totalTokens) ?? num(usage.totalTokenCount);
  } else {
    input = num(body.prompt_eval_count);
    output = num(body.eval_count);
  }
  if (input === undefined && output === undefined && total === undefined) return undefined;
  return { input, output, total: total ?? (input ?? 0) + (output ?? 0) };
}

/** A GraphQL call: a `/graphql` path, or a body with a `query` that reads as a GraphQL document. */
export function isGraphql(request: Json): boolean {
  if (/graphql/i.test(text(request.path))) return true;
  const body = bodyJson(request.body);
  return isRecord(body) && typeof body.query === 'string' && /^\s*(query|mutation|subscription|\{)/.test(body.query);
}

export function timingOf(response: Json | undefined): Timing | undefined {
  const timing = response?.timing;
  if (!isRecord(timing)) {
    const header = Number(headerValue(response, 'x-mockserver-response-time-ms'));
    return headerValue(response, 'x-mockserver-response-time-ms') !== '' && Number.isFinite(header)
      ? { connect: undefined, firstByte: undefined, total: header, chaos: undefined, delay: undefined, breakpoint: undefined }
      : undefined;
  }
  return {
    connect: num(timing.connectionTimeInMillis),
    firstByte: num(timing.timeToFirstByteInMillis),
    total: num(timing.totalTimeInMillis),
    chaos: num(timing.injectedChaosLatencyMillis),
    delay: num(timing.injectedDelayMillis),
    breakpoint: num(timing.breakpointHeldMillis),
  };
}

export interface Segment {
  name: 'connect' | 'wait' | 'receive' | 'chaos' | 'delay' | 'breakpoint';
  ms: number;
}

/** The waterfall's bars: connect, wait and receive from the client's timing; injected time shown apart. */
export function segments(timing: Timing): Segment[] {
  const out: Segment[] = [];
  const injected = (timing.chaos ?? 0) + (timing.delay ?? 0) + (timing.breakpoint ?? 0);
  if (timing.connect !== undefined) out.push({ name: 'connect', ms: timing.connect });
  if (timing.firstByte !== undefined) out.push({ name: 'wait', ms: Math.max(0, timing.firstByte - (timing.connect ?? 0)) });
  if (timing.total !== undefined) {
    const before = timing.firstByte ?? timing.connect ?? 0;
    const receive = Math.max(0, timing.total - before - (timing.firstByte === undefined ? injected : 0));
    out.push({ name: 'receive', ms: receive });
  }
  if (timing.chaos) out.push({ name: 'chaos', ms: timing.chaos });
  if (timing.delay) out.push({ name: 'delay', ms: timing.delay });
  if (timing.breakpoint) out.push({ name: 'breakpoint', ms: timing.breakpoint });
  return out;
}

function truncation(value: unknown): Truncation | undefined {
  if (!isRecord(value) || typeof value.logEntryId !== 'string') return undefined;
  return { logEntryId: value.logEntryId, part: text(value.part), originalLength: num(value.originalLength) ?? 0, loadable: value.loadable === true };
}

/** One feed row as a traffic row; undefined for a row with no HTTP request (DNS, binary). */
export function trafficRow(row: Row, source: 'received' | 'proxied'): TrafficRow | undefined {
  const value = isRecord(row.value) ? row.value : undefined;
  const request = value !== undefined && isRecord(value.httpRequest) ? value.httpRequest : undefined;
  if (request === undefined || typeof request.dnsName === 'string' || request.binaryData !== undefined) return undefined;
  if (typeof request.method !== 'string' && typeof request.path !== 'string') return undefined;
  const response = isRecord(value?.httpResponse) ? value.httpResponse : undefined;
  const timestamp = text(row.timestamp);
  const markers = isRecord(row.truncatedBodies) ? row.truncatedBodies : {};
  const kind = trafficKind(request);
  return {
    key: row.key,
    source,
    forwarded: source === 'proxied',
    timestamp,
    time: timestamp.split(' ')[1] ?? timestamp,
    method: text(request.method),
    path: text(request.path),
    host: headerValue(request, 'host'),
    status: num(response?.statusCode),
    correlationId: typeof row.correlationId === 'string' && row.correlationId !== '' ? row.correlationId : undefined,
    request,
    response,
    kind,
    model: kind === 'http' || kind === 'mcp' ? '' : modelOf(request),
    tokens: kind === 'http' || kind === 'mcp' ? undefined : tokensOf(response),
    graphql: isGraphql(request),
    timing: timingOf(response),
    truncated: { request: truncation(markers.httpRequest), response: truncation(markers.httpResponse) },
  };
}

/**
 * The received and proxied rows as one list, oldest first. A proxied row whose correlation id a received row has is
 * folded into it: the received row is kept, marked forwarded, with the proxied row's response when it had none.
 * `read` turns a feed row into a traffic row (a view passes a cached one, so unchanged rows keep their objects).
 */
export function combineTraffic(
  received: readonly Row[],
  proxied: readonly Row[],
  read: (row: Row, source: 'received' | 'proxied') => TrafficRow | undefined = trafficRow,
): TrafficRow[] {
  const out: TrafficRow[] = [];
  const byCorrelation = new Map<string, number>();
  for (const row of received) {
    const facts = read(row, 'received');
    if (facts === undefined) continue;
    if (facts.correlationId !== undefined) byCorrelation.set(facts.correlationId, out.length);
    out.push(facts);
  }
  for (const row of proxied) {
    const facts = read(row, 'proxied');
    if (facts === undefined) continue;
    const at = facts.correlationId === undefined ? undefined : byCorrelation.get(facts.correlationId);
    if (at === undefined) {
      out.push(facts);
      continue;
    }
    const twin = out[at]!;
    out[at] =
      twin.response === undefined && facts.response !== undefined
        ? { ...twin, forwarded: true, response: facts.response, status: facts.status, timing: facts.timing, tokens: facts.tokens, truncated: { ...twin.truncated, response: facts.truncated.response } }
        : { ...twin, forwarded: true };
  }
  return out.sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** The hosts the rows went to, most used first. */
export function hosts(rows: readonly TrafficRow[]): string[] {
  const counts = new Map<string, number>();
  for (const row of rows) if (row.host !== '') counts.set(row.host, (counts.get(row.host) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([host]) => host);
}

/** What a traffic search runs over: free words over method, host, path, status, kind, model and the decoded bodies. */
export function searchText(row: TrafficRow): string {
  return [row.method, row.host, row.path, row.status ?? '', row.kind, row.model, row.graphql ? 'graphql' : '', bodyText(row.request.body), bodyText(row.response?.body)].join(' ');
}

const SECRET_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'set-cookie', 'x-api-key', 'api-key', 'x-goog-api-key', 'x-auth-token', 'x-amz-security-token']);
export const MASK = '••••••';

/** True for a header whose value is a credential. */
export function isSecretHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return SECRET_HEADERS.has(lower) || /(^|-)(token|secret|password|api-?key)$/.test(lower);
}

/** A copy of a request or response with the values of secret headers replaced by a mask. */
export function masked(message: Json): Json {
  const headers = message.headers;
  if (isRecord(headers)) {
    const out: Json = {};
    for (const [name, values] of Object.entries(headers)) out[name] = isSecretHeader(name) ? (Array.isArray(values) ? values.map(() => MASK) : MASK) : values;
    return { ...message, headers: out };
  }
  if (Array.isArray(headers)) {
    return { ...message, headers: headers.map((item) => (isRecord(item) && isSecretHeader(text(item.name)) && Array.isArray(item.values) ? { ...item, values: item.values.map(() => MASK) } : item)) };
  }
  return message;
}

/** Name/value pairs of a multi-value map in either form. */
export function entries(value: unknown): [string, string][] {
  const out: [string, string][] = [];
  if (isRecord(value)) {
    for (const [name, values] of Object.entries(value)) for (const v of Array.isArray(values) ? values : [values]) out.push([name, typeof v === 'string' ? v : JSON.stringify(v)]);
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (!isRecord(item)) continue;
      const values = Array.isArray(item.values) ? item.values : [item.value];
      for (const v of values) out.push([text(item.name), typeof v === 'string' ? v : JSON.stringify(v)]);
    }
  }
  return out;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** The request as a curl command, secret headers masked; the URL from its `Host` header and `secure` flag. */
export function curlOf(request: Json): string {
  const safe = masked(request);
  const host = headerValue(request, 'host') || 'localhost';
  const query = entries(request.queryStringParameters).map(([n, v]) => `${encodeURIComponent(n)}=${encodeURIComponent(v)}`).join('&');
  const url = `${request.secure === true ? 'https' : 'http'}://${host}${text(request.path)}${query === '' ? '' : `?${query}`}`;
  const parts = [`curl -X ${text(request.method) || 'GET'} ${shellQuote(url)}`];
  for (const [name, value] of entries(safe.headers)) {
    if (['host', 'content-length'].includes(name.toLowerCase())) continue;
    parts.push(`-H ${shellQuote(`${name}: ${value}`)}`);
  }
  const body = bodyText(request.body);
  if (body !== '') parts.push(`--data-raw ${shellQuote(body)}`);
  return parts.join(' \\\n  ');
}

/**
 * The matcher `PUT /mockserver/clear?type=log` takes to clear a row: its method, path and query parameters. Every
 * logged request of the same shape is cleared with it, identical ones included.
 */
export function clearMatcher(request: Json): Json {
  const out: Json = {};
  if (typeof request.method === 'string' && request.method !== '') out.method = request.method;
  if (typeof request.path === 'string') out.path = request.path;
  if (request.queryStringParameters !== undefined && entries(request.queryStringParameters).length > 0) out.queryStringParameters = request.queryStringParameters;
  return out;
}

/** The request fields `PUT /mockserver/diff` compares, as a request definition the server accepts. */
export function diffable(request: Json): Json {
  const out: Json = {};
  for (const field of ['method', 'path', 'queryStringParameters', 'headers', 'cookies', 'body']) if (request[field] !== undefined) out[field] = request[field];
  return out;
}

export interface FieldDiff {
  field: string;
  kind: 'ADDED' | 'REMOVED' | 'CHANGED' | string;
  expected: string | undefined;
  actual: string | undefined;
}

/** The server's diff answer: `{diffCount, identical, diffs: [{field, diffType, expectedValue?, actualValue?}]}`. */
export function readDiff(answer: unknown): { identical: boolean; diffs: FieldDiff[] } | undefined {
  if (!isRecord(answer) || !Array.isArray(answer.diffs)) return undefined;
  const diffs = answer.diffs.filter(isRecord).map((d) => ({
    field: text(d.field),
    kind: text(d.diffType),
    expected: typeof d.expectedValue === 'string' ? d.expectedValue : undefined,
    actual: typeof d.actualValue === 'string' ? d.actualValue : undefined,
  }));
  return { identical: answer.identical === true || diffs.length === 0, diffs };
}

/** Pretty JSON when the text is JSON, else the text. */
export function prettyBody(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return raw;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return raw;
  }
}

export interface RepeatOptions {
  iterations: number;
  concurrency: number;
  /** pause before each send of a worker, after its first */
  delayMs: number;
}

export interface RepeatResult {
  index: number;
  /** the upstream status, 0 when the replay failed */
  status: number;
  ms: number;
}

export const REPEAT_LIMITS = { iterations: 1000, concurrency: 20, delayMs: 60_000 } as const;

/** The options when each is a whole number in its range; undefined otherwise. */
export function repeatOptions(iterations: string, concurrency: string, delayMs: string): RepeatOptions | undefined {
  const whole = (s: string, min: number, max: number) => (/^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max ? Number(s) : undefined);
  const i = whole(iterations, 1, REPEAT_LIMITS.iterations);
  const c = whole(concurrency, 1, REPEAT_LIMITS.concurrency);
  const d = whole(delayMs, 0, REPEAT_LIMITS.delayMs);
  return i === undefined || c === undefined || d === undefined ? undefined : { iterations: i, concurrency: c, delayMs: d };
}

/**
 * Sends `iterations` times through `send`, `concurrency` at a time, each worker pausing `delayMs` between its sends;
 * stops starting new sends when `signal` aborts. Results arrive through `progress` as they finish.
 */
export async function repeat(
  options: RepeatOptions,
  send: () => Promise<number>,
  progress: (result: RepeatResult) => void,
  signal: AbortSignal,
  now: () => number = () => performance.now(),
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<void> {
  let next = 0;
  const worker = async () => {
    let first = true;
    while (!signal.aborted && next < options.iterations) {
      if (!first && options.delayMs > 0) await sleep(options.delayMs);
      first = false;
      if (signal.aborted) return;
      const index = next++;
      const started = now();
      let status = 0;
      try {
        status = await send();
      } catch {
        status = 0;
      }
      progress({ index, status, ms: now() - started });
    }
  };
  await Promise.all(Array.from({ length: Math.min(options.concurrency, options.iterations) }, worker));
}

/** The row with the bodies loaded whole in place of the shortened ones, its model and tokens read again. */
export function withBodies(row: TrafficRow, loaded: { request?: Json; response?: Json } | undefined): TrafficRow {
  if (loaded === undefined) return row;
  const request = loaded.request ?? row.request;
  const response = loaded.response ?? row.response;
  const llm = row.kind !== 'http' && row.kind !== 'mcp';
  return { ...row, request, response, model: llm ? modelOf(request) : row.model, tokens: llm ? tokensOf(response) : row.tokens };
}
