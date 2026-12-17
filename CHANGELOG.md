# Changelog

<!-- markdownlint-configure-file { "MD013": false, "MD024": { "siblings_only": true } } -->

All notable changes to mock-server, newest release first. The layout is
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/)'s, with sections for the people who run the service: Action
required, Security, Features, Bug fixes, Performance and Other changes. The versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

The changes since the last release are the release notes of the commits after its tag; a release gathers them into
its section below.

## [9.2.2] - 2026-12-17

A patch release: less memory and CPU for many and large expectations, binary messages split across reads answered whole,
an image with a writable /tmp and a nonroot account as MockServer's, and an opt-in setting that lets a suite pinned to an
older Java client use this image. The version stays 9.2: the Java client accepts only a server of its own major.minor.

### Features

- New opt-in setting reportedVersion (MOCKSERVER_REPORTED_VERSION) makes the server report another version to clients, so a suite pinned to an older Java client can swap the image without moving the client. The default is unchanged. (config, 79fcda0)

### Bug fixes

- A scripted WebSocket message that fails because the client sent a corrupt TLS record is now always logged after the SSL or decoder fault entries, as the oracle logs it, instead of sometimes between them. (dataplane, 68b12a3)
- A server now answers its first request only after its startup log entries, including the proxy setup block, are in the event log. (dataplane, 06d3d5d)
- A logLevel change through PUT /mockserver/configuration now takes effect at once: after WARN no INFO entries are recorded or printed, and after INFO they are recorded again, as in the Java server. (control, a95d300)
- Generated and parsed RSA keys now use rsa 0.10, which fixes the Marvin timing side channel (RUSTSEC-2023-0071) of the 0.9 line. (deps, 2aab925)
- An expected JSON body whose text would pass 4 GiB is refused instead of being read out of bounds. (matcher, 908e542)
- The image has a writable /tmp and a nonroot account, as MockServer's image does: file tools that write under /tmp, a dynamic CA kept there, and the user.name and user.home a template reads now work as they do there. (image, efbbb2d)
- A binary message that arrives in several reads, as through a proxy or on a slow link, is answered by the expectation that matches it whole instead of being refused as an unknown format. (dataplane, 7f47f6e)

### Performance

- A request with a large body is answered several times faster with INFO logging: a console line quotes the first 64 KiB of its body and 128 KiB of an expectation, with their full length. The event log still holds them whole. (dataplane, 8e2ebcd)
- Creating tens of thousands of expectations in one call is faster: each one is no longer checked against a schema rebuilt for it. (control, b35ca62)
- Resetting a server that holds tens of thousands of expectations or log entries answers sooner. (control, a312458)
- A stored expectation takes about 30% less memory. (matcher, b24019d)
- A stored expectation takes about a quarter less memory. (matcher, d0402a0)
- A large request body with a Content-Length is received with fewer copies and less memory traffic, so a multi-megabyte request is served sooner. (http1, 279d776)
- The request log frees one allocation fewer when it evicts a request. (dataplane, 7213f19)
- An unmatched request among many expectations costs less CPU at INFO. (dataplane, 7166738)
- A stored expectation with a JSON body matcher takes about 260 bytes less memory. (matcher, 4b7fcfb)

[9.2.2]: https://github.com/oxidestack/mock-server/compare/v9.2.1...v9.2.2

## [9.2.1] - 2026-12-10

A patch release for large inputs: big OpenAPI specs, long request logs, many expectations and multi-megabyte bodies no longer
run the server out of memory or time, and each such case is now faster than MockServer 9.2.0. It also brings our own dashboard.

### Features

- The dashboard is our own: every function of MockServer's dashboard, in English, Russian, Chinese and Spanish, following the system's light or dark theme by default, with views MockServer's lacks (Scenarios, gRPC, Async, Metrics, Cluster, SLO, Breakpoints, Chaos, Drift, Verify, Contract, Traffic, Trace, Performance, Audit, MCP Health, LLM Optimise, Library) and a mock form that edits every matcher and action. Its live feed and REST calls are unchanged. (dashboard, 60e4c1f)

### Bug fixes

- Importing a large OpenAPI spec no longer hangs the server: a spec is parsed once, not once per operation, and the dashboard no longer parses specs again on every update. (openapi, c4b51ee)
- An expectation built from a very large OpenAPI spec, such as Stripe's, no longer crashes the server; a spec nested too deep is refused with an error instead of overflowing the stack. (openapi, ad1a8fa)
- Importing a large OpenAPI spec with PUT /mockserver/openapi, or creating expectations that name one, no longer runs the server out of memory: the spec is held once for all of its expectations. (openapi, 90cd538)
- A retrieve of active expectations too large to build in memory now answers 500 with the same advice MockServer gives, instead of the generic "unexpected error processing request" message. (control, 7ce59df)
- The server is built with serde_json 1.0.157, which fixes RUSTSEC-2026-0649 and RUSTSEC-2026-0650; neither affected it. (deps, bc86a73)
- An AsyncAPI import whose message payload refers to a schema that does not exist now reports it in MockServer's words. (asyncapi, 8413175)
- With matchersFailFast set to false, the "didn't match" log entry lists every field of the expectation. A log cleared while INFO is enabled keeps its cleared entries' places until they are evicted, as MockServer does. (state, 3b75885)
- The dashboard opens after a large OpenAPI import without running out of memory: its first frame after a 350-operation spec peaks at about 340 MiB instead of passing 4 GB. (dashboard, 29ae814)

