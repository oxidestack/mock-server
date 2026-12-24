# Changelog

<!-- markdownlint-configure-file { "MD013": false, "MD024": { "siblings_only": true } } -->

All notable changes to mock-server, newest release first. The layout is
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/)'s, with sections for the people who run the service: Action
required, Security, Features, Bug fixes, Performance and Other changes. The versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

The changes since the last release are the release notes of the commits after its tag; a release gathers them into
its section below.

## [9.4.1] - 2026-12-23

Catches up with MockServer 9.4.1: the server reports 9.4.1, so the 9.4.1 Java client and the 9.4.1 Testcontainers
module accept it, and its behaviour follows that release. Two more settings become start-up only, PEM keys and import
errors follow the 9.4.1 image's libraries, and the reported JVM facts follow its Temurin 27.0.1.1. The upgrade guide
lists what a deployment has to change.

### Action required

- initializationJsonPath and initializationOpenAPIPath can no longer be changed by a configuration update; set them at start-up. An update that supplies a different value is ignored with a warning. See the upgrade guide, which also says how to load expectations at run time instead.

### Bug fixes

- Private keys and CA keys in PEM are read, and their failures worded, as MockServer 9.4.1 does (BouncyCastle 1.87).
- `mockserver import` reports a line break inside a JSON string and a broken surrogate escape in a property name with the same message, line and column as MockServer.
- The JVM version a template reads with `systemValue.property` and the `Java/` User-Agent the server sends are those of the MockServer 9.4.1 image (Temurin 27.0.1.1).
- A WebSocket upgrade over HTTP/3 ends the stream with a logged handler exception, as MockServer 9.4.1 does, and a scripted WebSocket write that fails after a corrupt TLS record is logged as a closed SSL engine.
- The Helm chart's README on Artifact Hub names the chart's own version in its Version and AppVersion badges instead of 9.2.0.

[9.4.1]: https://github.com/oxidestack/mock-server/compare/v9.4.0...v9.4.1

## [9.4.0] - 2026-12-22

Catches up with MockServer 9.4.0: the server reports 9.4.0, so a 9.4.0 Java client accepts it, and its behaviour
follows that release. One setting becomes start-up only, JSON error texts follow the 9.4.0 image's newer JSON parser,
the reported JVM facts follow its Temurin 27 runtime, and two request log entries are no longer written once per
expectation. The upgrade guide lists what a deployment has to change.

### Action required

- customJsonUnitMatchersClass is start-up only; a configuration update that changes it is ignored with a warning. The server loads no Java classes, so the setting still does nothing. See the upgrade guide.

### Bug fixes

- The admission webhook answers 404 to a path that only starts with the `/inject` or `/healthz` context, such as `/injector`, as the 9.4.0 image does.
- A JSON property file or a remote JSON Schema that holds invalid UTF-8 is reported with the 9.4.0 image's error text: overlong encodings, surrogates and code points above U+10FFFF are refused, and a bad continuation byte shows only itself.
- A JSON property file with a line break inside a string reports the 9.4.0 image's line in its error, and a remote JSON Schema with trailing characters after a root number is reported as the image does.
- The reported JVM properties, trust roots and connection-refused texts follow the 9.4.0 image's Temurin 27 and Debian trust store.
- Drift detection and the gRPC bidirectional-streaming routing peek no longer write a matched / did-not-match log entry per expectation; the request's own match entries are the only ones, within maxLoggedMatchFailures.
- A request answered before its body is read no longer writes an uncapped, duplicated did-not-match entry for each respondBeforeBody expectation; it is logged within maxLoggedMatchFailures.

[9.4.0]: https://github.com/oxidestack/mock-server/compare/v9.3.0...v9.4.0

## [9.3.0] - 2026-12-20

Catches up with MockServer 9.3.0: the server reports 9.3.0, so a 9.3.0 Java client accepts it, and its behaviour
follows that release. Proxy credentials now cover SOCKS and HTTP/3, a few settings become start-up only, CONNECT
tunnels carry any TCP protocol, streamed forwards record more of what they relay, and a WebSocket MQTT stack
overflow is fixed. The upgrade guide lists what a deployment has to change.

### Action required

- With proxy credentials set, a SOCKS5 client must authenticate, a SOCKS4 client is refused and an HTTP/3 CONNECT-UDP needs Proxy-Authorization. See the upgrade guide.
- velocityDisallowClassLoading, javascriptAllowedClasses, javascriptDisallowedClasses and the AsyncAPI Kafka and MQTT TLS stores are start-up only; a configuration update that changes them is ignored with a warning. See the upgrade guide.
- A proxied request to another host whose path is one of the server's API routes is now matched and forwarded, not served by the control plane. See the upgrade guide.
- The http1PipeliningInOrder property is removed: pipelined requests are always answered in order.

