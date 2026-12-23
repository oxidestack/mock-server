"""`tools/ci/release.sh badges <version> <README.md>`: the Version and AppVersion badges helm-docs writes into the
chart's README, set to the released version. The committed README names the committed Chart.yaml's version, and
Artifact Hub shows the README the package carries, so `release.sh chart` rewrites them in the packaged copy. A
pre-release's `-` is `--` in a shields.io badge's text, as helm-docs writes it. Needs only sh, grep and sed.
"""

import os
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
RELEASE = os.path.join(ROOT, "tools", "ci", "release.sh")
README = os.path.join(ROOT, "charts", "mock-server", "README.md")


def line(version, badge, app_version=None, app_badge=None):
    app_version = app_version or version
    app_badge = app_badge or badge
    return (
        f"![Version: {version}](https://img.shields.io/badge/Version-{badge}-informational?style=flat-square) "
        "![Type: application](https://img.shields.io/badge/Type-application-informational?style=flat-square) "
        f"![AppVersion: {app_version}](https://img.shields.io/badge/AppVersion-{app_badge}-informational"
        "?style=flat-square)"
    )


def badges(version, text):
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "README.md")
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        done = subprocess.run(["sh", RELEASE, "badges", version, path], capture_output=True, text=True)
        with open(path, encoding="utf-8") as f:
            return done.returncode, f.read(), done.stderr


class Badges(unittest.TestCase):
    def test_a_release_names_its_version_in_both_badges_and_nothing_else_changes(self):
        text = f"# mock-server\n\n{line('9.2.0', '9.2.0')}\n\nVersion: 9.2.0 in prose stays.\n"
        code, out, err = badges("9.4.1", text)
        self.assertEqual(code, 0, err)
        self.assertEqual(out, f"# mock-server\n\n{line('9.4.1', '9.4.1')}\n\nVersion: 9.2.0 in prose stays.\n")

    def test_a_pre_release_escapes_its_dash_and_replaces_an_escaped_one(self):
        code, out, err = badges("9.5.0-rc.1", line("9.4.0-rc.2", "9.4.0--rc.2"))
        self.assertEqual(code, 0, err)
        self.assertEqual(out, line("9.5.0-rc.1", "9.5.0--rc.1"))

    def test_the_badges_need_not_name_the_same_version_before(self):
        code, out, err = badges("9.4.1", line("9.2.0", "9.2.0", "9.1.0", "9.1.0"))
        self.assertEqual(code, 0, err)
        self.assertEqual(out, line("9.4.1", "9.4.1"))

    def test_a_readme_without_a_badge_fails(self):
        for text in ("# mock-server\n", line("9.2.0", "9.2.0").split(" ![Type")[0] + "\n"):
            code, out, err = badges("9.4.1", text)
            self.assertEqual(code, 1, out)
            self.assertIn("badge", err)

    def test_the_committed_readme_has_both_badges(self):
        with open(README, encoding="utf-8") as f:
            text = f.read()
        code, out, err = badges("9.9.9", text)
        self.assertEqual(code, 0, err)
        self.assertIn("![Version: 9.9.9](https://img.shields.io/badge/Version-9.9.9-informational", out)
        self.assertIn("![AppVersion: 9.9.9](https://img.shields.io/badge/AppVersion-9.9.9-informational", out)


if __name__ == "__main__":
    unittest.main()
