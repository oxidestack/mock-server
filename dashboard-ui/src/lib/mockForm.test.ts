import { describe, expect, it } from 'vitest';
import {
  advancedProblem,
  EMPTY_ADVANCED,
  EMPTY_QUICK,
  ignoredLines,
  lineDiff,
  parseLines,
  quickProblem,
  readAdvanced,
  readQuick,
  writeAdvanced,
  withoutField,
  writeQuick,
} from './mockForm.ts';

describe('the quick form', () => {
  it('writes a plain response with its content type, JSON bodies as JSON', () => {
    const e = writeQuick({ method: 'POST', path: '/orders', status: '201', contentType: 'application/json', body: '{"id":1}' }, undefined);
    expect(e).toEqual({
      httpRequest: { method: 'POST', path: '/orders' },
      httpResponse: { statusCode: 201, headers: { 'Content-Type': ['application/json'] }, body: { type: 'JSON', json: { id: 1 } } },
    });
    expect(writeQuick({ ...EMPTY_QUICK, method: '' }, undefined).httpRequest).toEqual({ path: '/' });
  });

  it('keeps what it does not show, and lists it', () => {
    const original = { id: 'x', priority: 3, httpRequest: { method: 'GET', path: '/a', headers: { A: ['1'] } }, httpResponse: { statusCode: 200, delay: { timeUnit: 'SECONDS', value: 1 } }, scenarioName: 's' };
    const read = readQuick(original);
    expect(read.preserved).toEqual(['scenarioName', 'httpRequest.headers', 'httpResponse.delay']);
    const written = writeQuick({ ...read.form, path: '/b' }, original);
    expect(written).toMatchObject({ id: 'x', priority: 3, scenarioName: 's', httpRequest: { path: '/b', headers: { A: ['1'] } }, httpResponse: { delay: { value: 1 } } });
  });

  it('leaves another action alone and a file body untouched', () => {
    const forward = { httpRequest: { path: '/a' }, httpForward: { host: 'h', port: 80 } };
    expect(readQuick(forward).plainResponse).toBe(false);
    expect(writeQuick({ ...readQuick(forward).form, path: '/z' }, forward)).toEqual({ httpRequest: { path: '/z' }, httpForward: { host: 'h', port: 80 } });
    const file = { httpRequest: { path: '/f' }, httpResponse: { statusCode: 200, body: { type: 'FILE', filePath: '/x' } } };
    expect(readQuick(file).fileBody).toBe(true);
    expect(writeQuick(readQuick(file).form, file).httpResponse).toMatchObject({ body: { type: 'FILE', filePath: '/x' } });
  });

  it('says why it cannot be saved', () => {
    expect(quickProblem({ ...EMPTY_QUICK, path: '' })).toBe('mocks.problem.path');
    expect(quickProblem({ ...EMPTY_QUICK, status: '99' })).toBe('mocks.problem.status');
    expect(quickProblem({ ...EMPTY_QUICK, body: '{nope' })).toBe('mocks.problem.json');
    expect(quickProblem({ ...EMPTY_QUICK, contentType: 'text/plain', body: '{nope' })).toBeUndefined();
  });
});

