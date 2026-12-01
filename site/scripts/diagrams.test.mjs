// The diagram plugin's tests (scripts/diagrams.mjs): node --test scripts/diagrams.test.mjs, after npm ci (build.sh).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markdownToHtml, mdxToJs } from 'satteri'
import { accessibility, diagrams, figure, inline } from './diagrams.mjs'

const FLOW = 'flowchart LR\n  accTitle: A test sends a request\n  T[Test] --> S[Server]'

test('the accessibility lines are taken out of the source', () => {
  const a = accessibility('sequenceDiagram\n  accTitle: Login\n  accDescr: The test logs in\n  A->>B: hi')
  assert.equal(a.title, 'Login')
  assert.equal(a.description, 'The test logs in')
  assert.equal(a.source, 'sequenceDiagram\n  A->>B: hi')
})

test('a diagram is a figure named by its accTitle, an inline SVG themed by the site', () => {
  const html = figure(FLOW)
  assert.match(html, /^<figure class="diagram" role="img" aria-label="A test sends a request">/)
  assert.match(html, /<svg [^>]*class="diagram-svg"/)
  assert.doesNotMatch(html, /<style/, 'an inline style element would apply to the whole page')
  assert.doesNotMatch(html, /--bg:#|--fg:#/, 'the colours are the stylesheet’s, not fixed in the SVG')
  assert.match(html, /style="--_text: var\(--fg\);/, 'the derived colours sit on the SVG')
  assert.doesNotMatch(html, /@import|googleapis/, 'nothing is fetched from elsewhere')
  assert.match(html, />Server</)
})

test('a diagram without an accTitle fails', () => {
  assert.throws(() => figure('flowchart LR\n  A --> B'), /accTitle/)
})

test('ids are prefixed per diagram, and so are the references to them', () => {
  const svg =
    '<svg x="1" style="--bg:#fff;--fg:#000"><style>\n  @import url(\'https://x/y?a=1&amp;b=2\');\n  text { f: 1; }\n' +
    '  svg {\n    /* derived */\n    --_a:   var(--fg);\n    --_b: color-mix(in srgb, var(--fg) 5%, var(--bg));\n  }\n</style>\n' +
    '<marker id="arrowhead"/><path marker-end="url(#arrowhead)"/><use href="#arrowhead"/></svg>'
  const out = inline(svg, 'd1')
  assert.match(out, /^<svg x="1" class="diagram-svg" aria-hidden="true" style="--_a: var\(--fg\);--_b: color-mix\(in srgb, var\(--fg\) 5%, var\(--bg\)\)">/)
  assert.match(out, /id="d1-arrowhead"/)
  assert.match(out, /url\(#d1-arrowhead\)/)
  assert.match(out, /href="#d1-arrowhead"/)
  assert.doesNotMatch(out, /<style|@import/)
})

const PAGE = '# T\n\n```mermaid\n' + FLOW + '\n```\n\n```bash\ncurl x\n```\n'

test('in a Markdown page, a mermaid block becomes its figure and other code stays code', async () => {
  const r = await markdownToHtml(PAGE, { mdastPlugins: [diagrams] })
  const html = typeof r === 'string' ? r : r.html
  assert.match(html, /<figure class="diagram"/)
  assert.doesNotMatch(html, /language-mermaid/)
  assert.match(html, /language-bash/)
})

test('in an MDX page too', async () => {
  const r = await mdxToJs(PAGE, { mdastPlugins: [diagrams] })
  const js = String(r.code ?? r)
  assert.match(js, /"figure"/)
  assert.doesNotMatch(js, /language-mermaid/)
})

test('a failure names the page and line', async () => {
  const page = '# T\n\n```mermaid\nflowchart LR\n  A --> B\n```\n'
  const plugin = () => diagrams({ fileURL: new URL('file:///site/page.md') })
  await assert.rejects(async () => markdownToHtml(page, { mdastPlugins: [plugin] }), /page\.md:3: .*accTitle/)
})
