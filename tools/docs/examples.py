#!/usr/bin/env python3
"""Run the documentation's examples against a release build of the server (site/WRITING.md, "Examples").

Every page of the guide (README.md, docs/guide/*.md) is read in order, and on each page that has one:

- a shell block (```bash, ```sh, ```shell) that calls `curl` on localhost:1080 is run, in a fresh server started for
  the page, and every response it gets must be below 400, or the statuses its info string names (```bash
  status=201,404: one per response in order, or a single one for all of them);
- a hidden setup, an HTML comment `<!-- example-setup` ... `-->`, is run the same way at its place on the page,
  for what an example needs but a reader need not see (a request to verify, a second expectation); its statuses
  are not checked, as a request a verification counts is often one no expectation matches;
- a ```json block must parse as JSON; ```json expectation is also sent to PUT /mockserver/expectation, which must
  answer 201;
- ```... nocheck is not run, and the run counts it.

A page's server gets the environment of its `<!-- example-env: NAME=value ... -->` comments. `localhost:1080` and
`127.0.0.1:1080` in a block are the page's server, on a free port. A shell block runs in bash with `set -eo pipefail`
and a PATH that holds `curl`, `jq` and nothing else a page could start a container or a process with: a block that
needs anything else is not an example the check can run, and says so (`nocheck`).

    python3 tools/docs/examples.py --bin target/release/mock-server [docs/guide/x.md ...]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SHELLS = {"bash", "sh", "shell"}
LOCAL = re.compile(r"\b(localhost|127\.0\.0\.1):1080\b")
FENCE = re.compile(r"^(\s*)(`{3,}|~{3,})(.*)$")
SETUP = re.compile(r"^<!-- example-setup\s*$")
ENV = re.compile(r"^<!-- example-env:((?:\s+[A-Za-z_][A-Za-z0-9_]*=\S*)+)\s*-->\s*$")
STATUS = re.compile(r"^EXAMPLE-STATUS (\d{3})$", re.M)
# The commands a shell block may run besides bash's builtins: curl and what reads its output.
TOOLS = ("curl", "jq", "cat", "grep", "sed", "head", "tail", "sleep", "printf", "echo", "test", "base64", "tr", "wc")


@dataclass
class Block:
    """One thing a page asks the check to do, at its line."""

    line: int
    kind: str  # "shell", "json", "expectation", "skipped", "other"
    text: str
    statuses: list[int] | None = None
    hidden: bool = False


@dataclass
class Page:
    path: Path
    blocks: list[Block] = field(default_factory=list)
    env: dict[str, str] = field(default_factory=dict)

    def runs(self) -> bool:
        return any(b.kind in ("shell", "expectation") for b in self.blocks)


def info_words(info: str) -> tuple[str, list[str]]:
    words = info.split()
    return (words[0].lower() if words else ""), words[1:]


def statuses_of(words: list[str], where: str) -> list[int] | None:
    for w in words:
        if w.startswith("status="):
            try:
                return [int(s) for s in w[len("status=") :].split(",")]
            except ValueError:
                raise SystemExit(f"{where}: status= takes HTTP statuses separated by commas, not {w!r}")
    return None


def parse(path: Path, text: str | None = None) -> Page:
    """The page's blocks in order, with what the check does with each."""
    if text is None:
        text = path.read_text(encoding="utf-8")
    page = Page(path)
    lines = text.split("\n")
    i = 0
    while i < len(lines):
        line = lines[i]
        env = ENV.match(line)
        if env:
            for pair in env.group(1).split():
                name, _, value = pair.partition("=")
                page.env[name] = value
            i += 1
            continue
        if SETUP.match(line):
            start = i + 1
            j = start
            while j < len(lines) and lines[j].strip() != "-->":
                j += 1
            if j == len(lines):
                raise SystemExit(f"{path}:{i + 1}: an example-setup comment ends with a line of its own, -->")
            page.blocks.append(Block(start, "shell", "\n".join(lines[start:j]), hidden=True))
            i = j + 1
            continue
        m = FENCE.match(line)
        if not m:
            i += 1
            continue
        indent, fence, info = m.groups()
        start = i + 1
        j = start
        while j < len(lines):
            close = FENCE.match(lines[j])
            if close and close.group(2)[0] == fence[0] and len(close.group(2)) >= len(fence) and not close.group(3).strip():
                break
            j += 1
        body = "\n".join(l[len(indent) :] if l.startswith(indent) else l for l in lines[start:j])
        lang, words = info_words(info)
        where = f"{path}:{start}"
        if "nocheck" in words:
            kind = "skipped"
        elif lang in SHELLS and "curl" in body and LOCAL.search(body):
            kind = "shell"
        elif lang == "json":
            kind = "expectation" if "expectation" in words else "json"
        else:
            kind = "other"
        statuses = statuses_of(words, where)
        if statuses is not None and kind != "shell":
            raise SystemExit(f"{where}: status= is for a shell block that calls curl on localhost:1080")
        page.blocks.append(Block(start, kind, body, statuses))
        i = j + 1
    return page


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Server:
    """A server for one page: started on a free port, stopped after the page."""

    def __init__(self, binary: Path, env: dict[str, str], log: Path):
        self.port = free_port()
        self.log = log.open("wb")
        # Its own working directory, which the CA files it writes land in, and only the environment a server needs
        # plus the page's: the caller's environment may hold API keys (OPENAI_API_KEY and the like) that would send a
        # page's examples to real services.
        self.cwd = Path(tempfile.mkdtemp(prefix="docs-example-server-"))
        base = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "TZ") if k in os.environ}
        self.proc = subprocess.Popen(
            [str(binary), "-serverPort", str(self.port)],
            env={**base, **env},
            cwd=self.cwd,
            stdout=self.log,
            stderr=subprocess.STDOUT,
        )
        deadline = time.monotonic() + 30
        while True:
            if self.proc.poll() is not None:
                raise RuntimeError(f"the server exited with {self.proc.returncode} before it answered (log: {log})")
            try:
                self.request("PUT", "/mockserver/status")
                return
            except (urllib.error.URLError, ConnectionError, OSError):
                if time.monotonic() > deadline:
                    raise RuntimeError(f"the server did not answer within 30 s (log: {log})")
                time.sleep(0.05)

    def request(self, method: str, path: str, body: bytes | None = None) -> tuple[int, bytes]:
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=body, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def stop(self) -> None:
        self.proc.terminate()
        try:
            self.proc.wait(10)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        self.log.close()
        shutil.rmtree(self.cwd, ignore_errors=True)


