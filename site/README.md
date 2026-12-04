# The documentation site

[Astro Starlight](https://starlight.astro.build) over the documentation this repository already has: the
[README](../README.md) and the guides in [`docs/guide/`](../docs/guide/). It is served as a project page at
<https://oxidestack.github.io/mock-server/> once the repository is public and Pages is on.

```sh
make site    # site/dist/, built in the pinned node image; a broken internal link or anchor fails it
```

Node runs only in a container: `make site` runs [`build.sh`](build.sh) in the node 22 image that the Makefile pins by
digest (`SITE_NODE_IMAGE`), and `npm ci` installs exactly [`package-lock.json`](package-lock.json)'s tree, every
package pinned by version and integrity hash. npm's cache is `target/site/npm-cache`. To look at the pages while
editing them, run the dev server in that image, from the repository root:

```sh
docker run --rm -it -p 4321:4321 --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/src" -w /src/site \
  "$(sed -n 's/^SITE_NODE_IMAGE ?= //p' Makefile)" sh -c 'sh build.sh && npm run dev'
```

and open <http://localhost:4321/mock-server/>.

## A page has one home, and it is not here

Nothing is copied into this directory by hand. Every build runs [`scripts/stage.mjs`](scripts/stage.mjs), which reads
`README.md`, `docs/guide/*.md` and their translations ([Languages](#languages)) and writes them into
`src/content/docs/` with these changes and no others:

| Change | Why |
| --- | --- |
| The first `#` heading becomes the page's title | Starlight takes the title from frontmatter |
| `[Configuration](configuration.md#server)` becomes `/mock-server/configuration/#server`; a link to any other file of the repository becomes a link to it on GitHub | right on GitHub, a 404 on the site, which carries only the documentation |
| `<name>` outside code becomes `&lt;name>` | a renderer reads it as an HTML tag and drops it |
| An image, `![…](site/src/assets/…)`, is linked relative to the staged page; an image of another file of the repository fails the staging | a GitHub page is no image, and a file under `src/` is bundled by the build |
| A GitHub alert, `> [!WARNING]`, becomes a Starlight aside (NOTE and IMPORTANT a note, TIP a tip, WARNING a caution, CAUTION a danger) | Starlight has no alerts |
| A tab group, `<!-- tabs -->`, a `**Label**` line before each tab, `<!-- /tabs -->`, becomes Starlight's `<Tabs syncKey="lang">`, and its page is staged as MDX (its comments dropped, its autolinks made links, its braces escaped) | on GitHub the group reads as labelled blocks; tabs are an MDX component |
| A fence's words for the example check (`status=…`, `expectation`, `nocheck`) are taken out of its info string | they steer `tools/docs/examples.py` and mean nothing to the highlighter |

`src/content/docs/`, `dist/`, `.astro/` and `node_modules/` are build output, ignored by git: edit `README.md` or
`docs/guide/…`, never a staged page. A new guide page is staged by being there; it appears in the navigation once
[`astro.config.mjs`](astro.config.mjs)'s `sidebar` names it. How a page is written, its examples checked and its diagrams
drawn: [`WRITING.md`](WRITING.md); which topics the guide covers, and which pages are still to rewrite:
[`upstream-pages.md`](upstream-pages.md).

## Versions

The site serves releases, never `main`: the latest release at the root, `/mock-server/`, and every minor under
`/mock-server/<x.y>/`, each built by its own tag's `site/` (its own lockfile and pages), with a version picker in
the header and, on an older release, a banner that points at the same page in the latest and at its upgrade guide.
Only stable tags `vX.Y.Z` count; a release candidate's notes live on its GitHub release. A minor is built from its
latest patch tag (`1.1` is `v1.1.3` once that is out).

```sh
make site-versions    # into target/site/pages/, as GitHub Pages serves it
```

[`versions/extract.sh`](versions/extract.sh) (on the host, it needs git) unpacks each release tag with `git archive`;
[`versions/build.sh`](versions/build.sh) (in the node image) builds each with `SITE_BASE` (its base path) and
`SITE_REF` (the tag, which the links to repository files name), and the latest once more at the root;
[`versions/inject.mjs`](versions/inject.mjs) then gives every page a `docs-version` meta tag and
[`versions/versions.js`](versions/versions.js), which draws the picker and the banner from `versions.json` at run time
(so a release built long ago lists the ones after it), and marks every `/<x.y>/` copy `noindex`. Its tests:
`node --test site/versions/inject.test.mjs`. A tag older than the site, or whose `astro.config.mjs` does not read
`SITE_BASE`, fails the build with a message naming it.

**No release tag yet.** `make site-versions` still succeeds: it builds the working tree once, at the root, with no
picker and no `versions.json`, and says so. The first stable tag changes that with no other edit.
[`site.yml`](../.github/workflows/site.yml), ci.yml's `site` job, builds `target/site/pages/` on every push and
deploys it to GitHub Pages on a push to `main`; the release workflow runs it again after a release.

## Languages

English is the original, at the site's root. The README is translated into Russian, Chinese and Spanish beside it:
`README.ru.md`, `README.zh-CN.md`, `README.es.md`. A guide page is translated as a file of `docs/i18n/` at the page's
own path under its language: `docs/i18n/zh/guide/upgrading.md` translates `docs/guide/upgrading.md`. The languages and
their READMEs are [`locales.mjs`](locales.mjs)'s, each labelled with its code and its own name, `RU (Русский)`;
adding one is a line there, a README and a directory. The translations themselves are written separately: until they
exist, the other languages show the English page, with Starlight's note that it is not translated yet.

On GitHub, an original and its translations link each other in a languages line at their head, between
`<!-- languages:begin -->` and `<!-- languages:end -->`. On the site the language picker does that, so the staging
takes the line out. The staging fails when an original's line misses a translation that exists; a link to a
translation not written yet is allowed for now (`scripts/stage.mjs`, `languages()`), until every translation is written and the check is made strict again.
A translated page is served under its language, `/mock-server/ru/upgrading/`.

A translation records which version of its original it translates: `<!-- translation of README.md: 1a2b3c4d5e6f -->`,
the first 12 hex digits of the original's SHA-256 (`sha256sum README.md | cut -c1-12`). The staging fails on a
translation without one; when the original's digest is another, the staging logs the translation as possibly out of
date and the page carries Starlight's banner saying so, in its language, with a link to the original.

## The Benchmarks page

[`public/benchmarks/results.json`](public/benchmarks/results.json) holds the results of the newest run of
[`bench/run.sh`](../bench/run.sh) on record, as the script wrote them, and `public/benchmarks/results-raw.tar.gz` that
run's directory: every round's `oha` output and readings, from which `bench/results.py` rebuilds the results. Both are
served beside the page for download. [`scripts/benchmarks.mjs`](scripts/benchmarks.mjs) reads the results on every
build and writes the Benchmarks page: the run (time, commit, images, machine, load, load average) and, for each log
level, the requests a second, CPU time a request, latency percentiles, peak memory, console lines (and at `INFO` the
requests no log line records) and, when the run counted them, allocator calls a request, of each server and setting.
Nothing on the page is typed by hand: every figure goes through the generator's `v()`, and the build fails on a digit
of the page that is not a value of the results. Its tests: `node --test site/scripts/benchmarks.test.mjs`, which
`build.sh` runs. The page is in English only; the other languages show it with Starlight's note that it is not
translated.

A new run is published by running the script with `RESULTS`, which writes both files, then building
([`bench/README.md`](../bench/README.md) says what the run measures and how to set it):

```sh
make image
RESULTS=site/public/benchmarks/results.json bench/run.sh
make site
```

## The checks

[starlight-links-validator](https://github.com/HiDeoo/starlight-links-validator) fails the build on an internal link
to a page that does not exist or to an anchor that is not a heading of its page, and the staging fails on a link to a
file that is not in the repository. Before `npm ci` fetches anything, [`scripts/licences.mjs`](scripts/licences.mjs)
holds every package of the lockfile to `deny.toml`'s licence allowlist (the CNCF's allowed third-party licences); the
few build tools outside it (libvips, lightningcss, three BlueOak-licensed helpers, CSS syntax data, the diagrams' graph
layout) are listed there by name with the licence they were reviewed under: each runs only during the build, and
nothing of theirs is in `dist/`, which the CNCF policy treats as internal tooling needing no exception.

A diagram is a ` ```mermaid ` block of its page ([`WRITING.md`](WRITING.md), "Diagrams"), which GitHub draws itself.
On the site, [`scripts/diagrams.mjs`](scripts/diagrams.mjs), a plugin of Astro's Markdown processor, draws it at build
time as an inline SVG with [beautiful-mermaid](https://github.com/lukilabs/beautiful-mermaid): no browser in the build
and no script on the page. Its colours are CSS variables that [`src/styles/diagrams.css`](src/styles/diagrams.css)
binds to Starlight's, so a diagram follows the light and dark themes and the theme switcher. A diagram that does not
parse, or has no `accTitle:`, fails the build, naming its page and line. Its tests:
`node --test site/scripts/diagrams.test.mjs`, which `build.sh` runs.

## Where it is served from

`oxidestack.github.io` is shared by every project of the organisation, so this site is a project page under
`/mock-server/`: that is `base` in `astro.config.mjs`, and every internal link carries it. The deployment
(GitHub Pages, a CI job) is not wired up yet.

## The logo

`src/assets/mock-server-mark.svg` (beside the title) and `public/favicon.svg` are unchanged copies of
`projects/mock-server/mark.svg` in [oxidestack/artwork](https://github.com/oxidestack/artwork), where every OxideStack
logo is made, since Starlight takes a logo only from a local file. When the mark changes there, copy it again over both;
never edit them here. The READMEs and the Helm chart's `icon` show the site's copy.
