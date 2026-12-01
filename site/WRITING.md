# Writing a guide page

How a page of `docs/guide/` is written, above all one ported from MockServer's website: every page there has its
counterpart here ([`upstream-pages.md`](upstream-pages.md) maps them), written out in full for this server — the same
depth and the same examples, each example run against this server, and what this server does differently said where
it applies. [`docs/guide/getting-started.md`](../docs/guide/getting-started.md) is a page written to these rules;
read it beside this file. [`README.md`](README.md) says how the site is built from these pages; CONTRIBUTING's
[pull request](../CONTRIBUTING.md#pull-requests) and [translation](../CONTRIBUTING.md#translating-the-documentation)
rules apply as they do to every page.

## Where a page lives

- A page is one file, `docs/guide/<name>.md`, its name the one the map gives it (lower case, words joined by `-`). It
  is served at `/mock-server/<name>/`. The directory is flat: the sidebar, not the path, groups the pages.
- The sidebar is `sidebar` in [`astro.config.mjs`](astro.config.mjs): a page appears there once it is named in its
  group, in the map's order, with its label in the four languages (`t('Stateful scenarios', 'Сценарии с состоянием',
  '有状态场景', 'Escenarios con estado')`). A group's entries are listed for every page of the map; the ones not
  written yet are commented out, and writing a page uncomments its line.
- A page upstream merges into another (a map row with `#section`) is a `##` section of that page, under the heading
  the anchor is the slug of.

## The shape of a page

```markdown
# Stateful scenarios

One or two sentences: what the page covers and when a reader needs it.

## A section per upstream section, in upstream's order

...

---

*Derived from ... (the attribution notice, below)*
```

- **No frontmatter.** The staging writes it: the title is the first `# ` heading, the edit link the file. The title
  is upstream's, made plain: *Stateful Scenarios* is `# Stateful scenarios`, sentence case, no `<br/>`, no
  "MockServer" unless the page is about MockServer itself.
- **No languages line** on a new page. The line (`<!-- languages:begin -->` … `<!-- languages:end -->`) links the
  page's translations and only those, so it is added with the first translation.
- **Sections follow upstream's**, in its order, each upstream `<h2>` a `##`, each `<h3>` a `###`. Upstream's
  collapsible example buttons ("match request by path", "respond with a delay") are each a `###` (or `####` under a
  `###`) in sentence case, the button's text as written, followed by the example's prose and its code tabs. The
  right-hand table of contents lists `##` and `###`, so the catalogue of examples is navigable as upstream's is.
- **Anchors are ours.** A heading's anchor is its slug (`## Request matchers` is `#request-matchers`); upstream's
  `id`s (`#request_matchers`, `#button_match_request_by_path`) are not kept. A link to a section of another page uses
  our slug, and the build fails on one that does not exist.
- **Markdown only.** No HTML elements: upstream's `<span class="inline_code">` is `` `code` ``, its tables Markdown
  tables, its `<ul>`/`<ol>` lists, `&mdash;` a `—`, `-&gt;` in code `->`. The only HTML is the comments this file
  names (tabs, example check). An image is copied, unchanged, from upstream's `images/` into
  `site/src/assets/upstream/` and linked from there (`![…](../../site/src/assets/upstream/<file>)`); there is no other
  kind. A table of contents upstream writes by hand ("On this page") is left out: Starlight draws one.
- **Ends with the attribution notice** when the page is derived from upstream's ([Attribution](#attribution)).

## Wording

