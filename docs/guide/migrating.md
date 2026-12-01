# Moving from MockServer

How to move a project from Java MockServer to this server: swap the image, put the Java launcher in place of
`mockserver-netty` for tests that start a server in their JVM, and check the changes MockServer 9 made, which this
server has too. It answers as MockServer 9.2.0 does, so a project on MockServer 8 or earlier meets MockServer 9's
changes when it moves, whichever server it moves to. This server's own changes, release by release, are on
[Upgrading](upgrading.md).

## Swapping the image

The image is a drop-in for `mockserver/mockserver`: the same port (`1080`), the same `MOCKSERVER_*` environment
variables, the same command-line arguments and the same `/config` directory. Replace the image reference and nothing
else:

```sh
# before
docker run -d -p 1080:1080 mockserver/mockserver:9.2.0
# after
docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

[Installation](installation.md#run-the-image) covers the image in full, [Helm and Kubernetes](kubernetes.md) the
chart, and [Testcontainers](testcontainers.md) `asCompatibleSubstituteFor("mockserver/mockserver")` in every language.
MockServer's clients work unchanged ([Clients](clients.md)).

What this server cannot take over is what runs inside a JVM: `JAVA_TOOL_OPTIONS` and the other JVM option variables,
`-Xmx` and other JVM flags, Java classes on `/libs`, logging configuration files. The server reads none of them, and
prints one warning at start naming those it finds ([Configuration](configuration.md#settings-that-are-rust-native)).
`mock-server migrate` finds them in a project before you swap. It scans files and directories (Compose files,
Kubernetes manifests, Helm values, properties files, Dockerfiles), reports each JVM-only setting with what this server
does with it, and with `--write` applies the rewrites that are mechanical:

```sh
mock-server migrate .
```

For a Compose file that runs MockServer with a system property in `JAVA_TOOL_OPTIONS`, it reports:

```text
docker-compose.yml
    3  rewrite  image.reference          mockserver/mockserver:9.2.0: maps to the mock-server image (same port, environment, arguments and /config layout); the reference is rewritten once the image has a published name, until then use the locally built mock-server
    7  rewrite  jvm.options.property     JAVA_TOOL_OPTIONS -Dmockserver.logLevel=WARN -> MOCKSERVER_LOG_LEVEL=WARN
