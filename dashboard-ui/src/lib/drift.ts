// The drift records `GET /mockserver/drift` answers with: where a forwarded response differed from a stub that matches
// the same request. Each names the stub's expectation, what differed (status, a header, a schema field, the response
// time), the stub's value and the upstream's, and a confidence; a semantic severity when the server's analysis gave one.

export const DRIFT_TYPES = [
  'STATUS',
  'HEADER_ADDED',
  'HEADER_REMOVED',
  'HEADER_CHANGED',
  'SCHEMA_FIELD_ADDED',
  'SCHEMA_FIELD_REMOVED',
  'SCHEMA_TYPE_CHANGED',
  'PERFORMANCE',
] as const;
export type DriftType = (typeof DRIFT_TYPES)[number];

export const SEVERITIES = ['BREAKING', 'WARNING', 'INFORMATIONAL'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Drift {
  expectationId: string;
  /** One of DRIFT_TYPES, or a type this dashboard does not know yet, shown as the server names it. */
  type: string;
  field: string;
  expected: string | undefined;
  actual: string | undefined;
  /** 0 to 1 */
  confidence: number;
  epochTimeMs: number;
  severity: Severity;
  /** The server's semantic analysis set the severity; otherwise it follows from the type. */
  semantic: boolean;
  explanation: string | undefined;
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/**
 * The severity of a record without a semantic one, as the server ranks it for alerts: a changed status, a removed field
 * or a changed field type breaks clients; an added field or header is informational; the rest is a warning.
 */
export function structuralSeverity(type: string): Severity {
  if (type === 'STATUS' || type === 'SCHEMA_FIELD_REMOVED' || type === 'SCHEMA_TYPE_CHANGED') return 'BREAKING';
  if (type === 'SCHEMA_FIELD_ADDED' || type === 'HEADER_ADDED') return 'INFORMATIONAL';
  return 'WARNING';
}

function readDrift(value: unknown): Drift | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const o = value as Record<string, unknown>;
  const expectationId = text(o.expectationId);
  const type = text(o.driftType);
  if (expectationId === undefined || type === undefined) return undefined;
  const semantic = (SEVERITIES as readonly string[]).includes(o.semanticSeverity as string);
  return {
    expectationId,
    type,
    field: text(o.field) ?? '',
    expected: text(o.expectedValue),
    actual: text(o.actualValue),
    confidence: typeof o.confidence === 'number' ? o.confidence : 0,
    epochTimeMs: typeof o.epochTimeMs === 'number' ? o.epochTimeMs : 0,
    severity: semantic ? (o.semanticSeverity as Severity) : structuralSeverity(type),
    semantic,
    explanation: text(o.semanticExplanation),
  };
}

/** The records of an answer (`{count, drifts}`), skipping malformed ones; undefined for anything else. */
export function readDrifts(value: unknown): Drift[] | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const list = (value as { drifts?: unknown }).drifts;
  if (!Array.isArray(list)) return undefined;
  return list.map(readDrift).filter((d): d is Drift => d !== undefined);
}

/** `drift?limit=50`, or the records of one expectation (the server answers those oldest first). */
export function driftPath(expectationId: string): string {
  const id = expectationId.trim();
  return id === '' ? 'drift?limit=50' : `drift?expectationId=${encodeURIComponent(id)}`;
}

/** The known type, for its label; undefined for one this dashboard does not know. */
export function knownType(type: string): DriftType | undefined {
  return (DRIFT_TYPES as readonly string[]).includes(type) ? (type as DriftType) : undefined;
}