### Performance

- Creating, updating and clearing tens of thousands of expectations is much faster: the cost of each change no longer grows with the number of expectations already stored. (state, 2a63aa2)
- Open dashboards no longer cost CPU while nothing changes, and several dashboards with the same filter share the work of each update. (dashboard, cb7eb03)
- The dashboard's first frame over a long request log is built from the entries it shows only: over 20,000 logged requests it no longer renders every entry of the log. (dashboard, 6e0075a)
- A request that matches no expectation no longer re-validates a large body against an OpenAPI operation's schema for each log entry, and an OpenAPI matcher with many operations explains a miss faster. (matcher, 795ffd8)
- A request that matches none of an OpenAPI matcher's operations is explained faster when its operations declare path parameters. (matcher, da7008e)
- Starting with a large initialization JSON file whose expectations have no ids is several times faster. The ids generated for them differ from those of earlier versions; they stay stable across restarts. (config, 00b4f5b)
- Retrieving tens of thousands of active expectations as JSON is several times faster and no longer holds a tree of each at once. (control, 51be60e)
- The first listing of many active expectations uses every processor the server may use, and clearing or resetting many expectations does less work per expectation. (control, 8788cc5)
- Clearing thousands of expectations by a filter, or resetting, takes less time. (control, 82222d9)
- Validating recorded traffic against an OpenAPI spec, and validating requests and responses against one, no longer grows slower with the number of operations in the spec. (openapi, 461a600)
- A response template over a large request body no longer parses the body for JSON-RPC fields it does not read or for its log entry as it renders. (templates, deda519)
- A count verification that fails over a long request log answers faster. (control, f0d804a)
- A verification that fails over a long request log answers faster: its console line quotes only the 100 most recent requests. (control, dcf3b01)
- Generating a load scenario from a large OpenAPI spec takes much less memory, and a spec too large to write out in full no longer fails it. (openapi, 1f2faa8)
- A request with a large body that misses an XPath, XML, XML Schema, JSON or JSONPath body matcher is answered several times faster, and an exact string body sent as text/plain is matched without a copy. (matcher, 0e3200f)

[9.2.1]: https://github.com/oxidestack/mock-server/compare/v9.2.0...v9.2.1

## [9.2.0] - 2026-12-04

The first release: a drop-in replacement for the MockServer 9.2.0 image, as Rust. Its
differences from that image are in [`docs/divergences.md`](docs/divergences.md); what a deployment has to change is
in [Upgrading](docs/guide/upgrading.md).

### Action required

- `JAVASCRIPT` response templates fail, as on the stock MockServer image (no GraalJS); rewrite them in Velocity or
  Mustache. There is no `graaljs` image variant.
- Callback classes, `initializationClass` and server extensions do not load from a class path (`/libs`,
  `/extensions`): a jar there is named in a warning and ignored; provide them as callback plugins.
- JVM settings (`JAVA_TOOL_OPTIONS`, `MOCKSERVER_JAVA_OPTS`, thread-pool counts, `javascript*`) have no effect and
  are named in one start-up WARN line; `mock-server migrate` rewrites `-Dmockserver.*` settings to
  `MOCKSERVER_*`.
- `/mockserver/metrics` has the `process_*` series and `mock_server_native_build_info` instead of `jvm_*` series.

### Features

- Wire-compatible with MockServer 9.2.0 (control plane, data plane, HTTP/1.1, HTTP/2, TLS, the `version` header and
  the Java, Node, Python, Ruby and REST clients), checked against the 9.2.0 image as oracle and against MockServer's
  own test suites.
- A static `FROM scratch` image with MockServer's port, environment and `/config` layout; every image can run
  clustered, so there is no separate `clustered` variant.
- `mock-server migrate` reports and rewrites the configuration, compose files, Helm values and test sources that
  a move from the MockServer image changes.

### Security

- Load-scenario steps apply `forwardProxyBlockPrivateNetworks` and the forward host lists, as MockServer does: a step
  to a refused destination (a loopback or private address, the cloud metadata endpoint) is not sent and counts as a
  `blocked` error. A timed-out step counts as `timeout`, no longer `connection`.
- Through `forwardHttpProxy`, a plain HTTP forward, proxied request, load step or webhook is also refused for its
  `Host` header, which the proxy is sent as the request's URI, as MockServer does: a public destination with a loopback
  or private `Host` no longer reaches it through the proxy. Forward callbacks now apply the policy too.

### Other changes

- Console output is Rust-native; the event log and the lines Testcontainers waits for are unchanged.
- Dashboard analytics are off unless `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT` and `..._KEY` are set.
