import os
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import image_tag  # noqa: E402
import translation_records  # noqa: E402


class Stale(unittest.TestCase):
    def test_every_form_is_read(self):
        text = "\n".join([
            "docker run quay.io/oxidestack/mock-server:9.2.0-rc.1",
            "docker pull ghcr.io/oxidestack/mock-server:9.1.0",
            "helm install x oci://quay.io/oxidestack/charts/mock-server --version 9.2.0-rc.2",
            "cosign verify quay.io/oxidestack/charts/mock-server:9.2.0-rc.1",
            "  --version 9.2.0-rc.1 -f values.yaml",
            "helm push mock-server-9.2.0-rc.1.tgz oci://registry",
            '.with_tag("9.2.0-rc.1")',
            "release.yml@refs/tags/v9.2.0-rc.1",
        ])
        self.assertEqual(len(image_tag.stale(text, "9.3.0")), 8)
        self.assertEqual(image_tag.stale(text.replace("9.2.0-rc.1", "9.3.0").replace("9.1.0", "9.3.0")
                                         .replace("9.2.0-rc.2", "9.3.0"), "9.3.0"), [])

    def test_the_package_name_is_kept(self):
        text = "helm push mock-server-9.2.0-rc.1.tgz oci://registry"
        got = image_tag.REFERENCE.sub(lambda m: m.group("head") + "9.3.0", text)
        self.assertEqual(got, "helm push mock-server-9.3.0.tgz oci://registry")

    def test_other_versions_are_not_read(self):
        text = "dotnet add package MockServerClient --version 9.2.0\nmockserver/mockserver:5.15.0"
        self.assertEqual(image_tag.stale(text, "9.3.0"), [])

    def test_the_tree_names_cargo_toml_s_version(self):
        self.assertEqual(image_tag.main(["--check"]), 0)


class Records(unittest.TestCase):
    def tree(self, tmp, tag="9.4.0"):
        root = pathlib.Path(tmp)
        (root / "docs" / "i18n" / "ru").mkdir(parents=True)
        (root / "Cargo.toml").write_text('[package]\nversion = "9.4.1"\n')
        (root / "README.md").write_text(f"docker run quay.io/oxidestack/mock-server:{tag}\n")
        d = translation_records.digest((root / "README.md").read_bytes())
        (root / "README.ru.md").write_text(
            f"<!-- translation of README.md: {d} -->\nзапуск quay.io/oxidestack/mock-server:{tag}\n")
        return root

    def test_set_refreshes_a_current_record_with_its_original(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.tree(tmp)
            before = translation_records.digests(root)
            edited = set()
            for path in root.glob("README*.md"):
                path.write_text(path.read_text().replace("9.4.0", "9.4.1"))
                edited.add(path)
            done = translation_records.refresh_in_step(before, edited, root)
            self.assertEqual(done, [root / "README.ru.md"])
            (path, original, recorded), = translation_records.translations(root)
            self.assertEqual(recorded, translation_records.digest((root / original).read_bytes()))

    def test_set_leaves_a_stale_record_stale(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.tree(tmp)
            tr = root / "README.ru.md"
            tr.write_text(tr.read_text().replace(translation_records.translations(root)[0][2], "0" * 12))
            before = translation_records.digests(root)
            for path in root.glob("README*.md"):
                path.write_text(path.read_text().replace("9.4.0", "9.4.1"))
            self.assertEqual(translation_records.refresh_in_step(before, {tr}, root), [])
            self.assertIn("0" * 12, tr.read_text())

    def test_only_version_changes_are_refreshable(self):
        old = "image 9.4.0, mockserver-netty-9.4.0.jar\nprose\n"
        self.assertTrue(translation_records.version_only(old, old.replace("9.4.0", "9.4.1"), "9.4.1"))
        self.assertFalse(translation_records.version_only(old, old.replace("9.4.0", "9.4.1"), "9.4.0"))
        self.assertFalse(translation_records.version_only(old, old.replace("prose", "more prose"), "9.4.0"))
        build = 'x{git_hash="985e344c",version="9.4.1"}'
        self.assertTrue(translation_records.version_only(build, build.replace("985e344c", "40f5b502"), build.replace("985e344c", "40f5b502")))

    def test_a_record_inside_prose_is_not_a_record(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.tree(tmp)
            (root / "docs" / "i18n" / "README.md").write_text("Use `<!-- translation of README.md: 1a2b3c4d5e6f -->`.\n")
            self.assertEqual(len(translation_records.translations(root)), 1)


if __name__ == "__main__":
    unittest.main()
