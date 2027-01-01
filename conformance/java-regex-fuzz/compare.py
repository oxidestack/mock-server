#!/usr/bin/env python3
"""Compares the JVM's answers with the port's, counts the cases per construct and lists the differences.

Usage: compare.py CASES JAVA_RESULTS PORT_RESULTS [SHOW]
"""
import collections
import sys


def text(hex_units):
    if hex_units.startswith("@"):
        return hex_units
    return bytes.fromhex(hex_units).decode("utf-16-be", "replace")


def rows(path):
    with open(path, encoding="utf-8") as f:
        for line in f:
            fields = line.rstrip("\n").split("\t")
            yield fields[0], fields[1:]


def differences(java, port):
    """(kind, java's, port's) per observation that differs, and whether either side gave up on one."""
    timeout = False
    if java[0] != port[0]:
        yield "compile", java, port[:2]
        return
    if java[0] == "E":
        if java[1] != port[1]:
            yield "message", text(java[1]), text(port[1])
        return
    if java[0] != "O":
        yield "crash", java, port
        return
    for kind, a, b in zip(("matches", "find", "replaceAll"), java[1:4], port[1:4]):
        if "T" in (a, b) or a == b:
            continue
        # A thrown `matches()` is no match; a thrown search or replacement is compared by its class alone.
        if kind == "matches" and a.startswith("X:") and b == "0":
            continue
        if a.startswith("X:") and b.startswith("X:") and a.split(":")[1] == b.split(":")[1]:
            if a != b:
                yield "exception-message", a, b
            continue
        yield kind, a, b
    replay, walked = port[4], port[5]
    # A thrown `matches()` is no match to the replay and the walk too.
    matches, finds = "0" if java[1].startswith("X:") else java[1], java[2]
    if replay != "-":
        if "T" not in (replay[0], matches) and replay[0] != matches:
            yield "replay-matches", matches, replay[0]
        if replay[1] != "T" and finds != "T" and not finds.startswith("X") and replay[1] != ("1" if finds else "0"):
            yield "replay-find", finds, replay[1]
    if "T" not in (walked, matches) and not matches.startswith("X") and walked != matches:
        yield "walk-matches", matches, walked


def main():
    cases = dict(rows(sys.argv[1]))
    java = dict(rows(sys.argv[2]))
    port = dict(rows(sys.argv[3]))
    show = int(sys.argv[4]) if len(sys.argv) > 4 else 40
    compared = collections.Counter()
    differ = collections.Counter()
    totals = collections.Counter()
    found = []
    for id_, case in cases.items():
        j, p = java.get(id_), port.get(id_)
        if j is None or p is None:
            totals["missing"] += 1
            continue
        if p[0] == "U":
            totals["unrepresentable"] += 1
            continue
        if "T" in j[1:4] or (p[0] == "O" and "T" in p[1:4]):
            totals["timeout (that observation skipped)"] += 1
        tags = case[4].split(",")
        totals["compared"] += 1
        totals["compile errors" if j[0] == "E" else "compiled"] += 1
        compared.update(tags)
        d = list(differences(j, p))
        if d:
            totals["differing"] += 1
            differ.update(tags)
            found.append((id_, case, d))
    print(dict(totals))
    print("construct: compared / differing")
    for tag in sorted(compared):
        print(f"  {tag}: {compared[tag]} / {differ[tag]}")
    print(collections.Counter(kind for _, _, d in found for kind, _, _ in d))
    # The shortest patterns of each kind first: they are the easiest to read causes from.
    shown = collections.Counter()
    for id_, case, d in sorted(found, key=lambda x: len(x[1][1]) + len(x[1][2])):
        kind, a, b = d[0]
        if shown[kind] == show:
            continue
        shown[kind] += 1
        print(f"#{id_} flags={case[0]} pattern={text(case[1])!r} input={text(case[2])!r} rep={text(case[3])!r} "
              f"{[k for k, _, _ in d]} jvm={a!r} port={b!r}")


if __name__ == "__main__":
    main()
