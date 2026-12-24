# Moving from MockServer

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/migrating.md) · [中文](../i18n/zh/guide/migrating.md) · [Español](../i18n/es/guide/migrating.md)
<!-- languages:end -->

This page is for a team that runs MockServer today and wants this server in its place. For most suites the move is
one changed image name: mock-server answers as MockServer 9.4.1 does, on the same port, with the same API,
configuration and clients. The first part says how to move and what to check before you do; the second lists what
MockServer 9 changed, which you meet when you come from MockServer 8 or earlier, whichever of the two servers you
move to. This server's own changes, release by release, are on [Upgrading](upgrading.md).

```mermaid
flowchart TD
    accTitle: Moving a project from MockServer to mock-server
    A[Run mock-server migrate over the project] --> B{Blockers or actions reported?}
    B -->|yes| C[Fix them: JVM options, Java classes, launchers]
    B -->|no| D[Swap the image name]
    C --> D
    D --> E{Do tests start the server in their JVM?}
    E -->|yes| F[Put the Java launcher in place of mockserver-netty]
    E -->|no| G[Run the suite]
    F --> G
    G --> H{Coming from MockServer 8 or earlier?}
    H -->|yes| I[Check the table of MockServer 9's changes]
```

## Find what needs changing

`mock-server migrate` reads a project (Compose files, Kubernetes manifests, Helm values, properties files,
Dockerfiles) and reports each setting that only a JVM understands, with what this server does with it. Take a Compose
file that runs MockServer with a property passed through `JAVA_TOOL_OPTIONS`:

```yaml
services:
  inventory:
    image: mockserver/mockserver:9.2.0
    ports:
      - "1080:1080"
    environment:
      JAVA_TOOL_OPTIONS: -Dmockserver.logLevel=WARN
```

```sh
mock-server migrate .
```

```text
docker-compose.yml
    3  rewrite  image.reference          mockserver/mockserver:9.2.0: maps to the mock-server image (same port, environment, arguments and /config layout); the reference is rewritten once the image has a published name, until then use the locally built mock-server
    7  rewrite  jvm.options.property     JAVA_TOOL_OPTIONS -Dmockserver.logLevel=WARN -> MOCKSERVER_LOG_LEVEL=WARN
summary: 2 rewrite, 0 warn, 0 action, 0 blocker  (run with --write to apply the rewrites)
```

Each finding is a `rewrite` (mechanical, applied by `--write`, which keeps the original as `<file>.orig`), a `warn`,
an `action` for you, or a `blocker`. The options that matter most:

| Option | What it does |
| --- | --- |
| `--write` | applies the rewrites in place; `--no-backup` keeps no `.orig` copies |
| `--out DIR` | writes the rewritten files under `DIR` and leaves the inputs untouched |
| `--helm-values FILE` | reads a values file of MockServer's Helm chart |
| `--env` | also checks the environment of the process that runs it |
| `--fail-on SEVERITY` | exits `1` while a finding of that severity or above remains, to fail a CI step (default `warn`) |
| `--format json` | the report as JSON |

`mock-server migrate --help` lists the rest. MockServer's own command line has no `migrate`.

