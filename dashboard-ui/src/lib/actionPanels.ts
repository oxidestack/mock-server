// The response actions the advanced form edits with a panel of their own: class callbacks, a forward with a fallback,
// a WebSocket session, server-sent events, a binary reply and a gRPC server stream. Each is described as fields (see
// `fields.ts`); the actions left (an overridden forward, validation, object callbacks, bidirectional gRPC) are JSON.
import { type FieldDef, firstProblem, readFields, type State, unmodelled, writeFields } from './fields.ts';

type Json = Record<string, unknown>;

const TEMPLATE_ENGINES = ['VELOCITY', 'MUSTACHE'] as const;
export const GRPC_STATUSES = [
  'OK',
  'CANCELLED',
  'UNKNOWN',
  'INVALID_ARGUMENT',
  'DEADLINE_EXCEEDED',
  'NOT_FOUND',
  'ALREADY_EXISTS',
  'PERMISSION_DENIED',
  'RESOURCE_EXHAUSTED',
  'FAILED_PRECONDITION',
  'ABORTED',
  'OUT_OF_RANGE',
  'UNIMPLEMENTED',
  'INTERNAL',
  'UNAVAILABLE',
  'DATA_LOSS',
  'UNAUTHENTICATED',
] as const;
export const FRAME_TYPES = ['TEXT', 'BINARY', 'PING', 'PONG', 'ANY'] as const;
export const BINARY_UPSTREAMS = ['ANSWER_ONLY', 'ANSWER_AND_FORWARD', 'FORWARD_AND_REPLACE'] as const;

const DELAY: FieldDef = { key: 'delay', kind: 'delay' };
const CLOSE: FieldDef = { key: 'closeConnection', kind: 'bool' };
const ENGINE: FieldDef = { key: 'templateType', kind: 'select', options: TEMPLATE_ENGINES };

/** The fields of each action that has a panel. */
export const ACTION_FIELDS: Readonly<Record<string, readonly FieldDef[]>> = {
  httpResponseClassCallback: [{ key: 'callbackClass', kind: 'text', required: true }, DELAY],
  httpForwardClassCallback: [{ key: 'callbackClass', kind: 'text', required: true }, DELAY],
  httpForwardWithFallback: [
    {
      key: 'httpForward',
      kind: 'object',
      required: true,
      fields: [
        { key: 'host', kind: 'text', required: true },
        { key: 'port', kind: 'number', required: true },
        { key: 'scheme', kind: 'select', options: ['HTTP', 'HTTPS'] },
      ],
    },
    {
      key: 'fallbackResponse',
      kind: 'object',
      fields: [
        { key: 'statusCode', kind: 'number' },
        { key: 'headers', kind: 'lines', separator: ':' },
        { key: 'body', kind: 'body' },
      ],
    },
    { key: 'fallbackOnStatusCodes', kind: 'ints' },
    { key: 'fallbackOnTimeout', kind: 'bool', initial: true },
    DELAY,
  ],
  httpWebSocketResponse: [
    { key: 'subprotocol', kind: 'text' },
    { key: 'messages', kind: 'list', fields: [{ key: 'text', kind: 'area' }, DELAY] },
    {
      key: 'matchers',
      kind: 'list',
      fields: [
        { key: 'frameType', kind: 'select', options: FRAME_TYPES },
        { key: 'textMatcher', kind: 'text' },
        { key: 'responses', kind: 'list', fields: [{ key: 'text', kind: 'area' }, DELAY] },
      ],
    },
    { key: 'graphqlSubscriptionFilter', kind: 'json' },
    ENGINE,
    CLOSE,
    DELAY,
  ],
  httpSseResponse: [
    { key: 'statusCode', kind: 'number' },
    { key: 'headers', kind: 'lines', separator: ':' },
    {
      key: 'events',
      kind: 'list',
      fields: [
        { key: 'event', kind: 'text' },
        { key: 'data', kind: 'area' },
        { key: 'id', kind: 'text' },
        { key: 'retry', kind: 'number' },
        DELAY,
      ],
    },
    ENGINE,
    CLOSE,
    DELAY,
  ],
  binaryResponse: [
    { key: 'binaryData', kind: 'area' },
    { key: 'upstream', kind: 'select', options: BINARY_UPSTREAMS },
    DELAY,
  ],
  grpcStreamResponse: [
    { key: 'statusName', kind: 'select', options: GRPC_STATUSES },
    { key: 'statusMessage', kind: 'text' },
    { key: 'headers', kind: 'lines', separator: ':' },
    { key: 'messages', kind: 'list', fields: [{ key: 'json', kind: 'area', label: 'mocks.f.grpcMessage' }, DELAY] },
    ENGINE,
    CLOSE,
    DELAY,
  ],
};

/** What a new panel starts from. */
const STARTS: Readonly<Record<string, Json>> = {
  httpResponseClassCallback: {},
  httpForwardClassCallback: {},
  httpForwardWithFallback: { httpForward: { host: '', port: 80, scheme: 'HTTP' }, fallbackResponse: { statusCode: 200 } },
  httpWebSocketResponse: { messages: [{ text: '' }] },
  httpSseResponse: { statusCode: 200, events: [{ event: 'message', data: '' }], closeConnection: true },
  binaryResponse: {},
  grpcStreamResponse: { statusName: 'OK', messages: [{ json: '{}' }] },
};

/** Whether an action has a panel (the others are edited as JSON). */
export function hasPanel(action: string): boolean {
  return action in ACTION_FIELDS;
}

/** The state a new panel starts from. */
export function panelStart(action: string): State {
  return readFields(ACTION_FIELDS[action] ?? [], STARTS[action]);
}

export function readPanel(action: string, value: Json | undefined): State {
  return readFields(ACTION_FIELDS[action] ?? [], value);
}

export function writePanel(action: string, state: State, original: Json | undefined): Json {
  return writeFields(ACTION_FIELDS[action] ?? [], state, original);
}

export function panelProblem(action: string, state: State): string | undefined {
  return firstProblem(ACTION_FIELDS[action] ?? [], state);
}

/** The keys of an action's JSON the panel does not edit; they are kept on save. */
export function panelKept(action: string, value: Json): string[] {
  return unmodelled(ACTION_FIELDS[action] ?? [], value);
}