describe('the advanced form', () => {
  it('reads lines of headers, query and path parameters, JSON values as matcher objects, and reports lines without a separator', () => {
    expect(parseLines('A: 1\nA: 2\nnope\n\nB: {"not":true,"value":"x"}', ':')).toEqual({ value: { A: ['1', '2'], B: [{ not: true, value: 'x' }] }, ignored: [3] });
    expect(ignoredLines({ ...EMPTY_ADVANCED, query: 'a=1\nb' })).toEqual({ query: [2] });
  });

  it('writes the whole matcher, negation, limits and a forward', () => {
    const e = writeAdvanced(
      {
        ...EMPTY_ADVANCED,
        id: 'my-id',
        method: '!GET',
        path: '/orders/{id}',
        headers: 'X-A: 1',
        query: 'page=2',
        cookies: 's=abc',
        pathParameters: 'id: [0-9]+',
        bodyType: 'JSON',
        body: '{"a":1}',
        secure: 'https',
        priority: '5',
        times: '2',
        timeToLive: '60',
        action: 'forward',
        forwardHost: 'backend',
        forwardPort: '8443',
        forwardScheme: 'HTTPS',
      },
      undefined,
    );
    expect(e).toEqual({
      id: 'my-id',
      httpRequest: {
        method: { not: true, value: 'GET' },
        path: '/orders/{id}',
        headers: { 'X-A': ['1'] },
        queryStringParameters: { page: ['2'] },
        cookies: { s: 'abc' },
        pathParameters: { id: ['[0-9]+'] },
        body: { type: 'JSON', json: '{"a":1}', matchType: 'ONLY_MATCHING_FIELDS' },
        secure: true,
      },
      priority: 5,
      times: { remainingTimes: 2, unlimited: false },
      timeToLive: { timeUnit: 'SECONDS', timeToLive: 60, unlimited: false },
      httpForward: { host: 'backend', port: 8443, scheme: 'HTTPS' },
    });
  });

  it('round-trips an expectation, keeping what it does not model, and switching the action drops the old one', () => {
    const original = {
      id: 'e1',
      priority: 0,
      httpRequest: { method: 'POST', path: { not: true, value: '/x' }, body: { type: 'STRING', string: 'abc', subString: true }, keepAlive: true },
      httpResponse: { statusCode: 202, headers: { 'Content-Type': ['text/plain'] }, body: 'ok', delay: { timeUnit: 'SECONDS', value: 2 }, reasonPhrase: 'Fine' },
      times: { remainingTimes: 3, unlimited: false },
      timeToLive: { timeUnit: 'MINUTES', timeToLive: 2, unlimited: false },
      percentage: 50,
    };
    const read = readAdvanced(original);
    expect(read.form).toMatchObject({ path: '!/x', bodyType: 'STRING', subString: true, status: '202', responseBody: 'ok', delayMs: '2000', times: '3', timeToLive: '120' });
    expect(read.preserved).toEqual(['httpRequest.keepAlive', 'httpResponse.reasonPhrase', 'percentage']);
    const again = writeAdvanced(read.form, original);
    expect(again).toMatchObject({ httpRequest: { keepAlive: true, path: { not: true, value: '/x' } }, httpResponse: { reasonPhrase: 'Fine', body: 'ok', delay: { timeUnit: 'MILLISECONDS', value: 2000 } }, percentage: 50 });
    const errored = writeAdvanced({ ...read.form, action: 'error', dropConnection: true, responseBytes: 'x' }, original);
    expect(errored.httpResponse).toBeUndefined();
    expect(errored.httpError).toEqual({ dropConnection: true, responseBytes: 'eA==' });
  });

  it('edits a body matcher it has no field for as JSON', () => {
    const original = { httpRequest: { path: '/w', body: { type: 'WASM', module: 'm' } }, httpResponse: { statusCode: 200 } };
    const read = readAdvanced(original);
    expect(read.form.bodyType).toBe('OTHER');
    expect(read.preserved).not.toContain('httpRequest.body');
    expect(writeAdvanced(read.form, original).httpRequest).toMatchObject({ body: { type: 'WASM', module: 'm' } });
    const changed = writeAdvanced({ ...read.form, body: '{"type": "GRAPHQL", "query": "{ a }"}' }, original);
    expect((changed.httpRequest as Record<string, unknown>).body).toEqual({ type: 'GRAPHQL', query: '{ a }' });
    expect(advancedProblem({ ...read.form, body: '[1]' })).toBe('mocks.problem.bodyMatcher');
  });

  it('edits an action it has no form for as JSON, and switching away drops it', () => {
    const original = { httpRequest: { path: '/s' }, httpOverrideForwardedRequest: { requestOverride: { path: '/old' } } };
    const read = readAdvanced(original);
    expect(read.form.action).toBe('other');
    expect(read.form.otherAction).toBe('httpOverrideForwardedRequest');
    expect(read.preserved).not.toContain('httpOverrideForwardedRequest');
    const again = writeAdvanced({ ...read.form, otherJson: '{"requestOverride": {"path": "/new"}}' }, original);
    expect(again.httpOverrideForwardedRequest).toEqual({ requestOverride: { path: '/new' } });
    expect(again.httpResponse).toBeUndefined();
    const plain = writeAdvanced({ ...read.form, action: 'response' }, original);
    expect(plain.httpOverrideForwardedRequest).toBeUndefined();
    expect(plain.httpResponse).toMatchObject({ statusCode: 200 });
    const fresh = writeAdvanced({ ...EMPTY_ADVANCED, action: 'other' }, undefined);
    expect(fresh.httpOverrideForwardedRequest).toMatchObject({ httpRequest: { headers: { Host: ['backend:8080'] } } });
    expect(fresh.httpResponse).toBeUndefined();
    expect(advancedProblem({ ...read.form, otherJson: '{' })).toBe('mocks.problem.otherAction');
    // half-typed JSON is still written, for the review to show
    expect(writeAdvanced({ ...read.form, otherJson: '{' }, original).httpOverrideForwardedRequest).toBe('{');
  });

  it('says why it cannot be saved', () => {
    expect(advancedProblem({ ...EMPTY_ADVANCED, path: '!' })).toBe('mocks.problem.path');
    expect(advancedProblem({ ...EMPTY_ADVANCED, times: 'x' })).toBe('mocks.problem.times');
    expect(advancedProblem({ ...EMPTY_ADVANCED, bodyType: 'JSON', body: '{' })).toBe('mocks.problem.bodyJson');
    expect(advancedProblem({ ...EMPTY_ADVANCED, bodyType: 'REGEX', body: '(' })).toBe('mocks.problem.regex');
    expect(advancedProblem({ ...EMPTY_ADVANCED, action: 'forward', forwardHost: 'h', forwardPort: '0' })).toBe('mocks.problem.port');
    expect(advancedProblem(EMPTY_ADVANCED)).toBeUndefined();
  });
});

describe('the review diff', () => {
  it('marks removed and added lines around the common ones', () => {
    expect(lineDiff('a\nb\nc', 'a\nx\nc')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'x' },
      { kind: 'same', text: 'c' },
    ]);
  });
});

describe('removing a kept field', () => {
  it('drops a top-level or nested field and leaves the original alone', () => {
    const original = { scenarioName: 's', httpRequest: { path: '/a', headers: { A: ['1'] } } };
    expect(withoutField(original, 'httpRequest.headers')).toEqual({ scenarioName: 's', httpRequest: { path: '/a' } });
    expect(withoutField(original, 'scenarioName')).toEqual({ httpRequest: { path: '/a', headers: { A: ['1'] } } });
    expect(original.httpRequest.headers).toEqual({ A: ['1'] });
  });
});
