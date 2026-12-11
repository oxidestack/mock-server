#!/usr/bin/env node
// Reproduces the dashboard's screenshots from nothing: starts a mock-server with the dashboard embedded in an empty
// working directory, seeds it from screenshots-seed.json (expectations with fixed ids, requests sent in a fixed
// order, a stand-in upstream for the forwarded one), opens each view in Chromium at a fixed viewport, language and
// theme, and writes one PNG per view under <out>/<language>/. Every run starts a server of its own and stops it when
// it ends; no container is involved, so the browser and the server are native to the host.
//
//     node scripts/screenshots.mjs [options]
//
//     --out <dir>      where the images go; default <repository>/site/src/assets/dashboard
//     --lang <list>    comma-separated, any of en,ru,zh,es; default all four
//     --theme <list>   comma-separated, any of light,dark; default light. `light` is <language>/<view>.png, any other
//                      theme <language>/<view>-<theme>.png
//     --view <list>    comma-separated view ids; default every view of VIEWS below
//     --colors <n>     the palette size of the PNGs, 1 to 256 (png-palette.mjs); 0 keeps Chromium's own PNG. Default 256
//
// The server is MOCK_SERVER_BIN, else the repository's target/release/mock-server (CARGO_TARGET_DIR is honoured),
// built with the dashboard embedded. What varies between runs, and how the images stay the same:
//   - the server's clock (log times), the correlation ids of the log and the durations of a request are replaced in
//     the page by fixed text (maskScript); the Metrics view reads screenshots-metrics.txt, a normalised reading of
//     the seeded server, in place of the live figures (they count the dashboard's own polling and the process);
//   - the browser's clock is fixed (page.clock.setFixedTime), animations and the caret are off, rendering is in
//     software (no GPU), and the page waits until its network and layout have been still for a moment;
//   - the ports are the seed's, so a port in an image never changes;
//   - the PNGs are quantised to a palette by integer arithmetic and stable sorts, so the bytes depend on the pixels
//     alone.
// What stays the host's: fonts and text rendering. Images made on one host with one Chromium (Playwright's version
// pins it) are identical run after run; another operating system draws the same page with other glyph shapes.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { quantize } from './png-palette.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(here, '..', '..');

/** The views the guide shows, in the order of its navigation: the hash id and the name of the file. */
export const VIEWS = [
  'get-started',
  'composer',
  'scenarios',
  'grpc',
  'async',
  'dashboard',
  'traffic',
  'sessions',
  'metrics',
  'verification',
  'contract',
  'slo',
  'drift',
  'chaos',
  'performance',
  'optimise',
  'mcp-health',
  'breakpoints',
  'audit',
  'library',
  'cluster',
];
const LANGUAGES = ['en', 'ru', 'zh', 'es'];
const THEMES = ['light', 'dark'];
const VIEWPORT = { width: 1280, height: 800 };
/** The browser's clock in every capture. */
const NOW = new Date('2026-01-15T12:00:00Z');

function options(argv) {
  const out = { out: join(REPO, 'site', 'src', 'assets', 'dashboard'), lang: LANGUAGES, theme: ['light'], view: VIEWS, colors: ['256'] };
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i]?.replace(/^--/, '');
    const value = argv[i + 1];
    if (!(name in out) || value === undefined) throw new Error(`usage: screenshots.mjs [--out dir] [--lang en,ru,zh,es] [--theme light,dark] [--view ids] [--colors n]`);
    out[name] = name === 'out' ? resolve(value) : value.split(',');
  }
  out.colors = Number(out.colors[0]);
  if (!Number.isInteger(out.colors) || out.colors < 0 || out.colors > 256) throw new Error('--colors takes 0 to 256');
  for (const [list, known, what] of [[out.lang, LANGUAGES, 'language'], [out.theme, THEMES, 'theme'], [out.view, VIEWS, 'view']]) {
    for (const item of list) if (!known.includes(item)) throw new Error(`unknown ${what} ${item}: ${known.join(', ')}`);
  }
  return out;
}

