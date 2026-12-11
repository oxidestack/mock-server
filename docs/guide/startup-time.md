# Start-up time

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/startup-time.md) · [中文](../i18n/zh/guide/startup-time.md) · [Español](../i18n/es/guide/startup-time.md)
<!-- languages:end -->

How long mock-server takes to become ready, what it does before it answers, and how to time it on your own machine.
For a test suite, how often you start it matters more than how long one start takes: [Fast tests](fast-tests.md)
shows how to start it once per suite.

```mermaid
sequenceDiagram
    accTitle: What mock-server does between its start and its first answer
    participant D as docker run
    participant M as mock-server
    participant W as Your wait strategy
    D->>M: start the binary
    M->>M: read the configuration, bind port 1080
    M->>M: PUT /mockserver/status to itself
    M-->>D: log line "started on port: 1080"
    W->>M: PUT /mockserver/status
    M-->>W: 200 OK
```

## What starts

The image `quay.io/oxidestack/mock-server:9.2.1` holds one statically linked binary, `/mock-server`, on an
empty (`scratch`) base, for `linux/amd64` and `linux/arm64` under the same tag. The binary is the entrypoint: no
runtime starts first, nothing is loaded or compiled at start, and there is one image, with no variant tuned for start
time. The image's health check runs `mock-server healthcheck` every 5 seconds.

From Java tests, the [Java launcher](../java-launcher.md) starts the same binary as a child process of the test JVM, so
no container is created at all ([Running the server](running.md)).

## What the server does before it is ready

In order:

1. It reads its configuration: command-line options, system properties, environment variables and the property file.
2. It binds its ports.
3. It sends itself one request, `PUT /mockserver/status`, over plain HTTP to `127.0.0.1` on its first port, with
   2-second connect and read timeouts, and waits for the answer.
4. It logs `started on port: 1080` (with its own port) and accepts requests.

Because the server waits for its own request before it reports that it has started, that request has always been
handled before the first request of yours. If it fails (a timeout, a refused connection), the server carries on, and
logs the failure only at log level `TRACE`. `status` answers without credentials, so the request works when
[control plane authentication](control-plane-auth.md) is on.

To start without it, so that the server has handled no request at all when it reports itself started, set
`startupWarmup` to `false`:

```sh
mock-server run -p 1080 -Dmockserver.startupWarmup=false
```

or, in a container, the environment variable `MOCKSERVER_STARTUP_WARMUP=false`. [Configuration](configuration.md) has
the other ways to set a property.

### TLS is set up on first use

The certificate authority is loaded, and the server's own certificate made, the first time a connection needs TLS,
which is usually the first HTTPS request. A server that only ever sees plain HTTP does neither. To have both ready at
start, for example because the first HTTPS request is timed, set `proactivelyInitialiseTLS=true`
(`MOCKSERVER_PROACTIVELY_INITIALISE_TLS=true`).

Forwarded and proxied requests run on the same threads as every other request, so the first one does not start
anything either.

## Wait until it is ready

A test should wait for `PUT /mockserver/status` to answer `200`, not for a fixed time. The Testcontainers modules do
this by default ([Testcontainers](testcontainers.md)). A wait strategy that waits for the container's health check
instead waits for the next 5-second health check interval, which is longer.

In a shell script, poll the endpoint:

```bash
until curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status; do sleep 0.05; done
```

## Measure it on your machine

The figure a test sees is the time from `docker run` to the first `200` from `PUT /mockserver/status`. This script
measures it once (it starts Docker, so the page's example check does not run it, and `date +%s%N` needs GNU `date`):

```bash nocheck
start=$(date +%s%N)
docker run -d --rm --name startup-probe -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1 > /dev/null
until curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status; do sleep 0.002; done
echo "ready after $(( ($(date +%s%N) - start) / 1000000 )) ms"
docker rm -f startup-probe > /dev/null
```

For figures you can compare, the repository's `bench/startup.sh <image> [runs]` starts the image 11 times (by
default) with `--cpus 2` and reads Docker's own timestamps. It prints three columns per run: container start to the
`started on port` log line, container creation to its start, and `docker run` to the log line
([`bench/README.md`](../../bench/README.md)).

When you read the numbers:

- **Take the median** of several starts. The first start after pulling an image is often slower, while the page cache
  is cold.
- **Compare only on one machine.** The figures depend on the host, the Docker daemon and its storage driver.
- **Most of the time is Docker's.** Creating the container, its network and its port mapping take longer than the
  server's own start. Starting the binary directly, `mock-server run -p 1080`, measures the server alone.

The project's [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page reports throughput, latency, CPU
and memory; it does not report start-up time.

## Reference

| Property | Environment variable | Default | Effect |
| --- | --- | --- | --- |
| `startupWarmup` | `MOCKSERVER_STARTUP_WARMUP` | `true` | send `PUT /mockserver/status` to the server's first port before reporting it started |
| `proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | `false` | load the certificate authority and make the server's certificate at start, not on the first TLS connection |

## Where to go next

| To | Read |
| --- | --- |
| start the server once per suite and reset it between tests | [Fast tests](fast-tests.md) |
| see throughput and latency once it runs | [Performance](performance.md) |
| choose between the image, the binary, Helm and the Java launcher | [Running the server](running.md) |
| run a Java class as a callback without a JVM in the server | [Callback plugins](../callback-plugins.md), [Extensions](extensions.md) |
