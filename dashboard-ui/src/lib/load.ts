// Load scenarios (`/mockserver/loadScenario`): reading the server's list defensively, the live samples a chart draws
// from successive polls, report paths, and the author form's scenario definition.

export const RUN_STATES = ['LOADED', 'PENDING', 'RUNNING', 'COMPLETED', 'STOPPED'] as const;
export type RunState = (typeof RUN_STATES)[number];

export interface ThresholdResult {
  metric: string;
  comparator: string;
  threshold: number;
  observed?: number | undefined;
  satisfied: boolean;
}

/** One registered scenario as `GET /mockserver/loadScenario` lists it; the run fields appear once it has run. */
export interface LoadStatus {
  name: string;
  state: RunState;
  startDelayMillis: number;
  definition?: Record<string, unknown> | undefined;
  elapsedMillis?: number | undefined;
  currentVus?: number | undefined;
  stageIndex?: number | undefined;
  stageType?: string | undefined;
  currentTarget?: number | undefined;
  requestsSent?: number | undefined;
  succeeded?: number | undefined;
  failed?: number | undefined;
  p50Millis?: number | undefined;
  p95Millis?: number | undefined;
  p99Millis?: number | undefined;
  p999Millis?: number | undefined;
  droppedIterations?: number | undefined;
  verdict?: string | undefined;
  abortedByThreshold?: boolean | undefined;
  thresholdResults: ThresholdResult[];
  runId?: string | undefined;
  startedAt?: number | undefined;
  endedAt?: number | undefined;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function thresholdOf(v: unknown): ThresholdResult | undefined {
  if (!isObject(v) || typeof v.metric !== 'string') return undefined;
  return {
    metric: v.metric,
    comparator: str(v.comparator) ?? '',
    threshold: num(v.threshold) ?? 0,
    observed: num(v.observed),
    satisfied: v.satisfied === true,
  };
}

/** The scenarios of a `GET /mockserver/loadScenario` answer; an entry without a name is dropped. */
export function readScenarios(value: unknown): LoadStatus[] | undefined {
  if (!isObject(value) || !Array.isArray(value.scenarios)) return undefined;
  const out: LoadStatus[] = [];
  for (const v of value.scenarios) {
    if (!isObject(v) || typeof v.name !== 'string') continue;
    const state = (RUN_STATES as readonly string[]).includes(String(v.state)) ? (v.state as RunState) : 'LOADED';
    out.push({
      name: v.name,
      state,
      startDelayMillis: num(v.startDelayMillis) ?? 0,
      definition: isObject(v.definition) ? v.definition : undefined,
      elapsedMillis: num(v.elapsedMillis),
      currentVus: num(v.currentVus),
      stageIndex: num(v.stageIndex),
      stageType: str(v.stageType),
      currentTarget: num(v.currentTarget),
      requestsSent: num(v.requestsSent),
      succeeded: num(v.succeeded),
      failed: num(v.failed),
      p50Millis: num(v.p50Millis),
      p95Millis: num(v.p95Millis),
      p99Millis: num(v.p99Millis),
      p999Millis: num(v.p999Millis),
      droppedIterations: num(v.droppedIterations),
      verdict: str(v.verdict),
      abortedByThreshold: v.abortedByThreshold === true,
      thresholdResults: Array.isArray(v.thresholdResults) ? v.thresholdResults.map(thresholdOf).filter((t) => t !== undefined) : [],
      runId: str(v.runId),
      startedAt: num(v.startedAt),
      endedAt: num(v.endedAt),
    });
  }
  return out;
}

export const isActive = (s: Pick<LoadStatus, 'state'>): boolean => s.state === 'RUNNING' || s.state === 'PENDING';
/** Whether it has run at least once (the server keeps the latest run's figures). */
export const hasRun = (s: LoadStatus): boolean => s.runId !== undefined;

/** Failed requests per request sent, 0-1; undefined before the first request. */
export function errorRate(s: Pick<LoadStatus, 'requestsSent' | 'failed'>): number | undefined {
  if (s.requestsSent === undefined || s.requestsSent === 0) return undefined;
  return (s.failed ?? 0) / s.requestsSent;
}

/** The run's progress through its planned duration (stages and start delay), 0-1, when the plan says how long. */
export function progress(s: LoadStatus): number | undefined {
  const planned = plannedMillis(s.definition);
  if (planned === undefined || planned <= 0 || s.elapsedMillis === undefined) return undefined;
  if (s.state === 'COMPLETED') return 1;
  return Math.min(1, s.elapsedMillis / planned);
}

/** The sum of explicit stages' durations; undefined for a named shape or no profile. */
export function plannedMillis(definition: Record<string, unknown> | undefined): number | undefined {
  const profile = definition?.profile;
  if (!isObject(profile) || !Array.isArray(profile.stages) || profile.stages.length === 0) return undefined;
  let total = 0;
  for (const stage of profile.stages) total += isObject(stage) ? (num(stage.durationMillis) ?? 0) : 0;
  return total;
}

/** One point of the live chart. */
export interface Sample {
  at: number;
  rps: number;
  vus: number;
  /** requests dispatched and not yet answered; 0 when the server's metrics are off */
  inflight: number;
  p50: number;
  p95: number;
  p99: number;
  errorPct: number;
}

/** Points kept per scenario: two minutes at the 1 s poll of a running scenario. */
export const SAMPLE_LIMIT = 120;

/**
 * The point for `s` polled at `at`. Requests per second come from the change in requests sent since the scenario's
 * previous point; the first point of a run, or one after a restart of the count, says 0.
 */
export function sampleOf(previous: { at: number; sent: number } | undefined, s: LoadStatus, at: number, inflight = 0): Sample {
  const sent = s.requestsSent ?? 0;
  const seconds = previous === undefined ? 0 : (at - previous.at) / 1000;
  const rps = previous === undefined || seconds <= 0 || sent < previous.sent ? 0 : (sent - previous.sent) / seconds;
  return {
    at,
    rps,
    vus: s.currentVus ?? 0,
    inflight,
    p50: s.p50Millis ?? 0,
    p95: s.p95Millis ?? 0,
    p99: s.p99Millis ?? 0,
    errorPct: (errorRate(s) ?? 0) * 100,
  };
}

/**
 * The point for all the running scenarios together: requests per second, virtual users and in-flight requests add up;
 * a latency percentile is the worst of them (percentiles do not add); the error share is failed over sent, overall.
 */
export function totalSample(parts: readonly { sample: Sample; status: LoadStatus }[], at: number): Sample {
  let sent = 0;
  let failed = 0;
  const total: Sample = { at, rps: 0, vus: 0, inflight: 0, p50: 0, p95: 0, p99: 0, errorPct: 0 };
  for (const { sample, status } of parts) {
    total.rps += sample.rps;
    total.vus += sample.vus;
    total.inflight += sample.inflight;
    total.p50 = Math.max(total.p50, sample.p50);
    total.p95 = Math.max(total.p95, sample.p95);
    total.p99 = Math.max(total.p99, sample.p99);
    sent += status.requestsSent ?? 0;
    failed += status.failed ?? 0;
  }
  total.errorPct = sent === 0 ? 0 : (failed / sent) * 100;
  return total;
}

/**
 * The in-flight requests of each running scenario's run, from the metrics' gauge
 * `mock_server_load_inflight_requests{scenario,run_id}`, keyed by scenario.
 */
export function inflightByScenario(samples: readonly { name: string; labels: Readonly<Record<string, string>>; value: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of samples) if (s.name === 'mock_server_load_inflight_requests' && s.labels.scenario !== undefined) out.set(s.labels.scenario, s.value);
  return out;
}

/** Appends `sample`, keeping the newest `SAMPLE_LIMIT`. */
export function appendSample(series: readonly Sample[], sample: Sample): Sample[] {
  const next = series.length >= SAMPLE_LIMIT ? series.slice(series.length - SAMPLE_LIMIT + 1) : series.slice();
  next.push(sample);
  return next;
}

/** The control-plane path (after `mockserver/`) of a scenario's latest report. */
export function reportPath(name: string, junit = false): string {
  return `loadScenario/${encodeURIComponent(name)}/report${junit ? '?format=junit' : ''}`;
}

export const scenarioPath = (name: string): string => `loadScenario/${encodeURIComponent(name)}`;

// The author form.

export const PROFILES = ['vus', 'ramp', 'rate', 'spike', 'stairs', 'rampHold', 'stages'] as const;
export type ProfileKind = (typeof PROFILES)[number];
export const THRESHOLD_METRICS = ['LATENCY_P50', 'LATENCY_P95', 'LATENCY_P99', 'LATENCY_P999', 'ERROR_RATE', 'THROUGHPUT_RPS', 'CHECK_FAILURE_RATE'] as const;
export const COMPARATORS = ['LESS_THAN', 'LESS_THAN_OR_EQUAL', 'GREATER_THAN', 'GREATER_THAN_OR_EQUAL'] as const;
export const ENGINES = ['VELOCITY', 'MUSTACHE', 'JAVASCRIPT'] as const;
export const STAGE_TYPES = ['VU', 'RATE', 'PAUSE'] as const;
export const CURVES = ['LINEAR', 'QUADRATIC', 'EXPONENTIAL'] as const;
export const PACING_MODES = ['NONE', 'CONSTANT_PACING', 'CONSTANT_THROUGHPUT'] as const;
export const FEEDER_STRATEGIES = ['CIRCULAR', 'RANDOM', 'SEQUENTIAL'] as const;
export const FEEDER_FORMATS = ['CSV', 'JSON'] as const;
export const CAPTURE_SOURCES = ['BODY_JSONPATH', 'HEADER', 'BODY_REGEX'] as const;
export const CHECK_SOURCES = ['STATUS', 'HEADER', 'BODY_JSONPATH'] as const;
export const CHECK_COMPARATORS = ['EQUALS', 'NOT_EQUALS', 'CONTAINS', 'MATCHES', 'GT', 'LT', 'GTE', 'LTE'] as const;
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

export interface LabelForm {
  name: string;
  value: string;
}

export interface CaptureForm {
  name: string;
  source: string;
  expression: string;
  defaultValue: string;
}

export interface CheckForm {
  source: string;
  /** the header's name, or the JSONPath; unused for STATUS */
  detail: string;
  comparator: string;
  value: string;
}

/** One explicit stage: a hold of one level, or a ramp between two (a pause has neither). */
export interface StageForm {
  type: string;
  ramp: boolean;
  /** the level held, or the ramp's end */
  value: string;
  /** the ramp's start */
  from: string;
  durationMs: string;
  curve: string;
  /** RATE only: the most virtual users; blank for the server's cap */
  maxVus: string;
}

export interface StepForm {
  /** blank for none: names the step in metrics and checks */
  name: string;
  labels: LabelForm[];
  captures: CaptureForm[];
  checks: CheckForm[];
  method: string;
  path: string;
  body: string;
  /** think time after the step, ms; blank for none */
  thinkMs: string;
  /** blank for 1; used only with weighted selection */
  weight: string;
}

export interface ThresholdForm {
  metric: string;
  comparator: string;
  threshold: string;
}

export interface ScenarioForm {
  name: string;
  /** `host[:port]` every step is sent to; blank for the step's own Host */
  target: string;
  secure: boolean;
  engine: string;
  steps: StepForm[];
  weighted: boolean;
  profile: ProfileKind;
  /** VUs, or the rate for `rate`; the peak for shapes */
  level: string;
  /** the start level for `ramp` and shapes' baseline or first step */
  from: string;
  durationMs: string;
  maxRequests: string;
  startDelayMs: string;
  thresholds: ThresholdForm[];
  abortOnFail: boolean;
  /** the stages of the `stages` profile */
  stages: StageForm[];
  labels: LabelForm[];
  pacingMode: string;
  /** milliseconds for CONSTANT_PACING, iterations a second for CONSTANT_THROUGHPUT */
  pacingValue: string;
  feeder: boolean;
  feederStrategy: string;
  feederFormat: string;
  feederData: string;
}

export const blankStage = (): StageForm => ({ type: 'VU', ramp: false, value: '5', from: '1', durationMs: '10000', curve: 'LINEAR', maxVus: '' });
export const blankLabel = (): LabelForm => ({ name: '', value: '' });
export const blankCapture = (): CaptureForm => ({ name: '', source: 'BODY_JSONPATH', expression: '', defaultValue: '' });
export const blankCheck = (): CheckForm => ({ source: 'STATUS', detail: '', comparator: 'EQUALS', value: '200' });

export const blankStep = (): StepForm => ({ name: '', labels: [], captures: [], checks: [], method: 'GET', path: '/', body: '', thinkMs: '', weight: '' });

export function blankForm(target = ''): ScenarioForm {
  return {
    name: '',
    target,
    secure: false,
    engine: 'VELOCITY',
    steps: [blankStep()],
    weighted: false,
    profile: 'vus',
    level: '5',
    from: '1',
    durationMs: '30000',
    maxRequests: '',
    startDelayMs: '',
    thresholds: [],
    abortOnFail: false,
    stages: [blankStage()],
    labels: [],
    pacingMode: 'NONE',
    pacingValue: '',
    feeder: false,
    feederStrategy: 'CIRCULAR',
    feederFormat: 'CSV',
    feederData: '',
  };
}

const whole = (v: string): number | undefined => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : undefined);
const decimal = (v: string): number | undefined => {
  const n = Number(v.trim());
  return v.trim() !== '' && Number.isFinite(n) ? n : undefined;
};

