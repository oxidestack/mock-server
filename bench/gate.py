#!/usr/bin/env python3
"""CI's performance gate: instructions and allocations per request of fixed rows, against a committed baseline.

bench/README.md ("The performance gate") says what it measures and why. In short: each row starts the `alloc-count`
build of the binary under Valgrind's Callgrind, creates the row's expectations, warms it up, signals it (SIGUSR1:
Callgrind's counters dumped and zeroed, the allocation counters printed), sends a fixed number of requests one after
another, in turn over CONNECTIONS keep-alive connections, and signals it again. The instructions the second dump counts inside the polls of
the program's tasks, and the difference of the two allocation lines, divided by the requests, are the row's figures.
Both are counts, not times: the same binary on the same image gives the same figures on any machine of the
architecture, so a shared CI runner can hold them to a tolerance a wall clock never could. The runtime's own work
between polls (parking, epoll, the timer wheel) is left out: how often a worker wakes depends on the runner's timing.

    bench/gate.py <binary>                      measure and compare with bench/gate-baseline.json; exit 1 beyond it
    bench/gate.py <binary> --record             measure and write this architecture's baseline (commit the file)
    bench/gate.py <binary> --repeat 3 --no-compare   measure every row three times, to see the spread

Python's standard library only; Valgrind on PATH.
"""

import argparse
import http.client
import json
import os
import platform
import queue
import re
import signal
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASELINE = HERE / "gate-baseline.json"

# The rows: bench/run.sh's data-plane rows (bench/README.md, "The rows"), each at 1 and 1,000 expectations.
REQUESTS = ("matched", "unmatched", "json", "headers")
EXPECTATIONS = (1, 1000)
ROWS = [f"{request}-{n}" for n in EXPECTATIONS for request in REQUESTS]
STATUS = {"matched": 200, "unmatched": 404, "json": 201, "headers": 200}

# The server's configuration: WARN as the rows the benchmark leads Java on; one tokio worker whatever the runner's
# cores, so the connection's task always runs on the same thread (no work stealing, no cross-thread frees); an event
# log of 1,000 entries, which the warm-up fills, so the window runs in the steady state where every request evicts the
# oldest entry (the default bound follows the heap and is never reached in a short run).
# Runs per row for a baseline, and runs again for a row over its tolerance; the lowest figures count.
RECORD_RUNS = 3
RETRIES = 2
# The requests go in turn over this many keep-alive connections, as a client's pool spreads them (bench/run.sh: 64):
# a request then never follows one from its own connection, so state kept per connection or per peer address (a
# cache keyed on the client's port) misses as it does under load instead of hitting every time.
CONNECTIONS = 4

SERVER_ENV = {
    "MOCKSERVER_LOG_LEVEL": "WARN",
    "MOCKSERVER_NIO_EVENT_LOOP_THREAD_COUNT": "1",
    "MOCKSERVER_MAX_LOG_ENTRIES": "1000",
}


# What a row's instructions count: the calls of tokio's task-poll functions, one per task type, each call's cost
# inclusive. Every task the program spawns is polled through one, so this is all of its async work: parsing, matching,
# the reply, the event log. Left out: the worker's scheduling loop, parking, the I/O and timer drivers, whose count
# follows wall time and timing (bench/README.md, "What it counts, and why counts"), and `spawn_blocking` work, whose
# task type is `BlockingTask` like the worker threads themselves (a worker runs inside one, so counting it counts
# everything).
TASK_POLL = "tokio::runtime::task::raw::poll::<"
WORKER_TASK = TASK_POLL + "tokio::runtime::blocking::task::BlockingTask<"


def task_instructions(dump):
    """(instructions inside task polls, all instructions) of a Callgrind dump.

    Callgrind's format: `fn=` names the function whose lines follow, `cfn=` a function it calls, and the line after a
    `calls=` line holds that call's inclusive cost. Names are compressed: `(id) name` the first time, `(id)` after.
    """
    names = {}
    callee = None
    in_call = False
    polls = total = 0
    with open(dump, errors="replace") as lines:
        for line in lines:
            if line.startswith(("fn=", "cfn=")):
                ref = line.split("=", 1)[1].strip()
                m = re.match(r"\((\d+)\)(?: (.*))?$", ref)
                if not m:
                    name = ref
                elif m.group(2):
                    name = names[m.group(1)] = m.group(2)
                else:
                    name = names.get(m.group(1), "")
                if line.startswith("cfn="):
                    callee = name
            elif line.startswith("calls="):
                in_call = True
            elif in_call:
                in_call = False
                if callee.startswith(TASK_POLL) and not callee.startswith(WORKER_TASK):
                    polls += int(line.split()[1])
            elif line.startswith("totals:"):
                total = int(line.split()[1])
    return polls, total