### Security

- With proxy credentials set, a proxy request for another host needs them before any expectation is matched, the Basic scheme is accepted in any case, and Proxy-Authorization is never logged, recorded or forwarded. (9611959)
- A forward destination that an upstream proxy could read differently from the forward-target checks is now refused: a Host header that is not one host, a non-canonical numeric IPv4 host, and IPv6 addresses carrying a blocked IPv4 address. 0.0.0.0/8 is blocked by forwardProxyBlockPrivateNetworks. (forward, acbaa1c)
- A forwarded request with a header name or value holding CR, LF or NUL is no longer sent as it is: the forward logs ERROR "exception encoding request" and sends the request line alone, like MockServer. (forward, bbf59b7)
- Update ws_stream_tungstenite to 0.15.1, which fixes a remote stack overflow over WebSocket MQTT connections (RUSTSEC-2026-0694). (deps, d98a627)

### Features

- AsyncAPI Kafka and MQTT TLS key and trust stores are now set only at start-up through the asyncKafkaSsl* and asyncMqttSsl* properties; requests that name a store are refused, and a configuration update that supplies a startup-only secret is ignored with a warning. (asyncapi, efe9e0a)
- An SSE event of an httpSseResponse accepts a comment, sent as SSE comment lines before the event's fields. (dataplane, d07f61c)
- The dashboard's SSE editor has a comment per event, a tab shows the held breakpoint items of another server, a ?host= link opens in its own workspace, and the Verify caption states what the response matcher covers. (dashboard, f2dbf0b)
- New opt-in property recordOpenStreamsOnStop: a streamed forward still open when the server stops is ended and recorded as complete, marked x-mockserver-stream-closed-by-mockserver-stop, before the process exits. (config, 7c5c2d1)
- velocityDisallowClassLoading, javascriptAllowedClasses and javascriptDisallowedClasses can no longer be changed by a configuration update; set them at start-up. An update that supplies a different value is ignored with a warning. (config, 76016cf)
- A CONNECT or SOCKS tunnel now carries any TCP protocol, such as PostgreSQL, MySQL, Redis or SMTP: bytes that are not TLS or HTTP are relayed to the tunnel's destination as a binary connection, matched against binary expectations and logged. It is never relayed back into the server's own ports. (dataplane, f3222cb)
- New opt-in property recordClientClosedStreamsComplete: a streamed forward the client closes part way is recorded complete, with its chunk delays and x-mockserver-stream-closed-by-client; closes MockServer makes stay truncated. (config, e84877f)
- New startup-only property proxyProtocolTrustedSources limits which connection sources may send a PROXY protocol header with transparentProxyEnabled; a header from any other source closes the connection. A PROXY v1 destination that is not an IP address of the declared family is now ignored as malformed. (7581669)
- An httpSseResponse accepts closeDelay, the time the stream stays open after its last event, and record_llm_fixtures sets it on a complete recorded stream. (dataplane, 066093f)
- keepStreamOpen on httpSseResponse keeps the stream open until the client leaves or the server stops. (dataplane, 51fdc03)
- Added forwardCredentialHeadersByHost, a startup-only setting that adds a header with a value from an environment variable to requests forwarded or proxied to a named host, without the value reaching any log, recording or configuration read. (forward, f1e0979)
- A CONNECT sent inside an HTTP/2 stream is now answered 200 and served as a tunnel, with the same proxy authentication as an HTTP/1.1 CONNECT, instead of 404. (h2, 3c1e478)
- New opt-in property recordTruncatedStreamTiming: a truncated streamed forward keeps the chunk delays captured before the cut, and record_llm_fixtures replays a truncated event stream as timed SSE. (config, f87c8c0)

### Bug fixes

