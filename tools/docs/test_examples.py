"""The example check's reading of a page (examples.py): which blocks it runs, with which statuses, in which order."""

import unittest
from pathlib import Path

from examples import parse

PAGE = """# A page

<!-- example-env: MOCKSERVER_LOG_LEVEL=WARN MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES=true -->

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server
```

<!-- example-setup
curl -s localhost:1080/some/path
-->

```bash
curl -X PUT localhost:1080/mockserver/expectation -d '{}'
```

```bash status=404
curl -i localhost:1080/nothing
```

```bash status=201,404
curl -X PUT http://127.0.0.1:1080/mockserver/expectation -d '{}'
curl -i localhost:1080/x
```

```bash nocheck
curl -k https://localhost:1080/needs/a/certificate
```

```json
{"a": 1}
```

```json expectation
{"httpRequest": {"path": "/a"}}
```

```jsonc
{"a": 1} // a comment
```

````markdown
```bash
curl localhost:1080/inside/an/outer/fence
```
````

```java
new MockServerClient("localhost", 1080);
```
"""


class ParseTest(unittest.TestCase):
    def setUp(self):
        self.page = parse(Path("page.md"), PAGE)

    def test_the_blocks_in_order_with_what_is_done_with_each(self):
        self.assertEqual(
            [(b.kind, b.statuses, b.hidden) for b in self.page.blocks],
            [
                ("other", None, False),  # a shell block without curl on localhost:1080 is not run
                ("shell", None, True),
                ("shell", None, False),
                ("shell", [404], False),
                ("shell", [201, 404], False),
                ("skipped", None, False),
                ("json", None, False),
                ("expectation", None, False),
                ("other", None, False),
                ("other", None, False),  # the inner fence is the outer block's text
                ("other", None, False),
            ],
        )

    def test_the_environment_of_the_pages_server(self):
        self.assertEqual(
            self.page.env,
            {"MOCKSERVER_LOG_LEVEL": "WARN", "MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES": "true"},
        )

    def test_a_hidden_setup_is_the_comments_lines(self):
        self.assertEqual(self.page.blocks[1].text, "curl -s localhost:1080/some/path")

    def test_a_block_is_named_by_its_opening_fences_line(self):
        self.assertEqual(self.page.blocks[2].line, 13)

    def test_status_is_only_for_a_shell_block_that_runs(self):
        with self.assertRaises(SystemExit):
            parse(Path("page.md"), "```json status=404\n{}\n```\n")

    def test_an_unclosed_setup_fails(self):
        with self.assertRaises(SystemExit):
            parse(Path("page.md"), "<!-- example-setup\ncurl localhost:1080/x\n")

    def test_a_page_with_nothing_to_run_starts_no_server(self):
        self.assertFalse(parse(Path("page.md"), "```json\n{}\n```\n").runs())
        self.assertTrue(self.page.runs())


if __name__ == "__main__":
    unittest.main()
