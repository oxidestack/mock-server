# Troubleshooting

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/troubleshooting.md) · [中文](../i18n/zh/guide/troubleshooting.md) · [Español](../i18n/es/guide/troubleshooting.md)
<!-- languages:end -->

Start here when something is wrong and you don't yet know which page explains it. Find your symptom below, do the one
diagnostic step listed, then follow the link for the full fix. The sections after the symptoms cover what is particular
to this server: starting it, its health check, its memory, its dashboard bundle and its Java launcher.

When the behaviour you see differs from MockServer's, that is a bug or a listed divergence: check
[`docs/divergences.md`](../divergences.md), and compare against the oracle (the image pinned in `oracle.env`), which is
right when the two disagree.

## Symptom index

| Symptom | Likely causes | Diagnostic step |
| --- | --- | --- |
| [My request returns 404](#my-request-returns-404) | No expectation matches the request; the expectation expired or was cleared; or an expectation matched but its template or action failed | `x-mockserver-closest-match-hint` response header, or `PUT /mockserver/debugMismatch` |
| [The expectation matched the wrong one](#the-expectation-matched-the-wrong-one) | Two expectations both match; priority or insertion order picked the other one | `PUT /mockserver/retrieve?type=LOGS`: find the "matched expectation" entry |
| [Forwarding returns 502 / connection refused](#forwarding-returns-502--connection-refused) | Upstream host unresolvable, refusing or not answering, upstream proxy unreachable, a pooled connection closed, TLS failure to the upstream, HTTP/2 error, or an undecodable upstream response | Read the 502 response body: it names the cause |
| [TLS handshake fails](#tls-handshake-fails) | Client doesn't trust the server's CA, the client's trust store is empty, protocol mismatch, expired certificate, missing client certificate (mTLS) | The server's WARN log line naming the failed handshake and its probable cause |
| [The dashboard is empty](#the-dashboard-is-empty) | Dashboard pointed at the wrong port, log cleared or reset, `maxLogEntries` set too low, request filter hiding everything | `PUT /mockserver/retrieve?type=LOGS` against the same host and port the dashboard is pointed at |
| [A verification fails unexpectedly](#a-verification-fails-unexpectedly) | The request never arrived, arrived with different fields, or arrived a different number of times than expected | The verification failure's closest-request diff (`detailedVerificationFailures`, default `true`) |
| [LLM mock returns the wrong shape](#llm-mock-returns-the-wrong-shape) | The expectation's `httpLlmResponse.provider` or `completion.streaming` is set to the wrong value: neither is detected from the request | Check the expectation's own `provider` and `completion.streaming` fields |
| [The container won't start](#the-container-wont-start) | Host port already in use (Docker refuses to start it), missing TLS certificate files, the health check failing | Docker's own error on `docker run` for a port clash; otherwise `docker logs` on the container |
| [A configuration property seems to be ignored](#a-configuration-property-seems-to-be-ignored) | A typo in the property name, or the wrong form (system property, environment variable or properties file) | The startup WARN log: `unrecognised MockServer configuration ... it is not a known configuration property and will be ignored (check for a typo)` |
| [A response template errors or produces the wrong output](#a-response-template-errors-or-produces-the-wrong-output) | Template syntax error, missing variable, wrong template engine selected | A 500 with an `x-mockserver-template-error: true` header and the template error as its body, and the log entry "Exception: ... transforming template"; see [Response templates](response-templates.md) |
| [An OpenAPI specification fails to load](#an-openapi-specification-fails-to-load) | Invalid YAML or JSON, unresolved `$ref`, wrong file path or URL | The parser's messages in the response body, and the WARN log line listing the specification's problems |

## My request returns 404

The server returns 404 when no active expectation matches the request. Three tools tell you why in one step, before
you open the full checklist:

- The response carries an `x-mockserver-closest-match-hint` header (enabled by default, `closestMatchHintEnabled`)
  naming the closest-matching expectation and what differed.
- `PUT /mockserver/debugMismatch` re-runs the request against every active expectation and returns, per expectation,
  which fields matched and which didn't; see [Troubleshooting matching](troubleshooting-matching.md).
- `PUT /mockserver/explainUnmatched` re-evaluates recent unmatched requests already recorded in the log against the
  current expectations and ranks the closest matches, within a bounded evaluation budget. With `"suggestFixes": true`
  it also suggests the smallest change to each close expectation that would make it match, which you can preview and
  apply from the dashboard; see [Troubleshooting matching](troubleshooting-matching.md).

For the full step-by-step checklist (is the expectation still active, did the request arrive, common pitfalls like
trailing slashes or regex metacharacters), see [Troubleshooting matching](troubleshooting-matching.md).

### The request matched, but you still got a 404

A 404 is not always a non-match: if the matched expectation's response action fails while building the response (for
example a class callback no callback plugin provides, or a template that fails when `templateFailureAsServerError` is
false; a failed template answers 500 by default), the server answers with a plain 404 with no body, because the
failure is handled by the same path a non-match uses. In this case **no closest-match hint header appears**, since one
was matched. The only trace is in the log: an entry whose message contains `Exception:` and, for a template,
`transforming template`. Retrieve the log and look for that text before assuming the expectation itself did not match:

```bash
curl -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS"
```

## The expectation matched the wrong one

When more than one expectation matches a request, the server picks one by priority, then insertion order. Retrieve
the log to see which expectation id actually matched:

```bash
curl -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES"
```

The default plain-text log format writes only a timestamp and message per entry, so it never shows the entry's type.
Add `&format=LOG_ENTRIES` to get structured entries and read the `type` field for `EXPECTATION_MATCHED`, or, without
that parameter, search the plain-text log for the words "matched expectation". Either way the entry names the
expectation id and path that won. Compare that expectation's `priority` field and its position among
`PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` against the one you expected to match: see
[Creating expectations](creating-expectations.md#matching-order) for how priority and insertion order are used, and
[Logging and debugging](debugging.md#retrieving-active-expectations) for retrieving active expectations.

## Forwarding returns 502 / connection refused

When the server forwards a request and the upstream call fails, it answers with **502** whose body names the cause
and, for a connection that could not be made, what to change:

- **Connection failure**: "upstream host name could not be resolved: ...", "upstream refused the connection: ...",
  "connection to the upstream timed out: ...", "upstream address could not be reached (no route to it): ...",
  "upstream proxy set by forwardHttpProxy could not be reached (...): ...", "upstream closed the pooled keep-alive
  connection ...", or "MockServer ran out of local ports or open files ..." (a forward that points back at the server
  itself is the usual cause of the last one). The full list, with what to change for each, is in
  [Why a forward failed (502 Bad Gateway)](debugging.md#why-a-forward-failed-502-bad-gateway).
- **Set-up failure**: "connection to the upstream could not be set up: ..." (a configuration problem on the server's
  side, such as a `forwardProxyPrivateKey` or `forwardProxyCertificateChain` that is not valid PEM)
- **TLS failure**: "TLS with the upstream failed: ..."
- **HTTP/2 error**: "HTTP/2 error from the upstream: ..."
- **Undecodable response**: "response from the upstream could not be decoded: ..."

A 502 with an empty body is a failure the server could not classify; set `logLevel` to `TRACE` to see the underlying
error.

Read the 502 body first; it tells you which of the above you're dealing with. For slow or intermittently slow
upstreams rather than outright failures, see the `timing` fields on retrieved request-response pairs in
[Request forwarding timings](debugging.md#request-forwarding-timings) and [Network latency](network-latency.md).

## TLS handshake fails

The server logs a client's failed TLS handshake as a WARN (once per client address, then DEBUG for repeats) naming the
reason and a probable cause, for example `the client does not trust MockServer's Certificate Authority`. Set
`logLevel` to `DEBUG` to see every failed handshake.

The full troubleshooting table (untrusted CA, an empty trust store on a minimal client image, protocol mismatch,
expired certificates, mTLS certificate chain problems, 426 Upgrade Required, bad certificate) is on [HTTPS and TLS](tls.md).

## The dashboard is empty

The dashboard reads from the same in-memory log and expectation store as the REST API. If it looks empty, confirm the
underlying data is actually there before assuming the UI is broken:

```bash
curl -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS"
curl -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"
```

If that also returns nothing, the log or expectations were cleared or reset (see
[Clearing and resetting](clearing-and-resetting.md)), or `maxLogEntries` is set very low and entries were evicted (see
[Retrieving recorded logs](debugging.md#retrieving-recorded-logs)). If the REST call above returns data but the
dashboard still shows nothing, the dashboard is most likely pointed at a different host or port, or a request filter in
the UI is hiding the entries; see [Dashboard](dashboard.md). If `/mockserver/dashboard` itself answers 404, see
[`/mockserver/dashboard` answers 404](#mockserverdashboard-answers-404).

## A verification fails unexpectedly

Verification failures include the closest recorded request's diff by default (`detailedVerificationFailures`, default
`true`), showing exactly which field didn't match the expected request, or that no request matching that count arrived
at all. See [Verification](verification.md) for the verification API, and confirm the request actually reached the server with
`PUT /mockserver/retrieve?type=REQUESTS` before assuming the verification itself is wrong.

## LLM mock returns the wrong shape

The server does not detect the provider from the request. The **expectation's own `httpLlmResponse.provider` field
sets it**, and whether the response streams is decided by the **expectation's `completion.streaming` field**: neither
comes from the request. If the shape is wrong, the expectation itself is most likely configured with the wrong provider
or streaming flag, not the server guessing wrong:

- A missing or null `provider` gives a 400 with body `{"error":"unsupported LLM provider: null", ...}` rather than a
  wrong shape: if you're seeing that, add `provider` to the expectation instead of debugging the shape.
- A mismatched `provider` produces a response shaped for the wrong API (wrong field names, wrong envelope).
- A mismatched `completion.streaming` produces a single JSON body when you expected Server-Sent Events, or vice versa.

See [LLM response mocking](llm-response-mocking.md) for the full list of `provider` values and for how `completion.streaming` changes the
response shape.

## The container won't start

This server's image is built `FROM scratch`: it holds the server's executable, its licences and nothing else, so
there is no shell and no `curl` inside the container, and you cannot `docker exec -it ... sh` into it to poke around.
Start with:

```bash
docker logs <container>
```

Common causes: a configured TLS certificate or key file path that does not exist in the container (check your volume
mounts); this shows up in `docker logs`. A host-port clash on `docker run -p`, by contrast, is reported by Docker
itself when it refuses to start the container (the container never starts, so there is nothing in `docker logs`). If
the server itself finds the port already taken (for example by another process when running without Docker's own port
mapping), it logs `Exception while binding MockServer to port <port>` with `Address already in use` and stops; it does
not name the other process, so look for it with `lsof -nP -iTCP:<port> -sTCP:LISTEN`. The image's health check is the
executable's own `healthcheck` subcommand, which sends `PUT /mockserver/status`; see
[Installation](installation.md#health-checks) for how it works and how to wire it into Compose, Kubernetes or ECS, and
[The health check fails](#the-health-check-fails) below.

## A configuration property seems to be ignored

An unrecognised `mockserver.*` system property or `MOCKSERVER_*` environment variable is not rejected: it logs a WARN
at startup and is otherwise ignored:

```text
unrecognised MockServer configuration environment variable [MOCKSERVER_FOO_BAR] - it is not a known configuration property and will be ignored (check for a typo)
```

Check the startup log for this line first. Then confirm you're using the right form for where you're setting it
(system property, environment variable, or properties file key): see [Configuration](configuration.md) for the full
reference, and retrieve the currently effective configuration with `GET /mockserver/configuration` (see
[Retrieving and updating configuration](debugging.md#retrieving-and-updating-configuration)). A JVM setting is
reported by its own start-up notice instead (see [The server does not start](#the-server-does-not-start)).

## A response template errors or produces the wrong output

A template failure answers 500 with an `x-mockserver-template-error: true` header and the template error, with its
line and column when the engine reports them, as a plain-text body; the log also records it as "Exception: ...
transforming template". With `templateFailureAsServerError=false` the client gets a plain 404 with no body instead (see
[My request returns 404](#my-request-returns-404)). Confirm which template engine the expectation uses (Velocity or
Mustache; JavaScript templates fail here as they do in MockServer's image, which has no JavaScript engine) and check
the syntax against that engine's own rules; see [Response templates](response-templates.md).

## An OpenAPI specification fails to load

Loading an OpenAPI specification returns the parser's own messages in the response body when the specification cannot
be read at all (bad YAML or JSON, or an unreachable path or URL). A specification that loads with problems (a missing
required field, an unresolved `$ref`) creates its expectations and logs a WARN that lists every problem
(`loaded OpenAPI spec with problems that may stop parts of it working as expected`). Read that response body or log
line first. See [OpenAPI and WSDL](openapi.md) for how specifications are loaded and matched.

## The server does not start

**`-p` or the port is required.** `mock-server run` needs a port from `-p`, `MOCKSERVER_SERVER_PORT`,
`mockserver.serverPort` or the properties file (`src/cli_usage/run.txt`). The image sets `SERVER_PORT=1080`.

**A properties file is named but cannot be read.** A file named by `mockserver.propertyFile` or
`MOCKSERVER_PROPERTY_FILE` that cannot be read is reported at start; the default `mockserver.properties` is read only
when present (`src/config.rs`, `load_property_file`).

**A start-up notice about unknown keys or JVM-only settings.** An unknown `mockserver.*` or `MOCKSERVER_*` key is
reported as upstream reports it. `JVM-only settings have no effect in mock-server: [...]` names the JVM flags
(`-Xmx`, `JAVA_TOOL_OPTIONS`, ...) that are accepted and ignored: memory is bound by the container limit and
`maxLogEntries`.

## The health check fails

`mock-server healthcheck` connects to `localhost` on the first port of `MOCKSERVER_SERVER_PORT`, else `SERVER_PORT`,
else 1080. A server on another port than that one fails the check: set `SERVER_PORT` (or `MOCKSERVER_SERVER_PORT`) to
the port the server listens on (`src/main.rs`).

## Memory grows

Resident memory grows by about 4.6 KiB per retained log entry until `maxLogEntries` is reached. Set
`MOCKSERVER_MAX_LOG_ENTRIES` lower ([Operations](operations.md#memory)). `maxEventLogSizeInBytes` does not bound it.

## `/mockserver/dashboard` answers 404

The binary was built without the UI bundle. `make dashboard` (node 22, the `upstream/mockserver` submodule) builds it
into `dashboard/`, and the next build embeds it; the image builds it in its own stage (`Makefile`, `Dockerfile`).

## A class callback fails

mock-server loads no Java classes. A class callback name is resolved through callback plugins
(`MOCKSERVER_CALLBACK_PLUGINS`): an in-process registration, a native plugin, or a WASM plugin. The static image cannot
load native plugins, and a `.jar` named in a plugin directory is reported on stderr and not loaded
(`Dockerfile`, `docs/callback-plugins.md`). `initializationClass` is a Java class and cannot be loaded either.
JavaScript templates fail exactly as they do in the oracle, which has no GraalJS.

## A forward to the server itself never returns

A forward whose target is its own path loops inside MockServer, and the oracle does too; it keeps writing to its log
after `reset`. Restart the server and point the forward at another host or path.

## From Java tests

- **The launcher cannot find the binary.** The start fails with a message naming the three places it looked: the
  `mockServer.binary` system property, `MOCK_SERVER_BINARY`, `mock-server` on `PATH`
  (`docs/java-launcher.md`).
- **A `mockserver-netty-no-dependencies` jar still starts an in-JVM server.** Those shaded jars bundle upstream's
  `ClientAndServer`; use the unshaded module and exclude `mockserver-netty` (`docs/java-launcher.md`).
- **A process is left running after the JVM died.** A JVM killed with `SIGKILL` runs no shutdown hook, so the
  launched process stays (`docs/java-launcher.md`).
- **`UnsupportedOperationException: in-JVM: ...`.** The method reads an in-JVM server's internals, which a process
  does not have (`registerListener`, `setLogEventListener`, `getScheduler` and the others in `docs/java-launcher.md`).
- **Testcontainers does not accept the image.** Declare it a substitute:
  `DockerImageName.parse(...).asCompatibleSubstituteFor("mockserver/mockserver")` (`conformance/java/.../Images.java`).

## Behaviour differs from MockServer

1. Reproduce it against the oracle with the same request. If the oracle answers the same, it is not a divergence.
2. Check `docs/divergences.md` and `docs/coverage.md` for a known row.
3. Otherwise it is a bug: the project's tests record the oracle's answer as a golden scenario
   (`tests/scenarios/`), and a bug report with the request and both answers becomes one.

## Related pages

- [Logging and debugging](debugging.md): retrieving expectations, requests, logs and metrics
- [Troubleshooting matching](troubleshooting-matching.md): the full 404 debugging checklist and common matching pitfalls
- [HTTPS and TLS](tls.md): TLS troubleshooting
- *Debugging with AI*: using the MCP tools to debug mismatches conversationally

Questions go to [DeepWiki](https://deepwiki.com/oxidestack/mock-server) first, which answers from the code and
documentation (where the two disagree, the documentation is right), then to
[Discussions](https://github.com/oxidestack/mock-server/discussions); bugs go to
[issues](https://github.com/oxidestack/mock-server/issues).

---

*Derived from MockServer's documentation, [Troubleshooting Index](https://www.mock-server.com/mock_server/troubleshooting_index.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