- A callback WebSocket client is registered before its upgrade is acknowledged, so a callback expectation created right after registering is never answered 404, and a failed reconnect keeps the previous connection. (callbacks, a2f3a72)
- With proxy credentials set, SOCKS5 requires username/password authentication, SOCKS4 is refused and HTTP/3 CONNECT-UDP needs a Proxy-Authorization header. Startup warns when transparentProxyEnabled leaves connections unchallenged. (781211c)
- With persistence enabled, SIGTERM and SIGINT now drain requests in progress (up to stopDrainMillis) and finish writing the files before the process exits. (state, 7636d6b)
- A gRPC call forwarded or proxied with descriptors loaded is recorded and replayed as it was: a response with no message is recorded as [] and replays as a stream with no message and the real status, the server's trailing metadata (including -bin keys) is relayed, recorded and replayed as trailers, and grpc-timeout and grpc-previous-rpc-attempts no longer make a recorded expectation mismatch a call with another deadline. A sensitive trailer such as x-api-key is masked by the redaction settings. (grpc, 04ffd9b)
- A request that fails a JSON Schema body, query or header matcher is explained with the 9.3.0 wording: plain count limits and divisors, null listed in an enumeration, numbers compared by value inside constants, enumerations and unique items, and a stricter date-time format. (matcher, 4bc0ef6)
- A forward through an upstream proxy whose name does not resolve fails with the resolver's reason, as in MockServer 9.3.0. (50df501)
- HTTP/1.1 requests pipelined on one connection are always answered in the order they arrived. The http1PipeliningInOrder property is removed; a configuration that still sets it is ignored with a warning at start. (http1, 3e45279)
- record_llm_fixtures redacts body fields in SSE event data, replays each event on its own recorded delay, takes keepSseComments, and leaves the x-mockserver recording headers out of every fixture. (mcp, e5516c1)
- A CORS preflight to a control-plane route is no longer recorded as a received request, and trafficValidate while the server is stopping no longer logs an error. (dataplane, c9d0e1d)
- A forwarded gRPC call without descriptors reaches an HTTP/2-only server and relays its status in trailers, and a grpcStreamResponse sent to a gRPC-Web client is answered as gRPC-Web. (grpc, 2cdcc70)
- WebSocket frames are limited by maxRequestBodySize (from the client) and maxResponseBodySize (from a relayed upstream), as in MockServer 9.3.0: a longer frame or message closes the connection with 1009 and the same reason text, and a frame the client did not mask with 1002. A relayed close frame is answered with the same status and reason, all Sec-WebSocket-Protocol lines reach the upstream, and hop-by-hop headers are no longer relayed in the upstream handshake. (dataplane, 751c1c1)
- A NUL or DEL byte in an HTTP/1.1 request target is refused with 400, as MockServer 9.3.0 does. (http1, afc4ca5)
- A proxied request to another host is matched and forwarded even when its path is one of the server's API routes, and no control plane serves a request another MockServer forwarded as a proxy. See the upgrade guide. (dataplane, ee5952e)
- A forwarded or proxied gRPC client stream that sends no messages now reaches the upstream with no messages, instead of one empty message. (grpc, b003c9f)
- With proxy authentication configured, the Proxy-Authorization header of a gRPC bidi stream is no longer recorded or logged. (grpc, e0ab74d)
- A streamed forward records the byte size of each chunk and relays and records the trailers that end the stream; SSE fixtures replay each event when the chunk that completed it arrived, and a stream without a charset is read as UTF-8. (forward, d450915)
- The Java launcher's MockServer keeps a proxy remote host given as a name unresolved in getRemoteAddress(), as MockServer 9.3.0 does. (java-launcher, 8f69340)
- Stopping the Java launcher's MockServer no longer empties the persisted recorded expectations file the server wrote. (java-launcher, 44336c8)
- The Java launcher now starts a server whose localBoundIP is ::1 or another address of the host, instead of timing out waiting for it. (java-launcher, 8490a23)
- A proxied request that would go through forwardHttpProxy with two Host headers, or with a Host that is not one host, is now refused with 502 and logged as "proxied request refused" instead of being sent on. (dataplane, 80a9d6d)
- With proxy authentication configured, a proxy request with the right credentials that matches a respondBeforeBody expectation is served instead of answered 407. (dataplane, ad9bd24)
- The WebSocket proxy refuses an upstream that selects a subprotocol the client did not offer, and closes a side that sends a frame with the wrong mask bit with 1002 instead of relaying it. (dataplane, 3ee44e7)
- A binary connection relayed through a CONNECT or SOCKS tunnel is no longer closed by inboundConnectionIdleTimeoutMillis while it is silent. (dataplane, 24a12d4)
- A response body served as text/event-stream or application/x-ndjson without a charset is now sent as UTF-8, so a replayed recording of a stream keeps its non-ASCII text. (dataplane, 3227d4d)
- A proxied request that the server forwards back to itself through an address it cannot recognise is answered 404 instead of looping. (dataplane, 13735e3)
- With recordClientClosedStreamsComplete on, a stream whose HTTP/3 client closes the connection with a transport-level NO_ERROR close is recorded closed by the client instead of truncated. (http3, 5e50d17)

### Performance

- A matched request at INFO costs about 11% fewer instructions, and a logged request about 1% fewer at any level. (dataplane, d228fe4)
- A matched request at INFO costs about 5% fewer instructions. (dataplane, ffdabbb)

[9.3.0]: https://github.com/oxidestack/mock-server/compare/v9.2.2...v9.3.0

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
