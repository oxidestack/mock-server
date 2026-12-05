// Verify's forms and the bodies they send: `PUT /mockserver/verify` (one request matcher, an optional response
// matcher, how many times) and `PUT /mockserver/verifySequence` (request matchers in order, each with an optional
// response matcher). The server answers 202 when the verification passes and 406 with its report when it fails.
// Problems are message keys of the Verify view.
import { parseLines } from './mockForm.ts';
import { parseSearch } from './search.ts';

export interface RequestForm {
  method: string;
  path: string;
  /** `Name: value` lines */
  headers: string;
  /** `name=value` lines */
  query: string;
  /** JSON matches as a JSON matcher (extra fields allowed); anything else matches as a substring */
  body: string;
}

export interface ResponseForm {
  status: string;
  headers: string;
  body: string;
}

export const TIMES_MODES = ['atLeast', 'atMost', 'exactly', 'between'] as const;
export type TimesMode = (typeof TIMES_MODES)[number];

export interface TimesForm {
  mode: TimesMode;
  count: string;
  /** the upper bound of `between` */
  max: string;
}

export interface Step {
  request: RequestForm;
  response: ResponseForm;
}

export const EMPTY_REQUEST: RequestForm = { method: '', path: '', headers: '', query: '', body: '' };
export const EMPTY_RESPONSE: ResponseForm = { status: '', headers: '', body: '' };
export const EMPTY_TIMES: TimesForm = { mode: 'atLeast', count: '1', max: '' };

type Json = Record<string, unknown>;
export type Built<T> = { value: T; problem?: undefined } | { value?: undefined; problem: string };

function bodyMatcher(text: string): Json | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return { type: 'JSON', json: JSON.parse(trimmed) };
    } catch {
      // not JSON: a substring like any other text
    }
  }
  return { type: 'STRING', string: text, subString: true };
}

/** The request matcher the form describes; a header or query line without its separator is a problem. */
export function requestMatcher(form: RequestForm): Built<Json> {
  const out: Json = {};
  if (form.method.trim() !== '') out.method = form.method.trim().toUpperCase();
  if (form.path.trim() !== '') out.path = form.path.trim();
  const headers = parseLines(form.headers, ':');
  if (headers.ignored.length > 0) return { problem: 'verify.problem.headerLine' };
  if (headers.value !== undefined) out.headers = headers.value;
  const query = parseLines(form.query, '=');
  if (query.ignored.length > 0) return { problem: 'verify.problem.queryLine' };
  if (query.value !== undefined) out.queryStringParameters = query.value;
  const body = bodyMatcher(form.body);
  if (body !== undefined) out.body = body;
  return { value: out };
}

/** The response matcher, or undefined when the form is empty. */
export function responseMatcher(form: ResponseForm): Built<Json | undefined> {
  const out: Json = {};
  const status = form.status.trim();
  if (status !== '') {
    if (!/^[1-5]\d\d$/.test(status)) return { problem: 'verify.problem.status' };
    out.statusCode = Number(status);
  }
  const headers = parseLines(form.headers, ':');
  if (headers.ignored.length > 0) return { problem: 'verify.problem.headerLine' };
  if (headers.value !== undefined) out.headers = headers.value;
  const body = bodyMatcher(form.body);
  if (body !== undefined) out.body = body;
  return { value: Object.keys(out).length === 0 ? undefined : out };
}

const count = (text: string): number | undefined => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined);

/** `{atLeast, atMost}` as the server reads them. */
export function times(form: TimesForm): Built<{ atLeast?: number; atMost?: number }> {
  const n = count(form.count);
  if (n === undefined) return { problem: 'verify.problem.count' };
  switch (form.mode) {
    case 'atLeast':
      return { value: { atLeast: n } };
    case 'atMost':
      return { value: { atMost: n } };
    case 'exactly':
      return { value: { atLeast: n, atMost: n } };
    case 'between': {
      const max = count(form.max);
      if (max === undefined) return { problem: 'verify.problem.count' };
      if (max < n) return { problem: 'verify.problem.range' };
      return { value: { atLeast: n, atMost: max } };
    }
  }
}

/** The body of `PUT /mockserver/verify`. */
export function verification(request: RequestForm, response: ResponseForm, timesForm: TimesForm): Built<Json> {
  const httpRequest = requestMatcher(request);
  if (httpRequest.problem !== undefined) return httpRequest;
  const httpResponse = responseMatcher(response);
  if (httpResponse.problem !== undefined) return httpResponse;
  const counted = times(timesForm);
  if (counted.problem !== undefined) return counted;
  return { value: { httpRequest: httpRequest.value, ...(httpResponse.value === undefined ? {} : { httpResponse: httpResponse.value }), times: counted.value } };
}

/**
 * The body of `PUT /mockserver/verifySequence`. Response matchers go in `httpResponses`, one per step (`{}` for a step
 * without one), and only when some step has one.
 */
export function sequence(steps: readonly Step[]): Built<Json> {
  if (steps.length === 0) return { problem: 'verify.problem.noSteps' };
  const requests: Json[] = [];
  const responses: Json[] = [];
  for (const step of steps) {
    const request = requestMatcher(step.request);
    if (request.problem !== undefined) return request;
    const response = responseMatcher(step.response);
    if (response.problem !== undefined) return response;
    requests.push(request.value);
    responses.push(response.value ?? {});
  }
  const anyResponse = responses.some((r) => Object.keys(r).length > 0);
  return { value: { httpRequests: requests, ...(anyResponse ? { httpResponses: responses } : {}) } };
}

/** What a search with `method:`, `path:` and `status:` fills in; free words are ignored. */
export function quickScope(text: string): { method?: string; path?: string; status?: string } {
  const { operators } = parseSearch(text, ['method', 'path', 'status']);
  return {
    ...(operators.method === undefined ? {} : { method: operators.method.toUpperCase() }),
    ...(operators.path === undefined ? {} : { path: operators.path }),
    ...(operators.status === undefined ? {} : { status: operators.status }),
  };
}

/** The verification as a curl command against `origin` (`http://host:port`). */
export function verifyCurl(endpoint: 'verify' | 'verifySequence', body: unknown, origin: string): string {
  const json = JSON.stringify(body, null, 2).replaceAll("'", "'\\''");
  return `curl -i -X PUT '${origin}/mockserver/${endpoint}' \\\n  -H 'Content-Type: application/json' \\\n  -d '${json}'`;
}

/** A form filled from a request as the server logs it (method, path, headers, query, body). */
export function requestFormOf(request: unknown): RequestForm {
  if (typeof request !== 'object' || request === null) return EMPTY_REQUEST;
  const r = request as Json;
  const lines = (value: unknown, separator: string): string => {
    if (typeof value !== 'object' || value === null) return '';
    return Object.entries(value as Json)
      .flatMap(([name, values]) => (Array.isArray(values) ? values : [values]).map((v) => `${name}${separator}${typeof v === 'string' ? v : JSON.stringify(v)}`))
      .join('\n');
  };
  const body = r.body;
  let bodyText = '';
  if (typeof body === 'string') bodyText = body;
  else if (typeof body === 'object' && body !== null) {
    const b = body as Json;
    bodyText = b.type === 'JSON' ? JSON.stringify(b.json) : typeof b.string === 'string' ? b.string : JSON.stringify(body);
  }
  return {
    method: typeof r.method === 'string' ? r.method : '',
    path: typeof r.path === 'string' ? r.path : '',
    headers: '',
    query: lines(r.queryStringParameters, '='),
    body: bodyText,
  };
}
