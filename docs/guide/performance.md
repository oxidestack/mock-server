# Performance

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/performance.md) · [中文](../i18n/zh/guide/performance.md) · [Español](../i18n/es/guide/performance.md)
<!-- languages:end -->
How much traffic one mock-server serves, what it costs in CPU and memory, and what to change when an instance is shared
by many suites, sits under a load test, or records large bodies. The measured figures are on the
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page, with the machine, the load and the raw output
of the run; this page explains them and links them.

| Page | Question it answers |
| --- | --- |
| Performance (this page) | How much traffic can one instance **serve** as a mock, and how is it tuned? |
| [Load injection](load-injection.md) | How do I **send** load from the server? |
| [Load injection performance](load-injection-performance.md) | How much load can the server **send**? |
| [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) | The measured figures, with their run |

The examples on this page follow a shared instance that mocks an inventory service for a team's test suites and for
a nightly load test against `GET /inventory/42`.

## Read the figures

For each kind of request, the Benchmarks page gives the requests served a second, the CPU time a request, the latency
at p50, p99 and p99.9, and the memory of the server process and of its container. Each kind of request is measured
with 1 and with 1,000 expectations, at log level `INFO` and at `WARN`, and with the default event log and with
`MOCKSERVER_MAX_LOG_ENTRIES=100000`:

| Row | The request | What it stands for |
| --- | --- | --- |
| `matched` | `GET /e<n-1>`, among expectations `GET /e<i>` | the cheapest request a mock answers |
| `unmatched` | a request no expectation matches | a `404`, with the search for the closest expectation |
| `json` | a JSON body against a JSON body matcher | matching what the code under test posts |
| `headers` | a request matched on its headers | header matching |
| `verify` | `PUT /mockserver/verify` over a full event log | a test's verification |
| `retrieve` | `PUT /mockserver/retrieve` over a full event log | reading back what was received |

[Compared with MockServer](comparison.md) sums the figures up.

## Keep memory bounded

The server holds two things that grow with use: the **expectations**, and the **event log**, which holds every
request received, the expectation it matched and the response sent. The log is what `verify`, `retrieve` and the
[dashboard](dashboard.md) read, so the server keeps it at every log level.

Each is bounded by a count. When the log is full, the oldest entries are dropped to make room, and their memory is
freed at once. A request adds two or three entries (the request, the match result, the response); at `INFO` a request
compared with many expectations adds a match or no-match entry for each of them.

```mermaid
flowchart TD
    accTitle: Where the server's memory goes and what bounds it
    R[GET /inventory/42] --> L[Event log: request, match, response]
    L --> B1{More than maxLogEntries?}
    B1 -->|yes| D[Drop the oldest entries]
    E[PUT /mockserver/expectation] --> X[Expectations]
    X --> B2{More than maxExpectations?}
    B2 -->|yes| V[Drop the oldest expectation]
```

The defaults of both counts follow from the memory the server may use: the container's memory limit when it has one,
else the machine's memory, or a heap size given in `JAVA_TOOL_OPTIONS` (`-Xmx`) when there is one. They are at most
250,000 log entries and 15,000 expectations. Read the values the server is using from its configuration:

```bash
curl -s http://localhost:1080/mockserver/configuration | jq '{maxLogEntries, maxExpectations}'
```

```text
{
  "maxLogEntries": 250000,
  "maxExpectations": 15000
}
```

A log entry takes about 4.6 KiB of resident memory with typical requests, more with large bodies. Size the log to the
memory you give the server: 100,000 entries are about 450 MiB, 40,000 about 180 MiB. For the shared inventory mock in
a 512 MiB container:

```sh
docker run -d -p 1080:1080 --memory 512m \
  -e MOCKSERVER_MAX_LOG_ENTRIES=40000 \
  -e MOCKSERVER_LOG_LEVEL=WARN \
  quay.io/oxidestack/mock-server:9.2.1
```

What else lowers memory:

