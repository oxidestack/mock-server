// The Mocks editor's model: an expectation read into the quick or the advanced form, and the form written back. The
// form output is merged onto the expectation it was loaded from, so whatever the form does not model survives an edit;
// what the form leaves out is listed, so the person knows it is kept.
import { EXTRA_TOP_KEYS, type TemplateType, TEMPLATE_TYPES } from './mockExtras.ts';
import { isRecord } from './storage.ts';
import { pairLines, parseLines } from './lines.ts';
import { hasPanel, panelKept, panelProblem, readPanel, writePanel } from './actionPanels.ts';
import { bodyModelled, bodyProblem, FIELD_BODY_TYPES, isFieldBodyType, readBodyState, writeBodyState } from './bodyMatchers.ts';
import { type State } from './fields.ts';

export { pairLines, parseLines, type ParsedLines } from './lines.ts';

type Json = Record<string, unknown>;

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export const BODY_TYPES = ['', 'STRING', 'JSON', 'REGEX', 'JSON_PATH', 'XPATH', 'JSON_SCHEMA', 'XML', ...FIELD_BODY_TYPES, 'OTHER'] as const;
export type BodyType = (typeof BODY_TYPES)[number];
export const ACTIONS = ['response', 'forward', 'error', 'template', 'forwardTemplate', 'other'] as const;
/** The actions the form edits as JSON (the `other` action): callbacks, overridden and fallback forwards, streams. */
export const OTHER_ACTIONS = [
  'httpOverrideForwardedRequest',
  'httpForwardWithFallback',
  'httpForwardValidateAction',
  'httpResponseClassCallback',
  'httpForwardClassCallback',
  'httpResponseObjectCallback',
  'httpForwardObjectCallback',
  'httpSseResponse',
  'httpWebSocketResponse',
  'grpcStreamResponse',
  'grpcBidiResponse',
  'binaryResponse',
] as const;
export type OtherAction = (typeof OTHER_ACTIONS)[number];
export type Action = (typeof ACTIONS)[number];

function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

/** Cookies are one value per name. */
function singleValues(map: Record<string, unknown[]> | undefined): Record<string, unknown> | undefined {
  if (map === undefined) return undefined;
  return Object.fromEntries(Object.entries(map).map(([name, values]) => [name, values[values.length - 1]]));
}

function headerValue(headers: unknown, name: string): string {
  const lower = name.toLowerCase();
  if (isRecord(headers)) {
    for (const [key, values] of Object.entries(headers)) if (key.toLowerCase() === lower) return str(Array.isArray(values) ? values[0] : values);
  } else if (Array.isArray(headers)) {
    for (const item of headers) if (isRecord(item) && str(item.name).toLowerCase() === lower) return str(Array.isArray(item.values) ? item.values[0] : item.values);
  }
  return '';
}

function withHeader(headers: unknown, name: string, value: string): Json | undefined {
  const lower = name.toLowerCase();
  const out: Json = {};
  if (isRecord(headers)) for (const [key, values] of Object.entries(headers)) if (key.toLowerCase() !== lower) out[key] = values;
  if (Array.isArray(headers)) for (const item of headers) if (isRecord(item) && typeof item.name === 'string' && item.name.toLowerCase() !== lower) out[item.name] = item.values;
  if (value !== '') out[name] = [value];
  return Object.keys(out).length === 0 ? undefined : out;
}

/** A body as the text an editor shows, and whether it is one the forms can write back. */
export function bodyOf(body: unknown): { text: string; type: BodyType; editable: boolean } {
  if (body === undefined || body === null) return { text: '', type: '', editable: true };
  if (typeof body === 'string') return { text: body, type: 'STRING', editable: true };
  if (!isRecord(body) || typeof body.type !== 'string') return { text: JSON.stringify(body, null, 2), type: 'JSON', editable: true };
  const field: Record<string, string> = { STRING: 'string', JSON: 'json', REGEX: 'regex', JSON_PATH: 'jsonPath', XPATH: 'xpath', JSON_SCHEMA: 'jsonSchema', XML: 'xml' };
  const key = field[body.type];
  if (key === undefined) return { text: JSON.stringify(body, null, 2), type: '', editable: false };
  const value = body[key];
  return { text: typeof value === 'string' ? value : JSON.stringify(value, null, 2), type: body.type as BodyType, editable: true };
}

