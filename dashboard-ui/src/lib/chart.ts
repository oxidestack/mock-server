// The arithmetic behind the line charts: a value axis with round ticks, and points mapped into a plot box.

export interface Axis {
  max: number;
  ticks: number[];
}

/** A step of 1, 2 or 5 times a power of ten that splits `max` into about `count` parts. */
function niceStep(max: number, count: number, integer: boolean): number {
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power;
  return integer ? Math.max(1, Math.ceil(step)) : step;
}

/** The value axis from 0 to a round maximum at or above every value; integer ticks for counts. */
export function valueAxis(values: readonly number[], integer = false, count = 4): Axis {
  const top = Math.max(0, ...values.filter(Number.isFinite));
  if (top === 0) return { max: integer ? 1 : 1, ticks: [0, 1] };
  const step = niceStep(top, count, integer);
  const max = Math.ceil(top / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return { max, ticks };
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface XY {
  at: number;
  value: number;
}

/** An SVG path through `points`, time on x from `from` to `to`, value on y from 0 to `max`. */
export function linePath(points: readonly XY[], box: Box, from: number, to: number, max: number): string {
  const span = to - from || 1;
  return points
    .map((p, i) => {
      const x = box.left + ((p.at - from) / span) * box.width;
      const y = box.top + box.height - (Math.min(p.value, max) / (max || 1)) * box.height;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/** The line closed down to the axis, for a filled area under a single series. */
export function areaPath(points: readonly XY[], box: Box, from: number, to: number, max: number): string {
  if (points.length === 0) return '';
  const span = to - from || 1;
  const x = (at: number) => (box.left + ((at - from) / span) * box.width).toFixed(1);
  const bottom = box.top + box.height;
  return `${linePath(points, box, from, to, max)} L${x(points.at(-1)!.at)},${bottom} L${x(points[0]!.at)},${bottom} Z`;
}
