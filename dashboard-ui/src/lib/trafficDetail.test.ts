import { describe, expect, it } from 'vitest';
import { conversation, mcpExchange, sseEvents } from './trafficDetail.ts';

const json = (value: unknown) => ({ type: 'JSON', json: value });

describe('conversation', () => {
  it('reads OpenAI messages, tool calls and the answer', () => {
    const turns = conversation(
      { body: json({ messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: [{ type: 'text', text: 'Weather?' }] }] }) },
      { body: json({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ function: { name: 'weather', arguments: '{"city":"Oslo"}' } }] } }] }) },
    );
    expect(turns).toEqual([
      { role: 'system', text: 'Be brief.' },
      { role: 'user', text: 'Weather?' },
      { role: 'assistant', text: '{"city":"Oslo"}', tool: 'weather' },
    ]);
  });

  it('reads Anthropic blocks and Gemini parts', () => {
    expect(conversation({ body: json({ system: 'S', messages: [{ role: 'user', content: 'Hi' }] }) }, { body: json({ type: 'message', content: [{ type: 'text', text: 'Hello' }] }) })).toEqual([
      { role: 'system', text: 'S' },
      { role: 'user', text: 'Hi' },
      { role: 'assistant', text: 'Hello' },
    ]);
    expect(conversation({ body: json({ contents: [{ role: 'user', parts: [{ text: 'Q' }] }] }) }, { body: json({ candidates: [{ content: { parts: [{ text: 'A' }] } }] }) })).toEqual([
      { role: 'user', text: 'Q' },
      { role: 'assistant', text: 'A' },
    ]);
  });

  it('is empty for a body that is no conversation', () => {
    expect(conversation({ body: 'plain' }, undefined)).toEqual([]);
  });
});

describe('streams and MCP', () => {
  it('splits an event stream', () => {
    const response = { headers: { 'content-type': ['text/event-stream'] }, body: 'event: start\ndata: {"a":1}\n\ndata: [DONE]\n\n' };
    expect(sseEvents(response)).toEqual([
      { event: 'start', data: '{"a":1}' },
      { event: '', data: '[DONE]' },
    ]);
    expect(sseEvents({ body: '{"a":1}' })).toEqual([]);
  });

  it('reads an MCP call and its result, also from a stream', () => {
    const request = { body: json({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search', arguments: { q: 'x' } } }) };
    expect(mcpExchange(request, { body: json({ jsonrpc: '2.0', id: 1, result: { content: [] } }) })).toEqual({
      method: 'tools/call',
      tool: 'search',
      params: { name: 'search', arguments: { q: 'x' } },
      result: { content: [] },
      error: undefined,
    });
    const streamed = mcpExchange(request, { headers: { 'Content-Type': ['text/event-stream'] }, body: 'event: message\ndata: {"jsonrpc":"2.0","id":1,"error":{"code":-1}}\n\n' });
    expect(streamed?.error).toEqual({ code: -1 });
    expect(mcpExchange({ body: 'x' }, undefined)).toBeUndefined();
  });
});