/** The first problem with the form, as a message key with its arguments, or undefined when it can be sent. */
export function formProblem(form: ScenarioForm): { key: string; args?: Record<string, string | number> } | undefined {
  if (form.name.trim() === '') return { key: 'perf.problem.name' };
  if (form.steps.length === 0) return { key: 'perf.problem.noSteps' };
  for (const [i, step] of form.steps.entries()) {
    if (!step.path.startsWith('/')) return { key: 'perf.problem.path', args: { n: i + 1 } };
    if (step.thinkMs.trim() !== '' && whole(step.thinkMs) === undefined) return { key: 'perf.problem.think', args: { n: i + 1 } };
    if (form.weighted && step.weight.trim() !== '' && !((decimal(step.weight) ?? 0) > 0)) return { key: 'perf.problem.weight', args: { n: i + 1 } };
    if (step.labels.some((l) => l.value.trim() !== '' && l.name.trim() === '')) return { key: 'perf.problem.stepLabel', args: { n: i + 1 } };
    if (step.captures.some((c) => c.name.trim() === '' || c.expression.trim() === '')) return { key: 'perf.problem.capture', args: { n: i + 1 } };
    if (step.checks.some((c) => (c.source !== 'STATUS' && c.detail.trim() === '') || c.value.trim() === '')) return { key: 'perf.problem.check', args: { n: i + 1 } };
  }
  if (form.profile === 'stages') {
    if (form.stages.length === 0) return { key: 'perf.problem.noStages' };
    for (const [i, st] of form.stages.entries()) {
      if (!((whole(st.durationMs) ?? 0) > 0)) return { key: 'perf.problem.stageDuration', args: { n: i + 1 } };
      if (st.type === 'PAUSE') continue;
      if (decimal(st.value) === undefined || (st.type === 'VU' && !st.ramp && !(Number(st.value) >= 0)) || (st.type === 'RATE' && !(Number(st.value) >= 0))) return { key: 'perf.problem.stageLevel', args: { n: i + 1 } };
      if (st.ramp && decimal(st.from) === undefined) return { key: 'perf.problem.stageFrom', args: { n: i + 1 } };
      if (st.type === 'RATE' && st.maxVus.trim() !== '' && !((whole(st.maxVus) ?? 0) > 0)) return { key: 'perf.problem.stageMaxVus', args: { n: i + 1 } };
    }
  } else {
    if (!((decimal(form.level) ?? 0) > 0)) return { key: 'perf.problem.level' };
    if ((form.profile === 'ramp' || form.profile === 'stairs' || form.profile === 'spike') && decimal(form.from) === undefined) return { key: 'perf.problem.from' };
    if (!((whole(form.durationMs) ?? 0) > 0)) return { key: 'perf.problem.duration' };
  }
  if (form.labels.some((l) => l.value.trim() !== '' && l.name.trim() === '')) return { key: 'perf.problem.label' };
  if (form.pacingMode !== 'NONE' && !((decimal(form.pacingValue) ?? 0) > 0)) return { key: 'perf.problem.pacing' };
  if (form.feeder && form.feederData.trim() === '') return { key: 'perf.problem.feeder' };
  if (form.maxRequests.trim() !== '' && !((whole(form.maxRequests) ?? 0) > 0)) return { key: 'perf.problem.maxRequests' };
  if (form.startDelayMs.trim() !== '' && whole(form.startDelayMs) === undefined) return { key: 'perf.problem.startDelay' };
  for (const [i, th] of form.thresholds.entries()) {
    if (decimal(th.threshold) === undefined) return { key: 'perf.problem.threshold', args: { n: i + 1 } };
  }
  return undefined;
}