/** The keys of each long-standing body matcher the form edits (besides `type` and `not`); another key sends it to JSON. */
const BODY_KEYS: Readonly<Record<string, readonly string[]>> = {
  STRING: ['string', 'subString'],
  JSON: ['json', 'matchType'],
  REGEX: ['regex'],
  JSON_PATH: ['jsonPath'],
  XPATH: ['xpath'],
  JSON_SCHEMA: ['jsonSchema'],
  XML: ['xml'],
};

export interface RequestBodyRead {
  type: BodyType;
  /** the text of a long-standing type */
  text: string;
  /** the fields of a type that has its own (GraphQL, binary, allOf…) */
  state: State;
  not: boolean;
  jsonStrict: boolean;
  subString: boolean;
}

/** A request body matcher read into the form: a type with fields of its own, a long-standing type as its text, any other
 * matcher (or one that holds more than the form edits) as JSON. */
export function readRequestBody(body: unknown): RequestBodyRead {
  const out: RequestBodyRead = { type: '', text: '', state: {}, not: false, jsonStrict: false, subString: false };
  if (isRecord(body) && typeof body.type === 'string') {
    const type = body.type;
    if (isFieldBodyType(type) && bodyModelled(body)) return { ...out, type, state: readBodyState(body), not: body.not === true };
    const known = BODY_KEYS[type];
    if (known !== undefined && Object.keys(body).every((key) => key === 'type' || key === 'not' || known.includes(key) || body[key] === null || body[key] === false)) {
      const read = bodyOf(body);
      return { ...out, type: read.type, text: read.text, not: body.not === true, jsonStrict: body.matchType === 'STRICT', subString: body.subString === true };
    }
    return { ...out, type: 'OTHER', text: JSON.stringify(body, null, 2) };
  }
  const read = bodyOf(body);
  return { ...out, type: read.type, text: read.text };
}

/** A response body from the editor's text: JSON when the content type says JSON and the text parses, else the text. */
function responseBody(text: string, contentType: string): unknown {
  if (text === '') return undefined;
  if (/json/i.test(contentType)) {
    try {
      return { type: 'JSON', json: JSON.parse(text) };
    } catch {
      return text;
    }
  }
  return text;
}

// ---------------------------------------------------------------------------------------------------------------
// The quick form: method, path, status, content type and body of a plain response.

export interface QuickForm {
  /** '' is any method */
  method: string;
  path: string;
  status: string;
  contentType: string;
  body: string;
}

export interface QuickRead {
  form: QuickForm;
  /** the response body is served from a file: the quick form cannot edit it */
  fileBody: boolean;
  /** the action is a plain response, which the quick form replaces; any other action is kept as it is */
  plainResponse: boolean;
  /** fields the quick form does not show, kept on save */
  preserved: string[];
}

const QUICK_REQUEST = new Set(['method', 'path']);
const QUICK_RESPONSE = new Set(['statusCode', 'headers', 'body']);
const TOP_DEFAULTS = new Set(['id', 'priority', 'times', 'timeToLive', 'httpRequest', 'httpResponse']);

export const EMPTY_QUICK: QuickForm = { method: 'GET', path: '/', status: '200', contentType: 'application/json', body: '' };

export function readQuick(expectation: Json | undefined): QuickRead {
  if (expectation === undefined) return { form: { ...EMPTY_QUICK }, fileBody: false, plainResponse: true, preserved: [] };
  const request = isRecord(expectation.httpRequest) ? expectation.httpRequest : {};
  const response = isRecord(expectation.httpResponse) ? expectation.httpResponse : undefined;
  const preserved: string[] = [];
  for (const key of Object.keys(expectation)) if (!TOP_DEFAULTS.has(key)) preserved.push(key);
  for (const key of Object.keys(request)) if (!QUICK_REQUEST.has(key)) preserved.push(`httpRequest.${key}`);
  if (response !== undefined) for (const key of Object.keys(response)) if (!QUICK_RESPONSE.has(key)) preserved.push(`httpResponse.${key}`);
  const fileBody = isRecord(response?.body) && (response.body.type === 'FILE' || typeof response.body.filePath === 'string');
  const body = bodyOf(response?.body);
  return {
    form: {
      method: str(request.method),
      path: str(request.path),
      status: response === undefined ? '200' : str(response.statusCode) || '200',
      contentType: headerValue(response?.headers, 'content-type'),
      body: fileBody ? '' : body.text,
    },
    fileBody,
    plainResponse: response !== undefined || !Object.keys(expectation).some((k) => /^(http|binary|dns|grpc)/.test(k) && k !== 'httpRequest'),
    preserved,
  };
}

