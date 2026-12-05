// What the server's request diff answers, and the differences in headers the user chose to leave out filtered away.

export interface Difference {
  field: string;
  diffType: string;
  expectedValue?: string | undefined;
  actualValue?: string | undefined;
}

/** `diffs` without the differences in the headers named in `ignored`, a comma-separated list (case folded). */
export function withoutIgnored(diffs: readonly Difference[], ignored: string): Difference[] {
  const names = new Set(
    ignored
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter((h) => h !== ''),
  );
  if (names.size === 0) return [...diffs];
  return diffs.filter((d) => !(d.field.toLowerCase().startsWith('header.') && names.has(d.field.slice('header.'.length).toLowerCase())));
}
