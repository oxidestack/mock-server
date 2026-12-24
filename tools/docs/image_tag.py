#!/usr/bin/env python3
"""The image tag the install instructions name, kept to one value: Cargo.toml's `[package]` version.

Every `quay.io/oxidestack/mock-server:<tag>` and its ghcr.io mirror, the chart's `charts/mock-server:<tag>`,
`charts/mock-server --version <tag>` (or `--version <tag>` opening a continued line), `mock-server-<tag>.tgz`, the
Rust Testcontainers example's `with_tag("<tag>")`, and the signing identity's
`release.yml@refs/tags/v<tag>` in the READMEs and the guide (translations included) names that version, so a release
bumps one value, Cargo.toml's, and `--set` carries it into the text. `tools/ci/release.sh check` runs `--check` for a
release, so a tag is never published while the instructions name another.

    python3 tools/docs/image_tag.py --check    list every reference naming another tag; exit 1 when there is one
    python3 tools/docs/image_tag.py --set      rewrite them to Cargo.toml's version

`--set` also refreshes the record (`<!-- translation of ... -->`, translation_records.py) of a translation it rewrote
together with its original, when that record was current before.
"""

import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import translation_records  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[2]
REFERENCE = re.compile(
    r"(?P<head>(?:quay\.io|ghcr\.io)/oxidestack/(?:charts/)?mock-server(?::| --version )|release\.yml@refs/tags/v"
    r"|^\s+--version |with_tag\(\"|mock-server-(?=\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.\d+)*)?\.tgz))"
    r"(?P<tag>\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.\d+)*)?)",
    re.MULTILINE,
)


def version(root=ROOT):
    package = False
    for line in (root / "Cargo.toml").read_text().splitlines():
        if line.startswith("["):
            package = line.strip() == "[package]"
        elif package:
            m = re.fullmatch(r'version = "(.+)"', line.strip())
            if m:
                return m.group(1)
    raise SystemExit("Cargo.toml: no [package] version")


def files(root=ROOT):
    yield from sorted(root.glob("README*.md"))
    yield from sorted((root / "docs" / "guide").rglob("*.md"))
    yield from sorted((root / "docs" / "i18n").rglob("*.md"))


def stale(text, want):
    """(line number, reference) for every reference in text naming a tag other than want."""
    out = []
    for n, line in enumerate(text.splitlines(), 1):
        for m in REFERENCE.finditer(line):
            if m.group("tag") != want:
                out.append((n, m.group(0)))
    return out


def main(argv):
    if argv not in (["--check"], ["--set"]):
        print(__doc__.strip(), file=sys.stderr)
        return 2
    want = version()
    found = 0
    before = translation_records.digests(ROOT) if argv == ["--set"] else {}
    edited = set()
    for path in files():
        text = path.read_text()
        bad = stale(text, want)
        if not bad:
            continue
        found += len(bad)
        if argv == ["--set"]:
            path.write_text(REFERENCE.sub(lambda m: m.group("head") + want, text))
            edited.add(path)
        else:
            for n, ref in bad:
                print(f"{path.relative_to(ROOT)}:{n}: {ref} (Cargo.toml's version is {want})")
    if argv == ["--set"]:
        for path in translation_records.refresh_in_step(before, edited, ROOT):
            print(f"{path.relative_to(ROOT)}: record refreshed")
        print(f"{found} references set to {want}")
        return 0
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
