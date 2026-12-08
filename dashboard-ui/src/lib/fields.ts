// A small schema for the sub-forms of the Mocks editor (a body matcher's fields, a response action's panel): each field
// says its key and kind, and one reader and one writer turn a JSON object into editable state and back. The writer
// merges onto the object it was read from, so a field the schema does not name survives an edit.
import { parseLines, pairLines } from './lines.ts';
import { isRecord } from './storage.ts';

type Json = Record<string, unknown>;

export type FieldKind =
  /** one line of text */
  | 'text'
  /** several lines of text */
  | 'area'
  /** a body: text, or a body object that stays as it was unless it is edited */
  | 'body'
  | 'number'
  | 'bool'
  | 'select'
  /** a JSON value, edited as text */
  | 'json'
  /** `name=value` or `name: value` lines, written as a name to list-of-values map */
  | 'lines'
  /** comma separated words */
  | 'strs'
  /** comma separated whole numbers */
  | 'ints'
  /** a fixed delay in milliseconds */
  | 'delay'
  /** a nested object */
  | 'object'
  /** a list of objects, one row each */
  | 'list';

export interface FieldDef {
  key: string;
  kind: FieldKind;
  /** the message key of the label; `mocks.f.<key>` when absent */
  label?: string;
  options?: readonly string[];
  separator?: ':' | '=';
  required?: boolean;
  /** `object` and `list`: the fields of the object or of a row; a function picks them by the row's own values */
  fields?: readonly FieldDef[] | ((row: Json) => readonly FieldDef[]);
  /** `list`: the object a new row is read from */
  start?: Json;
  /** `bool`: shown ticked when the key is absent (the server's default) */
  initial?: boolean;
}

/** Editable values by field key: strings, booleans, nested states and rows (a row keeps the object it was read from). */
export type State = Record<string, unknown>;

function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

export function fieldsOf(def: FieldDef, row: Json): readonly FieldDef[] {
  return typeof def.fields === 'function' ? def.fields(row) : (def.fields ?? []);
}

function simpleDelay(value: unknown): number | undefined {
  if (!isRecord(value) || typeof value.timeUnit !== 'string' || typeof value.value !== 'number') return undefined;
  const unit: Record<string, number> = { MICROSECONDS: 0.001, MILLISECONDS: 1, SECONDS: 1000, MINUTES: 60_000, HOURS: 3_600_000, DAYS: 86_400_000 };
  const factor = unit[value.timeUnit];
  return factor === undefined ? undefined : value.value * factor;
}

function readOne(def: FieldDef, value: unknown): unknown {
  switch (def.kind) {
    case 'text':
    case 'area':
    case 'body':
    case 'select':
      return isRecord(value) || Array.isArray(value) ? JSON.stringify(value, null, 2) : str(value);
    case 'number':
      return str(value);
    case 'bool':
      return value === undefined ? (def.initial ?? false) : value === true;
    case 'json':
      return value === undefined ? '' : JSON.stringify(value, null, 2);
    case 'lines':
      return pairLines(value, def.separator === '=' ? '=' : ': ');
    case 'strs':
    case 'ints':
      return Array.isArray(value) ? value.map((v) => String(v)).join(', ') : '';
    case 'delay': {
      const ms = simpleDelay(value);
      return ms === undefined ? '' : String(ms);
    }
    case 'object':
      return readFields(fieldsOf(def, {}), isRecord(value) ? value : undefined);
    case 'list':
      return (Array.isArray(value) ? value : []).filter(isRecord).map((item) => ({ ...readFields(fieldsOf(def, item), item), _orig: item }));
  }
}

/** The state of `defs` read from `value`; a field the object lacks reads as empty. */
export function readFields(defs: readonly FieldDef[], value: Json | undefined): State {
  const out: State = {};
  for (const def of defs) out[def.key] = readOne(def, value?.[def.key]);
  return out;
}

/** A new row of a list field. */
export function newRow(def: FieldDef): State {
  const start = def.start ?? {};
  return { ...readFields(fieldsOf(def, start), start), _orig: {} };
}

/** The state of an empty object, for a new panel or row. */
export function emptyState(defs: readonly FieldDef[]): State {
  return readFields(defs, undefined);
}

function words(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter((w) => w !== '');
}

