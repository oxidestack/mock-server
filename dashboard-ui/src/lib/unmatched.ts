// Explain unmatched (`PUT /mockserver/explainUnmatched`): the latest requests no mock answered, each with the mocks
// ranked by how close they came and, asked for, a fix per close mock as an RFC 6902 patch of its request matcher; and
// the patch applied in the browser to the mock as the server holds it.
import { isRecord } from './storage.ts';

type Json = Record<string, unknown>;

export interface PatchOperation {
  op: 'test' | 'add' | 'remove' | 'replace';
  path: string;
  value?: unknown;
}

export interface SuggestedFix {
  patch: PatchOperation[];
  patchedFields: string[];
  unpatched: { field: string; reason: string }[];
  matchesAfterPatch: boolean;
}

export interface Closest {
  id: string;
  label: string;
  matches: boolean;
  differing: number;
  differences: [string, string][];
  remediation: Record<string, string>;
  fix: SuggestedFix | undefined;
}

export interface Unmatched {
  timestamp: string;
  method: string;
  path: string;
  closest: Closest[];
}

export interface UnmatchedAnswer {
  requests: Unmatched[];
  truncated: boolean;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

function readFix(value: unknown): SuggestedFix | undefined {
  if (!isRecord(value) || !Array.isArray(value.patch)) return undefined;
  return {
    patch: value.patch.filter(isRecord).map((o) => ({ op: o.op as PatchOperation['op'], path: str(o.path), ...(o.value === undefined ? {} : { value: o.value }) })),
    patchedFields: Array.isArray(value.patchedFields) ? value.patchedFields.filter((f): f is string => typeof f === 'string') : [],
    unpatched: Array.isArray(value.unpatchedFields) ? value.unpatchedFields.filter(isRecord).map((u) => ({ field: str(u.field), reason: str(u.reason) })) : [],
    matchesAfterPatch: value.matchesAfterPatch === true,
  };
}

/** The answer of `explainUnmatched`, or undefined when it is not one. */
export function readUnmatched(value: unknown): UnmatchedAnswer | undefined {
  if (!isRecord(value) || !Array.isArray(value.unmatchedRequests)) return undefined;
  return {
    truncated: value.truncated === true,
    requests: value.unmatchedRequests.filter(isRecord).map((r) => ({
      timestamp: str(r.timestamp),
      method: str(r.method),
      path: str(r.path),
      closest: (Array.isArray(r.closestExpectations) ? r.closestExpectations : []).filter(isRecord).map((c) => ({
        id: str(c.expectationId),
        label: `${str(c.expectationMethod)} ${str(c.expectationPath)}`.trim() || str(c.expectationId).slice(0, 8),
        matches: c.matches === true,
        differing: typeof c.differingFieldCount === 'number' ? c.differingFieldCount : 0,
        differences: isRecord(c.differences) ? Object.entries(c.differences).map(([field, lines]): [string, string] => [field, (Array.isArray(lines) ? lines.join('\n') : str(lines)).trim()]) : [],
        remediation: isRecord(c.remediation) ? Object.fromEntries(Object.entries(c.remediation).map(([k, v]) => [k, str(v)])) : {},
        fix: readFix(c.suggestedFix),
      })),
    })),
  };
}

function unescape(token: string): string {
  return token.replaceAll('~1', '/').replaceAll('~0', '~');
}

function walk(root: unknown, tokens: string[]): { parent: unknown; key: string } | undefined {
  let at = root;
  for (const token of tokens.slice(0, -1)) {
    if (Array.isArray(at)) at = at[Number(token)];
    else if (isRecord(at)) at = at[token];
    else return undefined;
  }
  return at === undefined || at === null ? undefined : { parent: at, key: tokens[tokens.length - 1] ?? '' };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * `document` with the operations applied (RFC 6902: test, add, remove, replace), a copy; or the operation that failed.
 * A failed `test` means the mock was edited since the fix was written.
 */
export function applyPatch(document: Json, patch: readonly PatchOperation[]): { value: Json; failed?: undefined } | { value?: undefined; failed: PatchOperation } {
  const copy = structuredClone(document);
  for (const operation of patch) {
    const tokens = operation.path.split('/').slice(1).map(unescape);
    const at = walk(copy, tokens);
    if (at === undefined || tokens.length === 0) return { failed: operation };
    const { parent, key } = at;
    if (Array.isArray(parent)) {
      const index = key === '-' ? parent.length : Number(key);
      if (!Number.isInteger(index) || index < 0 || index > parent.length) return { failed: operation };
      if (operation.op === 'test') {
        if (!same(parent[index], operation.value)) return { failed: operation };
      } else if (operation.op === 'add') parent.splice(index, 0, operation.value);
      else if (index >= parent.length) return { failed: operation };
      else if (operation.op === 'remove') parent.splice(index, 1);
      else parent[index] = operation.value;
    } else if (isRecord(parent)) {
      if (operation.op === 'test') {
        if (!same(parent[key], operation.value)) return { failed: operation };
      } else if (operation.op === 'add') parent[key] = operation.value;
      else if (!(key in parent)) return { failed: operation };
      else if (operation.op === 'remove') delete parent[key];
      else parent[key] = operation.value;
    } else return { failed: operation };
  }
  return { value: copy };
}

/** The operations worth showing: what changes, without the `test` guards that only make a stale patch fail. */
export function changes(patch: readonly PatchOperation[]): PatchOperation[] {
  return patch.filter((o) => o.op !== 'test');
}
