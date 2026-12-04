import { describe, expect, it } from 'vitest';
import { closure, over, viewChunks } from './size.mjs';

// A manifest shaped as Vite writes it: the entry imports a shared chunk statically and a view lazily.
const manifest = {
  'index.html': {
    file: 'assets/index-a1.js',
    isEntry: true,
    css: ['assets/index-b2.css'],
    imports: ['_shared-c3.js'],
    dynamicImports: ['src/views/traffic/Traffic.tsx'],
  },
  '_shared-c3.js': { file: 'assets/shared-c3.js', imports: ['index.html'] },
  'src/views/traffic/Traffic.tsx': {
    file: 'assets/Traffic-d4.js',
    isDynamicEntry: true,
    css: ['assets/Traffic-e5.css'],
    imports: ['_shared-c3.js'],
  },
};

describe('the first load', () => {
  it('is index.html, the entry, its CSS and its static imports, without the lazy view', () => {
    expect(closure(manifest, 'index.html')).toEqual([
      'index.html',
      'assets/index-a1.js',
      'assets/index-b2.css',
      'assets/shared-c3.js',
    ]);
  });
});

describe('the view chunks', () => {
  it('are the lazy entries under src/views with their CSS', () => {
    expect(viewChunks(manifest)).toEqual([
      ['src/views/traffic/Traffic.tsx', ['assets/Traffic-d4.js', 'assets/Traffic-e5.css']],
    ]);
  });
});

describe('the budgets', () => {
  const budgets = { bundle: { gzipKiB: 900, rawKiB: 3072 }, firstLoadGzipKiB: 60, viewChunkGzipKiB: 50, codeMirrorGzipKiB: 150 };
  const kib = (n: number) => ({ raw: n * 1024, gzip: n * 1024, brotli: n * 1024 });

  it('pass when every size is within its number', () => {
    const measured = { bundle: kib(60), firstLoad: kib(60), views: [['v', kib(50)]], codeMirror: kib(0) };
    expect(over(measured, budgets)).toEqual([]);
  });

  it('name each size over its number', () => {
    const measured = { bundle: kib(901), firstLoad: kib(61), views: [['src/views/a/A.tsx', kib(51)]], codeMirror: kib(1) };
    expect(over(measured, budgets)).toEqual([
      'whole bundle, gzip: 901.0 KiB, budget 900 KiB',
      'first load, gzip: 61.0 KiB, budget 60 KiB',
      'src/views/a/A.tsx, gzip: 51.0 KiB, budget 50 KiB',
    ]);
  });
});
