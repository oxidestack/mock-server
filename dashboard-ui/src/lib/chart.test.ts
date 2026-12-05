import { describe, expect, it } from 'vitest';
import { areaPath, linePath, valueAxis } from './chart.ts';

describe('the value axis', () => {
  it('rounds the maximum up to a step of 1, 2 or 5', () => {
    expect(valueAxis([7.3])).toEqual({ max: 8, ticks: [0, 2, 4, 6, 8] });
    expect(valueAxis([0.37])).toEqual({ max: 0.4, ticks: [0, 0.1, 0.2, 0.3, 0.4] });
    expect(valueAxis([180])).toEqual({ max: 200, ticks: [0, 50, 100, 150, 200] });
  });

  it('keeps integer ticks for counts', () => {
    expect(valueAxis([2], true)).toEqual({ max: 2, ticks: [0, 1, 2] });
    expect(valueAxis([3], true).ticks.every(Number.isInteger)).toBe(true);
  });

  it('has a unit axis when every value is zero or missing', () => {
    expect(valueAxis([])).toEqual({ max: 1, ticks: [0, 1] });
    expect(valueAxis([0, Number.NaN])).toEqual({ max: 1, ticks: [0, 1] });
  });
});

describe('paths', () => {
  const box = { left: 0, top: 0, width: 100, height: 10 };

  it('maps time to x and value to y, top being the maximum', () => {
    expect(linePath([{ at: 0, value: 0 }, { at: 10, value: 5 }, { at: 20, value: 10 }], box, 0, 20, 10)).toBe(
      'M0.0,10.0 L50.0,5.0 L100.0,0.0',
    );
  });

  it('closes the area down to the axis', () => {
    expect(areaPath([{ at: 0, value: 10 }, { at: 20, value: 10 }], box, 0, 20, 10)).toBe('M0.0,0.0 L100.0,0.0 L100.0,10 L0.0,10 Z');
    expect(areaPath([], box, 0, 1, 1)).toBe('');
  });
});
