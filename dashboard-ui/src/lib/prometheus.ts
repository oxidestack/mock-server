// The Prometheus text exposition `GET /mockserver/metrics` answers with, read into samples: a sample's name, its
// labels and its value. Comment lines (`# HELP`, `# TYPE`) and lines that do not parse are skipped.

export interface Sample {
  name: string;
  labels: Readonly<Record<string, string>>;
  value: number;
}

const LINE = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{(.*)\})?\s+(\S+)/;
const LABEL = /([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g;

function unescape(value: string): string {
  return value.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c));
}

function number(text: string): number {
  if (text === '+Inf') return Infinity;
  if (text === '-Inf') return -Infinity;
  return Number(text);
}

export function parsePrometheus(text: string): Sample[] {
  const samples: Sample[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const match = LINE.exec(line);
    if (match === null) continue;
    const value = number(match[4]!);
    if (Number.isNaN(value) && match[4] !== 'NaN') continue;
    const labels: Record<string, string> = {};
    for (const label of (match[3] ?? '').matchAll(LABEL)) labels[label[1]!] = unescape(label[2]!);
    samples.push({ name: match[1]!, labels, value });
  }
  return samples;
}

/** The samples of a counter: its `_total` series when the server sends one, else the bare name's. */
export function counter(samples: readonly Sample[], name: string): Sample[] {
  const total = samples.filter((s) => s.name === `${name}_total`);
  return total.length > 0 ? total : samples.filter((s) => s.name === name);
}

/** The value of the one sample named `name`, or undefined. */
export function gauge(samples: readonly Sample[], name: string): number | undefined {
  return samples.find((s) => s.name === name)?.value;
}
