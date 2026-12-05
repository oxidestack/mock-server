import { describe, expect, it } from 'vitest';
import {
  bodyText,
  clearMatcher,
  combineTraffic,
  curlOf,
  hosts,
  masked,
  MASK,
  modelOf,
  readDiff,
  repeat,
  repeatOptions,
  segments,
  timingOf,
  tokensOf,
  trafficKind,
  trafficRow,
  withBodies,
} from './traffic.ts';

const row = (key: string, timestamp: string, request: object, response?: object, correlationId?: string, extra: object = {}) => ({
  key,
  timestamp,
  correlationId,
  value: { httpRequest: request, ...(response === undefined ? {} : { httpResponse: response }) },
  ...extra,
});

describe('combineTraffic', () => {
  it('merges received and proxied rows by time, a forwarded request once, and leaves DNS and binary out', () => {
    const received = [
      row('b_request', '2026-12-05 10:00:02.000', { method: 'GET', path: '/b', headers: { Host: ['api'] } }, undefined, 'c2'),
      row('a_request', '2026-12-05 10:00:01.000', { method: 'GET', path: '/a' }, { statusCode: 200 }, 'c1'),
      row('dns_request', '2026-12-05 10:00:03.000', { dnsName: 'x.test' }),
      row('bin_request', '2026-12-05 10:00:04.000', { binaryData: 'AAEC' }),
    ];
    const proxied = [
      row('b_proxied', '2026-12-05 10:00:02.100', { method: 'GET', path: '/b' }, { statusCode: 502 }, 'c2'),
      row('c_proxied', '2026-12-05 10:00:00.500', { method: 'POST', path: '/c' }, { statusCode: 201 }, 'c3'),
    ];
    const rows = combineTraffic(received, proxied);
    expect(rows.map((r) => r.key)).toEqual(['c_proxied', 'a_request', 'b_request']);
    expect(rows[2]).toMatchObject({ forwarded: true, status: 502, source: 'received', host: 'api' });
    expect(rows[0]).toMatchObject({ forwarded: true, source: 'proxied' });
    expect(rows[1]!.forwarded).toBe(false);
  });

  it('keeps where the feed shortened a body', () => {
    const facts = trafficRow(
      row('k', 't', { path: '/x' }, undefined, undefined, { truncatedBodies: { httpRequest: { logEntryId: 'e1', part: 'request', originalLength: 9000, loadable: true } } }) as never,
      'received',
    );
    expect(facts!.truncated.request).toEqual({ logEntryId: 'e1', part: 'request', originalLength: 9000, loadable: true });
    expect(facts!.truncated.response).toBeUndefined();
  });

  it('lists hosts by use', () => {
    const rows = combineTraffic(
      [row('1', 'a', { path: '/', headers: { host: ['b'] } }), row('2', 'b', { path: '/', headers: { host: ['a'] } }), row('3', 'c', { path: '/', headers: { host: ['a'] } })],
      [],
    );
    expect(hosts(rows)).toEqual(['a', 'b']);
  });
});

describe('LLM and MCP calls', () => {
  it('tells the kind from the host, path and body', () => {
    expect(trafficKind({ path: '/v1/chat/completions' })).toBe('openai');
    expect(trafficKind({ path: '/v1/messages' })).toBe('anthropic');
    expect(trafficKind({ path: '/model/anthropic.claude-v2/invoke' })).toBe('bedrock');
    expect(trafficKind({ path: '/v1beta/models/gemini-pro:generateContent' })).toBe('gemini');
    expect(trafficKind({ path: '/api/chat' })).toBe('ollama');
    expect(trafficKind({ path: '/mcp', body: { type: 'JSON', json: { jsonrpc: '2.0', method: 'tools/list', id: 1 } } })).toBe('mcp');
    expect(trafficKind({ path: '/orders' })).toBe('http');
  });

  it('reads the model and the tokens', () => {
    expect(modelOf({ body: '{"model":"gpt-4o"}' })).toBe('gpt-4o');
    expect(modelOf({ path: '/v1beta/models/gemini-pro:generateContent' })).toBe('gemini-pro');
    expect(tokensOf({ body: { type: 'JSON', json: { usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } } } })).toEqual({ input: 3, output: 4, total: 7 });
    expect(tokensOf({ body: '{"usage":{"input_tokens":5,"output_tokens":1}}' })).toEqual({ input: 5, output: 1, total: 6 });
    expect(tokensOf({ body: '{"prompt_eval_count":2,"eval_count":2}' })).toEqual({ input: 2, output: 2, total: 4 });
    expect(tokensOf({ body: 'plain' })).toBeUndefined();
  });

  it('decodes a binary body', () => {
    expect(bodyText({ type: 'BINARY', base64Bytes: 'aMOpbGxv' })).toBe('héllo');
  });
});

