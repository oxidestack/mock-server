// Tools over a draft's request matcher: a date-time matcher written for a header, query, cookie or path parameter line;
// a real request derived from the matcher for Try It (with what could not be derived, and the headers a browser will
// not send); and a would-it-match preview of the matcher against a sample request, worked out in the browser, which says
// "inconclusive" wherever only the server can tell.
import { isRecord } from './storage.ts';

type Json = Record<string, unknown>;

// ---------------------------------------------------------------------------------------------------------------
// Date-time matchers

export const DATE_COMPARISONS = ['before', 'after', 'equalToDateTime'] as const;
export type DateComparison = (typeof DATE_COMPARISONS)[number];

export interface DateTimeSpec {
  comparison: DateComparison;
  /** `now`, `now -1 days`, or a date-time such as `2026-10-21T15:00:00Z` */
  value: string;
  actualFormat: string;
  zone: string;
  truncateExpected: string;
  truncateActual: string;
  applyTruncationLast: boolean;
  not: boolean;
}

export const EMPTY_DATE_TIME: DateTimeSpec = { comparison: 'after', value: 'now -1 days', actualFormat: '', zone: '', truncateExpected: '', truncateActual: '', applyTruncationLast: false, not: false };

/** `now`, `now ± <n> <unit>`, or an ISO-8601 date-time. */
export function dateTimeValueValid(value: string): boolean {
  const v = value.trim();
  if (/^now(\s*[+-]\s*\d+\s*(seconds?|minutes?|hours?|days?|weeks?|months?|years?))*$/i.test(v)) return true;
  return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(v);
}

/** The matcher object the server reads in a header, query, cookie or path parameter value. */
export function dateTimeMatcher(spec: DateTimeSpec): Json {
  const out: Json = {};
  if (spec.not) out.not = true;
  out[spec.comparison] = spec.value.trim();
  if (spec.actualFormat.trim() !== '') out.actualFormat = spec.actualFormat.trim();
  if (spec.zone.trim() !== '') out.zone = spec.zone.trim();
  if (spec.truncateExpected.trim() !== '') out.truncateExpected = spec.truncateExpected.trim();
  if (spec.truncateActual.trim() !== '') out.truncateActual = spec.truncateActual.trim();
  if (spec.applyTruncationLast) out.applyTruncationLast = true;
  return out;
}

