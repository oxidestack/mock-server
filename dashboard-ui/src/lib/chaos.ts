// The Chaos view's HTTP model: host profiles as `GET /mockserver/serviceChaos` lists them, the register form's fields
// and their validation, the profile a form builds, and the quick strip, whose state is read back from the server's
// profiles rather than kept in the page. Delays are `{timeUnit, value}`; the form takes milliseconds.

type Json = Record<string, unknown>;

export type FieldKind = 'status' | 'fraction' | 'count' | 'positive' | 'ms' | 'text' | 'flag';

/** The profile fields the form offers, in its order, grouped. */
export const FIELDS: readonly { key: string; kind: FieldKind; group: string }[] = [
  { key: 'errorStatus', kind: 'status', group: 'errors' },
  { key: 'errorProbability', kind: 'fraction', group: 'errors' },
  { key: 'retryAfter', kind: 'text', group: 'errors' },
  { key: 'dropConnectionProbability', kind: 'fraction', group: 'errors' },
  { key: 'latency', kind: 'ms', group: 'timing' },
  { key: 'slowResponseChunkSize', kind: 'positive', group: 'timing' },
  { key: 'slowResponseChunkDelay', kind: 'ms', group: 'timing' },
  { key: 'truncateBodyAtFraction', kind: 'fraction', group: 'body' },
  { key: 'malformedBody', kind: 'flag', group: 'body' },
  { key: 'graphqlErrors', kind: 'flag', group: 'body' },
  { key: 'graphqlErrorMessage', kind: 'text', group: 'body' },
  { key: 'graphqlErrorCode', kind: 'text', group: 'body' },
  { key: 'graphqlNullifyData', kind: 'flag', group: 'body' },
  { key: 'quotaName', kind: 'text', group: 'quota' },
  { key: 'quotaLimit', kind: 'positive', group: 'quota' },
  { key: 'quotaWindowMillis', kind: 'positive', group: 'quota' },
  { key: 'quotaErrorStatus', kind: 'status', group: 'quota' },
  { key: 'seed', kind: 'count', group: 'pattern' },
  { key: 'succeedFirst', kind: 'count', group: 'pattern' },
  { key: 'failRequestCount', kind: 'positive', group: 'pattern' },
  { key: 'outageAfterMillis', kind: 'count', group: 'pattern' },
  { key: 'outageDurationMillis', kind: 'positive', group: 'pattern' },
  { key: 'degradationRampMillis', kind: 'positive', group: 'pattern' },
];

export const GROUPS = ['errors', 'timing', 'body', 'quota', 'pattern'] as const;

/** The form: every field as text (flags as 'true' or ''), the host and the time to live in seconds. */
export interface ChaosForm {
  host: string;
  ttlSeconds: string;
  values: Record<string, string>;
}

export function emptyChaosForm(host = ''): ChaosForm {
  return { host, ttlSeconds: '', values: Object.fromEntries(FIELDS.map((f) => [f.key, ''])) };
}

function delayMillis(value: unknown): number | undefined {
  if (typeof value === 'number') return value;
  const o = value as Json | null;
  if (o === null || typeof o !== 'object' || typeof o.value !== 'number') return undefined;
  const factor: Record<string, number> = { NANOSECONDS: 1e-6, MICROSECONDS: 1e-3, MILLISECONDS: 1, SECONDS: 1000, MINUTES: 60_000, HOURS: 3_600_000, DAYS: 86_400_000 };
  return o.value * (factor[String(o.timeUnit ?? 'MILLISECONDS')] ?? 1);
}

/** A profile from the server as the form's text, for editing. */
export function formOf(host: string, profile: Json, ttlRemainingMillis?: number): ChaosForm {
  const form = emptyChaosForm(host);
  for (const field of FIELDS) {
    const value = profile[field.key];
    if (value === undefined || value === null) continue;
    if (field.kind === 'ms') form.values[field.key] = String(delayMillis(value) ?? '');
    else if (field.kind === 'flag') form.values[field.key] = value === true ? 'true' : '';
    else form.values[field.key] = String(value);
  }
  if (ttlRemainingMillis !== undefined) form.ttlSeconds = String(Math.max(1, Math.ceil(ttlRemainingMillis / 1000)));
  return form;
}

/** What is wrong, as `<field>` keys (and `host`, `ttl`, `empty`); empty when it can be registered. */
export function chaosProblems(form: ChaosForm): string[] {
  const found: string[] = [];
  if (form.host.trim() === '' || /\s/.test(form.host.trim())) found.push('host');
  if (form.ttlSeconds.trim() !== '' && !(Number(form.ttlSeconds) > 0)) found.push('ttl');
  let any = false;
  for (const field of FIELDS) {
    const text = (form.values[field.key] ?? '').trim();
    if (text === '') continue;
    any = true;
    const n = Number(text);
    const ok = {
      status: Number.isInteger(n) && n >= 100 && n <= 599,
      fraction: Number.isFinite(n) && n >= 0 && n <= 1,
      count: Number.isInteger(n) && n >= 0,
      positive: Number.isInteger(n) && n >= 1,
      ms: Number.isFinite(n) && n >= 0,
      text: true,
      flag: true,
    }[field.kind];
    if (!ok) found.push(field.key);
  }
  if (!any) found.push('empty');
  return found;
}

