import { describe, expect, it } from 'vitest';
import { isDenied, matchesAudit, readAudit } from './audit.ts';

const entry = { epochTimeMs: 2, method: 'PUT', operation: 'expectation', outcome: 'AUTHORIZED', path: '/mockserver/expectation', principal: 'anonymous', principalSource: 'none', sourceAddress: '[::1]:5', summary: 'Created or updated expectations' };

describe('readAudit', () => {
  it('reads entries newest first and fills missing fields', () => {
    const list = readAudit([{ ...entry, epochTimeMs: 1 }, entry, null, { method: 7 }])!;
    expect(list.map((e) => e.epochTimeMs)).toEqual([2, 1, 0]);
    expect(list[2]!.method).toBe('');
  });
  it('is undefined for anything but a list', () => {
    expect(readAudit({})).toBeUndefined();
  });
});

describe('matchesAudit', () => {
  it('matches every word in any column, case folded', () => {
    expect(matchesAudit(entry, '')).toBe(true);
    expect(matchesAudit(entry, 'put ANONYMOUS')).toBe(true);
    expect(matchesAudit(entry, 'put denied')).toBe(false);
  });
  it('tells denials', () => {
    expect(isDenied(entry)).toBe(false);
    expect(isDenied({ ...entry, outcome: 'DENIED' })).toBe(true);
  });
});
