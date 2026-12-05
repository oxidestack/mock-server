// The Library's pure parts: which export formats each scope offers (as the server answers them), the file a download
// is saved as, the cassette registry and WASM module lists read defensively.

export const SCOPES = ['active_expectations', 'recorded_expectations', 'requests', 'request_responses', 'logs'] as const;
export type Scope = (typeof SCOPES)[number];

const CODE = ['java', 'javascript', 'python', 'go', 'csharp', 'ruby', 'rust', 'php'] as const;
const DOCS = ['har', 'openapi', 'postman', 'bruno'] as const;

/** The formats `PUT /mockserver/retrieve` writes for each scope, JSON first. */
export const FORMATS: Readonly<Record<Scope, readonly string[]>> = {
  active_expectations: ['json', ...CODE, ...DOCS],
  recorded_expectations: ['json', ...CODE, 'log_entries', ...DOCS],
  requests: ['json', 'java', 'log_entries', 'curl', ...DOCS],
  request_responses: ['json', 'log_entries', 'curl', ...DOCS],
  logs: ['log_entries'],
};

/** Formats that keep only part of what a mock matches on. */
export const LOSSY: ReadonlySet<string> = new Set(DOCS);

/** Formats the server answers with bytes rather than text (a zip): downloaded, not shown. */
export const BINARY: ReadonlySet<string> = new Set(['bruno']);

const EXTENSIONS: Readonly<Record<string, string>> = {
  json: 'json',
  java: 'java',
  javascript: 'js',
  python: 'py',
  go: 'go',
  csharp: 'cs',
  ruby: 'rb',
  rust: 'rs',
  php: 'php',
  log_entries: 'log',
  curl: 'sh',
  har: 'har',
  openapi: 'json',
  postman: 'postman_collection.json',
  bruno: 'zip',
};

export function exportFileName(scope: Scope, format: string): string {
  return `${scope.replaceAll('_', '-')}.${EXTENSIONS[format] ?? 'txt'}`;
}

export function exportPath(scope: Scope, format: string): string {
  return `retrieve?type=${scope}&format=${format}`;
}

export interface Cassette {
  path: string;
  filename: string;
  expectationCount: number;
  origin: string;
  lastUsed: number;
}

export function readCassettes(value: unknown): Cassette[] | undefined {
  if (typeof value !== 'object' || value === null || !Array.isArray((value as { cassettes?: unknown }).cassettes)) return undefined;
  return ((value as { cassettes: unknown[] }).cassettes)
    .filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null && typeof (c as { path?: unknown }).path === 'string')
    .map((c) => ({
      path: c.path as string,
      filename: typeof c.filename === 'string' ? c.filename : '',
      expectationCount: typeof c.expectationCount === 'number' ? c.expectationCount : -1,
      origin: typeof c.origin === 'string' ? c.origin : '',
      lastUsed: typeof c.lastUsed === 'number' ? c.lastUsed : 0,
    }));
}

/** WASM module names from `GET /mockserver/wasm/modules`. */
export function readModules(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : undefined;
}

/** The text of an MCP tool call's first text content, parsed as JSON when it is JSON. */
export function toolResult(answer: unknown): { error: boolean; value: unknown } {
  const result = typeof answer === 'object' && answer !== null ? (answer as { result?: unknown; error?: unknown }) : {};
  if (result.error !== undefined) return { error: true, value: result.error };
  const r = result.result as { content?: unknown; isError?: unknown } | undefined;
  const content = Array.isArray(r?.content) ? r.content : [];
  const text = content.find((c): c is { type: string; text: string } => typeof c === 'object' && c !== null && (c as { type?: unknown }).type === 'text');
  let value: unknown = text?.text;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      // plain text
    }
  }
  return { error: r?.isError === true, value };
}
