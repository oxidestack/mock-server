import { describe, expect, it } from 'vitest';
import { EMPTY_EXTRAS, EMPTY_STEP, type Extras, extrasProblem, readExtras, writeExtras } from './mockExtras.ts';

const extras = (patch: Partial<Extras>): Extras => ({ ...structuredClone(EMPTY_EXTRAS), ...patch });

describe('the advanced form parts', () => {
  it('reads and writes a JWT matcher, keeping matcher objects', () => {
    const e = { httpRequest: { path: '/', jwt: { header: 'Authorization', claims: { sub: 'u1', role: { not: true, value: 'guest' } }, issuer: 'https://idp' } } };
    const read = readExtras(e).extras;
    expect(read.jwt).toMatchObject({ on: true, header: 'Authorization', issuer: 'https://idp', claims: 'sub: u1\nrole: {"not":true,"value":"guest"}' });
    expect(writeExtras(read, structuredClone(e))).toEqual(e);
    expect(writeExtras({ ...read, jwt: { ...read.jwt, on: false } }, structuredClone(e)).httpRequest).toEqual({ path: '/' });
  });

  it('writes chaos onto the existing profile, keeping fields the form does not show', () => {
    const e = { chaos: { errorStatus: 503, errorProbability: 0.5, malformedBody: true } };
    const read = readExtras(e).extras;
    expect(read.chaos).toMatchObject({ on: true, errorStatus: '503', probability: '0.5' });
    const out = writeExtras({ ...read, chaos: { ...read.chaos, latencyMs: '250', failCount: '3' } }, structuredClone(e));
    expect(out.chaos).toEqual({ errorStatus: 503, errorProbability: 0.5, malformedBody: true, latency: { timeUnit: 'MILLISECONDS', value: 250 }, failRequestCount: 3 });
  });

  it('reads webhooks before and after, and keeps one it cannot show as JSON', () => {
    const e = {
      beforeActions: { httpRequest: { path: '/pre' }, blocking: true, timeout: { timeUnit: 'SECONDS', value: 2 }, failurePolicy: 'FAIL_FAST' },
      afterActions: [{ httpRequestTemplate: { templateType: 'MUSTACHE', template: '{}' }, delay: { timeUnit: 'MILLISECONDS', value: 5 } }, { httpClassCallback: { callbackClass: 'x.Y' } }],
    };
    const read = readExtras(e).extras;
    expect(read.webhooks.map((h) => [h.position, h.kind])).toEqual([['before', 'request'], ['after', 'template'], ['after', 'json']]);
    expect(read.webhooks[0]).toMatchObject({ blocking: true, timeoutMs: '2000', failurePolicy: 'FAIL_FAST' });
    const out = writeExtras(read, {});
    expect(out.beforeActions).toEqual([{ httpRequest: { path: '/pre' }, blocking: true, timeout: { timeUnit: 'MILLISECONDS', value: 2000 }, failurePolicy: 'FAIL_FAST' }]);
    expect(out.afterActions).toEqual([{ httpRequestTemplate: { templateType: 'MUSTACHE', template: '{}' }, delay: { timeUnit: 'MILLISECONDS', value: 5 } }, { httpClassCallback: { callbackClass: 'x.Y' } }]);
  });

  it('lets steps replace the action, and keeps steps it cannot show', () => {
    const out = writeExtras(extras({ steps: [{ ...EMPTY_STEP, type: 'httpRequest', json: '{"path":"/audit"}' }, { ...EMPTY_STEP, responder: true }] }), { httpResponse: { statusCode: 200 } });
    expect(out.httpResponse).toBeUndefined();
    expect(out.steps).toEqual([{ httpRequest: { path: '/audit' } }, { httpResponse: { statusCode: 200 }, responder: true }]);
    const odd = { steps: [{ httpResponse: {}, responder: true, extra: 1 }] };
    const read = readExtras(odd);
    expect(read.stepsKept).toBe(true);
    expect(writeExtras(read.extras, { ...structuredClone(odd), httpResponse: { statusCode: 200 } }, true)).toEqual(odd);
  });

  it('writes capture rules and the scenario binding', () => {
    const out = writeExtras(extras({ capture: [{ source: 'header', expression: ' X-Id ', into: 'id' }, { source: 'jsonPath', expression: '', into: '' }], scenarioName: 'cart', scenarioState: 'Started', newScenarioState: 'filled' }), {});
    expect(out).toEqual({ capture: [{ source: 'header', expression: 'X-Id', into: 'id' }], scenarioName: 'cart', scenarioState: 'Started', newScenarioState: 'filled' });
    expect(writeExtras(extras({ scenarioState: 'x' }), { scenarioName: 'old' })).toEqual({});
  });

  it('says why the parts cannot be saved', () => {
    expect(extrasProblem(extras({}))).toBeUndefined();
    expect(extrasProblem(extras({ chaos: { ...EMPTY_EXTRAS.chaos, on: true, probability: '2' } }))).toBe('mocks.problem.chaosProbability');
    expect(extrasProblem(extras({ steps: [{ ...EMPTY_STEP }] }))).toBe('mocks.problem.responder');
    expect(extrasProblem(extras({ steps: [{ ...EMPTY_STEP, type: 'httpRequest', responder: true }] }))).toBe('mocks.problem.responder');
    expect(extrasProblem(extras({ steps: [{ ...EMPTY_STEP, responder: true, json: '{' }] }))).toBe('mocks.problem.stepJson');
    expect(extrasProblem(extras({ capture: [{ source: 'cookie', expression: 'a', into: '' }] }))).toBe('mocks.problem.capture');
  });
});