- **Ours and theirs.** This server is *mock-server* or *this server*; Java MockServer, upstream's server, is
  *MockServer*. Where upstream writes "MockServer does X" and this server does X, write "mock-server does X" or just
  "the server does X". The clients, the dashboard and the Testcontainers modules are MockServer's, used unchanged:
  say so (*MockServer's Java client*), never present them as this project's. The Helm chart is this project's own
  (`charts/mock-server`, its values named as MockServer's chart names them); MockServer's chart runs this image too.
- **Only what this server does.** Every behaviour a page states is this server's, as you can see it by running the
  example check or by sending the request. Upstream's text is the starting point, never the evidence: a sentence that
  holds only for Java MockServer (a JVM option, an in-JVM API, a log line's exact text) is rewritten for this server
  or marked ([Saying what this server does differently](#saying-what-this-server-does-differently)). Where you
  cannot tell, ask the server, then the code; [`docs/divergences.md`](../docs/divergences.md) lists what is known to
  differ.
- **The version is the pinned one.** Upstream's `{{ site.mockserver_version }}` is the MockServer release
  `oracle.env` pins (`ORACLE_VERSION`, `9.2.0`), for upstream's artifacts (a client's Maven coordinates, an npm
  package). This server's image is written as [Installation](../docs/guide/installation.md) writes it
  (`quay.io/oxidestack/mock-server:<tag>`, the same tag). A feature upstream's site describes that the pinned release
  does not have is not described as present.
- **No internal references.** No ticket, ADR, decision record or worklog number, no internal host and no local path:
  the repository is public, and `make public-check` fails on them.
- **Plain and exact.** Present tense, the reader as *you*, no marketing ("powerful", "over 100 examples"). A number
  (a default, a limit, a status) is one the server gives. Prose lines wrap at 120 columns, as the other pages do.
- **Links** are relative between files: `[Verification](verification.md#verifying-sequences)`,
  `[divergences](../divergences.md)`, `[NOTICE](../../NOTICE)`. A link to a page not written yet would break the
  build, so the page is named by its title in italics, `*Stateful scenarios*`; the change that writes that page turns
  every such mention into a link (`rg -F '*Stateful scenarios*' docs/guide`). Upstream's site is linked only from the attribution notice and
  where a reader needs Java MockServer itself.

## Code examples

### Tabs, one per client

Upstream shows most examples in nine languages, one tab each. A group of tabs is written so that it reads on GitHub as
a list of labelled blocks, and the staging turns it into Starlight's tabs:

````markdown
<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/some/path")
    )
    .respond(
        response()
            .withBody("some_response_body")
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest" : {
    "path" : "/some/path"
  },
  "httpResponse" : {
    "body" : "some_response_body"
  }
}'
```

<!-- /tabs -->
````

- `<!-- tabs -->` and `<!-- /tabs -->` each on a line of their own; each tab starts with a line that is only its
  label in bold, and holds everything up to the next label: code, and prose about that client (upstream's
  "See REST API for full JSON specification" is left out; the [API reference](../docs/guide/api.md) is linked once
  per page instead). At least two tabs; no group inside another.
- **The labels and their order are upstream's:** `Java`, `JavaScript`, `Python`, `Ruby`, `Go`, `.NET`, `Rust`, `PHP`,
  `REST API`, and upstream's own variants where it has them (`Java (lambda)`, `Java: ClientAndServer`,
  `JavaScript: mockserver-node`). The same label is the same tab on every page: a reader who picks *Python* sees
  Python everywhere.
- **The fences' languages:** `java`, `javascript`, `python`, `ruby`, `go`, `csharp`, `rust`, `php`, and `bash` for
  the REST API (a `curl` command). JSON that is not a command is `json`.
- **Every tab upstream shows is ported**, its code as upstream wrote it: the clients are upstream's and their API is
  the same against this server. HTML entities are decoded (`-&gt;` is `->`, `&lt;` is `<`). The Java static imports
  upstream asks readers to add are listed once, at the page's first Java example.
- A tab that only works with Java MockServer (an in-JVM `ClientAndServer` started from MockServer's own jar, a
  JavaScript callback class) is ported with a note in the tab saying what this server needs instead (the
  [Java launcher](../docs/java-launcher.md), a callback plugin); a client feature that cannot work against this
  server is a [difference](#saying-what-this-server-does-differently).
- An example upstream shows in one language only is written as a single block, no tabs.

### The example check

`tools/docs/examples.py` runs a page's examples against a release build of this server, a fresh server per page, its
blocks in the page's order (so one example can build on the one before):

```sh
python3 tools/docs/examples.py --bin <path to a release mock-server> docs/guide/<name>.md
make docs-check      # every page, and the map check, with a release build it makes
```

What it runs, and what a page writes to steer it:

| On the page | What the check does |
| --- | --- |
| A `bash`, `sh` or `shell` block that calls `curl` on `localhost:1080` (or `127.0.0.1:1080`) | runs it in bash, the address replaced by the page's server; every response must be below 400 |
| ` ```bash status=404 ` (`status=201,404`) | the responses must be these, in order (one value: all of them) |
| ` ```json ` | must parse as JSON; a fragment that does not (comments, `...`) is ` ```jsonc ` or ` ```text ` |
| ` ```json expectation ` | must parse, and `PUT /mockserver/expectation` with it must answer 201 |
| ` ```<anything> nocheck ` | not run, and counted; the prose says why it cannot run (a certificate, a second host, Docker) |
| `<!-- example-setup` … `-->` (the closing `-->` on a line of its own) | the lines between run like a shell block, unseen by the reader, their statuses unchecked: a request a verification counts, an expectation the example relies on, a `clear` of one an earlier example made |
| `<!-- example-env: MOCKSERVER_LOG_LEVEL=WARN -->` | the page's server starts with this environment |

- A checked block may run `curl`, `jq` and a few text tools, nothing else: a block that starts Docker or a client is
  not one the check runs, so it calls no `curl` on `localhost:1080`, or it says `nocheck`.
- The info string's words after the language are invisible on GitHub, and the staging removes them from the site.
- Every REST API tab is checked. The other languages are upstream's clients' code, copied; the check does not compile
  them. When you change one, run it if you can and say so in the pull request.
- An example upstream shows against a server it starts on another port is written for `localhost:1080`, the
  server a reader starts from [Getting started](../docs/guide/getting-started.md).

## Saying what this server does differently

Where this server and Java MockServer differ, the page says so where the reader meets it, as a GitHub alert (an aside
on the site), beginning with one of three bold leads:

```markdown
> [!WARNING]
> **Differs from MockServer.** The clock is one per server, not one per process: two servers started in one test
> process are frozen and moved apart. See [the divergences](../divergences.md) ("`TimeService` scope").

> [!WARNING]
> **Not in this server.** A JavaScript template needs a JavaScript engine, which this server never ships (nor does
> MockServer's own image: only MockServer started from its jar with GraalJS runs one). Write the template in
> Velocity or Mustache.
```

| Lead | Alert | When |
| --- | --- | --- |
| `**Differs from MockServer.**` | `> [!WARNING]` | the feature is here and answers otherwise; name the row of [`docs/divergences.md`](../docs/divergences.md) by its *Area*, in quotes, with the link |
| `**Not in this server.**` | `> [!WARNING]` | the feature is not here (a WAR, the Maven plugin, a Java class loaded from the class path): say what to use instead |
| `**Only in this server.**` | `> [!NOTE]` | something this server adds (a memory-bounding property, a Rust-native setting) |

- A difference with no row in `docs/divergences.md` gets one in the same change ("A new difference from MockServer
  is never merged as accepted", CONTRIBUTING), and the pull request says so.
- Behaviour that is the same is not flagged: no "works the same as MockServer" notes.
- `> [!NOTE]`, `> [!TIP]` and `> [!CAUTION]` are also there for what upstream itself marks so; the staging makes
  NOTE and IMPORTANT a note, TIP a tip, WARNING a caution and CAUTION a danger aside.

## Attribution

MockServer's website is licensed under the Apache License 2.0 (MockServer's `LICENSE.md`), and so is anything taken
from it; this project's documentation is licensed under CC BY 4.0 (`LICENSE-docs`). A page derived from upstream's
keeps both: upstream's text stays under Apache-2.0, and the changes made here are licensed under CC BY 4.0, as
Apache-2.0 §4 allows for one's own modifications. Apache-2.0 asks a derived work to carry a copy of the licence (the
repository's [`LICENSE`](../LICENSE)), a notice that it was changed, and the original's attribution notices
([`NOTICE`](../NOTICE) names MockServer's website; upstream ships no NOTICE file of its own). So every derived page
ends with this paragraph, after a `---` rule, naming each upstream page it is derived from by its title and address:

```markdown
---

*Derived from MockServer's documentation, [Getting Started Mocking](https://www.mock-server.com/mock_server/getting_started.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
```

Several upstream pages: `[Title A](…) and [Title B](…)`, or a comma-separated list. `tools/docs/pages.py` checks that
every row of the map whose page exists is named in that page's notice, and nothing else is. A translation keeps the
notice, translated, with the same links.

## Before a page is done

- `make site` builds the site with no broken link or anchor.
- The example check passes on the page, with nothing marked `nocheck` that could run.
- `python3 tools/docs/pages.py` passes: the page's map rows and its notice agree.
- The sidebar names the page.
- `make public-check`, and the commit rules (`tools/lint/commits.py`). The commit names the translations it leaves
  behind ("not yet translated: ru, zh, es").
