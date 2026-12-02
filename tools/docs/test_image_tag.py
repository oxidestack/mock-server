import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import image_tag  # noqa: E402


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


if __name__ == "__main__":
    unittest.main()
