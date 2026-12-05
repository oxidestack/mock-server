// A small line chart in SVG: time on x (clock labels at both ends), a value axis from 0 with round ticks, one line per
// series, the area filled when there is a single one. Below two points it shows `empty` instead.
import { createMemo, For, Show } from 'solid-js';
import { areaPath, linePath, valueAxis, type XY } from '../lib/chart.ts';
import './chart.css';

export interface Series {
  label: string;
  points: readonly XY[];
  /** 1..6: the series colour, `--chart-<n>` */
  tone?: number;
}

const WIDTH = 480;
const HEIGHT = 150;
const BOX = { left: 44, top: 8, width: WIDTH - 52, height: HEIGHT - 30 };

export function LineChart(props: {
  title: string;
  series: readonly Series[];
  empty: string;
  /** a tick or legend value for a person */
  format: (value: number) => string;
  /** a clock time for a person */
  time: (at: number) => string;
  integer?: boolean;
}) {
  const points = () => props.series.flatMap((s) => s.points);
  const enough = () => props.series.some((s) => s.points.length >= 2);
  const axis = createMemo(() => valueAxis(points().map((p) => p.value), props.integer));
  const from = () => Math.min(...points().map((p) => p.at));
  const to = () => Math.max(...points().map((p) => p.at));
  const y = (value: number) => BOX.top + BOX.height - (value / axis().max) * BOX.height;
  return (
    <figure class="chart">
      <figcaption class="chart-title">{props.title}</figcaption>
      <Show when={enough()} fallback={<p class="chart-empty muted">{props.empty}</p>}>
        <svg class="chart-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={props.title}>
          <For each={axis().ticks}>
            {(tick) => (
              <g>
                <line class="chart-grid" x1={BOX.left} x2={BOX.left + BOX.width} y1={y(tick)} y2={y(tick)} />
                <text class="chart-tick" x={BOX.left - 6} y={y(tick) + 4} text-anchor="end">
                  {props.format(tick)}
                </text>
              </g>
            )}
          </For>
          <text class="chart-tick" x={BOX.left} y={HEIGHT - 6}>
            {props.time(from())}
          </text>
          <text class="chart-tick" x={BOX.left + BOX.width} y={HEIGHT - 6} text-anchor="end">
            {props.time(to())}
          </text>
          <Show when={props.series.length === 1}>
            <path class="chart-area chart-tone-1" d={areaPath(props.series[0]!.points, BOX, from(), to(), axis().max)} />
          </Show>
          <For each={props.series}>
            {(series, i) => (
              <path class={`chart-line chart-tone-${series.tone ?? i() + 1}`} d={linePath(series.points, BOX, from(), to(), axis().max)} />
            )}
          </For>
        </svg>
        <Show when={props.series.length > 1}>
          <ul class="chart-legend">
            <For each={props.series}>
              {(series, i) => (
                <li>
                  <span class={`chart-swatch chart-tone-${series.tone ?? i() + 1}`} />
                  {series.label}
                  <Show when={series.points.at(-1)}>{(last) => <span class="muted"> {props.format(last().value)}</span>}</Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
    </figure>
  );
}
