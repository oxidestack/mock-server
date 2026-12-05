import { fileURLToPath } from 'node:url';
import solid from 'vite-plugin-solid';
import { defineConfig } from 'vitest/config';
import { basePathPlugin } from './scripts/base-path.ts';
import { compileHintsPlugin } from './scripts/compile-hints.ts';
import { noticesPlugin } from './scripts/notices.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => ({
  define: {
    // The `en-XA` pseudo-locale and the missing-message record: in `vite` and `vite build --mode development`, never
    // in the bundle the server embeds.
    __DEV_TOOLS__: JSON.stringify(mode !== 'production'),
  },
  // Every URL in index.html and the chunks is relative. index.html's first script sets <base href> to the page's own
  // `.../mockserver/dashboard/` before any asset URL is read, so the page works with or without the trailing slash
  // and under any path prefix a reverse proxy adds.
  base: './',
  plugins: [solid(), basePathPlugin(), compileHintsPlugin(), noticesPlugin(root)],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2022',
    // dist/.vite/manifest.json: what scripts/size.mjs measures the budgets on.
    manifest: true,
    modulePreload: { polyfill: false },
  },
  test: {
    // Unit tests run in node, no DOM: they are over src/lib/, which imports nothing of Solid's.
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    environment: 'node',
  },
}));
