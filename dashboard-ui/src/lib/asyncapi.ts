// The Async view's model: what `GET /mockserver/asyncapi` says about the loaded AsyncAPI spec, its channels, the broker
// connections and the messages the subscribers recorded.
import { isRecord } from './storage.ts';

export type AsyncState = 'unavailable' | 'connected' | 'spec' | 'none';

export interface Channel {
  name: string;
  hasSchema: boolean;
  examples: number;
}

export interface RecordedMessage {
  channel: string;
  key: string | undefined;
  payload: string | undefined;
  /** undefined: the channel has no schema to check against */
  valid: boolean | undefined;
  errors: string | undefined;
  timestamp: string;
}

export interface AsyncStatus {
  loaded: boolean;
  title: string;
  version: string;
  channels: Channel[];
  publishers: number;
  subscribers: number;
  recorded: RecordedMessage[];
  lastPublishFailure: string | undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** The status answer; undefined when it is not an object. */
export function readStatus(value: unknown): AsyncStatus | undefined {
  if (!isRecord(value)) return undefined;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isRecord) : []);
  return {
    loaded: value.loaded === true,
    title: text(value.specTitle),
    version: text(value.specVersion),
    channels: list(value.channels).map((c) => ({ name: text(c.name), hasSchema: c.hasSchema === true, examples: count(c.exampleCount) })),
    publishers: count(value.publishers),
    subscribers: count(value.subscribers),
    recorded: list(value.recordedMessages).map((m) => ({
      channel: text(m.channel),
      key: typeof m.key === 'string' ? m.key : undefined,
      payload: typeof m.payload === 'string' ? m.payload : undefined,
      valid: typeof m.schemaValid === 'boolean' ? m.schemaValid : undefined,
      errors: typeof m.schemaErrors === 'string' ? m.schemaErrors : undefined,
      timestamp: text(m.timestamp),
    })),
    lastPublishFailure: typeof value.lastPublishFailure === 'string' ? value.lastPublishFailure : undefined,
  };
}

/** The state chip: 501 means the server was built without the module; a spec with connections is a connected broker. */
export function stateOf(httpStatus: number, status: AsyncStatus | undefined): AsyncState {
  if (httpStatus === 501) return 'unavailable';
  if (status === undefined || !status.loaded) return 'none';
  return status.publishers + status.subscribers > 0 ? 'connected' : 'spec';
}

/** Recorded messages whose channel, key or payload contains `filter`, case ignored. */
export function filterMessages(messages: readonly RecordedMessage[], filter: string): RecordedMessage[] {
  const needle = filter.trim().toLowerCase();
  if (needle === '') return [...messages];
  return messages.filter((m) => [m.channel, m.key ?? '', m.payload ?? ''].some((part) => part.toLowerCase().includes(needle)));
}

/** At most `max` characters, an ellipsis marking the cut. */
export function shorten(text: string, max = 120): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// ---------------------------------------------------------------------------------------------------------------
// The AsyncAPI tool: HTTP expectations from a spec, and the verification of consumed messages

/** The body of `PUT /mockserver/asyncapi/http`: the spec as it is, or with a prefix for the channel paths. */
export function httpExpectationsBody(spec: string, prefix: string): string {
  const path = prefix.trim();
  return path === '' ? spec : JSON.stringify({ spec, channelPathPrefix: path });
}

export const COUNT_MODES = ['atLeast', 'atMost', 'exactly'] as const;
export type CountMode = (typeof COUNT_MODES)[number];

export interface VerifyForm {
  channel: string;
  substring: string;
  jsonPath: string;
  expected: string;
  mode: CountMode;
  count: string;
}

export const EMPTY_VERIFY: VerifyForm = { channel: '', substring: '', jsonPath: '', expected: '', mode: 'atLeast', count: '1' };

export type VerifyBuilt = { body: Record<string, unknown>; problem?: undefined } | { body?: undefined; problem: 'channel' | 'count' | 'jsonPath' };

/** The body of `PUT /mockserver/asyncapi/verify`; a JSON path and its expected value go together. */
export function verifyBody(form: VerifyForm): VerifyBuilt {
  if (form.channel.trim() === '') return { problem: 'channel' };
  if (!/^\d+$/.test(form.count.trim())) return { problem: 'count' };
  if ((form.jsonPath.trim() === '') !== (form.expected === '')) return { problem: 'jsonPath' };
  const body: Record<string, unknown> = { channel: form.channel.trim(), count: { [form.mode]: Number(form.count.trim()) } };
  if (form.substring !== '') body.payloadSubstring = form.substring;
  if (form.jsonPath.trim() !== '') {
    body.payloadJsonPath = form.jsonPath.trim();
    body.expectedValue = form.expected;
  }
  return { body };
}

export type VerifyVerdict = { kind: 'passed' } | { kind: 'failed'; report: string } | { kind: 'error'; message: string };

/** 202 passed, 406 failed with the report as text, anything else the server's error. */
export function readVerify(status: number, text: string): VerifyVerdict {
  if (status === 202) return { kind: 'passed' };
  if (status === 406) return { kind: 'failed', report: text.trim() };
  try {
    const body: unknown = JSON.parse(text);
    if (isRecord(body) && typeof body.error === 'string') return { kind: 'error', message: body.error };
  } catch {
    // not JSON
  }
  return { kind: 'error', message: text.trim() || `HTTP ${status}` };
}
