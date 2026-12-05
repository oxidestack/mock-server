import { describe, expect, it } from 'vitest';
import {
  abortResponse,
  applyScope,
  base64ToUtf8,
  catchAll,
  emptyMatcher,
  frameDecision,
  header,
  hold,
  MAX_HELD,
  matcherProblems,
  readIncoming,
  readMatchers,
  reconnectDelay,
  registration,
  requestDecision,
  responseDecision,
  summary,
  utf8ToBase64,
  withHeader,
} from './breakpoints.ts';

const frame = (type: string, value: unknown) => JSON.stringify({ type, value: JSON.stringify(value) });
const REQUEST = {
  method: 'GET',
  path: '/bp',
  headers: { host: ['x'], 'X-MockServer-RequestTimestamp': ['1700'], 'X-MockServer-BreakpointId': ['b1'], WebSocketCorrelationId: ['c1'] },
};

describe('incoming frames', () => {
  it('reads the client id', () => {
    expect(readIncoming(frame('org.mockserver.serialization.model.WebSocketClientIdDTO', { clientId: 'me' }))).toEqual({ kind: 'client', clientId: 'me' });
  });

  it('reads a held request and a held response with their ids and time', () => {
    expect(readIncoming(frame('org.mockserver.model.HttpRequest', REQUEST), 5)).toMatchObject({
      kind: 'exchange',
      exchange: { correlationId: 'c1', phase: 'REQUEST', breakpointId: 'b1', at: 1700, response: undefined },
    });
    const exchange = readIncoming(frame('org.mockserver.model.HttpRequestAndHttpResponse', { httpRequest: REQUEST, httpResponse: { statusCode: 200 } }));
    expect(exchange).toMatchObject({ kind: 'exchange', exchange: { phase: 'RESPONSE', response: { statusCode: 200 } } });
  });

  it('reads a stream frame and a release notice', () => {
    const paused = { correlationId: 'f1', streamId: 's', sequenceNumber: 3, direction: 'OUTBOUND', phase: 'RESPONSE_STREAM', body: 'aGk=', requestPath: '/sse' };
    expect(readIncoming(frame('org.mockserver.serialization.model.PausedStreamFrameDTO', paused), 9)).toMatchObject({
      kind: 'frame',
      frame: { correlationId: 'f1', sequence: 3, direction: 'OUTBOUND', path: '/sse', method: undefined, body: 'aGk=', at: 9 },
    });
    expect(readIncoming(frame('org.mockserver.serialization.model.BreakpointReleasedDTO', { correlationId: 'c1', reason: 'TIMEOUT' }))).toEqual({
      kind: 'released',
      correlationId: 'c1',
      reason: 'TIMEOUT',
      message: undefined,
    });
  });

  it('ignores what it does not use or cannot read', () => {
    expect(readIncoming('not json')).toBeUndefined();
    expect(readIncoming(frame('org.mockserver.model.HttpRequest', { path: '/x' }))).toBeUndefined();
    expect(readIncoming(frame('something.Else', {}))).toBeUndefined();
  });
});

describe('headers', () => {
  it('reads either header shape, ignoring case', () => {
    expect(header(REQUEST, 'websocketcorrelationid')).toBe('c1');
    expect(header({ headers: [{ name: 'A', values: ['1', '2'] }] }, 'a')).toBe('1');
    expect(header({}, 'a')).toBeUndefined();
  });

  it('sets one in the shape the message has', () => {
    expect(withHeader({ headers: { a: ['0'] } }, 'A', '1')).toEqual({ headers: { A: ['1'] } });
    expect(withHeader({ headers: [{ name: 'a', values: ['0'] }, { name: 'b', values: ['2'] }] }, 'A', '1')).toEqual({
      headers: [{ name: 'b', values: ['2'] }, { name: 'A', values: ['1'] }],
    });
    expect(withHeader({}, 'A', '1')).toEqual({ headers: { A: ['1'] } });
  });
});

describe('decisions', () => {
  const exchange = { correlationId: 'c1', phase: 'REQUEST' as const, breakpointId: 'b1', request: { path: '/x' }, response: undefined, at: 0 };
  const read = (text: string) => {
    const e = JSON.parse(text) as { type: string; value: string };
    return { type: e.type, value: JSON.parse(e.value) as Record<string, unknown> };
  };

  it('sends the request back with its correlation id', () => {
    expect(read(requestDecision(exchange))).toEqual({ type: 'org.mockserver.model.HttpRequest', value: { path: '/x', headers: { WebSocketCorrelationId: ['c1'] } } });
    expect(read(requestDecision(exchange, { path: '/y' })).value.path).toBe('/y');
  });

  it('answers with a response, a 503 for an abort', () => {
    expect(read(responseDecision(exchange, abortResponse()))).toEqual({
      type: 'org.mockserver.model.HttpResponse',
      value: { statusCode: 503, reasonPhrase: 'Service Unavailable', headers: { WebSocketCorrelationId: ['c1'] } },
    });
  });

  it('decides on a frame, with a body only when given', () => {
    expect(read(frameDecision('f1', 'DROP'))).toEqual({ type: 'org.mockserver.serialization.model.StreamFrameDecisionDTO', value: { correlationId: 'f1', action: 'DROP' } });
    expect(read(frameDecision('f1', 'INJECT', 'aGk=')).value.body).toBe('aGk=');
  });
});

