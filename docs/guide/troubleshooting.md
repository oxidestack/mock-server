# Troubleshooting

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/troubleshooting.md) · [中文](../i18n/zh/guide/troubleshooting.md) ·
[Español](../i18n/es/guide/troubleshooting.md)
<!-- languages:end -->

Something is wrong and you do not yet know which page explains it. Find the symptom, take the one step it names, and
follow the link for the fix. The examples use the inventory service from [Getting started](getting-started.md): an
expectation for `GET /inventory/42` on a server at `localhost:1080`.

## Find the symptom

| Symptom | First step |
| --- | --- |
| [A request gets 404](#a-request-gets-404) | read the `x-mockserver-closest-match-hint` header of the response |
| [The wrong expectation answered](#the-wrong-expectation-answered) | find the `EXPECTATION_MATCHED` entry in the log |
| [A forward gets 502](#a-forward-gets-502) | read the body of the `502` |
| [A TLS handshake fails](#a-tls-handshake-fails) | read the server's `WARN` line about the handshake |
| [The dashboard is empty](#the-dashboard-is-empty) | retrieve the log over the API from the same host and port |
| [A verification fails](#a-verification-fails) | read the `verification summary:` at the end of the failure |
| [An LLM mock answers in the wrong shape](#an-llm-mock-answers-in-the-wrong-shape) | check the expectation's `provider` and `completion.streaming` |
| [The server or container does not start](#the-server-or-container-does-not-start) | `docker logs <container>`, or the server's last line |
| [A setting seems to be ignored](#a-setting-seems-to-be-ignored) | look for `unrecognised` in the start-up log |
| [A template fails](#a-template-fails) | read the `500` body with `x-mockserver-template-error: true` |
| [An OpenAPI specification fails to load](#an-openapi-specification-fails-to-load) | read the response body, or the `WARN` listing its problems |
| [The health check fails](#the-health-check-fails) | compare the port the check uses with the server's |
| [Memory keeps growing](#memory-keeps-growing) | compare resident memory with `maxLogEntries` |
| [`/mockserver/dashboard` answers 404](#mockserverdashboard-answers-404) | check how the binary was built |
| [A class callback fails](#a-class-callback-fails) | look for the plugin lines on stderr |
| [A forward answers 508](#a-forward-answers-508-loop-detected) | check the forward's host and port |
| [Java tests cannot start the server](#java-tests-cannot-start-the-server) | read the launcher's exception |

## A request gets 404

A `404` means no active expectation matched. Three tools say why:

- **The response itself.** Unless [`closestMatchHintEnabled`](configuration.md#closest-match-hint-on-unmatched-response)
  is off, it carries `x-mockserver-closest-match-hint`, naming the closest expectation and the first field that
  differed.
- **`PUT /mockserver/debugMismatch`** compares a request with every active expectation and says, for each, which
  fields matched.
- **`PUT /mockserver/explainUnmatched`** ranks the closest expectations for the unmatched requests already in the log,
  and with `"suggestFixes": true` proposes the smallest change that would make one match; the dashboard can preview and
  apply it.

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "inventory-42", "httpRequest":
{"method": "GET", "path": "/inventory/42"}, "httpResponse": {"statusCode": 200, "body":
"{\"sku\":\"42\",\"inStock\":7}"}}'
-->

```bash status=404
curl -s -o /dev/null -D - http://localhost:1080/inventory/41 | grep -i closest-match-hint
```

```text
x-mockserver-closest-match-hint: expectation inventory-42: path did not match (  string or regex match failed expected:     /inventory/42    found:     /inventory/41 )
```

[Troubleshooting matching](troubleshooting-matching.md) has the full checklist: is the expectation still active, did
the request arrive, and the usual traps (a trailing slash, a regex metacharacter in a path).

**A 404 with no hint header** can mean an expectation did match but its action failed while building the response: a
class callback no plugin provides, or a template that fails while
[`templateFailureAsServerError`](configuration.md#answer-a-failed-template-with-a-500) is off. The failure takes the
non-match path, so the answer is a bare `404`, and the only trace is a log entry containing `Exception:` (and
`transforming template` for a template):

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS' | grep -c 'Exception:' || true
```

## The wrong expectation answered

When several expectations match, priority decides, then the order they were created in
([Matching order](creating-expectations.md#matching-order)). The log's `EXPECTATION_MATCHED` entry names the one that
won; ask for structured entries to see each entry's `type`:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES'
```

In the plain-text log, search for `matched expectation`. Compare that expectation's `priority` and its place in
`PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` with the one you meant ([Debugging](debugging.md)).

## A forward gets 502

A forward or proxied request whose upstream fails gets `502 Bad Gateway`, and the body says why:

| The body starts | What failed |
| --- | --- |
| `upstream host name could not be resolved`, `upstream refused the connection`, `connection to the upstream timed out`, `upstream address could not be reached`, `upstream proxy set by forwardHttpProxy could not be reached`, `upstream closed the pooled keep-alive connection` | the connection; [Why a forward failed](debugging.md#why-a-forward-failed-502-bad-gateway) says what to change for each |
| a message about running out of local ports or open files | usually a forward that points back at the server itself ([`forwardLoopMaxHops`](configuration.md#forward-loop-limit)) |
| `connection to the upstream could not be set up` | the server's own configuration, such as a [`forwardProxyPrivateKey`](configuration.md#fixed-outbound-client-private-key) that is not valid PEM |
| `TLS with the upstream failed` | the upstream's certificate or TLS ([Outbound trusted certificates group](configuration.md#outbound-trusted-certificates-group)) |
| `HTTP/2 error from the upstream` | the upstream's HTTP/2 |
| `response from the upstream could not be decoded` | the upstream's answer |

An empty body is a failure the server could not classify: set [`logLevel`](configuration.md#log-level) to `TRACE` to
see it. For an upstream that is slow rather than failing, read the `timing` of the recorded request and response
([Request forwarding timings](debugging.md#request-forwarding-timings), [Network latency](network-latency.md)).

## A TLS handshake fails

The server logs a client's failed handshake at `WARN`, once per client address (then at `DEBUG`), with the reason and
its likely cause, such as a client that does not trust the server's certificate authority. Set `logLevel` to `DEBUG` to
see every one. [HTTPS and TLS](tls.md) has the table of causes: an untrusted CA, an empty trust store in a minimal
client image, a protocol mismatch, an expired certificate, an mTLS chain problem, `426 Upgrade Required`.

## The dashboard is empty

The dashboard reads the same log and expectations as the API. Ask the API, on the host and port the dashboard is
pointed at:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS'
```

-  **The API returns nothing either:** the server was reset or cleared ([Clearing and
  resetting](clearing-and-resetting.md)),
  or [`maxLogEntries`](configuration.md#maximum-log-entries-to-hold-in-memory) is so low that entries were evicted.
- **The API returns data:** the dashboard is pointed at another server, or a filter in it hides everything
  ([Dashboard](dashboard.md)).
- **`/mockserver/dashboard` is a 404:** see [below](#mockserverdashboard-answers-404).

## A verification fails

A failed verification ends with a `verification summary:` that shows the closest recorded requests and every field
that differed ([`detailedVerificationFailures`](configuration.md#detailed-verification-failures)). First make sure the
request reached the server at all, with `PUT /mockserver/retrieve?type=REQUESTS`. If entries were evicted, a
verification
with an upper bound fails on purpose and says so
([`failVerificationOnEvictedLog`](configuration.md#fail-verification-when-event-log-has-evicted-entries)).
[Verification](verification.md) covers the API.

## An LLM mock answers in the wrong shape

The shape comes from the expectation, not the request: `httpLlmResponse.provider` chooses the API's format and
`completion.streaming` chooses between one JSON body and server-sent events.

- Without `provider`, the answer is `400` with `{"error":"unsupported LLM provider: null", ...}`: add it.
- With the wrong `provider`, the body has another API's field names and envelope.
- With the wrong `completion.streaming`, a client expecting events gets one JSON body, or the other way round.

[LLM response mocking](llm-response-mocking.md) lists the providers and how streaming changes the answer.

## The server or container does not start

The image is built `FROM scratch`: there is no shell and no `curl` inside, and `docker exec -it <container> sh` does not
work. Start from the log:

```bash nocheck
docker logs inventory-mock
```

- **The host port is taken.** Docker refuses to start the container and says so itself; `docker logs` is empty. A
  server started without Docker's port mapping logs `Exception while binding MockServer to port <port>` with `Address
  already in use` and stops; find the other process with `lsof -nP -iTCP:<port> -sTCP:LISTEN`.
- **A certificate or key file is missing** in the container: check the volume mounts.
- **No port was given.** `mock-server run` needs `-p`, `MOCKSERVER_SERVER_PORT`, `mockserver.serverPort` or the
  properties file; the image sets `SERVER_PORT=1080`.
- **A named properties file cannot be read.** A file named by `mockserver.propertyFile` or `MOCKSERVER_PROPERTY_FILE` is
  reported at start; the default `mockserver.properties` is read only when it is there.
- **DNS or HTTP/3 is on and its UDP port is taken.** The server stops with one line naming the port and the fixes
  ([DNS port](configuration.md#dns-port)).

## A setting seems to be ignored

An unknown `mockserver.*` property or `MOCKSERVER_*` variable is ignored, with one `WARN` at start:

```text
WARN mock_server::server: unrecognised MockServer configuration environment variable [MOCKSERVER_METRICS_ENABLE] - it is not a known configuration property and will be ignored (did you mean MOCKSERVER_METRICS_ENABLED?)
```

Check its form (system property, environment variable or file key) on [Configuration](configuration.md), and see what
the server actually uses with `GET /mockserver/config` or `mock-server --print-config`
([See what the server uses](configuration.md#see-what-the-server-uses)). JVM flags (`-Xmx`, `JAVA_TOOL_OPTIONS`) get
their own warning, `JVM-only settings have no effect in mock-server: [...]`: memory is bounded by the container's limit
and [`maxLogEntries`](configuration.md#maximum-log-entries-to-hold-in-memory).

## A template fails

A failed template answers `500` with `x-mockserver-template-error: true` and the error as a plain-text body, with the
line and column when the engine gives them; the log has it as `Exception: ... transforming template`. With
[`templateFailureAsServerError`](configuration.md#answer-a-failed-template-with-a-500) off, the answer is a bare `404`
instead ([above](#a-request-gets-404)). Check which engine the expectation uses, Velocity or Mustache, and its syntax.
JavaScript templates fail, as the server has no JavaScript engine. [Response templates](response-templates.md)
covers both engines.

## An OpenAPI specification fails to load

A specification that cannot be read at all (YAML or JSON that does not parse, a path or URL that cannot be reached) is
refused, and the parser's messages are the response body. One that loads with problems (a required field missing, a
`$ref` that does not resolve) still creates its expectations and logs a `WARN`
(`loaded OpenAPI spec with problems that may stop parts of it working as expected`) listing them.
[OpenAPI](openapi.md) explains how specifications become expectations.

## The health check fails

`mock-server healthcheck` sends `PUT /mockserver/status` to `localhost` on the first port of `MOCKSERVER_SERVER_PORT`,
else `SERVER_PORT`, else 1080. A server listening elsewhere fails it: set `SERVER_PORT` or `MOCKSERVER_SERVER_PORT` to
the server's port. [Installation](installation.md#health-checks) shows the check in Compose, Kubernetes and ECS.

## Memory keeps growing

Resident memory grows by about 4.6 KiB per kept log entry until
[`maxLogEntries`](configuration.md#maximum-log-entries-to-hold-in-memory) is reached; lower
`MOCKSERVER_MAX_LOG_ENTRIES` ([Operations](operations.md#memory), [Memory tuning
guide](configuration.md#memory-tuning-guide)).

## `/mockserver/dashboard` answers 404

The binary was built without the dashboard. `make dashboard` (Node 22 and the `upstream/mockserver` submodule) builds it
into `dashboard/`, and the next build embeds it; the image builds it in a stage of its own.

## A class callback fails

The server loads no Java classes: a class callback's name is looked up among the
[callback plugins](../callback-plugins.md) of [`callbackPlugins`](configuration.md#plugins), registered in process,
native, or WASM. The image cannot load native plugins, and a `.jar` in a plugin directory is named on stderr and not
loaded. An [`initializationClass`](configuration.md#expectation-initialization-class) is found the same way.

## A forward answers 508 Loop Detected

A forward whose host and port lead back to the server, where the request matches the same forward again, is stopped
after [`forwardLoopMaxHops`](configuration.md#forward-loop-limit) hops (10 by default) with `508` and a body saying why:

```text
MockServer did not forward this request because it has already forwarded it 10 times, so the forward's target leads back to this MockServer, where the request matched a forward again: check the forward's host and port, or raise forwardLoopMaxHops if the repeated forwarding is intended
```

Point the forward at the real upstream, or at a path another expectation answers.

## Java tests cannot start the server

With the [Java launcher](../java-launcher.md), `ClientAndServer` and the JUnit and Spring integrations start the server
as a process.

- **The binary is not found.** The exception names the three places looked in: the `mockServer.binary` system property,
  `MOCK_SERVER_BINARY`, and `mock-server` on `PATH`.
- **An in-JVM server starts instead.** A `mockserver-netty-no-dependencies` jar bundles its own `ClientAndServer`: use
  the unshaded module and exclude `mockserver-netty`.
-  **A server outlives its JVM.** A JVM killed with `SIGKILL` runs no shutdown hook, so the process it started stays:
  stop
  it yourself.
- **`UnsupportedOperationException: in-JVM: ...`** The method reads the internals of a server in the same JVM
  (`registerListener`, `setLogEventListener`, `getScheduler`, …), which a process does not have.
- **Testcontainers refuses the image.** Declare it a substitute:
  `DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.0-rc.1").asCompatibleSubstituteFor("mockserver/mockserver")`.

## Still stuck

- Behaviour that changed when you moved a suite to this server is covered by [Moving from MockServer](migrating.md)
  and [`docs/divergences.md`](../divergences.md); one that is not listed there is a bug.
- [Debugging](debugging.md) shows how to read expectations, requests, logs and metrics;
  [Troubleshooting matching](troubleshooting-matching.md) goes through mismatches in depth;
  [AI debugging](ai-debugging.md) does it through the MCP tools.
- Questions go to [DeepWiki](https://deepwiki.com/oxidestack/mock-server), which answers from the code and documentation
  (where they disagree, the documentation is right), then to
  [Discussions](https://github.com/oxidestack/mock-server/discussions); bugs to
  [issues](https://github.com/oxidestack/mock-server/issues), with the request and the answer you got.
