# Compared with MockServer

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/comparison.md) · [中文](../i18n/zh/guide/comparison.md) · [Español](../i18n/es/guide/comparison.md)
<!-- languages:end -->

mock-server is a reimplementation of MockServer 9.4.1 in Rust: the same REST API, the same expectation JSON, the same
command line and configuration, held to the answers of MockServer's own 9.4.1 image. This page is for deciding
whether to move a test suite or an environment across: what stays the same, what you gain, and when MockServer's
image remains the better choice. [Moving from MockServer](migrating.md) says how to do the move.

## The short answer

Move when your tests or environments talk to MockServer over the network, through the REST API, a client library or
a Testcontainers module. Swapping the image is then the whole change, and the server you get is smaller and faster.

Stay on MockServer's image while something depends on Java running inside the server: expectations that name Java
callback classes, an `initializationClass`, extensions loaded from jars, JavaScript response templates, or a server
started inside the test's own JVM with no separate process. [What only MockServer does](#what-only-mockserver-does)
says what each needs before it can move.

```mermaid
flowchart TD
    accTitle: Deciding whether a suite can move to mock-server
    Q1{Do your expectations name Java classes, or use JavaScript templates?}
    Q1 -->|yes| W[Write a callback plugin or a Velocity or Mustache template first]
    Q1 -->|no| Q2{Is the server reached over the network?}
    Q2 -->|yes: REST API, a client, Testcontainers| M[Swap the image]
    Q2 -->|no: in the test's JVM| L[Use the Java launcher, with the binary on the machine]
    W --> Q2
```

## What stays the same

- **Everything a client sees.** The control plane under `/mockserver/`, the JSON of expectations, verifications and
  retrieved records, the command line, the `MOCKSERVER_*` environment variables, the properties file and the `/config`
  directory of the image are MockServer 9.4.1's. A client library or Testcontainers module built for 9.4.1 needs no
  change; neither do a chart's values, beyond the image's name ([Installation](installation.md)).
- **What it can mock.** HTTP/1.1, HTTP/2 and HTTP/3, TLS and mutual TLS, gRPC, DNS, AsyncAPI brokers, forwarding and
  proxying, Velocity and Mustache templates, OpenAPI matching, imports, chaos, clustering and the dashboard
  ([API reference](api.md)).
- **How sameness is held.** Every build replays scenarios recorded against MockServer's 9.4.1 image and compares the
  answers, and CI runs MockServer's own Testcontainers module tests against this image on amd64 and arm64 on every
  push. Each answer that still differs is a row of [`docs/divergences.md`](../divergences.md), with its reason; a
  difference missing from that list is a bug to report.

## What you gain