function writeOne(def: FieldDef, state: unknown, original: unknown): unknown {
  switch (def.kind) {
    case 'text':
    case 'area':
    case 'select':
      return typeof state === 'string' && state !== '' ? state : undefined;
    case 'body': {
      if (typeof state !== 'string' || state === '') return undefined;
      if (!isRecord(original)) return state;
      if (state === JSON.stringify(original, null, 2)) return original;
      try {
        const parsed: unknown = JSON.parse(state);
        return isRecord(parsed) ? parsed : state;
      } catch {
        return state;
      }
    }
    case 'number':
      return typeof state === 'string' && state.trim() !== '' && !Number.isNaN(Number(state)) ? Number(state) : typeof state === 'string' && state.trim() !== '' ? state : undefined;
    case 'bool':
      return state === true ? (def.initial === true && original === undefined ? undefined : true) : original !== undefined || def.initial === true ? false : undefined;
    case 'json': {
      if (typeof state !== 'string' || state.trim() === '') return undefined;
      try {
        return JSON.parse(state) as unknown;
      } catch {
        return state;
      }
    }
    case 'lines':
      return typeof state === 'string' ? parseLines(state, def.separator === '=' ? '=' : ':').value : undefined;
    case 'strs': {
      const list = typeof state === 'string' ? words(state) : [];
      return list.length === 0 ? undefined : list;
    }
    case 'ints': {
      const list = typeof state === 'string' ? words(state).map(Number) : [];
      return list.length === 0 ? undefined : list;
    }
    case 'delay': {
      if (typeof state !== 'string' || state.trim() === '') return original !== undefined && simpleDelay(original) === undefined ? original : undefined;
      return { timeUnit: 'MILLISECONDS', value: Number(state) };
    }
    case 'object': {
      const written = writeFields(fieldsOf(def, {}), isRecord(state) ? state : {}, isRecord(original) ? original : undefined);
      return Object.keys(written).length === 0 ? undefined : written;
    }
    case 'list': {
      const rows = Array.isArray(state) ? state.filter(isRecord) : [];
      if (rows.length === 0) return undefined;
      return rows.map((row) => writeFields(fieldsOf(def, row), row, isRecord(row._orig) ? row._orig : undefined));
    }
  }
}

/** `state` written onto `original` (unchanged keys stay); an empty field removes its key. */
export function writeFields(defs: readonly FieldDef[], state: State, original: Json | undefined): Json {
  const out: Json = original === undefined ? {} : (JSON.parse(JSON.stringify(original)) as Json);
  for (const def of defs) {
    const value = writeOne(def, state[def.key], out[def.key]);
    if (value === undefined) delete out[def.key];
    else out[def.key] = value;
  }
  return out;
}

/** The keys of `value` that `defs` do not name (besides `ignore`), skipping empty flags such as `"not": false`. */
export function unmodelled(defs: readonly FieldDef[], value: Json, ignore: readonly string[] = []): string[] {
  const known = new Set([...defs.map((d) => d.key), ...ignore]);
  return Object.keys(value).filter((key) => !known.has(key) && value[key] !== null && value[key] !== false);
}

const WHOLE = /^-?\d+$/;

/** Why one field cannot be written (a message key), or undefined. */
export function fieldProblem(def: FieldDef, state: unknown): string | undefined {
  const text = typeof state === 'string' ? state : '';
  if (def.required === true && (def.kind === 'object' || def.kind === 'list' ? false : text.trim() === '')) return 'mocks.problem.field.required';
  if (def.required === true && def.kind === 'list' && (!Array.isArray(state) || state.length === 0)) return 'mocks.problem.field.required';
  switch (def.kind) {
    case 'number':
      return text.trim() !== '' && Number.isNaN(Number(text)) ? 'mocks.problem.field.number' : undefined;
    case 'delay':
      return text.trim() !== '' && !/^\d+(\.\d+)?$/.test(text.trim()) ? 'mocks.problem.field.number' : undefined;
    case 'ints':
      return words(text).some((w) => !WHOLE.test(w)) ? 'mocks.problem.field.ints' : undefined;
    case 'json':
      if (text.trim() === '') return undefined;
      try {
        JSON.parse(text);
        return undefined;
      } catch {
        return 'mocks.problem.field.json';
      }
    case 'lines':
      return parseLines(text, def.separator === '=' ? '=' : ':').ignored.length > 0 ? 'mocks.problem.field.lines' : undefined;
    case 'object':
      return isRecord(state) ? firstProblem(fieldsOf(def, {}), state) : undefined;
    case 'list':
      if (!Array.isArray(state)) return undefined;
      for (const row of state) {
        const problem = isRecord(row) ? firstProblem(fieldsOf(def, row), row) : undefined;
        if (problem !== undefined) return problem;
      }
      return undefined;
    default:
      return undefined;
  }
}

/** The first problem among `defs`, or undefined. */
export function firstProblem(defs: readonly FieldDef[], state: State): string | undefined {
  for (const def of defs) {
    const problem = fieldProblem(def, state[def.key]);
    if (problem !== undefined) return problem;
  }
  return undefined;
}
