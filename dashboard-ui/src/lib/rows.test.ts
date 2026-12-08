import { describe, expect, it } from 'vitest';
import { chipCount, expectationFacts, isExplainable, isForwarded, isUnmatched, logRow, logText, requestFacts } from './rows.ts';

const style = (color: string) => ({ color, whiteSpace: 'nowrap' });
const group = {
  key: 'g_log_group',
  correlationId: 'c-1',
  group: { key: 'e1_log', value: { description: '12-05 06:22:52.847 NO_MATCH_RESPONSE ' } },
  value: [
    {
      key: 'e1_log',
      value: {
        timestamp: '2026-12-05 06:22:52.847',
        description: '12-05 06:22:52.847 NO_MATCH_RESPONSE         ',
        style: style('rgb(196,98,16)'),
        messageParts: [
          { key: 'e1_0msg', value: 'no expectation for:' },
          { key: 'e1_0arg', json: true, argument: true, value: { method: 'POST', path: '/nomatch' } },
        ],
      },
    },
    {
      key: 'e2_log',
      value: {
        description: '12-05 06:22:52.846 EXPECTATION_NOT_MATCHED   ',
        style: style('rgb(204,165,163)'),
        messageParts: [{ key: 'e2_2arg', because: true, argument: true, value: ["method didn't match"] }],
      },
    },
  ],
};

describe('log rows', () => {
  it('read a group: its correlation id, its entries with time, type, parts and request', () => {
    const row = logRow(group)!;
    expect(row.correlationId).toBe('c-1');
    expect(row.entries.map((e) => [e.time, e.type])).toEqual([
      ['06:22:52.847', 'NO_MATCH_RESPONSE'],
      ['06:22:52.846', 'EXPECTATION_NOT_MATCHED'],
    ]);
    expect(row.entries[0]!.request).toEqual({ method: 'POST', path: '/nomatch' });
    expect(isUnmatched(row)).toBe(true);
    expect(isForwarded(row)).toBe(false);
    expect(logText(row)).toContain('no expectation for:');
  });

  it('read a lone entry, and tell forwarded entries by their colour', () => {
    const row = logRow({ key: 'x_log', value: { description: '12-05 06:22:50.765 FORWARDED_REQUEST', style: style('rgb(152, 208, 255)'), messageParts: [] } })!;
    expect(row.entries).toHaveLength(1);
    expect(isForwarded(row)).toBe(true);
    expect(logRow({ key: 'bad', value: 3 })).toBeUndefined();
  });
});

describe('request rows', () => {
  it('give method, path, host, status and time', () => {
    const facts = requestFacts({
      key: 'r_request',
      description: 'POST  /nomatch',
      timestamp: '2026-12-05 06:22:52.842',
      correlationId: 'c-1',
      value: { httpRequest: { method: 'POST', path: '/nomatch', headers: { Host: ['h:1'] } }, httpResponse: { statusCode: 404 } },
    })!;
    expect([facts.method, facts.path, facts.host, facts.status, facts.time]).toEqual(['POST', '/nomatch', 'h:1', 404, '06:22:52.842']);
    expect(requestFacts({ key: 'x', value: {} })).toBeUndefined();
  });

  it('read headers in the array form too', () => {
    const facts = requestFacts({ key: 'r', value: { httpRequest: { headers: [{ name: 'host', values: ['a'] }] } } })!;
    expect(facts.host).toBe('a');
  });
});

describe('expectation rows', () => {
  it('give id, method, path, action and priority, and whether the frame shortened it', () => {
    const facts = expectationFacts({
      key: 'id-1',
      description: 'id-1: GET /hello',
      value: { id: 'id-1', priority: 5, httpRequest: { method: 'GET', path: '/hello' }, httpForward: { host: 'x' } },
      truncatedExpectation: { id: 'id-1' },
    })!;
    expect([facts.id, facts.method, facts.path, facts.action, facts.priority, facts.truncated]).toEqual(['id-1', 'GET', '/hello', 'httpForward', 5, true]);
  });
});

describe('LLM expectations', () => {
  it('give provider, model, streaming, tool calls and the turn of a conversation', () => {
    const facts = expectationFacts({
      key: 'l',
      value: {
        id: 'l',
        scenarioState: 'turn_3',
        httpRequest: { path: '/v1/messages' },
        httpLlmResponse: { provider: 'ANTHROPIC', model: 'claude', completion: { streaming: true, toolCalls: [{ name: 'a' }, { name: 'b' }] } },
      },
    })!;
    expect(facts.action).toBe('httpLlmResponse');
    expect(facts.llm).toEqual({ provider: 'ANTHROPIC', model: 'claude', streaming: true, tools: 2, turn: 3 });
    expect(expectationFacts({ key: 'h', value: { httpResponse: {} } })!.llm).toBeUndefined();
  });
});

describe('explainable log rows', () => {
  it('are groups with a correlation id about a request', () => {
    const entry = (type: string) => ({ key: type, value: { description: `12-05 06:00:00.000 ${type}`, messageParts: [] } });
    expect(isExplainable(logRow({ key: 'g', correlationId: 'c', value: [entry('NO_MATCH_RESPONSE')] })!)).toBe(true);
    expect(isExplainable(logRow({ key: 'g', value: [entry('NO_MATCH_RESPONSE')] })!)).toBe(false);
    expect(isExplainable(logRow({ key: 'g', correlationId: 'c', value: [entry('INFO')] })!)).toBe(false);
  });
});

