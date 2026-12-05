// The control plane's error text made readable: the validation errors it lists (`- $.path: what is wrong`), else its
// first line. The whole text stays available as the raw details.

export interface ReadableError {
  /** the lines worth showing first */
  points: string[];
  raw: string;
}

export function readableError(text: string): ReadableError {
  const raw = text.trim();
  const points = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2).trim());
  if (points.length > 0) return { points, raw };
  const first = raw.split('\n').find((line) => line.trim() !== '');
  return { points: first === undefined ? [] : [first.trim()], raw };
}