def order_body(order_id):
    """bench/run.sh's order_body: ~4 KiB of compact JSON whose `order.id` is `order_id`."""
    items = ",".join(
        f'{{"sku":"SKU-{i:05d}","name":"Item number {i} with a descriptive name","quantity":{i % 7 + 1},'
        f'"unitPrice":{i + 9}.99,"tags":["standard","warehouse-a"]}}'
        for i in range(29)
    )
    return (f'{{"order":{{"id":"{order_id}","customer":{{"id":"c-1042","name":"Jane Example","email":"jane@example.com"}},'
            f'"items":[{items}],"currency":"EUR","note":"deliver to the back door"}}}}')


def customer_body(customer_id):
    """bench/run.sh's customer_body: ~2 KiB of JSON whose `customer.id` is `customer_id`."""
    addresses = ",".join(
        f'{{"kind":"shipping","line1":"{i + 1} Example Street","city":"Springfield","postcode":"{10000 + i:05d}",'
        f'"country":"DE","primary":{"true" if i == 0 else "false"}}}'
        for i in range(16)
    )
    return (f'{{"customer":{{"id":"{customer_id}","name":"Jane Example","email":"jane@example.com",'
            f'"phone":"+49 30 1234567","tier":"gold","addresses":[{addresses}],"createdAt":"2024-01-31T12:00:00Z"}}}}')


RESPONSE_HEADERS = ('{"Content-Type":["application/json"],"Cache-Control":["no-cache, no-store"],'
                    '"ETag":["\\"33a64df551425fcc\\""],"X-Request-Id":["5d6f1b0e-6c1a-4f43-9b52-3c9e8b8f2a10"],'
                    '"X-Correlation-Id":["b7c2e4a9-0d3f-4e8a-a1c5-7f6b2d9e3c41"],"X-RateLimit-Limit":["1000"],'
                    '"X-RateLimit-Remaining":["999"],"Vary":["Accept-Encoding"]}')


def expectations(request, n):
    """bench/run.sh's expectations(): the JSON array of the row's n expectations."""
    out = []
    for i in range(n):
        if request == "json":
            out.append(f'{{"httpRequest":{{"method":"POST","path":"/orders","body":{{"type":"JSON",'
                       f'"json":{{"order":{{"id":"e{i}"}}}},"matchType":"ONLY_MATCHING_FIELDS"}}}},'
                       f'"httpResponse":{{"statusCode":201,"body":"e{i}"}}}}')
        elif request == "headers":
            out.append(f'{{"httpRequest":{{"method":"GET","path":"/e{i}"}},"httpResponse":{{"statusCode":200,'
                       f'"headers":{RESPONSE_HEADERS},"body":{{"type":"JSON","json":{customer_body(f"e{i}")}}}}}}}')
        else:
            out.append(f'{{"httpRequest":{{"method":"GET","path":"/e{i}"}},"httpResponse":{{"body":"e{i}"}}}}')
    return "[" + ",".join(out) + "]"


def the_request(request, n):
    """(method, path, body, headers) of the row's request: it matches the last expectation, as bench/run.sh's."""
    if request == "json":
        return "POST", "/orders", order_body(f"e{n - 1}").encode(), {"Content-Type": "application/json"}
    if request == "unmatched":
        return "GET", "/none", None, {}
    return "GET", f"/e{n - 1}", None, {}


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Server:
    """The binary under Callgrind, its stderr read line by line for the `alloc-count` lines."""

    def __init__(self, binary, out_dir, tag):
        self.port = free_port()
        self.cg = out_dir / f"{tag}.callgrind"
        for old in out_dir.glob(f"{tag}.callgrind*"):
            old.unlink()
        self.stdout = open(out_dir / f"{tag}.stdout", "wb")
        env = {**os.environ, **SERVER_ENV}
        self.proc = subprocess.Popen(
            ["valgrind", "--tool=callgrind", f"--callgrind-out-file={self.cg}",
             f"--log-file={out_dir / f'{tag}.valgrind.log'}", str(binary), "-serverPort", str(self.port)],
            stdin=subprocess.DEVNULL, stdout=self.stdout, stderr=subprocess.PIPE, env=env)
        self.lines = queue.Queue()
        self.stderr = open(out_dir / f"{tag}.stderr", "wb")
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.proc.stderr:
            self.stderr.write(line)
            self.stderr.flush()
            if line.startswith(b"alloc-count "):
                self.lines.put(line.decode())

    def counters(self, timeout=120):
        """SIGUSR1, then the `alloc-count` line it prints (after Callgrind's dump) as a dict."""
        self.proc.send_signal(signal.SIGUSR1)
        try:
            line = self.lines.get(timeout=timeout)
        except queue.Empty:
            raise SystemExit(f"no alloc-count line within {timeout} s: is the binary built with --features alloc-count?")
        return {k: int(v) for k, v in re.findall(r"(\w+)=(\d+)", line)}

    def last_dump_instructions(self):
        """(instructions inside task polls, all instructions) of Callgrind's newest numbered dump (`<out>.<n>`)."""
        dumps = sorted((int(p.name.rsplit(".", 1)[1]), p) for p in self.cg.parent.glob(self.cg.name + ".*")
                       if p.name.rsplit(".", 1)[1].isdigit())
        if not dumps:
            raise SystemExit(f"no Callgrind dump {self.cg}.<n>: is the server running under Valgrind?")
        polls, total = task_instructions(dumps[-1][1])
        if not polls:
            raise SystemExit(f"no instructions inside {TASK_POLL}...> in {dumps[-1][1]}: did tokio rename its task poll?")
        return polls, total

    def stop(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=60)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
        self.stdout.close()


