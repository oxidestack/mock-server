import { describe, expect, it } from 'vitest';
import { boundMocks, cleanName, layout, orderStates, scenarioPath, secondsLeft, setStateBody, statesOf, transitionsOf } from './scenarios.ts';

describe('scenario names', () => {
  it('keeps a plain name', () => {
    expect(cleanName('Login flow')).toEqual({ label: 'Login flow', llm: false, isolatedBy: undefined });
  });
  it('shortens a generated LLM conversation and names its isolation', () => {
    expect(cleanName('__llm_conv_0f6c2a9e-1111-2222-3333-444455556666')).toEqual({ label: '0f6c2a9e', llm: true, isolatedBy: undefined });
    expect(cleanName('__llm_conv_0f6c2a9e-1111__iso=header:X-Session')).toEqual({ label: '0f6c2a9e', llm: true, isolatedBy: 'header:X-Session' });
    expect(cleanName('__llm_conv_ab__iso=query_parameter:sid').isolatedBy).toBe('query:sid');
  });
});

describe('state order', () => {
  it('puts Started first, turns by number and __done last', () => {
    expect(orderStates(['__done', 'turn_10', 'Paid', 'turn_2', 'Started', 'Cart', 'turn_2'])).toEqual(['Started', 'Cart', 'Paid', 'turn_2', 'turn_10', '__done']);
  });
});

const mocks = boundMocks([
  { id: 'a', value: { scenarioName: 'S', scenarioState: 'Started', newScenarioState: 'Paid', httpRequest: { method: 'POST', path: '/pay' } }, truncated: false },
  { id: 'b', value: { scenarioName: 'S', scenarioState: 'Paid', httpRequest: { path: { not: true, value: '/x' } } }, truncated: true },
  { id: 'c', value: { scenarioName: 'S', httpRequest: { method: 'GET', path: '/any' } }, truncated: false },
  { id: 'd', value: { scenarioName: 'T', dnsRequest: { name: 'a.test' } }, truncated: false },
  { id: 'e', value: { httpRequest: { path: '/free' } }, truncated: false },
]);

describe('bound mocks', () => {
  it('groups the mocks by scenario with their states and labels', () => {
    expect([...mocks.keys()]).toEqual(['S', 'T']);
    const s = mocks.get('S')!;
    expect(s.map((m) => [m.id, m.label, m.state, m.next, m.truncated])).toEqual([
      ['a', 'POST /pay', 'Started', 'Paid', false],
      ['b', '!/x', 'Paid', undefined, true],
      ['c', 'GET /any', undefined, undefined, false],
    ]);
    expect(mocks.get('T')![0]!.label).toBe('dnsRequest');
  });
  it('lists every known state with its mocks, a mock for any state under each', () => {
    const states = statesOf('Shipped', mocks.get('S')!, [{ from: 'Paid', to: 'Shipped' }]);
    expect(states.map((s) => [s.state, s.mocks.map((m) => m.id)])).toEqual([
      ['Started', ['a', 'c']],
      ['Paid', ['b', 'c']],
      ['Shipped', ['c']],
    ]);
  });
  it('takes the transitions from the mocks, then the ones seen, each once', () => {
    expect(transitionsOf(mocks.get('S')!, [{ from: 'Started', to: 'Paid' }, { from: 'Paid', to: 'Started' }, { from: 'X', to: 'X' }])).toEqual([
      { from: 'Started', to: 'Paid' },
      { from: 'Paid', to: 'Started' },
    ]);
  });
});

describe('diagram layout', () => {
  it('layers states by distance from Started and marks edges going back', () => {
    const graph = layout(['Started', 'A', 'B', 'Lonely'], [{ from: 'Started', to: 'A' }, { from: 'A', to: 'B' }, { from: 'B', to: 'Started' }]);
    const x = Object.fromEntries(graph.nodes.map((n) => [n.state, n.x]));
    expect(x.Started).toBe(0);
    expect(x.A! > x.Started!).toBe(true);
    expect(x.B! > x.A!).toBe(true);
    expect(x.Lonely! > x.B!).toBe(true);
    expect(graph.edges.map((e) => e.back)).toEqual([false, false, true]);
    expect(graph.width).toBeGreaterThan(x.Lonely!);
  });
  it('stacks states of one layer', () => {
    const graph = layout(['Started', 'A', 'B'], [{ from: 'Started', to: 'A' }, { from: 'Started', to: 'B' }]);
    const [a, b] = ['A', 'B'].map((s) => graph.nodes.find((n) => n.state === s)!);
    expect(a!.x).toBe(b!.x);
    expect(b!.y).toBeGreaterThan(a!.y);
  });
});

describe('requests', () => {
  it('adds a timed transition only with a positive delay and a next state', () => {
    expect(setStateBody(' Paid ', '', '')).toEqual({ state: 'Paid' });
    expect(setStateBody('Paid', '1500', 'Shipped')).toEqual({ state: 'Paid', transitionAfterMs: 1500, nextState: 'Shipped' });
    expect(setStateBody('Paid', '1500', '')).toEqual({ state: 'Paid' });
    expect(setStateBody('Paid', 'soon', 'Shipped')).toEqual({ state: 'Paid' });
  });
  it('escapes the name and counts down', () => {
    expect(scenarioPath('a b/c', true)).toBe('scenario/a%20b%2Fc/trigger');
    expect(secondsLeft({ next: 'x', at: 2_500 }, 1_000)).toBe('1.5');
    expect(secondsLeft({ next: 'x', at: 0 }, 1_000)).toBe('0.0');
  });
});
