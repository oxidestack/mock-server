import { describe, expect, it } from 'vitest';
import { compareRuns, conversationMocks, explainArguments, laneMatches, lanes, layoutGraph, mergedConversation, mermaidOf, readServerDiff } from './sessions.ts';
import { combineTraffic } from './traffic.ts';

const chat = (key: string, time: string, messages: { role: string; content: string }[], answer: string, extra: { headers?: object; tool?: string; tokens?: number } = {}) => ({
  key,
  timestamp: `2026-12-05 10:00:${time}`,
  value: {
    httpRequest: { method: 'POST', path: '/v1/chat/completions', headers: { Host: ['llm.test'], ...extra.headers }, body: { type: 'JSON', json: { model: 'm', messages } } },
    httpResponse: {
      statusCode: 200,
      body: {
        type: 'JSON',
        json: {
          choices: [{ message: { role: 'assistant', content: answer, ...(extra.tool === undefined ? {} : { tool_calls: [{ function: { name: extra.tool, arguments: '{}' } }] }) } }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: extra.tokens ?? 2 },
        },
      },
    },
  },
});

const mocks = conversationMocks([
  { scenarioName: '__llm_conv_support__iso=header:X-Session', httpRequest: { path: '/v1/chat/completions' }, httpLlmResponse: {} },
  { scenarioName: '__llm_conv_support__iso=header:X-Session', httpRequest: { path: '/v1/chat/completions' } },
  { scenarioName: 'other', httpRequest: { path: '/x' } },
]);

describe('lanes', () => {
  it('reads the conversation mocks and their isolation', () => {
    expect(mocks).toEqual([{ scenario: '__llm_conv_support__iso=header:X-Session', name: 'support', path: '/v1/chat/completions', isolation: { source: 'header', name: 'X-Session' } }]);
  });

  it('groups LLM calls by scenario and isolation value, else by host', () => {
    const rows = combineTraffic(
      [
        chat('1', '01', [{ role: 'user', content: 'hi' }], 'a', { headers: { 'X-Session': ['s1'] } }),
        chat('2', '02', [{ role: 'user', content: 'hi' }], 'b', { headers: { 'X-Session': ['s2'] } }),
        chat('3', '03', [{ role: 'user', content: 'hi' }], 'c', { headers: { 'X-Session': ['s1'] }, tokens: 5 }),
        { key: '4', timestamp: '2026-12-05 10:00:04', value: { httpRequest: { method: 'GET', path: '/plain' } } },
      ],
      [],
    );
    const found = lanes(rows, mocks);
    expect(found.map((l) => [l.name, l.isolationValue, l.rows.length, l.tokens])).toEqual([
      ['support', 's1', 2, 7],
      ['support', 's2', 1, 2],
    ]);
    expect(lanes(rows, []).map((l) => [l.basis, l.name])).toEqual([['host', 'llm.test']]);
    expect(laneMatches(found[1]!, 's2')).toBe(true);
    expect(laneMatches(found[1]!, 'nope')).toBe(false);
    expect(explainArguments(found[0]!)).toEqual({ provider: 'AUTO', path: '/v1/chat/completions', isolationType: 'header', isolationKey: 'X-Session', isolationValue: 's1' });
  });
});

describe('runs', () => {
  const run = (key: string, second: string, tool?: string) =>
    lanes(
      combineTraffic(
        [
          chat(`${key}1`, '01', [{ role: 'user', content: 'plan' }], 'step one', tool === undefined ? {} : { tool }),
          chat(`${key}2`, '02', [{ role: 'user', content: 'plan' }, { role: 'assistant', content: 'step one' }, { role: 'user', content: second }], 'done'),
        ],
        [],
      ),
      [],
    )[0]!;

  it('merges the conversation across requests', () => {
    const merged = mergedConversation(run('a', 'go on'));
    expect(merged.turns.map((t) => t.text)).toEqual(['plan', 'step one', 'go on', 'done']);
    expect(merged.divergedAt).toBeUndefined();
  });

  it('notes a history that does not extend the one before', () => {
    const lane = run('a', 'go on');
    lane.rows.push(lanes(combineTraffic([chat('x', '03', [{ role: 'user', content: 'other plan' }], 'no')], []), [])[0]!.rows[0]!);
    expect(mergedConversation(lane).divergedAt).toBe(2);
  });

  it('compares two runs step by step', () => {
    expect(compareRuns(run('a', 'go on'), run('b', 'go on')).same).toBe(true);
    const different = compareRuns(run('a', 'go on'), run('b', 'stop', 'search'));
    expect(different.same).toBe(false);
    expect(different.firstDivergence).toBe(0);
    expect(different.steps[0]!.b!.tools).toBe('search');
  });
});