def connect(port, deadline_s=180):
    deadline = time.monotonic() + deadline_s
    while True:
        try:
            socket.create_connection(("127.0.0.1", port), timeout=1).close()
            return
        except OSError:
            if time.monotonic() > deadline:
                raise SystemExit(f"the server did not listen on {port} within {deadline_s} s")
            time.sleep(0.2)


def send(conn, method, path, body, headers, expect):
    conn.request(method, path, body=body, headers=headers)
    response = conn.getresponse()
    response.read()
    if response.status != expect:
        raise SystemExit(f"{method} {path}: {response.status}, expected {expect}")


def measure(binary, row, out_dir, tag, warmup, requests):
    request, n = row.rsplit("-", 1)
    n = int(n)
    server = Server(binary, out_dir, tag)
    try:
        connect(server.port)
        host = {"Host": f"localhost:{server.port}"}
        # The expectations go over a connection of their own, opened first: the first connection on a local address
        # carries it with its host name (`localhost/127.0.0.1:<port>`, server::name_first_local_address), and that
        # is this one or the server's own startup warm-up, never one of the measured ones.
        setup = http.client.HTTPConnection("127.0.0.1", server.port, timeout=300)
        send(setup, "PUT", "/mockserver/expectation", expectations(request, n).encode(),
             {**host, "Content-Type": "application/json"}, 201)
        setup.close()
        conns = [http.client.HTTPConnection("127.0.0.1", server.port, timeout=300) for _ in range(CONNECTIONS)]
        method, path, body, headers = the_request(request, n)
        headers = {**host, **headers}
        for i in range(warmup):
            send(conns[i % CONNECTIONS], method, path, body, headers, STATUS[request])
        before = server.counters()
        for i in range(requests):
            send(conns[i % CONNECTIONS], method, path, body, headers, STATUS[request])
        after = server.counters()
        instructions, process = server.last_dump_instructions()
        for conn in conns:
            conn.close()
    finally:
        server.stop()
    return {
        "instructions_per_req": round(instructions / requests, 1),
        "allocs_per_req": round((after["allocs"] - before["allocs"]) / requests, 3),
        "process_instructions_per_req": round(process / requests, 1),
    }


def valgrind_version():
    return subprocess.run(["valgrind", "--version"], capture_output=True, text=True, check=True).stdout.strip()