export function writeQuick(form: QuickForm, original: Json | undefined): Json {
  const out: Json = clone(original) ?? {};
  const request: Json = isRecord(out.httpRequest) ? out.httpRequest : {};
  if (form.method === '') delete request.method;
  else request.method = form.method;
  request.path = form.path;
  out.httpRequest = request;
  const read = readQuick(original);
  if (!read.plainResponse) return out;
  const response: Json = isRecord(out.httpResponse) ? out.httpResponse : {};
  response.statusCode = Number(form.status);
  const headers = withHeader(response.headers, 'Content-Type', form.contentType.trim());
  if (headers === undefined) delete response.headers;
  else response.headers = headers;
  if (!read.fileBody) {
    const body = responseBody(form.body, form.contentType);
    if (body === undefined) delete response.body;
    else response.body = body;
  }
  out.httpResponse = response;
  return out;
}

/** Why the quick form cannot be saved (a message key), or undefined. */
export function quickProblem(form: QuickForm): string | undefined {
  if (form.path.trim() === '') return 'mocks.problem.path';
  if (!/^[1-9]\d{2}$/.test(form.status.trim())) return 'mocks.problem.status';
  if (/json/i.test(form.contentType) && form.body.trim() !== '') {
    try {
      JSON.parse(form.body);
    } catch {
      return 'mocks.problem.json';
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// The advanced form: the request matcher in full, and one of five actions.

export interface AdvancedForm {
  id: string;
  method: string;
  /** a leading `!` negates it */
  path: string;
  headers: string;
  query: string;
  cookies: string;
  pathParameters: string;
  bodyType: BodyType;
  body: string;
  /** the fields of a body matcher that has its own (see `bodyMatchers.ts`) */
  bodyState: State;
  /** the body matcher matches the bodies it would not */
  bodyNot: boolean;
  /** an address or CIDR range, a leading `!` for any other */
  clientIp: string;
  /** JSON bodies: STRICT, or ONLY_MATCHING_FIELDS (extra fields allowed) */
  jsonStrict: boolean;
  /** string bodies: a part of the body is enough */
  subString: boolean;
  secure: 'any' | 'https' | 'http';
  priority: string;
  /** '' is unlimited */
  times: string;
  /** seconds; '' is unlimited */
  timeToLive: string;
  action: Action;
  status: string;
  responseHeaders: string;
  responseBody: string;
  delayMs: string;
  forwardHost: string;
  forwardPort: string;
  forwardScheme: 'HTTP' | 'HTTPS';
  dropConnection: boolean;
  responseBytes: string;
  /** the template actions: the engine and the template that renders the response or the forwarded request */
  templateType: TemplateType;
  template: string;
  /** the `other` action: which one, and its JSON */
  otherAction: OtherAction;
  otherJson: string;
  /** the fields of an `other` action that has a panel */
  actionState: State;
  /** a binary mock's request: the message to answer, in base64 */
  binaryRequest: string;
}

export const EMPTY_ADVANCED: AdvancedForm = {
  id: '',
  method: 'GET',
  path: '/',
  headers: '',
  query: '',
  cookies: '',
  pathParameters: '',
  bodyType: '',
  body: '',
  bodyState: {},
  bodyNot: false,
  clientIp: '',
  jsonStrict: false,
  subString: false,
  secure: 'any',
  priority: '0',
  times: '',
  timeToLive: '',
  action: 'response',
  status: '200',
  responseHeaders: '',
  responseBody: '',
  delayMs: '',
  forwardHost: '',
  forwardPort: '80',
  forwardScheme: 'HTTP',
  dropConnection: true,
  responseBytes: '',
  templateType: 'VELOCITY',
  template: '',
  otherAction: 'httpOverrideForwardedRequest',
  otherJson: '{\n  "httpRequest": {\n    "headers": { "Host": ["backend:8080"] }\n  }\n}',
  actionState: {},
  binaryRequest: '',
};

const ADVANCED_REQUEST = new Set(['method', 'path', 'headers', 'queryStringParameters', 'cookies', 'pathParameters', 'body', 'secure', 'jwt', 'clientIp', 'binaryData']);
/** The field of each action the form models field by field (`other` names its field in the form). */
export const ACTION_KEYS: Readonly<Record<Exclude<Action, 'other'>, string>> = { response: 'httpResponse', forward: 'httpForward', error: 'httpError', template: 'httpResponseTemplate', forwardTemplate: 'httpForwardTemplate' };
const MODELLED = ['response', 'forward', 'error', 'template', 'forwardTemplate'] as const;
const ADVANCED_TOP = new Set(['id', 'priority', 'times', 'timeToLive', 'httpRequest', ...Object.values(ACTION_KEYS), ...OTHER_ACTIONS, ...EXTRA_TOP_KEYS]);
const ADVANCED_ACTION: Readonly<Record<Action, ReadonlySet<string>>> = {
  response: new Set(['statusCode', 'headers', 'body', 'delay']),
  forward: new Set(['host', 'port', 'scheme']),
  error: new Set(['dropConnection', 'responseBytes']),
  template: new Set(['templateType', 'template', 'delay']),
  forwardTemplate: new Set(['templateType', 'template', 'delay']),
  other: new Set(),
};

export interface AdvancedRead {
  form: AdvancedForm;
  /** fields the form does not model, kept on save */
  preserved: string[];
}

function bytesToText(base64: string): string {
  try {
    return atob(base64);
  } catch {
    return base64;
  }
}

export function readAdvanced(expectation: Json | undefined): AdvancedRead {
  if (expectation === undefined) return { form: { ...EMPTY_ADVANCED }, preserved: [] };
  const form: AdvancedForm = { ...EMPTY_ADVANCED };
  const preserved: string[] = [];
  const request = isRecord(expectation.httpRequest) ? expectation.httpRequest : {};
  form.id = str(expectation.id);
  const method = request.method;
  form.method = isRecord(method) ? `${method.not === true ? '!' : ''}${str(method.value)}` : str(method);
  const path = request.path;
  form.path = isRecord(path) ? `${path.not === true ? '!' : ''}${str(path.value)}` : str(path);
  form.headers = pairLines(request.headers, ': ');
  form.query = pairLines(request.queryStringParameters, '=');
  form.cookies = pairLines(request.cookies, '=');
  form.pathParameters = pairLines(request.pathParameters, ': ');
  const body = readRequestBody(request.body);
  form.bodyType = body.type;
  form.body = body.text;
  form.bodyState = body.state;
  form.bodyNot = body.not;
  form.jsonStrict = body.jsonStrict;
  form.subString = body.subString;
  const clientIp = request.clientIp;
  form.clientIp = isRecord(clientIp) ? `${clientIp.not === true ? '!' : ''}${str(clientIp.value)}` : str(clientIp);
  form.binaryRequest = str(request.binaryData);
  form.secure = request.secure === true ? 'https' : request.secure === false ? 'http' : 'any';
  for (const key of Object.keys(request)) if (!ADVANCED_REQUEST.has(key)) preserved.push(`httpRequest.${key}`);
  form.priority = str(expectation.priority) || '0';
  const times = expectation.times;
  form.times = isRecord(times) && times.unlimited === false ? str(times.remainingTimes) : '';
  const ttl = expectation.timeToLive;
  if (isRecord(ttl) && ttl.unlimited === false) {
    const unit = str(ttl.timeUnit);
    const n = Number(ttl.timeToLive);
    const seconds = unit === 'MILLISECONDS' ? n / 1000 : unit === 'MINUTES' ? n * 60 : unit === 'HOURS' ? n * 3600 : unit === 'DAYS' ? n * 86400 : n;
    form.timeToLive = String(seconds);
  }
  const present = MODELLED.filter((a) => isRecord(expectation[ACTION_KEYS[a]]));
  const other = OTHER_ACTIONS.find((key) => isRecord(expectation[key]));
  form.action = present[0] ?? (other === undefined ? 'response' : 'other');
  if (form.action === 'other') {
    form.otherAction = other!;
    form.otherJson = JSON.stringify(expectation[other!], null, 2);
    if (hasPanel(other!)) form.actionState = readPanel(other!, expectation[other!] as Json);
  }
  const actionKey = form.action === 'other' ? form.otherAction : ACTION_KEYS[form.action];
  const action = isRecord(expectation[actionKey]) && form.action !== 'other' ? (expectation[actionKey] as Json) : {};
  if (form.action === 'other' && hasPanel(form.otherAction)) for (const key of panelKept(form.otherAction, expectation[form.otherAction] as Json)) preserved.push(`${form.otherAction}.${key}`);
  if (form.action === 'response') {
    form.status = str(action.statusCode) || '200';
    form.responseHeaders = pairLines(action.headers, ': ');
    const responseBody = bodyOf(action.body);
    if (responseBody.editable) form.responseBody = responseBody.text;
    else preserved.push('httpResponse.body');
    if (isRecord(action.delay)) form.delayMs = String(str(action.delay.timeUnit) === 'SECONDS' ? Number(action.delay.value) * 1000 : Number(action.delay.value));
  } else if (form.action === 'forward') {
    form.forwardHost = str(action.host);
    form.forwardPort = str(action.port) || '80';
    form.forwardScheme = action.scheme === 'HTTPS' ? 'HTTPS' : 'HTTP';
  } else if (form.action === 'error') {
    form.dropConnection = action.dropConnection === true;
    form.responseBytes = typeof action.responseBytes === 'string' ? bytesToText(action.responseBytes) : '';
  } else if (form.action !== 'other') {
    const type = str(action.templateType);
    form.templateType = (TEMPLATE_TYPES as readonly string[]).includes(type) ? (type as TemplateType) : 'VELOCITY';
    form.template = str(action.template);
    if (isRecord(action.delay)) form.delayMs = String(str(action.delay.timeUnit) === 'SECONDS' ? Number(action.delay.value) * 1000 : Number(action.delay.value));
  }
  for (const key of Object.keys(action)) if (!ADVANCED_ACTION[form.action].has(key)) preserved.push(`${actionKey}.${key}`);
  for (const key of Object.keys(expectation)) if (!ADVANCED_TOP.has(key)) preserved.push(key);
  return { form, preserved };
}

function negatable(text: string): unknown {
  return text.startsWith('!') ? { not: true, value: text.slice(1) } : text;
}

function requestBody(form: AdvancedForm): unknown {
  if (form.bodyType === 'OTHER') return form.body === '' ? undefined : jsonOrText(form.body);
  if (form.bodyType === '') return undefined;
  if (isFieldBodyType(form.bodyType)) return writeBodyState(form.bodyType, form.bodyState, form.bodyNot);
  if (form.body === '') return undefined;
  const matcher = longStanding(form);
  return form.bodyNot ? { ...matcher, not: true } : matcher;
}

function longStanding(form: AdvancedForm): Json {
  switch (form.bodyType) {
    case 'STRING':
      return form.subString ? { type: 'STRING', string: form.body, subString: true } : { type: 'STRING', string: form.body };
    case 'JSON':
      return { type: 'JSON', json: form.body, matchType: form.jsonStrict ? 'STRICT' : 'ONLY_MATCHING_FIELDS' };
    case 'REGEX':
      return { type: 'REGEX', regex: form.body };
    case 'JSON_PATH':
      return { type: 'JSON_PATH', jsonPath: form.body };
    case 'XPATH':
      return { type: 'XPATH', xpath: form.body };
    case 'JSON_SCHEMA':
      return { type: 'JSON_SCHEMA', jsonSchema: form.body };
    default:
      return { type: 'XML', xml: form.body };
  }
}

/** The action is a binary reply: the mock then matches the message's bytes, not a method and a path. */
function isBinary(form: AdvancedForm): boolean {
  return form.action === 'other' && form.otherAction === 'binaryResponse';
}

/** Text the user is still typing as JSON: parsed when it parses, else kept as text, which `advancedProblem` reports. */
function jsonOrText(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function setOrDelete(target: Json, key: string, value: unknown): void {
  if (value === undefined) delete target[key];
  else target[key] = value;
}

export function writeAdvanced(form: AdvancedForm, original: Json | undefined): Json {
  const out: Json = clone(original) ?? {};
  setOrDelete(out, 'id', form.id.trim() === '' ? undefined : form.id.trim());
  const request: Json = isRecord(out.httpRequest) ? out.httpRequest : {};
  if (!isBinary(form)) {
    setOrDelete(request, 'method', form.method.trim() === '' ? undefined : negatable(form.method.trim()));
    setOrDelete(request, 'path', form.path === '' ? undefined : negatable(form.path));
  }
  setOrDelete(request, 'headers', parseLines(form.headers, ':').value);
  setOrDelete(request, 'queryStringParameters', parseLines(form.query, '=').value);
  setOrDelete(request, 'cookies', singleValues(parseLines(form.cookies, '=').value));
  setOrDelete(request, 'pathParameters', parseLines(form.pathParameters, ':').value);
  setOrDelete(request, 'body', requestBody(form));
  setOrDelete(request, 'clientIp', form.clientIp.trim() === '' ? undefined : form.clientIp.trim());
  if (isBinary(form)) {
    delete request.method;
    delete request.path;
    request.binaryData = form.binaryRequest.trim();
  } else if (typeof request.binaryData === 'string' && form.action !== 'other') delete request.binaryData;
  setOrDelete(request, 'secure', form.secure === 'any' ? undefined : form.secure === 'https');
  out.httpRequest = request;
  setOrDelete(out, 'priority', form.priority.trim() === '' ? undefined : Number(form.priority));
  out.times = form.times.trim() === '' ? { unlimited: true } : { remainingTimes: Number(form.times), unlimited: false };
  out.timeToLive = form.timeToLive.trim() === '' ? { unlimited: true } : { timeUnit: 'SECONDS', timeToLive: Number(form.timeToLive), unlimited: false };
  // one action: switching drops the others
  const key = form.action === 'other' ? form.otherAction : ACTION_KEYS[form.action];
  for (const field of [...Object.values(ACTION_KEYS), ...OTHER_ACTIONS]) if (field !== key) delete out[field];
  if (form.action === 'other') {
    out[key] = hasPanel(form.otherAction) ? writePanel(form.otherAction, form.actionState, isRecord(out[key]) ? (out[key] as Json) : undefined) : jsonOrText(form.otherJson);
    return out;
  }
  const action: Json = isRecord(out[key]) ? (out[key] as Json) : {};
  if (form.action === 'response') {
    action.statusCode = Number(form.status);
    setOrDelete(action, 'headers', parseLines(form.responseHeaders, ':').value);
    const editable = original === undefined || bodyOf(isRecord(original.httpResponse) ? original.httpResponse.body : undefined).editable;
    if (editable) setOrDelete(action, 'body', responseBody(form.responseBody, headerValue(action.headers, 'content-type')));
    setOrDelete(action, 'delay', form.delayMs.trim() === '' ? undefined : { timeUnit: 'MILLISECONDS', value: Number(form.delayMs) });
  } else if (form.action === 'forward') {
    action.host = form.forwardHost.trim();
    action.port = Number(form.forwardPort);
    action.scheme = form.forwardScheme;
  } else if (form.action === 'error') {
    action.dropConnection = form.dropConnection;
    setOrDelete(action, 'responseBytes', form.responseBytes === '' ? undefined : btoa(form.responseBytes));
  } else {
    action.templateType = form.templateType;
    action.template = form.template;
    setOrDelete(action, 'delay', form.delayMs.trim() === '' ? undefined : { timeUnit: 'MILLISECONDS', value: Number(form.delayMs) });
  }
  out[key] = action;
  return out;
}

const DIGITS = /^\d+$/;

function isBase64(text: string): boolean {
  return text === '' || /^[A-Za-z0-9+/]*={0,2}$/.test(text);
}

/** An IPv4 or IPv6 address or CIDR range, a leading `!` for any other; a host name is not one. */
export function validClientIp(text: string): boolean {
  const value = text.startsWith('!') ? text.slice(1).trim() : text;
  const [address, prefix, ...more] = value.split('/');
  if (address === undefined || address === '' || more.length > 0) return false;
  const bare = address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address;
  let bits = 0;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(bare)) {
    if (bare.split('.').some((octet) => Number(octet) > 255)) return false;
    bits = 32;
  } else if (bare.includes(':') && /^[0-9a-fA-F:.]+$/.test(bare)) {
    try {
      new URL(`http://[${bare}]/`);
    } catch {
      return false;
    }
    bits = 128;
  } else return false;
  return prefix === undefined || (/^\d{1,3}$/.test(prefix) && Number(prefix) <= bits);
}

/** Why the advanced form cannot be saved (a message key), or undefined. */
export function advancedProblem(form: AdvancedForm): string | undefined {
  if (!isBinary(form) && (form.path.trim() === '' || form.path === '!')) return 'mocks.problem.path';
  if (form.clientIp.trim() !== '' && !validClientIp(form.clientIp.trim())) return 'mocks.problem.clientIp';
  if (isBinary(form) && !isBase64(form.binaryRequest.trim())) return 'mocks.problem.base64';
  if (form.priority.trim() !== '' && !/^-?\d+$/.test(form.priority.trim())) return 'mocks.problem.priority';
  if (form.times.trim() !== '' && !DIGITS.test(form.times.trim())) return 'mocks.problem.times';
  if (form.timeToLive.trim() !== '' && !DIGITS.test(form.timeToLive.trim())) return 'mocks.problem.ttl';
  if (form.bodyType === 'OTHER' && form.body.trim() !== '') {
    try {
      const parsed: unknown = JSON.parse(form.body);
      if (!isRecord(parsed)) return 'mocks.problem.bodyMatcher';
    } catch {
      return 'mocks.problem.bodyMatcher';
    }
  }
  if (isFieldBodyType(form.bodyType) && bodyProblem(form.bodyType, form.bodyState) !== undefined) return 'mocks.problem.bodyFields';
  if (form.action === 'other' && hasPanel(form.otherAction)) {
    if (panelProblem(form.otherAction, form.actionState) !== undefined) return 'mocks.problem.actionFields';
  } else if (form.action === 'other') {
    try {
      if (!isRecord(JSON.parse(form.otherJson))) return 'mocks.problem.otherAction';
    } catch {
      return 'mocks.problem.otherAction';
    }
  }
  if (form.bodyType === 'JSON' || form.bodyType === 'JSON_SCHEMA') {
    try {
      if (form.body.trim() !== '') JSON.parse(form.body);
    } catch {
      return 'mocks.problem.bodyJson';
    }
  }
  if (form.bodyType === 'REGEX') {
    try {
      new RegExp(form.body);
    } catch {
      return 'mocks.problem.regex';
    }
  }
  if (form.action === 'response') {
    if (!/^[1-9]\d{2}$/.test(form.status.trim())) return 'mocks.problem.status';
    if (form.delayMs.trim() !== '' && !DIGITS.test(form.delayMs.trim())) return 'mocks.problem.delay';
  }
  if (form.action === 'template' || form.action === 'forwardTemplate') {
    if (form.template.trim() === '') return 'mocks.problem.template';
    if (form.delayMs.trim() !== '' && !DIGITS.test(form.delayMs.trim())) return 'mocks.problem.delay';
  }
  if (form.action === 'forward') {
    if (form.forwardHost.trim() === '') return 'mocks.problem.host';
    const port = Number(form.forwardPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return 'mocks.problem.port';
  }
  return undefined;
}

/** Lines of the advanced form's line fields that were ignored, by field. */
export function ignoredLines(form: AdvancedForm): Partial<Record<'headers' | 'query' | 'cookies' | 'pathParameters' | 'responseHeaders', number[]>> {
  const out: Partial<Record<'headers' | 'query' | 'cookies' | 'pathParameters' | 'responseHeaders', number[]>> = {};
  const check = (key: keyof typeof out, text: string, separator: ':' | '=') => {
    const ignored = parseLines(text, separator).ignored;
    if (ignored.length > 0) out[key] = ignored;
  };
  check('headers', form.headers, ':');
  check('query', form.query, '=');
  check('cookies', form.cookies, '=');
  check('pathParameters', form.pathParameters, ':');
  check('responseHeaders', form.responseHeaders, ':');
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Review: a line diff of the expectation before and after an edit.

export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/** The lines of `before` and `after` by their longest common subsequence. Big inputs fall back to removed + added. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  if (a.length * b.length > 250_000) return [...a.map((text) => ({ kind: 'removed' as const, text })), ...b.map((text) => ({ kind: 'added' as const, text }))];
  const table: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i]! });
      i++;
      j++;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) out.push({ kind: 'removed', text: a[i++]! });
    else out.push({ kind: 'added', text: b[j++]! });
  }
  while (i < a.length) out.push({ kind: 'removed', text: a[i++]! });
  while (j < b.length) out.push({ kind: 'added', text: b[j++]! });
  return out;
}

/** The expectation without the field at `path` (`scenarioName`, `httpRequest.headers`). */
export function withoutField(expectation: Json, path: string): Json {
  const out = clone(expectation);
  const keys = path.split('.');
  let node: unknown = out;
  for (const key of keys.slice(0, -1)) node = isRecord(node) ? node[key] : undefined;
  if (isRecord(node)) delete node[keys[keys.length - 1]!];
  return out;
}
