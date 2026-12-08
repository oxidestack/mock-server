import { describe, expect, it } from 'vitest';
import { estimateCost, formatUsd, laneCost } from './llmCost.ts';
import type { TrafficRow } from './traffic.ts';

const tokens = { input: 1000, output: 500, total: 1500 };

describe('estimated cost', () => {
  it('prices a call at the model prefix list price', () => {
    expect(estimateCost('openai', 'gpt-4o-2024-08-06', tokens)).toBeCloseTo(0.0075);
    expect(estimateCost('anthropic', 'claude-sonnet-4-5-20250929', tokens)).toBeCloseTo(0.0105);
    expect(estimateCost('bedrock', 'anthropic.claude-haiku-4-5', tokens)).toBeCloseTo(0.0035);
  });

  it('takes the longest listed prefix first and reads a vendor/model id', () => {
    expect(estimateCost('openai', 'gpt-4o-mini', tokens)).toBeCloseTo(0.00045);
    expect(estimateCost('openai', 'deepseek/deepseek-chat', tokens)).toBeCloseTo(0.00082);
  });

  it('leaves an unknown model, an embedding and a call without tokens unpriced; a local model is free', () => {
    expect(estimateCost('openai', 'my-model', tokens)).toBeUndefined();
    expect(estimateCost('openai', 'text-embedding-3-small', tokens)).toBeUndefined();
    expect(estimateCost('openai', 'gpt-4o', undefined)).toBeUndefined();
    expect(estimateCost('ollama', 'llama3', tokens)).toBe(0);
  });

  it('sums a lane and counts what it could not price', () => {
    const row = (model: string) => ({ kind: 'openai', model, tokens }) as unknown as TrafficRow;
    const sum = laneCost([row('gpt-4o'), row('gpt-4o'), row('mystery'), { kind: 'openai', model: 'gpt-4o', tokens: undefined } as unknown as TrafficRow]);
    expect(sum.usd).toBeCloseTo(0.015);
    expect([sum.priced, sum.unpriced]).toEqual([2, 1]);
  });

  it('formats small amounts', () => {
    expect([formatUsd(0), formatUsd(0.00001), formatUsd(0.01234), formatUsd(12.5)]).toEqual(['0', '<0.0001', '0.0123', '12.50']);
  });
});
