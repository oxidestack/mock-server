// The control-plane audit trail (`GET /mockserver/audit`): entries read defensively, newest first, and the search
// that matches any of their columns.

export interface AuditEntry {
  epochTimeMs: number;
  method: string;
  operation: string;
  outcome: string;
  path: string;
  principal: string;
  principalSource: string;
  sourceAddress: string;
  summary: string;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The entries of an audit answer, newest first; undefined when it is not a list. */
export function readAudit(value: unknown): AuditEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: AuditEntry[] = [];
  for (const v of value) {
    if (typeof v !== 'object' || v === null) continue;
    const o = v as Record<string, unknown>;
    out.push({
      epochTimeMs: typeof o.epochTimeMs === 'number' ? o.epochTimeMs : 0,
      method: text(o.method),
      operation: text(o.operation),
      outcome: text(o.outcome),
      path: text(o.path),
      principal: text(o.principal),
      principalSource: text(o.principalSource),
      sourceAddress: text(o.sourceAddress),
      summary: text(o.summary),
    });
  }
  return out.sort((a, b) => b.epochTimeMs - a.epochTimeMs);
}

/** Whether every word of `query` appears, case folded, in one column or another of `entry`. */
export function matchesAudit(entry: AuditEntry, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w !== '');
  if (words.length === 0) return true;
  const hay = [entry.method, entry.operation, entry.outcome, entry.path, entry.principal, entry.principalSource, entry.sourceAddress, entry.summary]
    .join('\n')
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Whether the server refused the call (anything but an authorised outcome). */
export const isDenied = (entry: AuditEntry): boolean => entry.outcome !== '' && entry.outcome !== 'AUTHORIZED';
