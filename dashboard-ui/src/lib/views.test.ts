import { describe, expect, it } from 'vitest';
import { GROUP_IDS, GROUPS, groupsOf, hashFor, parseHash, readView, startView, VIEW_IDS } from './views.ts';

describe('the views', () => {
  it('are 21, each in at least one group, and Trace in two', () => {
    expect(VIEW_IDS).toHaveLength(21);
    for (const view of VIEW_IDS) expect(groupsOf(view).length).toBeGreaterThan(0);
    expect(groupsOf('sessions')).toEqual(['observe', 'ai']);
    expect(GROUP_IDS.flatMap((group) => GROUPS[group])).toHaveLength(22);
  });

  it('read an id, the old mcp-tools as Mocks, and nothing else', () => {
    expect(readView('traffic')).toBe('traffic');
    expect(readView('mcp-tools')).toBe('composer');
    expect([null, undefined, '', 'Traffic', 'nope', '__proto__'].map(readView)).toEqual(Array(6).fill(undefined));
  });
});

describe('the hash', () => {
  it('names the view and carries its query', () => {
    const route = parseHash('#/traffic?q=status%3A500');
    expect(route.view).toBe('traffic');
    expect(route.query.get('q')).toBe('status:500');
    expect(parseHash('#dashboard').view).toBe('dashboard');
    expect(parseHash('').view).toBeUndefined();
    expect(parseHash('#/%E0%A4%A').view).toBeUndefined();
  });

  it('is written back the same way', () => {
    expect(hashFor('slo')).toBe('#/slo');
    expect(hashFor('traffic', new URLSearchParams({ q: 'path:/a' }))).toBe('#/traffic?q=path%3A%2Fa');
    expect(parseHash(hashFor('traffic', new URLSearchParams({ q: 'x y' }))).query.get('q')).toBe('x y');
  });

  it('chooses the start view: the hash, else the stored view, else Get Started', () => {
    expect(startView('#/metrics', 'audit')).toBe('metrics');
    expect(startView('#/unknown', 'audit')).toBe('audit');
    expect(startView('', 'stale-view')).toBe('get-started');
    expect(startView('', null)).toBe('get-started');
  });
});

describe('a link to a view', () => {
  it('keeps the page path and query, which a bare hash would lose to <base href>', async () => {
    const { pageUrlWith } = await import('./views.ts');
    expect(pageUrlWith('#/slo', { pathname: '/mockserver/dashboard', search: '?lang=es&host=h' })).toBe(
      '/mockserver/dashboard?lang=es&host=h#/slo',
    );
  });
});
