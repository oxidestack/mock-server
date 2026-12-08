import { describe, expect, it } from 'vitest';
import { boundPorts, dateTimeMatcher, dateTimeValueValid, deriveRequest, draftOf, EMPTY_DATE_TIME, forbiddenHeader, previewMatch, sampleFromDerived, withMatcherLine } from './matcherTools.ts';

describe('date-time matchers', () => {
  it('writes only what is set', () => {
    expect(dateTimeMatcher(EMPTY_DATE_TIME)).toEqual({ after: 'now -1 days' });
    expect(dateTimeMatcher({ ...EMPTY_DATE_TIME, comparison: 'before', value: ' 2026-10-21T15:00:00Z ', zone: 'Europe/Moscow', truncateActual: 'startOfDay', applyTruncationLast: true, not: true })).toEqual({
      not: true,
      before: '2026-10-21T15:00:00Z',
      zone: 'Europe/Moscow',
      truncateActual: 'startOfDay',
      applyTruncationLast: true,
    });
  });

  it('accepts now with offsets and ISO date-times only', () => {
    for (const ok of ['now', 'now -1 days', 'now +2 hours -30 minutes', '2026-10-21', '2026-10-21T15:00:00Z', '2026-10-21T15:00:00.5+03:00']) expect(dateTimeValueValid(ok)).toBe(true);
    for (const bad of ['', 'yesterday', 'now - days', '21.10.2026']) expect(dateTimeValueValid(bad)).toBe(false);
  });

  it('adds the matcher as a new line', () => {
    expect(withMatcherLine('', 'Date', ': ', { after: 'now' })).toBe('Date: {"after":"now"}');
    expect(withMatcherLine('X: 1\n\n', 'since', '=', { after: 'now' })).toBe('X: 1\nsince={"after":"now"}');
  });
});

describe('Try It', () => {
  it('derives a request and lists what it cannot', () => {
    const derived = deriveRequest({
      httpRequest: {
        method: 'POST',
        path: '/orders/{id}',
        pathParameters: { id: ['42'] },
        queryStringParameters: { page: ['2'], sort: ['[a-z]+'] },
        headers: { 'X-Tenant': ['acme'], Host: ['h'], 'X-Re': ['a.*'] },
        cookies: { session: 's' },
        body: { type: 'JSON', json: { kind: 'book' } },
        secure: true,
      },
    });
    expect(derived).toMatchObject({ method: 'POST', path: '/orders/42?page=2', body: '{"kind":"book"}' });
    expect(derived.headers).toEqual([['X-Tenant', 'acme'], ['Content-Type', 'application/json']]);
    expect(derived.underived).toEqual(['queryStringParameters.sort', 'headers.X-Re', 'secure']);
    expect(derived.refused).toEqual(['Host', 'Cookie: session']);
  });

  it('marks regex and negated paths as not derived', () => {
    expect(deriveRequest({ httpRequest: { path: '/a/.*' } }).underived).toContain('path');
    expect(deriveRequest({ httpRequest: { path: { not: true, value: '/a' } } }).underived).toContain('path');
    expect(deriveRequest({ httpRequest: { path: '/p/{x}' } })).toMatchObject({ path: '/p/1', underived: ['pathParameters.x'] });
  });

  it('knows the headers a browser refuses, and the bound ports', () => {
    expect(forbiddenHeader('Content-Length')).toBe(true);
    expect(forbiddenHeader('Sec-Fetch-Mode')).toBe(true);
    expect(forbiddenHeader('X-Id')).toBe(false);
    expect(boundPorts({ ports: [1080, 'x', 1081] })).toEqual([1080, 1081]);
  });
});

describe('would it match', () => {
  const e = { httpRequest: { method: 'POST', path: '/orders/{id}', headers: { 'x-tenant': ['ac.*'] }, body: { type: 'JSON', json: { kind: 'book' } } } };

  it('matches a request that fits, reading strings as regexes and JSON as a subset', () => {
    const preview = previewMatch(e, { method: 'POST', path: '/orders/7', headers: { 'X-Tenant': ['acme'] }, body: '{"kind":"book","n":1}' });
    expect(preview.verdict).toBe('match');
  });

  it('names the fields that differ', () => {
    const preview = previewMatch(e, { method: 'GET', path: '/orders/7/x', body: '{}' });
    expect(preview.verdict).toBe('no');
    expect(preview.fields.filter((f) => f.verdict === 'no').map((f) => f.field)).toEqual(['method', 'path', 'headers.x-tenant', 'body']);
    expect(preview.fields[0]).toMatchObject({ expected: 'POST' });
  });

  it('is unsure where only the server can tell', () => {
    expect(previewMatch({ httpRequest: { path: '/a', body: { type: 'JSON_PATH', jsonPath: '$.a' } } }, { path: '/a' }).verdict).toBe('unsure');
    expect(previewMatch({ httpRequest: { path: '/a', secure: true } }, { path: '/a' }).verdict).toBe('unsure');
    expect(previewMatch({ httpRequest: { path: { not: true, value: '/a' } } }, { path: '/b' }).verdict).toBe('match');
    expect(previewMatch({ httpRequest: { path: '/v1.0/{id}' } }, { path: '/v1x0/3' }).verdict).toBe('no');
    expect(previewMatch({ httpRequest: { path: '/v1.0/{id}' } }, { path: '/v1.0/3' }).verdict).toBe('match');
  });

  it('turns a derived request into a sample', () => {
    const derived = deriveRequest({ httpRequest: { method: 'PUT', path: '/x y', queryStringParameters: { q: ['1', '2'] }, headers: { A: ['b'] }, body: 'hi' } });
    expect(sampleFromDerived(derived)).toEqual({ method: 'PUT', path: '/x y', queryStringParameters: { q: ['1', '2'] }, headers: { A: ['b'] }, body: 'hi' });
    expect(previewMatch({ httpRequest: { method: 'PUT', path: '/x y' } }, sampleFromDerived(derived)).verdict).toBe('match');
  });
});

describe('the bar playground', () => {
  it('takes a bare request matcher or a whole expectation', () => {
    expect(draftOf('{"method":"GET","path":"/a"}')).toEqual({ httpRequest: { method: 'GET', path: '/a' } });
    expect(draftOf('{"httpRequest":{"path":"/b"},"httpResponse":{}}')).toEqual({ httpRequest: { path: '/b' }, httpResponse: {} });
    expect(draftOf('[1]')).toBeUndefined();
    expect(draftOf('{nope')).toBeUndefined();
  });
});
