import { describe, expect, it } from 'vitest';
import { readableError } from './serverError.ts';

describe('server errors', () => {
  it('list the validation errors the server names', () => {
    const text = 'incorrect expectation json format for:\n\n  {}\n\n schema validation errors:\n\n  1 error:\n   - $.httpResponse.statusCode: string found, integer expected\n';
    expect(readableError(text).points).toEqual(['$.httpResponse.statusCode: string found, integer expected']);
  });

  it('fall back to the first line', () => {
    expect(readableError('\nsomething broke\nmore').points).toEqual(['something broke']);
    expect(readableError('').points).toEqual([]);
  });
});