summary: 2 rewrite, 0 warn, 0 action, 0 blocker  (run with --write to apply the rewrites)
```

`--out DIR` writes the rewritten files under `DIR` and leaves the inputs alone; `--helm-values FILE` reads a values
file of MockServer's Helm chart; `--env` also checks the environment of the process that runs it; `--fail-on` makes
it fail a CI step (exit `1`) while a finding of that severity or above remains. `mock-server migrate --help` lists
every option.

> [!NOTE]
> **Only in this server.** `migrate` is this server's own subcommand; MockServer's command line has none (it answers
> `mockserver migrate` with a usage error). See [the divergences](../divergences.md)
> ("`mockserver migrate [OPTIONS] [PATH...]`").

> [!WARNING]
> **Differs from MockServer.** The image's health check is the `healthcheck` subcommand of the binary, on its own
> schedule, not MockServer's `/mockserver-healthcheck` script; a probe that calls `PUT /mockserver/status` works on
> both. See [the divergences](../divergences.md) ("The image's `HEALTHCHECK`") and
> [Installation](installation.md#health-checks).

## The launcher for in-JVM tests

A test that starts MockServer in its own JVM (`ClientAndServer`, the JUnit 4 `MockServerRule`, the JUnit 5
`MockServerExtension`, the Spring `@MockServerTest` listener, the Spring Boot starter) uses `mockserver-netty`, which
is Java MockServer. The [Java launcher](../java-launcher.md) is a drop-in for that artifact: the same classes, starting
this server's binary as a process behind the same API. Exclude `mockserver-netty` from the MockServer artifact you
depend on, add the launcher, and leave the test code as it is:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-junit-jupiter</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
    <exclusions>
        <exclusion>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-netty</artifactId>
        </exclusion>
    </exclusions>
</dependency>
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

The launcher is built from this repository (`make java-launcher`, which installs it into the local Maven repository;
it is not published yet), and finds the binary through the `mockServer.binary` system property, the
`MOCK_SERVER_BINARY` environment variable or `mock-server` on `PATH`.
[Running the server](running.md#client-api-starting-and-stopping) gives the dependencies for each entry point.

> [!WARNING]
> **Differs from MockServer.** The shaded `-no-dependencies` artifacts bundle MockServer's own `ClientAndServer`, which
> no exclusion removes: use the plain artifacts. Methods that read an in-JVM server's internals (`getDnsPort`,
> `registerListener`, `setLogEventListener`, `getScheduler`, `getRequestsInFlight`) throw
> `UnsupportedOperationException`, and a `Configuration` field with no property form throws when passed. See
> [the divergences](../divergences.md) ("In-JVM entry points").

What has no counterpart here, and what to use instead, is on [Running the server](running.md): the Maven plugin, the
WAR, `mockserver-node` and the binary launchers of the Node, Python, Ruby, Go, .NET and Rust clients all start Java
MockServer.

## MockServer 9's changes

**Most of these changes need an action only if you use the feature or client they name.** But five of them can affect
a plain HTTP mock with no special configuration: a `statusCode` outside 100–999 is rejected (no opt-out), an unexpected
control-plane failure answers `500` instead of `400`, an over-count verification failure's message is worded
differently, a repeated `id` in an initialisation file keeps the last entry instead of the first, and
`maxLoggedMatchFailures` caps did-not-match log entries at 50 by default. Check the table below against what you use.

MockServer 9.0.0 was a major release. Most of its breaking changes are opt-out, behind a feature, or fix a matcher that
used to be ignored, but not all: the five above can affect a plain HTTP mock. The sections below list every `BREAKING`
entry of MockServer's [changelog](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md) up to
9.2.0, including the Go client's module-path move, grouped by who it affects, with the property or code change to
make. [Non-breaking changes that can still affect an unmodified setup](#non-breaking-changes-that-can-still-affect-an-unmodified-setup)
covers changes the changelog does not mark `BREAKING` but that alter what a server or client that sets nothing new
does. Each holds for this server as for MockServer 9.2.0, except where a section says otherwise.

The properties below are set as on MockServer: an environment variable (`MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR`),
a `-Dmockserver.` argument on the binary's command line or in a properties file, or, for those that may change at
runtime, `PUT /mockserver/configuration` ([Configuration](configuration.md)).

## Who needs to act

| Change | Who is affected | What to do |
| --- | --- | --- |
| [Only trusted web pages can use the server's own API from a browser](#only-trusted-web-pages-can-use-the-servers-own-api-from-a-browser) (9.1.0) | Anyone whose browser page on another host, or dashboard pointed at another host or behind a `Host`-rewriting proxy, calls the server's API; anyone who set `corsAllowOrigin` so that a page could call it | Set `controlPlaneCorsAllowOrigin` to that page's origin |
| [forwardProxyBlockPrivateNetworks can only be set at startup](#forwardproxyblockprivatenetworks-can-only-be-set-at-startup) (9.2.0) | Anyone who turns `forwardProxyBlockPrivateNetworks` on or off with `PUT /mockserver/configuration` or a client's `updateConfiguration` | Set it before the server starts |
| [File paths the server writes to can only be set at startup](#file-paths-the-server-writes-to-can-only-be-set-at-startup) (9.2.0) | Anyone who changes `auditLogFile`, `persistedExpectationsPath`, `persistedRecordedExpectationsPath`, `persistedRecordedRequestsPath`, `memoryUsageCsvDirectory`, `directoryToSaveDynamicSSLCertificate` or `grpcProtocPath` with `PUT /mockserver/configuration` or a client's `updateConfiguration` | Set them before the server starts |
| [Control-plane authentication, authorisation, auditing and the dashboard analytics endpoint can only be set at startup](#control-plane-authentication-authorisation-auditing-and-the-dashboard-analytics-endpoint-can-only-be-set-at-startup) (9.2.0) | Anyone who changes the control-plane mTLS, JWT or OIDC settings, `controlPlaneAuthorizationEnabled`, `controlPlaneScopeMapping`, `controlPlaneAuditEnabled` or `dashboardAnalyticsEndpoint` with `PUT /mockserver/configuration`, a client's `updateConfiguration` or the dashboard's Audit Trail switch | Set them before the server starts |
| [noProxyHosts can only be set at startup](#noproxyhosts-can-only-be-set-at-startup) (9.2.0) | Anyone who changes `noProxyHosts` with `PUT /mockserver/configuration` or a client's `updateConfiguration` | Set it before the server starts |
| [Changing llmBaseUrl at runtime clears llmApiKey](#changing-llmbaseurl-at-runtime-clears-llmapikey) (9.2.0) | Anyone who changes `llmBaseUrl` (or `llmProvider` with no `llmBaseUrl`) with `PUT /mockserver/configuration` and relies on the key set earlier | Send `llmApiKey` in the same request as the new endpoint |
| [Cluster fan-in peers and token can only be set at startup](#cluster-fan-in-peers-and-token-can-only-be-set-at-startup) (9.2.0) | Anyone who changes `clusterVerifyFanInPeers` or `clusterFanInPeerAuthToken` with `PUT /mockserver/configuration` or a client's `updateConfiguration` | Set them before the server starts |
| [A WAR enforces tlsMutualAuthenticationRequired on mocked requests](#a-war-enforces-tlsmutualauthenticationrequired-on-mocked-requests) (9.2.0) | Anyone who deploys `mockserver-war` or `mockserver-proxy-war` | Not in this server, which is not a WAR |
| [Kafka SASL login and bootstrap servers can only be set at startup](#kafka-sasl-login-and-bootstrap-servers-can-only-be-set-at-startup) (9.2.0) | Anyone who sends `kafkaSecurity.saslJaasConfig` to `PUT /mockserver/asyncapi`, sends a `SASL_PLAINTEXT` or `SASL_SSL` request naming brokers other than `asyncKafkaBootstrapServers`, or changes `asyncKafkaBootstrapServers` with `PUT /mockserver/configuration` | Set `asyncKafkaSaslJaasConfig` and `asyncKafkaBootstrapServers` before the server starts, and leave `kafkaBootstrapServers` out of SASL requests |
| [retrieve with forwardUnmatchedTo needs a role that may change state](#retrieve-with-forwardunmatchedto-needs-a-role-that-may-change-state) (9.2.0) | Anyone with `controlPlaneAuthorizationEnabled` whose read-only principal calls `retrieve` with `forwardUnmatchedTo` | Grant that principal the `MUTATE` role, or arm recording with a principal that has it |
| [A failed template answers 500](#a-response-or-forward-template-that-fails-answers-500-not-404) | Anyone using a response or forward template | Handle a `500` instead of a `404` or `502`, or set `templateFailureAsServerError=false` |
| [maxLoggedMatchFailures defaults to 50](#maxloggedmatchfailures-defaults-to-50) | Anyone with more than 50 expectations who reads did-not-match log entries at `INFO` | Set `maxLoggedMatchFailures=-1` to log every comparison |
| [Initialisation files: a repeated id keeps the last entry](#a-repeated-id-keeps-the-last-entry-as-put-mockserverexpectation-does) | Anyone with a repeated `id` across expectations in an initialisation file | Remove the repeated ids, or reorder so that the one you want is last |
| [Binary expectations match while proxying](#binary-expectations-match-messages-on-a-proxied-connection-by-default) | Anyone who proxies binary (non-HTTP) traffic *and* has binary expectations registered on the same server | Set `matchBinaryExpectationsWhenProxying=false` to keep forwarding everything |
| [Binary forwarder removed; one upstream connection per client](#one-upstream-connection-per-client-connection-forwardbinaryrequestswithoutwaitingforresponse-removed) | Anyone who proxies a binary (non-HTTP) protocol | Remove `forwardBinaryRequestsWithoutWaitingForResponse`; check that your upstream proxy allows `CONNECT` to ports other than 443; drop calls to the removed Java APIs |
| [A response statusCode must be 100–999](#a-response-statuscode-outside-100999-is-rejected) | Anyone with an expectation or file whose `statusCode` is `0` or otherwise out of range | Fix the status code; invalid entries in files are skipped with a WARN, not fatal |
| [HTTP/3 refuses to start without its port](#http3-refuses-to-start-when-its-port-cannot-be-used) | Anyone who sets `http3Port` | On this server, nothing to install: free the port if another process holds it |
| [DNS mocking refuses to start if its port cannot be used](#dns-mocking-refuses-to-start-if-its-port-cannot-be-used) | Anyone who sets `dnsEnabled=true` with a fixed `dnsPort` | Free the port, or leave `dnsPort=0` (the default) so that the operating system picks one |
| [Unexpected control-plane failures answer 500, not 400](#an-unexpected-control-plane-failure-answers-500-not-400) | Code that treats any control-plane `400` as "my input was wrong", or catches the Java client's bare `IllegalArgumentException` | Treat `500` as an internal fault (a correlation id in the body and the log); `400` still means your request was rejected |
| [Control-plane mTLS trusts only the configured CA chain](#control-plane-mtls-trusts-only-the-configured-ca-chain) | Anyone using `controlPlaneTLSMutualAuthenticationCAChain` with certificates signed by the server's own CA; also anyone with control-plane mTLS required, no chain set, and the bundled default CA: the server refuses to start | Add the server's CA certificate to the chain (server and Java client each need it), or set `certificateAuthorityCertificate` and `certificateAuthorityPrivateKey` to give the server its own CA |
| [mTLS never trusts the bundled default CA](#mtls-never-trusts-the-bundled-default-ca) (9.1.0) | Anyone with `tlsMutualAuthenticationRequired` (or `tlsMutualAuthenticationCertificateChain`) while the server uses its default CA: the server refuses to start, or stops accepting client certificates signed by the default CA | Give the server its own CA, set `dynamicallyCreateCertificateAuthorityCertificate=true`, or set `tlsMutualAuthenticationCertificateChain` to the CA that signs your client certificates; for a throwaway local test only, `tlsMutualAuthenticationAllowBundledCa=true` |
| [Over-count verification failures say "found"](#over-count-verification-failures-say-found--but-should-have-been-found-) | Tests that assert the exact text of a `never()`, `atMost`, `exactly` or `between` failure | Update the assertion to the new wording |
| [Response-body verification applies the matcher](#response-body-verification-applies-the-matcher-instead-of-ignoring-it) | Response verifications using a regex, JSON path, JSON Schema, XPath, XML Schema, form, multipart, fuzzy, GraphQL, JSON-RPC, WASM or allOf matcher, or `matchType` or `not` | Fix the matcher or the system under test: a verification that passed only because the matcher was ignored now fails |
| [OpenAPI request verification counts only matching operations](#openapi-request-verification-counts-only-matching-operations) | Verifications using `verify(openAPI(...), ...)` | Fix the matcher or the system under test if a verification now fails |
| [AsyncAPI verify rejects unknown and top-level count fields](#asyncapi-verify-rejects-count-constraints-at-the-top-level) | Callers of `PUT /mockserver/asyncapi/verify` putting `atLeast`, `atMost` or `exactly` at the top level | Move them inside a `count` object |
| [LOG_ENTRIES bodies written once, not three times](#log_entries-writes-each-body-once-message-and-arguments-show-a-short-form) | Code reading a body from an entry's `message` or `arguments` | Read the body from the entry's `httpRequest` or `httpResponse` instead |
| [GenAI trace spans renamed for Gemini and text completions](#genai-trace-spans-gemini-and-text-completions-renamed) | Traces, dashboards or alerts matching `gen_ai.operation.name == "chat"` | Match `generate_content` (Gemini) or `text_completion` (legacy, FIM, Ollama, Bedrock prompt-string) too |
| [Node client: `mockserver-client/llm` typings drop their default export](#mockserver-clientllm-typings-drop-their-default-export) | TypeScript users importing `mockserver-client/llm` | Use the named export instead of the default |
| [Node client and launcher gain an `exports` map](#mockserver-client-and-mockserver-node-have-an-exports-map) | Anyone deep-importing a path the map does not name (a `.d.ts` file, `test/`, `tasks/mockServer.js`) | Import the package itself or a listed path instead |
| [Node client: recorded-request methods typed as requests, not responses](#retrieverecordedrequests-and-retrieverecordedrequestsbyid-typed-as-requests) | TypeScript code typing results as `HttpResponse[]` or reading `.headers`, `.body` or `.cookies` directly | Narrow each result to `HttpRequest` first |
| [Rust client enums are `#[non_exhaustive]`](#rust-client-every-public-enum-is-non_exhaustive) | Rust code with an exhaustive `match` on a client enum | Add a wildcard `_ =>` arm |
| [Go module path moves to `/v9`](#go-module-path-moves-to-v9) | Go users of `mockserver-client-go` or of the Testcontainers Go module | Update the import path and run `go get .../v9` |

## Server configuration

Three defaults change what an unmodified configuration does, each with a property to opt out
(`templateFailureAsServerError`, `maxLoggedMatchFailures`, `matchBinaryExpectationsWhenProxying`), and `statusCode` is
validated more strictly, with no opt-out.

### A response or forward template that fails answers 500, not 404

`templateFailureAsServerError` is `true` by default. A response or forward template that throws, fails to parse, times
out, or renders output that is not a valid response or request answers `500`, with an
`x-mockserver-template-error: true` header and the template error as the body, instead of the `404` (or `502` for a
forward template) MockServer 8.0.0 answered. The error is logged as before.

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{"httpRequest": {"path": "/broken-template"}, "httpResponseTemplate": {"templateType": "VELOCITY", "template": "#if("}}'
-->

```bash status=500
curl -i "http://localhost:1080/broken-template"
```

**To keep MockServer 8.0.0's behaviour:**

```sh
MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR=false
```

or, on the command line, `-Dmockserver.templateFailureAsServerError=false`. [Configuration](configuration.md) ("Answer a failed template
with a 500") describes the property.

### maxLoggedMatchFailures defaults to 50

At `INFO`, a request compared against more than 50 expectations logs only the first 50 "request didn't match
expectation" entries, and the closest-match entry says how many were left out. Every expectation is still compared,
so which expectation serves the request, the closest-match entry, the 404 hint and explain output are all unchanged;
only the number of these entries that `retrieveLogMessages`, `LOG_ENTRIES` output and the dashboard log show changes.

**If your tests or tooling count these entries, or expect one per expectation:**

```sh
MOCKSERVER_MAX_LOGGED_MATCH_FAILURES=-1
```

or `-Dmockserver.maxLoggedMatchFailures=-1`. `-1` logs every comparison, as MockServer 8.0.0 did.

### Binary expectations match messages on a proxied connection by default

In MockServer 8.0.0, binary expectations were never consulted on a connection the server proxies to an upstream (port
forwarding, a PROXY protocol header, transparent proxying). With `matchBinaryExpectationsWhenProxying` `true` by
default, a message on such a connection whose bytes match a binary expectation is answered by that expectation and not
forwarded; every other message is forwarded as before. This affects you only if you proxy binary (non-HTTP) traffic
**and** have binary expectations registered on the same server.

**To always forward, as 8.0.0 did:**

```sh
MOCKSERVER_MATCH_BINARY_EXPECTATIONS_WHEN_PROXYING=false
```

or `-Dmockserver.matchBinaryExpectationsWhenProxying=false`, or at runtime:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/configuration" -d '{
  "matchBinaryExpectationsWhenProxying": false
}'
```

In a test JVM, MockServer's `ConfigurationProperties.matchBinaryExpectationsWhenProxying(false)` sets it as a
`mockserver.` system property, which the Java launcher passes on to this server's process with the JVM's other
`mockserver.*` properties.

### A response statusCode outside 100–999 is rejected

A blank status code in MockServer 8.0.0's dashboard became `0` and was registered; the server then answered
`HTTP/1.1 0`, which HTTP clients reject. `PUT /mockserver/expectation` (and so every client) refuses an expectation
whose `statusCode` is outside 100–999 with a `400` naming the field; any three-digit code, such as `999`, is accepted:

```bash status=400
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": { "path": "/status-zero" },
  "httpResponse": { "statusCode": 0 }
}'
```

Expectation files are more forgiving: an invalid expectation in an `initializationJsonPath` file, or in persisted
expectations restored from a cloud blob store, is skipped with a WARN naming it (position, id and path) while the rest
of the file loads; before, one invalid expectation skipped the whole file. With `failOnInitializationError=true` a
skipped expectation still fails the start. A `persistedExpectationsPath` file that held one is copied to
`<file>.invalid-entries-<timestamp>.bak` before the server first saves over it.

**To migrate:** search your expectation files for `"statusCode" : 0` and other values out of range, and set the status
you meant.

### HTTP/3 refuses to start when its port cannot be used

MockServer 9 moved its QUIC native libraries to an opt-in jar (`jar-with-dependencies-http3`) and, for a while, an
opt-in image (`-http3` tags, Helm `image.variant=http3`), and refuses to start when `http3Port` is set without them.
It also refuses to start when the HTTP/3 port itself cannot be bound (another process holds that UDP port, for
example), where 8.0.0 logged a warning and served only HTTP/1.1 and HTTP/2.

> [!NOTE]
> **Only in this server.** There is nothing to opt into: the one image and the binary serve HTTP/3 when `http3Port` is
> set ([Installation](installation.md#http3)). A variant tag or `image.variant=http3` is not needed. The refusal to
> start on a port that cannot be bound holds here too.

If you do not set `http3Port`, the default, nothing changes.

### DNS mocking refuses to start if its port cannot be used

With `dnsEnabled=true`, the server refuses to start when it cannot start its DNS server, nearly always because a fixed
`dnsPort` is in use, instead of logging a warning and running without DNS. With `dnsPort` left at its default of `0`,
the operating system picks a free port, so a refusal is unlikely. A common way to meet it: more than one server with
the same fixed `dnsPort` (parallel test forks sharing one properties file, for example). In MockServer 8.0.0 the first
served DNS and the rest silently did not; now every one but the first fails to start, with:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=1053) but UDP port 1053 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false
```

