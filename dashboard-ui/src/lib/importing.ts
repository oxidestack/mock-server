// Importing into the server: each format, the control-plane call that takes it, and what its answer says. Expectation
// JSON goes to `PUT /mockserver/expectation`; OpenAPI (a document or its URL) to `PUT /mockserver/openapi`, which
// reports load problems; AsyncAPI, WSDL and GraphQL to their own endpoints; gRPC descriptor sets (`protoc
// --descriptor_set_out`) to `PUT /mockserver/grpc/descriptors` as bytes; HAR, Postman, Pact, WireMock, Mountebank,
// Mockoon and recorded traffic (NDJSON) to `PUT /mockserver/import`, which also detects the format itself.

export const FORMATS = [
  'expectations',
  'openapi',
  'asyncapi',
  'wsdl',
  'graphql',
  'grpc',
  'har',
  'postman',
  'pact',
  'wiremock',
  'mountebank',
  'mockoon',
  'recording',
  'detect',
] as const;
export type Format = (typeof FORMATS)[number];

/** Formats `PUT /mockserver/import` takes, by its `format` parameter. */
const IMPORTED = new Set<Format>(['har', 'postman', 'pact', 'wiremock', 'mountebank', 'mockoon', 'recording']);

export interface ImportOptions {
  /** OpenAPI: the text is a URL the server fetches */
  url?: boolean;
  /** GraphQL: the path the expectations answer at (the server's default when empty) */
  graphqlPath?: string;
  /** the importers' options */
  consolidate?: boolean;
  parameterize?: boolean;
  redact?: boolean;
  /** recording: read the archive the server keeps on its disk instead of a body */
  fromDisk?: boolean;
  /** OpenAPI: the response each operation answers with (`operationsAndResponses`); every other operation is left out */
  operations?: Record<string, { statusCode?: string; exampleName?: string }>;
}

// ---------------------------------------------------------------------------------------------------------------
// OpenAPI: named examples

export interface ExampleOperation {
  operationId: string;
  method: string;
  path: string;
  /** a name's response status, in the order of the spec */
  examples: { name: string; status: string }[];
}

type Json = Record<string, unknown>;
const isJson = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `node`, or what its local `$ref` (`#/components/…`) names. */
function resolve(root: Json, node: unknown): unknown {
  let at = node;
  for (let hops = 0; isJson(at) && typeof at.$ref === 'string' && hops < 8; hops++) {
    if (!at.$ref.startsWith('#/')) return undefined;
    let next: unknown = root;
    for (const token of at.$ref.slice(2).split('/')) next = isJson(next) ? next[token.replaceAll('~1', '/').replaceAll('~0', '~')] : undefined;
    at = next;
  }
  return at;
}

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

/**
 * The operations of an inline JSON OpenAPI 3 spec, with the named examples (`examples` of a response's media type) each
 * offers; only operations with an `operationId` and at least one named example. None for a spec that is not JSON.
 */
export function namedExamples(spec: string): ExampleOperation[] {
  let root: unknown;
  try {
    root = JSON.parse(spec);
  } catch {
    return [];
  }
  if (!isJson(root) || !isJson(root.paths)) return [];
  const out: ExampleOperation[] = [];
  for (const [path, item] of Object.entries(root.paths)) {
    const pathItem = resolve(root, item);
    if (!isJson(pathItem)) continue;
    for (const method of METHODS) {
      const operation = pathItem[method];
      if (!isJson(operation) || typeof operation.operationId !== 'string' || !isJson(operation.responses)) continue;
      const examples: ExampleOperation['examples'] = [];
      for (const [status, response] of Object.entries(operation.responses)) {
        const resolved = resolve(root, response);
        if (!isJson(resolved) || !isJson(resolved.content)) continue;
        for (const media of Object.values(resolved.content)) {
          const named = isJson(media) ? resolve(root, media.examples) : undefined;
          if (isJson(named)) for (const name of Object.keys(named)) if (!examples.some((e) => e.name === name && e.status === status)) examples.push({ name, status });
        }
      }
      if (examples.length > 0) out.push({ operationId: operation.operationId, method: method.toUpperCase(), path, examples });
    }
  }
  return out;
}

