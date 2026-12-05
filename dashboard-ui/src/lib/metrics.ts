// The Metrics view's model: one reading of `GET /mockserver/metrics` turned into the figures the view shows, and the
// short history of readings its charts draw. Counters only grow while a server runs, so a rate is the growth between
// two readings over the time between them; a fall means the server restarted, and the history starts again.
import { counter, gauge, type Sample } from './prometheus.ts';

/** One cumulative histogram bucket: requests that took at most `le` seconds. */
export interface Bucket {
  le: number;
  count: number;
}

export interface Capacity {
  /** a message key suffix: `eventLogBytes`, `eventLogEntries`, `inFlightBytes`, `ring`, `expectationBytes` */
  id: string;
  used: number;
  /** the cap; 0 or undefined means none */
  limit: number | undefined;
  bytes: boolean;
}

export interface Reading {
  /** epoch milliseconds the reading was taken at */
  at: number;
  version: string | undefined;
  received: number;
  matched: number;
  notMatched: number;
  forwarded: number;
  buckets: Bucket[];
  /** active service-chaos rules by fault type */
  serviceChaos: Readonly<Record<string, number>>;
  /** faults injected by fault type, when the server counts them */
  chaosInjected: Readonly<Record<string, number>>;
  autoHalts: number;
  llmBudgetTrips: number;
  llmChaos: number;
  /** active expectations by their action (`response`, `forward`, `error`, …), only those with one */
  actions: Readonly<Record<string, number>>;
  /** MCP tool calls by tool, when the server counts them */
  mcpCalls: Readonly<Record<string, number>>;
  /** async messages by channel or direction, when the server counts them */
  asyncMessages: Readonly<Record<string, number>>;
  capacity: Capacity[];
  acceptBacklog: number | undefined;
  activeConnections: number | undefined;
  /** the server process: resident memory, CPU seconds, threads, open files */
  process: Readonly<Record<'memory' | 'cpuSeconds' | 'threads' | 'openFds' | 'maxFds' | 'startedAt', number | undefined>>;
}

function sum(samples: readonly Sample[]): number {
  return samples.reduce((total, s) => total + s.value, 0);
}

function byLabel(samples: readonly Sample[], label: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of samples) {
    const key = s.labels[label] ?? '';
    out[key] = (out[key] ?? 0) + s.value;
  }
  return out;
}

/** A total from the counter's `_total` series, else the older `_count` gauge MockServer keeps beside it. */
function total(samples: readonly Sample[], name: string, legacy: string): number {
  const series = counter(samples, name);
  return series.length > 0 ? sum(series) : (gauge(samples, legacy) ?? 0);
}

const ACTION = /^(.+)_actions_count$/;

export function readMetrics(samples: readonly Sample[], at: number): Reading {
  const buckets = samples
    .filter((s) => s.name === 'mock_server_request_duration_seconds_bucket' && s.labels.le !== undefined)
    .map((s) => ({ le: s.labels.le === '+Inf' ? Infinity : Number(s.labels.le), count: s.value }))
    .filter((b) => !Number.isNaN(b.le))
    .sort((a, b) => a.le - b.le);
  const actions: Record<string, number> = {};
  for (const s of samples) {
    const match = ACTION.exec(s.name);
    if (match !== null && s.value > 0) actions[match[1]!] = (actions[match[1]!] ?? 0) + s.value;
  }
  const chaosInjected = byLabel(
    samples.filter((s) => /^mock_server_(service_)?chaos_injected(_total)?$/.test(s.name)),
    'fault_type',
  );
  const capacity: Capacity[] = [
    { id: 'eventLogBytes', used: 'mock_server_event_log_retained_bytes', limit: 'mock_server_event_log_max_retained_bytes', bytes: true },
    { id: 'eventLogEntries', used: 'mock_server_event_log_retained_entries', limit: 'mock_server_event_log_max_retained_entries', bytes: false },
    { id: 'inFlightBytes', used: 'mock_server_event_log_in_flight_bytes', limit: 'mock_server_event_log_max_in_flight_bytes', bytes: true },
    { id: 'ring', used: 'mock_server_event_log_ring_occupancy', limit: 'mock_server_event_log_ring_capacity', bytes: false },
    { id: 'expectationBytes', used: 'mock_server_expectations_bytes', limit: 'mock_server_max_expectations_bytes', bytes: true },
  ].flatMap(({ id, used, limit, bytes }) => {
    const value = gauge(samples, used);
    return value === undefined ? [] : [{ id, used: value, limit: gauge(samples, limit), bytes }];
  });
  const build = samples.find((s) => s.name === 'mock_server_build_info');
  return {
    at,
    version: build?.labels.version,
    received: total(samples, 'mock_server_requests_received', 'requests_received_count'),
    matched:
      total(samples, 'mock_server_response_expectations_matched', 'response_expectations_matched_count') +
      total(samples, 'mock_server_forward_expectations_matched', 'forward_expectations_matched_count'),
    notMatched: total(samples, 'mock_server_expectations_not_matched', 'expectations_not_matched_count'),
    forwarded: total(samples, 'mock_server_forward_expectations_matched', 'forward_expectations_matched_count'),
    buckets,
    serviceChaos: byLabel(
      samples.filter((s) => s.name === 'mock_server_active_service_chaos'),
      'fault_type',
    ),
    chaosInjected,
    autoHalts: sum(counter(samples, 'mock_server_chaos_auto_halt')),
    llmBudgetTrips: sum(counter(samples, 'mock_server_llm_cost_budget_tripped')),
    llmChaos: total(samples, 'mock_server_llm_chaos_injected', 'llm_chaos_injected_count'),
    actions,
    mcpCalls: byLabel(
      samples.filter((s) => /^mock_server_mcp_tool_calls(_total)?$/.test(s.name)),
      'tool',
    ),
    asyncMessages: byLabel(
      samples.filter((s) => /^mock_server_async(api)?_messages(_total)?$/.test(s.name)),
      'channel',
    ),
    capacity,
    acceptBacklog: gauge(samples, 'mock_server_accept_queue_backlog_configured'),
    activeConnections: gauge(samples, 'mock_server_inbound_connections_open') ?? gauge(samples, 'mock_server_active_connections'),
    process: {
      memory: gauge(samples, 'process_resident_memory_bytes'),
      cpuSeconds: gauge(samples, 'process_cpu_seconds_total'),
      threads: gauge(samples, 'process_threads'),
      openFds: gauge(samples, 'process_open_fds'),
      maxFds: gauge(samples, 'process_max_fds'),
      startedAt: gauge(samples, 'process_start_time_seconds'),
    },
  };
}

