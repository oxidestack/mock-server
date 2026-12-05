// The live feed's request filter: a form the user fills, turned into the request matcher the server's live socket
// takes (`{}` is everything), and the named presets kept under `mockserver-filter-presets`.
import { isRecord, readJson } from './storage.ts';

export type TriState = 'any' | 'yes' | 'no';

export interface FilterForm {
  enabled: boolean;
  method: string;
  path: string;
  bodyContains: string;
  secure: TriState;
  keepAlive: TriState;
  /** `Name: value` per line */
  headers: string;
  query: string;
  cookies: string;
}

export const EMPTY_FILTER: FilterForm = {
  enabled: false,
  method: '',
  path: '',
  bodyContains: '',
  secure: 'any',
  keepAlive: 'any',
  headers: '',
  query: '',
  cookies: '',
};

/** `Name: value` lines (or `name=value` for the query and cookies); lines without a name are skipped. */
export function pairs(text: string): { name: string; value: string }[] {
  return text
    .split('\n')
    .map((line) => {
      const at = line.search(/[:=]/);
      return at <= 0 ? undefined : { name: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
    })
    .filter((pair): pair is { name: string; value: string } => pair !== undefined && pair.name !== '');
}

/** The matcher the live socket takes. */
export function matcher(form: FilterForm): Record<string, unknown> {
  if (!form.enabled) return {};
  const out: Record<string, unknown> = {};
  if (form.method.trim() !== '') out.method = form.method.trim();
  if (form.path.trim() !== '') out.path = form.path.trim();
  if (form.bodyContains !== '') out.body = { type: 'STRING', string: form.bodyContains, subString: true };
  if (form.secure !== 'any') out.secure = form.secure === 'yes';
  if (form.keepAlive !== 'any') out.keepAlive = form.keepAlive === 'yes';
  const headers = pairs(form.headers);
  if (headers.length > 0) out.headers = headers.map(({ name, value }) => ({ name, values: [value] }));
  const query = pairs(form.query);
  if (query.length > 0) out.queryStringParameters = query.map(({ name, value }) => ({ name, values: [value] }));
  const cookies = pairs(form.cookies);
  if (cookies.length > 0) out.cookies = cookies;
  return out;
}

/** A path that is meant as a regex but does not compile: worth a warning, the server would refuse it. */
export function badPathRegex(path: string): boolean {
  if (!/[\\^$*+?()[\]{}|]/.test(path)) return false;
  try {
    new RegExp(path);
    return false;
  } catch {
    return true;
  }
}

export interface Preset {
  name: string;
  filter: FilterForm;
}

function readForm(value: unknown): FilterForm | undefined {
  if (!isRecord(value)) return undefined;
  const form: FilterForm = { ...EMPTY_FILTER };
  for (const key of Object.keys(EMPTY_FILTER) as (keyof FilterForm)[]) {
    const v = value[key];
    if (key === 'enabled') form.enabled = v === true;
    else if (key === 'secure' || key === 'keepAlive') form[key] = v === 'yes' || v === 'no' ? v : 'any';
    else if (typeof v === 'string') form[key] = v;
  }
  return form;
}

export function readPresets(value: string | null): Preset[] {
  const raw = readJson(value);
  if (!Array.isArray(raw)) return [];
  const out: Preset[] = [];
  for (const item of raw.slice(0, 50)) {
    if (!isRecord(item) || typeof item.name !== 'string' || item.name.trim() === '') continue;
    const filter = readForm(item.filter);
    if (filter !== undefined && !out.some((p) => p.name === item.name)) out.push({ name: item.name, filter });
  }
  return out;
}

/** The presets with `preset` saved over any of the same name. */
export function savePreset(list: readonly Preset[], preset: Preset): Preset[] {
  return [...list.filter((p) => p.name !== preset.name), preset].sort((a, b) => a.name.localeCompare(b.name));
}
