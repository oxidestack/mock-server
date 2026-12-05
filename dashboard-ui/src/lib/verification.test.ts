import { describe, expect, it } from 'vitest';
import { REST_LANGUAGES } from './codegen.ts';
import { EMPTY_REQUEST, EMPTY_RESPONSE, quickScope, requestFormOf, responseMatcher, sequence, statusMatcher, times, verification, verificationQuery, verifyCurl, verifyJava, verifyProgram } from './verification.ts';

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

describe('status ranges', () => {
  it('reads a code, a class and a comparison as the server does', () => {
    expect(statusMatcher('')).toEqual({});
    expect(statusMatcher(' 201 ')).toEqual({ statusCode: 201 });
    expect(statusMatcher('4xx')).toEqual({ statusCodeRange: '4XX' });
    expect(statusMatcher('>=500')).toEqual({ statusCodeRange: '>= 500' });
    expect(statusMatcher('< 400')).toEqual({ statusCodeRange: '< 400' });
    expect(statusMatcher('6xx')).toBeUndefined();
    expect(statusMatcher('ok')).toBeUndefined();
  });

  it('puts the range in the response matcher', () => {
    expect(responseMatcher({ status: '2xx', headers: '', body: '' }).value).toEqual({ statusCodeRange: '2XX' });
    expect(responseMatcher({ status: '2x', headers: '', body: '' }).problem).toBe('verify.problem.status');
  });
});

describe('verifications as code', () => {
  const single = verification({ ...EMPTY_REQUEST, method: 'POST', path: '/login', body: 'ann' }, { status: '>= 400', headers: '', body: '' }, { mode: 'between', count: '1', max: '3' }).value!;

  it('writes Java over MockServerClient.verify with the response matcher and the times', () => {
    const java = verifyJava('verify', single, 'localhost', 1080);
    expect(java).toContain('new MockServerClient("localhost", 1080)');
    expect(java).toContain('.withPath("/login")');
    expect(java).toContain('.withBody(subString("ann"))');
    expect(java).toContain('.withStatusCodeRange(">= 400")');
    expect(java).toContain('VerificationTimes.between(1, 3)');
    expect(java).toContain('import static org.mockserver.model.StringBody.subString;');
    expect(java).not.toContain('Not written here');
  });

  it('writes a sequence as request matchers in order, and says what it leaves out', () => {
    const steps = sequence([
      { request: { ...EMPTY_REQUEST, path: '/a' }, response: { status: '200', headers: '', body: '' } },
      { request: { ...EMPTY_REQUEST, path: '/b' }, response: { status: '', headers: '', body: '' } },
    ]).value!;
    const java = verifyJava('verifySequence', steps, 'h', 1);
    expect(java.indexOf('"/a"')).toBeLessThan(java.indexOf('"/b"'));
    expect(java).toContain('the response matchers of the steps');
    expect(java).not.toContain('VerificationTimes');
  });

  it('writes programs that send it to the verification endpoint', () => {
    for (const language of REST_LANGUAGES) {
      const program = verifyProgram(language, 'verifySequence', single, 'http://127.0.0.1:1080/');
      expect(program).toContain('"http://127.0.0.1:1080/mockserver/verifySequence"');
      expect(program).toContain('verification');
      expect(program).not.toContain('expectation');
    }
  });

  it('links a logged request to Verify without its headers', () => {
    const query = verificationQuery({ method: 'GET', path: '/x', headers: { Host: ['h'] }, keepAlive: true });
    expect(JSON.parse(query.get('request')!)).toEqual({ method: 'GET', path: '/x' });
  });
});