/**
 * `operationsAndResponses` for the examples picked (operation id to example name): the picked operations answer with
 * their example and every other operation of the spec with its first success response, so none is left out. Empty when
 * nothing is picked.
 */
export function operationChoices(spec: string, picked: Readonly<Record<string, string>>): Record<string, { statusCode?: string; exampleName?: string }> {
  const names = Object.entries(picked).filter(([, name]) => name !== '');
  if (names.length === 0) return {};
  const out: Record<string, { statusCode?: string; exampleName?: string }> = {};
  let root: unknown;
  try {
    root = JSON.parse(spec);
  } catch {
    return {};
  }
  if (isJson(root) && isJson(root.paths)) {
    for (const item of Object.values(root.paths)) {
      const pathItem = resolve(root as Json, item);
      if (!isJson(pathItem)) continue;
      for (const method of METHODS) {
        const operation = pathItem[method];
        if (!isJson(operation) || typeof operation.operationId !== 'string') continue;
        // the server takes a response key for each operation it is told about: the first success, else the first listed
        const keys = isJson(operation.responses) ? Object.keys(operation.responses) : [];
        out[operation.operationId] = { statusCode: keys.find((k) => k.startsWith('2')) ?? keys[0] ?? '200' };
      }
    }
  }
  const offered = namedExamples(spec);
  for (const [id, name] of names) {
    const hit = offered.find((o) => o.operationId === id)?.examples.find((e) => e.name === name);
    if (hit !== undefined) out[id] = { statusCode: hit.status, exampleName: hit.name };
  }
  return out;
}

/** How many operations of an inline JSON spec have no `operationId`: a spec with examples picked cannot name them, so they get no mock. */
export function withoutOperationId(spec: string): number {
  let root: unknown;
  try {
    root = JSON.parse(spec);
  } catch {
    return 0;
  }
  if (!isJson(root) || !isJson(root.paths)) return 0;
  let count = 0;
  for (const item of Object.values(root.paths)) {
    const pathItem = resolve(root, item);
    if (isJson(pathItem)) for (const method of METHODS) if (isJson(pathItem[method]) && typeof (pathItem[method] as Json).operationId !== 'string') count++;
  }
  return count;
}

export interface ImportCall {
  /** under `<base>mockserver/` */
  path: string;
  body: string | ArrayBuffer | undefined;
  contentType: string | undefined;
}

/** Whether a format takes binary content only (a file). */
export function isBinary(format: Format): boolean {
  return format === 'grpc';
}

export function takesUrl(format: Format): boolean {
  return format === 'openapi';
}

export function takesImporterOptions(format: Format): boolean {
  return IMPORTED.has(format) || format === 'detect';
}

export function importCall(format: Format, content: string | ArrayBuffer, options: ImportOptions = {}): ImportCall {
  const text = typeof content === 'string' ? content : new TextDecoder().decode(content);
  switch (format) {
    case 'expectations':
      return { path: 'expectation', body: text, contentType: 'application/json' };
    case 'openapi': {
      const spec = options.url === true ? text.trim() : text;
      const chosen = options.operations !== undefined && Object.keys(options.operations).length > 0 ? { operationsAndResponses: options.operations } : {};
      return { path: 'openapi?includeLoadProblems=true', body: JSON.stringify([{ specUrlOrPayload: spec, ...chosen }]), contentType: 'application/json' };
    }
    case 'asyncapi':
      return { path: 'asyncapi', body: text, contentType: 'text/plain' };
    case 'wsdl':
      return { path: 'wsdl', body: text, contentType: 'text/xml' };
    case 'graphql': {
      const at = options.graphqlPath?.trim() ?? '';
      return { path: at === '' ? 'graphql' : `graphql?path=${encodeURIComponent(at)}`, body: text, contentType: 'text/plain' };
    }
    case 'grpc':
      return { path: 'grpc/descriptors', body: content, contentType: 'application/octet-stream' };
    default: {
      const query = new URLSearchParams();
      if (format !== 'detect') query.set('format', format);
      if (format === 'recording' && options.fromDisk === true) query.set('source', 'disk');
      if (options.consolidate === true) query.set('consolidate', 'true');
      if (options.parameterize === true) query.set('parameterize', 'true');
      if (options.redact === true) query.set('redactSensitiveData', 'true');
      const rest = query.toString();
      const fromDisk = format === 'recording' && options.fromDisk === true;
      return { path: `import${rest === '' ? '' : `?${rest}`}`, body: fromDisk ? undefined : text, contentType: fromDisk ? undefined : 'application/json' };
    }
  }
}