**To fix:** free the port, choose another `dnsPort`, leave `dnsPort=0` (the default), or set `dnsEnabled=false`. If
you do not enable DNS mocking, the default, nothing changes.

### An unexpected control-plane failure answers 500, not 400

Before, a fault inside the server while it handled a control-plane request (for example `PUT /mockserver/expectation`)
was answered `400 Bad Request` with the exception's bare message as the body, which read as a problem with your
request. It is answered `500 Internal Server Error` with
`unexpected error processing request, see the MockServer log for correlation id: <id>`, and the log holds the details
under that id. A request the server cannot accept (unreadable JSON, a request matcher that fails validation, an invalid
parameter, an unsupported operation) is still answered `400` with a message saying what is wrong.

**If your code treats any control-plane `400` as "my request was bad", or catches the Java client's
`IllegalArgumentException` as a catch-all:** tell a `500` (an internal fault) apart from a `400` (your request was
rejected).

Each client surfaces this in its own way:

- **Java:** the client raises `ClientException` for a `500`. `retrieveLogsByCorrelationId` and
  `retrieveActiveExpectations(requestDefinition, format)` *throw* instead of returning the error body as their result
  for any status of 400 or above: `400` raises `IllegalArgumentException`, `401` raises `AuthenticationException`, and
  every other status of 400 or above (including `500`) raises `ClientException`. Wrap calls to these two methods
  accordingly ([Troubleshooting matching](troubleshooting-matching.md#retrieving-logs-by-correlation-id)).
- **PHP:** the client raises `MockServerException` (it was `InvalidRequestException`).
- **Rust:** the client raises `Error::UnexpectedStatus` (it was `Error::InvalidRequest`).
- **Node, Python, Ruby, Go, .NET:** unchanged.

### Control-plane mTLS trusts only the configured CA chain

With control-plane mTLS and a `controlPlaneTLSMutualAuthenticationCAChain` set, both sides used to trust the server's
own CA certificate (`certificateAuthorityCertificate`, by default the bundled CA, whose private key is published) as
well as the configured chain. They trust **only** the chain:

- **Server:** it accepts only client certificates signed by the chain. If your control-plane client certificates are
  signed by the server's own CA, add that CA to the chain (or, if it is the bundled default CA, sign your client
  certificates with your own CA instead). With **no** chain set and control-plane mTLS required, the server refuses to
  start if it would fall back to the bundled default CA: set the chain, or give the server its own CA with
  `certificateAuthorityCertificate` and `certificateAuthorityPrivateKey`.
- **Java client** (`MockServerClient`, the JUnit 4 rule, the JUnit 5 extension, the Spring test listener): it trusts
  only the chain for the server's certificate. If the server's certificate is signed by its default CA, add that CA
  certificate to the chain the client uses, or the TLS handshake fails. Do not do this where the server reads the same
  chain (the JUnit rule and extension, the Spring test listener, or `ClientAndServer`): the server refuses to start if
  its control-plane chain contains the bundled default CA, because its private key is published. Give the server its
  own CA with `certificateAuthorityCertificate` and `certificateAuthorityPrivateKey`, and put that CA in the chain
  instead.

Without control-plane mTLS, nothing changes. See *Control plane authorisation* and [HTTPS and TLS](tls.md).

### mTLS never trusts the bundled default CA

When mTLS is on (`tlsMutualAuthenticationRequired=true`, or a `tlsMutualAuthenticationCertificateChain` is set), the
server used to accept client certificates signed by its own CA. By default that is the CA bundled with MockServer,
whose private key is published, so anyone could create a client certificate the server accepted. The server never
trusts the bundled CA for client certificates:

- **mTLS on, no chain, default CA:** the server refuses to start, and `PUT /mockserver/configuration` answers `400`
  with a message that names the fix.
- **A chain that contains the bundled CA:** the same.
- **A chain without the bundled CA, default CA:** the server starts and trusts only the chain. A client certificate
  signed by the server's default CA, such as the one `MockServerClient` presents by default, is no longer accepted.

To fix it, do one of these:

- give the server its own CA with `certificateAuthorityCertificate` and `certificateAuthorityPrivateKey`, and sign your
  client certificates with it;
- set `dynamicallyCreateCertificateAuthorityCertificate=true`, so that the server creates a CA of its own;
- set `tlsMutualAuthenticationCertificateChain` to the CA that signs your client certificates.

For a throwaway local test only, `tlsMutualAuthenticationAllowBundledCa=true` brings the old behaviour back. Because
anyone can then create a client certificate the server accepts, a warning is logged whenever the bundled CA becomes
trusted (at start, when a configuration change makes it trusted, and each time the TLS context is rebuilt to trust
it). It can only be set at startup. See [HTTPS and TLS](tls.md).

## Docker and Helm

MockServer 9's one Docker- and Helm-specific change was the HTTP/3 image above: from the release that fixed
[#2869](https://github.com/mock-server/mockserver-monorepo/issues/2869), MockServer's standard image serves HTTP/3, and
the `-http3` tags (Helm `image.variant=http3`) are deprecated aliases of it. This server's image has no variants: it
serves HTTP/3 itself. No other image or chart behaviour in this list is breaking on its own; the configuration and
binary-proxying changes apply alike whether the server runs in a container or not.

## Binary (non-HTTP) proxying

### One upstream connection per client connection; forwardBinaryRequestsWithoutWaitingForResponse removed

Proxying a binary (non-HTTP) protocol used to open a new upstream connection for every message. A client's connection
gets **one** upstream connection for its whole life: every message the client sends is written to it, whatever the
upstream sends back is relayed as it arrives, and when the client closes its connection the upstream connection is
closed too. A client whose upstream never answers is no longer cut off after `maxFutureTimeout`.

Through an upstream proxy, the one connection is a tunnel: SOCKS5 through `forwardSocksProxy`, or `CONNECT` through
`forwardHttpsProxy` or `forwardHttpProxy` (with `forwardProxyAuthenticationUsername` and
`forwardProxyAuthenticationPassword` when set). MockServer 8.0.0 sent the raw bytes to `forwardHttpProxy` as if it were
the target itself. **Many proxies refuse `CONNECT` to ports other than 443**; if yours does, list the target in
`noProxyHosts`. A refused `CONNECT` closes the client's connection with one warning naming the proxy, the setting and
the status it answered.

A client that starts TLS part way through a session (such as PostgreSQL with `sslmode=require`) has its upstream
connection upgraded to TLS on the same connection, so a database like this can be proxied end to end (SCRAM channel
binding needs `channelBinding=disable` in the client, or the server must be given the database's own certificate).

**To migrate:** remove `forwardBinaryRequestsWithoutWaitingForResponse` from your configuration. A value still set is
ignored, with one warning at start:

```text
MockServer configuration environment variable [MOCKSERVER_FORWARD_BINARY_REQUESTS_WITHOUT_WAITING_FOR_RESPONSE] was removed in 9.0.0 and is ignored: a proxied binary connection is always relayed
```

Nothing brings per-message forwarding back. In Java code, remove calls to the removed
`forwardBinaryRequestsWithoutWaitingForResponse` methods of `ConfigurationProperties` and `Configuration`, both
`NettyHttpClient.sendRequest(BinaryMessage, ...)` overloads, and any reference to `MockServerBinaryClientCodec` or its
encoder and decoder.

If you do not proxy binary protocols, nothing changes. [Binary expectations match messages on a proxied connection by
default](#binary-expectations-match-messages-on-a-proxied-connection-by-default), above, interacts with this change.

## Expectation initialisation files

### A repeated id keeps the last entry, as PUT /mockserver/expectation does

Loading an `initializationJsonPath` file, at start or on a `--watch` reload, used to keep the **first** expectation for
each repeated `id` in a file and ignore the later ones. `PUT /mockserver/expectation` has always kept the **last**,
because it upserts each entry in turn. Loading a file does the same: the kept expectation serves from the first
entry's place (as an update in place would), and a file loaded later still replaces an earlier file's expectation with
the same id.

`mock-server lint` and the WARN logged when a file loads report each replaced expectation as `DUPLICATE_ID`, saying
whether a later entry in the same file or a later file replaced it. For a file whose two entries share the id `dup`:

```text
expectations.json [0] any method /dup
  WARNING DUPLICATE_ID: is replaced by a later entry in the same file with the same id (any method /dup); loading a file keeps only the last entry for each id
  see expectations.json [1] any method /dup
checked 1 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

**To migrate:** if a file relies on its *first* entry for a repeated id being served, remove the repeated ids, or
reorder so that the entry you want served is last.

[statusCode validation](#a-response-statuscode-outside-100999-is-rejected), above, changes how an invalid entry in the
same files is handled (skipped with a WARN, not fatal for the whole file).

## Verification and log output

### Over-count verification failures say "found ... but should have been found ..."

When a verification's upper bound is exceeded (`never()`, `exactly(n)`, `atMost(n)`, `between(m, n)`, or
`verifyZeroInteractions()`), the failure message reads, for example:

```text
Request found 1 time but should have been found exactly 0 times, expected:<...> but was:<...>
```

where it used to read:

```text
Request not found exactly 0 times, expected:<...> but was:<...>
```

("Response found ..." likewise for a response verification.) Failures for too *few* matches are unchanged and still
start with "Request not found" or "Response not found".

<!-- example-setup
curl -s "http://localhost:1080/over-count"
-->

```bash status=406
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": { "path": "/over-count" },
    "times": { "atMost": 0 }
}'
```

**To migrate:** update any test assertion on the exact text of an over-count failure to the new wording, or assert on
"found" and the times instead.

### Response-body verification applies the matcher instead of ignoring it

Verifying a response by body (`httpResponse` in `PUT /mockserver/verify`, `httpResponses` in
`/mockserver/verifySequence`, or `verify(..., response()..., ...)`) with a regex, JSON path, JSON Schema, XPath, XML
Schema, form, multipart, fuzzy, GraphQL, JSON-RPC, WASM or allOf matcher, or with `matchType` or `not`, applies the
matcher. Before, it was ignored, and the verification passed whenever any recorded response had a JSON object body,
whatever it held.

**If a response verification starts failing after you move:** it passed only because the matcher was ignored. Fix the
matcher or the system under test. In Java, use `response().withBodyMatching(...)` for these matcher types.

### OpenAPI request verification counts only matching operations

`PUT /mockserver/verify` (or `verify(openAPI(...), ...)`) with a `specUrlOrPayload` and an `operationId` used to ignore
the spec and count *every* recorded request, so such a verification could pass when it should have failed. It counts
only requests for that operation.

**If a verification starts failing after you move:** fix the matcher or the system under test; `verifySequence` was
not affected.

### AsyncAPI verify rejects count constraints at the top level

`PUT /mockserver/asyncapi/verify` (or the Java client's `verifyAsyncMessage`) answers `400` if `atLeast`, `atMost` or
`exactly` is sent at the top level, or if any field the endpoint does not know is sent, where it used to check "at
least 1 message" instead:

```bash status=400
curl -v -X PUT "http://localhost:1080/mockserver/asyncapi/verify" -d '{ "channel": "orders", "atMost": 0 }'
```

**To migrate:** put count constraints inside `count`:

```json
{ "channel": "orders", "count": { "atMost": 0 } }
```

instead of:

```json
{ "channel": "orders", "atMost": 0 }
```

### LOG_ENTRIES writes each body once; message and arguments show a short form

A log entry retrieved with `format=LOG_ENTRIES` used to write its request three times: in `httpRequest`, again as an
element of `arguments`, and again inside the rendered `message`. The full request and response are written only in
`httpRequest` or `httpRequests` and `httpResponse`; where `arguments` and `message` refer to that same request or
response, they show a short form: its method and path (for example `"POST /orders"`), or its status code (for example
`"201"`), as MockServer's `compactLogFormat` shows them on its console. This also applies to the MCP `retrieve_logs` and
`raw_retrieve` tools. An argument that is a *different* request or response (for example the one a request was
compared with) is still written in full.

**To migrate:** read a request or response body from the entry's `httpRequest` or `httpResponse` field, not from
`message` or `arguments`.

### GenAI trace spans: Gemini and text completions renamed

Following the OpenTelemetry GenAI semantic conventions, spans for calls that are not chat completions are no longer all
named `chat`:

- Gemini calls are `generate_content`;
- legacy, fill-in-the-middle and Ollama `/api/generate` completions, and forwarded AWS Bedrock `InvokeModel` calls to
  prompt-string models, are `text_completion`.

Separately, embeddings and rerank spans are named `embeddings <model>` and `rerank <model>` instead of `chat <model>`.
Token and cost metrics are not affected, as they are labelled by provider and model, not by operation.

**To migrate:** if a trace query, dashboard or alert finds completions by `gen_ai.operation.name == "chat"` (or a `chat`
span-name prefix), also match `generate_content` and `text_completion`, and update any query or alert that selects
embeddings or rerank spans by name or operation. See [Observability](observability.md).

## Java client

MockServer's Java client (with the JUnit 4 rule, the JUnit 5 extension and the Spring test listener) is affected by
several changes covered elsewhere on this page:

- [Control-plane mTLS trusts only the configured CA chain](#control-plane-mtls-trusts-only-the-configured-ca-chain):
  the client, not only the server.
- [The removed binary-forwarding APIs](#one-upstream-connection-per-client-connection-forwardbinaryrequestswithoutwaitingforresponse-removed):
  `ConfigurationProperties` and `Configuration`'s `forwardBinaryRequestsWithoutWaitingForResponse`, both
  `NettyHttpClient.sendRequest(BinaryMessage, ...)` overloads, and the `MockServerBinaryClientCodec` classes.
- [An unexpected control-plane failure answers `500`, not `400`](#an-unexpected-control-plane-failure-answers-500-not-400):
  if your code catches the client's `IllegalArgumentException` as a catch-all for control-plane failures, it no longer
  sees that exception for an internal fault, only for a request the server rejects. `retrieveLogsByCorrelationId` and
  `retrieveActiveExpectations(requestDefinition, format)` throw (`IllegalArgumentException` for `400`,
  `AuthenticationException` for `401`, `ClientException` otherwise) for any status of 400 or above, instead of
  returning its body as a string.
- [AsyncAPI verify rejects unknown and top-level count fields](#asyncapi-verify-rejects-count-constraints-at-the-top-level):
  `verifyAsyncMessage` answers `400` for a top-level `atLeast`, `atMost` or `exactly` or an unknown field, instead of
  checking "at least 1 message".
- [The over-count verification wording](#over-count-verification-failures-say-found--but-should-have-been-found-):
  any test asserting the exact text of a `never()`, `atMost`, `exactly` or `between` failure needs updating.

## Node and TypeScript client

### mockserver-client/llm typings drop their default export

For TypeScript users of the Node client's deep import `mockserver-client/llm`: its typings describe the module as a
plain object of named exports, as the JavaScript has always behaved. Everything imported from `mockserver-client`
itself type-checks as it did in 8.0.0.

**To migrate:**

- A **default import without `esModuleInterop` or `allowSyntheticDefaultImports`** no longer compiles. Use
  `import llm = require('mockserver-client/llm')`, `import * as llm from 'mockserver-client/llm'`,
  `import { llm } from 'mockserver-client'`, or turn on `esModuleInterop`.
- **Reading the module's `.default` property** is a compile error: drop `.default` from the access.
- **Named imports, `import * as`, and `require` in type-checked JavaScript** all type-check.
- **Declaring your own value with the same name as an imported builder type** (`Provider`, `Role`, or one of the ten
  builder names) is a compile error (`TS2440`) instead of silently shadowing the type import: use the imported value,
  or rename your import (`import { Provider as ProviderName }`).
- A **module augmentation of `mockserver-client/llm`** still compiles but reaches less: members added to a builder
  interface or to `Llm` are no longer visible on the factories and builders or on the object imported from that path.
  Augment `mockserver-client` or the new `mockserver-client/llmTypes` instead, where the builder types now live.
  `TurnBuilder` is declared with the other builder constructors.

### mockserver-client and mockserver-node have an exports map

Both packages declare an `exports` map. Importing or requiring a path it does not name (a `.d.ts` file, anything under
`test/`, or the launcher's `tasks/mockServer.js`) fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`, where before any file
inside either package could be required. In exchange, an ES module can import a deep path (for example
`mockserver-client/llm`) without its `.js` extension, which failed with `ERR_MODULE_NOT_FOUND` in 8.0.0.

The map names the package itself and each client module, with and without `.js`: `index`, `llm`, `setupMockServer`,
`mockServerClient`, `mcpMockBuilder`, `a2aMockBuilder`, `sendRequest`, `webSocketClient`, and the types-only `llmTypes`
and `mockServer`; the launcher's map names `index`, `downloadJar` and `downloadBinary`; both name `package.json`.

**To migrate:** import the package itself or one of the listed paths. If you need a file by its place on disk, resolve
`<package>/package.json` and work from there.

### retrieveRecordedRequests and retrieveRecordedRequestsById typed as requests

These methods were typed `Promise<HttpResponse[]>` in 8.0.0 although they return the *recorded requests*, so reading a
result's `path` did not compile without a cast. They are typed `Promise<RequestDefinition[]>` (a DNS or binary filter
can return DNS queries or binary messages, which have no HTTP fields).

**To migrate:** code that reads `.headers`, `.body` or `.cookies` on a result, or declares the results as
`HttpResponse[]`, no longer compiles. Narrow each result to `HttpRequest` first:

```typescript
if ('path' in request) {
  console.log(request.headers);
}
```

## Other clients

### Rust client: every public enum is #[non_exhaustive]

A `match` on any public enum of the Rust crate that lists every variant no longer compiles. This includes
`LoadThresholdMetric`, which also gains a `CheckFailureRate` variant (what the server sends for a
`CHECK_FAILURE_RATE` threshold, which the enum could not represent before).

The enums the server sends (`ResponseMode`, `BinaryUpstream`, `CrossProtocolTrigger` and the `Load*` enums) also gain
an `Unknown` variant: a value this client version does not know, sent by a newer server, reads as `Unknown` instead of
failing the whole response. `Unknown` cannot be sent back: serialising it, or sending an expectation or load scenario
that holds it, returns an error and nothing reaches the server. To send the server's JSON back unchanged, use
`upsert_raw`.

**To migrate:** add a wildcard arm to any exhaustive `match`:

```rust
match metric {
    LoadThresholdMetric::CheckFailureRate => ...,
    _ => ...,
}
```

If you do not use the Rust client, nothing changes.

### Go module path moves to /v9

Following Go's module-versioning rules for a major version, the Go client's module path and the Testcontainers Go
module's path gain a `/v9` suffix from 9.0.0.

**To migrate:** update the import path in your code and fetch the new major version:

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9
```

and change the import statements from the old (before 9.0.0) path to the `/v9` path. Do the same for the
Testcontainers Go module if you use it.

## Non-breaking changes that can still affect an unmodified setup

None of these is in the `BREAKING` list above, but each changes what a server or client that sets nothing new does:
worth checking even if the table at the top says you are not affected.

### Docker image: jar split

MockServer's images split `/mockserver-netty-jar-with-dependencies.jar` into `/mockserver.jar` and
`/mockserver-deps.jar`, which matters to anyone who overrides their `ENTRYPOINT` or copies the jar out.

> [!WARNING]
> **Not in this server.** The image holds no jar: its entry point is the static binary, `/mock-server`, which takes
> MockServer's command-line arguments. An overridden `ENTRYPOINT` or command calls it instead of `java`
> ([Installation](installation.md#modifying-the-default-command)), and a binary copied out of the image runs on its
> own ([Installation](installation.md#copy-the-binary-out-of-the-image)).

### forwardProxyBlockPrivateNetworks: service-name Host headers get 502

With `forwardProxyBlockPrivateNetworks` on, a request that matches no expectation and whose `Host` header names the
server itself by a name it does not recognise as its own (a Docker Compose or Kubernetes service name, for example)
gets `502 Bad Gateway` instead of `404 Not Found`, because that name resolves to a private address. Add the name to
`noProxyHosts`, or set `attemptToProxyIfNoMatchingExpectation=false` if the server is not used as a proxy, to get the
`404` back.

### localBoundIP also binds the DNS and HTTP/3 ports

If you set `localBoundIP`, it also keeps the DNS and HTTP/3 UDP ports on that address, where they used to listen on
every address of the host even when it was set. A DNS query or HTTP/3 request sent to another address of the host is
no longer answered: send them to the `localBoundIP` address, or leave `localBoundIP` unset.

### HTTP/1.1 request line and header size limits are on by default

`maxInitialLineLength` (64 KB) and `maxHeaderSize` (256 KB) used to be unlimited. A request line longer than the limit
gets `414`, oversized headers get `431`, and any other request the server cannot read (an invalid header, a chunked
body with an invalid chunk size) gets `400`, and the connection is then closed; before, such a request was logged as an
`ERROR` and matched and answered from whatever had been read. Set either property to `2147483647` to remove the limit.

```bash status=414
curl -i "http://localhost:1080/$(printf '%070000d' 0)"
```

### maxEventLogSizeInBytes is on by default

The event log is bounded by size as well as by count: `maxEventLogSizeInBytes` defaults to a twentieth of the heap
budget (a twelfth at `DEBUG` and `TRACE`). Set it to `0` to bound by count alone (`maxLogEntries`), though a value you
set explicitly before may now keep fewer entries than it did, as it is now enforced rather than ignored.

> [!NOTE]
> This server has no heap. The defaults MockServer derives from its heap (`maxEventLogSizeInBytes`, `maxLogEntries`,
> `maxExpectations`) are derived here from the heap MockServer's image would have in the same container, so they come
> out the same; [Operations](operations.md#memory) says what bounds this server's memory.

### Idle-connection and stalled-write timeouts

Idle client connections close after 5 minutes by default (`inboundConnectionIdleTimeoutMillis`; set `0` for no limit).
A client that stops reading a response has that response ended as incomplete after 1 minute in which nothing is read
(`responseWriteStallTimeoutMillis`; set `0` to turn it off): an HTTP/1.1 connection or tunnel is closed, and an HTTP/2
or HTTP/3 stream is reset while the other streams on the same connection carry on.

### Docker images: the JVM heap cap drops from 75% to 45% of the container memory limit

MockServer's images cap the JVM heap at 45% of the container memory limit, down from 75%, and support 512 MiB as the
smallest limit (768 MiB for `-clustered`). Because `maxLogEntries` defaults from the heap when it is not set (below
its 250,000 cap it scales with the heap), its default changed with the cap:

| Container memory limit | 8.0.0 default `maxLogEntries` | 9.x default `maxLogEntries` |
| --- | --- | --- |
| 512 MiB | at most about 45,000 (less the heap in use at start) | 27,136 |
| 1 GiB | at most about 92,500 (less the heap in use at start) | 56,576 |
| 2 GiB | 100,000 (flat cap) | 115,456 |
| 4 GiB | 100,000 (flat cap) | 233,472 |

So the default is **lower** in small containers and **higher** in large ones.

> [!NOTE]
> **Only in this server.** There is no JVM and no heap to size: `-Xmx` and `JAVA_TOOL_OPTIONS` change nothing but the
> defaults above. This server computes the 9.x column as MockServer's image does, from the container's limit, and its
> resident memory grows with the log entries it keeps, not with a heap; set `MOCKSERVER_MAX_LOG_ENTRIES` to what the
> container's limit allows ([Operations](operations.md#memory)).

### Docker images use ZGC by default

> [!WARNING]
> **Not in this server.** MockServer's images moved from the G1 to the ZGC garbage collector, set through
> `JAVA_TOOL_OPTIONS` (on Helm, `app.jvmOptions`). This server has no JVM and no garbage collector; a garbage-collector
> flag in `JAVA_TOOL_OPTIONS` is reported at start and has no effect
> ([Configuration](configuration.md#settings-that-are-rust-native)).

### JUnit rule and extension default to dev mode

The JUnit 4 rule and the JUnit 5 extension default to `maxLogEntries=1000` and `maxExpectations=1000` instead of
deriving them from the heap, to save memory across many instances. A suite that relies on a deeper log history should
raise the caps explicitly or set `mockserver.devMode=false`. With the Java launcher, the rule and extension still set
`mockserver.devMode`, which the launcher passes on to this server's process with the JVM's other `mockserver.*`
properties; outside a JVM, `--dev` on the binary's command line sets the same two caps.

### Rust client: Delay and HttpTemplate struct literals need the added fields

Callers that build `Delay` or `HttpTemplate` as a struct literal (not with the constructors and builders) need to set
the fields added to them: `distribution` and `template` / `template_type` on `Delay`; `delay`, `primary`,
`response_override` and `response_modifier` on `HttpTemplate` (not WebSocket or SSE settings, which `HttpTemplate`
does not have); otherwise the struct literal no longer compiles. If you do not use the Rust client, or always build
these with the constructors, nothing changes.

### Python client: http_request and http_response are deprecated aliases

`http_request` and `http_response` on `HttpOverrideForwardedRequest` work only as deprecated aliases of
`request_override` and `response_override` (which used to raise `TypeError` if used at all); prefer the non-deprecated
names in new code. If you do not use the Python client's forward-override builder, nothing changes.

### Other things worth checking

- **Maven plugin:** its `run` and `runForked` goals fail the build when MockServer does not start, instead of logging
  an error and carrying on. The plugin starts Java MockServer, not this server ([Running the
  server](running.md#maven-plugin)).
- **Import ids:** HAR and Postman import (not OpenAPI, which never used this scheme) derive each imported
  expectation's `id` from the request it matches (`har-2b8b3c539704`), instead of from the entry's position in the
  file (`har-0`, `har-1`, …). Re-importing the *same* file already updated its own expectations in place under the old
  scheme; what is fixed is a *different* file importing entries at the same positions, which no longer collides with,
  and silently overwrites, the first file's expectations. If you re-import a file (or an older export of one) that you
  imported under MockServer 8.0.0, clear the existing expectations once first, or you may end up with both the old
  position-keyed and the new request-keyed copies.
- **Internal `x-http2-*` headers** (`x-http2-scheme` and `x-http2-stream-id` on a request, `x-http2-stream-weight` on a
  tunnelled response) are no longer leaked into recorded, matched or forwarded requests or responses. If an
  expectation or verification names one of these headers, remove it: it is no longer there to match.
- **Log levels that can affect alerting:** an HTTP/1.1 or HTTP/2 upload that its client gives up on part way through
  the body logs one `INFO` entry naming the stream or request, not an `ERROR`: an alert keyed on `ERROR` entries, or
  on that message, stops firing for this case, and nothing is logged for it at the `WARN` and `ERROR` levels.
- **Java API:** `NottableString.withStyle` / `withSchemaType` and `Parameter.withStyle` return a new instance instead
  of changing and returning `this`; code that relied on the change (rather than using the returned value) no longer
  sees it.
- **Event log timing:** a log entry can take up to 10 ms longer to reach the console, disk capture or the dashboard,
  and disk capture batches its writes: a hard kill (not a graceful stop) can lose up to 8 KB of disk-captured entries
  not yet flushed.
- **HTTP/2 and multipart, from MockServer's Netty 4.2.19 upgrade:** an HTTP/2 client whose
  `SETTINGS_INITIAL_WINDOW_SIZE` change would overflow a stream's flow-control window has its whole **connection**
  closed with `FLOW_CONTROL_ERROR` (RFC 9113), where before only that one stream was reset; and in a
  `multipart/form-data` request, a file part whose declared `Content-Type` is not a plausible media type (for example
  `text`) is read as `application/octet-stream`, so a `partContentTypes` matcher for such a part must name
  `application/octet-stream` instead of the part's declared type.

  > [!WARNING]
  > **Differs from MockServer.** This server closes the HTTP/2 connection as MockServer does, but keeps a file part's
  > declared `Content-Type` as written: a part sent with `Content-Type: text` matches a `partContentTypes` matcher
  > naming `text`, not one naming `application/octet-stream`. See [the divergences](../divergences.md) ("A
  > `multipart/form-data` file part whose `Content-Type` is not a plausible media type").

- **Windows binary launchers** (each client's launcher that runs the downloaded `mockserver.bat`): hardened against
  characters `cmd.exe` would read as commands rather than text, in the launcher's path or its extra arguments. The
  launchers start Java MockServer, not this server ([Running the
  server](running.md#run-via-a-client-library-binary-bundle)).

## Changes in 9.1.0 and 9.2.0

### Only trusted web pages can use the server's own API from a browser

From MockServer 7.0.0 to 9.0.0, the server's own API (every `/mockserver/...` path), the dashboard's live log and the
callback WebSocket answered every web page, so any site open in your browser could read recorded traffic from, or
change, a server running on your machine. The property `controlPlaneCorsAllowOrigin` decides which pages they answer.
Left blank (the default), they answer only:

- pages on `localhost`, `127.0.0.1` or `[::1]`, on any port, over http or https; and
- pages the server serves itself, such as the dashboard, at the same host and port, when you reach the server by
  `localhost`, an IP address, a single-word name such as a Docker or Compose service name (`mockserver`), a Kubernetes
  service name ending in `.svc` or `.svc.cluster.local`, or a name ending in `.internal`, such as
  `host.docker.internal` or an AWS EC2 instance's internal DNS name.

The second rule is limited to those names to stop DNS rebinding by a web site, where a malicious site points its own
name at the server so that its page looks like one the server served: a page from `http://evil.example.com:1080` sent
with `Host: evil.example.com:1080` is refused. A page the server serves at any other name, for example
`https://mockserver.example.com`, is trusted only if you list its origin in `controlPlaneCorsAllowOrigin`, or its name
ends in a suffix you list in the property `controlPlaneTrustedHostSuffixes` (for example `corp.example`, for a
Kubernetes cluster with a custom domain). This is so even when `controlPlaneCorsAllowOrigin` is set: listing some
origins does not make other names trusted. Either one trusts that name, so list only names public DNS cannot resolve,
or turn on control-plane authentication. Someone who controls your machine's name lookups (a hostile Wi-Fi network, a
spoofing machine on the local network, your cluster's DNS) can still rebind any of these names except an IP address
or `localhost`; turn on control-plane authentication if that is a risk for you. `controlPlaneTrustedHostSuffixes` can
also only be set at startup.

A request the server's own API serves (any `/mockserver/...` path, a legacy path such as `/reset` or `/expectation`
with a method the API serves there, the liveness path, or a dashboard or callback WebSocket) that comes from any other
page is refused with `403`, whatever its method, before it is handled and before any expectation can answer it.
`Origin: null` (a sandboxed iframe, or a page opened from a file) is refused too. The browser's preflight for such a
request is answered without CORS headers. Clients that are not browsers, such as curl and the client libraries, send
no `Origin` and are not affected:

```bash status=403
curl -i -X PUT "http://localhost:1080/mockserver/status" -H 'Origin: http://evil.example.com'
```

`controlPlaneCorsAllowOrigin` can only be set at startup (an environment variable, a `-Dmockserver.` argument or a
properties file); `PUT /mockserver/configuration` ignores it and logs a warning.

`corsAllowOrigin` no longer affects the server's own API. It, and `enableCORSForAllResponses`, still apply to mocked
and proxied responses as before, with these differences:

- a preflight for a request the server's own API serves (a legacy path such as `/reset` or `/graphql` counts only with
  a method the API serves there, `PUT` for most) is answered by the server under `controlPlaneCorsAllowOrigin`, not by
  an `OPTIONS` expectation or `corsAllowOrigin`;
