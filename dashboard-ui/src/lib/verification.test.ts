import { describe, expect, it } from 'vitest';
import { EMPTY_REQUEST, EMPTY_RESPONSE, quickScope, requestFormOf, sequence, times, verification, verifyCurl } from './verification.ts';

describe('verification', () => {
  it('writes the request matcher, a JSON or substring body, and the times', () => {
    const built = verification(
      { method: 'post', path: '/orders', headers: 'X-Id: 1', query: 'a=b', body: '{"total":3}' },
      { status: '201', headers: '', body: 'created' },
      { mode: 'exactly', count: '2', max: '' },
    );
    expect(built).toEqual({
      value: {
        httpRequest: { method: 'POST', path: '/orders', headers: { 'X-Id': ['1'] }, queryStringParameters: { a: ['b'] }, body: { type: 'JSON', json: { total: 3 } } },
        httpResponse: { statusCode: 201, body: { type: 'STRING', string: 'created', subString: true } },
        times: { atLeast: 2, atMost: 2 },
      },
    });
  });

  it('leaves an empty response matcher out and reports bad input', () => {
    expect(verification({ ...EMPTY_REQUEST, path: '/a' }, EMPTY_RESPONSE, { mode: 'atLeast', count: '1', max: '' }).value).toEqual({ httpRequest: { path: '/a' }, times: { atLeast: 1 } });
    expect(verification({ ...EMPTY_REQUEST, headers: 'no separator' }, EMPTY_RESPONSE, { mode: 'atLeast', count: '1', max: '' }).problem).toBe('verify.problem.headerLine');
    expect(verification(EMPTY_REQUEST, { ...EMPTY_RESPONSE, status: '99' }, { mode: 'atLeast', count: '1', max: '' }).problem).toBe('verify.problem.status');
  });
});

describe('times', () => {
  it('reads every mode and refuses what is not a count or an empty range', () => {
    expect(times({ mode: 'atMost', count: '0', max: '' }).value).toEqual({ atMost: 0 });
    expect(times({ mode: 'between', count: '1', max: '3' }).value).toEqual({ atLeast: 1, atMost: 3 });
    expect(times({ mode: 'between', count: '3', max: '1' }).problem).toBe('verify.problem.range');
    expect(times({ mode: 'atLeast', count: '-1', max: '' }).problem).toBe('verify.problem.count');
  });
});

describe('sequence', () => {
  it('sends response matchers only when a step has one, `{}` for the others', () => {
    const step = (path: string, status = '') => ({ request: { ...EMPTY_REQUEST, path }, response: { ...EMPTY_RESPONSE, status } });
    expect(sequence([step('/a'), step('/b')]).value).toEqual({ httpRequests: [{ path: '/a' }, { path: '/b' }] });
    expect(sequence([step('/a', '200'), step('/b')]).value).toEqual({ httpRequests: [{ path: '/a' }, { path: '/b' }], httpResponses: [{ statusCode: 200 }, {}] });
    expect(sequence([]).problem).toBe('verify.problem.noSteps');
  });
});

it('fills method, path and status from a search', () => {
  expect(quickScope('method:get path:/x status:404 words')).toEqual({ method: 'GET', path: '/x', status: '404' });
});

it('writes curl with quotes escaped', () => {
  expect(verifyCurl('verify', { a: "it's" }, 'http://h:1')).toBe(`curl -i -X PUT 'http://h:1/mockserver/verify' \\\n  -H 'Content-Type: application/json' \\\n  -d '{\n  "a": "it'\\''s"\n}'`);
});

it('fills the form from a logged request', () => {
  expect(requestFormOf({ method: 'POST', path: '/p', queryStringParameters: { q: ['1', '2'] }, body: { type: 'JSON', json: { a: 1 } } })).toEqual({
    method: 'POST',
    path: '/p',
    headers: '',
    query: 'q=1\nq=2',
    body: '{"a":1}',
  });
});
