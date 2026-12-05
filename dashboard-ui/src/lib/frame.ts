// The live feed's full-state frame and the rows the dashboard holds from it. The server pushes at most one frame a
// second, each with up to 100 rows per panel, newest first. Rows are reconciled by `key`: a row that was there keeps
// its object (so its DOM stays), only new or changed rows are new objects. While a panel is not following, rows the
// server's window has dropped stay, up to a bound.

/** One row of a panel. Every row has a `key`; the rest is the panel's shape, read by the views. */
export interface Row {
  key: string;
  [field: string]: unknown;
}

export const PANELS = ['logMessages', 'activeExpectations', 'recordedRequests', 'proxiedRequests'] as const;
export type Panel = (typeof PANELS)[number];

/** What a frame may carry. An absent array keeps the previous one. */
export interface Frame {
  logMessages?: Row[];
  activeExpectations?: Row[];
  recordedRequests?: Row[];
  proxiedRequests?: Row[];
  activeExpectationsTotal?: number;
  activeExpectationsIncludeLlm?: boolean;
  frameLimitReached?: boolean;
  logMessagesLimitReached?: boolean;
  /** the server's answer to a filter it could not read */
  error?: string;
}

/** Rows held per panel while it is not following. */
export const HELD_ROWS_LIMIT = 10_000;

function rows(value: unknown): Row[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(
    (row): row is Row => typeof row === 'object' && row !== null && typeof (row as Row).key === 'string',
  );
}

/** A frame from the socket's text; undefined when it is not JSON or not an object. Rows without a key are dropped. */
export function parseFrame(text: string): Frame | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const frame: Frame = {};
  for (const panel of PANELS) {
    const list = rows(source[panel]);
    if (list !== undefined) frame[panel] = list;
  }
  if (typeof source.activeExpectationsTotal === 'number') frame.activeExpectationsTotal = source.activeExpectationsTotal;
  for (const flag of ['activeExpectationsIncludeLlm', 'frameLimitReached', 'logMessagesLimitReached'] as const) {
    if (typeof source[flag] === 'boolean') frame[flag] = source[flag];
  }
  if (typeof source.error === 'string') frame.error = source.error;
  return frame;
}

/** Structural equality of two JSON values. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    if (!Object.hasOwn(b, k) || !same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

export interface ReconcileOptions {
  /** keep rows the frame no longer has (the panel is not following) */
  hold: boolean;
  /** the most rows kept */
  limit?: number;
}

/**
 * The panel's rows after a frame: the frame's rows, newest first, each the previous object when its key and content
 * are unchanged; when holding, then the previous rows the frame dropped, oldest last, up to the limit.
 */
export function reconcile(previous: readonly Row[], incoming: readonly Row[], options: ReconcileOptions): Row[] {
  const limit = options.limit ?? HELD_ROWS_LIMIT;
  const before = new Map<string, Row>();
  for (const row of previous) before.set(row.key, row);
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const row of incoming) {
    if (seen.has(row.key)) continue;
    seen.add(row.key);
    const old = before.get(row.key);
    out.push(old !== undefined && same(old, row) ? old : row);
    if (out.length >= limit) return out;
  }
  if (options.hold) {
    for (const row of previous) {
      if (out.length >= limit) break;
      if (!seen.has(row.key)) out.push(row);
    }
  }
  return out;
}

/** True when the two lists hold the same objects in the same order: nothing to render. */
export function unchanged(a: readonly Row[], b: readonly Row[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** What a feed holds: the newest rows of each panel and the flags. */
export interface FeedState {
  logMessages: readonly Row[];
  activeExpectations: readonly Row[];
  recordedRequests: readonly Row[];
  proxiedRequests: readonly Row[];
  activeExpectationsTotal: number;
  activeExpectationsIncludeLlm: boolean;
  frameLimitReached: boolean;
  logMessagesLimitReached: boolean;
  error: string | undefined;
  /** frames applied so far */
  frames: number;
}

export const EMPTY_FEED: FeedState = {
  logMessages: [],
  activeExpectations: [],
  recordedRequests: [],
  proxiedRequests: [],
  activeExpectationsTotal: 0,
  activeExpectationsIncludeLlm: false,
  frameLimitReached: false,
  logMessagesLimitReached: false,
  error: undefined,
  frames: 0,
};

const NO_ROWS: readonly Row[] = [];

/**
 * The next state after `frame`. A frame is the whole state: the server leaves an empty list, a zero total and a false
 * flag out, so whatever a frame does not carry is empty, zero or false.
 */
export function applyFrame(state: FeedState, frame: Frame): FeedState {
  return {
    logMessages: frame.logMessages ?? NO_ROWS,
    activeExpectations: frame.activeExpectations ?? NO_ROWS,
    recordedRequests: frame.recordedRequests ?? NO_ROWS,
    proxiedRequests: frame.proxiedRequests ?? NO_ROWS,
    activeExpectationsTotal: frame.activeExpectationsTotal ?? 0,
    activeExpectationsIncludeLlm: frame.activeExpectationsIncludeLlm ?? false,
    frameLimitReached: frame.frameLimitReached ?? false,
    logMessagesLimitReached: frame.logMessagesLimitReached ?? false,
    error: frame.error,
    frames: state.frames + 1,
  };
}

