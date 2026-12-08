// An expectation made from a request the server saw and the response it gave: the request matcher as tight as the
// precision asks, the response as it was. Headers that change on every call (the host, the length, the client's
// agent and connection) are left out of both.
import { PROVIDERS, type Provider } from './llm.ts';
import { isRecord } from './storage.ts';
import { bodyJson, modelOf, tokensOf, trafficKind } from './traffic.ts';
import { conversation } from './trafficDetail.ts';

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

// ---- An LLM completion mock: what the MCP tool `mock_llm_completion` builds, filled from the exchange ----

export interface LlmCapture {
  provider: Provider;
  path: string;
  model: string;
  text: string;
  stopReason: string;
  streaming: boolean;
  /** a JSON array of `{name, arguments}`, or '' */
  toolCalls: string;
  inputTokens: string;
  outputTokens: string;
}

const KIND_PROVIDERS: Readonly<Record<string, Provider>> = { openai: 'OPENAI', anthropic: 'ANTHROPIC', bedrock: 'BEDROCK', gemini: 'GEMINI', ollama: 'OLLAMA' };

/** Whether the exchange looks like a call to an LLM provider's API. */
export function looksLikeLlm(request: Json): boolean {
  return trafficKind(request) in KIND_PROVIDERS;
}

/** The LLM fields as the exchange gives them: its provider, path and model, the answer's text, tokens and stop reason. */
export function llmCaptureFrom(request: Json, response: Json | undefined): LlmCapture {
  const kind = trafficKind(request);
  const answer = conversation(request, response).filter((turn) => turn.role === 'assistant' || turn.role === 'model').at(-1);
  const tokens = tokensOf(response);
  const parsed = response === undefined ? undefined : bodyJson(response.body);
  const stop = isRecord(parsed) ? (typeof parsed.stop_reason === 'string' ? parsed.stop_reason : Array.isArray(parsed.choices) && isRecord(parsed.choices[0]) && typeof parsed.choices[0].finish_reason === 'string' ? parsed.choices[0].finish_reason : '') : '';
  return {
    provider: KIND_PROVIDERS[kind] ?? 'OPENAI',
    path: typeof request.path === 'string' ? request.path : '',
    model: modelOf(request),
    text: answer?.tool === undefined ? (answer?.text ?? '') : '',
    stopReason: stop,
    streaming: false,
    toolCalls: '',
    inputTokens: tokens?.input === undefined ? '' : String(tokens.input),
    outputTokens: tokens?.output === undefined ? '' : String(tokens.output),
  };
}

function parseCalls(text: string): unknown[] | undefined {
  if (text.trim() === '') return [];
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Why the form cannot be registered, as a message key; undefined when it can. */
export function llmProblem(form: LlmCapture): string | undefined {
  if (form.path.trim() === '') return 'live.capture.llm.needPath';
  if (!(PROVIDERS as readonly string[]).includes(form.provider)) return 'live.capture.llm.needProvider';
  const calls = parseCalls(form.toolCalls);
  if (calls === undefined || !calls.every((c) => isRecord(c) && typeof c.name === 'string' && c.name.trim() !== '')) return 'live.capture.llm.badCalls';
  for (const tokens of [form.inputTokens, form.outputTokens]) if (tokens.trim() !== '' && !/^\d+$/.test(tokens.trim())) return 'live.capture.llm.badTokens';
  return undefined;
}

/** The arguments of `mock_llm_completion` for the form. */
export function llmArguments(form: LlmCapture): Json {
  const args: Json = { provider: form.provider, path: form.path.trim() };
  if (form.model.trim() !== '') args.model = form.model.trim();
  if (form.text !== '') args.text = form.text;
  const calls = parseCalls(form.toolCalls);
  if (calls !== undefined && calls.length > 0) args.toolCalls = calls;
  if (form.stopReason.trim() !== '') args.stopReason = form.stopReason.trim();
  const usage: Json = {};
  if (form.inputTokens.trim() !== '') usage.inputTokens = Number(form.inputTokens);
  if (form.outputTokens.trim() !== '') usage.outputTokens = Number(form.outputTokens);
  if (Object.keys(usage).length > 0) args.usage = usage;
  if (form.streaming) args.streaming = true;
  return args;
}

/** The expectation the tool stores for the arguments: a POST to the path answered by an LLM completion (tool arguments as text). */
export function llmExpectation(form: LlmCapture): Json {
  const args = llmArguments(form);
  const completion: Json = {};
  if (args.text !== undefined) completion.text = args.text;
  if (args.stopReason !== undefined) completion.stopReason = args.stopReason;
  if (Array.isArray(args.toolCalls)) {
    completion.toolCalls = args.toolCalls.map((call) => {
      if (!isRecord(call)) return call;
      const out: Json = { name: call.name };
      if (call.arguments !== undefined && call.arguments !== null) out.arguments = typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments);
      return out;
    });
  }
  if (args.usage !== undefined) completion.usage = args.usage;
  if (args.streaming === true) completion.streaming = true;
  const response: Json = { provider: args.provider };
  if (args.model !== undefined) response.model = args.model;
  response.completion = completion;
  return { httpRequest: { method: 'POST', path: args.path }, httpLlmResponse: response };
}

/** One line of a preview diff: kept, added or removed. */
export interface DiffLine {
  kind: 'same' | 'add' | 'remove';
  text: string;
}

const DIFF_LIMIT = 1500;

/** A line diff of two texts (longest common subsequence); undefined when either is too long to compare cheaply. */
export function lineDiff(before: string, after: string): DiffLine[] | undefined {
  const a = before.split('\n');
  const b = after.split('\n');
  if (a.length > DIFF_LIMIT || b.length > DIFF_LIMIT) return undefined;
  const table: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i]! });
      i++;
      j++;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) out.push({ kind: 'remove', text: a[i++]! });
    else out.push({ kind: 'add', text: b[j++]! });
  }
  while (i < a.length) out.push({ kind: 'remove', text: a[i++]! });
  while (j < b.length) out.push({ kind: 'add', text: b[j++]! });
  return out;
}
