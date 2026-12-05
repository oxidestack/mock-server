import { describe, expect, it } from 'vitest';
import { badPathRegex, EMPTY_FILTER, matcher, pairs, readPresets, savePreset } from './filter.ts';

describe('the request filter', () => {
  it('is everything while off', () => {
    expect(matcher({ ...EMPTY_FILTER, path: '/a' })).toEqual({});
  });

  it('becomes the request matcher the live socket takes', () => {
    expect(
      matcher({
        ...EMPTY_FILTER,
        enabled: true,
        method: 'POST',
        path: '/orders/.*',
        bodyContains: 'sku',
        secure: 'no',
        keepAlive: 'yes',
        headers: 'X-Trace: 1\nbad line\n: novalue',
        query: 'page=2',
        cookies: 'session=abc',
      }),
    ).toEqual({
      method: 'POST',
      path: '/orders/.*',
      body: { type: 'STRING', string: 'sku', subString: true },
      secure: false,
      keepAlive: true,
      headers: [{ name: 'X-Trace', values: ['1'] }],
      queryStringParameters: [{ name: 'page', values: ['2'] }],
      cookies: [{ name: 'session', value: 'abc' }],
    });
  });

  it('reads name and value pairs', () => {
    expect(pairs('a: 1\nb=2\n\n=3')).toEqual([
      { name: 'a', value: '1' },
      { name: 'b', value: '2' },
    ]);
  });

  it('warns about a path regex that does not compile', () => {
    expect([badPathRegex('/plain'), badPathRegex('/a/.*'), badPathRegex('/a/(')]).toEqual([false, false, true]);
  });
});

describe('the presets', () => {
  it('drop what does not parse, nameless and duplicate entries, and fix bad fields', () => {
    expect(readPresets('nope')).toEqual([]);
    const read = readPresets(JSON.stringify([{ name: 'a', filter: { path: '/x', secure: 'maybe', enabled: true } }, { name: 'a', filter: {} }, { filter: {} }, { name: ' ', filter: {} }]));
    expect(read).toEqual([{ name: 'a', filter: { ...EMPTY_FILTER, path: '/x', enabled: true } }]);
  });

  it('save over the same name, sorted', () => {
    const list = savePreset(savePreset([], { name: 'b', filter: EMPTY_FILTER }), { name: 'a', filter: EMPTY_FILTER });
    expect(savePreset(list, { name: 'b', filter: { ...EMPTY_FILTER, path: '/n' } }).map((p) => [p.name, p.filter.path])).toEqual([
      ['a', ''],
      ['b', '/n'],
    ]);
  });
});
