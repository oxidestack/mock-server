#!/usr/bin/env python3
"""Check the guide against its rules and its coverage checklist (site/WRITING.md, site/upstream-pages.md).

The checklist, site/upstream-pages.md:

- Every page of MockServer's website (`mock_server/`, `proxy/` and `where/`) is in exactly one row, and every row
  names one of them (when that website's source is there: `upstream/mockserver/jekyll-www.mock-server.com`, or
  UPSTREAM_SITE).
- A row names the page of ours that covers the topic (with an optional #section), which exists, or `—` and a note
  saying why the topic has none. Every page of docs/guide/ has a row.
- Its list *Still to rewrite* names pages of docs/guide/, each once. `--strict` fails while it names any.

Every page of docs/guide/ not on that list, and every translation of one (docs/i18n/<lang>/guide/), is held to the
rules a page written for this project keeps (site/WRITING.md, "What a page never carries"):

- no attribution notice, no link to or mention of mock-server.com, no image from site/src/assets/upstream/;
- "MockServer", outside code, only on the pages whose subject is the replacement (ALLOWED), and in one paragraph of
  getting-started.md, the statement that this server is a drop-in replacement; a link to one of the ALLOWED pages
  may carry its title anywhere.

A page still on the list keeps its notice accurate while it has one: the notice names exactly the upstream pages whose
rows lead to that page. An image under site/src/assets/upstream/ that no page uses any more fails: delete it.

    python3 tools/docs/pages.py [--strict]
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
MAP = REPO / "site" / "upstream-pages.md"
GUIDE = REPO / "docs" / "guide"
I18N = REPO / "docs" / "i18n"
UPSTREAM_IMAGES = REPO / "site" / "src" / "assets" / "upstream"
SITE = "https://www.mock-server.com/"
DIRS = ("mock_server", "proxy", "where")
ROW = re.compile(r"^\|\s*(?P<upstream>[^|]+?)\s*\|\s*(?P<ours>[^|]+?)\s*\|\s*(?P<note>[^|]*?)\s*\|\s*$")
CODE = re.compile(r"^`([^`]+)`$")
NOTICE = re.compile(r"^\*Derived from MockServer's documentation, ")
TODO_HEADING = "## Still to rewrite"
TODO_ITEM = re.compile(r"^- `(?P<page>[^`]+)`\s*$")
DASH = "—"

# The pages whose subject is the replacement itself: MockServer is named there freely.
ALLOWED = {"client-compatibility.md", "comparison.md", "migrating.md"}
# The page that may say once, in one paragraph, that this server is a drop-in replacement for MockServer.
DROP_IN = "getting-started.md"
ALLOWED_LINK = re.compile(
    r"\[[^\]]*\]\((?:\.\./)*(?:(?:guide/)?(?:" + "|".join(re.escape(p) for p in sorted(ALLOWED)) + r")|divergences\.md)(?:#[^)]*)?\)"
)
NAME = re.compile(r"\bMockServer\b")
FENCE = re.compile(r"^\s*(`{3,}|~{3,})")


@dataclass
class Row:
    line: int
    upstream: str | None  # e.g. mock_server/getting_started.html; None for a page of ours alone
    page: str | None  # e.g. docs/guide/getting-started.md; None when the topic has no page
    section: str | None
    note: str

    @property
    def redirect(self) -> bool:
        return self.note.startswith("Upstream redirect")


def read_map(text: str) -> tuple[list[Row], list[str]]:
    rows: list[Row] = []
    errors: list[str] = []
    for n, line in enumerate(text.split("\n"), 1):
        m = ROW.match(line)
        if not m or set(m.group("upstream")) <= set("-: ") or m.group("upstream") == "Upstream":
            continue
        where = f"site/upstream-pages.md:{n}"
        up, ours, note = m.group("upstream"), m.group("ours"), m.group("note")
        upstream = None
        if up != DASH:
            c = CODE.match(up)
            if not c or not re.fullmatch(r"(mock_server|proxy|where)/[A-Za-z0-9_]+\.html", c.group(1)):
                errors.append(f"{where}: the upstream page is `<mock_server|proxy|where>/<name>.html` or {DASH}, not {up}")
                continue
            upstream = c.group(1)
        page = section = None
        if ours != DASH:
            c = CODE.match(ours)
            if not c:
                errors.append(f"{where}: our page is `docs/guide/<name>.md[#section]` or {DASH}, not {ours}")
                continue
            target, _, section = c.group(1).partition("#")
            page, section = target, (section or None)
            if upstream and not re.fullmatch(r"docs/guide/[a-z0-9-]+\.md", page):
                errors.append(f"{where}: an upstream page maps to `docs/guide/<name>.md`, not {page}")
                continue
        elif not note:
            errors.append(f"{where}: a topic with no page ({DASH}) says why in its note")
        if upstream is None and page is None:
            errors.append(f"{where}: a row names an upstream page, ours, or both")
        rows.append(Row(n, upstream, page, section, note))
    return rows, errors


def read_todo(text: str) -> tuple[list[str], list[str]]:
    """The pages of the list *Still to rewrite*, in order, and what is wrong with it."""
    lines = text.split("\n")
    if TODO_HEADING not in lines:
        return [], []
    pages: list[str] = []
    errors: list[str] = []
    for n, line in enumerate(lines[lines.index(TODO_HEADING) + 1 :], lines.index(TODO_HEADING) + 2):
        if line.startswith("#"):
            break
        if not line.startswith("- "):
            continue
        m = TODO_ITEM.match(line)
        where = f"site/upstream-pages.md:{n}"
        if not m or not re.fullmatch(r"docs/guide/[a-z0-9-]+\.md", m.group("page")):
            errors.append(f"{where}: an item of the list is `docs/guide/<name>.md`, not {line[2:]}")
            continue
        if m.group("page") in pages:
            errors.append(f"{where}: {m.group('page')} is on the list twice")
            continue
        pages.append(m.group("page"))
    return pages, errors


def notice_links(text: str) -> list[str] | None:
    """The upstream pages the page's attribution notice names, or None when it has none."""
    for para in re.split(r"\n\s*\n", text.strip()):
        if NOTICE.match(para):
            return re.findall(r"\]\(" + re.escape(SITE) + r"([^)#\s]+)\)", para)
    return None


