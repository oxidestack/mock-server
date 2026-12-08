// A panel's search: free words, `/regex/` and the operators `status:`, `method:`, `path:`, `host:`, `operation:`,
// `kind:`, `model:`. Each panel says which operators it can use; one it cannot is reported and ignored.

export const OPERATORS = ['status', 'method', 'path', 'host', 'operation', 'kind', 'model'] as const;
export type Operator = (typeof OPERATORS)[number];

export interface Search {
  words: string[];
  regex: RegExp | undefined;
  operators: Partial<Record<Operator, string>>;
  /** operators the panel cannot use */
  unsupported: Operator[];
  /** a `/regex/` that does not compile */
  badRegex: boolean;
}

export function parseSearch(text: string, supported: readonly Operator[]): Search {
  const search: Search = { words: [], regex: undefined, operators: {}, unsupported: [], badRegex: false };
  const trimmed = text.trim();
  const regex = /^\/(.+)\/([imsu]*)$/.exec(trimmed);
  if (regex !== null) {
    try {
      search.regex = new RegExp(regex[1]!, regex[2]!.includes('i') ? regex[2] : `${regex[2]}i`);
    } catch {
      search.badRegex = true;
    }
    return search;
  }
  for (const token of trimmed.split(/\s+/).filter((t) => t !== '')) {
    const at = token.indexOf(':');
    const name = at > 0 ? token.slice(0, at).toLowerCase() : '';
    if ((OPERATORS as readonly string[]).includes(name) && at < token.length - 1) {
      const operator = name as Operator;
      if (supported.includes(operator)) search.operators[operator] = token.slice(at + 1);
      else if (!search.unsupported.includes(operator)) search.unsupported.push(operator);
    } else search.words.push(token.toLowerCase());
  }
  return search;
}

export interface Facts {
  text: string;
  status?: number | undefined;
  method?: string;
  path?: string;
  host?: string;
  operation?: string | undefined;
  kind?: string;
  model?: string;
}

/** `status:4xx` and `status:404` both work; `path:` and `host:` match a part, `method:` the whole. */
export function matches(search: Search, facts: Facts): boolean {
  if (search.badRegex) return true;
  if (search.regex !== undefined) return search.regex.test(facts.text);
  const haystack = facts.text.toLowerCase();
  if (!search.words.every((word) => haystack.includes(word))) return false;
  const { status, method, path, host, operation, kind, model } = search.operators;
  if (status !== undefined) {
    const code = facts.status === undefined ? '' : String(facts.status);
    const wanted = status.toLowerCase();
    const ok = /^[1-9]xx$/.test(wanted) ? code.length === 3 && code[0] === wanted[0] : code === wanted;
    if (!ok) return false;
  }
  if (method !== undefined && (facts.method ?? '').toUpperCase() !== method.toUpperCase()) return false;
  if (path !== undefined && !(facts.path ?? '').toLowerCase().includes(path.toLowerCase())) return false;
  if (host !== undefined && !(facts.host ?? '').toLowerCase().includes(host.toLowerCase())) return false;
  if (operation !== undefined && !(facts.operation ?? '').toLowerCase().includes(operation.toLowerCase())) return false;
  if (kind !== undefined && (facts.kind ?? '').toLowerCase() !== kind.toLowerCase()) return false;
  if (model !== undefined && !(facts.model ?? '').toLowerCase().includes(model.toLowerCase())) return false;
  return true;
}