- **Log level `WARN`.** The per-expectation match and no-match entries are kept only at `INFO` and more verbose levels.
  At `WARN` they are neither made nor kept, so a request against many expectations costs fewer entries and less work.
  What `verify` reads is kept at every level.
- **`maxLoggedBodyBytes`.** Keeps only the first bytes of each logged body. A `verify` that matches on the body then
  sees the shortened body.
- **`maxExpectations`, or `maxExpectationsSizeInBytes`.** Expectations with large bodies hold memory in proportion to
  them; the second bounds them by size instead of count.

`maxEventLogSizeInBytes` does not bound memory, and neither do `disableLogging` and `disableSystemOut`: they silence
the console, and requests are still recorded.

### Watch it

With `metricsEnabled=true`, `GET /mockserver/metrics` reports, in the Prometheus format, the sizes of the event log
and the expectations and the process's resident memory:

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true -->

```bash
curl -s http://localhost:1080/mockserver/metrics | grep -E '^(mock_server_event_log_retained|mock_server_expectations_bytes|process_resident_memory_bytes)'
```

| Metric | What it measures |
| --- | --- |
| `mock_server_event_log_retained_entries` | entries in the event log |
| `mock_server_event_log_retained_bytes` | the bytes they hold |
| `mock_server_expectations_bytes` | the bytes the expectations hold |
| `process_resident_memory_bytes` | the process's resident memory |

`docker stats` shows the container's memory against its limit. A container killed for memory (`"OOMKilled": true`,
exit code 137) needs a smaller `maxLogEntries` or a higher limit. [Observability](observability.md) has every metric.

### Proxied large bodies

A server that proxies and records large bodies, such as LLM completions or file downloads, keeps each body in its log
entries. Bound them with `maxLoggedBodyBytes` and with a `maxLogEntries` sized to the memory, as above.

## When the server gets slow, or connections fail

Start from what you see:

```mermaid
flowchart TD
    accTitle: Finding which limit a slow or failing server has hit
    S{What do you see?} -->|Too many open files| F[File descriptors on that machine]
    S -->|Can't assign requested address| P[Ephemeral ports on the client machine]
    S -->|about 1 s median latency, no errors| Q[Accept queue full during a connection burst]
    S -->|slower and slower, memory rising| M[Event log or expectations too large]
```

