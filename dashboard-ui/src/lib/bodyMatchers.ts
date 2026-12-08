// The request body matchers the advanced form edits field by field: the fields of each type, read from and written to
// the matcher object. Text, JSON and the other long-standing types have their own inputs in the form; GraphQL, XML
// Schema, binary, form parameters, multipart, fuzzy, file, WASM and allOf are described here.
import { emptyState, type FieldDef, firstProblem, readFields, type State, unmodelled, writeFields } from './fields.ts';
import { isRecord } from './storage.ts';

type Json = Record<string, unknown>;

/** The fields of each body matcher type (besides `type` and `not`), as the server's model names them. */
export const BODY_FIELDS: Readonly<Record<string, readonly FieldDef[]>> = {
  STRING: [
    { key: 'string', kind: 'area', required: true },
    { key: 'subString', kind: 'bool' },
    { key: 'contentType', kind: 'text' },
  ],
  JSON: [
    { key: 'json', kind: 'area', required: true },
    { key: 'matchType', kind: 'select', options: ['ONLY_MATCHING_FIELDS', 'STRICT'] },
    { key: 'matchNumbersAsStrings', kind: 'bool' },
  ],
  JSON_SCHEMA: [{ key: 'jsonSchema', kind: 'area', required: true }],
  JSON_PATH: [{ key: 'jsonPath', kind: 'text', required: true }],
  REGEX: [{ key: 'regex', kind: 'text', required: true }],
  XML: [{ key: 'xml', kind: 'area', required: true }],
  XML_SCHEMA: [{ key: 'xmlSchema', kind: 'area', required: true }],
  XPATH: [
    { key: 'xpath', kind: 'text', required: true },
    { key: 'namespacePrefixes', kind: 'json' },
  ],
  FUZZY: [
    { key: 'fuzzy', kind: 'area', required: true },
    { key: 'threshold', kind: 'number' },
    { key: 'ignoreCase', kind: 'bool' },
  ],
  PARAMETERS: [{ key: 'parameters', kind: 'lines', separator: '=', required: true }],
  MULTIPART: [
    { key: 'fields', kind: 'lines', separator: '=' },
    { key: 'filenames', kind: 'lines', separator: '=' },
    { key: 'partContentTypes', kind: 'lines', separator: '=' },
  ],
  BINARY: [{ key: 'base64Bytes', kind: 'text', required: true }],
  FILE: [{ key: 'filePath', kind: 'text', required: true }],
  // `fields` (the top-level field names of the AST modes) is not offered: a body that holds a `fields` key is read as a
  // multipart matcher, so the server cannot keep it, and it reads the names from `query` anyway.
  GRAPHQL: [
    { key: 'query', kind: 'area', required: true },
    { key: 'operationName', kind: 'text' },
    { key: 'variablesSchema', kind: 'area' },
    { key: 'selectionSetMatchType', kind: 'select', options: ['NORMALISED_STRING', 'AST_EXACT', 'AST_SUBSET'] },
    { key: 'schema', kind: 'area' },
  ],
  WASM: [{ key: 'moduleName', kind: 'text', required: true }],
};

/** The types a part of an `ALL_OF` matcher can have. */
export const ALL_OF_TYPES = Object.keys(BODY_FIELDS);

/** The fields of one part of an `ALL_OF`: its type, its negation and the fields of that type. */
function partFields(row: Json): readonly FieldDef[] {
  const type = typeof row.type === 'string' && row.type in BODY_FIELDS ? row.type : 'STRING';
  return [{ key: 'type', kind: 'select', options: ALL_OF_TYPES }, { key: 'not', kind: 'bool' }, ...(BODY_FIELDS[type] ?? [])];
}

/** The types the form gives their own fields beyond the long-standing text, JSON, regex, JSONPath, XPath, XML and schema ones. */
export const FIELD_BODY_TYPES = ['FUZZY', 'MULTIPART', 'FILE', 'GRAPHQL', 'XML_SCHEMA', 'BINARY', 'PARAMETERS', 'WASM', 'ALL_OF'] as const;
export type FieldBodyType = (typeof FIELD_BODY_TYPES)[number];

export function isFieldBodyType(type: string): type is FieldBodyType {
  return (FIELD_BODY_TYPES as readonly string[]).includes(type);
}

const ALL_OF_FIELD: FieldDef = { key: 'bodyAllOf', kind: 'list', required: true, fields: partFields, start: { type: 'STRING' } };

/** The fields a matcher of `type` has in the form. */
export function bodyFieldsOf(type: string): readonly FieldDef[] {
  return type === 'ALL_OF' ? [ALL_OF_FIELD] : (BODY_FIELDS[type] ?? []);
}

/** The state of a new matcher of `type`; a new part of an `ALL_OF` starts as text. */
export function newBodyState(type: string): State {
  return emptyState(bodyFieldsOf(type));
}

/** Whether the form models every key of a matcher (a key it does not name would be lost on save). */
export function bodyModelled(matcher: Json): boolean {
  const type = matcher.type;
  if (typeof type !== 'string') return false;
  if (type === 'ALL_OF') {
    const parts = matcher.bodyAllOf;
    return unmodelled([ALL_OF_FIELD], matcher, ['type', 'not']).length === 0 && Array.isArray(parts) && parts.length > 0 && parts.every((p) => isRecord(p) && typeof p.type === 'string' && p.type in BODY_FIELDS && unmodelled(partFields(p), p).length === 0);
  }
  return type in BODY_FIELDS && unmodelled(BODY_FIELDS[type] ?? [], matcher, ['type', 'not']).length === 0;
}

export function readBodyState(matcher: Json): State {
  return readFields(bodyFieldsOf(String(matcher.type)), matcher);
}

/** A matcher of `type` from its state. */
export function writeBodyState(type: string, state: State, not: boolean): Json {
  const out: Json = { type, ...writeFields(bodyFieldsOf(type), state, undefined) };
  if (not) out.not = true;
  return out;
}

/** Why the matcher's fields cannot be written (a message key), or undefined. */
export function bodyProblem(type: string, state: State): string | undefined {
  return firstProblem(bodyFieldsOf(type), state);
}