function serverBinary() {
  if (process.env.MOCK_SERVER_BIN) return process.env.MOCK_SERVER_BIN;
  return join(process.env.CARGO_TARGET_DIR ?? join(REPO, 'target'), 'release', 'mock-server');
}

async function untilReady(origin, child) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`mock-server exited with ${child.exitCode}; is port ${origin} taken?`);
    try {
      if ((await fetch(`${origin}/mockserver/status`, { method: 'PUT' })).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`mock-server did not answer at ${origin} within 30 s`);
}

/** The stand-in for the real service behind the forwarded request: one fixed answer, with no Date header. */
function startUpstream(port, body) {
  const server = createServer((_, response) => {
    response.sendDate = false;
    response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }).end(body);
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => done(server));
  });
}

async function seed(origin, seedFile, upstreamPort) {
  const expectations = JSON.parse(JSON.stringify(seedFile.expectations).replaceAll('"@UPSTREAM@"', String(upstreamPort)));
  const created = await fetch(`${origin}/mockserver/expectation`, { method: 'PUT', body: JSON.stringify(expectations) });
  if (created.status !== 201) throw new Error(`seeding the expectations: ${created.status} ${await created.text()}`);
  // One at a time, so the log's order is the seed's.
  for (const request of seedFile.requests) {
    const sent = await fetch(`${origin}${request.path}`, { method: request.method, headers: request.headers, body: request.body });
    await sent.arrayBuffer();
  }
  // The log and the request lists are filled asynchronously.
  await new Promise((done) => setTimeout(done, 500));
}

/**
 * The text the page shows that depends on the run, replaced by fixed text, in the page: times, correlation ids and
 * other 8-hex ids that are not the seed's (`11111111`...), and durations. A time never keeps its own value: the Nth
 * time in a panel (a `section` or `main`, in document order) becomes a fixed time N*250 ms after 12:00:00, so two
 * entries of one millisecond in one run and of two in the next read the same. Ids are numbered in the order they
 * first appear. Installed before the page's own scripts; it runs again, from each node's original text, whenever the
 * page changes.
 */
function maskScript() {
  const originals = new WeakMap();
  const written = new WeakMap();
  const base = Date.UTC(2026, 0, 15, 12, 0, 0);
  const pad = (n, width = 2) => String(n).padStart(width, '0');
  const PATTERN = new RegExp(
    [
      '(?<httpdate>\\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \\d{2} [A-Z][a-z]{2} \\d{4} \\d{2}:\\d{2}:\\d{2} GMT)',
      '(?<uuid>\\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\b)',
      '(?<short>\\b(?=[0-9a-f]*[0-9])[0-9a-f]{8}\\b)',
      '(?<time>(?<date>\\d{4}-\\d{2}-\\d{2}[T ])?\\b\\d{2}:\\d{2}:\\d{2}(?<fraction>[.,]\\d+)?(?<zulu>Z?))',
      '(?<duration>\\b\\d+(?:\\.\\d+)?\\s?(?<unit>ms|\\u00b5s|\\u03bcs|\\u043c\\u0441|\\u043c\\u043a\\u0441|\\u6beb\\u79d2|\\u5fae\\u79d2)(?!\\w))',
    ].join('|'),
    'g',
  );
  let observer;
  const apply = () => {
    observer.disconnect();
    const ids = new Map();
    const counters = new Map();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue !== written.get(node)) originals.set(node, node.nodeValue);
      const scope = node.parentElement?.closest('section, main') ?? document.body;
      const text = (originals.get(node) ?? '').replace(PATTERN, (...args) => {
        const g = args[args.length - 1];
        const match = args[0];
        if (g.uuid !== undefined || g.short !== undefined) {
          if (match.startsWith('11111111')) return match;
          if (!ids.has(match)) ids.set(match, ids.size);
          const n = ids.get(match);
          return g.short !== undefined ? `c0ffee${pad(n)}` : `c0ffee${pad(n)}-0000-4000-8000-${pad(n, 12)}`;
        }
        if (g.httpdate !== undefined) return 'Thu, 15 Jan 2026 12:00:00 GMT';
        if (g.time !== undefined) {
          const n = counters.get(scope) ?? 0;
          counters.set(scope, n + 1);
          const t = new Date(base + n * 250);
          const clock = `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`;
          const fraction = g.fraction === undefined ? '' : `${g.fraction[0]}${pad(t.getUTCMilliseconds(), 3)}`;
          return `${g.date === undefined ? '' : '2026-01-15 '}${clock}${fraction}${g.zulu}`;
        }
        return `3 ${g.unit}`;
      });
      written.set(node, text);
      if (text !== node.nodeValue) node.nodeValue = text;
    }
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  let scheduled = false;
  observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      apply();
    });
  });
  window.addEventListener('DOMContentLoaded', () => {
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    apply();
  });
}

