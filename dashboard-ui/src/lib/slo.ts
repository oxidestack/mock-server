// The SLO view's model: the form turned into the criteria `PUT /mockserver/verifySLO` takes, its validation, and the
// verdict read back. Latency thresholds are milliseconds, error-rate thresholds a fraction from 0 to 1. The server
// samples forwarded exchanges only, so a window without forwarding is inconclusive.

export const INDICATORS = ['LATENCY_P50', 'LATENCY_P95', 'LATENCY_P99', 'ERROR_RATE'] as const;
export type Indicator = (typeof INDICATORS)[number];
export const COMPARATORS = ['LESS_THAN', 'LESS_THAN_OR_EQUAL', 'GREATER_THAN', 'GREATER_THAN_OR_EQUAL'] as const;
export type Comparator = (typeof COMPARATORS)[number];

export interface ObjectiveForm {
  indicator: Indicator;
  comparator: Comparator;
  threshold: string;
}

export interface SloForm {
  name: string;
  lookbackSeconds: string;
  minimumSamples: string;
  /** host names, separated by commas, spaces or new lines; empty means every host */
  hosts: string;
  objectives: ObjectiveForm[];
}

export function emptyForm(): SloForm {
  return {
    name: '',
    lookbackSeconds: '300',
    minimumSamples: '1',
    hosts: '',
    objectives: [{ indicator: 'LATENCY_P95', comparator: 'LESS_THAN', threshold: '500' }],
  };
}

/** What is wrong with the form, as message key suffixes; empty when it can be verified. */
export function problems(form: SloForm): string[] {
  const found: string[] = [];
  const lookback = Number(form.lookbackSeconds);
  if (form.lookbackSeconds.trim() === '' || !Number.isFinite(lookback) || lookback <= 0) found.push('lookback');
  const minimum = Number(form.minimumSamples);
  if (form.minimumSamples.trim() === '' || !Number.isInteger(minimum) || minimum < 1) found.push('minimum');
  if (form.objectives.length === 0) found.push('noObjective');
  form.objectives.forEach((o, i) => {
    const value = Number(o.threshold);
    if (o.threshold.trim() === '' || !Number.isFinite(value) || value < 0) found.push(`threshold:${i}`);
    else if (o.indicator === 'ERROR_RATE' && value > 1) found.push(`rate:${i}`);
  });
  return found;
}

export function hostsOf(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter((h) => h !== ''))];
}

/** The criteria for `PUT /mockserver/verifySLO`. */
export function criteria(form: SloForm): Record<string, unknown> {
  const hosts = hostsOf(form.hosts);
  return {
    ...(form.name.trim() === '' ? {} : { name: form.name.trim() }),
    window: { type: 'LOOKBACK', lookbackMillis: Math.round(Number(form.lookbackSeconds) * 1000) },
    minimumSampleCount: Number(form.minimumSamples),
    ...(hosts.length === 0 ? {} : { upstreamHosts: hosts }),
    objectives: form.objectives.map((o) => ({ sli: o.indicator, comparator: o.comparator, threshold: Number(o.threshold) })),
  };
}

export type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export interface ObjectiveResult {
  indicator: string;
  comparator: string;
  threshold: number;
  observed: number | undefined;
  result: Verdict;
  detail: string | undefined;
}

export interface Evaluation {
  name: string | undefined;
  result: Verdict;
  samples: number;
  from: number | undefined;
  to: number | undefined;
  objectives: ObjectiveResult[];
}

function verdict(value: unknown): Verdict {
  return value === 'PASS' || value === 'FAIL' ? value : 'INCONCLUSIVE';
}

/** A verdict from a 200 or 406 answer, or undefined when the body is not one. */
export function readEvaluation(value: unknown): Evaluation | undefined {
  if (value === null || typeof value !== 'object' || !('result' in value)) return undefined;
  const o = value as Record<string, unknown>;
  const number = (v: unknown) => (typeof v === 'number' ? v : undefined);
  return {
    name: typeof o.name === 'string' ? o.name : undefined,
    result: verdict(o.result),
    samples: number(o.sampleCount) ?? 0,
    from: number(o.windowFromEpochMillis),
    to: number(o.windowToEpochMillis),
    objectives: (Array.isArray(o.objectiveResults) ? o.objectiveResults : [])
      .filter((r): r is Record<string, unknown> => r !== null && typeof r === 'object')
      .map((r) => ({
        indicator: String(r.sli ?? ''),
        comparator: String(r.comparator ?? ''),
        threshold: number(r.threshold) ?? 0,
        observed: number(r.observedValue),
        result: verdict(r.result),
        detail: typeof r.detail === 'string' ? r.detail : undefined,
      })),
  };
}
