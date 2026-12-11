# Examples

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/examples.md) · [中文](../i18n/zh/guide/examples.md) · [Español](../i18n/es/guide/examples.md)
<!-- languages:end -->

Short recipes for the things tests most often need from a mock, each one a set of `curl` commands you can paste
against a server on `localhost:1080` ([Getting started](getting-started.md) starts one), followed by where to find
runnable example programs for every client.

The recipes mock the two services a checkout calls: it asks an inventory service whether item 42 is in stock, then
asks an order service to reserve it.

```mermaid
sequenceDiagram
    accTitle: The checkout flow the recipes mock
    participant C as Checkout (code under test)
    participant M as mock-server
    C->>M: GET /inventory?sku=42
    M-->>C: 200, inStock 3
    C->>M: POST /orders {"sku": "42", "quantity": 2}
    M-->>C: 201, orderId 1001
```

## Answer with JSON for a query

An expectation can match on query parameters and answer with a JSON body. With the body given as `json`, the server
sends it with `Content-Type: application/json`:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory",
    "queryStringParameters": { "sku": ["42"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "json": { "sku": "42", "inStock": 3 } }
  }
}'
```

```bash
curl -i "http://localhost:1080/inventory?sku=42"
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 35

{
  "sku" : "42",
  "inStock" : 3
}
```

## Match the fields of a JSON request body

A `JSON` body matcher compares the fields it names and ignores the others, so this expectation matches an order for
item 42 whatever its quantity:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42" } }
  },
  "httpResponse": {
    "statusCode": 201,
    "body": { "json": { "orderId": "1001", "status": "reserved" } }
  }
}'
```

```bash status=201
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "42", "quantity": 2}'
```

An order for another item matches nothing, and gets `404`:

```bash status=404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "7", "quantity": 2}'
```

[Creating expectations](creating-expectations.md) has every other way to match a body: exact JSON, a JSON schema,
JSONPath, XML, XPath, regular expressions.

## Answer slowly

A `delay` holds the response back, to test the code under test's timeouts. Item 99 answers after half a second:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/99" },
  "httpResponse": {
    "statusCode": 200,
    "body": { "json": { "sku": "99", "inStock": 0 } },
    "delay": { "timeUnit": "MILLISECONDS", "value": 500 }
  }
}'
```

```bash
time curl -i http://localhost:1080/inventory/99
```

Dropped connections, error statuses for a share of requests, and degradation over time are on
[Chaos testing](chaos-testing.md).

## Check the order of the calls

A sequence verification passes when the recorded requests include the ones it lists in that order. The checkout
asked for the stock before it ordered, so this one answers `202 Accepted`:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory" },
    { "path": "/orders" }
  ]
}'
```

The reverse order did not happen, and answers `406 Not Acceptable` with the requests the server received:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/orders" },
    { "path": "/inventory" }
  ]
}'
```

[Verification](verification.md) covers counts, responses and waiting for requests that arrive later.

## Turn expectations into test code

An expectation set up by hand, or recorded from real traffic, can be retrieved as Java code to paste into a test:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=java" -d '{ "path": "/orders" }'
```

```text
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("POST")
                .withPath("/orders")
                .withBody(new JsonBody("{\n  \"sku\" : \"42\"\n}", JsonBodyMatchType.ONLY_MATCHING_FIELDS)),
        Times.unlimited(),
        TimeToLive.unlimited(),
        0
)
.withId("7029cd39-d534-4039-be9a-8e6786176c25")
.respond(
        response()
                .withStatusCode(201)
                .withBody("{\n  \"orderId\" : \"1001\",\n  \"status\" : \"reserved\"\n}")
);
```

`format=json` gives the same expectations as JSON, ready to load at start-up ([Initializing
expectations](initializing-expectations.md)).

## Example programs for every client

The client libraries come from the repository `mock-server/mockserver-monorepo`, whose
[`examples/`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples) directory holds runnable
programs, one folder per client or interface, each with a `README.md` that says what it shows, what it needs and the
output to expect. They talk to a server on `localhost:1080`: start this one there first.

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

The scripts of `curl/`, `json/` and `chaos/` read the server's address from `MOCKSERVER_URL`; set it to
`http://localhost:1080`.

| Folder | What it holds |
| --- | --- |
| `curl/`, `json/` | shell scripts and the JSON they send, one subfolder per feature of the REST API: creating expectations, every matcher, responses, forwards, templates, errors, verification, retrieval, clearing, OpenAPI, contract tests, Pact, stateful scenarios, GraphQL, gRPC streams, WebSocket, server-sent events, binary bodies, DNS, LLM, MCP and A2A |
| `java/`, `node/`, `python/`, `ruby/`, `go/`, `dotnet/`, `rust/`, `php/` | each client in use: expectations, verification, proxying, and in some clients interactive breakpoints, LLM and MCP mocks; a `scenario/` folder each for stateful scenarios |
| `postman/`, `bruno/` | collections of the REST API ([API collections](api-collections.md)) |
| `docker-compose/` | Compose set-ups: mocks from OpenAPI, a recording proxy, a validating proxy, a chaos proxy, mutual TLS, persisted expectations, an initializer, and the ways to set the port; give each this server's image ([Running the server](running.md#run-it-with-docker-compose)) |
| `kubernetes/` | a local k3d cluster with Prometheus, an OpenTelemetry Collector and Grafana charting a load scenario's metrics ([Load injection](load-injection.md)); set this server's image in its manifests |
| `chaos/` | fault injection at the HTTP, TCP, gRPC and LLM layers: latency distributions, errors with `Retry-After`, seeded connection drops, ramps, outage windows on the controllable clock, rate limits, TCP resets and throttling, gRPC statuses, cut-off streams ([Chaos testing](chaos-testing.md)) |
| `wasm/` | matching rules compiled to WASM, in Rust and Go ([WASM rules](wasm-rules.md)) |

A few of them need what this server does another way:

- **JavaScript templates** (in `template_response/` and `template_forward/`) need a JavaScript engine, which this
  server does not have; their Velocity versions run. Write such a template in Velocity or Mustache
  ([Response templates](response-templates.md)).
- **Class callbacks** (`callback/`, `forward_class_callback/`) name a Java class. This server loads no Java classes:
  a callback is a [callback plugin](../callback-plugins.md), native or WASM.
- **A server inside the test** (the Java examples with `ClientAndServer`, the JUnit rule or extension) starts this
  server only with the [Java launcher](running.md#the-java-launcher) in place of `mockserver-netty`. A Node example
  that starts its server through `mockserver-node` starts a Java server: start this one yourself instead.
- **The Grafana dashboard** of `kubernetes/` has panels for JVM heap, garbage collection and threads, which stay
  empty: this server has no JVM, and exports the standard `process_*` series instead ([Observability](observability.md)).
