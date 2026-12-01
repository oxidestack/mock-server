#!/usr/bin/env python3
"""Check site/upstream-pages.md, the map of MockServer's website onto docs/guide/ (site/WRITING.md, "Attribution").

- Every page of upstream's `mock_server/`, `proxy/` and `where/` is in exactly one row, and every row names one of
  them (when upstream's site is there: `upstream/mockserver/jekyll-www.mock-server.com`, or UPSTREAM_SITE).
- A row names a page of docs/guide/ (with an optional #section) or `—` and a note saying why.
- A page of docs/guide/ is ported once it ends in the attribution notice, and the notice names exactly the upstream
  pages whose rows name that page (upstream's own redirects aside); a page no row derives from has none.
- Every page of docs/guide/ has a row.
- `--strict`: every page a row derives from upstream is ported.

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
SITE = "https://www.mock-server.com/"
DIRS = ("mock_server", "proxy", "where")
ROW = re.compile(r"^\|\s*(?P<upstream>[^|]+?)\s*\|\s*(?P<ours>[^|]+?)\s*\|\s*(?P<note>[^|]*?)\s*\|\s*$")
CODE = re.compile(r"^`([^`]+)`$")
NOTICE = re.compile(r"^\*Derived from MockServer's documentation, ")
DASH = "—"


@dataclass
class Row:
    line: int
    upstream: str | None  # e.g. mock_server/getting_started.html; None for a page of ours alone
    page: str | None  # e.g. docs/guide/getting-started.md; None when dropped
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
            errors.append(f"{where}: a page dropped ({DASH}) says why in its note")
        if upstream is None and page is None:
            errors.append(f"{where}: a row names an upstream page, ours, or both")
        rows.append(Row(n, upstream, page, section, note))
    return rows, errors


def notice_links(text: str) -> list[str] | None:
    """The upstream pages the page's attribution notice names, or None when it has none."""
    paras = re.split(r"\n\s*\n", text.strip())
    for para in paras:
        if NOTICE.match(para):
            return re.findall(r"\]\(" + re.escape(SITE) + r"([^)#\s]+)\)", para)
    return None


def upstream_pages(site: Path) -> list[str]:
    return sorted(f"{d}/{p.name}" for d in DIRS for p in (site / d).glob("*.html"))


def check(rows: list[Row], site: Path | None, strict: bool) -> tuple[list[str], dict[str, int]]:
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
    by_page: dict[str, set[str]] = {}
    for r in rows:
        if r.page and r.upstream and not r.redirect:
            by_page.setdefault(r.page, set()).add(r.upstream)
    ported = pending = 0
    for page in sorted({r.page for r in rows if r.page}):
        path = REPO / page
        want = by_page.get(page, set())
        got = notice_links(path.read_text(encoding="utf-8")) if path.exists() else None
        if not want:
            if got:
                errors.append(f"{page}: its attribution notice names {', '.join(got)}, which no row maps to it")
            continue
        # A page is ported once it carries the notice; until then it is still to write (or, for an existing page of
        # ours, still to merge upstream's into).
        if got is None:
            pending += 1
            if strict:
                errors.append(f"{page}: derived from {', '.join(sorted(want))}; not written yet, or without the attribution notice (site/WRITING.md)")
            continue
        ported += 1
        # Upstream's Jekyll tags have no meaning here and would show on the page as text.
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if "{%" in line:
                errors.append(f"{page}:{n}: a Liquid tag from upstream's site, which this site shows as text")
        if set(got) != want:
            errors.append(
                f"{page}: its attribution notice names {', '.join(sorted(set(got))) or 'nothing'}; "
                f"the map derives it from {', '.join(sorted(want))}"
            )
    # A page of the guide that the map does not name: the map is the list of pages.
    named = {r.page for r in rows if r.page}
    for path in sorted((REPO / "docs" / "guide").glob("*.md")):
        rel = path.relative_to(REPO).as_posix()
        if rel not in named:
            errors.append(f"{rel}: not in site/upstream-pages.md; every page of the guide has its row")
    return errors, {"rows": len(rows), "pages ported": ported, "pages to port": pending}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--strict", action="store_true", help="fail on a page the map derives from upstream that is not ported yet")
    a = p.parse_args(argv)
    rows, errors = read_map(MAP.read_text(encoding="utf-8"))
    site_dir = Path(os.environ.get("UPSTREAM_SITE", REPO / "upstream" / "mockserver" / "jekyll-www.mock-server.com"))
    site = site_dir if (site_dir / "mock_server").is_dir() else None
    more, tally = check(rows, site, a.strict)
    errors += more
    note = "" if site else f" (upstream's site is not at {site_dir}: its pages are not compared)"
    print("docs map: " + ", ".join(f"{n} {k}" for k, n in tally.items()) + note)
    for e in errors:
        print(f"FAIL {e}", file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
