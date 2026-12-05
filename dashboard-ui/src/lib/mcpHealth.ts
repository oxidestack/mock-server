// MCP server health from the live feed's traffic: every exchange whose request is a JSON-RPC call (an MCP client
// talking to a server the mock forwards to or answers for), grouped by server (host and path), with its error share,
// latency percentiles and slowest method. Latency is the `x-mockserver-response-time-ms` header, else the `timing`
// block's total. No server call: it is computed in the browser from rows the feed already holds.
import type { Row } from './frame.ts';

/** A call slower than this counts as slow. */
export const SLOW_MS = 5_000;

export interface McpCall {
  server: string;
  method: string;
  ms: number | undefined;
  error: boolean;
}

export interface McpServerHealth {
  server: string;
  calls: number;
  errors: number;
  errorPct: number;
  medianMs: number | undefined;
  p95Ms: number | undefined;
  maxMs: number | undefined;
  slowestMethod: string | undefined;
  slow: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function headerOf(message: Record<string, unknown>, name: string): string | undefined {
  const headers = message.headers;
  if (isRecord(headers)) {
    for (const [key, values] of Object.entries(headers)) if (key.toLowerCase() === name && Array.isArray(values) && typeof values[0] === 'string') return values[0];
  } else if (Array.isArray(headers)) {
    for (const h of headers) if (isRecord(h) && String(h.name).toLowerCase() === name && Array.isArray(h.values) && typeof h.values[0] === 'string') return h.values[0];
  }
  return undefined;
}

/** A body as the feed renders it (a JSON value, `{type, json|string}`, or text), parsed into JSON when it is JSON. */
export function bodyJson(body: unknown): unknown {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      return undefined;
    }
  }
  if (isRecord(body) && typeof body.type === 'string') {
    if ('json' in body) return typeof body.json === 'string' ? bodyJson(body.json) : body.json;
    if (typeof body.string === 'string') return bodyJson(body.string);
    return undefined;
  }
  return body;
}

/** The JSON-RPC method of a request body, or of the first call of a batch. */
function rpcMethod(body: unknown): string | undefined {
  const value = Array.isArray(body) ? body[0] : body;
  return isRecord(value) && value.jsonrpc === '2.0' && typeof value.method === 'string' ? value.method : undefined;
}

/** Whether a JSON-RPC answer reports a failure: an `error`, or a tool result marked `isError`. */
function rpcFailed(body: unknown): boolean {
  const values = Array.isArray(body) ? body : [body];
  return values.some((v) => isRecord(v) && (isRecord(v.error) || (isRecord(v.result) && v.result.isError === true)));
}

/** The MCP call a feed row records, or undefined for any other row (or one without its answer yet). */
export function mcpCall(row: Row): McpCall | undefined {
  const value = isRecord(row.value) ? row.value : undefined;
  const request = isRecord(value?.httpRequest) ? value.httpRequest : undefined;
  const response = isRecord(value?.httpResponse) ? value.httpResponse : undefined;
  if (request === undefined || response === undefined) return undefined;
  const method = rpcMethod(bodyJson(request.body));
  if (method === undefined) return undefined;
  const header = headerOf(response, 'x-mockserver-response-time-ms');
  const timing = isRecord(response.timing) ? response.timing.totalTimeInMillis : undefined;
  const ms = header !== undefined && Number.isFinite(Number(header)) ? Number(header) : typeof timing === 'number' ? timing : undefined;
  const status = typeof response.statusCode === 'number' ? response.statusCode : 200;
  const host = headerOf(request, 'host') ?? '';
  return { server: `${host}${typeof request.path === 'string' ? request.path : ''}`, method, ms, error: status >= 400 || rpcFailed(bodyJson(response.body)) };
}

/** The `q`-quantile (0-1) of ascending `sorted`, nearest rank. */
function quantile(sorted: readonly number[], q: number): number | undefined {
  if (sorted.length === 0) return undefined;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

/**
 * One line per MCP server from the given rows, worst first (error share, then p95). A call seen in two panels
 * (received and forwarded, the same correlation id) counts once.
 */
export function mcpHealth(rows: readonly Row[]): McpServerHealth[] {
  const seen = new Set<string>();
  const byServer = new Map<string, McpCall[]>();
  for (const row of rows) {
    const call = mcpCall(row);
    if (call === undefined) continue;
    const id = typeof row.correlationId === 'string' ? row.correlationId : row.key;
    if (seen.has(id)) continue;
    seen.add(id);
    const list = byServer.get(call.server) ?? [];
    list.push(call);
    byServer.set(call.server, list);
  }
  const out: McpServerHealth[] = [];
  for (const [server, calls] of byServer) {
    const times = calls.map((c) => c.ms).filter((m) => m !== undefined).sort((a, b) => a - b);
    const errors = calls.filter((c) => c.error).length;
    let slowest: McpCall | undefined;
    for (const c of calls) if (c.ms !== undefined && (slowest?.ms === undefined || c.ms > slowest.ms)) slowest = c;
    const maxMs = times.at(-1);
    out.push({
      server,
      calls: calls.length,
      errors,
      errorPct: (errors / calls.length) * 100,
      medianMs: quantile(times, 0.5),
      p95Ms: quantile(times, 0.95),
      maxMs,
      slowestMethod: slowest?.method,
      slow: (quantile(times, 0.95) ?? 0) >= SLOW_MS,
    });
  }
  return out.sort((a, b) => b.errorPct - a.errorPct || (b.p95Ms ?? 0) - (a.p95Ms ?? 0));
}