describe('timing', () => {
  it('splits connect, wait and receive, and shows injected time apart', () => {
    const timing = timingOf({ timing: { connectionTimeInMillis: 2, timeToFirstByteInMillis: 10, totalTimeInMillis: 15, injectedChaosLatencyMillis: 4 } })!;
    expect(segments(timing)).toEqual([
      { name: 'connect', ms: 2 },
      { name: 'wait', ms: 8 },
      { name: 'receive', ms: 5 },
      { name: 'chaos', ms: 4 },
    ]);
    expect(timingOf({ headers: { 'x-mockserver-response-time-ms': ['12'] } })?.total).toBe(12);
    expect(timingOf({})).toBeUndefined();
  });
});

describe('copying and clearing', () => {
  const request = { method: 'POST', path: '/p', secure: true, headers: { Host: ['api.test'], Authorization: ['Bearer x'], 'X-Id': ['1'] }, queryStringParameters: { q: ['a b'] }, body: "it's" };

  it('masks secret headers', () => {
    expect((masked(request).headers as Record<string, string[]>).Authorization).toEqual([MASK]);
    expect((masked({ headers: [{ name: 'x-api-key', values: ['k'] }] }).headers as { values: string[] }[])[0]!.values).toEqual([MASK]);
  });

  it('writes curl with the masked headers', () => {
    const curl = curlOf(request);
    expect(curl).toContain("curl -X POST 'https://api.test/p?q=a%20b'");
    expect(curl).toContain(`-H 'Authorization: ${MASK}'`);
    expect(curl).not.toContain('Host:');
    expect(curl).toContain(`--data-raw 'it'\\''s'`);
  });

  it('clears by method, path and query', () => {
    expect(clearMatcher(request)).toEqual({ method: 'POST', path: '/p', queryStringParameters: { q: ['a b'] } });
  });

  it('reads the server diff', () => {
    expect(readDiff({ diffCount: 1, identical: false, diffs: [{ field: 'path', diffType: 'CHANGED', expectedValue: '/a', actualValue: '/b' }] })).toEqual({
      identical: false,
      diffs: [{ field: 'path', kind: 'CHANGED', expected: '/a', actual: '/b' }],
    });
    expect(readDiff('nope')).toBeUndefined();
  });
});

describe('repeat', () => {
  it('validates its options', () => {
    expect(repeatOptions('3', '2', '0')).toEqual({ iterations: 3, concurrency: 2, delayMs: 0 });
    expect(repeatOptions('0', '1', '0')).toBeUndefined();
    expect(repeatOptions('5', '99', '0')).toBeUndefined();
  });

  it('sends the number of times asked, and stops on abort', async () => {
    const seen: number[] = [];
    await repeat({ iterations: 5, concurrency: 2, delayMs: 0 }, async () => 200, (r) => seen.push(r.index), new AbortController().signal);
    expect(seen.sort()).toEqual([0, 1, 2, 3, 4]);
    const abort = new AbortController();
    let sent = 0;
    await repeat({ iterations: 100, concurrency: 1, delayMs: 0 }, async () => (++sent === 3 && abort.abort(), 500), () => {}, abort.signal);
    expect(sent).toBe(3);
  });
});

describe('withBodies', () => {
  it('reads the model and tokens again from the whole bodies', () => {
    const row = trafficRow({ key: 'k', timestamp: 't', value: { httpRequest: { path: '/v1/chat/completions', body: '{"mo' }, httpResponse: { body: '{"us' } } } as never, 'received')!;
    expect(row.model).toBe('');
    const whole = withBodies(row, { request: { path: '/v1/chat/completions', body: '{"model":"m"}' }, response: { body: '{"usage":{"total_tokens":3}}' } });
    expect(whole.model).toBe('m');
    expect(whole.tokens?.total).toBe(3);
    expect(withBodies(row, undefined)).toBe(row);
  });
});
