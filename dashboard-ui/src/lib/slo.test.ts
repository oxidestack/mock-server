import { describe, expect, it } from 'vitest';
import { criteria, emptyForm, hostsOf, problems, readEvaluation } from './slo.ts';

describe('the SLO form', () => {
  it('starts valid and turns into lookback criteria', () => {
    const form = emptyForm();
    expect(problems(form)).toEqual([]);
    expect(criteria(form)).toEqual({
      window: { type: 'LOOKBACK', lookbackMillis: 300_000 },
      minimumSampleCount: 1,
      objectives: [{ sli: 'LATENCY_P95', comparator: 'LESS_THAN', threshold: 500 }],
    });
  });

  it('keeps the name and the hosts, once each', () => {
    const form = { ...emptyForm(), name: ' checkout ', hosts: 'a.test, b.test\na.test' };
    expect(criteria(form)).toMatchObject({ name: 'checkout', upstreamHosts: ['a.test', 'b.test'] });
    expect(hostsOf('  ')).toEqual([]);
  });

  it('names every invalid input', () => {
    const form = {
      ...emptyForm(),
      lookbackSeconds: '0',
      minimumSamples: '1.5',
      objectives: [
        { indicator: 'ERROR_RATE' as const, comparator: 'LESS_THAN' as const, threshold: '5' },
        { indicator: 'LATENCY_P99' as const, comparator: 'LESS_THAN' as const, threshold: '' },
      ],
    };
    expect(problems(form)).toEqual(['lookback', 'minimum', 'rate:0', 'threshold:1']);
    expect(problems({ ...emptyForm(), objectives: [] })).toEqual(['noObjective']);
  });
});

describe('the verdict', () => {
  it('reads the overall result, the window and each objective', () => {
    const evaluation = readEvaluation({
      name: 'x',
      result: 'FAIL',
      sampleCount: 4,
      windowFromEpochMillis: 1,
      windowToEpochMillis: 2,
      objectiveResults: [
        { sli: 'ERROR_RATE', comparator: 'LESS_THAN', threshold: 0.1, observedValue: 0.5, result: 'FAIL' },
        { sli: 'LATENCY_P95', comparator: 'LESS_THAN', threshold: 100, result: 'INCONCLUSIVE', detail: 'no samples in window' },
      ],
    });
    expect(evaluation).toMatchObject({ name: 'x', result: 'FAIL', samples: 4, from: 1, to: 2 });
    expect(evaluation?.objectives[0]).toMatchObject({ observed: 0.5, result: 'FAIL' });
    expect(evaluation?.objectives[1]).toMatchObject({ observed: undefined, detail: 'no samples in window' });
  });

  it('is not one for an error body', () => {
    expect(readEvaluation({ error: 'x' })).toBeUndefined();
    expect(readEvaluation(null)).toBeUndefined();
  });
});
