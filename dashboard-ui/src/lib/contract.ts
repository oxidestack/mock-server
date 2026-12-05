// Contract's two runs and their reports. `PUT /mockserver/contractTest` sends an example request for each operation of
// an OpenAPI spec to a live service and validates its response; `PUT /mockserver/trafficValidate` validates the
// requests the server recorded, and their responses, against the spec. Both take the spec as a URL, a file path or the
// document itself. Problems are message keys of the Contract view.

export type ContractMode = 'live' | 'traffic';

export interface ContractForm {
  spec: string;
  /** live only: the service under test */
  baseUrl: string;
  /** live only: test this operation alone */
  operationId: string;
}

export interface LiveResult {
  operationId: string;
  method: string;
  path: string;
  status: number | undefined;
  passed: boolean;
  errors: string[];
}

export interface TrafficResult {
  method: string;
  path: string;
  /** `GET /pets/{id}`, or undefined when no operation matched */
  operation: string | undefined;
  passed: boolean;
  requestErrors: string[];
  responseErrors: string[];
}

export type Report =
  | { mode: 'live'; baseUrl: string; total: number; passed: number; failed: number; results: LiveResult[] }
  | { mode: 'traffic'; total: number; passed: number; failed: number; results: TrafficResult[] };

type Json = Record<string, unknown>;

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' ? value : 0);
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Why the form cannot run yet, or undefined. */
export function contractProblem(mode: ContractMode, form: ContractForm): string | undefined {
  if (form.spec.trim() === '') return 'contract.problem.spec';
  if (mode === 'live') {
    const base = form.baseUrl.trim();
    if (base === '') return 'contract.problem.baseUrl';
    if (!/^https?:\/\/[^/\s]+/i.test(base)) return 'contract.problem.baseUrlForm';
  }
  return undefined;
}

/** The request body of the run. */
export function contractBody(mode: ContractMode, form: ContractForm): Json {
  if (mode === 'traffic') return { spec: form.spec };
  return { spec: form.spec, baseUrl: form.baseUrl.trim(), ...(form.operationId.trim() === '' ? {} : { operationId: form.operationId.trim() }) };
}

export function contractPath(mode: ContractMode): string {
  return mode === 'live' ? 'contractTest' : 'trafficValidate';
}

/** The report of a 200 answer, or undefined when it is not one. */
export function readReport(mode: ContractMode, value: unknown): Report | undefined {
  if (!isRecord(value) || !Array.isArray(value.results)) return undefined;
  const items = value.results.filter(isRecord);
  if (mode === 'live') {
    return {
      mode,
      baseUrl: text(value.baseUrl),
      total: num(value.totalOperations),
      passed: num(value.passed),
      failed: num(value.failed),
      results: items.map((r) => ({
        operationId: text(r.operationId),
        method: text(r.method),
        path: text(r.path),
        status: typeof r.statusCodeReceived === 'number' ? r.statusCodeReceived : undefined,
        passed: r.passed === true,
        errors: strings(r.validationErrors),
      })),
    };
  }
  return {
    mode,
    total: num(value.totalRequests),
    passed: num(value.passed),
    failed: num(value.failed),
    results: items.map((r) => ({
      method: text(r.method),
      path: text(r.path),
      operation: typeof r.matchedOperation === 'string' ? r.matchedOperation : undefined,
      passed: r.passed === true,
      requestErrors: strings(r.requestErrors),
      responseErrors: strings(r.responseErrors),
    })),
  };
}

/** The server's `{"error": …}` message, else the answer's text. */
export function errorMessage(text: string): string {
  try {
    const value = JSON.parse(text) as unknown;
    if (isRecord(value) && typeof value.error === 'string') return value.error;
  } catch {
    // not JSON
  }
  return text.trim();
}