The first three are limits of the operating system, on the machine running the server or on the machine sending the
load, whichever reaches its limit first. No server setting changes them. The last is the server's own:
[Keep memory bounded](#keep-memory-bounded).

### Too many open files

Every open TCP connection takes one file descriptor, so the process's open-files limit caps the connections it holds.
The server runs with the limit it is started with, and does not change it. Raise it where the server starts:

- in a systemd unit: `LimitNOFILE=1048576`;
- for a container: `docker run --ulimit nofile=1048576:1048576`; in Kubernetes the runtime's default is usually high
  already;
- on macOS, in the shell that starts the binary: `ulimit -n 65536`.

The error comes from the machine that reports it, not from the server refusing a connection or from the network.

### Can't assign requested address

A connection is identified by source address, source port, destination address and destination port. A load generator
that opens many connections to one server takes a source port from its ephemeral range for each, so that range caps
how many it holds at once:

| Platform | Default range | Connections at once | To widen it |
| --- | --- | --- | --- |
| macOS | 49152–65535 | about 16,000 | `sudo sysctl -w net.inet.ip.portrange.first=32768` |
| Linux | 32768–60999 | about 28,000 | `sysctl -w net.ipv4.ip_local_port_range="10000 65535"`, or `docker run --sysctl net.ipv4.ip_local_port_range="10000 65535"` |

- **Keep the range's start well above the fixed services' ports.** A connection that takes a port a service binds
  later stops that service from binding it. 32768, Linux's default start, is a safe floor.
- **`sysctl -w` lasts until the next reboot.** Make it permanent in `/etc/sysctl.conf` on macOS or a file under
  `/etc/sysctl.d/` on Linux; `docker run --sysctl` applies to that container only.
- **Closed connections hold their port for a while** in `TIME_WAIT`: 30 seconds on macOS (twice `net.inet.tcp.msl`,
  15 seconds), 60 seconds on Linux. A test that closes 10,000 connections and opens 10,000 more needs 20,000 ports.
  On Linux, `net.ipv4.tcp_tw_reuse=1` reuses those sockets for new outbound connections (its default, `2`, does so
  for loopback only). macOS has no such setting: wait between runs.
- **More server ports do not help**: the range is the client's. To go beyond it, add client source addresses
  (loopback aliases) or more machines sending load.

The fix for this error is not the fix for *Too many open files*: apply the one the message names.

### About a second of latency, with no errors

While the server accepts connections, the kernel keeps completed handshakes in a queue until the server takes them.
The server listens with a queue of 1024. The kernel caps it with `net.core.somaxconn` on Linux, `kern.ipc.somaxconn`
on macOS; a container has its own (`docker run --sysctl net.core.somaxconn=16384`). When the queue is full, the
kernel drops the handshake and the client sends it again after its first timeout, about a second on Linux. So a burst
of new connections shows up as a median latency of about one second and no errors. Requests on connections already
open never wait in this queue: keep connections alive in the load generator.

### Slower and slower under sustained load

A full event log costs memory, not pauses: each dropped entry is freed at once. What grows with the number of
expectations is the matching work a request does: from 64 expectations on, the server indexes them by literal path
(below). Look at the memory metrics above, then use these:

| Change | When | What it costs |
| --- | --- | --- |
| lower `maxLogEntries` | memory grows beyond what the server has | less history for `verify`, `retrieve` and the dashboard |
| log level `WARN` | many expectations, high request rates | no per-expectation match entries in the log |
| set `maxLoggedBodyBytes` | large request or response bodies | a `verify` on the body sees it shortened |
| lower `maxExpectations` | expectations hold large bodies | fewer expectations at once |
| raise the container's memory | the defaults it gives keep too little | more memory |

The Benchmarks page measures the server with its default log and with `maxLogEntries=100000`, which shows what the
log's size costs.

### Settings by use

| Use | Settings |
| --- | --- |
| a test suite's mock | the defaults; the container's memory limit sizes the log |
| a long-running shared instance | `maxLogEntries` sized to its memory, `WARN` |
| a load test, or high request rates | `WARN`, a small `maxLogEntries`, `maxLoggedBodyBytes` with large bodies |

## Run more than one node

One node serves a high request rate. For high availability, rolling updates, or more capacity, run several nodes
that share their state. [Centralised deployment](centralised-deployment.md) has the architectures, with Docker
Compose and Helm examples.

### Replicated state

The clustered state backend replicates state across the nodes over JGroups, synchronously: expectations, scenario
state, CRUD data stores and chaos profiles are on every node as soon as a write returns, and an expectation's `times`
limit counts across the cluster. No shared file system is needed, and every image of the server has it. Turn it on
with:

| Property | Environment variable | Default | Set to |
| --- | --- | --- | --- |
| `stateBackend` | `MOCKSERVER_STATE_BACKEND` | `memory` | `infinispan` |
| `clusterEnabled` | `MOCKSERVER_CLUSTER_ENABLED` | `false` | `true` |
| `clusterName` | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | one name, the same on every node |

The event log stays on the node that received each request, so `verify` and `retrieve` see only that node's requests.
To count across the cluster, set `clusterVerifyFanIn=true` and list the other nodes in `clusterVerifyFanInPeers`
(`http://mockserver-1:1080,http://mockserver-2:1080`): each node then asks its peers for their recorded requests.
This applies to verifications by count (`exactly`, `atLeast`, `atMost`); a verification of a sequence and the
dashboard's live traffic stay on one node. When the control plane requires credentials, set
`clusterFanInPeerAuthToken`, the same on every node, to what a node sends its peers (`Bearer <jwt>`); without it the
peers refuse the query and the verification fails.

### A shared file instead

Several independent nodes can share expectations through one read-write file. A node writes the file when its
expectations change and reads it when the file changes, so the others see a change a moment later, not at once. This
suits a few nodes that already share a volume. Every node needs:

- the same file system, read-write: the same machine, NFS, AWS EFS, Azure Files;
- the same [initialization](initializing-expectations.md) and [persistence](persisting-expectations.md) settings, both
  on the one file;
- a port of its own, when they share a machine.

Start each node like this (it starts a server, so the example check does not run it):

```bash nocheck
MOCKSERVER_INITIALIZATION_JSON_PATH=inventory-expectations.json \
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=inventory-expectations.json \
mock-server run -p 1080
```

## How the figures are measured

The repository's `bench/run.sh` produces them ([`bench/README.md`](../../bench/README.md) says how to run it):

- **Each server under the same limits.** This server and the comparison image `oracle.env` pins run in Docker, each
  with 2 CPUs and 1 GiB of memory, on one host, their order alternating between rounds.
- **Load from [oha](https://github.com/hatoo/oha)** over 64 connections.
- **A warm-up before each window**, 20 seconds by default, then three rounds of a measured window.
- **CPU time a request, not only requests a second.** The container's CPU time over the window, divided by the
  requests it served, holds on a shared machine; the request rate depends on what else the machine runs.
- **Everything kept.** The run's time, commit, image digests, machine, load average and every raw reading are published
  with the Benchmarks page (`results-raw.tar.gz`).

Every change is also gated in CI on the instructions and allocations a request takes, against a committed baseline
(`bench/gate.py`). Earlier runs, each with its own method, are logged in [`docs/benchmarks.md`](../benchmarks.md);
compare them with each other, not with the Benchmarks page.

## How the server handles a request

What the figures come from:

- **An asynchronous runtime.** [Tokio](https://tokio.rs) and [hyper](https://hyper.rs) serve every connection from a
  pool of worker threads, one per CPU unless `nioEventLoopThreadCount` sets the number, with no thread per request.
- **An index of expectations.** From 64 expectations on, those with a literal path are indexed by it, and a request is
  compared only with the ones whose path can match it, and with those that cannot be indexed (a regex path). They are
  still compared in match order, so the answer is the one a full scan gives.
- **A snapshot to match against.** A request is matched against a snapshot of the expectations, without a lock, and
  adding or removing an expectation does not wait for requests in flight.
- **Matchers that stop early.** Matching an expectation stops at its first field that does not match.
- **Pooled upstream connections.** Forwarded and proxied requests reuse connections to the upstream server.
- **Timers for delays.** A response delay is a timer, which holds no thread.
- **The event log written in place**, as each request is handled, and freed entry by entry.
- **[mimalloc](https://github.com/microsoft/mimalloc)** as the allocator of the image's static build.

## Reference

The settings that affect throughput and memory. [Configuration](configuration.md) has every property and its
environment variable.

| Property | Default | Effect |
| --- | --- | --- |
| `nioEventLoopThreadCount` | one per CPU | the number of worker threads |
| `maxExpectations` | from memory, at most 15,000 | the expectations held |
| `maxExpectationsSizeInBytes` | `0`, no bound | a bound on the bytes the expectations hold |
| `maxLogEntries` | from memory, at most 250,000 | the event-log entries held |
| `maxLoggedBodyBytes` | `0`, whole bodies | the bytes kept of each logged body |
| `logLevel` | `INFO` | at `WARN`, no per-expectation match entries |
| `maxInboundConnections` | `0`, no limit | the connections served at once |
| `soBacklog` | `1024` | the accept queue's depth, read at start |
| `actionHandlerThreadCount`, `clientNioEventLoopThreadCount`, `webSocketClientEventLoopThreadCount` | — | no effect; the server warns at start when one is set |
