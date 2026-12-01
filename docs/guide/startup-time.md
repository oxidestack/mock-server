# Start-up time

mock-server is one statically linked binary: its image holds that binary and nothing else (`FROM scratch`), with no
JVM to start, no classes to load and no archive or cache to train. It is ready as soon as it has bound its port and
answered its own warm-up request. For a test suite the biggest speed lever is still architectural, not the image:
[one container per suite with `reset()` between tests](fast-tests.md) brings the per-test cost to milliseconds
whatever the start-up time.

| Image | What starts | Notes |
| --- | --- | --- |
| `quay.io/oxidestack/mock-server:9.2.0-rc.1` | the `mock-server` binary | The only image. `linux/amd64` and `linux/arm64` under one tag. |
| from Java tests, through the [Java launcher](../java-launcher.md) | the same binary, as a child process | `ClientAndServer`, the JUnit rule and extension, the Spring listener: no container. |

> [!WARNING]
> **Differs from MockServer.** MockServer documents its start-up time (a class-data-sharing archive in its standard
> image, a Leyden AOT cache in its `-aot` image, an in-JVM server in tens of milliseconds). Those figures are
> MockServer's JVM's and do not apply here. This project's published measurements, on the [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/)
> page, cover throughput, latency, CPU and memory; start-up time is not one of them, so no figure for it is claimed.
> [How to measure it](#how-to-measure-it) shows how to time it on your own machine.

## Standard image — one binary

MockServer's standard image carries a class-data-sharing archive so that its JVM starts faster. This server's image has
nothing of the kind to carry: it is a `scratch` image with the binary at `/mock-server` (`Dockerfile`), started
directly as the entrypoint, with a `HEALTHCHECK` that runs `mock-server healthcheck`. There is no archive that could be
unusable and no fallback path: every start runs the same code.

## -aot image — JDK 25 Leyden AOT cache

> [!WARNING]
> **Not in this server.** There is no `-aot` tag: the binary is compiled ahead of time already, so a cache of class
> metadata has nothing to speed up. `MockServerContainer.aotImage()` from MockServer's Testcontainers module appends
> `-aot` to MockServer's own image name; with this server, pass its image as
> [Testcontainers](testcontainers.md) shows (`asCompatibleSubstituteFor("mockserver/mockserver")`).

## First-request warmup

MockServer warms its JVM up by sending itself one `PUT /mockserver/status` right after its port binds, so that the
first request from outside does not pay for loading the request-handling classes. mock-server sends the same request:
once its ports are bound, it connects to the first one over plain HTTP on `127.0.0.1` and sends one
`PUT /mockserver/status`, with 2-second connect and read timeouts. There is nothing for it to warm up in a native
binary; it is kept because the request is recorded like MockServer's is, so what a client retrieves from a fresh
server is the same on both. The warm-up is awaited before the server reports itself started, so it is always recorded
before any request a caller sends. A failure (a timeout, a refused connection) is logged at `TRACE` only, and the
server carries on.

The warm-up request goes through the same path as health checks and Kubernetes readiness probes, so it works when control-plane
authentication is enabled ([Control plane authentication](control-plane-auth.md)): `status` answers without it.

**Configuration.** The warm-up is on by default. To turn it off — for example so that a freshly started server has no
recorded request at all — set:

- the system property: `-Dmockserver.startupWarmup=false`
- the environment variable: `MOCKSERVER_STARTUP_WARMUP=false`

[Configuration](configuration.md) says how each property can be set.

## Lazy subsystem initialisation

MockServer loads its TLS provider and creates its proxy's event-loop threads only when first needed. In this server:

- **TLS.** The certificate authority is loaded, and the server's certificate made, the first time a TLS connection
  needs them — typically the first HTTPS request. A server used only for plain HTTP never does either. With
  `proactivelyInitialiseTLS=true` they are set up at start instead, for deployments that need TLS ready at once; the
  first TLS use then logs the CA, as MockServer's does.
- **Forwarding.** Forwarded requests run on the same runtime as every other request: there is no separate thread pool
  to create on the first proxied request.

## Fast test suites

The largest speed gain available in a test suite is architectural, not in the runtime: start **one container for the
whole suite** and call `client.reset()` between tests. `reset()` clears all expectations and recorded requests in
milliseconds, giving the same isolation as a fresh container without paying the start-up cost per test. For JVM tests
the [Java launcher](../java-launcher.md) starts the binary as a process, with no container at all.

See [Fast tests](fast-tests.md) for complete examples: suite-scoped containers, `withReuse(true)` for local
development, memory caps, and when to choose a process over a container.

**Wait strategy.** The default Testcontainers wait strategy (an HTTP request to `/mockserver/status`) is fine as it
is. The image's `HEALTHCHECK` runs every 5 seconds, so a wait strategy that waits for the container to be healthy
waits longer than one that polls the status endpoint.

## How to measure it

The figure that matters to a test is the wall-clock time from `docker run` (or starting the binary) to the first
successful `PUT /mockserver/status`: what a caller or a Testcontainers wait strategy sees. To measure it on your
machine:

```bash nocheck
start=$(date +%s%N)
docker run -d --rm --name mock-server-startup -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1 > /dev/null
until curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status; do sleep 0.002; done
echo "ready after $(( ($(date +%s%N) - start) / 1000000 )) ms"
docker rm -f mock-server-startup > /dev/null
```

(This starts Docker, which the example check does not run; `date +%s%N` needs GNU `date`.)

The repository's `bench/startup.sh <image> [runs]` measures the same thing from Docker's own timestamps — the
container's start to its `started on port` line, and `docker run` to it — over 11 runs by default, under `--cpus 2`
as the benchmark runs the servers; [`bench/README.md`](../../bench/README.md) describes it.

- **Take the median** of several cold starts: the first run after pulling an image is often slower (cold page cache).
- **The numbers are machine-relative.** They depend on the host, the Docker daemon and the storage driver; compare only
  figures produced on the same machine in the same session.
- **Most of what you measure is Docker's.** Creating the container, its network and its port mapping take longer
  than the server's own start. Starting the binary directly (`mock-server -serverPort 1080`) measures the server alone.

## Where the Java ecosystem is heading

MockServer's page closes with the JVM's start-up technologies (Project Leyden, CRaC, GraalVM `native-image`) and why
MockServer does not ship a native image: its class callbacks, expectation initializers and custom matchers load Java
classes at run time. This server is native already, and does not load Java classes: a class callback runs as a
[callback plugin](../callback-plugins.md), an initializer is a JSON file, and [Extensions](extensions.md) says what it loads in place
of MockServer's class-path extensions.

## See also

- [Fast tests](fast-tests.md) — suite-scoped containers, `withReuse(true)`, memory caps and running the binary as a
  process
- [Performance](performance.md) — throughput and latency once the server is running
- [Configuration](configuration.md) — `startupWarmup`, `proactivelyInitialiseTLS` and every other property
- [Running the server](running.md) — every way to run it: the image, the binary, Helm, the Java launcher and
  Testcontainers

---

*Derived from MockServer's documentation, [MockServer Start-up Time](https://www.mock-server.com/mock_server/startup_time.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
