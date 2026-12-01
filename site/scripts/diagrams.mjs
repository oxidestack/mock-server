// Draw every ```mermaid block of a page as an inline SVG, at build time.
//
// A diagram is written as Mermaid in the page itself (site/WRITING.md, "Diagrams"): GitHub draws the same block, a
// reviewer reads it as text in the diff, and this Markdown plugin (Sätteri's, Astro's Markdown processor) replaces it
// on the site with the SVG that beautiful-mermaid lays out, in Node, with no browser and no script on the page. The
// SVG takes its colours from CSS variables (src/styles/diagrams.css binds them to Starlight's), so it follows the
// light and dark themes and the theme switcher. What an inline SVG would fetch or leak into the page is taken out:
// its `<style>` (web-font imports, and rules that would apply to the whole page; the colours it derives move onto the
// SVG itself) and its ids, which each diagram prefixes with its own so two diagrams on a page stay apart.
//
// A diagram says what it shows in an `accTitle:` line (and may say more in `accDescr:`), Mermaid's own accessibility
// syntax: it becomes the figure's accessible name, as GitHub makes it the SVG's. A diagram without one, or one that
// does not parse, fails the build, naming the page.

import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { renderMermaidSVG } from 'beautiful-mermaid'

/** The accessibility lines taken out of a Mermaid source, and the source without them. */
export function accessibility(source) {
  let title = null
  let description = null
  const kept = []
  for (const line of source.split('\n')) {
    const m = /^\s*(accTitle|accDescr)\s*:\s*(.*?)\s*$/.exec(line)
    if (!m) {
      kept.push(line)
    } else if (m[1] === 'accTitle') {
      title = m[2]
    } else {
      description = m[2]
    }
  }
  return { title, description, source: kept.join('\n') }
}

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * beautiful-mermaid's SVG made fit to sit inline in a page: its `<style>` dropped, the colours that style derives
 * from `--bg` and `--fg` declared on the root instead of its fixed ones, the root marked with the `diagram-svg` class
 * (diagrams.css sets `--bg`, `--fg` and the fonts), and every id and reference to one prefixed with `prefix`.
 */
export function inline(svg, prefix) {
  const css = /<style>([\s\S]*?)<\/style>/.exec(svg)?.[1] ?? ''
  const derived = (/(?:^|\s)svg\s*\{([^}]*)\}/.exec(css)?.[1] ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(';')
    .map((d) => d.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join(';')
  return svg
    .replace(/<style>[\s\S]*?<\/style>\s*/, '')
    .replace(/<svg ([^>]*?)style="[^"]*"/, (_, attrs) => `<svg ${attrs}class="diagram-svg" aria-hidden="true" style="${derived}"`)
    .replace(/\bid="([^"]+)"/g, (_, id) => `id="${prefix}-${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${prefix}-${id})`)
    .replace(/\bhref="#([^"]+)"/g, (_, id) => `href="#${prefix}-${id}"`)
}

/** The figure a Mermaid source becomes; throws, naming what is wrong, when it cannot be drawn. */
export function figure(code) {
  const { title, description, source } = accessibility(code)
  if (!title) throw new Error('a diagram names what it shows in an `accTitle:` line')
  let svg
  try {
    svg = renderMermaidSVG(source.trim())
  } catch (e) {
    throw new Error(`the diagram "${title}" does not parse: ${e.message}`)
  }
  const prefix = 'd' + createHash('sha256').update(code).digest('hex').slice(0, 8)
  const label = escape(description ? `${title}. ${description}` : title)
  return `<figure class="diagram" role="img" aria-label="${label}">${inline(svg, prefix)}</figure>`
}

/**
 * The Sätteri mdast plugin, for `satteri({ mdastPlugins: [diagrams] })`: each `mermaid` code node of a page becomes
 * its figure, as raw HTML, which an MDX page parses as elements (no expressions, so a brace stays text).
 */
export function diagrams({ fileURL } = {}) {
  const page = fileURL ? fileURLToPath(fileURL) : 'a page'
  return {
    name: 'mock-server-diagrams',
    // The node's position, so that a failure names its line.
    options: { position: true },
    code(node) {
      if (node.lang !== 'mermaid') return undefined
      try {
        return { raw: figure(node.value), mdxExpressions: false }
      } catch (e) {
        const at = node.position ? `:${node.position.start.line}` : ''
        throw new Error(`${page}${at}: ${e.message}`)
      }
    },
  }
}
