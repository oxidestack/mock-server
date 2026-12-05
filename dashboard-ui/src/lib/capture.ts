// An expectation made from a request the server saw and the response it gave: the request matcher as tight as the
// precision asks, the response as it was. Headers that change on every call (the host, the length, the client's
// agent and connection) are left out of both.
import { isRecord } from './storage.ts';

export type Precision = 'exact' | 'moderate' | 'loose';
export const PRECISIONS: readonly Precision[] = ['exact', 'moderate', 'loose'];

type Json = Record<string, unknown>;

const VOLATILE_REQUEST = new Set([
  'host',
  'content-length',
  'user-agent',
  'accept',
  'accept-encoding',
  'accept-language',
  'connection',
  'keep-alive',
  'cache-control',
  'postman-token',
  'x-request-id',
  'traceparent',
  'tracestate',
]);
const VOLATILE_RESPONSE = new Set(['content-length', 'date', 'connection', 'transfer-encoding', 'keep-alive']);

/** Headers in either form the server sends (`{name: [values]}` or `[{name, values}]`), without the names in `drop`. */
export function keepHeaders(headers: unknown, drop: ReadonlySet<string>): Json | undefined {
  const out: Json = {};
  if (isRecord(headers)) {
    for (const [name, values] of Object.entries(headers)) if (!drop.has(name.toLowerCase())) out[name] = values;
  } else if (Array.isArray(headers)) {
    for (const item of headers) if (isRecord(item) && typeof item.name === 'string' && !drop.has(item.name.toLowerCase())) out[item.name] = item.values;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

function present(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return true;
}

/** The request matcher for `request` at `precision`. */
export function captureMatcher(request: Json, precision: Precision): Json {
  const matcher: Json = {};
  if (present(request.method)) matcher.method = request.method;
  if (present(request.path)) matcher.path = request.path;
  if (precision === 'loose') return matcher;
  if (present(request.queryStringParameters)) matcher.queryStringParameters = request.queryStringParameters;
  if (present(request.body)) matcher.body = request.body;
  if (precision === 'moderate') return matcher;
  const headers = keepHeaders(request.headers, VOLATILE_REQUEST);
  if (headers !== undefined) matcher.headers = headers;
  if (present(request.cookies)) matcher.cookies = request.cookies;
  return matcher;
}

/** The response to give back: the one recorded, its per-call headers dropped; a 200 when none was recorded. */
export function captureResponse(response: Json | undefined): Json {
  if (response === undefined) return { statusCode: 200 };
  const out: Json = { statusCode: typeof response.statusCode === 'number' ? response.statusCode : 200 };
  if (present(response.reasonPhrase)) out.reasonPhrase = response.reasonPhrase;
  const headers = keepHeaders(response.headers, VOLATILE_RESPONSE);
  if (headers !== undefined) out.headers = headers;
  if (present(response.cookies)) out.cookies = response.cookies;
  if (present(response.body)) out.body = response.body;
  return out;
}

export function captureExpectation(request: Json, response: Json | undefined, precision: Precision): Json {
  return { httpRequest: captureMatcher(request, precision), httpResponse: captureResponse(response) };
}

/** A body as text for an editor: strings as they are, a typed body by its content, anything else as JSON. */
export function bodyText(body: unknown): string {
  if (body === undefined || body === null) return '';
  if (typeof body === 'string') return body;
  if (isRecord(body)) {
    for (const key of ['string', 'json', 'xml']) {
      const value = body[key];
      if (typeof value === 'string') return value;
      if (key === 'json' && value !== undefined) return JSON.stringify(value, null, 2);
    }
    if (body.type === undefined) return JSON.stringify(body, null, 2);
  }
  return JSON.stringify(body, null, 2);
}