export interface LoadProblem {
  kind: string;
  kindLabel: string;
  location: string;
  description: string;
  hint: string | undefined;
}

export interface ImportWarning {
  construct: string;
  detail: string;
  item: string;
}

export interface ImportResult {
  ok: boolean;
  /** expectations created or updated; recorded requests put back in the log, for a recording */
  count: number;
  /** recorded lines the server could not read */
  skipped: number;
  lintWarnings: number;
  problems: LoadProblem[];
  warnings: ImportWarning[];
  /** the AsyncAPI spec's title and channel count, when one was loaded */
  spec: { title: string; channels: number } | undefined;
  /** the server's error text, as it sent it */
  error: string | undefined;
}

/** At most this many load problems are listed; the rest are counted. */
export const MAX_PROBLEMS = 50;

function str(value: unknown): string {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

export function readImportAnswer(format: Format, status: number, text: string, header: (name: string) => string | null): ImportResult {
  const result: ImportResult = { ok: status >= 200 && status < 300, count: 0, skipped: 0, lintWarnings: 0, problems: [], warnings: [], spec: undefined, error: undefined };
  result.skipped = Number(header('x-mockserver-recorded-requests-skipped') ?? 0) || 0;
  result.lintWarnings = Number(header('x-mockserver-lint-warnings') ?? 0) || 0;
  if (!result.ok) {
    result.error = text.trim() === '' ? `HTTP ${status}` : text.trim();
    return result;
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  const object = record(body);
  if (Array.isArray(body)) result.count = body.length;
  else if (object !== undefined && Array.isArray(object.expectations)) result.count = object.expectations.length;
  else if (format === 'grpc') result.count = object?.status === 'loaded' ? 1 : 0;
  if (object !== undefined && Array.isArray(object.loadProblems)) {
    result.problems = object.loadProblems.map((p) => {
      const problem = record(p) ?? {};
      return { kind: str(problem.kind), kindLabel: str(problem.kindLabel), location: str(problem.location), description: str(problem.description), hint: problem.hint === undefined ? undefined : str(problem.hint) };
    });
  }
  if (object !== undefined && Array.isArray(object.warnings)) {
    result.warnings = object.warnings.map((w) => {
      const warning = record(w) ?? {};
      return { construct: str(warning.construct), detail: str(warning.detail), item: str(warning.item) };
    });
  }
  if (format === 'asyncapi' && object?.loaded === true) result.spec = { title: str(object.specTitle), channels: typeof object.channelCount === 'number' ? object.channelCount : 0 };
  return result;
}

/** Load problems by kind, in the order the server listed the kinds, at most `MAX_PROBLEMS` in all. */
export function groupProblems(problems: readonly LoadProblem[]): { label: string; problems: LoadProblem[] }[] {
  const groups = new Map<string, { label: string; problems: LoadProblem[] }>();
  for (const problem of problems.slice(0, MAX_PROBLEMS)) {
    const group = groups.get(problem.kind) ?? { label: problem.kindLabel || problem.kind, problems: [] };
    group.problems.push(problem);
    groups.set(problem.kind, group);
  }
  return [...groups.values()];
}

/** The format a link names (`?import=<format>`), or undefined for none or an unknown one. */
export function readFormat(value: string | null | undefined): Format | undefined {
  return (FORMATS as readonly string[]).includes(value ?? '') ? (value as Format) : undefined;
}
