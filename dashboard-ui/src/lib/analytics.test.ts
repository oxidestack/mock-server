import { describe, expect, it } from 'vitest';
import { type AnalyticsInputs, analyticsTarget, captureBody } from './analytics.ts';

const on: AnalyticsInputs = {
  enabled: true,
  endpoint: 'https://capture.example/',
  key: 'k',
  doNotTrack: null,
  globalPrivacyControl: false,
  optedOut: false,
  online: true,
  automated: false,
};

describe('analytics', () => {
  it('sends only when the server enables it with an endpoint and a key', () => {
    expect(analyticsTarget(on)).toEqual({ endpoint: 'https://capture.example', key: 'k' });
    expect(analyticsTarget({ ...on, endpoint: '' })).toBeUndefined();
    expect(analyticsTarget({ ...on, key: ' ' })).toBeUndefined();
    expect(analyticsTarget({ ...on, enabled: false })).toBeUndefined();
    expect(analyticsTarget({ ...on, endpoint: 'javascript:x' })).toBeUndefined();
  });

  it('never under Do-Not-Track, GPC, an opt-out, offline or automation', () => {
    for (const change of [{ doNotTrack: '1' }, { globalPrivacyControl: true }, { optedOut: true }, { online: false }, { automated: true }]) {
      expect(analyticsTarget({ ...on, ...change })).toBeUndefined();
    }
  });

  it('builds a capture body without a person profile', () => {
    expect(JSON.parse(captureBody('k', 'id', 'view', { view: 'traffic' }))).toEqual({
      api_key: 'k',
      event: 'view',
      distinct_id: 'id',
      properties: { view: 'traffic', $process_person_profile: false },
    });
  });
});
