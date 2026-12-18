// Which server a dashboard talks to. By default the one that served the page, under the page's own path prefix (the
// part before `/mockserver/dashboard`); the page URL's `host`, `port`, `secure` and `basePath` can name another, each
// validated on its own: an invalid value falls back to the page's, field by field, and is reported.

export interface Target {
  /** a host name, an IPv4 address or a bracketed IPv6 address */
  host: string;
  port: number;
  secure: boolean;
  /** `''` or `/a/b`: no trailing slash */
  basePath: string;
}

export type TargetField = 'host' | 'port' | 'secure' | 'basePath';

const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/** A host name or IPv4 address, or an IPv6 address in brackets; never a URL. */
export function validHost(value: string): boolean {
  if (value.startsWith('[') && value.endsWith(']')) return /^[0-9A-Fa-f:.]+(%[A-Za-z0-9._~-]+)?$/.test(value.slice(1, -1)) && value.includes(':');
  if (value.length === 0 || value.length > 253) return false;
  return value.split('.').every((label) => LABEL.test(label));
}

export function readPort(value: string): number | undefined {
  if (!/^\d{1,5}$/.test(value)) return undefined;
  const port = Number(value);
  return port >= 1 && port <= 65535 ? port : undefined;
}

/** `''`, or a path of plain segments starting with `/`, normalised without a trailing slash. */
export function readBasePath(value: string): string | undefined {
  if (value === '' || value === '/') return '';
  if (!value.startsWith('/') || !/^[A-Za-z0-9._~\-/%]+$/.test(value)) return undefined;
  const segments = value.split('/').slice(1);
  if (segments.some((segment) => segment === '.' || segment === '..')) return undefined;
  if (/%(?![0-9A-Fa-f]{2})/.test(value)) return undefined;
  return value.replace(/\/+$/, '');
}

export function readSecure(value: string): boolean | undefined {
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

export interface PageLocation {
  protocol: string;
  hostname: string;
  port: string;
  pathname: string;
}

/** The server that served the page. */
export function pageTarget(page: PageLocation): Target {
  const secure = page.protocol === 'https:';
  const at = page.pathname.lastIndexOf('/mockserver/dashboard');
  const host = page.hostname.includes(':') && !page.hostname.startsWith('[') ? `[${page.hostname}]` : page.hostname;
  return {
    host,
    port: page.port === '' ? (secure ? 443 : 80) : Number(page.port),
    secure,
    basePath: at < 0 ? '' : page.pathname.slice(0, at).replace(/\/+$/, ''),
  };
}

export interface UrlTarget {
  target: Target;
  /** the query's fields that were invalid and ignored */
  invalid: TargetField[];
  /** the query names a host other than the page's: the user's data goes elsewhere */
  foreign: boolean;
  /** the query names any of the four */
  fromQuery: boolean;
  /** at least one field the query names was valid: the link does name a server */
  named: boolean;
}

/** The target the page URL names. */
export function urlTarget(search: string, page: PageLocation): UrlTarget {
  const own = pageTarget(page);
  const query = new URLSearchParams(search);
  const invalid: TargetField[] = [];
  const target = { ...own };
  const take = <T>(field: TargetField, read: (value: string) => T | undefined, apply: (value: T) => void) => {
    const raw = query.get(field);
    if (raw === null) return;
    const value = read(raw.trim());
    if (value === undefined) invalid.push(field);
    else apply(value);
  };
  take('host', (v) => (validHost(v) ? v : undefined), (v) => (target.host = v));
  take('port', readPort, (v) => (target.port = v));
  take('secure', readSecure, (v) => (target.secure = v));
  take('basePath', readBasePath, (v) => (target.basePath = v));
  const fromQuery = ['host', 'port', 'secure', 'basePath'].some((field) => query.has(field));
  const present = ['host', 'port', 'secure', 'basePath'].filter((field) => query.has(field)).length;
  return { target, invalid, named: present > invalid.length, foreign: target.host.toLowerCase() !== own.host.toLowerCase(), fromQuery };
}

/** `http://host:port/base/` */
export function baseUrl(target: Target): string {
  return `${target.secure ? 'https' : 'http'}://${target.host}:${target.port}${target.basePath}/`;
}

/** `host:port/base`, for chips and tooltips. */
export function describeTarget(target: Target): string {
  return `${target.host}:${target.port}${target.basePath}`;
}

export function sameTarget(a: Target | undefined, b: Target | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.host.toLowerCase() === b.host.toLowerCase() && a.port === b.port && a.secure === b.secure && a.basePath === b.basePath;
}

/** A target from stored JSON, or undefined when any field is missing or invalid. */
export function readTarget(value: unknown): Target | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw.host !== 'string' || !validHost(raw.host)) return undefined;
  if (typeof raw.port !== 'number' || readPort(String(raw.port)) === undefined) return undefined;
  if (typeof raw.secure !== 'boolean') return undefined;
  const basePath = typeof raw.basePath === 'string' ? readBasePath(raw.basePath) : '';
  if (basePath === undefined) return undefined;
  return { host: raw.host, port: raw.port, secure: raw.secure, basePath };
}

export type ProbeOutcome =
  | { ok: true }
  | { ok: false; reason: 'mixed-content' | 'auth' | 'not-mockserver' | 'unreachable' | 'timeout'; status?: number };

/** Why a probe of `target` from a page at `pageProtocol` would fail before it is sent, if it would. */
export function blockedBeforeSending(target: Target, pageProtocol: string): ProbeOutcome | undefined {
  return pageProtocol === 'https:' && !target.secure ? { ok: false, reason: 'mixed-content' } : undefined;
}

/** What `PUT /mockserver/status`'s answer says: a MockServer answers 200 with `{"ports": [...]}`. */
export function readProbeAnswer(status: number, body: string): ProbeOutcome {
  if (status === 401 || status === 403) return { ok: false, reason: 'auth', status };
  if (status !== 200) return { ok: false, reason: 'not-mockserver', status };
  try {
    const parsed = JSON.parse(body) as { ports?: unknown };
    if (Array.isArray(parsed.ports)) return { ok: true };
  } catch {
    // not JSON
  }
  return { ok: false, reason: 'not-mockserver', status };
}
