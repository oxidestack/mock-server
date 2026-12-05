import { describe, expect, it } from 'vitest';
import {
  appendSample,
  blankForm,
  definitionOf,
  editableDefinition,
  errorRate,
  formProblem,
  isActive,
  namesBody,
  openApiBody,
  progress,
  readScenarios,
  recordingBody,
  reportPath,
  SAMPLE_LIMIT,
  type LoadStatus,
  type Sample,
  sampleOf,
} from './load.ts';

const listed = {
  scenarios: [
    { name: 'idle', state: 'LOADED', startDelayMillis: 0, definition: { steps: [], profile: { stages: [{ type: 'VU', vus: 2, durationMillis: 4000 }] } } },
    {
      name: 'busy',
      state: 'RUNNING',
      startDelayMillis: 0,
      elapsedMillis: 1000,
      currentVus: 2,
      requestsSent: 200,
      failed: 10,
      p95Millis: 3,
      thresholdResults: [{ metric: 'LATENCY_P95', comparator: 'LESS_THAN', threshold: 500, observed: 3, satisfied: true }, { nope: 1 }],
      runId: 'r1',
      definition: { profile: { stages: [{ durationMillis: 4000 }] } },
    },
    { state: 'RUNNING' },
    { name: 'odd', state: 'WHATEVER', p95Millis: 'x' },
  ],
};

const all = () => readScenarios(listed) as [LoadStatus, LoadStatus, LoadStatus];

describe('readScenarios', () => {
  it('reads every named entry and drops what does not parse', () => {
    const list = all();
    expect(list.map((s) => s.name)).toEqual(['idle', 'busy', 'odd']);
    expect(list[1]!.thresholdResults).toHaveLength(1);
    expect(list[2]!.state).toBe('LOADED');
    expect(list[2]!.p95Millis).toBeUndefined();
  });
  it('is undefined for anything but a list answer', () => {
    expect(readScenarios({})).toBeUndefined();
    expect(readScenarios(null)).toBeUndefined();
  });
});

describe('figures', () => {
  const [idle, busy] = all();
  it('knows which are active', () => {
    expect(isActive(idle)).toBe(false);
    expect(isActive(busy)).toBe(true);
    expect(isActive({ state: 'PENDING' })).toBe(true);
  });
  it('computes the error rate and progress', () => {
    expect(errorRate(busy)).toBe(0.05);
    expect(errorRate(idle)).toBeUndefined();
    expect(progress(busy)).toBe(0.25);
    expect(progress(idle)).toBeUndefined();
  });
});

describe('samples', () => {
  const [, busy] = all();
  it('derives requests per second from successive polls', () => {
    expect(sampleOf(undefined, busy, 1000).rps).toBe(0);
    expect(sampleOf({ at: 0, sent: 100 }, busy, 2000).rps).toBe(50);
    expect(sampleOf({ at: 0, sent: 500 }, busy, 1000).rps).toBe(0); // a new run restarted the count
    expect(sampleOf(undefined, busy, 0).errorPct).toBe(5);
  });
  it('keeps the newest points only', () => {
    let series: Sample[] = [];
    for (let i = 0; i < SAMPLE_LIMIT + 5; i++) series = appendSample(series, { at: i, rps: 0, vus: 0, p50: 0, p95: 0, p99: 0, errorPct: 0 });
    expect(series).toHaveLength(SAMPLE_LIMIT);
    expect(series[0]!.at).toBe(5);
  });
});

