// Name and value lines of the Mocks editor's matcher fields, and the maps they stand for.
import { isRecord } from './storage.ts';

/** `{name: [values]}` or `[{name, values}]` as `Name: value` lines (one line per value). */
export function pairLines(value: unknown, separator: ': ' | '='): string {
  const lines: string[] = [];
  const add = (name: string, values: unknown) => {
    for (const v of Array.isArray(values) ? values : [values]) lines.push(`${name}${separator}${typeof v === 'string' ? v : JSON.stringify(v)}`);
  };
  if (isRecord(value)) for (const [name, values] of Object.entries(value)) add(name, values);
  else if (Array.isArray(value)) for (const item of value) if (isRecord(item) && typeof item.name === 'string') add(item.name, item.values ?? item.value);
  return lines.join('\n');
}

export interface ParsedLines {
  value: Record<string, unknown[]> | undefined;
  /** 1-based numbers of the lines that have no separator */
  ignored: number[];
}

/** `Name: value` (or `name=value`) lines into the map form; a value that is JSON (an object) stays a matcher object. */
export function parseLines(text: string, separator: ':' | '='): ParsedLines {
  const out: Record<string, unknown[]> = {};
  const ignored: number[] = [];
  text.split('\n').forEach((raw, index) => {
    const line = raw.trim();
    if (line === '') return;
    const at = line.indexOf(separator);
    if (at <= 0) {
      ignored.push(index + 1);
      return;
    }
    const name = line.slice(0, at).trim();
    const rest = line.slice(at + 1).trim();
    let value: unknown = rest;
    if (rest.startsWith('{')) {
      try {
        value = JSON.parse(rest);
      } catch {
        value = rest;
      }
    }
    (out[name] ??= []).push(value);
  });
  return { value: Object.keys(out).length === 0 ? undefined : out, ignored };
}
