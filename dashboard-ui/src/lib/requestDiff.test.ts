import { describe, expect, it } from 'vitest';
import { withoutIgnored } from './requestDiff.ts';

describe('withoutIgnored', () => {
  const diffs = [
    { field: 'path', diffType: 'CHANGED', expectedValue: '/a', actualValue: '/b' },
    { field: 'header.Date', diffType: 'CHANGED' },
    { field: 'header.x-request-id', diffType: 'ADDED' },
  ];
  it('keeps everything when nothing is ignored', () => expect(withoutIgnored(diffs, ' , ')).toEqual(diffs));
  it('leaves out the named headers, whatever their case', () => expect(withoutIgnored(diffs, 'date, X-Request-Id').map((d) => d.field)).toEqual(['path']));
  it('never leaves out a field that is no header', () => expect(withoutIgnored(diffs, 'path').map((d) => d.field)).toEqual(['path', 'header.Date', 'header.x-request-id']));
});