- a `respondBeforeBody` expectation no longer answers a request the server's own API serves;
- a browser request from a page that `controlPlaneCorsAllowOrigin` does not allow is refused with `403` even where a
  mock, not the control plane, would have answered it, for these requests: `GET` or `DELETE` on `/loadScenario/start`
  or `/loadScenario/stop`; `PUT /pact`; `GET` or `DELETE` on any deeper path under `/loadScenario/<name>/` other than
  `GET /loadScenario/<name>/report`; `GET`, `PUT` or `DELETE` under `/chaosExperiment/profiles/<name>/`; `POST` under
  `/chaosExperiment/apply/<name>/`; and any method on a `/mockserver` or `/_mockserver_` path that is not a route;
- an unmatched preflight for another method on a legacy path, for example `POST /graphql` to a mocked GraphQL API,
  allows only the requested method in `Access-Control-Allow-Methods`.

Preflights for mocked paths also no longer carry the stray `deprecated` header.

**Who needs to act:**

- anyone whose browser page on another host calls the server's API, for example a front end on
  `https://app.example.com` or a browser test served from a CI host name;
- anyone who points the dashboard at a server on another host, or opens it through a reverse proxy or ingress that
  changes the `Host` header;
- anyone who opens the dashboard at a name with a dot in it that is not a `.svc`, `.svc.cluster.local` or `.internal`
  name, for example `https://mockserver.example.com`: list that address in `controlPlaneCorsAllowOrigin` (even if it
  already lists other origins), or add a private suffix such as `corp.example` to `controlPlaneTrustedHostSuffixes`;
