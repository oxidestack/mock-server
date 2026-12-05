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
