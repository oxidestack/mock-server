#!/usr/bin/env python3
"""The comparison of a bench/ab.sh run, from its results.json, as Markdown: each case's rounds side by side, then each
side's median and spread, and head over base as a ratio paired by round.

    python3 bench/ab.py <run directory>

The two measurements of a round follow each other, so their ratio cancels most of a machine's drift. The interval is
the mean of the rounds' ratios with its 95% confidence half-width (Student's t): a difference smaller than the
half-width is not told apart from noise. "busy" is the server's CPUs in use (requests a second times CPU time a
request): well below --cpus, the load generator and not the server set the rate. "unlogged" is, at INFO, the
requests the console does not show: a side that drops more of them does less work a request.
"""
import json
import os
import statistics
import sys

BASE, HEAD = "mock-server (base)", "mock-server"
# Two-sided 95% Student's t by degrees of freedom; beyond the table the last value is a little wide.
T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131,
       2.120, 2.110, 2.101, 2.093, 2.086]
METRICS = [("req/s", "req_per_sec"), ("CPU µs/req", "cpu_us_per_req")]


def spread(values):
    """(max - min) / median, in percent."""
    return (max(values) - min(values)) / statistics.median(values) * 100


def paired(base, head):
    """The mean of head/base - 1 over the rounds, in percent, and its 95% half-width (None for a single round)."""
    changes = [(h / b - 1) * 100 for b, h in zip(base, head)]
    if len(changes) < 2:
        return changes[0], None
    t = T95[min(len(changes) - 2, len(T95) - 1)]
    return statistics.mean(changes), t * statistics.stdev(changes) / len(changes) ** 0.5


def busy(m):
    return m["req_per_sec"] * m["cpu_us_per_req"] / 1e6


def case(key, base, head):
    level, expectations, request = key
    rounds = sorted(base.keys() & head.keys())
    print(f"## {request}, {expectations} expectation(s), {level}\n")
    print("| round | base req/s | head req/s | Δ % | base CPU µs/req | head CPU µs/req | Δ % | busy base / head "
          "| errors base / head | not 2xx base / head | unlogged base / head |")
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    for r in rounds:
        b, h = base[r], head[r]
        cells = [str(r)]
        for _, field in METRICS:
            cells += [f"{b[field]:.1f}", f"{h[field]:.1f}", f"{(h[field] / b[field] - 1) * 100:+.1f}"]
        cells.append(f"{busy(b):.2f} / {busy(h):.2f}")
        # oha aborts the requests in flight when the window ends: those are not failures.
        cells.append(" / ".join(str(sum(n for e, n in m["errors"].items() if "deadline" not in e)) for m in (b, h)))
        cells.append(" / ".join(str(sum(n for c, n in m["status_codes"].items() if c[0] != "2")) for m in (b, h)))
        cells.append(" / ".join("-" if m["unlogged_requests"] is None else str(m["unlogged_requests"]) for m in (b, h)))
        print("| " + " | ".join(cells) + " |")
    print("\n| total | base median | head median | base spread % | head spread % | head/base − 1, paired % "
          "| 95% half-width % |")
    print("|---|---|---|---|---|---|---|")
    for name, field in METRICS:
        b, h = [base[r][field] for r in rounds], [head[r][field] for r in rounds]
        mean, half = paired(b, h)
        print(f"| {name} | {statistics.median(b):.1f} | {statistics.median(h):.1f} | {spread(b):.1f} | {spread(h):.1f} "
              f"| {mean:+.2f} | {'-' if half is None else f'{half:.2f}'} |")
    print()


def main():
    results = json.load(open(os.path.join(sys.argv[1], "results.json")))
    meta, params = results["meta"], results["meta"]["params"]
    print(f"# HTTP/{params.get('http', '1.1')}: base against head\n")
    print(f"{meta['note']} {meta['machine']['cpu_model']}, {meta['machine']['vcpus']} vCPUs; server --cpus "
          f"{params['cpus']}, cpuset {params.get('server_cpuset', 'any')}; load cpuset {params.get('load_cpuset', 'any')}; "
          f"{params['connections']} connections, {params['warmup_s']} s warm-up, {params['duration_s']} s window.\n")
    sides = {}
    for row in results["rows"]:
        key = (row["log_level"], row["expectations"], row["request"])
        sides.setdefault(key, {})[row["server"]] = {m["round"]: m for m in row["rounds"]}
    for key, both in sides.items():
        case(key, both[BASE], both[HEAD])


if __name__ == "__main__":
    main()