- anyone who set `corsAllowOrigin` so that a page could call the server's API;
- anyone running a Java client older than 9.1.0 behind a proxy that changes the `Host` header: older Java clients send
  an `Origin` header on their callback and breakpoint WebSockets, built from the address they connect to. Upgrade the
  client, or add that address (for example `http://mockserver-proxy:1080`) to `controlPlaneCorsAllowOrigin`.

Set `controlPlaneCorsAllowOrigin` on that server to the page's origin, or a comma-separated list of origins:

```sh
-Dmockserver.controlPlaneCorsAllowOrigin=https://app.example.com
# or, in Docker
-e MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN=https://app.example.com
```

The same release makes the callback WebSocket require control-plane authentication when it is on, as the dashboard's
WebSocket already did. The Java, Node, Python, Go, Rust and .NET clients of 9.1.0 and later send their bearer token on
it, and with mTLS authentication they present their client certificate on it, so upgrade them with the server; a browser
cannot send a token, so the Node client's browser build and the dashboard need mTLS for callbacks and breakpoints when
JWT or OIDC authentication is on. A second connection that registers with a client id already in use takes over at once
from the same authenticated caller, and otherwise only from a connection that no longer answers a ping within 2 seconds;
while the old connection answers, it is refused with `403` (a different authenticated caller) or `409`. See [CORS](cors.md).

