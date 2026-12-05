import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { check, fingerprints, phrases, tokens } from './clean-room.mjs';

const dirs: string[] = [];
function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'clean-room-'));
  dirs.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const THEIR_CODE = `export function totalOf(items: { price: number; count: number }[]): number {
  let sum = 0;
  for (const item of items) { sum += item.price * item.count; if (sum > 1000) { console.warn('large basket'); } }
  return sum;
}`;

describe('the clean-room check', () => {
  it('tokenises without comments and whitespace', () => {
    const list = tokens('const a = 1; // note\n/* x */ let b = "s";', false);
    expect(list.map((t: { text: string }) => t.text)).toEqual(['const', 'a', '=', '1', ';', 'let', 'b', '=', 's', ';']);
  });

  it('finds the same fingerprints in reformatted code', () => {
    const a = fingerprints(tokens(THEIR_CODE, false));
    const b = fingerprints(tokens(THEIR_CODE.replace(/\n/g, '\n\n  // moved\n'), false));
    expect([...a.keys()].some((h) => b.has(h))).toBe(true);
  });

  it('collects phrases of four words or more', () => {
    expect([...phrases('const x = <p>Nothing is here yet</p>; const y = "two words";', true)]).toEqual(['nothing is here yet']);
  });

  it('fails on copied code, a copied message, a copied palette and a copied file', () => {
    const theirs = tree({
      'src/basket.ts': THEIR_CODE,
      'src/Empty.tsx': 'export const E = () => <p>No requests have arrived yet</p>;',
      'src/theme.ts': "export const c = ['#111111', '#222222', '#333333', '#444444', '#555555'];",
      'src/logo.svg': '<svg>logo</svg>',
    });
    const ours = tree({
      'src/lib/copied.ts': `// ours?\n${THEIR_CODE}`,
      'src/i18n/en.json': JSON.stringify({ 'live.empty': 'No requests have arrived yet!' }),
      'src/styles.css': ':root {\n  --a: #111111;\n  --b: #222222;\n  --c: #333333;\n  --d: #444444;\n  --e: #555555;\n}\n',
      'public/logo.svg': '<svg>logo</svg>',
    });
    const findings: string[] = check(ours, theirs, new Set());
    expect(findings.some((f) => f.startsWith('code: src/lib/copied.ts'))).toBe(true);
    expect(findings).toContain('text: src/i18n/en.json live.empty equals one of theirs');
    expect(findings.some((f) => f.startsWith('styles: 5 of'))).toBe(true);
    expect(findings).toContain('file: public/logo.svg is src/logo.svg');
  });

  it('passes our own work, and a shared window made only of contract names', () => {
    const theirs = tree({ 'src/basket.ts': THEIR_CODE });
    const ours = tree({ 'src/lib/basket.ts': 'export const total = (rows: number[]) => rows.reduce((a, b) => a + b, 0);' });
    expect(check(ours, theirs, new Set())).toEqual([]);
    const named = tokens(THEIR_CODE, false).filter((t: { named: boolean }) => t.named).map((t: { text: string }) => t.text);
    const copied = tree({ 'src/lib/basket.ts': `// contract names only\n${THEIR_CODE}` });
    expect(check(copied, theirs, new Set(named))).toEqual([]);
  });
});
