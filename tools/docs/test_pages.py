"""The guide's checks (pages.py): the coverage checklist, the list of pages still to rewrite, and the rules a page
written for this project keeps."""

import unittest

from pages import MAP, check, notice_links, prose, read_map, read_todo, rules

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

    def test_a_topic_with_no_page_says_why(self):
        _, errors = read_map("| `where/c.html` | — | |\n")
        self.assertEqual(len(errors), 1)

    def test_an_upstream_page_maps_to_a_guide_page(self):
        _, errors = read_map("| `mock_server/a.html` | `docs/a.md` | |\n")
        self.assertEqual(len(errors), 1)

    def test_the_repositorys_checklist_reads_without_errors(self):
        text = MAP.read_text(encoding="utf-8")
        rows, errors = read_map(text)
        self.assertEqual(errors, [])
        self.assertGreater(len(rows), 90)
        _, errors = read_todo(text)
        self.assertEqual(errors, [])

    def test_the_repository_passes(self):
        # The same check CI runs (without MockServer's website to compare the rows with): every page written anew
        # keeps the rules, every row's page exists, no image of that website is left unused.
        text = MAP.read_text(encoding="utf-8")
        rows, _ = read_map(text)
        todo, _ = read_todo(text)
        errors, _ = check(rows, todo, None, strict=False)
        self.assertEqual(errors, [])


class TodoTest(unittest.TestCase):
    def test_the_list(self):
        text = "# M\n\n## Still to rewrite\n\nWhy.\n\n- `docs/guide/a.md`\n- `docs/guide/b.md`\n\n## After\n\n- `docs/guide/c.md`\n"
        self.assertEqual(read_todo(text), (["docs/guide/a.md", "docs/guide/b.md"], []))

    def test_a_page_twice_or_not_a_guide_page(self):
        text = "## Still to rewrite\n\n- `docs/guide/a.md`\n- `docs/guide/a.md`\n- `README.md`\n"
        pages, errors = read_todo(text)
        self.assertEqual(pages, ["docs/guide/a.md"])
        self.assertEqual(len(errors), 2)

    def test_no_list_is_an_empty_one(self):
        self.assertEqual(read_todo("# M\n"), ([], []))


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


class RulesTest(unittest.TestCase):
    def errors(self, text, name="docs/guide/stateful-scenarios.md"):
        return rules(name, text)

    def test_a_clean_page(self):
        page = (
            "# Stateful scenarios\n\nThe server keeps a state per scenario.\n\n"
            "```java\nnew MockServerClient(\"localhost\", 1080);\n```\n\n"
            "Send the `X-MockServer-Namespace` header, or read [Moving from MockServer](migrating.md).\n"
        )
        self.assertEqual(self.errors(page), [])

    def test_naming_mockserver_in_prose(self):
        errors = self.errors("# A\n\nUnlike MockServer, the server keeps one clock.\n")
        self.assertEqual(len(errors), 1)
        self.assertIn(":3:", errors[0])

    def test_a_differs_alert(self):
        errors = self.errors("# A\n\n> [!WARNING]\n> **Differs from MockServer.** The clock is one per server.\n")
        self.assertEqual(len(errors), 1)

    def test_code_and_comments_are_not_prose(self):
        page = "# A\n\n<!-- MockServer -->\n\n~~~text\nMockServer\n~~~\n\nThe `MockServer` header.\n"
        self.assertEqual(self.errors(page), [])

    def test_a_link_to_an_allowed_page_may_carry_its_title(self):
        page = "# A\n\nSee [Compared with MockServer](comparison.md#memory) and [the list](../divergences.md).\n"
        self.assertEqual(self.errors(page), [])

    def test_the_allowed_pages(self):
        self.assertEqual(self.errors("# A\n\nMockServer does X.\n", "docs/guide/migrating.md"), [])
        self.assertEqual(self.errors("# A\n\nMockServer does X.\n", "docs/i18n/ru/guide/comparison.md"), [])

    def test_getting_started_names_it_in_one_paragraph(self):
        one = "# G\n\nmock-server is a drop-in replacement for MockServer,\nwhich MockServer's clients use.\n"
        self.assertEqual(self.errors(one, "docs/guide/getting-started.md"), [])
        two = one + "\nMockServer again.\n"
        self.assertEqual(len(self.errors(two, "docs/guide/getting-started.md")), 1)

    def test_mock_server_com_anywhere(self):
        page = '# A\n\n```bash\ncurl -H "Location: https://www.mock-server.com" x\n```\n'
        self.assertEqual(len(self.errors(page)), 1)

    def test_an_upstream_image(self):
        self.assertEqual(len(self.errors("# A\n\n![x](../../site/src/assets/upstream/x.png)\n")), 1)

    def test_an_attribution_notice(self):
        page = "# A\n\n---\n\n*Derived from MockServer's documentation, [A](x), © the MockServer authors.*\n"
        self.assertTrue(any("attribution notice" in e for e in self.errors(page)))


class ProseTest(unittest.TestCase):
    def test_paragraphs_with_their_first_line(self):
        text = "# T\n\nOne\ntwo `x`.\n\n```sh\ncode\n```\nThree.\n"
        self.assertEqual(prose(text), [(1, "# T"), (3, "One\ntwo ."), (9, "Three.")])


if __name__ == "__main__":
    unittest.main()
