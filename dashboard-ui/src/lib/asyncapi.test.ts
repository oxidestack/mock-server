import { describe, expect, it } from 'vitest';
import { filterMessages, readStatus, shorten, stateOf, EMPTY_VERIFY, httpExpectationsBody, readVerify, verifyBody } from './asyncapi.ts';

const loaded = readStatus({
  loaded: true,
  specTitle: 'Orders API',
  specVersion: '2.6.0',
  channels: [
    { name: 'orders/created', hasSchema: true, exampleCount: 0 },
    { name: 'orders/shipped', hasSchema: false, exampleCount: 1 },
  ],
  publishers: 0,
  subscribers: 1,
  recordedMessages: [
    { channel: 'orders/created', key: 'k1', payload: '{"orderId":7}', timestamp: '2026-12-05T10:00:00Z', schemaValid: true },
    { channel: 'orders/created', payload: '{"orderId":"x"}', timestamp: '2026-12-05T10:00:01Z', schemaValid: false, schemaErrors: '$.orderId: string found, integer expected' },
    { channel: 'orders/shipped', payload: null, timestamp: '2026-12-05T10:00:02Z' },
  ],
  lastPublishFailure: 'broker refused',
})!;

describe('AsyncAPI status', () => {
  it('reads the loaded spec, its channels and the recorded messages', () => {
    expect(loaded.title).toBe('Orders API');
    expect(loaded.channels).toEqual([
      { name: 'orders/created', hasSchema: true, examples: 0 },
      { name: 'orders/shipped', hasSchema: false, examples: 1 },
    ]);
    expect(loaded.recorded.map((m) => [m.key, m.valid, m.payload])).toEqual([
      ['k1', true, '{"orderId":7}'],
      [undefined, false, '{"orderId":"x"}'],
      [undefined, undefined, undefined],
    ]);
    expect(loaded.recorded[1]!.errors).toContain('integer expected');
    expect(loaded.lastPublishFailure).toBe('broker refused');
    expect(readStatus([])).toBeUndefined();
  });
  it('names the state', () => {
    expect(stateOf(501, undefined)).toBe('unavailable');
    expect(stateOf(200, readStatus({ loaded: false }))).toBe('none');
    expect(stateOf(200, loaded)).toBe('connected');
    expect(stateOf(200, { ...loaded, subscribers: 0 })).toBe('spec');
  });
  it('filters by channel, key or payload and shortens payloads', () => {
    expect(filterMessages(loaded.recorded, 'K1')).toHaveLength(1);
    expect(filterMessages(loaded.recorded, 'shipped')).toHaveLength(1);
    expect(filterMessages(loaded.recorded, ' ')).toHaveLength(3);
    expect(shorten('abcdef', 4)).toBe('abc…');
    expect(shorten('abc', 4)).toBe('abc');
  });
});

describe('the AsyncAPI tool', () => {
  it('sends a spec as it is, or wrapped with a path prefix', () => {
    expect(httpExpectationsBody('asyncapi: 2.6.0', '  ')).toBe('asyncapi: 2.6.0');
    expect(JSON.parse(httpExpectationsBody('asyncapi: 2.6.0', ' /events '))).toEqual({ spec: 'asyncapi: 2.6.0', channelPathPrefix: '/events' });
  });
  it('builds a verification and names what is missing', () => {
    expect(verifyBody(EMPTY_VERIFY).problem).toBe('channel');
    expect(verifyBody({ ...EMPTY_VERIFY, channel: 'orders', count: 'x' }).problem).toBe('count');
    expect(verifyBody({ ...EMPTY_VERIFY, channel: 'orders', jsonPath: '$.id' }).problem).toBe('jsonPath');
    expect(verifyBody({ ...EMPTY_VERIFY, channel: ' orders ', mode: 'exactly', count: '2', substring: 'x', jsonPath: '$.id', expected: '7' }).body).toEqual({
      channel: 'orders',
      count: { exactly: 2 },
      payloadSubstring: 'x',
      payloadJsonPath: '$.id',
      expectedValue: '7',
    });
    expect(verifyBody({ ...EMPTY_VERIFY, channel: 'orders' }).body).toEqual({ channel: 'orders', count: { atLeast: 1 } });
  });
  it('reads the verdict', () => {
    expect(readVerify(202, '')).toEqual({ kind: 'passed' });
    expect(readVerify(406, 'expected at least 1 message(s) but found 0\n')).toEqual({ kind: 'failed', report: 'expected at least 1 message(s) but found 0' });
    expect(readVerify(400, '{"error":"unknown field"}')).toEqual({ kind: 'error', message: 'unknown field' });
    expect(readVerify(500, '')).toEqual({ kind: 'error', message: 'HTTP 500' });
  });
});