describe('held items', () => {
  it('replaces a repeat and keeps at most MAX_HELD', () => {
    let list = hold([], { correlationId: 'a', n: 1 });
    list = hold(list, { correlationId: 'a', n: 2 });
    expect(list).toEqual([{ correlationId: 'a', n: 2 }]);
    for (let i = 0; i < MAX_HELD + 3; i++) list = hold(list, { correlationId: String(i), n: i });
    expect(list).toHaveLength(MAX_HELD);
    expect(list[0]!.n).toBe(3);
  });

  it('decodes text frames and leaves binary ones', () => {
    expect(base64ToUtf8(utf8ToBase64('data: привет\n\n'))).toBe('data: привет\n\n');
    expect(base64ToUtf8(btoa('ÿþ'))).toBeUndefined();
  });
});

describe('the matcher form', () => {
  it('registers the fields given, phases in their order', () => {
    const form = {
      ...emptyMatcher(),
      method: 'post',
      path: '/orders/.*',
      headers: 'X-A: 1\n\nX-B',
      query: 'a=1&b=2',
      cookies: 's=1; t=2',
      skip: '2',
      statusMin: '500',
      phases: ['RESPONSE' as const, 'REQUEST' as const],
    };
    expect(registration(form, 'me')).toEqual({
      httpRequest: {
        method: 'POST',
        path: '/orders/.*',
        headers: [{ name: 'X-A', values: ['1'] }, { name: 'X-B', values: ['.*'] }],
        queryStringParameters: [{ name: 'a', values: ['1'] }, { name: 'b', values: ['2'] }],
        cookies: [{ name: 's', value: '1' }, { name: 't', value: '2' }],
      },
      phases: ['REQUEST', 'RESPONSE'],
      clientId: 'me',
      skipCount: 2,
      responseStatusCodeMin: 500,
    });
  });

  it('names what is wrong and spots a catch-all', () => {
    expect(matcherProblems(emptyMatcher())).toEqual([]);
    expect(catchAll(emptyMatcher())).toBe(true);
    expect(catchAll({ ...emptyMatcher(), path: '/x' })).toBe(false);
    expect(matcherProblems({ ...emptyMatcher(), phases: [], skip: '-1', path: '(' })).toEqual(['phases', 'skip', 'path']);
    expect(matcherProblems({ ...emptyMatcher(), statusMin: '500', statusMax: '400' })).toEqual(['statusOrder']);
    expect(matcherProblems({ ...emptyMatcher(), statusMin: '42' })).toEqual(['status']);
  });

  it('applies the scope box: method, path glob, status ranges', () => {
    expect(applyScope(emptyMatcher(), 'method:post path:/orders/*.json')).toMatchObject({ method: 'POST', path: '/orders/.*\\.json', phases: ['REQUEST'] });
    expect(applyScope(emptyMatcher(), 'status:5xx')).toMatchObject({ statusMin: '500', statusMax: '599', phases: ['RESPONSE'] });
    expect(applyScope(emptyMatcher(), 'status:>=500')).toMatchObject({ statusMin: '500', statusMax: '' });
    expect(applyScope(emptyMatcher(), 'status:<400')).toMatchObject({ statusMin: '', statusMax: '399' });
    expect(applyScope(emptyMatcher(), 'status:404')).toMatchObject({ statusMin: '404', statusMax: '404' });
    expect(applyScope(emptyMatcher(), 'status:weird')).toMatchObject({ statusMin: '', phases: ['REQUEST'] });
  });
});

describe('registered matchers', () => {
  it('reads the list and sums a matcher up', () => {
    const list = readMatchers({ matchers: [{ id: 'm', httpRequest: { path: '/x', headers: {} }, phases: ['REQUEST'], clientId: 'c', skipCount: 1 }, { nope: 1 }] });
    expect(list).toEqual([{ id: 'm', request: { path: '/x', headers: {} }, phases: ['REQUEST'], clientId: 'c', skip: 1, statusMin: undefined, statusMax: undefined }]);
    expect(summary(list![0]!.request)).toBe('* /x +headers');
    expect(readMatchers({})).toBeUndefined();
  });

  it('waits 3 s more after each failure, up to 15 s', () => {
    expect([0, 1, 2, 5, 9].map(reconnectDelay)).toEqual([3_000, 3_000, 6_000, 15_000, 15_000]);
  });
});
