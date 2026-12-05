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
      return { path: 'openapi?includeLoadProblems=true', body: JSON.stringify([{ specUrlOrPayload: spec }]), contentType: 'application/json' };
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
