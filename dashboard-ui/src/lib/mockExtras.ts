// The parts of an expectation the advanced form shows beside its matcher and action: a JWT matcher, a chaos profile,
// webhooks before and after the action, a steps pipeline that replaces the action, values captured into scenario
// state, and the scenario binding. Each is read from the expectation and written back onto it; fields of a part that
// the form does not model are kept as they were, and a webhook or step the form cannot show is kept whole as JSON.
import { isRecord } from './storage.ts';

type Json = Record<string, unknown>;

export const FAILURE_POLICIES = ['', 'FAIL_FAST', 'BEST_EFFORT'] as const;
export type FailurePolicy = (typeof FAILURE_POLICIES)[number];
export const TEMPLATE_TYPES = ['VELOCITY', 'MUSTACHE', 'JAVASCRIPT'] as const;
export type TemplateType = (typeof TEMPLATE_TYPES)[number];
/** What a step does: the expectation field its payload goes in. */
export const STEP_TYPES = ['httpRequest', 'httpResponse', 'httpForward', 'httpOverrideForwardedRequest', 'httpError', 'httpClassCallback'] as const;
export type StepType = (typeof STEP_TYPES)[number];
/** Steps whose answer can be the one the client gets. */
export const RESPONDING_STEPS: ReadonlySet<StepType> = new Set(['httpResponse', 'httpForward', 'httpOverrideForwardedRequest', 'httpError', 'httpClassCallback']);
export const CAPTURE_SOURCES = ['jsonPath', 'xpath', 'header', 'queryStringParameter', 'cookie', 'pathParameter'] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];

/** The timing every webhook and step shares. */
export interface Timing {
  /** milliseconds before it runs; '' is none */
  delayMs: string;
  blocking: boolean;
  /** milliseconds; '' is the server's default */
  timeoutMs: string;
  failurePolicy: FailurePolicy;
}

export interface Webhook extends Timing {
  position: 'before' | 'after';
  /** a request written out, a template that renders one, or an item the form cannot show (kept as JSON) */
  kind: 'request' | 'template' | 'json';
  /** the request (kind request) or the whole item (kind json), as JSON text */
  json: string;
  templateType: TemplateType;
  template: string;
}

export interface Step extends Timing {
  type: StepType;
  /** the payload, as JSON text */
  json: string;
  responder: boolean;
}

export interface Capture {
  source: CaptureSource;
  expression: string;
  into: string;
}

export interface Chaos {
  on: boolean;
  errorStatus: string;
  /** 0 to 1 */
  probability: string;
  retryAfter: string;
  latencyMs: string;
  seed: string;
  succeedFirst: string;
  failCount: string;
}

export interface Jwt {
  on: boolean;
  header: string;
  scheme: string;
  /** `name: value` lines; a value that is JSON (an object) stays a matcher object */
  claims: string;
  issuer: string;
  audience: string;
  algorithm: string;
}

export interface Extras {
  jwt: Jwt;
  chaos: Chaos;
  webhooks: Webhook[];
  steps: Step[];
  capture: Capture[];
  scenarioName: string;
  scenarioState: string;
  newScenarioState: string;
}

export const EMPTY_TIMING: Timing = { delayMs: '', blocking: false, timeoutMs: '', failurePolicy: '' };
export const EMPTY_WEBHOOK: Webhook = { ...EMPTY_TIMING, position: 'after', kind: 'request', json: '{\n  "method": "POST",\n  "path": "/hook"\n}', templateType: 'VELOCITY', template: '' };
export const EMPTY_STEP: Step = { ...EMPTY_TIMING, type: 'httpResponse', json: '{\n  "statusCode": 200\n}', responder: false };
export const EMPTY_CAPTURE: Capture = { source: 'jsonPath', expression: '', into: '' };
export const EMPTY_EXTRAS: Extras = {
  jwt: { on: false, header: '', scheme: '', claims: '', issuer: '', audience: '', algorithm: '' },
  chaos: { on: false, errorStatus: '503', probability: '1', retryAfter: '', latencyMs: '', seed: '', succeedFirst: '', failCount: '' },
  webhooks: [],
  steps: [],
  capture: [],
  scenarioName: '',
  scenarioState: '',
  newScenarioState: '',
};

