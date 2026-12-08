import { describe, expect, it } from 'vitest';
import { storedConversations } from './llm.ts';
import { conversationAt, conversationNamed, waitsFor } from './scripted.ts';

const stored = storedConversations([
  { id: 'b', scenarioName: '__llm_conv_support__iso=header:X-Session', scenarioState: 'turn_1', httpRequest: { path: '/v1/messages' }, httpLlmResponse: { provider: 'ANTHROPIC', completion: { text: 'Two' }, conversationPredicates: { latestMessageContains: 'two' } } },
  { id: 'a', scenarioName: '__llm_conv_support__iso=header:X-Session', scenarioState: 'Started', httpRequest: { path: '/v1/messages' }, httpLlmResponse: { provider: 'ANTHROPIC', completion: { text: 'One' }, conversationPredicates: { turnIndex: 0 } } },
]);

describe('scripted turns', () => {
  it('finds the conversation by path and by lane name, turns in order', () => {
    expect(conversationAt(stored, '/v1/messages')?.form.turns.map((t) => t.text)).toEqual(['One', 'Two']);
    expect(conversationNamed(stored, 'support')?.scenarioName).toContain('support');
    expect(conversationAt(stored, '/other')).toBeUndefined();
    expect(conversationNamed(stored, 'nope')).toBeUndefined();
  });

  it('lists what a turn waits for', () => {
    const [first, second] = conversationAt(stored, '/v1/messages')!.form.turns;
    expect(waitsFor(first!)).toEqual([['turnIndex', '0']]);
    expect(waitsFor(second!)).toEqual([['latestMessageContains', 'two']]);
  });
});