**Speed and memory.** The [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page holds the run of
record: `bench/run.sh` on one amd64 machine, both images in Docker under the same CPU and memory limits, three rounds
each, over every case of the run (matched and unmatched requests, JSON bodies, headers, `verify` and `retrieve`, with
1 or 1 000 expectations, at the `INFO` and `WARN` log levels). In that run, mock-server against MockServer's image:

| Measure | mock-server |
| --- | --- |
| Requests a second | more in every case: from [1.5×](https://oxidestack.github.io/mock-server/benchmarks/) to [38×](https://oxidestack.github.io/mock-server/benchmarks/) as many |
| CPU time a request | less in every case: from [1.5×](https://oxidestack.github.io/mock-server/benchmarks/) to [39×](https://oxidestack.github.io/mock-server/benchmarks/) less |
| Peak memory of the container | at most [149 MiB](https://oxidestack.github.io/mock-server/benchmarks/) in any case; MockServer's image peaks between [480 MiB](https://oxidestack.github.io/mock-server/benchmarks/) and [617 MiB](https://oxidestack.github.io/mock-server/benchmarks/) |
| p99 latency | lower in every case ([the table](https://oxidestack.github.io/mock-server/benchmarks/)) |

The gap is narrowest on the simplest request, an empty `GET`, matched or not, and widest where matching and the
event log work hardest: JSON bodies, `verify` and `retrieve`. The site's build checks every figure in the table
against the run's results, and fails when a new run moves one. Another machine or another load gives other absolute
figures; the comparison between the two servers within one run is the part that carries over. Start-up time and
arm64 were not measured, so nothing is claimed for them.

mock-server's memory grows with its event log, which `MOCKSERVER_MAX_LOG_ENTRIES` bounds
([Operations](operations.md#memory)).

**No JVM.** The image is one static executable: nothing to warm up, no heap to size, no `JAVA_OPTS`. The same
executable runs outside a container, downloaded from a release for Linux or macOS
([Installation](installation.md#download-the-binary)).

## What only MockServer does

| MockServer feature | What it takes on mock-server |
| --- | --- |
| Callback classes (`httpResponseClassCallback`, `httpForwardClassCallback`), an `initializationClass`, extensions from jars in `/libs` or `/extensions` | There is no class path. A callback or an initializer is a native or WASM [callback plugin](../callback-plugins.md); until you have written it, the suite stays on MockServer's image. |
| `JAVASCRIPT` response templates, on the `graaljs` image variant | No JavaScript engine is shipped (MockServer's standard image has none either). Rewrite such templates in Velocity or Mustache ([Response templates](response-templates.md)). |
| `ClientAndServer` running the server inside the test's JVM | The Java launcher keeps that API but runs the binary as a separate process, which must be on the machine ([Running the server](running.md#the-java-launcher)). With Testcontainers nothing changes. |
| A jar for any platform with a JVM, Windows included, and a WAR for servlet containers | Linux images for amd64 and arm64, and executables for Linux and macOS. On another platform, build from source or run the image. |
| JVM metrics (`jvm_*` series) and JVM options | The metrics endpoint has the standard `process_*` series instead ([Upgrading](upgrading.md)). |

None of these is planned. If your suite needs one, such as extension hooks for plugins or JavaScript templates,
say so in [Ideas](https://github.com/oxidestack/mock-server/discussions/categories/ideas), open an [issue](https://github.com/oxidestack/mock-server/issues) or send a
[pull request](https://github.com/oxidestack/mock-server/pulls): what users ask for decides what comes next.

**Track record.** MockServer has a decade of use and many answered questions behind it; mock-server's first release
candidate is from November 2026. The open rows of [`docs/divergences.md`](../divergences.md) are the honest measure
of what still differs.

## And WireMock?

WireMock has its own API and its own stub format, so neither is a drop-in for the other, and this project has not
benchmarked it. A suite moving from WireMock onto this API can bring its stubs: `PUT /mockserver/import` turns
WireMock mappings into expectations ([Importing expectations](importing-expectations.md)).

## How each claim is backed

A claim on this page is either proven, which means a command anyone can run reproduces it and CI reruns it, or
measured, which means one published run, quoted only with its conditions. Nothing else is claimed.

| Claim | Status | Proof |
| --- | --- | --- |
| A client, a Testcontainers module or a chart that drives MockServer 9.4.1 drives mock-server with only the image's name changed | Proven, on every push | Recorded scenarios replayed by every build; MockServer's own Testcontainers tests against the image on amd64 and arm64; every known difference is a row of [`docs/divergences.md`](../divergences.md) |
| The README's quick start works as written | Proven, on every push | CI replays its commands verbatim against the image it has just built, on amd64 and arm64 |
| One static executable, no JVM, an image for amd64 and arm64 | Proven, on every release | The `Dockerfile` and the image job |
| Every release is signed and carries SBOMs and provenance | Proven, on every release | [Verifying an image](installation.md#verifying-an-image) |
| More requests a second, less CPU, less memory and lower p99 latency than MockServer's image | Measured, one run on one amd64 machine | The [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page and `bench/run.sh` |
| Faster start-up, results on arm64, a comparison with WireMock | Not measured | Nothing is claimed |

## Measure it yourself

The [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page lists the run's machine, the images'
digests and the settings, every figure of every case with its range over the rounds, and the raw results to
download. With Docker and Python, `RESULTS=results.json bench/run.sh` runs the same load against both images on your
own machine.