/** The expectation's top-level fields these parts own. */
export const EXTRA_TOP_KEYS: readonly string[] = ['chaos', 'beforeActions', 'afterActions', 'steps', 'capture', 'scenarioName', 'scenarioState', 'newScenarioState'];

function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** A delay object (`{timeUnit, value}`) in milliseconds, or '' when there is none. */
export function delayMillis(delay: unknown): string {
  if (!isRecord(delay)) return '';
  const value = Number(delay.value ?? 0);
  const factor: Record<string, number> = { NANOSECONDS: 1e-6, MICROSECONDS: 1e-3, MILLISECONDS: 1, SECONDS: 1000, MINUTES: 60_000, HOURS: 3_600_000, DAYS: 86_400_000 };
  return String(value * (factor[str(delay.timeUnit) || 'MILLISECONDS'] ?? 1));
}

function delayOf(ms: string): Json | undefined {
  return ms.trim() === '' ? undefined : { timeUnit: 'MILLISECONDS', value: Number(ms) };
}

function readTiming(item: Json): Timing {
  const policy = str(item.failurePolicy);
  return {
    delayMs: delayMillis(item.delay),
    blocking: item.blocking === true,
    timeoutMs: delayMillis(item.timeout),
    failurePolicy: (FAILURE_POLICIES as readonly string[]).includes(policy) ? (policy as FailurePolicy) : '',
  };
}

function writeTiming(timing: Timing, item: Json, blockingAllowed: boolean): void {
  const delay = delayOf(timing.delayMs);
  if (delay !== undefined) item.delay = delay;
  if (blockingAllowed && timing.blocking) {
    item.blocking = true;
    const timeout = delayOf(timing.timeoutMs);
    if (timeout !== undefined) item.timeout = timeout;
    if (timing.failurePolicy !== '') item.failurePolicy = timing.failurePolicy;
  }
}

const TIMING_KEYS = new Set(['delay', 'blocking', 'timeout', 'failurePolicy']);

function readWebhook(value: unknown, position: Webhook['position']): Webhook {
  const item = isRecord(value) ? value : {};
  const base: Webhook = { ...EMPTY_WEBHOOK, ...readTiming(item), position };
  const others = Object.keys(item).filter((key) => !TIMING_KEYS.has(key));
  if (others.length === 1 && others[0] === 'httpRequest' && isRecord(item.httpRequest)) return { ...base, kind: 'request', json: pretty(item.httpRequest) };
  const template = item.httpRequestTemplate;
  if (others.length === 1 && others[0] === 'httpRequestTemplate' && isRecord(template) && Object.keys(template).every((key) => key === 'templateType' || key === 'template')) {
    const type = str(template.templateType);
    return { ...base, kind: 'template', templateType: (TEMPLATE_TYPES as readonly string[]).includes(type) ? (type as TemplateType) : 'VELOCITY', template: str(template.template) };
  }
  return { ...base, ...EMPTY_TIMING, kind: 'json', json: pretty(value) };
}

function writeWebhook(hook: Webhook): unknown {
  if (hook.kind === 'json') return JSON.parse(hook.json) as unknown;
  const item: Json = hook.kind === 'request' ? { httpRequest: JSON.parse(hook.json) as unknown } : { httpRequestTemplate: { templateType: hook.templateType, template: hook.template } };
  writeTiming(hook, item, hook.position === 'before');
  return item;
}

function readStep(value: unknown): Step | undefined {
  if (!isRecord(value)) return undefined;
  const types = STEP_TYPES.filter((type) => value[type] !== undefined);
  const known = new Set<string>([...TIMING_KEYS, 'responder', ...STEP_TYPES]);
  if (types.length !== 1 || Object.keys(value).some((key) => !known.has(key))) return undefined;
  return { ...readTiming(value), type: types[0]!, json: pretty(value[types[0]!]), responder: value.responder === true };
}

function writeStep(step: Step): Json {
  const item: Json = { [step.type]: JSON.parse(step.json) as unknown };
  if (step.responder) item.responder = true;
  writeTiming(step, item, true);
  return item;
}

export interface ExtrasRead {
  extras: Extras;
  /** the steps were not all of a shape the form shows: they are kept as they are */
  stepsKept: boolean;
}

