// The Library's pure parts: which export formats each scope offers (as the server answers them), the file a download
// is saved as, the cassette registry and WASM module lists read defensively.

import { type RestLanguage } from './codegen.ts';
import { isRecord } from './storage.ts';
import { verifyJava, verifyProgram } from './verification.ts';

export const SCOPES = ['active_expectations', 'recorded_expectations', 'requests', 'request_responses', 'logs'] as const;
export type Scope = (typeof SCOPES)[number];

const CODE = ['java', 'javascript', 'python', 'go', 'csharp', 'ruby', 'rust', 'php'] as const;
const DOCS = ['har', 'openapi', 'postman', 'bruno'] as const;

/** Languages the verification code is written in: the Java client, and a program over the REST API for six more. */
export const VERIFY_LANGUAGES = ['java', 'node', 'python', 'go', 'csharp', 'ruby', 'rust'] as const;
export type VerifyLanguage = (typeof VERIFY_LANGUAGES)[number];
const VERIFY = VERIFY_LANGUAGES.map((l) => `verify_${l}`);

/**
 * The formats `PUT /mockserver/retrieve` writes for each scope, JSON first; for the two scopes of received requests,
 * the dashboard adds code that verifies them (`verify_<language>`), written here from the JSON.
 */
export const FORMATS: Readonly<Record<Scope, readonly string[]>> = {
  active_expectations: ['json', ...CODE, ...DOCS],
  recorded_expectations: ['json', ...CODE, 'log_entries', ...DOCS],
  requests: ['json', 'java', 'log_entries', 'curl', ...DOCS, ...VERIFY],
  request_responses: ['json', 'log_entries', 'curl', ...DOCS, ...VERIFY],
  logs: ['log_entries'],
};

/** The language of a verification-code format, or undefined for any other format. */
export function verifyLanguage(format: string): VerifyLanguage | undefined {
  const language = format.startsWith('verify_') ? format.slice('verify_'.length) : '';
  return (VERIFY_LANGUAGES as readonly string[]).includes(language) ? (language as VerifyLanguage) : undefined;
}

const VERIFY_EXTENSIONS: Readonly<Record<VerifyLanguage, string>> = { java: 'java', node: 'js', python: 'py', go: 'go', csharp: 'cs', ruby: 'rb', rust: 'rs' };

/** The verification request a retrieved list of requests (or request-response pairs) becomes: `verify` for one, `verifySequence` for several, in order. */
export function verificationOf(retrieved: unknown): { endpoint: 'verify' | 'verifySequence'; body: Record<string, unknown> } | undefined {
  if (!Array.isArray(retrieved)) return undefined;
  const requests = retrieved
    .map((entry) => (isRecord(entry) && isRecord(entry.httpRequest) ? entry.httpRequest : entry))
    .filter(isRecord)
    .map((request) => {
      const kept: Record<string, unknown> = {};
      for (const field of ['method', 'path', 'queryStringParameters', 'body']) if (request[field] !== undefined) kept[field] = request[field];
      return kept;
    })
    .filter((request) => Object.keys(request).length > 0);
  if (requests.length === 0) return undefined;
  if (requests.length === 1) return { endpoint: 'verify', body: { httpRequest: requests[0], times: { atLeast: 1 } } };
  return { endpoint: 'verifySequence', body: { httpRequests: requests } };
}

/** The code in `language` that verifies the retrieved requests against the server at `origin` (`http://host:port`, plus any base path). */
export function verificationCode(language: VerifyLanguage, retrieved: unknown, origin: string): string | undefined {
  const verification = verificationOf(retrieved);
  if (verification === undefined) return undefined;
  if (language === 'java') {
    const url = new URL(origin);
    return verifyJava(verification.endpoint, verification.body, url.hostname, Number(url.port) || (url.protocol === 'https:' ? 443 : 80));
  }
  return verifyProgram(language as RestLanguage, verification.endpoint, verification.body, origin);
}

/** The scope's JSON, which the verification code is written from. */
export function sourcePath(scope: Scope): string {
  return exportPath(scope, 'json');
}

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
  const language = verifyLanguage(format);
  if (language !== undefined) return `${scope.replaceAll('_', '-')}-verification.${VERIFY_EXTENSIONS[language]}`;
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
