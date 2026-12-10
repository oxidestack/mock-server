#!/usr/bin/env python3
"""Reads the `RESULT <client> <version> ours=<x> oracle=<y>` lines that tools/clients/matrix.sh printed (one file
per matrix job, in the directories under the argument) and prints the matrix as Markdown: a row per client, a column
per version, each cell `ours/oracle` (pass or fail). Exit 1 when a client that passed against MockServer's own image
failed against this one.

    python3 tools/clients/report.py results/
"""
import pathlib
import re
import sys

LINE = re.compile(r"^RESULT (\S+) (\S+) ours=(pass|fail) oracle=(pass|fail)$", re.M)


def parse(root):
    cells = {}
    for path in sorted(pathlib.Path(root).rglob("*.txt")):
        for client, version, ours, oracle in LINE.findall(path.read_text()):
            cells[(client, version)] = (ours, oracle)
    return cells


def table(cells):
    clients = sorted({c for c, _ in cells})
    versions = sorted({v for _, v in cells}, key=lambda v: [int(p) for p in re.findall(r"\d+", v)])
    out = ["| Client | " + " | ".join(versions) + " |", "| --- |" + " --- |" * len(versions)]
    for client in clients:
        row = []
        for version in versions:
            cell = cells.get((client, version))
            row.append(f"{cell[0]} / {cell[1]}" if cell else "")
        out.append(f"| {client} | " + " | ".join(row) + " |")
    return "\n".join(out)


def regressions(cells):
    """The cells where MockServer's image passed and this project's did not."""
    return sorted(k for k, (ours, oracle) in cells.items() if oracle == "pass" and ours == "fail")


def main(argv):
    cells = parse(argv[1])
    print("Each cell is `this image / MockServer's image`.\n")
    print(table(cells))
    bad = regressions(cells)
    for client, version in bad:
        print(f"\nREGRESSION: {client} {version} passes against MockServer's image and fails against ours")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
