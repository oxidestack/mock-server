"""`tools/ci/release.sh changes <version>`: the chart's `artifacthub.io/changes` (Artifact Hub's changelog of a chart
version), written by `release.sh chart` from CHANGELOG.md's `## [<version>]` section, or for a pre-release without
one, the Unreleased section. Each entry is one change, its kind the section's: Features added, Bug fixes fixed,
Security security, the others (Action required, Performance, Other changes) changed. The introduction and the commit's
scope and hash are left out; a release without a section has none. Needs only sh and awk.
"""

import os
import re
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
RELEASE = os.path.join(ROOT, "tools", "ci", "release.sh")

CHANGELOG = """# Changelog

## Unreleased

An introduction, which is not a change.

### Features

- Not released yet. (chart, 1a2b3c4)

## [9.3.0] - 2026-12-01

An introduction, which is not a change: Artifact Hub lists entries only.

### Action required

- `JAVASCRIPT` templates fail: rewrite them in Velocity. (templates, 28669ea)

### Features

- The chart takes `networkPolicy`, a "policy" for the pods, and
  `extraEnv` # values with a backslash \\ too. (chart, 5b5f0b0)
- Written by hand, without a hash.

### Bug fixes

- A forwarded request keeps its Host header. (74a1619)

### Security

- The image drops a crate with a known advisory. (image, 0b438b8)

### Performance

- Faster matching. (matching, f446c4c)

### Other changes

- The guide says how to cluster.

[9.3.0]: https://github.com/oxidestack/mock-server/compare/v9.2.0...v9.3.0

## [9.2.0] - 2026-11-01

### Features

- Not in 9.3.0.

[9.2.0]: https://github.com/oxidestack/mock-server/compare/v9.1.0...v9.2.0
"""


def changes(version, changelog=CHANGELOG):
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "CHANGELOG.md")
        with open(path, "w", encoding="utf-8") as f:
            f.write(changelog)
        done = subprocess.run(
            ["sh", RELEASE, "changes", version],
            capture_output=True,
            text=True,
            env={**os.environ, "CHANGELOG": path},
        )
    if done.returncode != 0:
        raise AssertionError(f"release.sh changes {version}: exit {done.returncode}: {done.stderr}")
    return done.stdout


class Changes(unittest.TestCase):
    def test_a_section_one_entry_per_change_wrapped_quoted_and_without_hashes(self):
        self.assertEqual(
            changes("9.3.0"),
            "- kind: changed\n"
            '  description: "`JAVASCRIPT` templates fail: rewrite them in Velocity."\n'
            "- kind: added\n"
            '  description: "The chart takes `networkPolicy`, a \\"policy\\" for the pods, and `extraEnv` #'
            ' values with a backslash \\\\ too."\n'
            "- kind: added\n"
            '  description: "Written by hand, without a hash."\n'
            "- kind: fixed\n"
            '  description: "A forwarded request keeps its Host header."\n'
            "- kind: security\n"
            '  description: "The image drops a crate with a known advisory."\n'
            "- kind: changed\n"
            '  description: "Faster matching."\n'
            "- kind: changed\n"
            '  description: "The guide says how to cluster."\n',
        )

    def test_the_section_ends_at_the_next_release(self):
        self.assertEqual(changes("9.2.0"), '- kind: added\n  description: "Not in 9.3.0."\n')

    def test_a_pre_release_without_a_section_carries_the_unreleased_one(self):
        self.assertEqual(changes("9.4.0-rc.1"), '- kind: added\n  description: "Not released yet."\n')

    def test_a_release_without_a_section_has_none(self):
        self.assertEqual(changes("9.9.9"), "")

    def test_the_tree_s_own_unreleased_section_parses(self):
        # Whatever CHANGELOG.md says now, a pre-release's changes are a list of kinds and quoted descriptions: the
        # Unreleased section's, or, right after a release has gathered them, the newest release's.
        with open(os.path.join(ROOT, "CHANGELOG.md"), encoding="utf-8") as f:
            text = f.read()
        out = changes("0.0.0-rc.1", text)
        newest = re.search(r"^## \[(\d+\.\d+\.\d+)\]", text, re.M)
        if not out and newest:
            out = changes(newest.group(1), text)
        lines = out.splitlines()
        self.assertTrue(lines, "no entry from CHANGELOG.md's Unreleased section or its newest release")
        for kind, description in zip(lines[::2], lines[1::2]):
            self.assertRegex(kind, r"^- kind: (added|changed|fixed|security|deprecated|removed)$")
            self.assertRegex(description, r'^  description: ".+"$')


if __name__ == "__main__":
    unittest.main()
