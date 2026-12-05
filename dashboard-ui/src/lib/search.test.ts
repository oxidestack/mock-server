import { describe, expect, it } from 'vitest';
import { matches, parseSearch } from './search.ts';

const all = ['status', 'method', 'path', 'host', 'operation'] as const;

describe('a panel search', () => {
  it('reads words, operators and a regex, and reports operators the panel cannot use', () => {
    expect(parseSearch('  Hello status:404 path:/a ', all)).toMatchObject({ words: ['hello'], operators: { status: '404', path: '/a' }, unsupported: [] });
    expect(parseSearch('status:500 x', []).unsupported).toEqual(['status']);
    expect(parseSearch('/ab+c/', all).regex?.test('xABBC')).toBe(true);
    expect(parseSearch('/(/', all).badRegex).toBe(true);
    expect(parseSearch('path:', all).words).toEqual(['path:']);
  });

  it('matches words anywhere, status by code or class, method whole, path and host by part', () => {
    const facts = { text: 'GET /orders/7 order lookup', status: 404, method: 'GET', path: '/orders/7', host: 'shop.local:8080' };
    const yes = ['order', 'status:404', 'status:4xx', 'method:get', 'path:/orders', 'host:shop', 'lookup status:4xx'];
    const no = ['missing', 'status:500', 'status:5xx', 'method:POST', 'path:/users', 'host:other'];
    for (const text of yes) expect(matches(parseSearch(text, all), facts), text).toBe(true);
    for (const text of no) expect(matches(parseSearch(text, all), facts), text).toBe(false);
    expect(matches(parseSearch('/orders\\/\\d+/', all), facts)).toBe(true);
    expect(matches(parseSearch('status:404', all), { text: '' })).toBe(false);
  });

  it('ignores an operator the panel cannot use, and a regex that does not compile', () => {
    expect(matches(parseSearch('status:500', []), { text: 'anything' })).toBe(true);
    expect(matches(parseSearch('/(/', all), { text: 'x' })).toBe(true);
  });
});