function stageOf(st: StageForm): Record<string, unknown> {
  const durationMillis = whole(st.durationMs) ?? 0;
  if (st.type === 'PAUSE') return { type: 'PAUSE', durationMillis };
  const end = decimal(st.value) ?? 0;
  const start = decimal(st.from) ?? 0;
  const out: Record<string, unknown> = { type: st.type };
  if (st.type === 'VU') {
    if (st.ramp) Object.assign(out, { startVus: Math.round(start), endVus: Math.round(end) });
    else out.vus = Math.round(end);
  } else if (st.ramp) Object.assign(out, { startRate: start, endRate: end });
  else out.rate = end;
  out.durationMillis = durationMillis;
  if (st.ramp && st.curve !== 'LINEAR') out.curve = st.curve;
  const maxVus = whole(st.maxVus);
  if (st.type === 'RATE' && maxVus !== undefined && maxVus > 0) out.maxVus = maxVus;
  return out;
}

function labelsOf(labels: readonly LabelForm[]): Record<string, string> | undefined {
  const named = labels.filter((l) => l.name.trim() !== '');
  return named.length === 0 ? undefined : Object.fromEntries(named.map((l) => [l.name.trim(), l.value]));
}

function profileOf(form: ScenarioForm): Record<string, unknown> {
  if (form.profile === 'stages') return { stages: form.stages.map(stageOf) };
  const level = decimal(form.level) ?? 1;
  const from = decimal(form.from) ?? 0;
  const duration = whole(form.durationMs) ?? 0;
  switch (form.profile) {
    case 'vus':
      return { stages: [{ type: 'VU', vus: Math.round(level), durationMillis: duration }] };
    case 'ramp':
      return { stages: [{ type: 'VU', startVus: Math.round(from), endVus: Math.round(level), durationMillis: duration }] };
    case 'rate':
      return { stages: [{ type: 'RATE', rate: level, maxVus: Math.max(1, Math.ceil(level)), durationMillis: duration }] };
    case 'spike': {
      const third = Math.round(duration / 3);
      return { shape: { type: 'SPIKE', metric: 'VU', baseline: from, peak: level, rampUpMillis: third, holdMillis: duration - 2 * third, rampDownMillis: third } };
    }
    case 'stairs': {
      const steps = 4;
      return { shape: { type: 'STAIRS', metric: 'VU', start: from, step: Math.max(1, Math.round((level - from) / (steps - 1))), steps, stepDurationMillis: Math.round(duration / steps) } };
    }
    case 'rampHold': {
      const ramp = Math.round(duration / 4);
      return { shape: { type: 'RAMP_HOLD', metric: 'VU', target: level, rampMillis: ramp, holdMillis: duration - ramp } };
    }
  }
}

