#!/usr/bin/env node
// The bundle's size budgets (budgets.json), checked on dist/ after `npm run build`: every file compressed with gzip
// at level 9 and summed, as a browser downloads it from a server that compresses; the first load (index.html, the
// entry chunk and everything it imports statically, their CSS, and the shell's messages in the largest language);
// each view's or tool's lazy chunk with its CSS; and CodeMirror, every chunk built from it. Prints the sizes, brotli
// beside gzip, and exits 1 when one is over its budget.
//
//     node scripts/size.mjs [<dist dir>]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

/** Every file under `dir` (relative paths), Vite's own `.vite/` left out: it is not served. */
export function files(dir, root = dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '.vite' ? [] : files(path, root);
    return [relative(root, path).split('\\').join('/')];
  });
}

/** The files of a manifest entry and of every entry it imports statically, transitively; `index.html` too for one. */
export function closure(manifest, key, seen = new Set()) {
  if (seen.has(key)) return [];
  seen.add(key);
  const entry = manifest[key];
  if (entry === undefined) return [];
  return [
    ...(key.endsWith('.html') ? [key.split('/').pop()] : []),
    entry.file,
    ...(entry.css ?? []),
    ...(entry.imports ?? []).flatMap((imported) => closure(manifest, imported, seen)),
  ];
}

/** The shell's message files, one per language: `src/i18n/<lang>.json` built as chunks of their own. */
export function shellMessages(manifest) {
  return Object.entries(manifest)
    .filter(([key]) => /^src\/i18n\/[a-zA-Z-]+\.json$/.test(key))
    .map(([, entry]) => [entry.file]);
}

/** The lazy chunks of views and tools: `src/views/<id>/…` and `src/tools/<id>/…` dynamic entries. */
export function viewChunks(manifest) {
  return Object.entries(manifest)
    .filter(([key, entry]) => entry.isDynamicEntry && /^src\/(views|tools)\//.test(key))
    .map(([key, entry]) => [key, [entry.file, ...(entry.css ?? [])]]);
}

/** CodeMirror's chunks: entries built from `@codemirror/*` or `@lezer/*`, or a chunk named after it. */
export function codeMirrorChunks(manifest) {
  return Object.entries(manifest)
    .filter(([key, entry]) => /node_modules\/@(codemirror|lezer)\//.test(key) || /codemirror/i.test(entry.name ?? ''))
    .map(([, entry]) => entry.file);
}

export function measure(dist) {
  const cache = new Map();
  const size = (file) => {
    let sizes = cache.get(file);
    if (sizes === undefined) {
      const bytes = readFileSync(join(dist, file));
      sizes = {
        raw: bytes.length,
        gzip: gzipSync(bytes, { level: 9 }).length,
        brotli: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
      };
      cache.set(file, sizes);
    }
    return sizes;
  };
  const sum = (list) =>
    [...new Set(list)].map(size).reduce((a, b) => ({ raw: a.raw + b.raw, gzip: a.gzip + b.gzip, brotli: a.brotli + b.brotli }), {
      raw: 0,
      gzip: 0,
      brotli: 0,
    });
  const manifest = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8'));
  const entry = Object.keys(manifest).find((key) => manifest[key].isEntry);
  if (entry === undefined) throw new Error('the manifest has no entry');
  const languages = shellMessages(manifest).map(sum);
  const largestLanguage = languages.reduce((a, b) => (b.gzip > a.gzip ? b : a), { raw: 0, gzip: 0, brotli: 0 });
  const firstLoad = sum(closure(manifest, entry));
  return {
    bundle: sum(files(dist)),
    firstLoad: {
      raw: firstLoad.raw + largestLanguage.raw,
      gzip: firstLoad.gzip + largestLanguage.gzip,
      brotli: firstLoad.brotli + largestLanguage.brotli,
    },
    views: viewChunks(manifest).map(([key, list]) => [key, sum(list)]),
    codeMirror: sum(codeMirrorChunks(manifest)),
  };
}

/** The findings: one line per budget a measurement is over. */
export function over(measured, budgets) {
  const kib = (bytes) => bytes / 1024;
  const findings = [];
  const check = (what, value, limit) => {
    if (value > limit) findings.push(`${what}: ${value.toFixed(1)} KiB, budget ${limit} KiB`);
  };
  check('whole bundle, gzip', kib(measured.bundle.gzip), budgets.bundle.gzipKiB);
  check('whole bundle, raw', kib(measured.bundle.raw), budgets.bundle.rawKiB);
  check('first load, gzip', kib(measured.firstLoad.gzip), budgets.firstLoadGzipKiB);
  for (const [key, sizes] of measured.views) check(`${key}, gzip`, kib(sizes.gzip), budgets.viewChunkGzipKiB);
  check('CodeMirror, gzip', kib(measured.codeMirror.gzip), budgets.codeMirrorGzipKiB);
  return findings;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = fileURLToPath(new URL('..', import.meta.url));
  const dist = process.argv[2] ?? join(here, 'dist');
  const budgets = JSON.parse(readFileSync(join(here, 'budgets.json'), 'utf8'));
  const measured = measure(dist);
  const row = (what, sizes, limit) =>
    `${what.padEnd(40)} ${(sizes.raw / 1024).toFixed(1).padStart(9)} ${(sizes.gzip / 1024).toFixed(1).padStart(9)} ${(sizes.brotli / 1024).toFixed(1).padStart(9)}   ${limit}`;
  console.log(`${'KiB'.padEnd(40)} ${'raw'.padStart(9)} ${'gzip -9'.padStart(9)} ${'brotli'.padStart(9)}   budget`);
  console.log(row('whole bundle', measured.bundle, `${budgets.bundle.gzipKiB} gzip, ${budgets.bundle.rawKiB} raw`));
  console.log(row('first load', measured.firstLoad, `${budgets.firstLoadGzipKiB} gzip`));
  for (const [key, sizes] of measured.views) console.log(row(key, sizes, `${budgets.viewChunkGzipKiB} gzip`));
  console.log(row('CodeMirror', measured.codeMirror, `${budgets.codeMirrorGzipKiB} gzip`));
  const findings = over(measured, budgets);
  for (const finding of findings) console.error(`over budget: ${finding}`);
  process.exit(findings.length === 0 ? 0 : 1);
}
