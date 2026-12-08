import { describe, expect, it } from 'vitest';
import { applyPatch, changes, readUnmatched } from './unmatched.ts';

describe('explain unmatched answer', () => {
  it('reads requests, close mocks and fixes', () => {
    const answer = readUnmatched({
      truncated: false,
      unmatchedRequests: [
        {
          timestamp: '2026-12-08 10:00:00.000',
          method: 'GET',
          path: '/x',
          closestExpectations: [
            {
              expectationId: 'abcdef123',
              expectationMethod: 'GET',
              expectationPath: '/y',
              matches: false,
              differingFieldCount: 1,
              differences: { path: ['expected /y but was /x'] },
              remediation: { path: 'fix the path' },
              suggestedFix: { patch: [{ op: 'test', path: '/httpRequest/path', value: '/y' }, { op: 'replace', path: '/httpRequest/path', value: '/x' }], patchedFields: ['path'], unpatchedFields: [], matchesAfterPatch: true },
            },
          ],
        },
      ],
    });
    expect(answer?.requests[0]?.closest[0]).toMatchObject({ id: 'abcdef123', label: 'GET /y', differing: 1, differences: [['path', 'expected /y but was /x']] });
    expect(answer?.requests[0]?.closest[0]?.fix?.matchesAfterPatch).toBe(true);
    expect(readUnmatched({})).toBeUndefined();
  });
});

describe('applying a patch', () => {
  const mock = { id: 'm', httpRequest: { method: 'GET', path: '/y', headers: { a: ['1'] } }, httpResponse: { statusCode: 200 } };
  it('replaces, adds and removes, on a copy', () => {
    const patch = [
      { op: 'test' as const, path: '/httpRequest/path', value: '/y' },
      { op: 'replace' as const, path: '/httpRequest/path', value: '/x' },
      { op: 'test' as const, path: '/httpRequest/headers/a', value: ['1'] },
      { op: 'remove' as const, path: '/httpRequest/headers/a' },
      { op: 'add' as const, path: '/httpRequest/queryStringParameters', value: { q: ['1'] } },
    ];
    const result = applyPatch(mock, patch);
    expect(result.value).toEqual({ id: 'm', httpRequest: { method: 'GET', path: '/x', headers: {}, queryStringParameters: { q: ['1'] } }, httpResponse: { statusCode: 200 } });
    expect(mock.httpRequest.path).toBe('/y');
    expect(changes(patch)).toHaveLength(3);
  });
  it('fails on a test that no longer holds, and on a missing path', () => {
    expect(applyPatch(mock, [{ op: 'test', path: '/httpRequest/path', value: '/other' }]).failed?.op).toBe('test');
    expect(applyPatch(mock, [{ op: 'replace', path: '/httpRequest/nope/deeper', value: 1 }]).failed).toBeDefined();
    expect(applyPatch(mock, [{ op: 'remove', path: '/httpRequest/cookies' }]).failed).toBeDefined();
  });
  it('reads escaped tokens and array indices', () => {
    const doc = { a: { 'x/y': [1, 2] } };
    expect(applyPatch(doc, [{ op: 'replace', path: '/a/x~1y/1', value: 9 }]).value).toEqual({ a: { 'x/y': [1, 9] } });
    expect(applyPatch(doc, [{ op: 'add', path: '/a/x~1y/-', value: 3 }]).value).toEqual({ a: { 'x/y': [1, 2, 3] } });
  });
});
