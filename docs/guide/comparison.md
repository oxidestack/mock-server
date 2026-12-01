# Compared with MockServer

mock-server and [MockServer](https://www.mock-server.com) answer the same API: mock-server is a reimplementation of
MockServer 9.2.0 in Rust, held to that image's behaviour. This page says what you gain by moving, what is the same,
and where MockServer's own image is still the better choice.

Every figure below comes from the run of record on the [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/)
page: one run of `bench/run.sh` on one amd64 machine, both servers in Docker under the same CPU and memory limit, three
rounds each. The site's build checks each figure here against that run's results and fails when one no longer
matches. Another machine or another load gives other figures; the comparison between the two servers in the same run
holds better than either absolute figure.

## Which to choose

- **mock-server**, when your tests or environments drive MockServer through its REST API, its clients (Java, Node,
  Python, Ruby) or its Testcontainers modules, and you want the same answers from a smaller, faster container: one
  static binary, no JVM to warm up or size.
- **MockServer's image**, when you depend on Java running inside the server: callback classes, an
  `initializationClass` or extensions from jars in `/libs`, JavaScript templates on the `graaljs` variant, or
  `ClientAndServer` running inside your test's own JVM ([Where MockServer still wins](#where-mockserver-still-wins)).

## What is the same

- **The API and the configuration.** The control plane (`/mockserver/*`), the expectation and verification JSON,
  the command line, the `MOCKSERVER_*` environment variables, the properties file and the `/config` layout are
  MockServer 9.2.0's. A client built for 9.2.0 needs no change, and neither does a Testcontainers module or the Helm
  chart: only the image's name changes ([Installation](installation.md)).
- **How that is checked.** The behaviour is recorded from MockServer's own 9.2.0 image as scenarios that every build
  replays, and CI runs MockServer's own Testcontainers module tests against the mock-server image on amd64 and arm64
  on every push. Where an answer still differs, [`docs/divergences.md`](../divergences.md) lists it with the reason;
  a difference that is not there is a bug to report.
- **The protocols.** HTTP/1.1, HTTP/2, HTTP/3, TLS, gRPC, DNS, AsyncAPI brokers, forwarding and proxying, response
  templates (Velocity, Mustache), OpenAPI matching, imports, chaos, clustering and the dashboard
  ([API reference](api.md)).

## Speed and memory

On the run of record, with the same `--cpus` and `--memory` limit for both and every case of the run (matched and
unmatched requests, JSON bodies, headers, `verify` and `retrieve`, with 1 or 1 000 expectations, at `INFO` and
`WARN`):

| | mock-server against MockServer's image |
| --- | --- |
| Requests a second | more on every case: from [1.4×](https://oxidestack.github.io/mock-server/benchmarks/) as many to [38×](https://oxidestack.github.io/mock-server/benchmarks/) |
| CPU time a request | less on every case: from [1.4×](https://oxidestack.github.io/mock-server/benchmarks/) to [39×](https://oxidestack.github.io/mock-server/benchmarks/) less |
| Peak memory of the container | at most [199 MiB](https://oxidestack.github.io/mock-server/benchmarks/) in any case, where MockServer's image peaks at [473 MiB](https://oxidestack.github.io/mock-server/benchmarks/) to [617 MiB](https://oxidestack.github.io/mock-server/benchmarks/) |
| p99 latency | lower on every case ([the table](https://oxidestack.github.io/mock-server/benchmarks/)) |

The smallest gains are on the simplest requests, an empty `GET` matched or unmatched; the largest are where
MockServer's matching and event log do the most work, JSON bodies, `verify` and `retrieve`. mock-server's memory grows
with its event log, which `MOCKSERVER_MAX_LOG_ENTRIES` bounds ([Operations](operations.md#memory)).

Not measured, and so not claimed: start-up time, and any figure on arm64.

## Where MockServer still wins

- **Java on the class path.** MockServer's image loads callback classes (`httpResponseClassCallback`,
  `httpForwardClassCallback`), an `initializationClass` and server extensions from jars in `/libs` and
  `/extensions`. mock-server has no class path: a callback is a native or WASM plugin
  ([Upgrading](upgrading.md)). If your expectations name Java classes, stay on MockServer's image until you have
  written the plugin.
- **JavaScript templates.** MockServer's `graaljs` image variant runs `JAVASCRIPT` response templates. mock-server
  ships no JavaScript engine (neither does MockServer's standard image); such templates have to be rewritten in
  Velocity or Mustache.
- **Running inside your JVM.** `ClientAndServer` from `mockserver-netty` runs the server in the test's own JVM.
  mock-server's Java launcher keeps that API but starts the binary as a separate process, which has to be on the
  machine; with Testcontainers nothing changes ([From Java tests](installation.md#from-java-tests)).
- **Platforms and packaging.** MockServer's jar runs wherever a JVM does, Windows included, and as a WAR in a servlet
  container. mock-server publishes a Linux image for amd64 and arm64; elsewhere you build the binary from source.
- **JVM tooling.** JVM metrics (`jvm_*` series) and JVM options do not exist here; the metrics endpoint has the
  standard process series instead ([Upgrading](upgrading.md)).
- **Track record.** MockServer has been used for a decade and has many answered questions behind it; mock-server's
  first release candidate is from November 2026. The open rows of [`docs/divergences.md`](../divergences.md) are the
  honest measure of what is still different.

## And WireMock?

WireMock is another API and another expectation format, so the two are not drop-ins for each other, and this project
has not measured WireMock. If you are moving from WireMock to MockServer's API, mock-server imports WireMock stub
mappings (`PUT /mockserver/import`, [API reference](api.md#create-expectations)).

## Repeating it

The [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page lists the run's machine, image digests and
settings, every figure of every case with its range over the rounds, and the raw results to download.
`RESULTS=results.json bench/run.sh` reruns the same load against both images on your own machine.
