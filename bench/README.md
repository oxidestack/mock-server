# Benchmarks

`bench/run.sh` puts the same HTTP load on mock-server and on the MockServer image `oracle.env` pins, and writes down
what it measured. `bench/startup.sh` times a container's start to its `started on port` line. `bench/gate.py` is
CI's performance gate: instructions and allocations a request against a committed baseline
([The performance gate](#the-performance-gate)).

## Running it

Docker (cgroup v2, the default `json-file` log driver), bash, Python 3 and git; nothing else on the host. It runs on a
plain Ubuntu 24.04 VM, amd64 or arm64, and on a Docker VM on macOS for a smoke test. Run the real benchmark on a VM of
its own: on a shared machine, CPU time a request is the figure to trust, not requests a second.

```sh
make image                                               # ours, as mock-server:latest
RESULTS=site/public/benchmarks/results.json bench/run.sh # the full run: about three hours
```

A smoke test, to see it work end to end in a few minutes:

```sh
IMAGE=mock-server:latest WARMUP=3 DURATION=3 ROUNDS=1 LEVELS=INFO EXPECTATIONS=1 OURS_CONFIGS=default \
  CONTROL_WARMUP=500 CONTROL_CALLS=500 bench/run.sh
```

| Variable | Default | |
| --- | --- | --- |
| `IMAGE` | `mock-server:latest` | our image |
| `CPUS` | `2` | each server's `--cpus` |
| `MEMORY` | `1g` | each server's `--memory`: a Testcontainers host shares its memory with the tests, so neither server gets all of it; the JVM sizes its heap from this limit |
| `CONNECTIONS` | `64` | `oha -c` |
| `WARMUP` | `20` | seconds of the same load before the window; the JVM needs 10-20 s to reach its speed |
| `DURATION` | `15` | seconds of the measured window |
| `ROUNDS` | `3` | rounds; the servers' order alternates between them |
| `LEVELS` | `INFO WARN` | `MOCKSERVER_LOG_LEVEL` of both servers |
| `EXPECTATIONS` | `1 1000` | expectations created before the load |
| `REQUESTS` | `matched unmatched json headers verify retrieve` | the rows: see [The rows](#the-rows) |
| `FILL` | `10000` | `verify`, `retrieve`: orders sent to fill the event log, before the warm-up and again before the window |
| `CONTROL_WARMUP` | `5000` | `verify`, `retrieve`: calls of the warm-up |
| `CONTROL_CALLS` | `5000` | `verify`, `retrieve`: calls of the window |
| `SERVERS` | `oracle ours` | which servers to run |
| `OURS_CONFIGS` | `default;MOCKSERVER_MAX_LOG_ENTRIES=100000` | our configurations, `;`-separated; each `default` or `NAME=VALUE ...` |
| `ORACLE_CONFIGS` | `default` | MockServer's, the same way |
| `METRICS` | `false` | `MOCKSERVER_METRICS_ENABLED` of both servers |
| `HTTP` | `1.1` | `2` or `3`: the load over HTTP/2 or HTTP/3, see [Over HTTP/3](#over-http3) |
| `BASE_IMAGE` | | a second image of ours, measured as the server `base`: see [Comparing two revisions](#comparing-two-revisions) |
| `SERVER_CPUSET`, `LOAD_CPUSET` | | `--cpuset-cpus` of the server and of `oha` |
| `BENCH_PREFIX` | `mock-server-bench` | what the names of the network and containers start with |
| `SETTLE_MAX` | `60` | the longest wait, in seconds, for a console to stop growing |
| `ALLOC_IMAGE` | | an image built with `alloc-count`; adds the allocations a request |
| `MACHINE_KIND` | `Docker host` | how `results.json` names the machine: `cloud VM`, ... |
| `NOTE` | | a sentence `results.json` and the Benchmarks page carry |
| `RUN_DIR` | `bench/runs/<UTC time>` | where the readings go |
| `RESULTS` | | also copy `results.json` there, with the run directory packed beside it as `<name>-raw.tar.gz` |

## The rows

Each row is one kind of request, among `EXPECTATIONS` expectations of its kind; the request matches the last one
created, so a server that tries expectations in order tries them all. Together they cover what an integration test
does with a mock: answer its calls, match what it posts, and tell it afterwards what it received.

| `REQUESTS` | The request | What it models |
| --- | --- | --- |
| `matched` | `GET /e<n-1>`; expectations `GET /e<i>` answered `e<i>` | the floor: the cheapest call a server answers, mostly the kernel's and HTTP's cost |
| `paths` (not in the default) | `GET /p/<8 random digits>`; one expectation for them all, `/p/.*` | a client whose paths hardly repeat, so HTTP/2 and HTTP/3 cannot send the path from their header tables |
| `unmatched` | `GET /none`, answered 404 | a call the test did not expect: the server logs it with its closest expectation |
| `json` | `POST /orders` with a ~4 KiB JSON order whose `order.id` is `e<n-1>`; expectations `POST /orders` with a JSON body matcher `{"order":{"id":"e<i>"}}`, `ONLY_MATCHING_FIELDS`, answered 201 | a service posting a document, told apart from the others by one field of it, as `json(..., ONLY_MATCHING_FIELDS)` expectations do; at 1,000 every request is compared with every expectation's JSON |
| `headers` | `GET /e<n-1>`; each expectation answered 200 with 8 headers (`Content-Type`, `Cache-Control`, `ETag`, request and correlation ids, rate-limit headers, `Vary`) and a ~2 KiB JSON body | a realistic response a client parses: the cost of writing headers and a JSON body instead of two bytes |
| `verify` | `PUT /mockserver/verify`: `POST /orders/00000` at least 3 times | a test's check at its end that a call was made, against an event log a data-plane load filled: every call searches the log |
| `retrieve` | `PUT /mockserver/retrieve?type=REQUESTS` for `POST /orders/00000`: 3 requests of ~4 KiB back | a test reading back what it sent, against the same log |

`verify` and `retrieve` add expectation `POST /orders/[0-9]+`, answered 201, after their `EXPECTATIONS`. Before their
warm-up, and again before their window, `oha` sends `FILL` orders (the `json` row's body) to random paths
`/orders/<4 digits>` and then 3 to `/orders/00000`: more than either server keeps under 1 GiB (both bound the log by
`maxEventLogSizeInBytes` as well as `maxLogEntries`), so each window starts from a full log of orders with the three
the matcher selects among the newest. At `INFO` every verify or retrieve call adds an entry to the log, which pushes
the oldest orders out; a run for a time would leave a fast server searching its own verification records instead of
orders, and in the end losing the three it looks for. So these rows run `CONTROL_WARMUP` and `CONTROL_CALLS` calls,
the same work for both servers, and `retained_fill_requests` records how many orders were still in the log after the
window. Their `req_per_sec` is over a window as long as the server needs for those calls.

A verify that fails is a different and far heavier call (both servers list the log's requests in the failure), so
the matcher's three requests are always there: every `verify` call is answered 202 and every `retrieve` 200.

## What one measurement is

For every round, log level, number of expectations and request, each server (in that round's order) and each of its
configurations:

1. A fresh container of the server, alone on the user-defined bridge network `mock-server-bench` with `--cpus $CPUS`
   and `--memory $MEMORY`, so memory and the event log start empty for every measurement.
2. The row's expectations, created in one `PUT /mockserver/expectation`.
3. `WARMUP` seconds of the load (`verify`, `retrieve`: a fill, `CONTROL_WARMUP` calls and a second fill), then a
   wait until the console stops growing (a server may still be printing the warm-up's requests).
4. The cgroup's `cpu.stat` `usage_usec`, then `DURATION` seconds (`verify`, `retrieve`: `CONTROL_CALLS` calls) of
   `oha` (in a container on the same network, pinned by digest) with `CONNECTIONS` connections, its JSON kept.
5. At the window's end, the server's `VmRSS` and the cgroup's `memory.current`: the steady state.
6. A wait until the console stops growing again, `usage_usec` again, the server's `VmHWM` (the largest of the
   cgroup's processes) and the cgroup's `memory.peak`, and the window's console lines counted. The container is
   removed.

Every request carries `Host: localhost:1080`. Both servers take that name as their own; a name they do not (the
container's name) makes an unmatched request a proxied one under `attemptToProxyIfNoMatchingExpectation`, which is on
by default: a DNS lookup, a connection to itself and a second pass, measured instead of the 404.

The readings come from a probe container (`mock-server-bench-probe`) in the Docker host's PID namespace with the host's
cgroup tree and container logs mounted read-only, so they are the same on a Linux host and under a Docker VM.

## Over HTTP/3

Upstream's `oha` image and binaries are built without HTTP/3, so there the script uses the same `oha` version built
with its `http3` feature ([`oha-http3.Dockerfile`](oha-http3.Dockerfile), built on first use, a few minutes; or
`OHA_IMAGE`).

`HTTP=2` sends the load over HTTP/2 without TLS (prior knowledge), `:authority` from the URL as below.

`HTTP=3` sends the load, its warm-up and the fills with `oha --http-version 3` over QUIC to the server's `http3Port`
(`MOCKSERVER_HTTP3_PORT=1080`, set by the script); the control plane's calls stay on TCP. The server signs its own
certificate, so `oha` runs with `--insecure`. `oha` takes `:authority` from the URL, and a `--host` beside it would be
refused as differing; so the URL is `https://localhost:1080` and `--connect-to` takes it to the server, which sees the
same name as over HTTP/1.1. MockServer's image gets the same
variable, but its rows over HTTP/3 have not been tried: use `SERVERS=ours`, or `base ours`.

## Comparing two revisions

`bench/ab.sh` builds the images of the two revisions [`ab-revisions.env`](ab-revisions.env) names, each from a
`git worktree` of it and from nothing (no shared `target` cache), and runs `run.sh` with `SERVERS="base ours"`: the
two take turns going first. Its defaults: HTTP/3, ten rounds, `matched` and `json` at `WARN` and `INFO`, `--cpus 1`.
[`ab.py`](ab.py) writes `$RUN_DIR/ab.md`: for each case every round's requests a second and CPU time a request on both
sides, each side's median and spread, and head over base paired by round with its 95 % half-width. A difference below
the half-width is noise. `.github/workflows/bench-http3.yml` runs it on one amd64 runner (about two hours) on a push to
a `bench-http3*` branch.

```sh
ROUNDS=2 WARMUP=2 DURATION=3 LTO=thin bench/ab.sh   # a smoke test; `LTO=thin` is for it only
```

## What it writes

Every row runs under the same `--cpus` and `--memory`; each row of `results.json` carries them (`cpus`,
`memory_limit`), as `meta.params` does.

`$RUN_DIR` holds `meta.json` (the commit, the images' ids and digests, the machine: CPU model, vCPUs, memory, arch,
kernel, Docker, cgroup, log driver; the load average at the start, every parameter), `run.log` (the table it prints),
and in `raw/` each measurement's `<tag>.oha.json`, `<tag>.warmup.oha.json` (and the fills') and `<tag>.readings.json`
(cgroup CPU before, at the window's end and once settled; console line counts; VmHWM, memory.peak, VmRSS and
memory.current; the load average before the window).
[`results.py`](results.py) assembles `results.json` from those files alone, so it can be rebuilt
(`python3 bench/results.py <run dir>`):

- `req_per_sec`: `oha`'s requests a second over the window.
- `cpu_us_per_req`: the cgroup's CPU time from the window's start until the console settled after it (the logging a
  server defers is included), over the requests `oha` completed. `cpu_us_per_req_window` in each round stops at the
  window's end instead.
- `p50_ms`, `p99_ms`, `p999_ms`: `oha`'s latency percentiles.
- `rss_mib`: VmHWM, the peak resident memory since the container started. `memory_peak_mib`: the cgroup's
  `memory.peak`.
- `rss_window_end_mib`: VmRSS at the window's end, the steady state with the event log as full as the load left it
  (after 15 s of load every row's log is at its bound). A peak can be a moment; what a test host must keep free for
  a server through a suite is its plateau. `memory_current_window_end_mib`: the cgroup's `memory.current` then.
- `status_codes` (per round), `warmup_status_codes` and, for `verify` and `retrieve`, each fill's: what the server
  answered, to compare between the servers.
- `console_lines`: lines the server printed during the window.
- `unlogged_requests` (at `INFO`): requests completed in the window minus its `received request` lines. MockServer
  records its event log on one thread behind a ring buffer and drops entries when it is full (`Log event ring buffer
  full — dropping`, printed once; `drop_warnings` counts those warnings): those requests are neither printed nor kept
  for verification. Requests still in flight when the window ends are logged but not completed, so a server that
  drops nothing shows zero.
- `allocs_per_req`, `reallocs_per_req`, `alloc_bytes_per_req`: see below.

Each row is the median over its rounds; `rounds` keeps every round's figures and the files they came from.

## Allocations a request

The `alloc-count` Cargo feature (`src/alloc_count.rs`) wraps the binary's allocator in a counter and prints the counts
on `SIGUSR1`. No published image enables it, and a build without it compiles none of it. With `ALLOC_IMAGE` set, the
script runs one more measurement per case of ours with that image, signals it before and after the window and divides
the difference by the requests. The counters are shared atomics, so that image's own throughput is not ours: only its
counts go into `results.json`.

```sh
docker build --build-arg CARGO_FEATURES=alloc-count -t mock-server:alloc-count .
ALLOC_IMAGE=mock-server:alloc-count RESULTS=site/public/benchmarks/results.json bench/run.sh
```

The image profile's fat LTO needs several GiB to link; a Docker VM with too little memory kills the link. The counts
do not depend on it, so such a machine can build the counting image from a copy of the `Dockerfile` with
`ENV CARGO_PROFILE_IMAGE_LTO=thin` before the `cargo auditable build` step.

## The performance gate

`bench/run.sh` takes hours on a machine of its own, so it cannot stop a change. The `perf-gate` job of
`.github/workflows/ci.yml` does: on every push it runs [`gate.py`](gate.py), which measures what a request costs on
the data-plane rows above at `WARN` (`matched`, `unmatched`, `json`, `headers`, each at 1 and 1,000 expectations) and
fails when a row costs more than [`gate-baseline.json`](gate-baseline.json) allows. Speed was not gated before, and
in two months it went from ~12 to ~46 µs a request without anyone noticing.

### What it counts, and why counts

A shared CI runner's wall clock and CPU time vary by tens of percent from run to run, more than any regression worth
catching. Hardware counters (`perf stat -e instructions`) are not exposed on GitHub's hosted runners. So the gate
counts two things that do not depend on the machine:

- **instructions a request**: the server runs under Valgrind's Callgrind, which counts every user-space instruction
  it executes, and the gate takes those executed inside the polls of the program's tokio tasks. The kernel's share
  (a `recvfrom` and a `sendto` a request) is not counted; a change that adds system calls shows only in their
  user-space side, and bench/run.sh's CPU time a request remains the full figure.
- **allocations a request**: the `alloc-count` build's counters (see above), alloc and alloc_zeroed calls.

Every task the program spawns is polled through tokio's `raw::poll::<T>`, one function per task type, and Callgrind
records each call of it with its inclusive cost, so their sum is all of the program's async work: reading and parsing
the request, matching, the reply, the event log, and any task a request spawns. What is left out is the runtime's own
work between polls: the worker's scheduling loop, parking, epoll and the timer wheel. That part does not follow the
request but the clock. How often a worker wakes depends on when the client's next request and the kernel's readiness
events arrive: the same binary measured on two GitHub runners parked its worker 2,355 and 3,985 times over the same
2,000 `json`-1 requests, and counted the whole process at 34,328.6 and 35,237.0 instructions a request (+2.6 %),
while the task polls inside those dumps differed by 0.14 %. `spawn_blocking` work is left out too: its task type,
`BlockingTask`, is the one a worker thread itself runs in. A task that wakes on a timer rather than for a request
would bring the clock back in; during the window today only the connection's task and the signal's are polled.

The server under the gate has one tokio worker, so the connection's task always runs on the same thread: no work
stealing, and no block freed into another thread's mimalloc heap. With two workers, mimalloc's slow paths moved
`headers`-1 by 0.26 % between the two runners.

Both come from one binary, `cargo build --profile perf --features alloc-count`, in the job's pinned image
(`rust:1.98.0-bookworm` by digest, Debian's Valgrind 3.19). Valgrind presents the same CPU to the program on any
host, so glibc picks the same routines, and the same commit gives the same counts on a 2-vCPU runner and on a
32-core VM of the same architecture. The `perf` profile is the image's code generation (fat LTO, one codegen unit)
with its symbols kept for callgrind: the release profile's sixteen units let code added anywhere move the unit
boundaries and the request path's inlining with them (`json`-1000 rose 1.57 % on a change that only touched load
steps: `json_matches`, `Value::eq` and IndexMap's lookups were inlined differently).

### One measurement

For each row `gate.py` starts the binary under `valgrind --tool=callgrind` with
`MOCKSERVER_LOG_LEVEL=WARN`, one tokio worker (`MOCKSERVER_NIO_EVENT_LOOP_THREAD_COUNT=1`, whatever the runner's
cores) and `MOCKSERVER_MAX_LOG_ENTRIES=1000`. It creates the row's expectations (bench/run.sh's, the same bodies),
sends 1,200 warm-up requests, which fill the event log so that the window runs in the steady state where every
request evicts the oldest entry, and signals the server (`SIGUSR1`). In the `alloc-count` build that signal dumps
and zeroes Callgrind's counters (a Valgrind client request, a no-op outside Valgrind) and prints the allocation
counters. Then 2,000 requests, one after another, in turn over four keep-alive connections (`CONNECTIONS`) from a
Python client outside Valgrind, and a second signal. Four, not one: under load a client's pool spreads its requests over
many connections, each from its own port, so a request seldom follows one from its own connection. On one connection a
cache kept per thread and keyed on the peer address hit on every request; under bench/run.sh's 64 connections it
missed on nearly every one and cost `unmatched`-1000 3.3 µs a request (19 %) that the gate, counting the hits, showed
as a gain. Changing `CONNECTIONS` is a new baseline. The instructions inside task polls in the second dump and the difference
of the two allocation lines, each divided by 2,000, are the row's figures; `results.json` also keeps the whole
process's count (`process_instructions_per_req`), which is not compared. A row takes 5-50 s (`json`-1000); the job
about 15 minutes, most of it the release build.

### Spread and tolerance

Counted inside task polls, the same binary on two GitHub runners differs by 0.26 % at most (`headers`-1, with the two
workers the gate had then; 0.14 % on `json`-1, whose whole-process count differed by 2.6 %). With one worker, four
CI runs on x86_64 agree within 0.23 % on every row (`unmatched`), 0.11 % on `json`-1000 for the same code. With one worker, on
aarch64 (a native container, eight runs of every row, five on an idle machine and three with every CPU busy under
`stress-ng`), every row varies by at most 0.12 %, `json`-1 by 0.35 %: there its 4 KiB body arrives in one read or
two. On the runners it always came in one. Allocations a request do not vary at all (each row allocates a whole
number of times a request). The counting build uses mimalloc, the image's allocator, on every target: with glibc's
malloc one row (`headers`-1) cost 6-7 % more in one run out of five, inside malloc's own consolidation. The count is
read from the dump's call records, not from its `summary:` line: on aarch64 that line sometimes carried about
11.5 million instructions that no function in the dump accounts for (+15-20 % a request, one run in ten). Hence
the tolerance in `gate-baseline.json`:

- instructions: **+1 %** over the baseline fails the row, nearly three times the widest spread (0.35 %, `json`-1 on
  aarch64) and four times the widest on the x86_64 runners;
- allocations: **+0.5** a request fails it, so a single new allocation on the path fails the gate.

A `std::hint::black_box(Box::new(0u64))` at the top of `dataplane::handle_inline` fails every row on allocations
(+1.000) and raises instructions by 0.5-1.1 % (aarch64): above the spread everywhere, over the instructions'
tolerance on the rows where one allocation weighs most.

Each row's lowest figures over its runs count (noise only adds). A row over its tolerance is measured twice more
before the gate fails, so a rare outlier does not fail a change and a regression, there in every run, still does. A
row cheaper than its baseline beyond the tolerance passes, with a note asking for a new baseline, so that the gain is
held from then on. A baseline takes the lowest of three runs (`--record`).

### The baseline

`gate-baseline.json` holds one figure pair per row for `x86_64`, the runner's architecture, with the Valgrind it was
counted with. It changes only by a commit that says why. To record it, on any x86_64 machine with Docker (a dc-pool
VM; the Mac must not emulate amd64), from the repository's root:

```sh
docker run --rm -v "$PWD:/src" -w /src rust:1.98.0-bookworm@sha256:82150a52ec202c1b14d7817e14516c392bb7f5cfebd88f1ed531cb37ebd39922 \
  bash -c 'apt-get update -qq && apt-get install -y -qq --no-install-recommends valgrind python3 >/dev/null &&
           cargo build --locked --profile perf --features alloc-count --bin mock-server &&
           python3 bench/gate.py target/perf/mock-server --record'
```

or take the `results.json` of the `perf-gate` artifact a CI run keeps. The same command without `--record` is the
gate as CI runs it; `--repeat 3 --no-compare` measures every row three times and prints the spread, which works on an
arm64 machine too (its counts differ from x86_64's and have no baseline). The image's digest and `warmup_requests`,
`requests` in the baseline are part of the measurement: changing any of them is a new baseline.

## Publishing a run

The Benchmarks page of the site is generated from `site/public/benchmarks/results.json`, and links the
`results-raw.tar.gz` beside it (`site/README.md`, "The Benchmarks page"). Run with
`RESULTS=site/public/benchmarks/results.json`, commit both files, and build the site.