/** The scenario definition `PUT /mockserver/loadScenario` takes, from the form. */
export function definitionOf(form: ScenarioForm): Record<string, unknown> {
  const target = form.target.trim();
  const steps = form.steps.map((step) => {
    const request: Record<string, unknown> = { method: step.method, path: step.path };
    if (target !== '') {
      request.headers = { Host: [target] };
      request.secure = form.secure;
    }
    if (step.body !== '') request.body = step.body;
    const out: Record<string, unknown> = {};
    if (step.name.trim() !== '') out.name = step.name.trim();
    out.request = request;
    const stepLabels = labelsOf(step.labels);
    if (stepLabels !== undefined) out.labels = stepLabels;
    if (step.captures.length > 0) {
      out.captures = step.captures.map((c) => ({ name: c.name.trim(), source: c.source, expression: c.expression.trim(), ...(c.defaultValue !== '' ? { defaultValue: c.defaultValue } : {}) }));
    }
    if (step.checks.length > 0) {
      out.checks = step.checks.map((c) => ({
        source: c.source,
        ...(c.source === 'HEADER' ? { headerName: c.detail.trim() } : c.source === 'BODY_JSONPATH' ? { jsonPath: c.detail.trim() } : {}),
        comparator: c.comparator,
        value: c.value,
      }));
    }
    const think = whole(step.thinkMs);
    if (think !== undefined && think > 0) out.thinkTime = { timeUnit: 'MILLISECONDS', value: think };
    const weight = decimal(step.weight);
    if (form.weighted && weight !== undefined) out.weight = weight;
    return out;
  });
  const out: Record<string, unknown> = { name: form.name.trim(), steps, profile: profileOf(form) };
  if (form.engine !== 'VELOCITY') out.templateType = form.engine;
  if (form.weighted) out.stepSelection = 'WEIGHTED';
  const labels = labelsOf(form.labels);
  if (labels !== undefined) out.labels = labels;
  if (form.pacingMode !== 'NONE') out.pacing = { mode: form.pacingMode, value: decimal(form.pacingValue) ?? 0 };
  if (form.feeder) out.feeder = { strategy: form.feederStrategy, format: form.feederFormat, data: form.feederData };
  const max = whole(form.maxRequests);
  if (max !== undefined && max > 0) out.maxRequests = max;
  const delay = whole(form.startDelayMs);
  if (delay !== undefined && delay > 0) out.startDelayMillis = delay;
  if (form.thresholds.length > 0) {
    out.thresholds = form.thresholds.map((th) => ({ metric: th.metric, comparator: th.comparator, threshold: decimal(th.threshold) ?? 0 }));
    if (form.abortOnFail) out.abortOnFail = true;
  }
  return out;
}

