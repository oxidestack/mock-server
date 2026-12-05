// Response and forward templates: the snippets the editor offers per engine (each checked against the server's
// `PUT /mockserver/template/test`), inserting one at the cursor, the body of a test run, and recorded requests offered
// as samples.
import type { TemplateType } from './mockExtras.ts';
import { isRecord } from './storage.ts';

export interface Snippet {
  /** names its message, `mocks.template.snippet.<id>` */
  id: string;
  text: string;
  /** only for a forward template (true) or only for a response template (false); undefined is both */
  forward?: boolean;
}

const VELOCITY_RESPONSE = '{\n  "statusCode": 200,\n  "headers": { "Content-Type": ["application/json"] },\n  "body": { "path": "$request.path" }\n}';
const VELOCITY_FORWARD = '{\n  "method": "$request.method",\n  "path": "$request.path",\n  "headers": { "Host": ["backend:8080"] }\n}';
const MUSTACHE_RESPONSE = '{\n  "statusCode": 200,\n  "headers": { "Content-Type": ["application/json"] },\n  "body": { "path": "{{ request.path }}" }\n}';
const MUSTACHE_FORWARD = '{\n  "method": "{{ request.method }}",\n  "path": "{{ request.path }}",\n  "headers": { "Host": ["backend:8080"] }\n}';

export const SNIPPETS: Readonly<Record<TemplateType, readonly Snippet[]>> = {
  VELOCITY: [
    { id: 'response', text: VELOCITY_RESPONSE, forward: false },
    { id: 'forward', text: VELOCITY_FORWARD, forward: true },
    { id: 'method', text: '$request.method' },
    { id: 'path', text: '$request.path' },
    { id: 'query', text: '$!request.queryStringParameters.q[0]' },
    // a header name with a dash needs quotes, which a JSON string cannot hold: read it into a variable first
    { id: 'header', text: '#set($agent = $request.headers["user-agent"][0])\n' },
    { id: 'cookie', text: '$!request.cookies.session' },
    { id: 'body', text: '$!request.body' },
    { id: 'scenario', text: "$!scenario.get('key')" },
    { id: 'uuid', text: '$uuid' },
    { id: 'now', text: '$now_iso_8601' },
    { id: 'random', text: '$rand_int_100' },
  ],
  MUSTACHE: [
    { id: 'response', text: MUSTACHE_RESPONSE, forward: false },
    { id: 'forward', text: MUSTACHE_FORWARD, forward: true },
    { id: 'method', text: '{{ request.method }}' },
    { id: 'path', text: '{{ request.path }}' },
    { id: 'query', text: '{{ request.queryStringParameters.q.0 }}' },
    { id: 'header', text: '{{ request.headers.user-agent.0 }}' },
    { id: 'cookie', text: '{{ request.cookies.session }}' },
    { id: 'body', text: '{{ request.body }}' },
    { id: 'uuid', text: '{{ uuid }}' },
    { id: 'now', text: '{{ now_iso_8601 }}' },
    { id: 'random', text: '{{ rand_int_100 }}' },
  ],
  JAVASCRIPT: [
    { id: 'response', text: 'return {\n  statusCode: 200,\n  body: JSON.stringify({ path: request.path })\n};', forward: false },
    { id: 'forward', text: 'return {\n  method: request.method,\n  path: request.path,\n  headers: { Host: ["backend:8080"] }\n};', forward: true },
  ],
};

/** `text` with `snippet` in place of `[start, end)`, and where the cursor goes after it. */
export function insertAt(text: string, start: number, end: number, snippet: string): { text: string; cursor: number } {
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  return { text: text.slice(0, from) + snippet + text.slice(to), cursor: from + snippet.length };
}

/** The body of `PUT /mockserver/template/test`, or undefined when the sample request is not JSON. */
export function testBody(templateType: TemplateType, template: string, forward: boolean, request: string): Record<string, unknown> | undefined {
  let sample: unknown;
  try {
    sample = request.trim() === '' ? undefined : JSON.parse(request);
  } catch {
    return undefined;
  }
  if (sample !== undefined && !isRecord(sample)) return undefined;
  const body: Record<string, unknown> = { templateType, template, actionType: forward ? 'FORWARD_TEMPLATE' : 'RESPONSE_TEMPLATE' };
  if (sample !== undefined) body.request = sample;
  return body;
}

/** What the test run reports. */
export interface TestReport {
  valid?: boolean;
  timedOut?: boolean;
  durationMillis?: number;
  error?: { message?: string; line?: number; column?: number; validationErrors?: string };
  warnings?: { message: string; line?: number; column?: number }[];
  renderedResponse?: unknown;
  renderedRequest?: unknown;
  renderedOutput?: string;
}

/** The newest recorded requests (at most 20, newest first), each the request JSON a test run takes. */
export function sampleRequests(recorded: unknown): Record<string, unknown>[] {
  if (!Array.isArray(recorded)) return [];
  return recorded.filter(isRecord).slice(-20).reverse();
}
