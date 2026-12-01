# Writing a guide page

The guide, `docs/guide/`, is this project's own documentation: every page is written for mock-server, in its own
words, with its own structure, examples and diagrams, and says what this server does as a plain fact about it.
[`docs/guide/getting-started.md`](../docs/guide/getting-started.md) is a page written to these rules; read it beside
this file. [`README.md`](README.md) says how the site is built from the pages, and CONTRIBUTING's
[pull request](../CONTRIBUTING.md#pull-requests) and [translation](../CONTRIBUTING.md#translating-the-documentation)
rules apply to every page.

Most pages were first ported from MockServer's website and are being written anew, one by one: they are the list
*Still to rewrite* of [`upstream-pages.md`](upstream-pages.md), and [Rewriting a page](#rewriting-a-page) says how
one leaves it. Everything else in this file applies to every page, new or rewritten.

## Planning a page

Decide three things before writing a sentence:

1. **Who arrives, and from where.** Someone writing their first test, someone moving a suite from another server,
   someone running the server for a team. What do they already know, and what did the page that linked here promise?
2. **What they came to do.** The page opens with that task and the shortest path that works, as commands they can
   paste. A reader who stops after the first section should have something running.
3. **What they will look up later.** Every option, field and default goes into reference sections after the tasks,
   as tables, or onto a page of its own when it is long ([Configuration](../docs/guide/configuration.md) for
   properties, [API reference](../docs/guide/api.md) for endpoints). A task section links to the reference; it does
   not repeat it.

The topics a page owes its reader are its rows of [`upstream-pages.md`](upstream-pages.md): a topic is covered when a
reader can do that thing from our page. Learn how the server behaves from the server itself (send the request, run
the example check), its code and tests, and [`docs/divergences.md`](../docs/divergences.md); never from another
site's prose. A sentence is never translated or paraphrased from another text: close it, and write what you found.

### The shape of a page

```markdown
# Stateful scenarios

What the page lets you do, and when you need it: two or three sentences.

(A diagram, when the flow or the shape of the thing is the point.)

## A task, as the reader would name it

The shortest path that works, then what each part means.

## How it works

The model behind the tasks: what the server keeps, in what order it decides.

## Reference

Every field or option, with its default, in a table.

## Where to go next (optional)
```

- **No frontmatter.** The staging writes it: the title is the first `# ` heading, sentence case, naming the thing or
  the task (*Stateful scenarios*, *Verifying requests*).
- **One running example.** A page follows one small, believable scenario through its sections (*Getting started*
  mocks an inventory service; its item 42 appears in every example), so each example builds on the one before and
  the reader never re-reads a setup.
- **Headings are the reader's words.** *Reset between tests*, not *The reset endpoint*. The right-hand table of
  contents lists `##` and `###`; a catalogue of variants (every body matcher) gives each its `###`, so it is
  navigable.
- **Anchors are slugs** of the headings (`## Reset between tests` is `#reset-between-tests`); the build fails on a
  link to one that does not exist. Renaming a heading means fixing the links to it: `rg 'page.md#old-slug' docs`.
- **No languages line** on a new page: the line (`<!-- languages:begin -->` … `<!-- languages:end -->`) links the
  page's translations, and is added with the first one.

## Voice

- **Plain and exact.** Present tense, active voice, the reader as *you*, one idea per sentence. A term is bold where
  it is defined (an **expectation**), and the same word means the same thing everywhere: *expectation*, *request
  matcher*, *action*, *verification*, *recorded requests*, *control plane* (the REST API under `/mockserver/`),
  *data plane* (the requests your code sends).
- **The product is mock-server**, in lower case, as the binary, the image and the repository name it; *the server*
  where it is clear. The client libraries are *the Java client*, *the Node client* (`mockserver-client`).
- **Only what this server does, as a fact about it.** "The clock is one per server", never "unlike …" or "the same
  as …". A number (a default, a limit, a status) is one the server gives; an output shown on a page is copied from a
  run.
- **No marketing**: no "powerful", "simply", "just", "seamless", no counts of features.
- **The versions are the pinned ones.** The image is written as [Installation](../docs/guide/installation.md) writes
  it (`quay.io/oxidestack/mock-server:<tag>`); a client's artifact carries the release `oracle.env` pins
  (`ORACLE_VERSION`, `9.2.0`).
- **No internal references**: no ticket, decision record or worklog number, internal host or local path. The
  repository is public, and `make public-check` fails on them.
- **Links** are relative between files (`[Verification](verification.md#verifying-sequences)`,
  `[divergences](../divergences.md)`). Prose lines wrap at 120 columns.

## Where MockServer is named

mock-server is a drop-in replacement for MockServer, and five places are about exactly that; only they name it:

| Where | What it says |
| --- | --- |
| [`README.md`](../README.md) and the lead of [`getting-started.md`](../docs/guide/getting-started.md) (one paragraph) | that this server is a drop-in replacement |
| [`client-compatibility.md`](../docs/guide/client-compatibility.md) | the client versions tested against this server |
| [`migrating.md`](../docs/guide/migrating.md) | moving a suite from MockServer to this server |
| [`comparison.md`](../docs/guide/comparison.md) | what moving gains and costs |
| [`docs/divergences.md`](../docs/divergences.md) | every known difference in behaviour, with its reason |

Everywhere else:

- A behaviour is stated as this server's, with no comparison. Where it differs from MockServer, the difference is a
  row of `docs/divergences.md` (CONTRIBUTING: "A new difference from MockServer is never merged as accepted"), and
  the page says only what this server does.
- Something this server does not do is said as a fact with what to use instead: "There is no Maven plugin: start
  the image or the binary before the tests."
- A link to one of the pages above may carry its title (`[Moving from MockServer](migrating.md)`).
- Names in code are code, written in backticks: `MockServerClient`, `X-MockServer-Namespace`, `org.mockserver`.

## What a page never carries

`python3 tools/docs/pages.py` fails a page (one not on the list *Still to rewrite*), and any translation of it, on:

- an attribution notice ("Derived from …") or any other text saying the page comes from elsewhere;
- `mock-server.com`, in a link, in prose or in an example: an example's outside host is `example.com`;
- an image from `site/src/assets/upstream/`;
- "MockServer" in prose outside the places above (code, inline code and HTML comments are not prose);
- a Liquid tag (`{%`), which the site would show as text.

Neither is there any HTML on a page but the comments this file names (tabs, example check): a table is a Markdown
table, a note an [aside](#asides).

## Examples

### Writing them

- **Ours, small and real.** A scenario a reader recognises (an inventory service, a payment that fails once, a
  login that sets a cookie), with the fewest fields that show the point. Paths, bodies and headers are the
  scenario's, not placeholders like `/some/path`.
- **Runnable as shown.** A reader pastes a block into a terminal with the server from
  [Getting started](../docs/guide/getting-started.md) running on `localhost:1080`, in the page's order, and gets what
  the page says.
- **Output where it teaches**: the response or the message a reader should expect, in a ` ```text ` block copied
  from a run.

### Tabs, one per client

Where test code is what the reader writes, an example is a group of tabs, one per client, which reads on GitHub as a
list of labelled blocks and becomes Starlight's tabs on the site:

````markdown
<!-- tabs -->

**Java**

```java
mockServer.reset();
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->
````

- `<!-- tabs -->` and `<!-- /tabs -->` each on a line of their own; each tab starts with a line that is only its
  label in bold, and holds everything up to the next label. At least two tabs; no group inside another.
- **The labels and their order** are fixed, so that a reader who picks *Python* sees Python on every page: `Java`,
  `JavaScript`, `Python`, `Ruby`, `Go`, `.NET`, `Rust`, `PHP`, `REST API`. **REST API** is always there (it is the
  tab the example check runs); the others are the clients the page's readers use, Java, JavaScript and Python at
  least where a page shows test code.
- **The fences' languages:** `java`, `javascript`, `python`, `ruby`, `go`, `csharp`, `rust`, `php`, and `bash` for
  the REST API (a `curl` command). JSON that is not a command is `json`.
- **A client tab is checked by hand.** The example check does not compile client code: take every method from the
  client's own source (`upstream/mockserver/mockserver-client-*`, the release `oracle.env` pins), and say in the
  pull request which tabs you ran.
- The imports a language needs are shown once, in the page's first example of that language.

### The example check

`tools/docs/examples.py` runs a page's examples against a release build of this server, a fresh server per page, its
blocks in the page's order:

```sh
python3 tools/docs/examples.py --bin <path to a release mock-server> docs/guide/<name>.md
make docs-check      # every page, and pages.py, with a release build it makes
```

What it runs, and what a page writes to steer it:

| On the page | What the check does |
| --- | --- |
| A `bash`, `sh` or `shell` block that calls `curl` on `localhost:1080` (or `127.0.0.1:1080`) | runs it in bash, the address replaced by the page's server; every response must be below 400 |
| ` ```bash status=404 ` (`status=201,404`) | the responses must be these, in order (one value: all of them) |
| ` ```json ` | must parse as JSON; a fragment that does not (comments, `...`) is ` ```jsonc ` or ` ```text ` |
| ` ```json expectation ` | must parse, and `PUT /mockserver/expectation` with it must answer 201 |
| ` ```<anything> nocheck ` | not run, and counted; the prose says why it cannot run (a certificate, a second host, Docker) |
| `<!-- example-setup` … `-->` (the closing `-->` on a line of its own) | the lines between run like a shell block, unseen by the reader, their statuses unchecked: a request a verification counts, a `clear` of an earlier example's expectation |
| `<!-- example-env: MOCKSERVER_LOG_LEVEL=WARN -->` | the page's server starts with this environment |

- A checked block may run `curl`, `jq` and a few text tools, nothing else: a block that starts Docker or a client is
  not one the check runs, so it calls no `curl` on `localhost:1080`, or it says `nocheck`.
- The info string's words after the language are invisible on GitHub, and the staging removes them from the site.
- Prefer a visible example to a hidden setup: a reader who follows the page should end where the check does.

## Diagrams

A diagram earns its place where a paragraph would be hard to follow: a conversation over time, a decision, a
topology, a state machine. It is written in the page as a Mermaid block; GitHub draws it, a reviewer reads it as
text, and the site draws it at build time as an inline SVG in the site's colours, in the light and the dark theme
([`README.md`](README.md), "The checks"):

````markdown
```mermaid
sequenceDiagram
    accTitle: A test drives mock-server in three steps
    participant T as Your test
    participant M as mock-server
    T->>M: PUT /mockserver/expectation
    M-->>T: 201 Created
```
````

- **`accTitle:` is required**: one line saying what the diagram shows; it is the diagram's accessible name, and the
  build fails without it. `accDescr:` may add a sentence.
- **The kinds:** `sequenceDiagram` for requests over time, `flowchart TD` (or `LR`) for decisions and topologies,
  `stateDiagram-v2` for states, `classDiagram` and `erDiagram` for data shapes.
- **Small and literal.** About ten boxes at most; labels are the real paths, statuses and names a reader sees
  (`GET /inventory/42`, `503`), not abstractions. Two simple diagrams beat one dense one.
- **No styling.** No `style`, `classDef` or `%%{init}%%` lines: the colours are the site's, so that both themes
  work.
- **Look at it** in the pull request's rendered view on GitHub and on the site (`make site`, then the dev server,
  [`README.md`](README.md)) in both themes.

A **screenshot** (the dashboard, an IDE) is of this server, taken for the page, cropped to what the text discusses,
saved under `site/src/assets/<page>/`, and linked with alt text that says what it shows:
`![The dashboard listing two active expectations](../../site/src/assets/dashboard/expectations.png)`.

## Asides

GitHub's alerts mark what a reader must not miss, and become Starlight's asides on the site:

```markdown
> [!WARNING]
> A reset also clears the recorded requests: verify before you reset.
```

`> [!NOTE]` and `> [!IMPORTANT]` become a note, `> [!TIP]` a tip, `> [!WARNING]` a caution and `> [!CAUTION]` a danger
aside. Use them sparingly: a page with an aside in every section has none.

## Where a page lives

- A page is one file, `docs/guide/<name>.md` (lower case, words joined by `-`), served at `/mock-server/<name>/`. The
  directory is flat: the sidebar, not the path, groups the pages.
- The sidebar is `sidebar` in [`astro.config.mjs`](astro.config.mjs): a page appears there once it is named in its
  group, with its label in the four languages (`t('Stateful scenarios', 'Сценарии с состоянием', '有状态场景',
  'Escenarios con estado')`).
- A new page gets a row in [`upstream-pages.md`](upstream-pages.md), under its sidebar group, with `—` as the website's
  page when it covers no topic of that site.

## Rewriting a page

A page on the list *Still to rewrite* is written anew, start to finish, by these rules:

1. **List what it owes.** Its rows of [`upstream-pages.md`](upstream-pages.md) name the topics; the current page
   shows which details readers rely on (a property, a status, a limit). Write the list down, then close both texts.
2. **Find out what the server does**, for each item: send the requests, read the code and the tests, read
   `docs/divergences.md`. Where the old page and the server disagree, the server is right.
3. **Write the page** to [Planning a page](#planning-a-page): its own order, its own running example, its diagrams.
   Keep the headings other pages link to where they still fit, and fix the links to the ones that change.
4. **Take its line out of *Still to rewrite*.** The check now holds the page to the rules, with no attribution
   notice: nothing of the old text is left to attribute.
5. **Images.** An image of `site/src/assets/upstream/` the page used goes once no page uses it; `pages.py` names it.
6. **Translations.** The page's translations (`docs/i18n/<lang>/guide/<name>.md`) are held to the same rules from
   now on: take out of each what the check names. They stay out of date (the site says so) until they are
   translated anew, and the commit names them ("not yet translated: ru, zh, es").

When the list is empty, the derived documentation is gone: `NOTICE` and the README's licence section stop describing
it, `site/src/assets/upstream/` is empty and removed, and CI runs `pages.py --strict`.

## Before a page is done

- `python3 tools/docs/examples.py --bin <release mock-server> docs/guide/<name>.md` passes, with nothing marked
  `nocheck` that could run.
- `python3 tools/docs/pages.py` passes, and `make tools-test` with it.
- `make site` builds with no broken link or anchor, and the page reads right in both themes.
- The sidebar names the page.
- `make public-check`, and the commit rules (`tools/lint/commits.py`). The commit names the translations it leaves
  behind.
