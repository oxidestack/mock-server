import { describe, expect, it } from 'vitest';
import { conversationProblem, EMPTY_CONVERSATION, EMPTY_TURN, mcpRequest, storedConversations, toolArguments } from './llm.ts';

describe('LLM conversations', () => {
  it('writes the tool arguments with only what is set', () => {
    const args = toolArguments({
      ...EMPTY_CONVERSATION,
      model: ' gpt-x ',
      isolateSource: 'header',
      isolateName: 'X-Session',
      turns: [{ ...EMPTY_TURN, turnIndex: '0', text: 'Hi' }, { ...EMPTY_TURN, contains: 'bye', toolCalls: '[{"name":"f","arguments":{"a":1}}]', streaming: true, errorStatus: '529', retryAfter: '2' }],
    }, ['a', 'b']);
    expect(args).toEqual({
      provider: 'OPENAI',
      path: '/v1/chat/completions',
      model: 'gpt-x',
      isolateBy: { source: 'header', name: 'X-Session' },
      turns: [
        { match: { turnIndex: 0 }, response: { text: 'Hi' } },
        { match: { latestMessageContains: 'bye' }, response: { toolCalls: [{ name: 'f', arguments: { a: 1 } }], streaming: true }, chaos: { errorStatus: 529, retryAfter: '2' } },
      ],
      ids: ['a', 'b'],
    });
    expect(mcpRequest({ x: 1 })).toMatchObject({ method: 'tools/call', params: { name: 'create_llm_conversation', arguments: { x: 1 } } });
  });

  it('reads conversations back from their expectations, in turn order', () => {
    const scenario = '__llm_conv_1__iso=query_parameter:sid';
    const stored = storedConversations([
      { id: 'b', scenarioName: scenario, scenarioState: 'turn_1', httpRequest: { path: '/v1/messages' }, httpLlmResponse: { provider: 'ANTHROPIC', completion: { text: 'Two', toolCalls: [{ name: 'f', arguments: '{}' }] }, conversationPredicates: { latestMessageRole: 'USER' }, chaos: { errorStatus: 529 } } },
      { id: 'a', scenarioName: scenario, scenarioState: 'Started', httpRequest: { path: '/v1/messages' }, httpLlmResponse: { provider: 'ANTHROPIC', model: 'm', completion: { text: 'One', streaming: true }, conversationPredicates: { turnIndex: 0 } } },
      { id: 'x', scenarioName: 'other', httpLlmResponse: {} },
    ]);
    expect(stored).toHaveLength(1);
    expect(stored[0]!.ids).toEqual(['a', 'b']);
    expect(stored[0]!.form).toMatchObject({ provider: 'ANTHROPIC', path: '/v1/messages', model: 'm', isolateSource: 'queryParameter', isolateName: 'sid' });
    expect(stored[0]!.form.turns.map((t) => [t.turnIndex, t.text, t.streaming, t.role, t.errorStatus])).toEqual([['0', 'One', true, '', ''], ['', 'Two', false, 'USER', '529']]);
  });

  it('says why a conversation cannot be registered', () => {
    expect(conversationProblem(EMPTY_CONVERSATION)).toBeUndefined();
    expect(conversationProblem({ ...EMPTY_CONVERSATION, turns: [] })).toBe('mocks.llm.problem.turns');
    expect(conversationProblem({ ...EMPTY_CONVERSATION, isolateSource: 'cookie' })).toBe('mocks.llm.problem.isolation');
    expect(conversationProblem({ ...EMPTY_CONVERSATION, turns: [{ ...EMPTY_TURN, toolCalls: '{}' }] })).toBe('mocks.llm.problem.toolCalls');
  });
});