describe('a chip count', () => {
  it('stops at 999+', () => {
    expect([chipCount(0), chipCount(999), chipCount(1000)]).toEqual(['0', '999', '999+']);
  });
});

import { actionTypes, chaosSummary, filterExpectations, graphqlOperation, holdExpectations, llmProviders, metadataOf, pillsOf, predicatesOf, traceOf } from './rows.ts';

const trace = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

describe('pills', () => {
  it('read a trace id from the traceparent header, in either header shape', () => {
    expect(traceOf({ headers: { Traceparent: [trace] } })?.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(traceOf({ headers: [{ name: 'traceparent', values: [trace] }] })?.traceParent).toBe(trace);
    expect(traceOf({ headers: { traceparent: ['nope'] } })).toBeUndefined();
  });
  it('name the GraphQL operation, from the field or the document, and say none for a plain request', () => {
    const post = (body: unknown) => ({ method: 'POST', path: '/graphql', body });
    expect(graphqlOperation(post({ json: { operationName: 'Orders', query: '{ a }' } }))).toBe('Orders');
    expect(graphqlOperation(post({ json: { query: 'query Pets { a }' } }))).toBe('Pets');
    expect(graphqlOperation(post({ json: { query: '{ a }' } }))).toBe('');
    expect(graphqlOperation({ method: 'GET', path: '/pets' })).toBeUndefined();
    expect(pillsOf(undefined).operation).toBeUndefined();
  });
  it('are on a log entry whose request part carries them', () => {
    const row = logRow({
      key: 'e_log',
      value: {
        description: '12-05 06:22:52.847 RECEIVED_REQUEST',
        messageParts: [{ key: 'a', json: true, value: { method: 'POST', path: '/graphql', headers: { traceparent: [trace] }, body: { json: { query: 'mutation Buy { x }' } } } }],
      },
    })!;
    const entry = row.entries[0]!;
    expect(entry.pills).toMatchObject({ operation: 'Buy', traceId: '4bf92f3577b34da6a3ce929d0e0e4736' });
    expect(entry.fullTime).toBe('12-05 06:22:52.847');
    expect(entry.summary).toBe('POST /graphql');
  });
});

describe('expectation details', () => {
  const value = { id: 'x1', priority: 2, httpRequest: { method: 'GET', path: '/a', headers: { a: ['1'] }, body: { type: 'JSON', json: '{}' } }, httpResponse: { statusCode: 200 }, chaos: { errorStatus: 503, errorProbability: 0.5 }, times: { remainingTimes: 3 } };
  it('list the matcher fields that are set as predicates', () => {
    expect(predicatesOf(value)).toEqual([
      { field: 'method', value: 'GET' },
      { field: 'path', value: '/a' },
      { field: 'headers', value: '1' },
      { field: 'body', value: 'JSON' },
    ]);
  });
  it('summarise the chaos profile and the metadata', () => {
    expect(chaosSummary(value)).toBe('503 · 50%');
    expect(chaosSummary({ httpResponse: {} })).toBeUndefined();
    expect(chaosSummary({ httpLlmResponse: { chaos: { errorStatus: 429 } } })).toBe('429');
    expect(metadataOf(value).map((m) => m.label)).toEqual(['id', 'priority', 'times']);
  });
});

describe('expectation filters and held rows', () => {
  const make = (key: string, action: string, provider = ''): ReturnType<typeof expectationFacts> =>
    expectationFacts({ key, value: { id: key, httpRequest: { path: `/${key}` }, [action]: provider === '' ? {} : { provider } } });
  const rows = [make('a', 'httpResponse')!, make('b', 'httpForward')!, make('c', 'httpLlmResponse', 'OPENAI')!];
  it('filter by action type and LLM provider', () => {
    expect(actionTypes(rows)).toEqual(['httpForward', 'httpLlmResponse', 'httpResponse']);
    expect(llmProviders(rows)).toEqual(['OPENAI']);
    expect(filterExpectations(rows, 'httpForward', '').map((e) => e.key)).toEqual(['b']);
    expect(filterExpectations(rows, '', 'OPENAI').map((e) => e.key)).toEqual(['c']);
    expect(filterExpectations(rows, '', '')).toBe(rows);
  });
  it('hold the rows in place: gone ones stay marked, new ones go last, nothing moves', () => {
    const fresh = [rows[2]!, make('d', 'httpResponse')!, rows[0]!];
    const held = holdExpectations(rows, fresh, true);
    expect(held.rows.map((e) => [e.key, e.gone === true])).toEqual([['a', false], ['b', true], ['c', false], ['d', false]]);
    expect(held.changes).toBe(2);
    expect(holdExpectations(rows, fresh, false)).toEqual({ rows: fresh, changes: 0 });
    expect(holdExpectations(rows, fresh, true, new Set(['b'])).rows.map((e) => e.key)).toEqual(['a', 'c', 'd']);
  });
});
