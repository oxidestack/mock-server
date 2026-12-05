import { describe, expect, it } from 'vitest';
import { COMPILE_HINT, withCompileHint } from './compile-hints.ts';

describe('withCompileHint', () => {
  it('puts the hint on the first line, where V8 looks for it', () => {
    expect(withCompileHint('const a=1;')).toBe(`${COMPILE_HINT}const a=1;`);
  });

  it('adds it once', () => {
    expect(withCompileHint(withCompileHint('x()'))).toBe(`${COMPILE_HINT}x()`);
  });
});