export function readExtras(expectation: Json | undefined): ExtrasRead {
  const extras: Extras = structuredClone(EMPTY_EXTRAS);
  if (expectation === undefined) return { extras, stepsKept: false };
  const request = isRecord(expectation.httpRequest) ? expectation.httpRequest : {};
  if (isRecord(request.jwt)) {
    const jwt = request.jwt;
    const scalar = (v: unknown) => (isRecord(v) ? JSON.stringify(v) : str(v));
    extras.jwt = {
      on: true,
      header: str(jwt.header),
      scheme: str(jwt.scheme),
      claims: isRecord(jwt.claims) ? Object.entries(jwt.claims).map(([name, value]) => `${name}: ${scalar(value)}`).join('\n') : '',
      issuer: scalar(jwt.issuer),
      audience: scalar(jwt.audience),
      algorithm: scalar(jwt.algorithm),
    };
  }
  if (isRecord(expectation.chaos)) {
    const c = expectation.chaos;
    extras.chaos = {
      on: true,
      errorStatus: str(c.errorStatus),
      probability: str(c.errorProbability),
      retryAfter: str(c.retryAfter),
      latencyMs: delayMillis(c.latency),
      seed: str(c.seed),
      succeedFirst: str(c.succeedFirst),
      failCount: str(c.failRequestCount),
    };
  }
  extras.webhooks = [...list(expectation.beforeActions).map((v) => readWebhook(v, 'before')), ...list(expectation.afterActions).map((v) => readWebhook(v, 'after'))];
  const steps = list(expectation.steps).map(readStep);
  const stepsKept = steps.some((step) => step === undefined);
  extras.steps = stepsKept ? [] : (steps as Step[]);
  extras.capture = list(expectation.capture)
    .filter(isRecord)
    .map((rule) => ({ source: (CAPTURE_SOURCES as readonly string[]).includes(str(rule.source)) ? (str(rule.source) as CaptureSource) : 'jsonPath', expression: str(rule.expression), into: str(rule.into) }));
  extras.scenarioName = str(expectation.scenarioName);
  extras.scenarioState = str(expectation.scenarioState);
  extras.newScenarioState = str(expectation.newScenarioState);
  return { extras, stepsKept };
}

