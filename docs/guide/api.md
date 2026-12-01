# API reference

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/api.md) · [中文](../i18n/zh/guide/api.md) · [Español](../i18n/es/guide/api.md)
<!-- languages:end -->

The server has two faces on one port. The **control plane**, every path under `/mockserver/`, is the REST API that
tests and tools use to create expectations, verify requests and read the log. The **data plane** is every other
request, answered from the expectations. This page lists the control-plane operations; the complete contract is an
OpenAPI document, kept in the repository as `spec/mockserver/mockserver-openapi.yaml` and served by the server itself:

```bash
curl -s -o mockserver-openapi.yaml http://localhost:1080/mockserver/openapi.yaml
head -3 mockserver-openapi.yaml
```

```text
openapi: 3.0.0
servers:
  - url: 'http://localhost:1080/'
```

Request bodies are checked against the JSON schemas in `spec/mockserver/schema/`; one that does not fit is answered
`400` with what is wrong. Every operation is also answered at its path without `/mockserver` (`PUT /expectation`,
`PUT /reset`), which older clients use. The client libraries ([Clients](clients.md)) wrap these calls.

```mermaid
flowchart LR
    accTitle: The control plane and the data plane share one port
    T["Your test"] -- "PUT /mockserver/expectation, /verify, /retrieve" --> CP["Control plane /mockserver/*"]
    A["Code under test"] -- "GET /inventory/42" --> DP["Data plane: every other path"]
    CP --> S[("Expectations and event log")]
    DP --> S
```

## Create expectations

`PUT /mockserver/expectation` takes one expectation or an array, and answers `201` with them as stored, ids, priority,
times and time to live filled in:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "inventory-42",
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "httpResponse": {"statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}"}
}'
```

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku":"42","inStock":7}
```

Request matchers, actions (response, forward, callback, error), times, priority and the other fields are described on
[Creating expectations](creating-expectations.md), and their schema is `spec/mockserver/schema/expectation.json`.
Expectations can also come from an OpenAPI or Swagger document (`PUT /mockserver/openapi`, [OpenAPI](openapi.md)), from
HAR, Postman, WireMock, Mountebank, Mockoon or recorded traffic (`PUT /mockserver/import`,
[Importing expectations](importing-expectations.md)), and at start from files (`--init`, `--openapi`,
[`initializationJsonPath`](configuration.md#expectation-initialization-json-file-path),
[`initializationOpenAPIPath`](configuration.md#expectation-initialization-openapi-file-path)).

## Verify, retrieve, clear

```bash status=202
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "times": {"atLeast": 1}
}'
```

| Operation | Request | What it does |
| --- | --- | --- |
| Verify a count | `PUT /mockserver/verify` | `202` when the requests were received as many times as asked, `406` with the difference otherwise ([Verification](verification.md)) |
| Verify an order | `PUT /mockserver/verifySequence` | the same, for requests in a given order |
| Retrieve | `PUT /mockserver/retrieve?type=...` | `requests` (the default), `request_responses`, `recorded_expectations`, `active_expectations`, `logs`, `metrics`; `format=` `json` (the default), `log_entries`, `har`, or a code generator or export |
| Clear | `PUT /mockserver/clear?type=...` | `all` (the default), `log` or `expectations`, of the requests the body's matcher matches ([Clearing and resetting](clearing-and-resetting.md)) |
| Reset | `PUT /mockserver/reset` | removes every expectation and recorded request |
| Lint | `PUT /mockserver/lint` | reports expectations that can never match, as `mock-server lint` does |

## Run the server

| Operation | Request | What it does |
| --- | --- | --- |
| Status | `PUT /mockserver/status` | `200` with the version and bound ports |
| Readiness | `GET /mockserver/ready` | `200` with `{"status":"READY"}` once the initializers have run, `503` before |
| Bind | `PUT /mockserver/bind` | listens on more ports |
| Configuration | `GET`, `PUT /mockserver/configuration` | reads or changes the configuration while the server runs ([Configuration](configuration.md#while-the-server-runs)) |
| Effective configuration | `GET /mockserver/config` | every property with its value and source ([Configuration](configuration.md#see-what-the-server-uses)) |
| Metrics | `GET /mockserver/metrics` | Prometheus text, with [`metricsEnabled`](configuration.md#enable-metrics); `PUT /mockserver/retrieve?type=METRICS` gives the same counts ([Observability](observability.md)) |
| Dashboard | `GET /mockserver/dashboard` | the web dashboard, built into the binary ([Dashboard](dashboard.md)) |
| Stop | `PUT /mockserver/stop` | closes the listeners; requests in progress finish for up to [`stopDrainMillis`](configuration.md#graceful-shutdown-connection-drain) |

## More operations

Each of these has its page, and its paths in the OpenAPI document:

| Area | Paths | Page |
| --- | --- | --- |
| gRPC | `/mockserver/grpc/*` | [gRPC](grpc.md) |
| AsyncAPI brokers | `/mockserver/asyncapi` | [AsyncAPI](asyncapi.md) |
| Chaos | `/mockserver/serviceChaos`, `/mockserver/tcpChaos`, `/mockserver/grpcChaos` | [Chaos testing](chaos-testing.md) |
| CRUD data stores | `/mockserver/crud` | [CRUD data store](crud-data-store.md) |
| File storage | `/mockserver/files/*` | [File storage](file-storage.md) |
| Clock | `/mockserver/clock` | [Clock control](clock-control.md) |
| Drift | `/mockserver/drift` | [Drift detection](drift-detection.md) |
| Scenarios | `/mockserver/scenario` | [Stateful scenarios](stateful-scenarios.md) |
| MCP | `/mockserver/mcp` | [MCP setup](mcp-setup.md) |

Beyond HTTP/1.1 the same port speaks HTTP/2, TLS and binary protocols; HTTP/3 ([`http3Port`](configuration.md#http3-quic-port))
and DNS ([`dnsEnabled`](configuration.md#enable-dns-mocking)) have ports of their own. The operations the server answers
are listed in `src/control.rs` (`OPERATIONS`); `docs/coverage.md` and [`docs/divergences.md`](../divergences.md) say
where a behaviour is still being completed.

A class callback (`httpResponseClassCallback`, `httpForwardClassCallback`) names a class the server finds among its
[callback plugins](../callback-plugins.md).
