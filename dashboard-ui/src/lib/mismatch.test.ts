import { describe, expect, it } from 'vitest';
import { anyOfOf, fieldDiff, hint, mockFor } from './mismatch.ts';

describe('hints', () => {
  it('word the advice as the server does', () => {
    expect(hint('method', ['expected: GET but was: POST'])).toBe('use method GET not POST');
    expect(hint('path', ["expected '/a/' but was '/a'"])).toBe('add trailing slash: send /a/ not /a');
    expect(hint('headers', ['Expected X-Id but was x-id'])).toBe('header name case mismatch: send X-Id not x-id');
    expect(hint('body', ['JSON schema failed'])).toBe('request body does not match the expected JSON schema');
    expect(hint('unknown', ['x'])).toBe('');
    expect(hint('path', [])).toBe('');
  });
});

describe('field diffs', () => {
  it('mark the part that differs', () => {
    const diff = fieldDiff(['method matched failed: expected: GET but was: POST'])!;
    expect(diff.expected).toEqual({ before: '', changed: 'GE', after: 'T' });
    const path = fieldDiff(["expected '/orders/1' but was '/orders/2'"])!;
    expect(path.expected).toEqual({ before: '/orders/', changed: '1', after: '' });
    expect(path.actual.changed).toBe('2');
  });
  it('read the matchers\' own wording, with expected and found on lines of their own', () => {
    const lines = ['  string or regex match failed expected:\n\n    /orders/new\n\n   found:\n\n    /orders/\n'];
    expect(fieldDiff(lines)?.expected).toEqual({ before: '/orders/', changed: 'new', after: '' });
    expect(fieldDiff(lines)?.actual).toEqual({ before: '/orders/', changed: '', after: '' });
    expect(hint('path', lines)).toBe('use path /orders/new not /orders/');
  });
  it('say nothing when the text names no pair', () => {
    expect(fieldDiff(['no match'])).toBeUndefined();
  });
});

describe('anyOf', () => {
  it('reads the branches and the closest', () => {
    const any = anyOfOf({ closestBranch: 1, branches: [{ branch: 0, matches: false, differingFieldCount: 2, differingFields: ['method', 'path'] }, { branch: 1, matches: false, differingFieldCount: 1, differingFields: ['body'] }] })!;
    expect(any.closestBranch).toBe(1);
    expect(any.branches[1]!.differingFields).toEqual(['body']);
    expect(anyOfOf({})).toBeUndefined();
  });
});

describe('a mock from a request', () => {
  it('answers 200 to the request as it came', () => {
    expect(mockFor({ method: 'POST', path: '/x', body: 'hi', headers: { host: ['h'] } })).toEqual({ httpRequest: { method: 'POST', path: '/x', body: 'hi' }, httpResponse: { statusCode: 200 } });
  });
});