What `migrate` flags, the server itself ignores: JVM options (`JAVA_TOOL_OPTIONS`, `JAVA_OPTS`, `-Xmx` and the
rest), Java classes in `/libs`, logging configuration files. At start it prints one warning naming those it finds
([Configuration](configuration.md#settings-that-are-rust-native)).

## Swap the image

The image takes MockServer's place unchanged: port `1080`, the `MOCKSERVER_*` environment variables, the command-line
arguments and the `/config` directory are the same.

```sh
# before
docker run -d -p 1080:1080 mockserver/mockserver:9.2.0
# after
docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.4.1
```

In Testcontainers, give the module this image and declare it a substitute with
`asCompatibleSubstituteFor("mockserver/mockserver")` ([Testcontainers](testcontainers.md)). With Helm, use this
project's chart or set this image in MockServer's ([Helm and Kubernetes](kubernetes.md)). The client libraries need no
change ([Clients](clients.md)), with one rule for the Java client: **the Java client must match the image's major and
minor version, or set `reportedVersion`.** The Java client refuses a server that reports another major and minor
version than its own, and this image reports 9.4.1 as MockServer's does. A suite pinned to a 5.x, 9.1, 9.2 or 9.3
client either moves to the 9.4 client or sets `MOCKSERVER_REPORTED_VERSION=5.15.0` (its own version) on the image
([`reportedVersion`](configuration.md#reported-version)); the other clients do not check the version
([Client compatibility](client-compatibility.md)).

Two things about the image differ:

- **One image, no variants.** HTTP/3 and clustering are in every image; there are no `-http3`, `clustered-` or
  `graaljs` tags, and no Helm `image.variant`.
- **The health check** is the binary's own `healthcheck` subcommand, not MockServer's `/mockserver-healthcheck`
  script. A probe of your own that calls `PUT /mockserver/status` works on both
  ([Installation](installation.md#health-checks)).

## Tests that start the server themselves

`ClientAndServer`, the JUnit 4 rule, the JUnit 5 extension, the Spring `@MockServerTest` listener and the Spring Boot
starter start a server inside the test's JVM through `mockserver-netty`, which is Java MockServer. Exclude it and add
the Java launcher, an artifact with the same classes that starts this server's binary instead; the test code stays as
it is. [Running the server](running.md#the-java-launcher) has the dependencies, how the launcher finds the binary, and
the few methods that cannot work across a process boundary. Use the plain artifacts, not the shaded
`-no-dependencies` ones, which carry their own `mockserver-netty` inside.

The Maven plugin, the WARs, `mockserver-node`, Homebrew and the server launchers of the Node, Python, Ruby, Go, .NET
and Rust clients start Java MockServer and have no counterpart here.
[Launchers that do not start this server](running.md#launchers-that-do-not-start-this-server) names the replacement
for each.

## What MockServer 9 changed

MockServer 9.0.0 was a major release, and 9.1.0, 9.2.0 and 9.3.0 fixed more settings at start-up. This server behaves as
9.4.1 does, so a project that comes from MockServer 8 or earlier meets each change below on either server. Every
`BREAKING` entry of MockServer's
[changelog](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md) up to 9.3.0 is here, with
the non-breaking changes that still alter what an unchanged setup does. A section says where this server does
something else.

Most of them touch only those who use the feature they name. Five can touch a plain HTTP mock with no special
configuration:

1. a `statusCode` outside 100–999 is refused, with no way to turn that off;
2. an unexpected failure inside the server answers a control-plane request with `500`, no longer `400`;
3. a verification that matched too often fails with new wording;
4. a repeated `id` in an initialization file keeps the last entry, no longer the first;
5. the log keeps at most 50 did-not-match entries per request.

A property below is set as any other: an environment variable (`MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR=false`),
`-Dmockserver.templateFailureAsServerError=false` on the command line or in a properties file, or, for one that may
change while the server runs, `PUT /mockserver/configuration` ([Configuration](configuration.md)).

### Who needs to act

| Change | You are affected if | Do this |
| --- | --- | --- |
| [A failed template answers 500](#a-response-or-forward-template-that-fails-answers-500-not-404) | you use response or forward templates | expect `500` where you saw `404` or `502`, or set `templateFailureAsServerError=false` |
| [50 did-not-match log entries](#at-most-50-did-not-match-entries-per-request) | you have more than 50 expectations and read did-not-match entries at `INFO` | set `maxLoggedMatchFailures=-1` |
| [Binary expectations answer on proxied connections](#binary-expectations-answer-on-proxied-connections) | you proxy binary traffic and have binary expectations on the same server | set `matchBinaryExpectationsWhenProxying=false` to forward everything |
| [statusCode must be 100–999](#a-statuscode-outside-100999-is-refused) | an expectation or file has `statusCode` `0` or another value out of range | set the status you meant |
| [HTTP/3 needs its port](#http3-and-dns-refuse-to-start-without-their-ports) | you set `http3Port` | free the port if another process holds it; nothing to install here |
| [DNS needs its port](#http3-and-dns-refuse-to-start-without-their-ports) | you set `dnsEnabled=true` with a fixed `dnsPort` | free the port, or leave `dnsPort=0` |
| [Internal failures answer 500](#an-internal-failure-answers-500-not-400) | your code reads any control-plane `400` as "my input was wrong", or catches the Java client's `IllegalArgumentException` as a catch-all | treat `500` as a fault in the server; `400` still means your request was refused |
| [Control-plane mTLS trusts only its chain](#control-plane-mtls-trusts-only-its-configured-chain) | you use `controlPlaneTLSMutualAuthenticationCAChain` with certificates signed by the server's own CA, or require control-plane mTLS with no chain and the bundled CA | put the server's CA in the chain, or give the server its own CA |
| [mTLS never trusts the bundled CA](#mtls-never-trusts-the-bundled-certificate-authority) (9.1.0) | you use `tlsMutualAuthenticationRequired` or `tlsMutualAuthenticationCertificateChain` while the server uses its default CA | give the server its own CA, or name the CA that signs your client certificates |
| [One upstream connection per client](#one-upstream-connection-per-client-connection) | you proxy a binary protocol | remove `forwardBinaryRequestsWithoutWaitingForResponse`; check your upstream proxy allows `CONNECT` to ports other than 443 |
| [A repeated id keeps the last entry](#a-repeated-id-keeps-the-last-entry) | an initialization file repeats an `id` | remove the repeats, or put the entry you want last |
| [Over-count failures say "found"](#a-verification-that-matched-too-often-says-found) | tests assert the text of a `never()`, `atMost`, `exactly` or `between` failure | update the assertion |
| [Response-body verification applies the matcher](#response-body-verification-applies-its-matcher) | response verifications use a regex, JSON path, schema, XPath, form, multipart, fuzzy, GraphQL, JSON-RPC, WASM or `allOf` matcher, or `matchType` or `not` | fix the matcher or the code: it passed only because the matcher was ignored |
| [OpenAPI verification counts one operation](#openapi-verification-counts-only-the-named-operation) | you verify with `openAPI(...)` and an `operationId` | the same |
| [AsyncAPI counts go in `count`](#asyncapi-verification-takes-its-counts-inside-count) | you send `atLeast`, `atMost` or `exactly` at the top level of `PUT /mockserver/asyncapi/verify` | move them into `count` |
| [Log entries write each body once](#log_entries-write-each-body-once) | you read a body from an entry's `message` or `arguments` | read `httpRequest` or `httpResponse` |
| [GenAI spans renamed](#genai-trace-spans-have-new-operation-names) | traces, dashboards or alerts match `gen_ai.operation.name == "chat"` | also match `generate_content` and `text_completion` |
| [Node `llm` typings](#mockserver-clientllm-has-no-default-export) | TypeScript imports `mockserver-client/llm` by default | use a named import |
| [Node `exports` map](#the-node-packages-have-an-exports-map) | you import a path of `mockserver-client` or `mockserver-node` the map does not name | import the package or a listed path |
| [Node recorded requests typed as requests](#recorded-requests-are-typed-as-requests) | TypeScript types `retrieveRecordedRequests` results as `HttpResponse[]` | narrow each result to `HttpRequest` |
| [Rust enums non-exhaustive](#every-public-rust-enum-is-non_exhaustive) | a Rust `match` lists every variant of a client enum | add a `_ =>` arm |
| [Go module path `/v9`](#the-go-modules-moved-to-v9) | you use the Go client or the Testcontainers Go module | change the import path |
| [Trusted pages only](#only-trusted-web-pages-may-call-the-control-plane) (9.1.0) | a browser page on another host, or a dashboard behind a proxy that rewrites `Host`, calls the API; or you set `corsAllowOrigin` for that | set `controlPlaneCorsAllowOrigin` |
| [Security settings fixed at start-up](#settings-fixed-at-start-up) (9.2.0) | you change `forwardProxyBlockPrivateNetworks`, file paths, control-plane authentication, authorization or auditing, `dashboardAnalyticsEndpoint`, `noProxyHosts` or the cluster fan-in settings while the server runs | set them before it starts |
| [A new LLM endpoint drops the key](#a-new-llm-endpoint-drops-the-key) (9.2.0) | you change `llmBaseUrl` or `llmProvider` at runtime and rely on the earlier key | send `llmApiKey` in the same request |
| [Kafka SASL set at start-up](#kafka-sasl-login-and-brokers-are-fixed-at-start-up) (9.2.0) | you send `kafkaSecurity.saslJaasConfig`, or SASL requests naming other brokers | set `asyncKafkaSaslJaasConfig` and `asyncKafkaBootstrapServers` at start-up |
| [Kafka and MQTT TLS stores set at start-up](#kafka-and-mqtt-tls-stores-are-fixed-at-start-up) (9.3.0) | you send `kafkaSecurity.ssl*` or `mqttSecurity.sslProperties`, or change `asyncMqttBrokerUrl` while an MQTT store is set | set the `asyncKafkaSsl*` and `asyncMqttSsl*` properties at start-up |
| [Template class settings set at start-up](#template-class-settings-are-fixed-at-start-up) (9.3.0) | you change `velocityDisallowClassLoading`, `javascriptAllowedClasses` or `javascriptDisallowedClasses` while the server runs | set them before it starts |
| [Recording through retrieve needs `MUTATE`](#recording-through-retrieve-needs-the-mutate-role) (9.2.0) | with `controlPlaneAuthorizationEnabled`, a read-only principal sends `forwardUnmatchedTo` | grant it `MUTATE` |
| [WARs enforce mTLS](#wars-enforce-mutual-tls) (9.2.0) | you deploy `mockserver-war` or `mockserver-proxy-war` | not this server, which is not a WAR |

## Changed defaults and stricter checks

### A response or forward template that fails answers 500, not 404

`templateFailureAsServerError` is `true` by default. A template that throws, does not parse, times out or renders
something that is not a valid response or request is answered `500`, with the header
`x-mockserver-template-error: true` and the error as the body. MockServer 8 answered `404`, or `502` for a forward
template. The error is logged either way.

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{"httpRequest": {"path": "/inventory/broken"}, "httpResponseTemplate": {"templateType": "VELOCITY", "template": "#if("}}'
-->

```bash status=500
curl -i "http://localhost:1080/inventory/broken"
```

`templateFailureAsServerError=false` brings back the old answers ([Configuration](configuration.md)).

### At most 50 did-not-match entries per request

At `INFO`, a request compared with more than 50 expectations logs the first 50 "request didn't match expectation"
entries, and the closest-match entry says how many it left out. Every expectation is still compared: which one
answers, the closest match, the hint in a `404` and the explain output are unchanged. Only what `retrieveLogMessages`,
`LOG_ENTRIES` and the dashboard's log show is shorter. `maxLoggedMatchFailures=-1` logs every comparison.

### Binary expectations answer on proxied connections

On a connection the server proxies (port forwarding, a PROXY protocol header, transparent proxying), MockServer 8
never consulted binary expectations. With `matchBinaryExpectationsWhenProxying` `true` by default, a message whose
bytes match a binary expectation is answered by it and not forwarded; other messages are forwarded as before. To
forward everything, set it to `false`, at start or while the server runs:

```bash
curl -i -X PUT "http://localhost:1080/mockserver/configuration" -d '{
  "matchBinaryExpectationsWhenProxying": false
}'
```

In a test JVM, `ConfigurationProperties.matchBinaryExpectationsWhenProxying(false)` sets the system property, which
the Java launcher passes on to the server with the JVM's other `mockserver.*` properties.

### A statusCode outside 100–999 is refused

MockServer 8's dashboard turned a blank status code into `0` and registered it, and the server then answered
`HTTP/1.1 0`, which HTTP clients refuse. An expectation whose `statusCode` lies outside 100–999 is now refused with
`400`, naming the field; any three-digit code, even `999`, is accepted:

```bash status=400
curl -i -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "statusCode": 0 }
}'
```

Files are treated more gently. An invalid expectation in an `initializationJsonPath` file, or among persisted
expectations restored from a cloud blob store, is skipped with a WARN that names its position, id and path, and the
rest of the file loads; MockServer 8 skipped the whole file. With `failOnInitializationError=true`, a skipped entry
still fails the start. A `persistedExpectationsPath` file that held one is copied to
`<file>.invalid-entries-<timestamp>.bak` before the server first writes over it. Search your files for
`"statusCode" : 0` and other out-of-range values.

### HTTP/3 and DNS refuse to start without their ports

**HTTP/3.** With `http3Port` set, a server that cannot bind that UDP port refuses to start; MockServer 8 logged a
warning and served HTTP/1.1 and HTTP/2 only. MockServer 9 also moved its QUIC libraries into an opt-in jar and, for a
time, an opt-in image (`-http3` tags, Helm `image.variant=http3`); since the release that fixed
[#2869](https://github.com/mock-server/mockserver-monorepo/issues/2869) its standard image serves HTTP/3 and those
tags are aliases. This server has nothing to opt into: the image and the binary serve HTTP/3 whenever `http3Port` is
set ([Installation](installation.md#http3)). Without `http3Port`, nothing changes.

**DNS.** With `dnsEnabled=true`, a server that cannot start its DNS listener refuses to start, where MockServer 8 ran
without DNS. With `dnsPort` at its default, `0`, the operating system picks a free port and this rarely happens. It
does happen when several servers share one fixed `dnsPort`, such as parallel test forks reading one properties file:
MockServer 8 let the first serve DNS and the others silently not; now every one but the first fails with:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=1053) but UDP port 1053 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false
```

Free the port, choose another, go back to `dnsPort=0`, or set `dnsEnabled=false`.

### An internal failure answers 500, not 400

A fault inside the server while it handles a control-plane request was answered `400 Bad Request` with the
exception's message, which read as a mistake in your request. It is answered `500 Internal Server Error` with
`unexpected error processing request, see the MockServer log for correlation id: <id>`, and the log holds the details
under that id. A request the server cannot accept (unreadable JSON, a matcher that fails validation, an invalid
parameter, an unsupported operation) still gets `400` with what is wrong.

How the clients report it:

| Client | A `500` |
| --- | --- |
| Java | `ClientException`. `retrieveLogsByCorrelationId` and `retrieveActiveExpectations(requestDefinition, format)` now throw for every status from 400 up, where they returned the error body: `IllegalArgumentException` for `400`, `AuthenticationException` for `401`, `ClientException` for the rest ([Troubleshooting matching](troubleshooting-matching.md#retrieving-logs-by-correlation-id)) |
| PHP | `MockServerException`, where it was `InvalidRequestException` |
| Rust | `Error::UnexpectedStatus`, where it was `Error::InvalidRequest` |
| Node, Python, Ruby, Go, .NET | as before |

### Control-plane mTLS trusts only its configured chain

With control-plane mTLS and `controlPlaneTLSMutualAuthenticationCAChain` set, both sides used to trust the server's
own CA (`certificateAuthorityCertificate`, by default the bundled one, whose private key is public) besides the chain.
They now trust the chain alone:

- **The server** accepts only client certificates the chain signs. If the server's own CA signs yours, add it to the
  chain; if that CA is the bundled one, sign your client certificates with a CA of your own. With control-plane mTLS
  required and no chain, a server that would fall back to the bundled CA refuses to start: set the chain, or give the
  server its own CA with `certificateAuthorityCertificate` and `certificateAuthorityPrivateKey`.
- **The Java client** (`MockServerClient`, the JUnit rule and extension, the Spring listener) trusts only the chain
  for the server's certificate. If the server's default CA signs that certificate, add the CA to the client's chain,
  or the handshake fails. Where the server reads the same chain (the JUnit rule and extension, the Spring listener,
  `ClientAndServer`), the server refuses a chain holding the bundled CA: give it its own CA instead, and put that one
  in the chain.

Without control-plane mTLS, nothing changes ([Control plane authentication](control-plane-auth.md),
[HTTPS and TLS](tls.md)).

### mTLS never trusts the bundled certificate authority

With mTLS on (`tlsMutualAuthenticationRequired=true`, or a `tlsMutualAuthenticationCertificateChain` set), the server
used to accept client certificates its own CA signed. By default that is the bundled CA, whose private key is
public, so anyone could make a certificate the server accepted. It is never trusted for client certificates now:

| Set-up | Now |
| --- | --- |
| mTLS on, no chain, default CA | the server refuses to start; `PUT /mockserver/configuration` answers `400` naming the fix |
| a chain that holds the bundled CA | the same |
| a chain without it, default CA | the server starts and trusts only the chain, so a certificate the default CA signed, such as the one `MockServerClient` presents by default, is refused |

Fix it in one of three ways: give the server its own CA (`certificateAuthorityCertificate`,
`certificateAuthorityPrivateKey`) and sign client certificates with it; set
`dynamicallyCreateCertificateAuthorityCertificate=true` so that the server makes its own; or set
`tlsMutualAuthenticationCertificateChain` to the CA that signs your client certificates. For a throwaway local test
only, `tlsMutualAuthenticationAllowBundledCa=true`, settable at start-up only, restores the old trust, and the server
logs a warning each time the bundled CA becomes trusted: at start, on a configuration change, and on each rebuild of
the TLS context ([HTTPS and TLS](tls.md)).

## Binary proxying

### One upstream connection per client connection

Proxying a binary (non-HTTP) protocol opened a new upstream connection for every message. Now a client connection
gets one upstream connection for its whole life: everything the client sends is written to it, whatever the upstream
sends back is relayed as it arrives, and closing the client's connection closes the upstream one. A client whose
upstream never answers is no longer cut off after `maxFutureTimeout`.

Through an upstream proxy, that connection is a tunnel: SOCKS5 through `forwardSocksProxy`, or `CONNECT` through
`forwardHttpsProxy` or `forwardHttpProxy`, with `forwardProxyAuthenticationUsername` and
`forwardProxyAuthenticationPassword` when set. MockServer 8 sent the raw bytes to `forwardHttpProxy` as though it were
the target. Many proxies refuse `CONNECT` to ports other than 443; list such targets in `noProxyHosts`. A refused
`CONNECT` closes the client's connection with one warning naming the proxy, the setting and the status.

A client that switches to TLS part way through, such as PostgreSQL with `sslmode=require`, has its upstream connection
upgraded on the same connection, so such a database proxies end to end. SCRAM channel binding needs
`channelBinding=disable` in the client, or the server given the database's own certificate.

`forwardBinaryRequestsWithoutWaitingForResponse` is gone, and nothing brings per-message forwarding back. A value still
set is ignored with one warning at start:

```text
MockServer configuration environment variable [MOCKSERVER_FORWARD_BINARY_REQUESTS_WITHOUT_WAITING_FOR_RESPONSE] was removed in 9.0.0 and is ignored: a proxied binary connection is always relayed
```

In Java code, remove calls to the `forwardBinaryRequestsWithoutWaitingForResponse` methods of
`ConfigurationProperties` and `Configuration`, to both `NettyHttpClient.sendRequest(BinaryMessage, ...)` overloads,
and references to `MockServerBinaryClientCodec` and its encoder and decoder. See also
[Binary expectations answer on proxied connections](#binary-expectations-answer-on-proxied-connections).

## Initialization files

### A repeated id keeps the last entry

Loading an `initializationJsonPath` file, at start or on a `--watch` reload, kept the first expectation of each
repeated `id` and ignored the later ones, although `PUT /mockserver/expectation`, which upserts each entry in turn,
always kept the last. Loading a file now keeps the last too, in the place of the first, as an update in place would;
a file loaded later still replaces an earlier file's expectation with the same id.

`mock-server lint`, and the WARN logged when a file loads, report each replaced entry as `DUPLICATE_ID`, saying
whether a later entry in the same file or a later file replaced it:

```text
expectations.json [0] any method /dup
  WARNING DUPLICATE_ID: is replaced by a later entry in the same file with the same id (any method /dup); loading a file keeps only the last entry for each id
  see expectations.json [1] any method /dup
checked 1 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

A file that relied on its first entry being served needs its ids made unique, or that entry moved last. Invalid
entries in the same files are skipped rather than fatal ([A statusCode outside 100–999 is
refused](#a-statuscode-outside-100999-is-refused)).

## Verification and logs

### A verification that matched too often says "found"

When a verification's upper bound is exceeded (`never()`, `exactly(n)`, `atMost(n)`, `between(m, n)`,
`verifyZeroInteractions()`), the failure reads:

```text
Request found 1 time but should have been found at most 0 times, expected:<...> but was:<...>
```

MockServer 8 began such a message `Request not found`, as it does for too few matches. A response verification reads `Response found ...`
likewise. Failures for too few matches still start with `Request not found` or `Response not found`.

<!-- example-setup
curl -s "http://localhost:1080/inventory/over-count"
-->

```bash status=406
curl -i -X PUT "http://localhost:1080/mockserver/verify" -d '{
  "httpRequest": { "path": "/inventory/over-count" },
  "times": { "atMost": 0 }
}'
```

Update assertions on the exact text, or assert on "found" and the counts.

### Response-body verification applies its matcher

A response verification by body (`httpResponse` in `PUT /mockserver/verify`, `httpResponses` in `verifySequence`, or
`verify(..., response()..., ...)`) with a regex, JSON path, JSON schema, XPath, XML schema, form, multipart, fuzzy,
GraphQL, JSON-RPC, WASM or `allOf` matcher, or with `matchType` or `not`, now applies the matcher. MockServer 8 ignored
it, and passed whenever any recorded response had a JSON object body. A verification that starts failing passed by
accident: fix the matcher or the code. In Java, these matchers go in `response().withBodyMatching(...)`.

### OpenAPI verification counts only the named operation

`verify` with `specUrlOrPayload` and an `operationId` ignored the specification and counted every recorded request, so
it could pass when it should not. It counts only requests for that operation. `verifySequence` was not affected.

### AsyncAPI verification takes its counts inside count

`PUT /mockserver/asyncapi/verify` (the Java client's `verifyAsyncMessage`) answers `400` for `atLeast`, `atMost` or
`exactly` at the top level, or any field it does not know, where it used to check for at least one message:

```bash status=400
curl -i -X PUT "http://localhost:1080/mockserver/asyncapi/verify" -d '{ "channel": "orders", "atMost": 0 }'
```

Put the counts in `count`:

```json
{ "channel": "orders", "count": { "atMost": 0 } }
```

### LOG_ENTRIES write each body once

An entry retrieved with `format=LOG_ENTRIES` wrote its request three times: in `httpRequest`, in `arguments`, and in
the rendered `message`. The full request and response now appear only in `httpRequest` (or `httpRequests`) and
`httpResponse`. Where `arguments` and `message` refer to that same request or response, they show its method and path
(`"POST /orders"`) or its status (`"201"`), as `compactLogFormat` writes them on the console; an argument that is a
different request, such as the one compared with, is still written in full. The MCP tools `retrieve_logs` and
`raw_retrieve` do the same. Read bodies from `httpRequest` and `httpResponse`.

### GenAI trace spans have new operation names

Following the OpenTelemetry GenAI conventions, spans that are not chat completions are no longer all named `chat`:
Gemini calls are `generate_content`; legacy, fill-in-the-middle and Ollama `/api/generate` completions, and forwarded
Bedrock `InvokeModel` calls to prompt-string models, are `text_completion`. Embeddings and rerank spans are
`embeddings <model>` and `rerank <model>`. Token and cost metrics are labelled by provider and model and do not
change. A query, dashboard or alert that selects by `gen_ai.operation.name == "chat"` or a `chat` prefix, or picks
embeddings and rerank spans by name, needs the new names ([Observability](observability.md)).

## Clients

**Java.** Besides the [control-plane mTLS chain](#control-plane-mtls-trusts-only-its-configured-chain), the
[removed binary-forwarding APIs](#one-upstream-connection-per-client-connection), the
[`500` for internal failures](#an-internal-failure-answers-500-not-400), the
[AsyncAPI counts](#asyncapi-verification-takes-its-counts-inside-count) and the
[over-count wording](#a-verification-that-matched-too-often-says-found), all above: `NottableString.withStyle`,
`withSchemaType` and `Parameter.withStyle` return a new instance instead of changing `this`, so use the returned
value.

### mockserver-client/llm has no default export

The typings of the Node client's deep import `mockserver-client/llm` describe a plain object of named exports, as the
JavaScript always was. Everything imported from `mockserver-client` itself type-checks as before.

- A default import without `esModuleInterop` or `allowSyntheticDefaultImports` no longer compiles: use
  `import llm = require('mockserver-client/llm')`, `import * as llm from 'mockserver-client/llm'`,
  `import { llm } from 'mockserver-client'`, or turn on `esModuleInterop`.
- Reading the module's `.default` is a compile error: drop it.
- Named imports, `import * as` and `require` in type-checked JavaScript work.
- A value of your own with the name of an imported builder type (`Provider`, `Role`, or one of the ten builders) is
  error `TS2440` instead of silently shadowing it: use the imported value, or rename the import
  (`import { Provider as ProviderName }`).
- An augmentation of `mockserver-client/llm` still compiles but reaches less: members added to a builder interface or
  to `Llm` are not visible on the factories, the builders or the object that path exports. Augment `mockserver-client`
  or the new `mockserver-client/llmTypes`, where the builder types now live; `TurnBuilder` is declared with the other
  builder constructors.

### The Node packages have an exports map

`mockserver-client` and `mockserver-node` declare an `exports` map, so requiring a path it does not name (a `.d.ts`
file, anything under `test/`, the launcher's `tasks/mockServer.js`) fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`. In
return, an ES module can import a deep path such as `mockserver-client/llm` without `.js`, which failed with
`ERR_MODULE_NOT_FOUND` before.

The client's map names the package and each module, with and without `.js`: `index`, `llm`, `setupMockServer`,
`mockServerClient`, `mcpMockBuilder`, `a2aMockBuilder`, `sendRequest`, `webSocketClient`, and the types-only `llmTypes`
and `mockServer`. The launcher's names `index`, `downloadJar` and `downloadBinary`. Both name `package.json`: resolve
`<package>/package.json` when you need a file by its place on disk.

### Recorded requests are typed as requests

`retrieveRecordedRequests` and `retrieveRecordedRequestsById` were typed `Promise<HttpResponse[]>` although they
return requests, so reading `path` needed a cast. They are `Promise<RequestDefinition[]>`, since a DNS or binary
filter returns DNS queries or binary messages. Code that declares `HttpResponse[]`, or reads `.headers`, `.body` or
`.cookies` directly, narrows each result first:

```typescript
if ('path' in request) {
  console.log(request.headers);
}
```

### Every public Rust enum is non_exhaustive

A `match` that lists every variant of a public enum of the Rust crate no longer compiles; add a wildcard arm:

```rust
match metric {
    LoadThresholdMetric::CheckFailureRate => ...,
    _ => ...,
}
```

`LoadThresholdMetric` gains `CheckFailureRate`, what the server sends for a `CHECK_FAILURE_RATE` threshold. The enums
the server sends (`ResponseMode`, `BinaryUpstream`, `CrossProtocolTrigger` and the `Load*` enums) gain `Unknown`: a
value a newer server sends reads as `Unknown` instead of failing the whole response. `Unknown` cannot be sent back;
serializing it, or sending an expectation or load scenario holding it, is an error and nothing reaches the server.
`upsert_raw` sends the server's JSON back unchanged.

Code that builds `Delay` or `HttpTemplate` as a struct literal, rather than with the constructors and builders, needs
the added fields: `distribution`, `template` and `template_type` on `Delay`; `delay`, `primary`, `response_override`
and `response_modifier` on `HttpTemplate`.

### The Go modules moved to /v9

Following Go's rule for major versions, the Go client's module path and the Testcontainers Go module's path end in
`/v9` from 9.0.0. Change the imports and fetch the new major version:

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9
```

### Python forward overrides

On `HttpOverrideForwardedRequest`, `http_request` and `http_response` are deprecated aliases of `request_override`
and `response_override`; before, they raised `TypeError`. Use the new names.

## The control plane in a browser, and settings fixed at start-up

MockServer 9.1.0 and 9.2.0 closed ways in which a web page, or anyone allowed to change the configuration, could
weaken a running server.

### Only trusted web pages may call the control plane

From MockServer 7.0.0 to 9.0.0, the control plane (every `/mockserver/...` path), the dashboard's live log and the
callback WebSocket answered any web page, so any site open in your browser could read recorded traffic from a server
on your machine, or change it. `controlPlaneCorsAllowOrigin` now decides which pages they answer. Left empty, the
default, they answer:

- pages on `localhost`, `127.0.0.1` or `[::1]`, any port, over HTTP or HTTPS;
- pages the server serves itself, such as the dashboard, at the same host and port, when you reach the server by
  `localhost`, an IP address, a single-word name such as a Compose service (`inventory`), a Kubernetes service name
  ending in `.svc` or `.svc.cluster.local`, or a name ending in `.internal` (`host.docker.internal`, an EC2 instance's
  internal name).

```mermaid
flowchart TD
    accTitle: Which web pages may call the control plane
    R[Browser request with an Origin header] --> L{Origin on localhost, 127.0.0.1 or ::1?}
    L -->|yes| OK[Answered]
    L -->|no| S{Served by the server itself at a safe name?}
    S -->|yes| OK
    S -->|no| A{Listed in controlPlaneCorsAllowOrigin, or its name ends in controlPlaneTrustedHostSuffixes?}
    A -->|yes| OK
    A -->|no| F[403 Forbidden]
```

The names are limited to stop DNS rebinding, where a hostile site points its own name at the server so that its page
looks like one the server served: a page at `http://evil.example.com:1080` sent with `Host: evil.example.com:1080` is
refused. A page the server serves at any other name, such as `https://mocks.example.com`, is trusted only when its
origin is in `controlPlaneCorsAllowOrigin` or its name ends in a suffix listed in `controlPlaneTrustedHostSuffixes`
(`corp.example`, for a cluster with its own domain), even when `controlPlaneCorsAllowOrigin` lists other origins.
List only names that public DNS cannot resolve, or turn on control-plane authentication; whoever controls your name
lookups (a hostile Wi-Fi network, a spoofing host on the network, the cluster's DNS) can still rebind any name but an
IP address or `localhost`.

Any other page is refused with `403`, whatever the method, before the request is handled or an expectation can answer
it; so is `Origin: null`, from a sandboxed frame or a local file. This covers every `/mockserver/...` path, a legacy
path such as `/reset` or `/expectation` with a method the API serves there, the liveness path, and the dashboard and
callback WebSockets. Its preflight gets no CORS headers. Clients that are not browsers, `curl` and the client
libraries, send no `Origin` and are not affected:

```bash status=403
curl -i -X PUT "http://localhost:1080/mockserver/status" -H 'Origin: http://evil.example.com'
```

`controlPlaneCorsAllowOrigin` and `controlPlaneTrustedHostSuffixes` are read at start-up only;
`PUT /mockserver/configuration` ignores them with a warning. Set the origin, or a comma-separated list:

```sh
-Dmockserver.controlPlaneCorsAllowOrigin=https://app.example.com
# or, in Docker
-e MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN=https://app.example.com
```

It is needed by anyone whose page on another host calls the API (a front end at `https://app.example.com`, a browser
test served from a CI host); who opens the dashboard on another host, through a proxy or ingress that rewrites
`Host`, or at a dotted name that is not `.svc`, `.svc.cluster.local` or `.internal`; who set `corsAllowOrigin` so that
a page could call the API; and who runs a Java client older than 9.1.0 behind a proxy that rewrites `Host`, since
those clients send an `Origin` built from the address they connect to on their callback and breakpoint WebSockets
(upgrade the client, or list that address, such as `http://mocks-proxy:1080`).

`corsAllowOrigin` no longer applies to the control plane. It and `enableCORSForAllResponses` still apply to mocked and
proxied responses, with these differences:

- a preflight for a request the control plane serves (a legacy path such as `/reset` or `/graphql` counts only with a
  method the API serves there, `PUT` for most) is answered under `controlPlaneCorsAllowOrigin`, not by an `OPTIONS`
  expectation or `corsAllowOrigin`;
- a `respondBeforeBody` expectation no longer answers a request the control plane serves;
- a browser request from a page `controlPlaneCorsAllowOrigin` does not allow gets `403` even where a mock would have
  answered, for: `GET` or `DELETE` on `/loadScenario/start` or `/loadScenario/stop`; `PUT /pact`; `GET` or `DELETE`
  on a deeper path under `/loadScenario/<name>/` other than `GET /loadScenario/<name>/report`; `GET`, `PUT` or
  `DELETE` under `/chaosExperiment/profiles/<name>/`; `POST` under `/chaosExperiment/apply/<name>/`; and any method on a
  `/mockserver` or `/_mockserver_` path that is not a route;
- an unmatched preflight for another method on a legacy path, such as `POST /graphql` to a mocked GraphQL API, allows
  only the requested method in `Access-Control-Allow-Methods`;
- preflights for mocked paths no longer carry a stray `deprecated` header.

The same release makes the callback WebSocket require control-plane authentication when it is on, as the dashboard's
already did. The Java, Node, Python, Go, Rust and .NET clients from 9.1.0 send their bearer token on it, and their
client certificate with mTLS, so upgrade them with the server. A browser cannot send a token, so the Node client's
browser build and the dashboard need mTLS for callbacks and breakpoints when JWT or OIDC authentication is on. A second
connection registering a client id already in use takes over at once from the same authenticated caller, and from
anyone else only when the old connection has stopped answering pings for 2 seconds; while it answers, the newcomer
gets `403` (another caller) or `409` ([CORS](cors.md)).

### Settings fixed at start-up

Up to MockServer 9.1.0, `PUT /mockserver/configuration` (or a client's `updateConfiguration`) could change these on a
running server, so anyone allowed to change the configuration could weaken it. In 9.2.0 they are read at start-up
only. A `PUT` that sets a different value is still answered, but the value is ignored, a warning is logged (never
showing a secret) and `GET /mockserver/configuration` reports the value in force; a `PUT` that sends the value already
in force, such as one returning the whole configuration, logs nothing. Set them before the server starts, as
environment variables or `-Dmockserver.` properties:

| Settings | What a runtime change could do |
| --- | --- |
| `forwardProxyBlockPrivateNetworks` (like `forwardProxyAllowedHosts` and `forwardProxyDeniedHosts` already) | switch off the block that keeps forwards, the proxy, replays and webhooks off loopback, private and cloud-metadata addresses |
| `auditLogFile`, `persistedExpectationsPath`, `persistedRecordedExpectationsPath`, `persistedRecordedRequestsPath`, `memoryUsageCsvDirectory`, `directoryToSaveDynamicSSLCertificate`, and `grpcProtocPath` (the `protoc` it runs) | send the audit log, or generated certificates and their private keys, elsewhere; point a `format=recording` import at another file. Most were read at start anyway, so for them only the reported value changes |
| control-plane mTLS (`controlPlaneTLSMutualAuthenticationRequired`, `controlPlaneTLSMutualAuthenticationCAChain`), JWT (`controlPlaneJWTAuthenticationRequired`, `…JWKSource`, `…ExpectedAudience`, `…MatchingClaims`, `…RequiredClaims`), OIDC (`controlPlaneOidcAuthenticationRequired`, `controlPlaneOidcIssuer`, `…JwksUri`, `…Audience`, `…RequiredScopes`, `…ScopeClaim`), `controlPlaneAuthorizationEnabled`, `controlPlaneScopeMapping`, `controlPlaneAuditEnabled`, `dashboardAnalyticsEndpoint` (like `controlPlaneBasicAuthentication*` already) | switch authentication off, trust another key or identity provider, grant a role, stop auditing before changing things, or send every dashboard viewer's events elsewhere. The dashboard's Audit Trail view shows whether auditing is on instead of switching it; `controlPlaneAuditReads` and `controlPlaneAuditMaxEntries` still change at runtime |
| `noProxyHosts` | route forwarded traffic around an upstream proxy you rely on for logging or data-loss checks |
| `clusterVerifyFanInPeers`, `clusterFanInPeerAuthToken` | add a host of one's own to the fan-in peers and collect the token, which can write to every node |

For example:

```sh
-e MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS=true
-e MOCKSERVER_AUDIT_LOG_FILE=/var/log/mock-server/audit.ndjson
-e MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED=true
-e MOCKSERVER_NO_PROXY_HOSTS="*.internal.corp,localhost"
-e MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS=http://mocks-1:1080,http://mocks-2:1080
```

### A new LLM endpoint drops the key

`llmBaseUrl` can still change at runtime, but up to 9.1.0 the key set earlier then went to the new endpoint, so
anyone allowed to change the configuration could collect it with a server of their own. A `PUT` that changes where the
default LLM backend sends requests (another `llmBaseUrl`, or another `llmProvider` while `llmBaseUrl` is empty)
without `llmApiKey` clears the key and logs a warning; the `***REDACTED***` a `GET` returns does not count as a key. In
`llmBackendsConfig`, a backend whose `baseUrl` or `provider` changes while its key stays masked is not applied. Send
both together:

```sh
curl -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"llmBaseUrl": "https://gateway.example.com", "llmApiKey": "sk-..."}'
```

### Kafka SASL login and brokers are fixed at start-up

Up to 9.1.0, `PUT /mockserver/asyncapi` could carry its own SASL login in `brokerConfig.kafkaSecurity.saslJaasConfig`.
A JAAS configuration names a Java class for the Kafka client to load, so anyone who could reach the API chose code to
run in the server. That field, and any `kafkaSecurity` field the server does not know, is refused with `400`; the login
is `asyncKafkaSaslJaasConfig`, set at start-up, and `PUT /mockserver/configuration` ignores it with a warning.

Since the server holds the login, it goes only to brokers you chose: a `SASL_PLAINTEXT` or `SASL_SSL` request leaves
out `kafkaBootstrapServers` or names the same brokers as `asyncKafkaBootstrapServers`, in any order; otherwise, or
when `asyncKafkaBootstrapServers` is not set, it gets `400` and nothing is sent. `asyncKafkaBootstrapServers` is
start-up only too. `PLAINTEXT` and `SSL` requests may still name any broker. Set both before the server starts, and
keep `securityProtocol` and `saslMechanism` in the request:

```sh
-e MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS=broker:9093 \
-e MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG='org.apache.kafka.common.security.plain.PlainLoginModule required username="user" password="pass";'
```

### Kafka and MQTT TLS stores are fixed at start-up

Up to 9.2.0, `PUT /mockserver/asyncapi` could name the key store and trust store of the Kafka and MQTT clients
(`kafkaSecurity.sslKeystoreLocation` and the like, `mqttSecurity.sslProperties`), so anyone who could reach the API
made the server read any keystore-format file it can read. Now those fields are refused with `400`; the stores are the
`asyncKafkaSsl*` and `asyncMqttSsl*` properties, set at start-up ([Kafka](configuration.md#kafka-tls-key-and-trust-stores),
[MQTT](configuration.md#mqtt-tls-key-and-trust-stores)), and `PUT /mockserver/configuration` ignores them with a warning.

Since the server holds the certificate, it goes only to the brokers you chose: while a store is set, an `SSL` Kafka
request leaves out `kafkaBootstrapServers` or names the same brokers as `asyncKafkaBootstrapServers`, and an MQTT
request whose URL is not `tcp://` or `ws://` leaves out `mqttBrokerUrl` or repeats `asyncMqttBrokerUrl`, which is then
fixed at start-up too; otherwise it gets `400`. Requests that use no store are unchanged.

```sh
-e MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS=broker:9094 \
-e MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION=/certs/kafka-trust.jks \
-e MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD=changeit
```

### Template class settings are fixed at start-up

In 9.2.0 `velocityDisallowClassLoading`, `javascriptAllowedClasses` and `javascriptDisallowedClasses` could still be
changed by `PUT /mockserver/configuration` (or a client's `updateConfiguration`) unless `forwardCredentialHeadersByHost`
was set. In 9.3.0 they are always read at start-up only: a `PUT` that sets a different value is answered, the value is
ignored, a warning is logged and `GET /mockserver/configuration` reports the value in force. Set them as environment
variables or `-Dmockserver.` properties; a start-up value works as before.

```sh
-e MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES=java.lang.Runtime
```

### Recording through retrieve needs the MUTATE role

`retrieve?type=RECORDED_EXPECTATIONS&forwardUnmatchedTo=<upstream>` changes where unmatched requests are forwarded, yet
authorization counted it as a read. With `controlPlaneAuthorizationEnabled`, a principal with only `READ` gets `403`
when it sends `forwardUnmatchedTo`, as with `extractBodiesLargerThan`; it needs `MUTATE`. Without the parameter, or
without control-plane authorization, nothing changes ([Control plane authentication](control-plane-auth.md)).

### WARs enforce mutual TLS

MockServer's WARs (`mockserver-war`, `mockserver-proxy-war`) ignored `tlsMutualAuthenticationRequired`, and now answer
`426 Upgrade Required` over plain HTTP and `401` over HTTPS without a client certificate the servlet container
verified. This server is not a WAR ([Running the server](running.md#web-archive-war)); on its own listener the setting
is enforced as [mTLS never trusts the bundled certificate authority](#mtls-never-trusts-the-bundled-certificate-authority)
says.

## Quieter changes worth checking

None of these is marked `BREAKING`, but each changes what an unchanged set-up does.

### The image's layout and memory

- **No jar.** MockServer's images split their jar into `/mockserver.jar` and `/mockserver-deps.jar`, which matters if
  you override `ENTRYPOINT` or copy the jar out. This image holds no jar: its entry point is the static binary
  `/mock-server`, which takes the same arguments ([Installation](installation.md#modifying-the-default-command)), and
  copied out it runs on its own ([Installation](installation.md#copy-the-binary-out-of-the-image)).
- **Smaller heap cap, different log defaults.** MockServer's images cap the heap at 45% of the container's memory
  limit, down from 75%, with 512 MiB the smallest supported limit (768 MiB for `-clustered`). `maxLogEntries` defaults
  from the heap below its 250,000 cap, so its default moved: lower in small containers, higher in large ones. This
  server has no heap; it computes the same defaults from the container's limit, and its memory grows with the entries
  it keeps. Set `MOCKSERVER_MAX_LOG_ENTRIES` to what the limit allows ([Operations](operations.md#memory)).

| Container memory limit | MockServer 8 default `maxLogEntries` | 9.x default |
| --- | --- | --- |
| 512 MiB | about 45,000 at most, less the heap in use at start | 27,136 |
| 1 GiB | about 92,500 at most, less the heap in use at start | 56,576 |
| 2 GiB | 100,000 (a flat cap) | 115,456 |
| 4 GiB | 100,000 (a flat cap) | 233,472 |

- **The event log is bounded by size too.** `maxEventLogSizeInBytes` defaults to a twentieth of the heap budget (a
  twelfth at `DEBUG` and `TRACE`); `0` bounds by count alone. A value you set before is now enforced, and may keep
  fewer entries. This server derives it, as the other heap-based defaults, from the heap MockServer's image would have
  in the same container.
- **ZGC.** MockServer's images moved from G1 to ZGC through `JAVA_TOOL_OPTIONS` (Helm `app.jvmOptions`). This server
  has no JVM or garbage collector; a collector flag there is reported at start and does nothing
  ([Configuration](configuration.md#settings-that-are-rust-native)). The standard images run
  Java 26 or later, where `-XX:+ZGenerational` is an unknown option and stops the JVM from starting: drop it from
  `app.jvmOptions` (this server ignores it with the same notice as any other JVM flag).

### Network behaviour

- **A service name in `Host` gets `502`.** With `forwardProxyBlockPrivateNetworks` on, an unmatched request whose
  `Host` names the server by a name it does not take for its own (a Compose or Kubernetes service name) gets
  `502 Bad Gateway`, not `404`, because the name resolves to a private address. Add the name to `noProxyHosts`, or set
  `attemptToProxyIfNoMatchingExpectation=false` if the server is not a proxy.
- **`localBoundIP` binds the UDP ports too.** The DNS and HTTP/3 ports now listen on that address only, where they
  listened on every address. Send DNS queries and HTTP/3 requests to it, or leave `localBoundIP` unset.
- **Size limits on HTTP/1.1 requests.** `maxInitialLineLength` (64 KB) and `maxHeaderSize` (256 KB) were unlimited. A
  longer request line gets `414`, larger headers `431`, and any other unreadable request (an invalid header, a bad
  chunk size) `400`, and the connection closes; MockServer 8 logged an `ERROR` and answered from what it had read. Set
  either to `2147483647` to lift it.

```bash status=414
curl -i "http://localhost:1080/$(printf '%070000d' 0)"
```

- **Idle and stalled connections close.** An idle client connection closes after 5 minutes
  (`inboundConnectionIdleTimeoutMillis`, `0` for never). A response nobody reads for 1 minute is ended as incomplete
  (`responseWriteStallTimeoutMillis`, `0` to turn off): an HTTP/1.1 connection or tunnel closes, an HTTP/2 or HTTP/3
  stream is reset while the others carry on.
- **HTTP/2 flow control.** A client whose `SETTINGS_INITIAL_WINDOW_SIZE` change would overflow a stream's window has
  its whole connection closed with `FLOW_CONTROL_ERROR` (RFC 9113), not just the stream reset, after MockServer's
  Netty 4.2.19 upgrade. This server does the same.
- **Multipart parts with an implausible type.** After the same upgrade, MockServer reads a file part declared
  `Content-Type: text` as `application/octet-stream`, so a `partContentTypes` matcher for it names
  `application/octet-stream`. This server does the same.

### Tests, logs and imports

- **The JUnit rule and extension default to dev mode**: 1000 log entries and 1000 expectations, not heap-derived.
  Raise the caps, or set `mockserver.devMode=false`, for a deeper history. The launcher passes `mockserver.devMode` on
  like the other `mockserver.*` properties; outside a JVM, the binary's `--dev` sets the same caps.
- **Import ids follow the request.** HAR and Postman imports (not OpenAPI) derive an expectation's `id` from the
  request it matches (`har-2b8b3c539704`), not from its position (`har-0`). Re-importing one file always updated its
  own expectations; now a different file no longer overwrites another's at the same positions. Before re-importing a
  file first imported under MockServer 8, clear the old expectations once, or you get both copies.
- **No internal `x-http2-*` headers.** `x-http2-scheme`, `x-http2-stream-id` and `x-http2-stream-weight` no longer
  leak into recorded, matched or forwarded messages; an expectation or verification naming one must drop it.
- **An abandoned upload logs `INFO`.** An HTTP/1.1 or HTTP/2 upload its client gives up on part way logs one `INFO`
  entry, not an `ERROR`, and nothing at `WARN` or `ERROR`: an alert keyed on it stops firing.
- **The event log lags a little.** An entry can reach the console, disk capture or the dashboard up to 10 ms later,
  and disk capture writes in batches: a hard kill can lose up to 8 KB of entries not yet flushed.
- **The Maven plugin** fails the build when its server does not start, and **the Windows client launchers** (which run
  the downloaded `mockserver.bat`) quote their path and arguments against `cmd.exe`. Both start Java MockServer, not
  this server ([Maven plugin](running.md#maven-plugin),
  [client launchers](running.md#run-via-a-client-library-binary-bundle)).

## See also

- MockServer's [changelog](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md): every 9.x
  change, breaking or not
- [`docs/divergences.md`](../divergences.md): every known difference from MockServer 9.4.1, with its reason
- [Compared with MockServer](comparison.md): what the move gains and costs
- [Upgrading](upgrading.md): this server's own releases