/** `text` with a `name<separator>{matcher}` line added at the end. */
export function withMatcherLine(text: string, name: string, separator: ': ' | '=', matcher: Json): string {
  const line = `${name.trim()}${separator}${JSON.stringify(matcher)}`;
  return text.trim() === '' ? line : `${text.replace(/\n+$/, '')}\n${line}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Try It: a request derived from the matcher

/** Headers a browser refuses to set from a page (the Fetch standard's forbidden request headers). */
const FORBIDDEN = new Set([
  'accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method', 'connection', 'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'referer', 'set-cookie', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'via',
]);

export function forbiddenHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return FORBIDDEN.has(lower) || lower.startsWith('proxy-') || lower.startsWith('sec-');
}

export interface DerivedRequest {
  method: string;
  /** path and query, ready to append to a base URL */
  path: string;
  headers: [string, string][];
  body: string | undefined;
  /** what the matcher says that could not become part of the request (field names, as the API writes them) */
  underived: string[];
  /** headers the matcher asks for that a browser will not send */
  refused: string[];
}

/** A value that is a plain literal (no regex characters, no matcher object), else undefined. */
function literal(value: unknown): string | undefined {
  if (typeof value === 'string') return /[\\^$.*+?()[\]{}|]/.test(value) ? undefined : value;
  if (isRecord(value) && typeof value.value === 'string' && value.not !== true && value.optional !== true && Object.keys(value).every((k) => k === 'value')) return literal(value.value);
  return undefined;
}

function entries(value: unknown): [string, unknown[]][] {
  const out: [string, unknown[]][] = [];
  if (isRecord(value)) {
    for (const [name, values] of Object.entries(value)) out.push([name, Array.isArray(values) ? values : [values]]);
  } else if (Array.isArray(value)) {
    for (const item of value) if (isRecord(item)) out.push([typeof item.name === 'string' ? item.name : String(literal(item.name) ?? ''), Array.isArray(item.values) ? item.values : [item.values ?? item.value]]);
  }
  return out;
}

/** A request that the expectation's matcher should match, as far as the browser can build one. */
export function deriveRequest(expectation: Json): DerivedRequest {
  const request = isRecord(expectation.httpRequest) ? expectation.httpRequest : {};
  const underived: string[] = [];
  const refused: string[] = [];
  const method = literal(request.method) ?? (request.method === undefined ? 'GET' : (underived.push('method'), 'GET'));
  // path: {name} segments from the path parameters, else a placeholder
  const params = new Map(entries(request.pathParameters).map(([name, values]) => [name, literal(values[0])]));
  let rawPath = typeof request.path === 'string' ? request.path : isRecord(request.path) && request.path.not !== true && typeof request.path.value === 'string' ? request.path.value : '/';
  if (isRecord(request.path) && request.path.not === true) underived.push('path');
  rawPath = rawPath.replace(/\{([^}/]+)\}/g, (_, name: string) => {
    const value = params.get(name);
    if (value === undefined) underived.push(`pathParameters.${name}`);
    return encodeURIComponent(value ?? '1');
  });
  if (literal(rawPath.replace(/%[0-9A-F]{2}/gi, '')) === undefined) underived.push('path');
  const query: string[] = [];
  for (const [name, values] of entries(request.queryStringParameters)) {
    for (const value of values) {
      const text = literal(value);
      if (text === undefined || name.startsWith('!')) underived.push(`queryStringParameters.${name}`);
      else query.push(`${encodeURIComponent(name)}=${encodeURIComponent(text)}`);
    }
  }
  const headers: [string, string][] = [];
  for (const [name, values] of entries(request.headers)) {
    if (forbiddenHeader(name)) {
      refused.push(name);
      continue;
    }
    const text = literal(values[0]);
    if (text === undefined || name.startsWith('!')) underived.push(`headers.${name}`);
    else headers.push([name, text]);
  }
  for (const [name] of entries(request.cookies)) refused.push(`Cookie: ${name}`);
  let body: string | undefined;
  const b = request.body;
  if (typeof b === 'string') body = b;
  else if (isRecord(b)) {
    if (b.not === true) underived.push('body');
    else if (b.type === 'JSON' || (b.type === undefined && b.json === undefined)) body = typeof b.json === 'string' ? b.json : JSON.stringify(b.type === undefined ? b : b.json);
    else if (b.type === 'STRING' && typeof b.string === 'string') body = b.string;
    else if (b.type === 'XML' && typeof b.xml === 'string') body = b.xml;
    else underived.push(`body (${String(b.type)})`);
  }
  if (body !== undefined && !headers.some(([name]) => name.toLowerCase() === 'content-type') && isRecord(b) && (b.type === 'JSON' || b.type === undefined)) headers.push(['Content-Type', 'application/json']);
  for (const key of Object.keys(request)) if (!['method', 'path', 'pathParameters', 'queryStringParameters', 'headers', 'cookies', 'body'].includes(key)) underived.push(key);
  return { method, path: query.length === 0 ? rawPath : `${rawPath}?${query.join('&')}`, headers, body, underived, refused };
}

/** The bound ports `PUT /mockserver/status` answers. */
export function boundPorts(status: unknown): number[] {
  return isRecord(status) && Array.isArray(status.ports) ? status.ports.filter((p): p is number => typeof p === 'number') : [];
}

// ---------------------------------------------------------------------------------------------------------------
// Would it match: the matcher against a sample request, in the browser

export type Verdict = 'match' | 'no' | 'unsure';

export interface FieldVerdict {
  field: string;
  verdict: Verdict;
  /** what was expected, for a field that did not match */
  expected?: string;
}

export interface Preview {
  verdict: Verdict;
  fields: FieldVerdict[];
}

/** MockServer reads a matcher string as itself or as a regex over the whole value. */
function stringMatches(expected: string, actual: string): boolean {
  if (expected === actual) return true;
  try {
    return new RegExp(`^(?:${expected})$`).test(actual);
  } catch {
    return false;
  }
}

/** A string or `{not, value}` matcher against a value: undefined when only the server can tell. */
function valueMatches(matcher: unknown, actual: string | undefined): boolean | undefined {
  if (typeof matcher === 'string') return actual !== undefined && stringMatches(matcher, actual);
  if (isRecord(matcher) && typeof matcher.value === 'string' && Object.keys(matcher).every((k) => k === 'value' || k === 'not' || k === 'optional')) {
    if (actual === undefined) return matcher.optional === true;
    const hit = stringMatches(matcher.value, actual);
    return matcher.not === true ? !hit : hit;
  }
  return undefined;
}

function subset(expected: unknown, actual: unknown, strict: boolean): boolean {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || (strict && expected.length !== actual.length)) return false;
    return expected.every((item) => actual.some((other) => subset(item, other, strict)));
  }
  if (isRecord(expected)) {
    if (!isRecord(actual)) return false;
    if (strict && Object.keys(expected).length !== Object.keys(actual).length) return false;
    return Object.entries(expected).every(([key, value]) => key in actual && subset(value, actual[key], strict));
  }
  return expected === actual;
}

function bodyMatches(matcher: unknown, actual: string | undefined): boolean | undefined {
  const text = actual ?? '';
  if (typeof matcher === 'string') return matcher === text;
  if (!isRecord(matcher)) return undefined;
  const negate = (hit: boolean | undefined) => (hit === undefined ? undefined : matcher.not === true ? !hit : hit);
  const type = matcher.type;
  if (type === 'STRING' && typeof matcher.string === 'string') return negate(matcher.subString === true ? text.includes(matcher.string) : text === matcher.string);
  if (type === 'REGEX' && typeof matcher.regex === 'string') return negate(stringMatches(matcher.regex, text));
  if (type === 'JSON' || type === undefined) {
    let expected: unknown = type === undefined ? matcher : matcher.json;
    if (typeof expected === 'string') {
      try {
        expected = JSON.parse(expected);
      } catch {
        return undefined;
      }
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return negate(false);
    }
    // placeholders such as ${json-unit.any-string} are the server's to read
    if (JSON.stringify(expected).includes('${json-unit')) return undefined;
    return negate(subset(expected, parsed, matcher.matchType === 'STRICT'));
  }
  return undefined;
}

function pairsOf(value: unknown): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [name, values] of entries(value)) out.set(name.toLowerCase(), values.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))));
  return out;
}

const SPECIAL = new Set('\\^$.*+?()[]{}|'.split(''));

/** `text` as a regex that matches only itself. */
function literalPattern(text: string): string {
  let out = '';
  for (const ch of text) out += SPECIAL.has(ch) ? `\\${ch}` : ch;
  return out;
}

/** Whether `expectation`'s request matcher matches `sample` (`{method, path, headers, queryStringParameters, cookies, body}`). */
export function previewMatch(expectation: Json, sample: Json): Preview {
  const request = isRecord(expectation.httpRequest) ? expectation.httpRequest : {};
  const fields: FieldVerdict[] = [];
  const add = (field: string, hit: boolean | undefined, expected: unknown) => fields.push({ field, verdict: hit === undefined ? 'unsure' : hit ? 'match' : 'no', ...(hit === false ? { expected: typeof expected === 'string' ? expected : JSON.stringify(expected) } : {}) });
  const sampleMethod = typeof sample.method === 'string' ? sample.method : 'GET';
  if (request.method !== undefined) add('method', valueMatches(request.method, sampleMethod), request.method);
  if (request.path !== undefined) {
    const samplePath = typeof sample.path === 'string' ? sample.path : '/';
    const pathText = typeof request.path === 'string' ? request.path : isRecord(request.path) ? request.path.value : undefined;
    if (typeof pathText === 'string' && pathText.includes('{')) {
      // a path template: each {name} takes one segment; the parameters' own matchers are the server's to check
      const pattern = `^${pathText.split(/\{[^}/]+\}/).map(literalPattern).join('[^/]+')}$`;
      const hit = new RegExp(pattern).test(samplePath);
      add('path', isRecord(request.path) && request.path.not === true ? !hit : hit, request.path);
      if (hit && request.pathParameters !== undefined) add('pathParameters', undefined, request.pathParameters);
    } else add('path', valueMatches(request.path, samplePath), request.path);
  }
  for (const [key, label] of [['headers', 'headers'], ['queryStringParameters', 'queryStringParameters'], ['cookies', 'cookies']] as const) {
    if (request[key] === undefined) continue;
    const actual = pairsOf(sample[key]);
    for (const [name, values] of entries(request[key])) {
      if (name.startsWith('!')) {
        add(`${label}.${name}`, !actual.has(name.slice(1).toLowerCase()), values);
        continue;
      }
      const have = actual.get(name.toLowerCase());
      const results = values.map((matcher) => (have === undefined ? valueMatches(matcher, undefined) : have.map((v) => valueMatches(matcher, v)).reduce<boolean | undefined>((a, b) => (a === true || b === true ? true : a === undefined || b === undefined ? undefined : false), false)));
      const hit = results.every((r) => r === true) ? true : results.some((r) => r === false) ? false : undefined;
      add(`${label}.${name}`, hit, values.length === 1 ? values[0] : values);
    }
  }
  if (request.body !== undefined) add('body', bodyMatches(request.body, typeof sample.body === 'string' ? sample.body : sample.body === undefined ? undefined : JSON.stringify(sample.body)), request.body);
  for (const key of Object.keys(request)) if (!['method', 'path', 'pathParameters', 'headers', 'queryStringParameters', 'cookies', 'body'].includes(key)) add(key, undefined, request[key]);
  const verdict: Verdict = fields.some((f) => f.verdict === 'no') ? 'no' : fields.some((f) => f.verdict === 'unsure') ? 'unsure' : 'match';
  return { verdict, fields };
}

/** The request Try It would send, as the JSON the preview takes. */
export function sampleFromDerived(derived: DerivedRequest): Json {
  const [path, query] = derived.path.split('?', 2) as [string, string | undefined];
  const out: Json = { method: derived.method, path: decodeURIComponent(path) };
  if (query !== undefined) {
    const q: Record<string, string[]> = {};
    for (const [name, value] of new URLSearchParams(query)) (q[name] ??= []).push(value);
    out.queryStringParameters = q;
  }
  if (derived.headers.length > 0) out.headers = Object.fromEntries(derived.headers.map(([name, value]) => [name, [value]]));
  if (derived.body !== undefined) out.body = derived.body;
  return out;
}

/** The text of the bar's playground as an expectation: a JSON object without `httpRequest` is taken to be the request matcher itself. */
export function draftOf(text: string): Json | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  return isRecord(value.httpRequest) ? value : { httpRequest: value };
}