### forwardProxyBlockPrivateNetworks can only be set at startup

`forwardProxyBlockPrivateNetworks` stops forward actions, the proxy, replays and webhooks reaching loopback,
private-network and cloud-metadata addresses. Up to MockServer 9.1.0, `PUT /mockserver/configuration` could switch it
off on a running server, so anyone who could reach the control plane could turn that protection off. It is fixed at
startup, like `forwardProxyAllowedHosts` and `forwardProxyDeniedHosts`: a `PUT` that sets a different value is still
answered, but the value is ignored and a warning is logged. A `PUT` that sends the value already in force, such as one
that sends back the whole configuration, logs nothing.

**To fix:** if you turned it on or off at runtime, set it before the server starts instead:

```sh
-Dmockserver.forwardProxyBlockPrivateNetworks=true
# or, in Docker
-e MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS=true
```

### File paths the server writes to can only be set at startup

`auditLogFile`, `persistedExpectationsPath`, `persistedRecordedExpectationsPath`, `persistedRecordedRequestsPath`,
`memoryUsageCsvDirectory` and `directoryToSaveDynamicSSLCertificate` decide where the server writes files. Up to
MockServer 9.1.0, `PUT /mockserver/configuration` could change them on a running server, so anyone who could reach the
control plane could, for example, send the audit log, or the generated certificates and their private keys, to another
directory. `persistedRecordedRequestsPath` also sets which file a `format=recording` import from disk reads, so a `PUT`
could point that import at another file. `grpcProtocPath`, which names the `protoc` program the server runs, is fixed
at startup too. They are fixed at startup, like `recordedBodyFilesDirectory`: a `PUT` that sets a different value is
still answered, but the value is ignored and a warning is logged. A `PUT` that sends the value already in force, such
as one that sends back the whole configuration, logs nothing. Most of these paths were only used when the server
started anyway, so for them the change only stops `GET /mockserver/configuration` reporting a path the server was not
using.

