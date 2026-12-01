# Examples

MockServer's repository has a directory of runnable examples for every client and interface. They are MockServer's,
written for its server, and they drive this one unchanged through the same REST API and clients; this page lists
them, says which of them run against this server in its CI, and where one needs something this server does in
another way.

## Runnable examples

The [`examples/`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples) directory of MockServer's
repository holds self-contained, runnable examples for every language and interface. They are grouped **by language or
interface** at the top level, with two folders by topic (`chaos/`, `wasm/`) that apply whatever the client.

Every example has the same shape: one runnable entry point (a script or a program) and a short `README.md` with *What
it demonstrates · Prerequisites · Run · Expected output*.

### Quick start

Most examples expect a server on `localhost:1080`. Start this one in its place:

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

The `curl/`, `json/` and `chaos/` scripts read a `MOCKSERVER_URL` environment variable
(`export MOCKSERVER_URL=http://localhost:1080`). Each language's `README.md` says how to install its client; the
[Clients](clients.md) page says the same for every client.

> [!NOTE]
> Of these examples, the `docker_compose_*` recipes of [Docker Compose recipes](#docker-compose-recipes) run against
> this server's image in its CI, unmodified, through MockServer's container integration tests. The others are not run
> against this server; [Client compatibility](client-compatibility.md#tested-against-this-server) says which clients
> are.

## Examples by language or interface

| Language or interface | What it covers |
| --- | --- |
| [curl/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl) | Raw REST control-plane examples as runnable `curl` shell scripts — the most complete reference, covering every API endpoint |
| [json/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/json) | Expectation and initialiser JSON payloads, usable directly with `curl -d @file.json` or any HTTP client |
| [java/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java) | Java client and proxy examples — a buildable Maven module covering mocking scenarios and proxy usage with several HTTP libraries |
| [node/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/node) | Node.js and TypeScript client examples, including callbacks, LLM mocking, MCP mocking, OpenAPI expectations and request retrieval |
| [python/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/python) | Python client examples covering response actions, forward actions, request matchers, OpenAPI expectations, verification, and LLM and MCP mocking |
| [ruby/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/ruby) | Ruby client examples covering response actions, forward actions, request matchers, OpenAPI expectations, verification and proxying |
| [go/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/go) | Go client examples, including expectation creation and interactive breakpoints that modify proxied responses in flight |
| [dotnet/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/dotnet) | .NET and C# client examples, including expectation creation and interactive breakpoints that modify proxied responses in flight |
| [rust/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/rust) | Rust client examples, including expectation creation and interactive breakpoints that modify proxied responses in flight |
| [php/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/php) | PHP client examples (REST only) covering expectation creation and static forward overrides — no WebSocket breakpoints |
| [postman/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/postman) | A Postman collection covering the control-plane REST API, ready to import ([API collections](api-collections.md)) |
| [bruno/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/bruno) | A [Bruno](https://www.usebruno.com/) collection covering the control-plane REST API (expectations, verify, scenario, contract, pact, chaos, SLO, OIDC, SAML, SCIM and more) ([API collections](api-collections.md)) |
| [docker-compose/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose) | Deployment recipes: mocks from OpenAPI, a record-and-replay proxy, a validating proxy, a chaos proxy, mTLS, persistence and an expectation initialiser ([below](#docker-compose-recipes)) |
| [kubernetes/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/kubernetes) | Deployments on a local k3s cluster (k3d), including [load-injection metrics in Grafana](#kubernetes-load-injection-metrics-in-grafana) over Prometheus and OpenTelemetry |
| [chaos/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos) | Fault injection across the HTTP, TCP, gRPC and LLM layers, as runnable `curl` scripts ([below](#chaos-engineering-scenarios)) |
| [wasm/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm) | Custom WASM body-matcher rules in Rust (prebuilt) and Go, and the `mockserver-wasm-sdk` for typed matching on the request envelope |

> [!WARNING]
> **Differs from MockServer.** The `java/` examples that start a server in the test JVM (`ClientAndServer`, the JUnit
> rule and extension) start this one only with the [Java launcher](../java-launcher.md) in place of
> `mockserver-netty`, and the Node examples that start a server through `mockserver-node` start Java MockServer
> ([Clients](clients.md#javascript)). See [the divergences](../divergences.md) ("In-JVM entry points").

## Feature categories (curl/ and json/)

The [curl/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl) and
[json/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/json) directories are the most complete
reference: they cover every endpoint of the control plane, in one subdirectory per feature. Both trees have the same
categories, as shell scripts and as raw JSON payloads. Stateful scenario examples for each client are under
`examples/<language>/scenario/` (curl, json, java, node, python, ruby, go, dotnet, rust, php).

| Category | What it covers |
| --- | --- |
| [create_expectation/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/create_expectation) | Basic expectation creation, arrays of expectations, hit-count limits, time-to-live expiry, and update by id |
| [matchers/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/matchers) | Request matching by path, method, query parameters, headers, cookies and body (regex, XML, JSON, JSON Schema, JsonPath, XPath, fuzzy) |
| [response_action/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/response_action) | Canned HTTP responses: status codes, headers, cookies, delays, weighted responses, switching on hit count, generated from a JSON Schema |
| [forward_action/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/forward_action) | Forwarding requests to upstream hosts over HTTP and HTTPS, with request and response overrides |
| [forward_fallback/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/forward_fallback) | Forwarding with a fallback response when the upstream answers an error or times out |
| [template_response/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/template_response) | Responses generated from JavaScript or Velocity templates |
| [template_forward/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/template_forward) | Forwarded requests built from JavaScript or Velocity templates |
| [error_action/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/error_action) | Error actions: drop the connection, return random bytes |
| [callback/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/callback) | Java class callback actions |
| [forward_class_callback/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/forward_class_callback) | Forwarding requests through a Java class callback |
| [verify/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/verify) | Verifying recorded requests by count (exact, at least, at most), sequence, OpenAPI operation and response |
| [retrieve/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/retrieve) | Retrieving recorded requests, request-response pairs, log messages, and active or recorded expectations |
| [clear/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/clear) | Clearing expectations and logs selectively, by request matcher, OpenAPI operation, expectation id, or logs only |
| [reset/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/reset) | Resetting the server (clearing all state) |
| [openapi/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/openapi) | Expectations from an OpenAPI spec URL, by operation, or from the class path |
| [contract/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/contract) | Running an OpenAPI spec as a contract test against a live service |
| [pact/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/pact) | Importing a Pact v3 contract with a provider state, and activating the state so that it matches |
| [scenario/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) | Stateful scenarios: state-machine flows (`scenarioName` / `scenarioState` / `newScenarioState`), sequential and cycling responses (`responseMode`), timed and externally triggered transitions, and correlation across protocols |
| [graphql/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/graphql) | Importing a GraphQL SDL and matching requests with the GraphQL query AST body matcher |
| [grpc_stream/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/grpc_stream) | gRPC server-streaming responses and gRPC error statuses |
| [websocket/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/websocket) | WebSocket expectations with subprotocol and message matchers |
| [sse/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/sse) | A Server-Sent Events response with several events |
| [binary_response/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/binary_response) | Raw binary data (base64-encoded) in a response |
| [dns_response/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/dns_response) | DNS A record and NXDOMAIN responses |
| [llm/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/llm) | OpenAI-style chat completion, embedding and rerank responses |
| [mcp/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/mcp) | An MCP server tool (`tools/list` and `tools/call`) over JSON-RPC |
| [a2a/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/a2a) | An A2A agent card, and completed A2A tasks (the Agent-to-Agent protocol) |

> [!WARNING]
> **Not in this server.** The JavaScript examples of `template_response/` and `template_forward/` need a JavaScript
> engine, which this server never ships (nor does MockServer's own image: only MockServer started from its jar with
> GraalJS runs one); their Velocity examples run here. Write a template in Velocity or Mustache instead.

> [!WARNING]
> **Differs from MockServer.** The `callback/` and `forward_class_callback/` examples name a Java class, which this
> server does not load from a class path: it finds a callback in its callback plugins, native or WASM
> ([callback plugins](../callback-plugins.md)). The `openapi/` example that reads a spec from the class path reads it
> here from the roots of the `mockServer.classPath` startup property, then the file system. See [the divergences](../divergences.md) ("Where callback classes come from",
> "Where class-path resources come from").

## Chaos engineering scenarios

The [chaos/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos) directory shows fault
injection at several layers: TCP, HTTP, gRPC and LLM.

| Scenario | Layer | What it shows |
| --- | --- | --- |
| [http_latency_gaussian](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/http_latency_gaussian) | HTTP | Latency with a Gaussian distribution on a mocked response |
| [http_error_with_retry_after](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/http_error_with_retry_after) | HTTP | A deterministic 503 error with a `Retry-After` header |
| [connection_drop_seeded](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/connection_drop_seeded) | HTTP | TCP connections dropped with a probability, from a fixed seed so that runs repeat |
| [gradual_degradation_ramp](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/gradual_degradation_ramp) | HTTP | An error probability that ramps from 0% to 100% over a set duration |
| [outage_window_controllable_clock](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/outage_window_controllable_clock) | HTTP | A time-based outage window, on the controllable clock (`PUT /mockserver/clock`) |
| [named_quota_rate_limit](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/named_quota_rate_limit) | HTTP | Fixed-window rate limiting with a named, shared quota counter |
| [service_scoped_profile_with_live_patch](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/service_scoped_profile_with_live_patch) | HTTP | A service-level chaos profile, changed live with `PATCH` |
| [tcp_reset_peer](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/tcp_reset_peer) | TCP | A TCP RST (reset) on connections to a target host |
| [tcp_bandwidth_throttle](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/tcp_bandwidth_throttle) | TCP | Bandwidth to a target host throttled at the TCP layer |
| [grpc_status_chaos](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/grpc_status_chaos) | gRPC | gRPC error statuses with latency and custom trailers |
| [llm_midstream_truncation](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/chaos/llm_midstream_truncation) | LLM | An LLM streaming (SSE) response cut off part way |

## Docker Compose recipes

The [docker-compose/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose) directory
holds quick-start recipes and configuration permutations. They name MockServer's image, `mockserver/mockserver`; to run
one against this server, put this server's image in its place in the recipe's `docker-compose.yml`
([Installation](installation.md#docker-compose)).

| Recipe | What it does |
| --- | --- |
| [mock-from-openapi](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/mock-from-openapi) | Serves mocks generated from a mounted OpenAPI spec |
| [record-replay-proxy](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/record-replay-proxy) | Proxies to an upstream and records the traffic to a file that can be replayed |
| [validation-proxy](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/validation-proxy) | Proxies to an upstream and validates requests and responses against an OpenAPI spec |
| [chaos-proxy](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/chaos-proxy) | Proxies to an upstream while injecting latency and intermittent errors |
| [docker_compose_with_mtls](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/docker_compose_with_mtls) | Serves mocks over mutual TLS (mTLS), with a mounted CA and client-certificate verification |
| [docker_compose_with_persisted_expectations](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/docker_compose_with_persisted_expectations) | Persists expectations to a mounted file, so that they survive a restart of the container |
| [docker_compose_with_expectation_initialiser](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/docker_compose_with_expectation_initialiser) | Loads expectations from a mounted initialiser JSON file when the container starts |

The directory also holds several `server_port_*` and forward or remote-host permutations (the port set by the command,
by the short or long environment variable name, from a custom or the default properties file, and a forward with an
override); browse it for the full set. The `docker_compose_*` recipes and these permutations are the ones this
server's CI runs against its image.

## Kubernetes: load injection metrics in Grafana

The [kubernetes/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/kubernetes) examples run on a
local [k3s](https://k3s.io) cluster (through [k3d](https://k3d.io)), so they need only Docker, no cloud cluster.

| Example | What it covers |
| --- | --- |
| [load-injection-observability](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/kubernetes/load-injection-observability) | A one-command stack — the server, Prometheus, an OpenTelemetry Collector and Grafana — that drives a load scenario ([Load injection](load-injection.md)) and draws every load-injection metric on a **provisioned Grafana dashboard**: active virtual users, throughput and request rates, p50/p90/p95/p99 latency, failures and status codes, throttling, data transfer, and the pod's CPU and memory. The same metrics are exposed over **both Prometheus and OpenTelemetry (OTLP)**, so the injector can be charted beside your system under test on one dashboard. |

It shows the observability section of [Load injection](load-injection.md) at work: `./run.sh` creates the cluster,
starts the run and
opens Grafana on `localhost:3000`.

> [!WARNING]
> **Differs from MockServer.** The dashboard's JVM panels (heap, garbage collection, threads) stay empty with this
> server, which has no JVM: it exports the standard Prometheus process series (`process_*`) in their place. The stack
> deploys MockServer's image; set this server's image in its manifests to run it against this one. See
> [the divergences](../divergences.md) ("`GET /mockserver/metrics` JVM series").

## Next steps

- [Getting started](getting-started.md): start the server, set up your first expectation and verify requests, step by
  step.
- [Clients](clients.md): control the server from Java, JavaScript, Python, Ruby, Go, .NET, Rust, PHP or the REST API.

---

*Derived from MockServer's documentation, [MockServer Examples](https://www.mock-server.com/mock_server/examples.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
