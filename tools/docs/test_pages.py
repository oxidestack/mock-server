"""The map check's reading of site/upstream-pages.md and of a page's attribution notice (pages.py)."""

import unittest

from pages import MAP, notice_links, read_map

TABLE = """
| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/a.html` | `docs/guide/a.md` | |
| `mock_server/b.html` | `docs/guide/a.md#b` | Upstream redirect to *A*. |
| `where/c.html` | — | Not published. |
| — | `docs/guide/ours.md` | Ours alone. |
"""


class MapTest(unittest.TestCase):
    def test_rows(self):
        rows, errors = read_map(TABLE)
        self.assertEqual(errors, [])
        self.assertEqual(
            [(r.upstream, r.page, r.section, r.redirect) for r in rows],
            [
                ("mock_server/a.html", "docs/guide/a.md", None, False),
                ("mock_server/b.html", "docs/guide/a.md", "b", True),
                ("where/c.html", None, None, False),
                (None, "docs/guide/ours.md", None, False),
            ],
        )

    def test_a_dropped_page_says_why(self):
        _, errors = read_map("| `where/c.html` | — | |\n")
        self.assertEqual(len(errors), 1)

    def test_an_upstream_page_maps_to_a_guide_page(self):
        _, errors = read_map("| `mock_server/a.html` | `docs/a.md` | |\n")
        self.assertEqual(len(errors), 1)

    def test_the_repositorys_map_reads_without_errors(self):
        rows, errors = read_map(MAP.read_text(encoding="utf-8"))
        self.assertEqual(errors, [])
        self.assertGreater(len(rows), 90)


class NoticeTest(unittest.TestCase):
    def test_the_upstream_pages_a_notice_names(self):
        page = (
            "# A\n\nText.\n\n---\n\n*Derived from MockServer's documentation, [A](https://www.mock-server.com/mock_server/a.html)\n"
            "and [B](https://www.mock-server.com/proxy/b.html), © the MockServer authors, licensed under the\n"
            "[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) ...*\n"
        )
        self.assertEqual(notice_links(page), ["mock_server/a.html", "proxy/b.html"])

    def test_a_page_without_one(self):
        self.assertIsNone(notice_links("# A\n\n[A](https://www.mock-server.com/mock_server/a.html)\n"))


if __name__ == "__main__":
    unittest.main()