def tool_dir(tmp: Path) -> Path:
    """A PATH holding only the tools a shell block may use."""
    bin_dir = tmp / "bin"
    bin_dir.mkdir()
    missing = [tool for tool in TOOLS if not shutil.which(tool)]
    if missing:
        sys.exit(f"docs examples: not on PATH: {', '.join(missing)} (the pages' shell blocks use them)")
    for tool in TOOLS:
        (bin_dir / tool).symlink_to(shutil.which(tool))
    return bin_dir


PRELUDE = """set -eo pipefail
curl() { command curl -sS --max-time 20 -w '%{stderr}\\nEXAMPLE-STATUS %{http_code}\\n' "$@"; }
"""


def run_shell(block: Block, server: Server, path_dir: Path, cwd: Path) -> str | None:
    """None when the block ran as the page says, else why not."""
    script = PRELUDE + LOCAL.sub(f"127.0.0.1:{server.port}", block.text) + "\n"
    bash = shutil.which("bash") or "/bin/bash"
    try:
        done = subprocess.run(
            [bash, "-c", script],
            env={"PATH": str(path_dir), "HOME": str(cwd), "LC_ALL": "C"},
            cwd=cwd,
            capture_output=True,
            timeout=120,
        )
    except subprocess.TimeoutExpired:
        return "it did not finish within 120 s"
    out = done.stdout.decode(errors="replace")
    err = done.stderr.decode(errors="replace")
    got = [int(s) for s in STATUS.findall(err)]
    shown = STATUS.sub("", err).strip()
    detail = f"\n    stdout: {out.strip()[:2000]}\n    stderr: {shown[:2000]}"
    if done.returncode != 0:
        return f"it exited with {done.returncode}{detail}"
    if block.hidden:
        return None
    if not got:
        return f"it made no request{detail}"
    want = block.statuses
    if want is None:
        bad = [s for s in got if s >= 400]
        if bad:
            return f"it got {', '.join(map(str, got))}: an example's request answers below 400, or the block names the status it shows (status=...){detail}"
    else:
        expected = want * len(got) if len(want) == 1 else want
        if got != expected:
            return f"it got {', '.join(map(str, got))}, the page says {', '.join(map(str, want))}{detail}"
    return None