def prose(text: str) -> list[tuple[int, str]]:
    """The page's paragraphs outside fenced code and HTML comments, each with its first line, inline code taken out."""
    paras: list[tuple[int, str]] = []
    current: list[str] = []
    start = 0
    fence: str | None = None
    comment = False

    def close() -> None:
        if current:
            paras.append((start, re.sub(r"`[^`\n]*`", "", "\n".join(current))))
            current.clear()

    for n, line in enumerate(text.split("\n"), 1):
        m = FENCE.match(line)
        if fence is not None:
            if m and m.group(1)[0] == fence[0] and len(m.group(1)) >= len(fence) and not line.strip()[len(m.group(1)) :].strip():
                fence = None
            continue
        if m:
            close()
            fence = m.group(1)
            continue
        if comment:
            comment = "-->" not in line
            continue
        if line.lstrip().startswith("<!--"):
            close()
            comment = "-->" not in line
            continue
        if not line.strip():
            close()
            continue
        if not current:
            start = n
        current.append(line)
    close()
    return paras


def rules(rel: str, text: str) -> list[str]:
    """What a page written for this project must not carry (site/WRITING.md, "What a page never carries")."""
    errors: list[str] = []
    name = Path(rel).name
    lines = text.split("\n")
    for n, line in enumerate(lines, 1):
        if "mock-server.com" in line:
            errors.append(f"{rel}:{n}: mock-server.com; a page links this project's own pages, and an example uses example.com")
        if "assets/upstream/" in line:
            errors.append(f"{rel}:{n}: an image from site/src/assets/upstream/; a page draws its own diagram or takes its own screenshot")
        if "{%" in line:
            errors.append(f"{rel}:{n}: a Liquid tag, which the site shows as text")
        if NOTICE.match(line) or "© the MockServer authors" in line:
            errors.append(f"{rel}:{n}: an attribution notice; a page written for this project carries none")
    if name in ALLOWED:
        return errors
    naming = [(n, p) for n, p in prose(text) if NAME.search(ALLOWED_LINK.sub("", p))]
    if name == DROP_IN:
        naming = naming[1:]
    for n, _ in naming:
        errors.append(
            f"{rel}:{n}: names MockServer; a page states this server's behaviour as its own, and the replacement is the "
            f"subject of {', '.join(sorted(ALLOWED))} and docs/divergences.md only"
        )
    return errors


def upstream_pages(site: Path) -> list[str]:
    return sorted(f"{d}/{p.name}" for d in DIRS for p in (site / d).glob("*.html"))


