// The dashboard's views and the navigation groups they sit in. The ids are a contract with bookmarks and links into
// MockServer's dashboard: the hash `#/<id>` opens the same view in ours.

export const VIEW_IDS = [
  'get-started',
  'composer',
  'scenarios',
  'grpc',
  'async',
  'dashboard',
  'traffic',
  'sessions',
  'metrics',
  'verification',
  'contract',
  'slo',
  'drift',
  'chaos',
  'performance',
  'optimise',
  'mcp-health',
  'breakpoints',
  'audit',
  'library',
  'cluster',
] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export const GROUP_IDS = ['mock', 'observe', 'verify', 'resilience', 'ai', 'inspect'] as const;
export type GroupId = (typeof GROUP_IDS)[number];

/** The six navigation groups in their order. A view may sit in two (Trace is under Observe and AI). */
export const GROUPS: Readonly<Record<GroupId, readonly ViewId[]>> = {
  mock: ['get-started', 'composer', 'scenarios', 'grpc', 'async'],
  observe: ['dashboard', 'traffic', 'sessions', 'metrics'],
  verify: ['verification', 'contract', 'slo', 'drift'],
  resilience: ['chaos', 'performance'],
  ai: ['optimise', 'mcp-health', 'sessions'],
  inspect: ['breakpoints', 'audit', 'library', 'cluster'],
};

/** Old ids that still open a view. */
const ALIASES: Readonly<Record<string, ViewId>> = { 'mcp-tools': 'composer' };

/** The first view a visitor sees. */
export const FIRST_VIEW: ViewId = 'get-started';

/** A view id, an alias of one, or undefined for anything else (an unknown or stale id is ignored). */
export function readView(value: string | null | undefined): ViewId | undefined {
  if (value === null || value === undefined) return undefined;
  if ((VIEW_IDS as readonly string[]).includes(value)) return value as ViewId;
  return Object.hasOwn(ALIASES, value) ? ALIASES[value] : undefined;
}

export interface Route {
  view: ViewId | undefined;
  /** The hash's query: view state worth sharing, `#/traffic?q=status:500`. */
  query: URLSearchParams;
}

/** `#/<view>[?query]`, as `location.hash` gives it. */
export function parseHash(hash: string): Route {
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  const path = body.startsWith('/') ? body.slice(1) : body;
  const at = path.indexOf('?');
  const id = at < 0 ? path : path.slice(0, at);
  let decoded: string | undefined;
  try {
    decoded = decodeURIComponent(id);
  } catch {
    decoded = undefined; // a malformed escape names no view
  }
  return { view: readView(decoded), query: new URLSearchParams(at < 0 ? '' : path.slice(at + 1)) };
}

/**
 * The page's own URL with `hash`: path and query kept. A bare `#…` would resolve against the page's `<base href>` and
 * drop the query (the target and language parameters), so links and history entries use this.
 */
export function pageUrlWith(hash: string, page: { pathname: string; search: string }): string {
  return `${page.pathname}${page.search}${hash}`;
}

export function hashFor(view: ViewId, query?: URLSearchParams): string {
  const rest = query?.toString() ?? '';
  return `#/${view}${rest === '' ? '' : `?${rest}`}`;
}

/** The view at start: the hash's, else the last one shown, else Get Started. */
export function startView(hash: string, stored: string | null): ViewId {
  return parseHash(hash).view ?? readView(stored) ?? FIRST_VIEW;
}

/** Every group that holds `view`: each is highlighted while the view is shown. */
export function groupsOf(view: ViewId): GroupId[] {
  return GROUP_IDS.filter((group) => GROUPS[group].includes(view));
}
