#!/usr/bin/env python3
"""The records translations keep of the original they translate: `<!-- translation of <path>: <sha12> -->`.

The record is the first 12 hex digits of the original's SHA-256; the site marks a translation "may be out of date"
when the original's digest differs. A release moves version strings in an original and in its translations alike, so
the digest moves and the records must follow, or every translation reads as stale.

    python3 tools/docs/translation_records.py --list      list the translations whose original changed since
    python3 tools/docs/translation_records.py --refresh   record the current digest where the original changed
                                                          since the recorded one only in version strings that the
                                                          translation carries too

`image_tag.py --set` uses `refresh_in_step`: a record that was current before it edited an original and its
translation is current again afterwards.
"""

import hashlib
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
RECORD = re.compile(r"^<!-- translation of (\S+): ([0-9a-f]{12}) -->", re.MULTILINE)  # a line of its own
# What a release moves: a version (9.4.1, 9.3.0-rc.1, 1.2.3 in mockserver-x.y.z) and the build hash the reported
# version carries in a `git_hash="..."` sample.
VERSION = re.compile(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.\d+)*)?")
BUILD_HASH = re.compile(r'(git_hash=")[0-9a-f]+(")')


def digest(data):
    return hashlib.sha256(data).hexdigest()[:12]


def translations(root=ROOT):
    """(translation path, original path, recorded digest) for every translation under root."""
    out = []
    paths = list(root.glob("README*.md")) + list((root / "docs" / "i18n").rglob("*.md"))
    for path in sorted(paths):
        m = RECORD.search(path.read_text())
        if m and (root / m.group(1)).is_file():
            out.append((path, m.group(1), m.group(2)))
    return out


def normalise(text):
    """text with every version and build hash replaced by a placeholder."""
    return VERSION.sub("V", BUILD_HASH.sub(r"\1H\2", text))


def tokens(text):
    return set(VERSION.findall(text)) | {m.group(0) for m in re.finditer(r'(?<=git_hash=")[0-9a-f]+', text)}


def version_only(old, new, translation):
    """True when new differs from old only in versions the translation carries too (and not the dropped ones)."""
    if normalise(old) != normalise(new):
        return False
    added, dropped = tokens(new) - tokens(old), tokens(old) - tokens(new)
    have = tokens(translation)
    return added <= have and not (dropped & have)


def revision(original, recorded, root=ROOT):
    """The original's text in the history revision whose digest is recorded, or None."""
    log = subprocess.run(["git", "log", "--format=%H", "--", original], cwd=root, capture_output=True, text=True,
                         check=True).stdout.split()
    for sha in log:
        blob = subprocess.run(["git", "show", f"{sha}:{original}"], cwd=root, capture_output=True, check=True).stdout
        if digest(blob) == recorded:
            return blob.decode()
    return None


def stamp(path, digest_):
    text = path.read_text()
    path.write_text(RECORD.sub(lambda m: f"<!-- translation of {m.group(1)}: {digest_} -->", text, count=1))


def refresh(root=ROOT, write=True):
    """(refreshed, still stale) lists of translation paths; refreshed ones are rewritten when write."""
    done, left = [], []
    for path, original, recorded in translations(root):
        now = digest((root / original).read_bytes())
        if now == recorded:
            continue
        old = revision(original, recorded, root)
        if old is not None and version_only(old, (root / original).read_text(), path.read_text()):
            done.append(path)
            if write:
                stamp(path, now)
        else:
            left.append(path)
    return done, left


def digests(root=ROOT):
    """Original path -> digest of it now, for the originals some translation records."""
    return {original: digest((root / original).read_bytes()) for _, original, _ in translations(root)}


def refresh_in_step(before, edited, root=ROOT):
    """Refresh the records of translations that were current against `before` (original -> digest before an edit)
    and that the edit rewrote (`edited`, a set of paths) together with a changed original. Returns those paths."""
    done = []
    for path, original, recorded in translations(root):
        now = digest((root / original).read_bytes())
        if recorded == before.get(original) and now != recorded and path in edited:
            stamp(path, now)
            done.append(path)
    return done


def main(argv):
    if argv not in (["--list"], ["--refresh"]):
        print(__doc__.strip(), file=sys.stderr)
        return 2
    done, left = refresh(write=argv == ["--refresh"])
    for path in done:
        print(f"{'refreshed' if argv == ['--refresh'] else 'refreshable'}: {path.relative_to(ROOT)}")
    for path in left:
        print(f"stale: {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