**To fix:** if you set them at runtime, set them before the server starts instead:

```sh
-Dmockserver.auditLogFile=/var/log/mockserver/audit.ndjson
# or, in Docker
-e MOCKSERVER_AUDIT_LOG_FILE=/var/log/mockserver/audit.ndjson
```

### Control-plane authentication, authorisation, auditing and the dashboard analytics endpoint can only be set at startup

Up to MockServer 9.1.0, `PUT /mockserver/configuration` could change these settings on a running server, so anyone
allowed to change the configuration could weaken its security: switch control-plane authentication off, trust their
own keys or identity provider, give themselves a role, switch the audit log off before making changes, or make every
dashboard viewer's browser send events to their own server. They are fixed at startup, like the
`controlPlaneBasicAuthentication*` settings:

- control-plane mTLS: `controlPlaneTLSMutualAuthenticationRequired` and `controlPlaneTLSMutualAuthenticationCAChain`;
- control-plane JWT: `controlPlaneJWTAuthenticationRequired`, `controlPlaneJWTAuthenticationJWKSource`,
  `controlPlaneJWTAuthenticationExpectedAudience`, `controlPlaneJWTAuthenticationMatchingClaims` and
  `controlPlaneJWTAuthenticationRequiredClaims`;
- control-plane OIDC: `controlPlaneOidcAuthenticationRequired`, `controlPlaneOidcIssuer`, `controlPlaneOidcJwksUri`,
  `controlPlaneOidcAudience`, `controlPlaneOidcRequiredScopes` and `controlPlaneOidcScopeClaim`;