def translations(page: Path) -> list[Path]:
    return sorted(I18N.glob(f"*/guide/{page.name}")) if I18N.is_dir() else []


def check(rows: list[Row], todo: list[str], site: Path | None, strict: bool) -> tuple[list[str], dict[str, int]]:
    errors: list[str] = []
    seen: dict[str, Row] = {}
    for r in rows:
        if r.upstream:
            if r.upstream in seen:
                errors.append(f"site/upstream-pages.md:{r.line}: {r.upstream} is also on line {seen[r.upstream].line}")
            seen[r.upstream] = r
    if site is not None:
        have = set(upstream_pages(site))
        for missing in sorted(have - set(seen)):
            errors.append(f"site/upstream-pages.md: {missing} has no row")
        for extra in sorted(set(seen) - have):
            errors.append(f"site/upstream-pages.md:{seen[extra].line}: {extra} is not a page of upstream's site")

    # Coverage: every topic's page exists, and every page of the guide covers a row.
    for r in rows:
        if r.page and r.page.endswith(".md") and not (REPO / r.page).exists():
            errors.append(f"site/upstream-pages.md:{r.line}: {r.page} does not exist; every topic has a page")
    named = {r.page for r in rows if r.page}
    guide = sorted(GUIDE.glob("*.md"))
    for path in guide:
        rel = path.relative_to(REPO).as_posix()
        if rel not in named:
            errors.append(f"{rel}: not in site/upstream-pages.md; every page of the guide has its row")

    by_page: dict[str, set[str]] = {}
    for r in rows:
        if r.page and r.upstream and not r.redirect:
            by_page.setdefault(r.page, set()).add(r.upstream)
    for page in todo:
        if not (REPO / page).exists():
            errors.append(f"site/upstream-pages.md: {page}, on the list Still to rewrite, does not exist")
    written = 0
    for path in guide:
        rel = path.relative_to(REPO).as_posix()
        text = path.read_text(encoding="utf-8")
        if rel in todo:
            # Not rewritten yet: its notice, while it has one, names exactly the pages its rows lead from.
            got = notice_links(text)
            want = by_page.get(rel, set())
            if got is not None and set(got) != want:
                errors.append(
                    f"{rel}: its attribution notice names {', '.join(sorted(set(got))) or 'nothing'}; "
                    f"the checklist leads to it from {', '.join(sorted(want)) or 'nothing'}"
                )
            for n, line in enumerate(text.split("\n"), 1):
                if "{%" in line:
                    errors.append(f"{rel}:{n}: a Liquid tag, which the site shows as text")
            continue
        written += 1
        errors += rules(rel, text)
        for t in translations(path):
            errors += rules(t.relative_to(REPO).as_posix(), t.read_text(encoding="utf-8"))
    if strict and todo:
        errors.append(f"site/upstream-pages.md: {len(todo)} pages are still to rewrite")

    # An image of MockServer's website that no page uses any more goes.
    if UPSTREAM_IMAGES.is_dir():
        used = "\n".join(
            p.read_text(encoding="utf-8")
            for p in [REPO / "README.md", *guide, *(I18N.glob("*/guide/*.md") if I18N.is_dir() else [])]
        )
        for image in sorted(p for p in UPSTREAM_IMAGES.rglob("*") if p.is_file()):
            rel = image.relative_to(UPSTREAM_IMAGES).as_posix()
            if f"assets/upstream/{rel}" not in used:
                errors.append(f"{image.relative_to(REPO).as_posix()}: no page uses it any more; delete it")
    return errors, {"rows": len(rows), "pages written anew": written, "pages still to rewrite": len(todo)}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--strict", action="store_true", help="fail while a page is still to rewrite")
    a = p.parse_args(argv)
    text = MAP.read_text(encoding="utf-8")
    rows, errors = read_map(text)
    todo, more = read_todo(text)
    errors += more
    site_dir = Path(os.environ.get("UPSTREAM_SITE", REPO / "upstream" / "mockserver" / "jekyll-www.mock-server.com"))
    site = site_dir if (site_dir / "mock_server").is_dir() else None
    more, tally = check(rows, todo, site, a.strict)
    errors += more
    note = "" if site else f" (upstream's site is not at {site_dir}: its pages are not compared)"
    print("docs checklist: " + ", ".join(f"{n} {k}" for k, n in tally.items()) + note)
    for e in errors:
        print(f"FAIL {e}", file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
