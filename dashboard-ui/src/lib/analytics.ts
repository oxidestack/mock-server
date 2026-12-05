// Usage analytics: off unless the server turns it on and names a PostHog-compatible capture endpoint and a key; and
// off under Do-Not-Track, Global Privacy Control, a local opt-out, offline, or automation. Our image leaves the
// endpoint and key empty, so it sends nothing.

export interface AnalyticsInputs {
  /** `dashboardAnalyticsEnabled` */
  enabled: unknown;
  /** `dashboardAnalyticsEndpoint` */
  endpoint: unknown;
  /** `dashboardAnalyticsKey` */
  key: unknown;
  doNotTrack: string | null | undefined;
  globalPrivacyControl: boolean | undefined;
  optedOut: boolean;
  online: boolean;
  automated: boolean;
}

/** The endpoint and key to send to, or undefined when nothing may be sent. */
export function analyticsTarget(inputs: AnalyticsInputs): { endpoint: string; key: string } | undefined {
  if (inputs.enabled !== true) return undefined;
  if (typeof inputs.endpoint !== 'string' || typeof inputs.key !== 'string') return undefined;
  const endpoint = inputs.endpoint.trim();
  const key = inputs.key.trim();
  if (endpoint === '' || key === '' || !/^https?:\/\//.test(endpoint)) return undefined;
  if (inputs.doNotTrack === '1' || inputs.doNotTrack === 'yes' || inputs.globalPrivacyControl === true) return undefined;
  if (inputs.optedOut || !inputs.online || inputs.automated) return undefined;
  return { endpoint: endpoint.replace(/\/+$/, ''), key };
}

/** A PostHog-compatible capture body: no cookies, a per-page random id, the event and its few properties. */
export function captureBody(key: string, distinctId: string, event: string, properties: Record<string, string | number | boolean>): string {
  return JSON.stringify({ api_key: key, event, distinct_id: distinctId, properties: { ...properties, $process_person_profile: false } });
}
