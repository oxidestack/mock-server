import { describe, expect, it } from 'vitest';
import type { Row } from './frame.ts';
import { bodyJson, mcpCall, mcpHealth } from './mcpHealth.ts';

const row = (key: string, opts: { host?: string; path?: string; method?: string; status?: number; ms?: number; timing?: number; answer?: unknown; correlationId?: string; noResponse?: boolean }): Row => ({
  key,
  correlationId: opts.correlationId,
  value: {
    httpRequest: { method: 'POST', path: opts.path ?? '/mcp', headers: { Host: [opts.host ?? 'tools.test'] }, body: { jsonrpc: '2.0', id: 1, method: opts.method ?? 'tools/list' } },
    ...(opts.noResponse
      ? {}
      : {
          httpResponse: {
            statusCode: opts.status ?? 200,
            ...(opts.ms === undefined ? {} : { headers: { 'x-mockserver-response-time-ms': [String(opts.ms)] } }),
            ...(opts.timing === undefined ? {} : { timing: { totalTimeInMillis: opts.timing } }),
            ...(opts.answer === undefined ? {} : { body: opts.answer }),
          },
        }),
  },
});

describe('bodyJson', () => {
  it('reads each way the feed renders a body', () => {
    expect(bodyJson({ a: 1 })).toEqual({ a: 1 });
    expect(bodyJson('{"a":1}')).toEqual({ a: 1 });
    expect(bodyJson({ type: 'JSON', json: '{"a":1}' })).toEqual({ a: 1 });
    expect(bodyJson({ type: 'STRING', string: '{"a":1}' })).toEqual({ a: 1 });
    expect(bodyJson('plain')).toBeUndefined();
  });
});

describe('mcpCall', () => {
  it('reads a JSON-RPC exchange and its latency', () => {
    expect(mcpCall(row('a', { ms: 12 }))).toEqual({ server: 'tools.test/mcp', method: 'tools/list', ms: 12, error: false });
    expect(mcpCall(row('b', { timing: 30 }))?.ms).toBe(30);
  });
  it('counts HTTP errors, JSON-RPC errors and failed tool results', () => {
    expect(mcpCall(row('a', { status: 502 }))?.error).toBe(true);
    expect(mcpCall(row('b', { answer: { jsonrpc: '2.0', id: 1, error: { code: -32601 } } }))?.error).toBe(true);
    expect(mcpCall(row('c', { answer: '{"jsonrpc":"2.0","id":1,"result":{"isError":true}}' }))?.error).toBe(true);
  });
  it('skips rows that are not MCP calls or have no answer', () => {
    expect(mcpCall(row('a', { noResponse: true }))).toBeUndefined();
    expect(mcpCall({ key: 'b', value: { httpRequest: { body: 'x' }, httpResponse: {} } })).toBeUndefined();
  });
});

describe('mcpHealth', () => {
  it('groups by server, worst first, counting a call once', () => {
    const rows = [
      row('1', { ms: 10, correlationId: 'x' }),
      row('2', { ms: 10, correlationId: 'x' }),
      row('3', { ms: 30, method: 'tools/call' }),
      row('4', { ms: 6000, method: 'tools/call', host: 'slow.test' }),
      row('5', { status: 500, ms: 5, host: 'bad.test' }),
    ];
    const health = mcpHealth(rows);
    expect(health.map((h) => h.server)).toEqual(['bad.test/mcp', 'slow.test/mcp', 'tools.test/mcp']);
    const tools = health[2]!;
    expect(tools).toMatchObject({ calls: 2, errors: 0, medianMs: 10, p95Ms: 30, maxMs: 30, slowestMethod: 'tools/call', slow: false });
    expect(health[1]!.slow).toBe(true);
    expect(health[0]!.errorPct).toBe(100);
  });
});