/** A definition as the server lists it, ready to send back: the name it was registered under kept. */
export function editableDefinition(s: LoadStatus): string {
  return JSON.stringify({ ...(s.definition ?? {}), name: s.name }, null, 2);
}

/** `{name}` or `{names}` for start and stop. */
export function namesBody(names: readonly string[]): string {
  return JSON.stringify(names.length === 1 ? { name: names[0] } : { names });
}

/** The body of `PUT …/generateFromOpenAPI`: a spec (URL or inline text) and an optional target. */
export function openApiBody(name: string, spec: string, target: { host: string; port: string; scheme: string }): Record<string, unknown> {
  const text = spec.trim();
  let specUrlOrPayload: unknown = text;
  if (text.startsWith('{')) {
    try {
      specUrlOrPayload = JSON.parse(text);
    } catch {
      // sent as text: the server says what is wrong with it
    }
  }
  const out: Record<string, unknown> = { name: name.trim(), specUrlOrPayload };
  const t = targetOf(target);
  if (t !== undefined) out.target = t;
  return out;
}

/** The body of `PUT …/generateFromRecording`. */
export function recordingBody(name: string, templatized: boolean, maxSteps: string, target: { host: string; port: string; scheme: string }): Record<string, unknown> {
  const out: Record<string, unknown> = { name: name.trim(), mode: templatized ? 'TEMPLATIZED' : 'VERBATIM' };
  const max = whole(maxSteps);
  if (max !== undefined && max > 0) out.maxSteps = max;
  const t = targetOf(target);
  if (t !== undefined) out.target = t;
  return out;
}

function targetOf(target: { host: string; port: string; scheme: string }): Record<string, unknown> | undefined {
  if (target.host.trim() === '') return undefined;
  const out: Record<string, unknown> = { host: target.host.trim(), scheme: target.scheme };
  const port = whole(target.port);
  if (port !== undefined && port > 0) out.port = port;
  return out;
}
