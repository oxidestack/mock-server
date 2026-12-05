// What a request hands to the views that start from one: the method and path a breakpoint matches
// (`#/breakpoints?method=&path=`), and the host chaos is injected for (`#/chaos?host=`), the port left out as the
// server's host registry leaves it out.

export interface CreateFrom {
  method: string;
  path: string;
  /** the request's Host, without its port; empty when it had none */
  host: string;
  /** the Breakpoints view's query, or undefined when the request has neither a method nor a path */
  breakpoint: URLSearchParams | undefined;
  /** the Chaos view's query, or undefined when the request names no host */
  chaos: URLSearchParams | undefined;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function hostHeader(request: Record<string, unknown>): string {
  const headers = request.headers;
  if (isRecord(headers)) {
    for (const [name, values] of Object.entries(headers)) if (name.toLowerCase() === 'host') return text(Array.isArray(values) ? values[0] : values);
  } else if (Array.isArray(headers)) {
    for (const item of headers) if (isRecord(item) && text(item.name).toLowerCase() === 'host' && Array.isArray(item.values)) return text(item.values[0]);
  }
  return '';
}

/** `example.com:8443` → `example.com`; `[::1]:80` → `::1`. */
export function hostWithoutPort(host: string): string {
  const trimmed = host.trim().toLowerCase();
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    return end > 1 ? trimmed.slice(1, end) : trimmed;
  }
  return trimmed.split(':')[0] ?? '';
}

export function createFromQueries(request: Record<string, unknown>): CreateFrom {
  const method = text(request.method).toUpperCase();
  const path = text(request.path);
  const host = hostWithoutPort(hostHeader(request));
  const breakpoint = method !== '' || path !== '' ? new URLSearchParams({ ...(method ? { method } : {}), ...(path ? { path } : {}) }) : undefined;
  const chaos = host !== '' ? new URLSearchParams({ host }) : undefined;
  return { method, path, host, breakpoint, chaos };
}