/** The profile a form builds: only the fields filled in. */
export function profileOf(form: ChaosForm): Json {
  const profile: Json = {};
  for (const field of FIELDS) {
    const text = (form.values[field.key] ?? '').trim();
    if (text === '') continue;
    if (field.kind === 'ms') profile[field.key] = { timeUnit: 'MILLISECONDS', value: Number(text) };
    else if (field.kind === 'flag') profile[field.key] = true;
    else if (field.kind === 'text') profile[field.key] = text;
    else profile[field.key] = Number(text);
  }
  return profile;
}

/** The body of `PUT /mockserver/serviceChaos` registering the form. */
export function registerBody(form: ChaosForm): Json {
  const ttl = form.ttlSeconds.trim();
  return { host: form.host.trim(), chaos: profileOf(form), ...(ttl === '' ? {} : { ttlMillis: Math.round(Number(ttl) * 1000) }) };
}

export interface HostProfile {
  host: string;
  profile: Json;
  ttlRemainingMillis: number | undefined;
}

export function readServiceChaos(value: unknown): HostProfile[] | undefined {
  const o = value as Json | null;
  if (o === null || typeof o !== 'object' || o.services === null || typeof o.services !== 'object') return undefined;
  const ttl = (o.ttlRemainingMillis ?? {}) as Json;
  return Object.entries(o.services as Json)
    .filter(([, p]) => p !== null && typeof p === 'object')
    .map(([host, profile]) => ({ host, profile: profile as Json, ttlRemainingMillis: typeof ttl[host] === 'number' ? (ttl[host] as number) : undefined }))
    .sort((a, b) => a.host.localeCompare(b.host));
}

/** The fault types a profile injects, as message key suffixes, in a fixed order. */
export function faultsOf(profile: Json): string[] {
  const faults: string[] = [];
  if (profile.errorStatus !== undefined) faults.push('error');
  if (profile.dropConnectionProbability !== undefined) faults.push('drop');
  if (profile.latency !== undefined) faults.push('latency');
  if (profile.slowResponseChunkSize !== undefined || profile.slowResponseChunkDelay !== undefined) faults.push('slow');
  if (profile.truncateBodyAtFraction !== undefined) faults.push('truncate');
  if (profile.malformedBody === true) faults.push('malformed');
  if (profile.graphqlErrors === true) faults.push('graphql');
  if (profile.quotaLimit !== undefined) faults.push('quota');
  if (profile.outageDurationMillis !== undefined) faults.push('outage');
  if (profile.degradationRampMillis !== undefined) faults.push('ramp');
  return faults;
}

/** The quick strip: one host, three faults, one share of requests. */
export interface Quick {
  on: boolean;
  host: string;
  errors: boolean;
  resets: boolean;
  latency: boolean;
  /** 1..100 */
  percent: number;
}

export const QUICK_LATENCY_MS = 3000;
export const QUICK_STATUS = 500;

/** The strip as the server's profiles have it: the first host whose profile only uses the strip's faults. */
export function readQuick(profiles: readonly HostProfile[], fallbackHost: string): Quick {
  const quickKeys = new Set(['errorStatus', 'errorProbability', 'dropConnectionProbability', 'latency']);
  const match = profiles.find(
    (p) =>
      Object.keys(p.profile).every((k) => quickKeys.has(k)) &&
      (p.profile.errorStatus === undefined || p.profile.errorStatus === QUICK_STATUS) &&
      (p.profile.latency === undefined || delayMillis(p.profile.latency) === QUICK_LATENCY_MS),
  );
  if (match === undefined) return { on: false, host: fallbackHost, errors: true, resets: false, latency: false, percent: 50 };
  const p = match.profile;
  const share = (typeof p.errorProbability === 'number' ? p.errorProbability : undefined) ?? (typeof p.dropConnectionProbability === 'number' ? p.dropConnectionProbability : 1);
  return {
    on: true,
    host: match.host,
    errors: p.errorStatus !== undefined,
    resets: p.dropConnectionProbability !== undefined,
    latency: p.latency !== undefined,
    percent: Math.max(1, Math.min(100, Math.round(share * 100))),
  };
}

/** The profile the strip registers; empty when no fault is chosen. */
export function quickProfile(quick: Quick): Json {
  const share = Math.max(1, Math.min(100, quick.percent)) / 100;
  const profile: Json = {};
  if (quick.errors) Object.assign(profile, { errorStatus: QUICK_STATUS, errorProbability: share });
  if (quick.resets) profile.dropConnectionProbability = share;
  if (quick.latency) profile.latency = { timeUnit: 'MILLISECONDS', value: QUICK_LATENCY_MS };
  return profile;
}

/** `m:ss` or `h:mm:ss` for a countdown. */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
