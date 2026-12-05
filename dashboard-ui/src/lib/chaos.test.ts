import { describe, expect, it } from 'vitest';
import {
  chaosProblems,
  countdown,
  summarize,
  GRPC_FIELDS,
  TCP_FIELDS,
  TCP_PRESETS,
  emptyChaosForm,
  faultsOf,
  formOf,
  profileOf,
  quickProfile,
  readQuick,
  readServiceChaos,
  registerBody,
} from './chaos.ts';

const LISTED = {
  services: {
    'b.test': { errorStatus: 503, errorProbability: 0.3, latency: { timeUnit: 'SECONDS', value: 2 }, malformedBody: true },
    'a.test': { errorStatus: 500, errorProbability: 0.25, dropConnectionProbability: 0.25 },
  },
  ttlRemainingMillis: { 'b.test': 61_500 },
};

describe('host profiles', () => {
  const profiles = readServiceChaos(LISTED)!;

  it('lists them by host with the time each has left', () => {
    expect(profiles.map((p) => [p.host, p.ttlRemainingMillis])).toEqual([
      ['a.test', undefined],
      ['b.test', 61_500],
    ]);
    expect(readServiceChaos({})).toBeUndefined();
  });

  it('names the faults a profile injects', () => {
    expect(faultsOf(profiles[1]!.profile)).toEqual(['error', 'latency', 'malformed']);
  });

  it('turns a profile back into the form, delays in ms, the time left rounded up', () => {
    const form = formOf('b.test', profiles[1]!.profile, 61_500);
    expect(form.values).toMatchObject({ errorStatus: '503', errorProbability: '0.3', latency: '2000', malformedBody: 'true', quotaName: '' });
    expect(form.ttlSeconds).toBe('62');
  });
});

describe('the register form', () => {
  it('builds only the fields filled in, delays as {timeUnit, value}', () => {
    const form = emptyChaosForm('svc');
    Object.assign(form.values, { errorStatus: '503', retryAfter: '5', latency: '250', graphqlErrors: 'true' });
    form.ttlSeconds = '60';
    expect(chaosProblems(form)).toEqual([]);
    expect(registerBody(form)).toEqual({
      host: 'svc',
      chaos: { errorStatus: 503, retryAfter: '5', latency: { timeUnit: 'MILLISECONDS', value: 250 }, graphqlErrors: true },
      ttlMillis: 60_000,
    });
  });

  it('names each invalid field, a missing host, a bad TTL and an empty profile', () => {
    const form = emptyChaosForm(' ');
    form.ttlSeconds = '0';
    expect(chaosProblems(form)).toEqual(['host', 'ttl', 'empty']);
    Object.assign(form.values, { errorStatus: '99', errorProbability: '1.5', failRequestCount: '0', seed: '-1' });
    expect(chaosProblems({ ...form, host: 'h', ttlSeconds: '' })).toEqual(['errorStatus', 'errorProbability', 'seed', 'failRequestCount']);
    expect(profileOf(emptyChaosForm())).toEqual({});
  });
});

describe('the quick strip', () => {
  it('reads its state from a profile that uses only its faults', () => {
    expect(readQuick(readServiceChaos(LISTED)!, 'x')).toEqual({ on: true, host: 'a.test', errors: true, resets: true, latency: false, percent: 25 });
    expect(readQuick([], 'x')).toMatchObject({ on: false, host: 'x' });
  });

  it('builds the profile from the toggles and the share', () => {
    expect(quickProfile({ on: true, host: 'h', errors: true, resets: false, latency: true, percent: 40 })).toEqual({
      errorStatus: 500,
      errorProbability: 0.4,
      latency: { timeUnit: 'MILLISECONDS', value: 3000 },
    });
    expect(quickProfile({ on: true, host: 'h', errors: false, resets: false, latency: false, percent: 40 })).toEqual({});
  });

  it('reads back what it registers', () => {
    const quick = { on: true, host: 'h', errors: false, resets: true, latency: true, percent: 10 };
    expect(readQuick([{ host: 'h', profile: quickProfile(quick), ttlRemainingMillis: undefined }], 'x')).toEqual(quick);
  });
});

describe('countdown', () => {
  it('shows minutes and seconds, hours when there are any', () => {
    expect(countdown(61_500)).toBe('1:02');
    expect(countdown(3_600_000 + 5_000)).toBe('1:00:05');
    expect(countdown(-1)).toBe('0:00');
  });
});

describe('TCP and gRPC profiles', () => {
  it('builds trailers and gRPC statuses, and allows the every-service key', () => {
    const form = emptyChaosForm('', GRPC_FIELDS);
    Object.assign(form.values, { errorStatusCode: 'UNAVAILABLE', customTrailers: 'x-a: 1\nx-b:2' });
    expect(chaosProblems(form, GRPC_FIELDS, true)).toEqual([]);
    expect(chaosProblems(form, GRPC_FIELDS)).toEqual(['host']);
    expect(registerBody(form, GRPC_FIELDS, 'service')).toEqual({ service: '', chaos: { errorStatusCode: 'UNAVAILABLE', customTrailers: { 'x-a': '1', 'x-b': '2' } } });
    expect(chaosProblems({ ...form, values: { ...form.values, errorStatusCode: 'NOPE' } }, GRPC_FIELDS, true)).toEqual(['errorStatusCode']);
    expect(formOf('', { customTrailers: { 'x-a': '1' } }, undefined, GRPC_FIELDS).values.customTrailers).toBe('x-a: 1');
  });

  it('reads TCP profiles under hosts and describes them', () => {
    const list = readServiceChaos({ hosts: { 't.test': { latencyMs: 250, resetPeer: true } }, ttlRemainingMillis: { 't.test': 5 } }, 'hosts');
    expect(list).toEqual([{ host: 't.test', profile: { latencyMs: 250, resetPeer: true }, ttlRemainingMillis: 5 }]);
    expect(summarize(list![0]!.profile)).toEqual(['latencyMs 250', 'resetPeer']);
    expect(Object.keys(TCP_PRESETS)).toHaveLength(7);
    const preset = { ...emptyChaosForm('h', TCP_FIELDS), values: { ...emptyChaosForm('h', TCP_FIELDS).values, ...TCP_PRESETS.satellite } };
    expect(registerBody(preset, TCP_FIELDS)).toEqual({ host: 'h', chaos: { latencyMs: 700, bandwidthBytesPerSec: 250000 } });
  });
});
