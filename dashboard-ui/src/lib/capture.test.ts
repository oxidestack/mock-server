import { describe, expect, it } from 'vitest';
import { bodyText, captureExpectation, captureMatcher } from './capture.ts';

const request = {
  method: 'POST',
  path: '/orders',
  queryStringParameters: { page: ['2'] },
  headers: { Host: ['localhost:1080'], 'Content-Length': ['7'], 'X-Tenant': ['acme'], 'User-Agent': ['curl'] },
  cookies: { session: 'abc' },
  body: { type: 'JSON', json: { a: 1 } },
  keepAlive: true,
};

describe('capturing a request as an expectation', () => {
  it('matches only method and path when loose', () => {
    expect(captureMatcher(request, 'loose')).toEqual({ method: 'POST', path: '/orders' });
  });

  it('adds the query and the body when moderate', () => {
    expect(captureMatcher(request, 'moderate')).toEqual({ method: 'POST', path: '/orders', queryStringParameters: { page: ['2'] }, body: { type: 'JSON', json: { a: 1 } } });
  });

  it('adds headers that do not change per call, and cookies, when exact', () => {
    const exact = captureMatcher(request, 'exact');
    expect(exact.headers).toEqual({ 'X-Tenant': ['acme'] });
    expect(exact.cookies).toEqual({ session: 'abc' });
    expect(exact.keepAlive).toBeUndefined();
  });

  it('answers with the recorded response, without its per-call headers, or a 200 when there was none', () => {
    const response = { statusCode: 201, headers: [{ name: 'content-length', values: ['2'] }, { name: 'Content-Type', values: ['application/json'] }], body: '{}' };
    expect(captureExpectation(request, response, 'loose').httpResponse).toEqual({ statusCode: 201, headers: { 'Content-Type': ['application/json'] }, body: '{}' });
    expect(captureExpectation(request, undefined, 'loose').httpResponse).toEqual({ statusCode: 200 });
  });

  it('shows a body as editable text', () => {
    expect(bodyText('plain')).toBe('plain');
    expect(bodyText({ type: 'STRING', string: 'x' })).toBe('x');
    expect(bodyText({ type: 'JSON', json: { a: 1 } })).toBe('{\n  "a": 1\n}');
    expect(bodyText({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(bodyText(undefined)).toBe('');
  });
});

import { lineDiff, llmArguments, llmCaptureFrom, llmExpectation, llmProblem, looksLikeLlm } from './capture.ts';

describe('an LLM completion mock from an exchange', () => {
  const ask = { method: 'POST', path: '/v1/chat/completions', body: { json: { model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] } } };
  const answer = { statusCode: 200, body: { json: { choices: [{ message: { role: 'assistant', content: 'Hello!' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } } } };

  it('fills the provider, model, text, stop reason and tokens from the call', () => {
    expect(looksLikeLlm(ask)).toBe(true);
    expect(looksLikeLlm({ method: 'GET', path: '/pets' })).toBe(false);
    expect(llmCaptureFrom(ask, answer)).toMatchObject({ provider: 'OPENAI', path: '/v1/chat/completions', model: 'gpt-4o', text: 'Hello!', stopReason: 'stop', inputTokens: '5', outputTokens: '2' });
  });

  it('builds the arguments of mock_llm_completion and the expectation the tool stores', () => {
    const form = { ...llmCaptureFrom(ask, answer), toolCalls: '[{"name":"lookup","arguments":{"id":1}}]', streaming: true };
    expect(llmProblem(form)).toBeUndefined();
    expect(llmArguments(form)).toEqual({
      provider: 'OPENAI',
      path: '/v1/chat/completions',
      model: 'gpt-4o',
      text: 'Hello!',
      toolCalls: [{ name: 'lookup', arguments: { id: 1 } }],
      stopReason: 'stop',
      usage: { inputTokens: 5, outputTokens: 2 },
      streaming: true,
    });
    expect(llmExpectation(form)).toEqual({
      httpRequest: { method: 'POST', path: '/v1/chat/completions' },
      httpLlmResponse: {
        provider: 'OPENAI',
        model: 'gpt-4o',
        completion: { text: 'Hello!', stopReason: 'stop', toolCalls: [{ name: 'lookup', arguments: '{"id":1}' }], usage: { inputTokens: 5, outputTokens: 2 }, streaming: true },
      },
    });
  });

  it('refuses a form the tool would refuse', () => {
    const form = llmCaptureFrom(ask, answer);
    expect(llmProblem({ ...form, path: ' ' })).toBe('live.capture.llm.needPath');
    expect(llmProblem({ ...form, toolCalls: '{}' })).toBe('live.capture.llm.badCalls');
    expect(llmProblem({ ...form, toolCalls: '[{"arguments":{}}]' })).toBe('live.capture.llm.badCalls');
    expect(llmProblem({ ...form, inputTokens: 'x' })).toBe('live.capture.llm.badTokens');
  });
});

describe('the preview diff', () => {
  it('marks lines kept, removed and added', () => {
    expect(lineDiff('a\nb\nc', 'a\nx\nc')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'remove', text: 'b' },
      { kind: 'add', text: 'x' },
      { kind: 'same', text: 'c' },
    ]);
    expect(lineDiff('a', 'a')?.every((l) => l.kind === 'same')).toBe(true);
  });
});