/**
 * The `q` quantile (0..1) in seconds, estimated from cumulative buckets as Prometheus' `histogram_quantile` does:
 * linear inside the bucket the rank falls in, the lower edge of the first bucket being 0. Undefined without requests;
 * a rank in the `+Inf` bucket answers the highest finite bound.
 */
export function quantile(buckets: readonly Bucket[], q: number): number | undefined {
  const all = buckets.at(-1);
  if (all === undefined || all.count <= 0) return undefined;
  const rank = q * all.count;
  let lower = 0;
  let below = 0;
  for (const bucket of buckets) {
    if (bucket.count >= rank) {
      if (bucket.le === Infinity) return lower;
      const inside = bucket.count - below;
      return inside <= 0 ? bucket.le : lower + ((bucket.le - lower) * (rank - below)) / inside;
    }
    lower = bucket.le;
    below = bucket.count;
  }
  return lower;
}

/** The buckets of the requests between two readings: per-bound growth. */
export function bucketDelta(previous: readonly Bucket[], current: readonly Bucket[]): Bucket[] {
  return current.map((b) => ({ le: b.le, count: Math.max(0, b.count - (previous.find((p) => p.le === b.le)?.count ?? 0)) }));
}

/** True when `current` cannot follow `previous` on one process: a counter fell. */
export function restarted(previous: Reading, current: Reading): boolean {
  return current.received < previous.received || current.notMatched < previous.notMatched;
}

export const HISTORY = 60;

/** The history with `reading` appended, at most HISTORY long, started again after a restart. */
export function remember(history: readonly Reading[], reading: Reading): Reading[] {
  const last = history.at(-1);
  if (last !== undefined && restarted(last, reading)) return [reading];
  const next = [...history, reading];
  return next.length > HISTORY ? next.slice(next.length - HISTORY) : next;
}

export interface Point {
  at: number;
  value: number;
}

/** Requests per second between consecutive readings. */
export function throughput(history: readonly Reading[]): Point[] {
  const points: Point[] = [];
  for (let i = 1; i < history.length; i++) {
    const a = history[i - 1]!;
    const b = history[i]!;
    const seconds = (b.at - a.at) / 1000;
    if (seconds > 0) points.push({ at: b.at, value: (b.received - a.received) / seconds });
  }
  return points;
}

/** Requests received between consecutive readings. */
export function activity(history: readonly Reading[], pick: (r: Reading) => number = (r) => r.received): Point[] {
  const points: Point[] = [];
  for (let i = 1; i < history.length; i++) points.push({ at: history[i]!.at, value: Math.max(0, pick(history[i]!) - pick(history[i - 1]!)) });
  return points;
}

/** The p95 latency in milliseconds of the requests between consecutive readings; none where there were none. */
export function p95Series(history: readonly Reading[]): Point[] {
  const points: Point[] = [];
  for (let i = 1; i < history.length; i++) {
    const value = quantile(bucketDelta(history[i - 1]!.buckets, history[i]!.buckets), 0.95);
    if (value !== undefined) points.push({ at: history[i]!.at, value: value * 1000 });
  }
  return points;
}

/** Used over limit, 0..1, or undefined when there is no limit. */
export function share(capacity: Capacity): number | undefined {
  if (capacity.limit === undefined || capacity.limit <= 0) return undefined;
  return Math.min(1, capacity.used / capacity.limit);
}

/** Bytes for a person: B, KiB, MiB, GiB, in the locale's digits. */
export function formatBytes(bytes: number, locale: string): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (Math.abs(value) >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value)} ${units[unit]}`;
}