/** A value the server reads as a string or a matcher object: JSON objects stay objects. */
function stringOrMatcher(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function setOrDelete(target: Json, key: string, value: unknown): void {
  if (value === undefined || value === '') delete target[key];
  else target[key] = value;
}

/** The action fields a steps pipeline replaces. */
const ACTION_FIELDS = ['httpResponse', 'httpResponseTemplate', 'httpResponseClassCallback', 'httpResponseObjectCallback', 'httpForward', 'httpForwardTemplate', 'httpForwardClassCallback', 'httpForwardObjectCallback', 'httpOverrideForwardedRequest', 'httpError'];

/** Writes the parts onto `out` (changed in place, and returned). `stepsKept` leaves the steps there as they are. */
export function writeExtras(extras: Extras, out: Json, stepsKept = false): Json {
  const request: Json = isRecord(out.httpRequest) ? out.httpRequest : {};
  if (extras.jwt.on) {
    const jwt: Json = isRecord(request.jwt) ? request.jwt : {};
    setOrDelete(jwt, 'header', extras.jwt.header.trim());
    setOrDelete(jwt, 'scheme', extras.jwt.scheme.trim());
    const claims: Json = {};
    for (const line of extras.jwt.claims.split('\n')) {
      const at = line.indexOf(':');
      if (at > 0) claims[line.slice(0, at).trim()] = stringOrMatcher(line.slice(at + 1));
    }
    setOrDelete(jwt, 'claims', Object.keys(claims).length === 0 ? undefined : claims);
    setOrDelete(jwt, 'issuer', stringOrMatcher(extras.jwt.issuer));
    setOrDelete(jwt, 'audience', stringOrMatcher(extras.jwt.audience));
    setOrDelete(jwt, 'algorithm', stringOrMatcher(extras.jwt.algorithm));
    request.jwt = jwt;
  } else delete request.jwt;
  if (isRecord(out.httpRequest) || Object.keys(request).length > 0) out.httpRequest = request;

  if (extras.chaos.on) {
    const chaos: Json = isRecord(out.chaos) ? out.chaos : {};
    const number = (text: string) => (text.trim() === '' ? undefined : Number(text));
    setOrDelete(chaos, 'errorStatus', number(extras.chaos.errorStatus));
    setOrDelete(chaos, 'errorProbability', number(extras.chaos.probability));
    setOrDelete(chaos, 'retryAfter', extras.chaos.retryAfter.trim());
    setOrDelete(chaos, 'latency', delayOf(extras.chaos.latencyMs));
    setOrDelete(chaos, 'seed', number(extras.chaos.seed));
    setOrDelete(chaos, 'succeedFirst', number(extras.chaos.succeedFirst));
    setOrDelete(chaos, 'failRequestCount', number(extras.chaos.failCount));
    out.chaos = chaos;
  } else delete out.chaos;

  const before = extras.webhooks.filter((hook) => hook.position === 'before').map(writeWebhook);
  const after = extras.webhooks.filter((hook) => hook.position === 'after').map(writeWebhook);
  setOrDelete(out, 'beforeActions', before.length === 0 ? undefined : before);
  setOrDelete(out, 'afterActions', after.length === 0 ? undefined : after);

  if (!stepsKept) setOrDelete(out, 'steps', extras.steps.length === 0 ? undefined : extras.steps.map(writeStep));
  // steps replace the action: the server refuses both
  if (out.steps !== undefined) for (const key of ACTION_FIELDS) delete out[key];

  const capture = extras.capture.filter((rule) => rule.expression.trim() !== '' || rule.into.trim() !== '').map((rule) => ({ source: rule.source, expression: rule.expression.trim(), into: rule.into.trim() }));
  setOrDelete(out, 'capture', capture.length === 0 ? undefined : capture);
  setOrDelete(out, 'scenarioName', extras.scenarioName.trim());
  setOrDelete(out, 'scenarioState', extras.scenarioName.trim() === '' ? '' : extras.scenarioState.trim());
  setOrDelete(out, 'newScenarioState', extras.scenarioName.trim() === '' ? '' : extras.newScenarioState.trim());
  return out;
}

function parses(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

const NUMBER = /^\d+$/;

/** Why the parts cannot be saved (a message key), or undefined. */
export function extrasProblem(extras: Extras): string | undefined {
  const c = extras.chaos;
  if (c.on) {
    const status = Number(c.errorStatus);
    if (c.errorStatus.trim() !== '' && !(Number.isInteger(status) && status >= 100 && status <= 599)) return 'mocks.problem.chaosStatus';
    const p = Number(c.probability);
    if (c.probability.trim() !== '' && !(p >= 0 && p <= 1)) return 'mocks.problem.chaosProbability';
    for (const text of [c.latencyMs, c.succeedFirst]) if (text.trim() !== '' && !NUMBER.test(text.trim())) return 'mocks.problem.chaosNumber';
    if (c.seed.trim() !== '' && !/^-?\d+$/.test(c.seed.trim())) return 'mocks.problem.chaosNumber';
    if (c.failCount.trim() !== '' && !(NUMBER.test(c.failCount.trim()) && Number(c.failCount) >= 1)) return 'mocks.problem.chaosNumber';
  }
  for (const item of [...extras.webhooks, ...extras.steps]) {
    if (item.delayMs.trim() !== '' && !NUMBER.test(item.delayMs.trim())) return 'mocks.problem.timing';
    if (item.timeoutMs.trim() !== '' && !NUMBER.test(item.timeoutMs.trim())) return 'mocks.problem.timing';
  }
  for (const hook of extras.webhooks) {
    if (hook.kind === 'template' ? hook.template.trim() === '' : !parses(hook.json)) return 'mocks.problem.webhook';
  }
  if (extras.steps.length > 0) {
    if (extras.steps.some((step) => !parses(step.json))) return 'mocks.problem.stepJson';
    // exactly one step answers the client, and a request (a webhook) cannot be it
    const responders = extras.steps.filter((step) => step.responder);
    if (responders.length !== 1 || !RESPONDING_STEPS.has(responders[0]!.type)) return 'mocks.problem.responder';
  }
  for (const rule of extras.capture) if ((rule.expression.trim() === '') !== (rule.into.trim() === '')) return 'mocks.problem.capture';
  return undefined;
}
