import { describe, expect, it } from 'vitest';
import { CONVERSATION_PREFIX, conversationExpectations, conversationProblem, EMPTY_CONVERSATION, EMPTY_TURN, mcpRequest, storedConversations, toolArguments, turnExtras, withExtras } from './llm.ts';
import { asLlmJava } from './llmJava.ts';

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

describe('step 2: semantic match, normalisation, output schema and streaming pace', () => {
  const turn = { ...EMPTY_TURN, turnIndex: '0', text: 'Hi', semantic: 'asks about stock', normLowercase: true, normSortKeys: false, normDrop: 'ts, id', outputSchema: '{"type":"object"}', enforceSchema: true, streaming: true, ttft: '200', tps: '50', jitter: '0.1', seed: '42', subword: false };
  const form = { ...EMPTY_CONVERSATION, turns: [turn] };

  it('sends the semantic match and only the normalisation that differs from the defaults', () => {
    const [t0] = (toolArguments(form) as { turns: { match: Record<string, unknown>; response: Record<string, unknown> }[] }).turns;
    expect(t0!.match).toEqual({ turnIndex: 0, semanticMatchAgainst: 'asks about stock', normalization: { lowercase: true, sortJsonKeys: false, dropVolatileFields: ['ts', 'id'] } });
    expect(t0!.response).toEqual({ text: 'Hi', streaming: true });
    expect((toolArguments({ ...form, turns: [{ ...EMPTY_TURN, turnIndex: '0' }] }) as { turns: { match: unknown }[] }).turns[0]!.match).toEqual({ turnIndex: 0 });
  });

  it('keeps the output schema and the pace apart, for the update that follows the tool call', () => {
    expect(turnExtras(turn)).toEqual({ outputSchema: '{"type":"object"}', enforceOutputSchema: true, streamingPhysics: { timeToFirstToken: { timeUnit: 'MILLISECONDS', value: 200 }, tokensPerSecond: 50, jitter: 0.1, seed: 42, subwordStreaming: false } });
    expect(turnExtras({ ...turn, streaming: false, outputSchema: '' })).toBeUndefined();
    const stored = { id: 'e', httpLlmResponse: { provider: 'OPENAI', completion: { text: 'Hi', streaming: true } } };
    expect(withExtras(stored, turnExtras(turn)!)).toMatchObject({ id: 'e', httpLlmResponse: { completion: { text: 'Hi', streaming: true, outputSchema: '{"type":"object"}', streamingPhysics: { tokensPerSecond: 50 } } } });
  });

  it('reads them back from the stored expectation', () => {
    const expectation = {
      scenarioName: `${CONVERSATION_PREFIX}x`,
      scenarioState: 'Started',
      id: 'e',
      httpRequest: { path: '/v1/chat/completions' },
      httpLlmResponse: {
        provider: 'OPENAI',
        completion: { text: 'Hi', streaming: true, outputSchema: '{"type":"object"}', enforceOutputSchema: true, streamingPhysics: { timeToFirstToken: { timeUnit: 'SECONDS', value: 1 }, tokensPerSecond: 20, subwordStreaming: false } },
        conversationPredicates: { semanticMatchAgainst: 'x', normalization: { lowercase: true, dropVolatileFields: ['a'] } },
      },
    };
    expect(storedConversations([expectation])[0]!.form.turns[0]).toMatchObject({ semantic: 'x', normLowercase: true, normCollapse: true, normDrop: 'a', outputSchema: '{"type":"object"}', enforceSchema: true, ttft: '1000', tps: '20', subword: false, streaming: true });
  });

  it('says what is wrong', () => {
    expect(conversationProblem({ ...form, turns: [{ ...turn, outputSchema: '[1]' }] })).toBe('mocks.llm.problem.schema');
    expect(conversationProblem({ ...form, turns: [{ ...turn, tps: '0' }] })).toBe('mocks.llm.problem.physics');
    expect(conversationProblem({ ...form, turns: [{ ...turn, jitter: '2' }] })).toBe('mocks.llm.problem.jitter');
    expect(conversationProblem(form)).toBeUndefined();
  });
});

describe('step 3: Java', () => {
  it('writes each turn as an expectation with its scenario states and its LLM response', () => {
    const form = { ...EMPTY_CONVERSATION, model: 'gpt-4o', turns: [{ ...EMPTY_TURN, turnIndex: '0', contains: 'stock', toolCalls: '[{"name":"check_stock","arguments":{"sku":"42"}}]', stopReason: 'tool_use', errorStatus: '429' }, { ...EMPTY_TURN, turnIndex: '1', role: 'TOOL' as const, text: 'Item 42 has "3" left', streaming: true, tps: '50' }] };
    const expectations = conversationExpectations(form, `${CONVERSATION_PREFIX}abc`, ['id-1', 'id-2']);
    expect(expectations.map((e) => [e.scenarioState, e.newScenarioState])).toEqual([['Started', 'turn_1'], ['turn_1', '__done']]);
    const java = asLlmJava(expectations, 'localhost', 1080);
    expect(java).toContain('new MockServerClient("localhost", 1080)');
    expect(java).toContain('.withScenarioName("__llm_conv_abc")');
    expect(java).toContain('.withNewScenarioState("__done")');
    expect(java).toContain('.withId("id-2")');
    expect(java).toContain('.withProvider(org.mockserver.model.Provider.OPENAI)');
    expect(java).toContain('ToolUse.toolUse("check_stock")');
    expect(java).toContain('.withArguments("{\\"sku\\":\\"42\\"}")');
    expect(java).toContain('.withLatestMessageContains("stock")');
    expect(java).toContain('.withLatestMessageRole(org.mockserver.llm.ParsedMessage.Role.TOOL)');
    expect(java).toContain('.withErrorStatus(429)');
    expect(java).toContain('.withTokensPerSecond(50)');
    expect(java).toContain('Item 42 has \\"3\\" left');
    expect(java.split('.thenRespondWithLlm(')).toHaveLength(3);
  });
});
