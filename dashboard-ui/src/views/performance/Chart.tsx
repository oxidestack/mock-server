// A small line chart of a run's live samples, drawn as SVG: one line per series, the y axis from 0 to the largest
// value shown, the newest point at the right.
import { createMemo, For } from 'solid-js';
import { t } from '../../i18n/index.ts';
import type { Sample } from '../../lib/load.ts';

export type Metric = 'rps' | 'vus' | 'inflight' | 'latency' | 'errorPct';
export const METRICS: readonly Metric[] = ['rps', 'vus', 'inflight', 'latency', 'errorPct'];

const SERIES: Readonly<Record<Metric, readonly (keyof Sample)[]>> = {
  rps: ['rps'],
  vus: ['vus'],
  inflight: ['inflight'],
  latency: ['p50', 'p95', 'p99'],
  errorPct: ['errorPct'],
};

const WIDTH = 480;
const HEIGHT = 120;

export function Chart(props: { samples: readonly Sample[]; metric: Metric; label: string }) {
  const keys = () => SERIES[props.metric];
  const top = createMemo(() => {
    let max = 0;
    for (const s of props.samples) for (const k of keys()) max = Math.max(max, s[k]);
    return max > 0 ? max : 1;
  });
  const points = (key: keyof Sample) => {
    const n = props.samples.length;
    if (n === 0) return '';
    const step = n > 1 ? WIDTH / (n - 1) : 0;
    return props.samples.map((s, i) => `${(i * step).toFixed(1)},${(HEIGHT - (s[key] / top()) * HEIGHT).toFixed(1)}`).join(' ');
  };
  const latest = (key: keyof Sample) => props.samples.at(-1)?.[key] ?? 0;
  return (
    <figure class="perf-chart">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={props.label}>
        <For each={keys()}>{(key, i) => <polyline class={`perf-line perf-line-${i()}`} points={points(key)} />}</For>
      </svg>
      <figcaption class="perf-legend">
        <span class="muted">{t('perf.chart.max', { value: Math.round(top() * 10) / 10 })}</span>
        <For each={keys()}>
          {(key, i) => (
            <span class={`perf-key perf-key-${i()}`}>
              {t(`perf.series.${key}`)}: {Math.round(latest(key) * 10) / 10}
            </span>
          )}
        </For>
      </figcaption>
    </figure>
  );
}