describe('the server', () => {
  it('writes the call graph as Mermaid', () => {
    const text = mermaidOf({
      nodes: [
        { id: 'm0', kind: 'USER', label: 'say "hi"' },
        { id: 'm1', kind: 'ASSISTANT', label: 'ok' },
        { id: 'm1_tc0', kind: 'TOOL_CALL', label: 'search' },
      ],
      edges: [
        { from: 'm0', to: 'm1', kind: 'NEXT' },
        { from: 'm1', to: 'm1_tc0', kind: 'INVOKES' },
      ],
    });
    expect(text).toBe(['flowchart TB', '  m0(["user: say #quot;hi#quot;"])', '  m1["assistant: ok"]', '  m1_tc0>"tool_call: search"]', '  m0 --> m1', '  m1 -. invokes .-> m1_tc0'].join('\n'));
    expect(mermaidOf(null)).toBe('');
  });

  it('reads the run diff', () => {
    expect(
      readServerDiff({
        promptChanged: true,
        messageDiffs: [{ changeType: 'CHANGED', role: 'USER', beforeText: 'a', afterText: 'b' }],
        toolCallsAdded: ['x({})'],
        toolCallsRemoved: [],
        tokenDelta: { inputTokensBefore: 1, inputTokensAfter: 2, outputTokensBefore: 3, outputTokensAfter: 4, costUsdBefore: 0, costUsdAfter: 0.5 },
      }),
    ).toEqual({
      promptChanged: true,
      messageDiffs: [{ change: 'CHANGED', role: 'USER', before: 'a', after: 'b' }],
      toolCallsAdded: ['x({})'],
      toolCallsRemoved: [],
      tokens: { inputBefore: 1, inputAfter: 2, outputBefore: 3, outputAfter: 4, costBefore: 0, costAfter: 0.5 },
    });
    expect(readServerDiff({})).toBeUndefined();
  });
});

describe('layoutGraph', () => {
  const graph = {
    nodes: [
      { id: 'm0', kind: 'USER', label: 'hi' },
      { id: 'm1', kind: 'ASSISTANT', label: 'calling' },
      { id: 'm1_tc0', kind: 'TOOL_CALL', label: 'search' },
      { id: 'm1_tc1', kind: 'TOOL_CALL', label: 'fetch' },
      { id: 'm2', kind: 'TOOL', label: 'found' },
    ],
    edges: [
      { from: 'm0', to: 'm1', kind: 'NEXT' },
      { from: 'm1', to: 'm1_tc0', kind: 'INVOKES' },
      { from: 'm1', to: 'm1_tc1', kind: 'INVOKES' },
      { from: 'm1', to: 'm2', kind: 'NEXT' },
      { from: 'm1_tc0', to: 'm2', kind: 'RESULT' },
    ],
  };

  it('puts messages in a column and each call beside its assistant message, one row apiece', () => {
    const { boxes, links, height } = layoutGraph(graph);
    const at = (id: string) => boxes.find((b) => b.id === id)!;
    expect(boxes).toHaveLength(5);
    expect([at('m0').y, at('m1').y, at('m2').y]).toEqual([0, 48, 144]);
    expect(at('m1_tc0').y).toBe(at('m1').y);
    expect(at('m1_tc1').y).toBe(at('m1').y + 48);
    expect(at('m1_tc0').x).toBeGreaterThan(at('m1').x);
    expect(links.map((l) => l.kind)).toEqual(['next', 'invokes', 'invokes', 'next', 'result']);
    expect(height).toBe(144 + 30);
  });

  it('is empty for no graph', () => {
    expect(layoutGraph(undefined)).toEqual({ boxes: [], links: [], width: 0, height: 0 });
  });
});
