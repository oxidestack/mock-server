import { describe, expect, it } from 'vitest';
import { dnsProblem, EMPTY_DNS, grpcMethods, grpcPath, kindOf, McpSession, mcpTools, parseRecords, readDns, writeDns } from './kinds.ts';

describe('kinds of mock', () => {
  it('tells DNS, gRPC and HTTP mocks apart', () => {
    expect(kindOf(undefined)).toBe('http');
    expect(kindOf({ httpRequest: { dnsName: 'a.test' } })).toBe('dns');
    expect(kindOf({ httpRequest: { method: 'POST', path: '/greet.Greeter/SayHello' } })).toBe('grpc');
    expect(kindOf({ httpRequest: { path: '/api/v1' } })).toBe('http');
    expect(grpcPath('/a.B/C')).toEqual({ service: 'a.B', method: 'C' });
    expect(grpcPath('/B/C')).toBeUndefined();
  });

  it('lists gRPC methods with their streaming kind', () => {
    const methods = grpcMethods([{ name: 'p.S', methods: [{ name: 'U', inputType: 'p.In', outputType: 'p.Out' }, { name: 'B', clientStreaming: true, serverStreaming: true }] }, 'x']);
    expect(methods.map((m) => [m.service, m.method, m.streaming])).toEqual([['p.S', 'U', 'unary'], ['p.S', 'B', 'bidi']]);
  });

  it('reads and writes a DNS mock, dropping an HTTP action', () => {
    const e = { id: 'd', httpRequest: { dnsName: 'api.test', dnsType: 'A' }, dnsResponse: { answerRecords: [{ name: 'api.test', type: 'A', value: '10.0.0.1', ttl: 60 }], responseCode: 'NOERROR' } };
    const form = readDns(e);
    expect(form).toMatchObject({ name: 'api.test', type: 'A', records: 'A 10.0.0.1 60' });
    expect(writeDns(form, e)).toEqual(e);
    expect(writeDns({ ...EMPTY_DNS, name: 'x.test', records: '', code: 'NXDOMAIN' }, { httpResponse: { statusCode: 200 } })).toEqual({ httpRequest: { dnsName: 'x.test', dnsType: 'A' }, dnsResponse: { responseCode: 'NXDOMAIN' } });
  });

  it('parses records and reports bad lines', () => {
    expect(parseRecords('TXT hello world 30\nMX\nZZ 1', 'n')).toEqual({ records: [{ name: 'n', type: 'TXT', value: 'hello world', ttl: 30 }], bad: [2, 3] });
    expect(dnsProblem({ ...EMPTY_DNS })).toBe('mocks.problem.dnsName');
    expect(dnsProblem({ ...EMPTY_DNS, name: 'a', records: 'A' })).toBe('mocks.problem.dnsRecords');
  });

  it('reads the MCP tools out of the call result', () => {
    const text = JSON.stringify({ tools: [{ name: 'get_a', description: 'Mock for GET /a', _mockserver: { method: 'GET', path: '/a', expectationId: 'e1' } }] });
    expect(mcpTools({ result: { content: [{ type: 'text', text }] } })).toEqual([{ name: 'get_a', description: 'Mock for GET /a', method: 'GET', path: '/a', expectationId: 'e1' }]);
    expect(mcpTools({ error: {} })).toEqual([]);
  });

  it('keeps one MCP session, and opens a new one when the server drops it', async () => {
    const calls: string[] = [];
    let sessions = 0;
    let drop = false;
    const session = new McpSession(async (body, id) => {
      const method = (body as { method: string }).method;
      calls.push(`${method}@${id ?? '-'}`);
      if (method === 'initialize') return { status: 200, session: `s${++sessions}`, json: {} };
      if (method === 'tools/call' && drop) {
        drop = false;
        return { status: 404, session: null, json: {} };
      }
      return { status: method === 'tools/call' ? 200 : 202, session: null, json: { ok: method } };
    });
    await session.call('t');
    await session.call('t');
    drop = true;
    await session.call('t');
    expect(calls).toEqual(['initialize@-', 'notifications/initialized@s1', 'tools/call@s1', 'tools/call@s1', 'tools/call@s1', 'initialize@-', 'notifications/initialized@s2', 'tools/call@s2']);
  });
});

describe('DNS records beyond the answer', () => {
  it('reads and writes the three sections, MX and SRV fields and a record\'s own name', () => {
    const e = {
      httpRequest: { dnsName: '_inv._tcp.test', dnsType: 'SRV' },
      dnsResponse: {
        answerRecords: [{ name: '_inv._tcp.test', type: 'SRV', priority: 10, weight: 5, port: 8080, value: 'inv.test' }],
        authorityRecords: [{ name: '_inv._tcp.test', type: 'MX', priority: 20, value: 'mx.test', ttl: 30 }],
        additionalRecords: [{ name: 'inv.test', type: 'A', value: '10.0.0.42', ttl: 30 }],
        responseCode: 'NOERROR',
      },
    };
    const form = readDns(e);
    expect(form).toMatchObject({ records: 'SRV 10 5 8080 inv.test', authority: 'MX 20 mx.test 30', additional: 'inv.test A 10.0.0.42 30' });
    expect(writeDns(form, e)).toEqual(e);
    expect(dnsProblem({ ...form, authority: 'MX mx.test' })).toBe('mocks.problem.dnsRecords');
  });

  it('keeps a TXT value of several words, with or without a TTL', () => {
    expect(parseRecords('TXT hello world', 'n').records).toEqual([{ name: 'n', type: 'TXT', value: 'hello world' }]);
    expect(parseRecords('TXT hello world 30', 'n').records).toEqual([{ name: 'n', type: 'TXT', value: 'hello world', ttl: 30 }]);
  });
});
