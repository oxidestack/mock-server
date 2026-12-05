import { describe, expect, it } from 'vitest';
import { readReport, reportPath, sessionsOf, verdictText, windowSignature } from './optimise.ts';

const report = {
  session: { key: 'host:api.test', providers: ['OPENAI'], models: ['gpt-4o'] },
  totals: { callCount: 3, inputTokens: 900, outputTokens: 30, estimatedCostUsd: 0.01, cacheHitRatio: 0, oneShotRate: 1 },
  calls: [{ index: 0, path: '/v1/chat/completions', provider: 'OPENAI', model: 'gpt-4o', inputTokens: 300, toolCalls: [{ name: 'x' }] }],
  signals: [
    { id: 'LOW', severity: 'LOW', title: 'low', estimatedSavingUsd: 0.5 },
    { id: 'MED', severity: 'MEDIUM', title: 'med', estimatedSavingUsd: 0.1, fix: { summary: 'do', action: 'act', configSnippet: null, docsUrl: 'https://d.test' } },
    { id: 'MED2', severity: 'MEDIUM', title: 'med2', estimatedSavingUsd: 0.2 },
  ],
  verdict: { grade: 'C', rationale: 'Some waste.', totalEstimatedSavingUsd: 0.8, mediumCount: 2, lowCount: 1 },
};

describe('readReport', () => {
  it('reads totals, verdict, calls and signals by severity then saving', () => {
    const r = readReport(report)!;
    expect(r.sessionKey).toBe('host:api.test');
    expect(r.totals.callCount).toBe(3);
    expect(r.signals.map((s) => s.id)).toEqual(['MED2', 'MED', 'LOW']);
    expect(r.signals[1]!.fix).toEqual({ summary: 'do', action: 'act', configSnippet: undefined, exampleExpectation: undefined, docsUrl: 'https://d.test' });
    expect(r.calls[0]!.toolCalls).toBe(1);
    expect(verdictText(r)).toBe('C: Some waste.');
  });
  it('is undefined without totals or verdict', () => {
    expect(readReport({ totals: {} })).toBeUndefined();
  });
});

describe('sessions and staleness', () => {
  const row = (key: string, host: string) => ({ key, value: { httpRequest: { headers: { Host: [host] } } } });
  it('lists the hosts the traffic went to', () => {
    expect(sessionsOf([row('a', 'b.test:443'), row('b', 'a.test'), row('c', 'b.test')])).toEqual(['a.test', 'b.test']);
  });
  it('signs the window by size and newest row', () => {
    expect(windowSignature([])).toBe('0:');
    expect(windowSignature([row('k', 'h')])).toBe('1:k');
  });
  it('builds report paths', () => {
    expect(reportPath('json', '')).toBe('llm/optimisationReport?format=json');
    expect(reportPath('markdown', 'a b')).toBe('llm/optimisationReport?format=markdown&session=a%20b');
  });
});
