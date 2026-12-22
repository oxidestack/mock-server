# Operations

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/operations.md) · [中文](../i18n/zh/guide/operations.md) ·
[Español](../i18n/es/guide/operations.md)
<!-- languages:end -->

What to know when the server runs for a team or in a pipeline rather than on a laptop: the container, its probes,
memory, logs, metrics, certificates, plugins, clusters and shutdown. Each section links to the settings it uses on
[Configuration](configuration.md).

## The container

The image `quay.io/oxidestack/mock-server:9.3.0` ([Installation](installation.md)) is built `FROM scratch`: one
static binary, with no shell and no package manager. `docker exec <name> sh` does not work, and
`docker exec <name> /mock-server healthcheck` does. It runs as user `65532:65532`, listens on port 1080
(`SERVER_PORT=1080`), and reads `mockserver.properties` from `/config`, a directory that user can write to.

Mount configuration and expectations read-only and point the server at them:

```bash nocheck
docker run -d --rm --name inventory-mock -p 1080:1080 --memory=1g \
  -v "$PWD/mocks:/mocks:ro" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/mocks/inventory.json \
  quay.io/oxidestack/mock-server:9.3.0
```

## Health and readiness

```mermaid
sequenceDiagram
    accTitle: How an orchestrator checks the server
    participant O as Orchestrator
    participant M as mock-server
    O->>M: PUT /mockserver/status (liveness)
    M-->>O: 200 and the bound ports
    O->>M: GET /mockserver/ready (readiness)
    M-->>O: 503 until initializers finish, then 200
```

- **Liveness:** `PUT /mockserver/status` answers `200` with the version and the ports it listens on. The image's
  `HEALTHCHECK` runs `mock-server healthcheck`, which sends it to `localhost` on the first port of
  `MOCKSERVER_SERVER_PORT`, else `SERVER_PORT`, else 1080, and exits `0` on a `200`. For a probe that can only send
  `GET`, set [`livenessHttpGetPath`](configuration.md#path-for-http-get-liveness--healthcheck-probes).
- **Readiness:** `GET /mockserver/ready` answers `503` until the
  [initializers](configuration.md#expectation-initialization-json-file-path) have run, then `200`.
- **Waiting on the log:** the line `started on port: 1080` is printed when the server listens, which is what
  Testcontainers' log wait strategy looks for.

```bash
curl -s http://localhost:1080/mockserver/ready
```

```text
{"status":"READY"}
```

```bash
curl -s -X PUT http://localhost:1080/mockserver/status
```

```text
{
  "artifactId" : "mockserver-core",
  "gitHash" : "98be534e",
  "groupId" : "org.mock-server",
  "ports" : [ 1080 ],
  "version" : "9.4.0"
}
```

## Memory

Resident memory grows by about 4.6 KiB for each entry the event log keeps, so
[`maxLogEntries`](configuration.md#maximum-log-entries-to-hold-in-memory) is the setting that bounds it. Its default
is sized from the container's memory limit, at most 250,000 entries: always give the container a limit, and set
`MOCKSERVER_MAX_LOG_ENTRIES` to what that limit allows.
[`maxEventLogSizeInBytes`](configuration.md#maximum-event-log-size-in-bytes)
evicts by an estimate of each entry's body and headers, not by the memory the process holds. [Memory tuning
guide](configuration.md#memory-tuning-guide) has values to start from; the
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page has the measurements, with their machine and
load. The binary allocates with mimalloc, as the static musl build's own allocator takes one global lock.

## Logging

Which events are logged is set by [`logLevel`](configuration.md#log-level) (`MOCKSERVER_LOG_LEVEL`, `-l`) and
[`logLevelOverrides`](configuration.md#log-level-overrides-per-category). Each console line carries a UTC timestamp,
the level, a target and the port:

```text
2026-12-01T22:19:45.889312Z  INFO mock_server::server: port=1080 started on port: 1080
```

`RUST_LOG` filters by target, for example `RUST_LOG=mock_server=info,mock_server::matching=off`; logging configuration
files are not read. The console is separate from the event log that `PUT /mockserver/retrieve?type=LOGS` returns and
that verification reads ([Debugging](debugging.md)). A console line quotes at most the first 64 KiB of a request body
and 128 KiB of an expectation, followed by their full length; the event log keeps them whole.

## Metrics

Set [`metricsEnabled`](configuration.md#enable-metrics) and scrape `GET /mockserver/metrics`, or push the same series
over [OTLP](configuration.md#opentelemetry-metrics-genai-spans-and-trace-context) or
[Prometheus remote write](configuration.md#prometheus-remote-write-push-metrics). The series cover the process, the
build, the async runtime, the HTTP server, connections, the forwarding pool, and the server's own counters.
`grafana/` holds two Grafana dashboards built on them, one for the server and one for load injection;
`scripts/verify-otlp-metrics.sh` decodes an OTLP export for checking. [Observability](observability.md) lists the
series.

## Certificates

The certificates the server presents for HTTPS are signed by its bundled CA, whose key is public: fine on a laptop, not
for anything shared. `mock-server run --proxy-setup` (or `MOCKSERVER_PROXY_SETUP=true`) generates a CA of its own and
prints the lines to make clients trust it; [TLS configuration](configuration.md#tls-configuration) lists the properties
for certificates of your own, and [HTTPS and TLS](tls.md) walks through them.

## Callback plugins

Class callbacks come from the callback plugins listed in
[`callbackPlugins`](configuration.md#plugins) (`MOCKSERVER_CALLBACK_PLUGINS`, `/libs:/extensions` in the image): mount
them at `/libs` or `/extensions`. The static image loads WASM plugins (`.wasm`) and cannot load native ones (`.so`,
`.dylib`, `.dll`). Each plugin is named on stderr as it loads; one that fails is reported and skipped
([callback plugins](../callback-plugins.md)).

## Clusters

Every image can cluster ([Clustering configuration](configuration.md#clustering-configuration)): servers sharing a
cluster name replicate their expectations over JGroups and Infinispan's wire protocols. `make container-tests` runs the
Docker Compose and Helm cluster cases against the image.

## Stopping

`PUT /mockserver/stop` closes the listeners and lets requests in progress finish for up to
[`stopDrainMillis`](configuration.md#graceful-shutdown-connection-drain) (15 seconds by default). `SIGTERM`, which
`docker stop` sends, and `SIGINT` end the process with exit status 143 or 130, as PID 1 of a container too. When
`persistExpectations`, `persistRecordedExpectations`, `persistRecordedRequestsToDisk` or `recordOpenStreamsOnStop` is
set at start, a signal stops the server the way `PUT /mockserver/stop` does: it waits up to `stopDrainMillis` for the
requests in progress, then finishes writing the files, then exits. With none of them set the process ends at once,
after the console lines already queued are written, and does not drain; to drain then, send `PUT /mockserver/stop`
first.

The wait needs a grace period at least as long as `stopDrainMillis`, or the runtime kills the process before the files
are complete. `docker stop` waits 10 seconds by default: raise it with `docker stop -t <seconds>`, or with
`stop_grace_period` on a Docker Compose service. In Kubernetes set `terminationGracePeriodSeconds`
([`app.terminationGracePeriodSeconds`](kubernetes.md) in the Helm chart, 45 seconds by default, enough for the pre-stop
sleep and the default 15 second drain) to more than the pre-stop sleep plus `stopDrainMillis`.

## Upgrading

[Upgrading](upgrading.md) has the steps for each release.