describe('paths and bodies', () => {
  it('escapes names in report paths', () => {
    expect(reportPath('a b')).toBe('loadScenario/a%20b/report');
    expect(reportPath('x', true)).toBe('loadScenario/x/report?format=junit');
  });
  it('names one or many', () => {
    expect(namesBody(['a'])).toBe('{"name":"a"}');
    expect(namesBody(['a', 'b'])).toBe('{"names":["a","b"]}');
  });
  it('builds generator bodies', () => {
    expect(openApiBody(' api ', '{"openapi":"3.0.0"}', { host: '', port: '', scheme: 'http' })).toEqual({ name: 'api', specUrlOrPayload: { openapi: '3.0.0' } });
    expect(openApiBody('api', 'https://x.test/spec.yaml', { host: 'svc', port: '8080', scheme: 'https' })).toEqual({
      name: 'api',
      specUrlOrPayload: 'https://x.test/spec.yaml',
      target: { host: 'svc', port: 8080, scheme: 'https' },
    });
    expect(recordingBody('rec', true, '10', { host: '', port: '', scheme: 'http' })).toEqual({ name: 'rec', mode: 'TEMPLATIZED', maxSteps: 10 });
  });
  it('keeps the registered name when editing', () => {
    const [idle] = all();
    expect(JSON.parse(editableDefinition(idle)).name).toBe('idle');
  });
});

describe('the author form', () => {
  it('says what is missing first', () => {
    const form = blankForm();
    expect(formProblem(form)?.key).toBe('perf.problem.name');
    form.name = 'n';
    expect(formProblem(form)).toBeUndefined();
    form.steps[0]!.path = 'x';
    expect(formProblem(form)).toEqual({ key: 'perf.problem.path', args: { n: 1 } });
    form.steps[0]!.path = '/x';
    form.durationMs = '0';
    expect(formProblem(form)?.key).toBe('perf.problem.duration');
    form.durationMs = '1000';
    form.thresholds.push({ metric: 'ERROR_RATE', comparator: 'LESS_THAN', threshold: 'a' });
    expect(formProblem(form)?.key).toBe('perf.problem.threshold');
  });
  it('builds a definition with a target, think time, thresholds and options', () => {
    const form = { ...blankForm('localhost:1080'), name: ' smoke ', maxRequests: '100', startDelayMs: '50', abortOnFail: true };
    form.steps = [{ method: 'POST', path: '/a', body: '{}', thinkMs: '20', weight: '' }];
    form.thresholds = [{ metric: 'LATENCY_P95', comparator: 'LESS_THAN', threshold: '250' }];
    expect(definitionOf(form)).toEqual({
      name: 'smoke',
      steps: [{ request: { method: 'POST', path: '/a', headers: { Host: ['localhost:1080'] }, secure: false, body: '{}' }, thinkTime: { timeUnit: 'MILLISECONDS', value: 20 } }],
      profile: { stages: [{ type: 'VU', vus: 5, durationMillis: 30000 }] },
      maxRequests: 100,
      startDelayMillis: 50,
      thresholds: [{ metric: 'LATENCY_P95', comparator: 'LESS_THAN', threshold: 250 }],
      abortOnFail: true,
    });
  });
  it('writes each profile kind', () => {
    const at = (profile: ReturnType<typeof blankForm>['profile']) => definitionOf({ ...blankForm(), name: 'n', profile, level: '9', from: '1', durationMs: '3000' }).profile;
    expect(at('ramp')).toEqual({ stages: [{ type: 'VU', startVus: 1, endVus: 9, durationMillis: 3000 }] });
    expect(at('rate')).toEqual({ stages: [{ type: 'RATE', rate: 9, maxVus: 9, durationMillis: 3000 }] });
    expect(at('spike')).toEqual({ shape: { type: 'SPIKE', metric: 'VU', baseline: 1, peak: 9, rampUpMillis: 1000, holdMillis: 1000, rampDownMillis: 1000 } });
    expect(at('stairs')).toEqual({ shape: { type: 'STAIRS', metric: 'VU', start: 1, step: 3, steps: 4, stepDurationMillis: 750 } });
    expect(at('rampHold')).toEqual({ shape: { type: 'RAMP_HOLD', metric: 'VU', target: 9, rampMillis: 750, holdMillis: 2250 } });
  });
  it('writes weighted selection and the template engine', () => {
    const form = { ...blankForm(), name: 'w', weighted: true, engine: 'MUSTACHE' };
    form.steps = [{ method: 'GET', path: '/a', body: '', thinkMs: '', weight: '3' }];
    const d = definitionOf(form);
    expect(d.stepSelection).toBe('WEIGHTED');
    expect(d.templateType).toBe('MUSTACHE');
    expect((d.steps as { weight: number }[])[0]!.weight).toBe(3);
  });
});
