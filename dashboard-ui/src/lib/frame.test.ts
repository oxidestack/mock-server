import { describe, expect, it } from 'vitest';
import { parseFrame, reconcile, type Row, same, unchanged } from './frame.ts';

const row = (key: string, extra: Record<string, unknown> = {}): Row => ({ key, ...extra });

describe('parsing a frame', () => {
  it('keeps the panels it carries and the flags, and drops rows without a key', () => {
    const frame = parseFrame(
      JSON.stringify({
        logMessages: [{ key: 'a' }, { nokey: 1 }, null, 'x'],
        activeExpectations: [],
        activeExpectationsTotal: 7,
        frameLimitReached: true,
        unknown: 1,
      }),
    );
    expect(frame).toEqual({ logMessages: [{ key: 'a' }], activeExpectations: [], activeExpectationsTotal: 7, frameLimitReached: true });
    expect(frame && 'recordedRequests' in frame).toBe(false);
  });

  it('refuses text that is not a JSON object', () => {
    expect(['', '{', '[]', '3', 'null'].map(parseFrame)).toEqual(Array(5).fill(undefined));
  });

  it('carries the server error', () => {
    expect(parseFrame('{"error":"bad matcher"}')).toEqual({ error: 'bad matcher' });
  });
});

describe('reconciling rows', () => {
  it('keeps the object of a row whose key and content are unchanged', () => {
    const a = row('a', { v: { x: [1, 2] } });
    const b = row('b');
    const next = reconcile([a, b], [row('c'), row('a', { v: { x: [1, 2] } }), row('b')], { hold: false });
    expect(next.map((r) => r.key)).toEqual(['c', 'a', 'b']);
    expect(next[1]).toBe(a);
    expect(next[2]).toBe(b);
  });

  it('takes the new object when the content changed under the same key', () => {
    const a = row('a', { v: 1 });
    const next = reconcile([a], [row('a', { v: 2 })], { hold: false });
    expect(next[0]).not.toBe(a);
    expect(next[0]!.v).toBe(2);
  });

  it('drops rows the frame no longer has while following, and holds them otherwise, up to the limit', () => {
    const previous = [row('b'), row('a')];
    expect(reconcile(previous, [row('c'), row('b')], { hold: false }).map((r) => r.key)).toEqual(['c', 'b']);
    expect(reconcile(previous, [row('c'), row('b')], { hold: true }).map((r) => r.key)).toEqual(['c', 'b', 'a']);
    expect(reconcile(previous, [row('d'), row('c')], { hold: true, limit: 3 }).map((r) => r.key)).toEqual(['d', 'c', 'b']);
  });

  it('holds at most 10,000 rows by default, and keeps one row per key', () => {
    let held: Row[] = [];
    for (let frame = 0; frame < 120; frame++) {
      const incoming = Array.from({ length: 100 }, (_, i) => row(`r${frame * 100 + (99 - i)}`));
      held = reconcile(held, incoming, { hold: true });
    }
    expect(held).toHaveLength(10_000);
    expect(held[0]!.key).toBe('r11999');
    expect(reconcile([], [row('a'), row('a')], { hold: false })).toHaveLength(1);
  });

  it('tells an unchanged list apart', () => {
    const a = row('a');
    expect(unchanged([a], [a])).toBe(true);
    expect(unchanged([a], [row('a')])).toBe(false);
    expect(unchanged([a], [])).toBe(false);
  });
});

describe('structural equality', () => {
  it('compares JSON values deeply', () => {
    expect(same({ a: [1, { b: 'x' }] }, { a: [1, { b: 'x' }] })).toBe(true);
    expect(same({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(same([1], { 0: 1 })).toBe(false);
    expect(same(null, {})).toBe(false);
  });
});

describe('applying frames to a feed', () => {
  it('takes each frame as the whole state: what it leaves out is empty, and counts frames', async () => {
    const { applyFrame, EMPTY_FEED } = await import('./frame.ts');
    const one = applyFrame(EMPTY_FEED, { logMessages: [row('a')], activeExpectationsTotal: 3, error: 'x' });
    expect(one.logMessages).toEqual([row('a')]);
    expect(one.activeExpectationsTotal).toBe(3);
    expect(one.error).toBe('x');
    const two = applyFrame(one, { recordedRequests: [row('r')] });
    expect(two.logMessages).toEqual([]);
    expect(two.recordedRequests).toEqual([row('r')]);
    expect(two.activeExpectationsTotal).toBe(0);
    expect(two.error).toBeUndefined();
    expect(two.frames).toBe(2);
  });
});