/** What a view needs done to show its data: the Scenarios view lists scenarios to pick, Traffic a request to open. */
const STEPS = {
  scenarios: (page) => page.getByRole('main').getByRole('button', { name: /reservation/ }).first().click(),
  traffic: (page) => page.getByRole('main').getByText('/inventory/7').first().click(),
};

async function capture(browser, origin, { lang, theme, view, file, metrics, colors }) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    locale: { en: 'en-US', ru: 'ru-RU', zh: 'zh-CN', es: 'es-ES' }[lang],
    timezoneId: 'UTC',
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  try {
    await context.addInitScript(`(${maskScript.toString()})()`);
    // The metrics count every request the server saw, the dashboard's own polling included, and measure its process:
    // the Metrics view reads a checked-in reading of the seeded server instead.
    await context.route('**/mockserver/metrics', (route) => route.fulfill({ status: 200, contentType: 'text/plain; version=0.0.4', body: metrics }));
    const page = await context.newPage();
    await page.clock.setFixedTime(NOW);
    await context.addInitScript((choice) => localStorage.setItem('mockserver-theme', choice), theme);
    await page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/${view}`);
    // The bar is there in every view; some views (the Live view) have no heading of their own.
    await page.getByRole('banner').getByRole('combobox').first().waitFor();
    await page.getByRole('main').waitFor();
    await page.waitForLoadState('networkidle');
    await STEPS[view]?.(page);
    await page.waitForTimeout(1500);
    await page.mouse.move(0, 0);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, colors > 0 ? quantize(png, colors) : png);
  } finally {
    await context.close();
  }
}

async function main() {
  const opts = options(process.argv.slice(2));
  const seedFile = JSON.parse(readFileSync(join(here, 'screenshots-seed.json'), 'utf8'));
  const metrics = readFileSync(join(here, 'screenshots-metrics.txt'), 'utf8');
  const origin = `http://127.0.0.1:${seedFile.port}`;
  const cwd = mkdtempSync(join(tmpdir(), 'mock-server-screenshots-'));
  const llm = ['OLLAMA_HOST', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY'];
  const env = { ...process.env, MOCKSERVER_METRICS_ENABLED: 'true' };
  for (const name of llm) delete env[name];
  let child;
  let upstream;
  let browser;
  try {
    upstream = await startUpstream(seedFile.upstreamPort, seedFile.upstreamBody);
    child = spawn(serverBinary(), ['-serverPort', String(seedFile.port)], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
    await untilReady(origin, child);
    await seed(origin, seedFile, seedFile.upstreamPort);
    browser = await chromium.launch({ channel: 'chromium', args: ['--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text', '--disable-gpu', '--disable-gpu-compositing', '--disable-partial-raster'] });
    let count = 0;
    for (const lang of opts.lang) {
      for (const theme of opts.theme) {
        for (const view of opts.view) {
          const name = theme === 'light' ? `${view}.png` : `${view}-${theme}.png`;
          await capture(browser, origin, { lang, theme, view, file: join(opts.out, lang, name), metrics, colors: opts.colors });
          count += 1;
        }
      }
    }
    console.log(`${count} images under ${opts.out}`);
  } finally {
    await browser?.close();
    upstream?.close();
    if (child && child.exitCode === null) {
      const exited = new Promise((done) => child.once('exit', done));
      child.kill();
      await exited;
    }
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
