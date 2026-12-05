// The gRPC view's model: the services the uploaded descriptors define (`PUT /mockserver/grpc/services`) and the health
// the server reports for them (`GET /mockserver/grpc/health`, a map of service to serving status, `_default` for the
// server as a whole).
import { isRecord } from './storage.ts';

export type MethodKind = 'unary' | 'server' | 'client' | 'bidi';

export interface GrpcMethod {
  name: string;
  inputType: string;
  outputType: string;
  kind: MethodKind;
}

export interface GrpcService {
  name: string;
  methods: GrpcMethod[];
}

/** UNKNOWN, SERVING, NOT_SERVING or SERVICE_UNKNOWN, as the server says it. */
export type Health = string;

export function kindOf(clientStreaming: boolean, serverStreaming: boolean): MethodKind {
  if (clientStreaming && serverStreaming) return 'bidi';
  if (clientStreaming) return 'client';
  if (serverStreaming) return 'server';
  return 'unary';
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** The services answer; undefined when it is not a list. Entries without a name are dropped. */
export function readServices(value: unknown): GrpcService[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((s): s is Record<string, unknown> => isRecord(s) && typeof s.name === 'string')
    .map((s) => ({
      name: text(s.name),
      methods: (Array.isArray(s.methods) ? s.methods : [])
        .filter((m): m is Record<string, unknown> => isRecord(m) && typeof m.name === 'string')
        .map((m) => ({ name: text(m.name), inputType: text(m.inputType), outputType: text(m.outputType), kind: kindOf(m.clientStreaming === true, m.serverStreaming === true) })),
    }));
}

export interface HealthMap {
  overall: Health | undefined;
  services: ReadonlyMap<string, Health>;
}

export function readHealth(value: unknown): HealthMap {
  const services = new Map<string, Health>();
  let overall: Health | undefined;
  if (isRecord(value)) {
    for (const [name, status] of Object.entries(value)) {
      if (typeof status !== 'string') continue;
      if (name === '_default') overall = status;
      else services.set(name, status);
    }
  }
  return { overall, services };
}

/** A service's health: its own when set, else the server's. */
export function healthOf(health: HealthMap, service: string): Health | undefined {
  return health.services.get(service) ?? health.overall;
}

/** The chip's tone for a status. */
export function tone(health: Health | undefined): 'ok' | 'bad' | 'unknown' {
  if (health === 'SERVING') return 'ok';
  if (health === 'NOT_SERVING' || health === 'SERVICE_UNKNOWN') return 'bad';
  return 'unknown';
}

export function methodCount(services: readonly GrpcService[]): number {
  return services.reduce((n, s) => n + s.methods.length, 0);
}
