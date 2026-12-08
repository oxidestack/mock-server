// Reading the server's `debugMismatch` answer: the advice for a differing field (the server's own wording for
// `explainUnmatched`'s `remediation`, which `debugMismatch` does not carry), the expected and the actual value out of a
// difference's text with the part that differs marked, the closest `anyOf` branch, and the mock a request would need.
import { captureExpectation } from './capture.ts';
import { isRecord } from './storage.ts';

// "expected X but was Y", and the matchers' own "expected:\n\n    X\n\n   found:\n\n    Y"
const EXPECTED_BUT_WAS = /expected\s*:?\s*['"]?([^'"]+?)['"]?\s+(?:but\s+was|found)\s*:?\s*['"]?([^'"]+?)['"]?\s*$/ims;
const MISSING = /(?:request|multimap)\s+(?:did not contain|does not contain|has no entry for).*?"([^"]+)"/i;

/** One line of advice for a field's differences, as the server words it; `''` when there is none. */
export function hint(field: string, differences: readonly string[]): string {
  if (differences.length === 0) return '';
  const combined = differences.join(' ');
  const lower = combined.toLowerCase();
  const pair = EXPECTED_BUT_WAS.exec(combined);
  const caseMismatch = (what: string): string | undefined => {
    if (pair === null) return undefined;
    const expected = pair[1]!.trim();
    const actual = pair[2]!.trim();
    return expected.toLowerCase() === actual.toLowerCase() && expected !== actual ? `${what} name case mismatch: send ${expected} not ${actual}` : undefined;
  };
  const missing = (what: string): string | undefined => {
    const m = MISSING.exec(combined);
    return m === null ? undefined : `add missing ${what} ${m[1]}`;
  };
  switch (field) {
    case 'method':
      if (pair !== null) return `use method ${pair[1]!.trim().toUpperCase()} not ${pair[2]!.trim().toUpperCase()}`;
      return 'check the HTTP method';
    case 'path': {
      if (pair === null) return 'check the request path';
      const expected = pair[1]!.trim();
      const actual = pair[2]!.trim();
      if (expected.replace(/\/+$/, '') === actual.replace(/\/+$/, '') && expected !== actual) {
        return expected.endsWith('/') ? `add trailing slash: send ${expected} not ${actual}` : `remove trailing slash: send ${expected} not ${actual}`;
      }
      return `use path ${expected} not ${actual}`;
    }
    case 'headers':
      return caseMismatch('header') ?? missing('header') ?? (lower.includes('content-type') ? 'check the Content-Type header value' : 'check request headers');
    case 'queryParameters':
      return caseMismatch('query parameter') ?? missing('query parameter') ?? 'check query string parameters';
    case 'cookies':
      return caseMismatch('cookie') ?? missing('cookie') ?? 'check request cookies';
    case 'body':
      if (lower.includes('json') && lower.includes('schema')) return 'request body does not match the expected JSON schema';
      if (lower.includes('content-type')) return 'check the Content-Type header and body format';
      return 'check the request body content';
    case 'pathParameters':
      return 'check path parameter values';
    case 'secure':
      return 'check whether the request uses HTTPS vs HTTP';
    case 'protocol':
      return 'check the protocol version';
    case 'keep-alive':
      return 'check the keep-alive setting';
    case 'clientIp':
      return 'check the client IP address: it is the connection\'s peer address, not X-Forwarded-For';
    case 'operation':
    case 'openapi':
      return 'check the OpenAPI operation id';
    default:
      return '';
  }
}

/** A value split around the part that differs from the other: `same` before and after, `changed` between. */
export interface Marked {
  before: string;
  changed: string;
  after: string;
}

export interface FieldDiff {
  expected: Marked;
  actual: Marked;
}

/** The expected and the actual value out of a difference's text, each with the differing part marked; undefined when it names none. */
export function fieldDiff(lines: readonly string[]): FieldDiff | undefined {
  const pair = EXPECTED_BUT_WAS.exec(lines.join('\n'));
  if (pair === null) return undefined;
  const expected = pair[1]!.trim();
  const actual = pair[2]!.trim();
  let start = 0;
  while (start < expected.length && start < actual.length && expected[start] === actual[start]) start++;
  let end = 0;
  while (end < expected.length - start && end < actual.length - start && expected[expected.length - 1 - end] === actual[actual.length - 1 - end]) end++;
  const mark = (value: string): Marked => ({ before: value.slice(0, start), changed: value.slice(start, value.length - end), after: value.slice(value.length - end) });
  return { expected: mark(expected), actual: mark(actual) };
}

export interface Branch {
  branch: number;
  matches: boolean;
  differingFieldCount: number;
  differingFields: string[];
}

export interface AnyOf {
  closestBranch: number;
  branches: Branch[];
}

/** The `anyOf` block of a result: each branch compared, and which is closest. */
export function anyOfOf(value: unknown): AnyOf | undefined {
  if (!isRecord(value) || !Array.isArray(value.branches)) return undefined;
  const branches: Branch[] = [];
  for (const raw of value.branches) {
    if (!isRecord(raw)) continue;
    branches.push({
      branch: typeof raw.branch === 'number' ? raw.branch : branches.length,
      matches: raw.matches === true,
      differingFieldCount: typeof raw.differingFieldCount === 'number' ? raw.differingFieldCount : 0,
      differingFields: Array.isArray(raw.differingFields) ? raw.differingFields.filter((f): f is string => typeof f === 'string') : [],
    });
  }
  return branches.length === 0 ? undefined : { closestBranch: typeof value.closestBranch === 'number' ? value.closestBranch : -1, branches };
}

/** The mock a request that nothing matched would need: its method, path, query and body, answering 200. */
export function mockFor(request: Record<string, unknown>): Record<string, unknown> {
  return captureExpectation(request, undefined, 'moderate');
}