def check_page(page: Page, binary: Path, logs: Path, tally: dict[str, int]) -> list[str]:
    failures: list[str] = []
    for b in page.blocks:
        if b.kind == "json":
            try:
                json.loads(b.text)
                tally["json"] += 1
            except json.JSONDecodeError as e:
                failures.append(f"{page.path}:{b.line}: not JSON ({e}); a fragment that is not JSON is ```jsonc or ```text")
        elif b.kind == "skipped":
            tally["skipped"] += 1
    if not page.runs():
        return failures
    rel = page.path.relative_to(REPO) if page.path.is_relative_to(REPO) else page.path
    log = logs / (str(rel).replace("/", "_") + ".log")
    with tempfile.TemporaryDirectory(prefix="docs-examples-") as tmp:
        tmp_path = Path(tmp)
        path_dir = tool_dir(tmp_path)
        try:
            server = Server(binary, page.env, log)
        except RuntimeError as e:
            return failures + [f"{rel}: {e}"]
        try:
            for b in page.blocks:
                if b.kind == "shell":
                    why = run_shell(b, server, path_dir, tmp_path)
                    tally["hidden setups" if b.hidden else "shell blocks"] += 1
                elif b.kind == "expectation":
                    try:
                        body = json.dumps(json.loads(b.text)).encode()
                    except json.JSONDecodeError as e:
                        failures.append(f"{rel}:{b.line}: not JSON ({e})")
                        continue
                    status, answer = server.request("PUT", "/mockserver/expectation", body)
                    why = None if status == 201 else f"PUT /mockserver/expectation answered {status}: {answer.decode(errors='replace')[:2000]}"
                    tally["expectations"] += 1
                else:
                    continue
                if why:
                    failures.append(f"{rel}:{b.line}: {'the hidden setup' if b.hidden else 'the example'} failed: {why}")
        finally:
            server.stop()
    return failures


def pages_of(args: list[str]) -> list[Path]:
    if args:
        return [Path(a).resolve() for a in args]
    return [REPO / "README.md"] + sorted((REPO / "docs" / "guide").glob("*.md"))


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--bin", required=True, type=Path, help="the server binary, a release build")
    p.add_argument("--logs", type=Path, default=REPO / "target" / "docs-examples", help="where each page's server log goes")
    p.add_argument("pages", nargs="*", help="the pages to check (default: README.md and docs/guide/*.md)")
    a = p.parse_args(argv)
    binary = a.bin.resolve()
    if not binary.is_file():
        print(f"{binary}: no server binary there; build one with `cargo build --release --bin mock-server`", file=sys.stderr)
        return 2
    a.logs.mkdir(parents=True, exist_ok=True)
    tally = {"shell blocks": 0, "hidden setups": 0, "expectations": 0, "json": 0, "skipped": 0}
    failures: list[str] = []
    paths = pages_of(a.pages)
    for path in paths:
        failures += check_page(parse(path), binary, a.logs, tally)
    summary = ", ".join(f"{n} {k}" for k, n in tally.items())
    print(f"docs examples: {len(paths)} pages: {summary}")
    for f in failures:
        print(f"FAIL {f}", file=sys.stderr)
    if failures:
        print(f"docs examples: {len(failures)} failed; the servers' logs are in {a.logs}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