- authorisation: `controlPlaneAuthorizationEnabled` and `controlPlaneScopeMapping`;
- `controlPlaneAuditEnabled` and `dashboardAnalyticsEndpoint`.

A `PUT` that sets a different value is still answered, but the value is ignored, a warning is logged and
`GET /mockserver/configuration` reports the value in force. A `PUT` that sends the value already in force, such as one
that sends back the whole configuration, logs nothing. The dashboard's Audit Trail view no longer has a switch for the
audit log; it shows whether it is on. `controlPlaneAuditReads` and `controlPlaneAuditMaxEntries` can still be changed
at runtime.

**To fix:** if you set them at runtime, set them before the server starts instead:

```sh
-Dmockserver.controlPlaneAuditEnabled=true
# or, in Docker
-e MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED=true
```

### noProxyHosts can only be set at startup

`noProxyHosts` lists the hosts the server connects to directly instead of through `forwardHttpProxy`,
`forwardHttpsProxy` or `forwardSocksProxy`. The server reads those upstream proxies only when it starts, but up to
MockServer 9.1.0 `PUT /mockserver/configuration` could change `noProxyHosts` on a running server, so anyone allowed to
change the configuration could route forwarded traffic around an upstream proxy you rely on, for example for logging
or data-loss checks. It is fixed at startup: a `PUT` that sets a different value is still answered, but the value is
ignored, a warning is logged and `GET /mockserver/configuration` reports the value in force. A `PUT` that sends the
value already in force, such as one that sends back the whole configuration, logs nothing.

**To fix:** if you set it at runtime, set it before the server starts instead:

```sh
-Dmockserver.noProxyHosts="*.internal.corp,localhost"
# or, in Docker
-e MOCKSERVER_NO_PROXY_HOSTS="*.internal.corp,localhost"
```

### Changing llmBaseUrl at runtime clears llmApiKey

`llmBaseUrl` can still be changed with `PUT /mockserver/configuration`, but up to MockServer 9.1.0 the key set earlier
was then sent to the new endpoint, so anyone allowed to change the configuration could collect the LLM API key by
pointing `llmBaseUrl` at their own server. A `PUT` that changes where the default LLM backend sends requests (a
different `llmBaseUrl`, or a different `llmProvider` while `llmBaseUrl` is empty) without also supplying `llmApiKey`
clears the key and logs a warning. The `***REDACTED***` value a `GET` returns does not count as supplying it. A `PUT`
that supplies both applies both. Likewise, a JSON `llmBackendsConfig` value in which a backend's `baseUrl` or
`provider` changes while its key is left masked is not applied, and a warning is logged.

**To fix:** send the key in the same request as the new endpoint:

```bash
curl -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"llmBaseUrl": "https://gateway.example.com", "llmApiKey": "sk-..."}'
```

### Cluster fan-in peers and token can only be set at startup

With cluster verify and retrieve fan-in, each node sends `clusterFanInPeerAuthToken` to every node listed in
`clusterVerifyFanInPeers`. Up to MockServer 9.1.0, `PUT /mockserver/configuration` could change that list on a running
server, so anyone who could reach the control plane could add a host of their own and collect the token, which grants
write access to every node. Both settings are fixed at startup: a `PUT` that sets a different value is still answered,
but the value is ignored and a warning is logged (the warning never shows the token). A `PUT` that sends the value
already in force logs nothing. The token was only read when the server started anyway, so for it the change only
stops a `PUT` appearing to work.

**To fix:** if you set them at runtime, set them before the server starts instead:

```sh
-Dmockserver.clusterVerifyFanInPeers=http://mockserver-1:1080,http://mockserver-2:1080
# or, in Docker
-e MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS=http://mockserver-1:1080,http://mockserver-2:1080
```

### Kafka SASL login and bootstrap servers can only be set at startup

Up to MockServer 9.1.0, a `PUT /mockserver/asyncapi` request could send its own Kafka SASL login in
`brokerConfig.kafkaSecurity.saslJaasConfig`. A JAAS configuration names a Java class for the Kafka client to load, so
anyone who could reach the API could choose code to run inside MockServer. That field, and any other `kafkaSecurity`
field the server does not know, is rejected with a `400`. The login is set once, when the server starts, with
`asyncKafkaSaslJaasConfig`; `PUT /mockserver/configuration` ignores it with a warning.

Because the server holds the login, it must go only to brokers you chose. A request whose `securityProtocol` is
`SASL_PLAINTEXT` or `SASL_SSL` must leave out `kafkaBootstrapServers` or name the same brokers as
`asyncKafkaBootstrapServers` (in any order). Otherwise, or if `asyncKafkaBootstrapServers` is not set, it gets a `400`
and nothing is sent. `asyncKafkaBootstrapServers` can only be set at startup: a `PUT /mockserver/configuration` that
sets a different value is ignored and a warning is logged. `PLAINTEXT` and `SSL` requests can still name any brokers.

**To fix:** set both before the server starts, and keep `securityProtocol` and `saslMechanism` in the request:

```sh
-e MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS=broker:9093 \
-e MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG='org.apache.kafka.common.security.plain.PlainLoginModule required username="user" password="pass";'
```

### retrieve with forwardUnmatchedTo needs a role that may change state

`retrieve?type=RECORDED_EXPECTATIONS&forwardUnmatchedTo=<upstream>` changes where the server forwards unmatched
requests, but control-plane authorisation treated it as a read. With `controlPlaneAuthorizationEnabled`, a principal
with only the `READ` role is refused with `403` when it sends `forwardUnmatchedTo`; it needs the `MUTATE` role, as
`extractBodiesLargerThan` already did. A `retrieve` without that parameter is still a read. Without control-plane
authorisation, nothing changes. See *Control plane authorisation*.

### A WAR enforces tlsMutualAuthenticationRequired on mocked requests

> [!WARNING]
> **Not in this server.** MockServer's WARs (`mockserver-war`, `mockserver-proxy-war`) used to ignore
> `tlsMutualAuthenticationRequired`, and now answer `426 Upgrade Required` over plain HTTP and `401` over HTTPS without
> a client certificate the servlet container verified. This server is not a WAR
> ([Running the server](running.md#web-archive-war)); on its own listener, `tlsMutualAuthenticationRequired` is
> enforced as [mTLS never trusts the bundled default CA](#mtls-never-trusts-the-bundled-default-ca) describes.

## See also

- MockServer's [full changelog](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md): every
  change in 9.x, not only the breaking ones
- [Upgrading](upgrading.md): this server's own changes, release by release
- [Configuration](configuration.md)
- [Getting started](getting-started.md)
- *Debugging*

---

*Derived from MockServer's documentation, [Upgrading to MockServer 9.0.0](https://www.mock-server.com/mock_server/upgrading_to_9.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
