import { describe, expect, it } from 'vitest';
import { bodyText, captureExpectation, captureMatcher } from './capture.ts';

const request = {
  method: 'POST',
  path: '/orders',
  queryStringParameters: { page: ['2'] },
  headers: { Host: ['localhost:1080'], 'Content-Length': ['7'], 'X-Tenant': ['acme'], 'User-Agent': ['curl'] },
  cookies: { session: 'abc' },
  body: { type: 'JSON', json: { a: 1 } },
  keepAlive: true,
};

describe('capturing a request as an expectation', () => {
  it('matches only method and path when loose', () => {
    expect(captureMatcher(request, 'loose')).toEqual({ method: 'POST', path: '/orders' });
  });

  it('adds the query and the body when moderate', () => {
    expect(captureMatcher(request, 'moderate')).toEqual({ method: 'POST', path: '/orders', queryStringParameters: { page: ['2'] }, body: { type: 'JSON', json: { a: 1 } } });
  });

  it('adds headers that do not change per call, and cookies, when exact', () => {
    const exact = captureMatcher(request, 'exact');
    expect(exact.headers).toEqual({ 'X-Tenant': ['acme'] });
    expect(exact.cookies).toEqual({ session: 'abc' });
    expect(exact.keepAlive).toBeUndefined();
  });

  it('answers with the recorded response, without its per-call headers, or a 200 when there was none', () => {
    const response = { statusCode: 201, headers: [{ name: 'content-length', values: ['2'] }, { name: 'Content-Type', values: ['application/json'] }], body: '{}' };
    expect(captureExpectation(request, response, 'loose').httpResponse).toEqual({ statusCode: 201, headers: { 'Content-Type': ['application/json'] }, body: '{}' });
    expect(captureExpectation(request, undefined, 'loose').httpResponse).toEqual({ statusCode: 200 });
  });

  it('shows a body as editable text', () => {
    expect(bodyText('plain')).toBe('plain');
    expect(bodyText({ type: 'STRING', string: 'x' })).toBe('x');
    expect(bodyText({ type: 'JSON', json: { a: 1 } })).toBe('{\n  "a": 1\n}');
    expect(bodyText({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(bodyText(undefined)).toBe('');
  });
});
