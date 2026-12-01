# Performance

How much traffic one instance of this server serves as a mock, what it costs in CPU and memory, and how to tune it. The
figures are this server's own, measured against MockServer's image on the same machine, and published on the
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page with the machine, the load and the raw output
of the run; this page explains them and links them, and does not copy them.

| Page | Question it answers |
| --- | --- |
| [Performance](performance.md) | How much traffic can one instance **serve** as a mock? |
| [Load injection](load-injection.md) | How do I **drive** load from the server? |
| [Load injection performance](load-injection-performance.md) | How much load can the server **inject**? |
| [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) | The measured figures, with their run |

> [!WARNING]
> **Differs from MockServer.** MockServer's page publishes its own figures: a healthy ceiling in requests a second on
> six cores, latency percentiles, a hardware matrix, matcher-scaling and per-action charts, and older Apache Bench and
> Locust runs. Those are MockServer's JVM's and are not repeated here. This project measures this server and MockServer
> side by side under the same limits, and the Benchmarks page is where those numbers are.

## Performance at a glance

The [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page shows, for each kind of request and each
configuration, the requests a second, the CPU time a request, the latency percentiles (p50, p99, p99.9) and the memory
of both servers, and the ratio between them. Its run is the newest full run on record of the repository's
`bench/run.sh`: both images in Docker, each limited to 2 CPUs and 1 GiB of memory, load from
[oha](https://github.com/hatoo/oha) with 64 connections, three rounds of a measured window after a warm-up long enough
for the JVM to reach its speed. [Compared with MockServer](comparison.md) sums the figures up.

The kinds of request (`bench/README.md`, "The rows") cover what an integration test does with a mock:

| Row | The request | What it models |
| --- | --- | --- |
| `matched` | `GET /e<n-1>` among `GET /e<i>` expectations | the cheapest call a server answers |
| `unmatched` | a request no expectation matches | the `404` and its closest-match work |
| `json` | a JSON body matched against a JSON body matcher | matching what the code under test posts |
| `headers` | a request matched on its headers | header matching |
| `verify` | `PUT /mockserver/verify` over a filled event log | a test's verification |
| `retrieve` | `PUT /mockserver/retrieve` over a filled event log | reading back what was received |

each with 1 and with 1,000 expectations, at `INFO` and at `WARN`, and this server both with its defaults and with
`MOCKSERVER_MAX_LOG_ENTRIES=100000`.

## What makes the server scale

The throughput and latency come from a few design choices:

- **[Tokio](https://tokio.rs) and [hyper](https://hyper.rs)** — an asynchronous runtime and HTTP implementation. A
  pool of worker threads, one per CPU by default, handles many thousands of concurrent connections without a thread
  per request. `nioEventLoopThreadCount` sets the number of workers, as it sets MockServer's Netty event-loop threads.
- **Candidate-matching index** — from 64 expectations on, expectations with a literal path are indexed by that path,
  so a request is compared only with the expectations whose path can match it, and with those that cannot be indexed
  (a regex path, for example). The candidates are still visited in match order, so the result is a full scan's.
  Below 64, every expectation is evaluated, as MockServer does below its `candidateIndexThreshold`.
- **A copy-on-write expectation list** — a request matches against a shared snapshot of the list, taking no lock of the
  store while its matchers run, and a change to the expectations does not wait for requests in flight.
- **Forward-proxy connection pooling** — connections to upstream servers are pooled and reused, avoiding per-request
  connection set-up and ephemeral-port exhaustion under sustained forwarding.
- **Fail-fast matchers** — request matching stops at the first field that does not match, so a non-matching
  expectation is rejected as cheaply as possible.
- **A bounded in-memory log** — the event log holds at most `maxLogEntries` entries, so memory stays bounded under
  sustained load ([Memory tuning guide](#memory-tuning-guide)).
- **Timers, not threads, for delays** — a response delay is a timer on the runtime, so simulated latency holds no
  thread.
- **[mimalloc](https://github.com/microsoft/mimalloc)** — the image's static musl build allocates with mimalloc,
  because musl's own allocator takes one global lock.

> [!NOTE]
> **Only in this server.** MockServer records events through an LMAX Disruptor ring buffer, off the request path, and
> needs a JVM garbage collector to reclaim what the log drops. This server records each entry as it handles the
> request and frees an entry when it is dropped: there is no ring to fill and no collector to pause.

## How the server is performance tested

The figures are produced by `bench/run.sh` (its [README](../../bench/README.md) says how to run it). A few principles
make them comparable:

- **The same load on both servers.** Each row runs against this server and against MockServer's image `oracle.env`
  pins, under the same `--cpus` and `--memory` limits, on the same Docker host, alternating their order between rounds.
- **A warm-up before the window.** Each row's load runs for a warm-up (20 s by default) before the measured window, so
  the JVM's JIT has reached its speed when MockServer is measured.
- **CPU time a request, not only requests a second.** The container's CPU time over the window divided by the requests
  served is the figure to trust on a shared machine; requests a second depends on what else the machine does.
- **Everything recorded.** The run's time, commit, image digests, machine, load average and every raw reading are kept,
  and published with the Benchmarks page (`results-raw.tar.gz`).

CI also gates every change on instructions and allocations a request against a committed baseline (`bench/gate.py`).

## Detailed results

The [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page has the results of every row: requests a
second, CPU time a request, p50 / p99 / p99.9 latency, the server process's peak and steady-state memory and the
container's, with MockServer's beside them. The historical measurements kept in
[`docs/benchmarks.md`](../benchmarks.md) are a log of earlier runs, with their own methods; compare them with each
other, not with the Benchmarks page.

## Tuning for your workload

The defaults suit general use. For sustained high throughput, large payloads or long-running instances, the most
effective levers are the size of the event log and the log level ([Memory tuning guide](#memory-tuning-guide)).

### Concurrent connection limits are set by the OS, not by the server

If you load-test the server, or run it in front of many long-lived keep-alive clients, the ceiling you hit first is
almost never the server's. It is one of two operating-system limits, and both apply to **the machine running the server
and the machine driving load at it**, independently: whichever hits its limit first is the one that fails.

#### 1. File descriptors — one per connection

Every established TCP connection takes a file descriptor, so the process's open-files limit caps the connections it
can hold. The server takes the limit it is started with (MockServer's JVM changes it: it caps it at 10,240 on macOS
and raises it to the hard limit on Linux; this server does neither):

- **Linux** — raise the limit the process starts with: `LimitNOFILE=1048576` in a systemd unit,
  `--ulimit nofile=1048576:1048576` for `docker run`, or the container runtime's default in Kubernetes (usually already
  high).
- **macOS** — raise the shell's limit before starting the binary: `ulimit -n 65536`.

**How the limit announces itself:** the socket cannot be created, and you see `Too many open files`. That is a
resource limit on the machine reporting it — not the server refusing the connection, and not the network.

#### 2. Ephemeral ports — a limit on the *client* side only

A connection is identified by (source IP, source port, destination IP, destination port). A load generator opening many
connections *to one server* draws a source port from the ephemeral range for each, so the range's size caps how many
it can hold at once:

| Platform | Default range | Usable connections | How to widen it |
| --- | --- | --- | --- |
| **macOS** | 49152–65535 | ~16,000 | `sudo sysctl -w net.inet.ip.portrange.first=32768` (about 32,700 ports, matching Linux's default start) |
| **Linux** | 32768–60999 | ~28,000 | `sysctl -w net.ipv4.ip_local_port_range="10000 65535"`, or `docker run --sysctl net.ipv4.ip_local_port_range="10000 65535"` |

**Do not lower the start of the range too far.** Ports below it are where fixed services bind, and an ephemeral
connection that happens to take one can stop a service binding it later. Starting at 32768 matches Linux's own default
and stays clear of the registered-port range.

**These `sysctl -w` changes do not survive a reboot.** To make one permanent, add it to `/etc/sysctl.conf` on macOS, or
to a file under `/etc/sysctl.d/` on Linux. A `docker run --sysctl` flag applies to that container only, and needs
repeating for each run.

**Giving the server more ports does not help.** Spreading connections over several server ports does not give each
its own source-port space: the range is the client's. To exceed it you need more client *source addresses* (extra
loopback aliases, or more load-generator machines), not more server ports.

**Connections arriving in a burst need accept-queue room.** A third limit sits beside file descriptors and ephemeral
ports. While the server accepts connections, the kernel parks completed handshakes in a queue whose depth is the
listening socket's backlog, capped by `net.core.somaxconn` on Linux or `kern.ipc.somaxconn` on macOS. When that queue
fills, the kernel does not refuse the connection — it drops the handshake packet and the client retransmits after its
initial timeout, about one second on Linux. The symptom is therefore a *median latency of about a second with no
errors*, which looks like a slow server rather than a limit being hit. In Docker the container has its own
`somaxconn` (`--sysctl net.core.somaxconn=16384`). This only affects connection *set-up*: traffic over existing
keep-alive connections never touches the queue.

> [!WARNING]
> **Differs from MockServer.** MockServer sizes the queue with `soBacklog` (default 1024). This server listens with a
> backlog of 1024 whatever `soBacklog` says; the property only sets what the `mock_server_accept_queue_backlog_configured`
> metric reports. See [the divergences](../divergences.md) ("`soBacklog`").

**Closed connections keep their port for a while.** A socket you close sits in `TIME_WAIT` holding its source port — 30
seconds on macOS (twice the 15-second `net.inet.tcp.msl`), 60 seconds on Linux by default. So a test that opens 10,000
connections, closes them and at once opens 10,000 more asks for 20,000 ports. Linux can reuse those sockets for new
outbound connections: `net.ipv4.tcp_tw_reuse` defaults to `2`, which reuses them for *loopback traffic only* — set it to
`1` for all traffic. macOS has no equivalent, so there you wait it out between runs.

**How this limit announces itself:** `Can't assign requested address`. It looks nothing like the file-descriptor error
above, and the fix is entirely different — if you see one and apply the other's remedy, nothing will change.

#### What we measured

MockServer's page reports where its JVM stopped holding connections on a macOS laptop. This project has not measured
connection ceilings; the limits above are the operating system's, and apply to this server as to any.

## Clustering

One node serves a high request rate ([Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/)). When you
need high availability, more than one node, or rolling updates without downtime, the server runs as a cluster whose
nodes share state. [Centralised deployment](centralised-deployment.md) is the full deployment guide: architecture, Docker Compose and Helm
examples, and when to choose which.

### Infinispan state backend (recommended)

The clustered backend replicates state synchronously across all nodes over JGroups, speaking the JGroups and Infinispan
wire protocols MockServer uses. Expectations, scenario state, CRUD entity stores and chaos profiles are visible on every
node immediately after any write, and per-expectation `Times` limits are enforced cluster-wide. No shared filesystem is
needed.

> [!NOTE]
> **Only in this server.** MockServer needs the `mockserver-state-infinispan` module, which only its `-clustered`
> image bundles, and at least 768 MiB for a clustered node. Clustering is in every image of this server; the
> `clustered-<version>` tags exist for MockServer's names and differ only in the dashboard's analytics label.

It is turned on with three properties:

| Property | Env var | Default | Description |
| --- | --- | --- | --- |
| `mockserver.stateBackend` | `MOCKSERVER_STATE_BACKEND` | `memory` | `infinispan` for the clustered backend. |
| `mockserver.clusterEnabled` | `MOCKSERVER_CLUSTER_ENABLED` | `false` | `true` to start the JGroups transport and state replication across nodes. |
| `mockserver.clusterName` | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | The cluster's name. All nodes that share state use the same value. |

**Note:** the event log is **node-local by default** — a `verify()` only checks the node that received it. To make
`verify` and retrieving recorded requests count across the whole cluster, turn on cluster verify fan-in: set
`clusterVerifyFanIn=true` and list the other nodes' base URLs in `clusterVerifyFanInPeers` (for example
`http://mockserver-1:1080,http://mockserver-2:1080`). Each node then asks its peers for their records and counts
matching requests across the fleet (count-based verifications such as `exactly`/`atLeast`/`atMost` only; verification
sequences and the dashboard's live traffic view stay node-local). If the control plane is authenticated (bearer token,
JWT or OIDC), also set `clusterFanInPeerAuthToken` (the same value on every node) to the credential each node presents
to its peers — for example `Bearer <jwt>` — or the cross-node queries are refused and the verification fails.

### Shared filesystem (simpler alternative)

A simpler alternative is several non-clustered nodes sharing their expectations through a common read-write filesystem
and identical persistence settings. State is reconciled by writing and re-reading the shared file rather than by live
replication, so it propagates eventually rather than at once. It suits modest fleets where a shared volume is already
there.

For a file-based cluster, all instances need to:

- share a read-write file system, i.e. the same physical or virtual machine,
  [NFS](https://en.wikipedia.org/wiki/Network_File_System), [AWS EFS](https://aws.amazon.com/efs/),
  [Azure Files](https://docs.microsoft.com/en-us/azure/storage/files/), etc.
- use identical expectation initialisation ([Initializing expectations](initializing-expectations.md)) and persistence ([Persisting expectations](persisting-expectations.md))
- bind to a free port, i.e. separate ports on the same machine

Each node can be started like this (adjusting the port):

```bash nocheck
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_INITIALIZATION_JSON_PATH=mockserverInitialization.json \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=mockserverInitialization.json \
mock-server -serverPort 1080 -logLevel INFO
```

or with system properties:

```bash nocheck
mock-server \
  -Dmockserver.watchInitializationJson=true \
  -Dmockserver.initializationJsonPath=mockserverInitialization.json \
  -Dmockserver.persistExpectations=true \
  -Dmockserver.persistedExpectationsPath=mockserverInitialization.json \
  -serverPort 1080 -logLevel INFO
```

(These start servers, which the example check does not.)

## Memory tuning guide

The server keeps expectations and event-log entries in memory. The two settings that bound it are `maxExpectations`
and `maxLogEntries` ([Configuration](configuration.md)). Each request handled adds two or three log entries (the
request itself, the expectation match result and the response), and more at `INFO` with many expectations: a request
that scans *N* expectations can log a match or no-match entry for each.

Both defaults are derived from the memory the server has, as MockServer derives them from its JVM heap: from the
container's memory limit (cgroup), else the machine's, with a heap read from `-Xmx` in `JAVA_TOOL_OPTIONS` (or the
other JVM option variables MockServer's image reads) taking precedence. `maxLogEntries` is at most 250,000 and
`maxExpectations` at most 15,000.

> [!WARNING]
> **Differs from MockServer.** MockServer bounds its log by bytes too (`maxEventLogSizeInBytes`, on by default, with a
> cap on entries waiting in its ring buffer), because a count cannot see how large each entry is. Here
> `maxEventLogSizeInBytes` is not a memory bound: the entry count is ([Operations](operations.md#memory)). An entry
> costs about 4.6 KiB of resident memory with typical requests, more with large bodies; bound large-body workloads with
> `maxLogEntries` and `maxLoggedBodyBytes`.

MockServer's page gives values for heaps of 256 MB, 512 MB and 1 GB. For this server, size the count to the memory you
give it: at about 4.6 KiB an entry, 100,000 entries is about 450 MiB, 40,000 about 180 MiB.

**Tips for reducing memory use:**

- Lower `maxLogEntries` to keep fewer request and response log entries.
- Lower `maxExpectations` if you hold many expectations with large bodies.
- Run at `WARN`: the per-expectation match / no-match entries are only kept at `INFO` and more verbose, so a request
  that scans many expectations keeps fewer entries, and nothing `verify` reads is lost.
- Set `maxLoggedBodyBytes` to keep only the first bytes of each logged body — but a `verify` that matches on body
  content then sees the truncated body.

## Troubleshooting: the server becomes slow or unresponsive

If the server becomes progressively slower under sustained load, look first at what it keeps.

**If instead connections are refused or fail to open, this is not the section you want.** Two errors are
operating-system limits rather than the server, and no server setting fixes them:

- `Too many open files` — the process has run out of file descriptors.
- `Can't assign requested address` — the *client* machine has run out of ephemeral source ports.

See [Concurrent connection limits](#concurrent-connection-limits-are-set-by-the-os-not-by-the-server) for each.

### Why does the server slow down?

The server keeps a record of every request it handles and every response it sends. This is what makes `verify`,
`retrieveRecordedRequests` and the dashboard work, so **the records are kept whatever the log level**. Lowering the log
level reduces what is printed and what is kept per request (below), but the request and response records are always
written.

The log is bounded: when it is full, the oldest entries are dropped to make room. MockServer's page explains why this
turnover costs its JVM garbage-collection pauses and a long latency tail. This server frees each dropped entry at once,
so the turnover costs the work of freeing it, not a pause; what grows with `maxLogEntries` is memory, and with
expectations the matching work a request does. The Benchmarks page's two configurations of this server (its default
and `maxLogEntries=100000`) show what the log size costs.

**Expectations with large bodies** also hold memory in proportion to their bodies. If you have many of them, lower
`maxExpectations` (or set `maxExpectationsSizeInBytes`) as well.

### How to fix it

| Fix | When to use | Trade-off |
| --- | --- | --- |
| Lower `maxLogEntries` | Memory grows to more than you can give the server | Less history for `verify`, `retrieve` and the dashboard |
| Lower `maxExpectations` | Expectations hold large bodies | Fewer expectations can be held at once |
| Run at `WARN` | Many expectations, high request rates | No per-expectation match diagnostics in the log |
| Set `maxLoggedBodyBytes` | Large request or response bodies | A `verify` on body content sees truncated bodies |
| Raise the container's memory limit | The defaults derived from the limit keep too little | More memory used |

> [!NOTE]
> MockServer's rows on heap size and the collector (`-Xmx`, ZGC, G1) do not apply: there is no heap and no garbage
> collector here.

**Note on `logLevel` and `disableLogging`:** the received-request and response entries — the ones `verify` reads — are
kept at every level, so lowering the level never breaks verification. The per-expectation match / no-match entries are
kept only at `INFO` or more verbose: at `WARN` they are neither produced nor kept, so a workload with many
expectations keeps fewer entries per request and does less work per request (the `unmatched` rows of the Benchmarks
page show the difference). `disableLogging` and `disableSystemOut` only silence the console — they do not stop requests
being recorded, so neither reduces memory.

### Recommended configurations

| Use | Settings |
| --- | --- |
| A test suite's mock | the defaults; a container memory limit sizes the log |
| A long-running shared instance | `maxLogEntries` sized to its memory, `WARN` |
| Load testing the server, or high request rates | `WARN`, a small `maxLogEntries`, `maxLoggedBodyBytes` if bodies are large |

### Configuring JVM heap size

> [!WARNING]
> **Not in this server.** There is no JVM heap to size. `-Xmx` in `JAVA_TOOL_OPTIONS` (or `JAVA_OPTS`,
> `MOCKSERVER_JAVA_OPTS`, …) is read only to derive the `maxLogEntries` and `maxExpectations` defaults, as
> [Fast tests](fast-tests.md#bounding-memory) shows; the server says at start which JVM settings it ignores. A container
> killed for memory (`"OOMKilled": true`, exit code 137) needs a smaller `maxLogEntries` or a higher limit.

### Monitoring memory usage

With `metricsEnabled=true`, `GET /mockserver/metrics` (Prometheus) reports the event log's and the expectations'
sizes — `mock_server_event_log_retained_entries`, `mock_server_event_log_retained_bytes`,
`mock_server_expectations_bytes` — and the process's resident memory, `process_resident_memory_bytes`. `docker stats`
shows the container's memory against its limit.

### Proxying LLM / large-body traffic without running out of memory

A proxy that records large bodies (LLM completions, file downloads) keeps each body in its log entries. Bound them
with `maxLoggedBodyBytes`, which keeps only the first bytes of each logged body (a `verify` on body content then sees
the truncated body), and with a `maxLogEntries` sized to the memory you have.

## Scalability configuration

The settings that affect throughput and memory, as this server reads them; [Configuration](configuration.md) has every
property with its environment variable.

| Property | Default | What it does here |
| --- | --- | --- |
| `nioEventLoopThreadCount` | unset: one worker per CPU | the number of the runtime's worker threads |
| `actionHandlerThreadCount`, `clientNioEventLoopThreadCount`, `webSocketClientEventLoopThreadCount` | — | accepted and ignored: there are no such pools here; the server says so at start |
| `maxExpectations` | from the memory, at most 15,000 | how many expectations are held |
| `maxExpectationsSizeInBytes` | `0`, no bound | a byte bound on the expectations held |
| `maxLogEntries` | from the memory, at most 250,000 | how many event-log entries are held |
| `maxLoggedBodyBytes` | `0`, whole bodies | how many bytes of each logged body are kept |
| `logLevel` | `INFO` | `WARN` keeps no per-expectation match diagnostics |
| `maxInboundConnections` | `0`, no limit | the most connections served at once |
| `soBacklog` | 1024 | reported by a metric only (above) |

## Historical benchmarks

MockServer's page closes with Apache Bench and Locust runs of an old MockServer on Java 13. This project's earlier
measurements are in [`docs/benchmarks.md`](../benchmarks.md); the current ones are on the Benchmarks page.

---

*Derived from MockServer's documentation, [MockServer Performance Benchmarks: Throughput & Latency](https://www.mock-server.com/mock_server/performance.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