def compare(measured, entry, tolerance):
    """Prints each row against the baseline; returns the rows beyond the tolerance."""
    failed = []
    print(f"{'row':<16} {'instr/req':>12} {'baseline':>12} {'change':>8}   {'allocs/req':>10} {'baseline':>9} {'change':>7}")
    for row, m in measured.items():
        b = entry["rows"].get(row)
        if b is None:
            print(f"{row:<16} {m['instructions_per_req']:>12.1f} {'-':>12} {'':>8}   {m['allocs_per_req']:>10.3f}  (no baseline)")
            failed.append(f"{row}: no baseline")
            continue
        di = m["instructions_per_req"] / b["instructions_per_req"] - 1
        da = m["allocs_per_req"] - b["allocs_per_req"]
        print(f"{row:<16} {m['instructions_per_req']:>12.1f} {b['instructions_per_req']:>12.1f} {di:>+8.2%}   "
              f"{m['allocs_per_req']:>10.3f} {b['allocs_per_req']:>9.3f} {da:>+7.3f}")
        if di > tolerance["instructions_relative"]:
            failed.append(f"{row}: {di:+.2%} instructions per request (tolerance "
                          f"+{tolerance['instructions_relative']:.0%})")
        if da > tolerance["allocs_absolute"]:
            failed.append(f"{row}: {da:+.3f} allocations per request (tolerance +{tolerance['allocs_absolute']})")
        if di < -tolerance["instructions_relative"] or da < -tolerance["allocs_absolute"]:
            print(f"  {row} is cheaper than its baseline beyond the tolerance: record the new baseline "
                  f"(bench/README.md, \"The performance gate\") so the gain is held")
    return failed


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("binary", type=Path, help="the mock-server binary built with --features alloc-count")
    parser.add_argument("--baseline", type=Path, default=BASELINE)
    parser.add_argument("--record", action="store_true", help="write this architecture's baseline instead of comparing")
    parser.add_argument("--no-compare", action="store_true", help="measure only")
    parser.add_argument("--rows", nargs="+", default=ROWS, choices=ROWS)
    parser.add_argument("--repeat", type=int, help="measure every row this many times (default: 1, with --record "
                        f"{RECORD_RUNS}); each row's lowest figures count")
    parser.add_argument("--out", type=Path, default=Path("target/perf-gate"), help="Callgrind dumps, logs, results")
    args = parser.parse_args()

    baseline = json.loads(args.baseline.read_text())
    warmup, requests = baseline["warmup_requests"], baseline["requests"]
    arch = platform.machine()
    args.out.mkdir(parents=True, exist_ok=True)
    version = valgrind_version()
    print(f"{arch}, {version}; per row: {warmup} warm-up requests, then {requests} measured", flush=True)

    runs = {row: [] for row in args.rows}

    def run(rows, times):
        for _ in range(times):
            for row in rows:
                k = len(runs[row]) + 1
                started = time.monotonic()
                figures = measure(args.binary, row, args.out, f"{row}.{k}", warmup, requests)
                runs[row].append(figures)
                print(f"  {row:<16} run {k}: {figures['instructions_per_req']:>12.1f} instr/req "
                      f"{figures['allocs_per_req']:>9.3f} allocs/req  ({time.monotonic() - started:.0f} s)", flush=True)
        (args.out / "results.json").write_text(json.dumps({"arch": arch, "valgrind": version, "runs": runs}, indent=1) + "\n")

    def lowest():
        """Each row's lowest figures over its runs: noise only adds (a rare background wake-up in the window), a
        regression is there in every run."""
        return {row: {"instructions_per_req": min(f["instructions_per_req"] for f in figures),
                      "allocs_per_req": min(f["allocs_per_req"] for f in figures)} for row, figures in runs.items()}

    run(args.rows, args.repeat or (RECORD_RUNS if args.record else 1))
    for row, figures in runs.items():
        if len(figures) > 1:
            instructions = [f["instructions_per_req"] for f in figures]
            allocs = [f["allocs_per_req"] for f in figures]
            print(f"  {row:<16} spread: instructions {(max(instructions) - min(instructions)) / min(instructions):.3%}, "
                  f"allocations {max(allocs) - min(allocs):.3f}")

    if args.record:
        baseline.setdefault("arch", {})[arch] = {"valgrind": version, "rows": lowest()}
        args.baseline.write_text(json.dumps(baseline, indent=1) + "\n")
        print(f"recorded {arch}'s baseline in {args.baseline}")
        return 0
    if args.no_compare:
        return 0
    entry = baseline.get("arch", {}).get(arch)
    if entry is None:
        print(f"no {arch} baseline in {args.baseline}: nothing to compare with")
        return 1
    if entry["valgrind"] != version:
        print(f"note: the baseline was recorded with {entry['valgrind']}, this run uses {version}")
    failed = compare(lowest(), entry, baseline["tolerance"])
    if failed:
        # A row over its tolerance is measured again: a regression stays, a rare outlier does not.
        again = [row for row in runs if any(f.startswith(f"{row}:") for f in failed)]
        print(f"\nmeasuring {', '.join(again)} {RETRIES} more times")
        run(again, RETRIES)
        failed = compare(lowest(), entry, baseline["tolerance"])
    if failed:
        print("\nper-request cost rose beyond the tolerance:\n  " + "\n  ".join(failed))
        print("a deliberate rise is recorded with `bench/gate.py <binary> --record` on x86_64, committed with its reason")
        return 1
    print("\nevery row within its baseline's tolerance")
    return 0


if __name__ == "__main__":
    sys.exit(main())
