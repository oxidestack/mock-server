# Configuration

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/configuration.md) · [中文](../i18n/zh/guide/configuration.md) ·
[Español](../i18n/es/guide/configuration.md)
<!-- languages:end -->

Every setting of the server is a property such as `mockserver.maxExpectations`, which you can set on the command line,
in the environment, in a properties file, or over the REST API while the server runs. This page shows how to set one
and see what the server is using, then lists every property with its type, default, system property, properties-file
key and environment variable.

## Set a property

A property `mockserver.fooBar` has four forms; any one of them sets it:

| Where | Form | Example |
| --- | --- | --- |
| command line | `-Dmockserver.fooBar=value` | `mock-server run -p 1080 -Dmockserver.maxExpectations=2000` |
| environment | `MOCKSERVER_FOO_BAR=value` | `MOCKSERVER_MAX_EXPECTATIONS=2000 mock-server run -p 1080` |
| properties file | `mockserver.fooBar=value` | a line `mockserver.maxExpectations=2000` in `mockserver.properties` |
| JSON file, REST API | `"fooBar": value` | `{"maxExpectations": 2000}` |

The environment variable is the property name in upper snake case with `MOCKSERVER_` in front. A few names are
exceptions, and each property's entry below gives its variable.

### On the command line

`-D` options go after the command; they are system properties of the server:

```bash nocheck
mock-server run -p 1080 -Dmockserver.logLevel=DEBUG -Dmockserver.metricsEnabled=true
```

In a container, set the environment variables:

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_LOG_LEVEL=DEBUG -e MOCKSERVER_METRICS_ENABLED=true \
  quay.io/oxidestack/mock-server:9.4.1
```

### In a properties file

The server reads `mockserver.properties` from its working directory when the file is there; the image looks for
`/config/mockserver.properties`, in a directory its user owns. A file you name that cannot be read is reported at start.

- **Type** string (path), **default** `mockserver.properties`
- **System property and properties-file key:** `mockserver.propertyFile`
- **Environment variable:** `MOCKSERVER_PROPERTY_FILE`

```properties
# mockserver.properties for the inventory service mock
mockserver.maxExpectations=2000
mockserver.metricsEnabled=true
mockserver.initializationJsonPath=/config/inventory.json
```

A properties file never sets `logLevel`; use another form, or a JSON file.

### In a JSON file

A `propertyFile` whose name ends in `.json` is read as a JSON object of property names without `mockserver.`; lists may
be arrays:

```json
{
  "logLevel": "INFO",
  "maxExpectations": 2000,
  "sslSubjectAlternativeNameDomains": ["localhost", "inventory.test"],
  "enableCORSForAllResponses": true
}
```

```bash nocheck
mock-server run -p 1080 -Dmockserver.propertyFile=/config/mockserver.json
```

`GET /mockserver/configuration` returns every property in this form, so its output saved to a file is a configuration
you can start another server with, apart from its credentials
([below](#credentials-when-you-read-the-configuration-back)).

### While the server runs

`PUT /mockserver/configuration` takes the same JSON and changes the running server at once, however it was started.
It answers `200` with the whole configuration as it now stands:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevel": "DEBUG", "maxLoggedMatchFailures": 10}'
```

- A request is applied whole or not at all: authentication and TLS settings switch over together, and a request with an
  invalid value is answered `400` and changes nothing.

  ```bash status=400
  curl -s -X PUT http://localhost:1080/mockserver/configuration -d '{"maxLogEntries": -5}'
  ```

  ```text
  maxLogEntries must be between 0 and 1000000, got: -5
  ```

-  Some properties are read only at start, such as [`ringBufferSize`](#log-event-ring-buffer-size); a `PUT` does not
  change
  them, and logs a warning saying so. Properties that decide where the server writes files, what it trusts, or who may
  use it are fixed at start for safety, and their entries say so.
- A change applies to the server, not to the files or environment it started from; a restart reads those again.

## See what the server uses

`--print-config` prints every property, its value, and where the value came from (`default`, `system-property`,
`property-file`, `environment-variable`), and a property you changed shows the default it replaced:

```bash nocheck
MOCKSERVER_MAX_EXPECTATIONS=2000 mock-server --print-config | grep maxExpectations
```

```text
  mockserver.maxExpectations = 2000   [environment-variable]   (default: 15000)
  mockserver.maxExpectationsSizeInBytes = 0   [default]
```

On a running server, `GET /mockserver/config` returns the same as JSON, each property with a `default` field when it
was changed, and `?nonDefault=true` keeps only what you changed:

```bash
curl -s 'http://localhost:1080/mockserver/config?nonDefault=true'
```

The MCP tool [`diagnose_config`](mcp-tools.md#diagnose_config) and the dashboard's **Server Info** tab show the same.
A default worked out from memory or from another property shows the value worked out now. Credentials are always shown
as `***REDACTED***`, their defaults too.

**A misspelt name is reported, not applied.** A `mockserver.*` system property or file key, or a `MOCKSERVER_*`
variable,
that is no known property is ignored, and the server warns at start, naming the property you probably meant in the
form you used:

```text
WARN mock_server::server: unrecognised MockServer configuration environment variable [MOCKSERVER_METRICS_ENABLE] - it is not a known configuration property and will be ignored (did you mean MOCKSERVER_METRICS_ENABLED?)
```

`--print-config` ends with the same:

```text
Unrecognised configuration, ignored (names only):
  MOCKSERVER_METRICS_ENABLE   [environment variable]   did you mean MOCKSERVER_METRICS_ENABLED?
```

A name that differs from a property only in case or separators (`mockserver.max_expectations`,
`MOCKSERVER_MAXEXPECTATIONS`) is matched too. Unrecognised names appear at the end of `--print-config`, in
`GET /mockserver/config` with the source `unrecognised`, under `unrecognised` in `diagnose_config` and under
**Unrecognised (ignored)** in Server Info; only the name is shown, never the value, so a mistyped credential is not
revealed. A property read only as a system property, such as
[`jsonSchemaAllowRemoteRefs`](#json-schema-remote-ref-resolution), is reported the same way when it is in the file or
the environment, with its `-D` form.

## Starting points

Three configurations to copy and adjust.

**On a laptop:** small, chatty, open to browser tests.

```properties
mockserver.devMode=true
mockserver.logLevel=DEBUG
mockserver.enableCORSForAPI=true
mockserver.enableCORSForAllResponses=true
```

**In CI**, with several servers on one runner: bounded memory, expectations from a file, a quiet log.

```properties
mockserver.logLevel=WARN
mockserver.maxExpectations=1024
mockserver.maxLogEntries=4096
mockserver.initializationJsonPath=/ci/inventory.json
```

**Shared by a team:** larger limits, metrics, no CORS, and TLS with your own certificates
([TLS configuration](#tls-configuration)).

```properties
mockserver.logLevel=INFO
mockserver.maxExpectations=16384
mockserver.maxLogEntries=65536
mockserver.metricsEnabled=true
mockserver.enableCORSForAPI=false
mockserver.enableCORSForAllResponses=false
```

The settings readers change most:

| Property | Default | Change it to |
| --- | --- | --- |
| [`logLevel`](#log-level) | `INFO` | `DEBUG` while a request will not match; `WARN` in CI |
| [`devMode`](#dev-mode) | `false` | `true` on a laptop: 1,000 expectations and log entries |
| [`maxLogEntries`](#maximum-log-entries-to-hold-in-memory) | memory-based, up to 250,000 | fewer at high request rates or with large bodies |
| [`maxEventLogSizeInBytes`](#maximum-event-log-size-in-bytes) | memory-based | more to keep more history, `0` to bound by count only |
| [`maxExpectations`](#maximum-expectations-to-hold-in-memory) | memory-based, up to 15,000 | fewer on a small host |
| [`maxSocketTimeout`](#maximum-socket-timeout-in-millis) | `20000` | more for slow upstreams (with `maxFutureTimeout` past 90 s) |
| [`initializationJsonPath`](#expectation-initialization-json-file-path) | none | expectations loaded at start |
| [`metricsEnabled`](#enable-metrics) | `false` | `true` for Prometheus metrics |
| [`enableCORSForAllResponses`](#enable-cors-for-all-responses) | `false` | `true` when a browser calls the mocks from another origin |
| [`proxyRemoteHost`](#proxy-remote-host), [`proxyRemotePort`](#proxy-remote-port) | none | forward what no expectation matches to a real service |

## How a value is read

```mermaid
flowchart TD
    accTitle: Where the server takes a property's value from, first match wins
    P["PUT /mockserver/configuration"] --> S["-Dmockserver.name system property"]
    S --> F["properties file key"]
    F --> E["MOCKSERVER_NAME environment variable"]
    E --> D["built-in default"]
```

A property takes the first of these that sets it; a blank value counts as unset:

1. a `PUT /mockserver/configuration` while the server runs;
2. a system property: `-Dmockserver.<name>` on the command line, or a value set in Java code, which the
   [Java launcher](../java-launcher.md) passes on as one;
3. the properties file;
4. the environment variable;
5. the default.

`serverPort`, `proxyRemoteHost`, `proxyRemotePort` and `logLevel` are read by the launcher first, in this order: the
command-line option (`-p`, `--proxy-to`, `-l`), the system property, `MOCKSERVER_<NAME>`, a short variable
(`SERVER_PORT`, `PROXY_REMOTE_HOST`, `PROXY_REMOTE_PORT`, `LOG_LEVEL`), then the properties file. The image sets
`SERVER_PORT=1080`, which a `mockserver.serverPort` in the file overrides.

Files and the environment are read once, at start. Most properties are read again for each request, so a `PUT` takes
effect at once; a few, such as `nioEventLoopThreadCount`, are read only at start.

### Credentials when you read the configuration back

Properties that hold a secret (passwords, tokens, API keys, private keys, cloud keys and connection strings:
`proxyAuthenticationPassword`, `dataPlaneBearerAuthenticationToken`, `clusterFanInPeerAuthToken`, `llmApiKey`,
`blobStoreSecretAccessKey` and the rest) can be written and never read: `GET /mockserver/configuration` leaves them out,
or masks them. Sending a `GET`'s output back with a `PUT` leaves the credentials in place; a configuration saved from it
needs its credentials supplied again on another server.

Five properties come back masked, so the rest of their value can be read and edited:

- **The whole value is the secret:** `llmApiKey`, `prometheusRemoteWriteBearerToken` and
  `prometheusRemoteWriteBasicAuthPassword` read back as `***REDACTED***`. Sending that back changes nothing. To change
  one, send the new secret in its place; an empty string clears it. A value that still contains the mask
  (`sk-***REDACTED***`) is ignored with a warning.
-  **The secret is part of the value:** [`prometheusRemoteWriteHeaders`](#prometheus-remote-write-push-metrics) masks
  each
  credential header, and [`llmBackendsConfig`](#runtime-llm-backend-optional) each credential field (`apiKey`, `token`,
  `secret`, `password` and the like), so the rest stays readable. Send the value back with the masks untouched and edit
  the rest (rename a header, add one, change `X-Scope-OrgID` from `tenant-a` to `tenant-b`): the server puts each secret
  back. To rotate one, replace that whole mask with the new secret. Never paste the real secret back to get around a
  mask. A mask with text attached (`Api-Key=***REDACTED***-new`, `Authorization=Bearer ***REDACTED***`), a header
  renamed
  so its value cannot be found (renaming only its case is fine, unless two names then differ only by case), or a real
  value that itself contains the mask, makes the server apply none of the value, keep what it holds, and log a warning.

`GET /mockserver/config`, `--print-config` and the Server Info tab mask every credential, including the ones
`GET /mockserver/configuration` leaves out: a mask copied from them into a `PUT` is not stored. The server keeps the
credential it holds, logs a warning naming the property, and applies the rest of the request. Set such a property to its
real value, or to an empty value to remove it.

### Defaults that will change

Four defaults are planned to become safer in a future major release:
[`forwardProxyBlockPrivateNetworks`](#block-forwarding-to-private-networks-ssrf-protection) to `true`,
[`localBoundIP`](#local-bound-ip-for-accepting-socket-connection) to `127.0.0.1`,
[`attemptToProxyIfNoMatchingExpectation`](#attempt-to-proxy-request-if-no-matching-expectation) to `false`, and the
limits
[`maxInitialLineLength`](#maximum-http-request-initial-line-length),
[`maxHeaderSize`](#maximum-http-request-header-size)
and [`maxChunkSize`](#maximum-http-request-chunk-size) to `8192`, `16384` and `16384`. While one is unset, the first
server to start logs a warning saying what will change; set it to the value you want, either value for the switches, and
the warning goes.

## From Java code

The Java client's `ConfigurationProperties` (static setters, global to the JVM, stored as system properties) and
`Configuration` (one object per server, passed to `ClientAndServer` and `MockServerClient`, falling back to
`ConfigurationProperties` for what it does not set) both work. With the [Java launcher](../java-launcher.md),
`ClientAndServer` and the JUnit and Spring integrations start this server as a process: it gets the JVM's `mockserver.*`
system properties at that moment, and a `Configuration`'s values as `-Dmockserver.*` options. A `Configuration` value
with no property form, or holding a Java object (a listener, a `Delay`), throws when passed. With `@MockServerTest`,
`mockserver.` properties of the annotation go to that server's `Configuration`, not to the JVM, so parallel tests do not
share them.

```java
ClientAndServer mockServer = ClientAndServer.startClientAndServer(
    Configuration.configuration().maxExpectations(2000).metricsEnabled(true), 1080);
```

The Maven plugin, the Spring Boot starter and `java -jar` of the Java server's jar are not this server's launchers: use
the image or the binary ([Running the server](running.md)).

## Command line

| Command | What it does |
| --- | --- |
| `run` (the default) | starts the server: `-p, --port`, `-l, --log-level`, `--init`, `--openapi`, `--persist`, `--proxy-to`, `--validate-openapi`, `--validate-enforce`, `--watch`, `--dev`, `--proxy-setup`, `--extensions`, `-D<key>=<value>` |
| `ui` | starts it and opens the dashboard in a browser |
| `proxy --to <host[:port]>` | starts it as a forwarding proxy |
| `openapi <spec>` | starts it with expectations from an OpenAPI specification |
| `import <file> -p <port>` | loads expectations from a JSON file into a running server (`-H` for its host) |
| `lint <file>...` | finds expectations that can never match; `--json`, `--strict`; needs no server |
| `demo` | starts it with a few example expectations |
| `version`, `help` | |
| `healthcheck` | the image's health check |
| `migrate` | finds what in a repository relies on a JVM-packaged server and applies the mechanical rewrites |

`mock-server --print-config` prints the [configuration in use](#see-what-the-server-uses). The flags `-serverPort`,
`-proxyRemotePort`, `-proxyRemoteHost` and `-logLevel` are accepted too.

## Settings that are Rust-native

The server is not a JVM, so a few inputs that configure one have a meaning of their own here:

- **JVM options.** `JAVA_TOOL_OPTIONS`, `JAVA_OPTS`, `JVM_OPTIONS`, `MOCKSERVER_JAVA_OPTS`, `_JAVA_OPTIONS` and
  `JDK_JAVA_OPTIONS` are not read, except the heap flags (`-Xmx`, `-XX:MaxHeapSize=`, `-XX:MaxRAM=`,
  `-XX:MaxRAMPercentage=`, `-XX:MinRAMPercentage=`) in `JAVA_TOOL_OPTIONS`, `JDK_JAVA_OPTIONS` and `_JAVA_OPTIONS`,
  which
  size the [memory-based defaults](#memory-usage-configuration). A `-Dmockserver.<key>` inside them is not applied;
  `mock-server migrate` rewrites it to the environment variable. When any of these, or the settings below, are present,
  the server prints one warning at start: `JVM-only settings have no effect in mock-server: [...]`.
- **Thread settings.** [`nioEventLoopThreadCount`](#number-of-event-loop-threads) sets the worker threads;
  [`actionHandlerThreadCount`](#number-of-action-handler-threads) sizes the template pool;
  [`clientNioEventLoopThreadCount`](#number-of-client-event-loop-threads) and
  [`webSocketClientEventLoopThreadCount`](#number-of-client-web-socket-event-loop-threads) do nothing.
  [`useNativeTransport`](#use-native-transport-epoll) keeps one effect.
- **JavaScript templates** need an engine the server does not have, so the `javascript*` settings do nothing.
- **Logging files** (`logback.xml`, `logging.properties`) have no counterpart: levels come from
  [`logLevel`](#log-level) and [`logLevelOverrides`](#log-level-overrides-per-category), and `RUST_LOG` filters the
  console.
- **Class-path locations.** A property that names a class-path resource (a certificate, a key, a JSON file) is looked up
  in the directories and jars of `MOCK_SERVER_CLASS_PATH`, which the Java launcher sets to the test JVM's class path,
  then
  on the file system. The bundled resources, such as the default CA, are built into the binary. The container image sets
  it to `/mockserver.jar:/libs/*:/extensions/*`, so resources of the jars mounted in `/libs` or `/extensions` are found
  (not plain files there); a value of your own replaces that list.

### Plugins

Class callbacks, initializer classes and the like come from callback plugins ([callback
plugins](../callback-plugins.md)), listed like a class path. The image sets `/libs:/extensions`.

- **Type** list of files and directories, **default** empty; `/libs:/extensions` in the image
- **System property and properties-file key:** `mockserver.callbackPlugins`
- **Environment variable:** `MOCKSERVER_CALLBACK_PLUGINS`

### Cloud blob store modules

The cloud stores of [`blobStoreType`](#blob-store-type) are built in, and become available when listed here, as a
store's module would be on a class path.

- **Type** list of `s3`, `gcs`, `azure`, **default** empty
- **System property and properties-file key:** `mockserver.blobStoreModules`
- **Environment variable:** `MOCKSERVER_BLOB_STORE_MODULES`

### Reported version

The version the server reports to clients: in the `version` response header, in the `PUT /mockserver/status` answer,
in the metrics' build information and in the MCP server information. The Java client compares its own major and minor
version with it and refuses a server that differs, so a suite pinned to an older Java client, 5.15.0 for example, sets
this to the client's version and runs against this image unchanged ([Client compatibility](client-compatibility.md)).
Only the version that is reported changes; the server serves the same API. A value that is not two to four dot-separated
numbers, with an optional `-qualifier`, is ignored. It is read at start and cannot be changed with
`PUT /mockserver/configuration`.

- **Type** version, such as `5.15.0`, **default** the image's version, `9.4.1`
- **System property and properties-file key:** `mockserver.reportedVersion`
- **Environment variable:** `MOCKSERVER_REPORTED_VERSION`

## Logging and metrics configuration

What the server prints, what it keeps in its event log, and what it counts.

| Property | Default | In short |
| --- | --- | --- |
| [`logLevel`](#log-level) | `INFO` | the lowest level the server records and prints |
| [`disableSystemOut`](#disable-logging-to-system-out) | `false` | stop printing to stdout; the event log still records |
| [`disableLogging`](#disable-all-logging) | `false` | stop printing anything; the event log still records |
| [`compactLogFormat`](#compact-log-format) | `false` | one line per request on stdout |
| [`logLevelOverrides`](#log-level-overrides-per-category) | empty | a level per category or per event type |
| [`detailedMatchFailures`](#detailed-match-failures) | `true` | say which field kept a request from matching |
| [`maxLoggedMatchFailures`](#max-logged-match-failures) | `50` | how many "did not match" events one request writes |
| [`detailedVerificationFailures`](#detailed-verification-failures) | `true` | a diff and a summary in a failed verification |
| [`failVerificationOnEvictedLog`](#fail-verification-when-event-log-has-evicted-entries) | `true` | fail an upper-bound verification over an incomplete log |
| [`metricsEnabled`](#enable-metrics) | `false` | serve Prometheus metrics |

### Log level

The lowest level of event the server records in its event log and prints, unless printing is
[turned off](#disable-logging-to-system-out). `TRACE` records the most, `OFF` nothing. The level can be changed while
the server runs.

- **Type** string, **default** `INFO`
- **System property and properties-file key:** `mockserver.logLevel`
- **Environment variable:** `MOCKSERVER_LOG_LEVEL`

The values are `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR` and `OFF`; the `java.util.logging` names `FINEST`, `FINE`,
`WARNING` and `SEVERE` are read as `TRACE`, `DEBUG`, `WARN` and `ERROR`. On the command line, `-l DEBUG` (or
`--log-level DEBUG`) sets it too. A properties file never supplies it; a JSON configuration file can.

```bash
curl -s -X PUT http://localhost:1080/mockserver/configuration -d '{"logLevel": "DEBUG"}'
```

### Disable logging to system out

Stops the server printing log lines on stdout. Errors at start still go to stderr. The event log is untouched:
verifications, `PUT /mockserver/retrieve?type=LOGS` and the dashboard see every event, and no memory is saved. Use it
to keep a CI console quiet.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.disableSystemOut`
- **Environment variable:** `MOCKSERVER_DISABLE_SYSTEM_OUT`

### Disable all logging

Stops every log line the server would print. As with [`disableSystemOut`](#disable-logging-to-system-out), the event
log still records received requests and responses, so verification, log retrieval and the dashboard keep working and
memory use does not change. To use less memory, lower [`maxLogEntries`](#maximum-log-entries-to-hold-in-memory) or
[`maxEventLogSizeInBytes`](#maximum-event-log-size-in-bytes), or raise the log level.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.disableLogging`
- **Environment variable:** `MOCKSERVER_DISABLE_LOGGING`

### Compact log format

Prints one line per event on stdout, with the method, path, status and expectation id, in place of the request and
response as indented JSON. The event log, verification, log retrieval and the dashboard keep the full detail.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.compactLogFormat`
- **Environment variable:** `MOCKSERVER_COMPACT_LOG_FORMAT`

A request answered by the expectation `inventory-42`, as the default format prints it (the request's headers cut
short here):

```text
INFO mock_server::request_lifecycle: port=1080 returning response:

  {
    "statusCode" : 200,
    "body" : "{\"sku\":\"42\",\"inStock\":7}"
  }

 for request:

  {
    "method" : "GET",
    "path" : "/inventory/42",
    "headers" : { ... }
  }

 for action:

  {
    "statusCode" : 200,
    "body" : "{\"sku\":\"42\",\"inStock\":7}"
  }

 from expectation:

  inventory-42
```

and in the compact format:

```text
INFO mock_server::request_lifecycle: port=1080 received request: GET /inventory/42
INFO mock_server::matching: port=1080 request: GET /inventory/42 matched expectation: inventory-42
INFO mock_server::request_lifecycle: port=1080 returning response: 200 for request: GET /inventory/42 for action: 200 from expectation: inventory-42
```

Combined with [`logLevelOverrides`](#log-level-overrides-per-category), it gives a short console: for example
`-Dmockserver.compactLogFormat=true -Dmockserver.logLevelOverrides='{"SERVER":"WARN"}'` also hides the start and stop
lines.

### Log level overrides (per-category)

A JSON object that sets a level for a category of events, or for one event type, over the global
[`logLevel`](#log-level). An event type's level wins over its category's, and a category's over the global level.

- **Type** JSON object, **default** empty: the global `logLevel` applies to every event
- **System property and properties-file key:** `mockserver.logLevelOverrides`
- **Environment variable:** `MOCKSERVER_LOG_LEVEL_OVERRIDES`

| Category | Event types in it |
| --- | --- |
| `MATCHING` | `EXPECTATION_MATCHED`, `EXPECTATION_NOT_MATCHED`, `NO_MATCH_RESPONSE` |
| `REQUEST_LIFECYCLE` | `RECEIVED_REQUEST`, `FORWARDED_REQUEST`, `EXPECTATION_RESPONSE`, `TEMPLATE_GENERATED` |
| `EXPECTATION_MANAGEMENT` | `CREATED_EXPECTATION`, `UPDATED_EXPECTATION`, `REMOVED_EXPECTATION`, `CLEARED` |
| `VERIFICATION` | `VERIFICATION`, `VERIFICATION_FAILED`, `VERIFICATION_PASSED`, `RETRIEVED` |
| `SERVER` | `SERVER_CONFIGURATION`, `AUTHENTICATION_FAILED`, `OPENAPI_RESPONSE_VALIDATION_FAILED` |
| `GENERAL` | `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR`, `EXCEPTION` |

An override can only hide events: an event below the global level is never produced, so with `logLevel=WARN` the
override `{"EXPECTATION_MATCHED":"INFO"}` shows nothing more. Lower the global level first, then raise the noisy
categories. Overrides apply to stdout and the dashboard; the event log that verification reads keeps every event.

To keep the matches on the console and hide the "did not match" events:

```bash
curl -s -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevelOverrides": {"MATCHING": "WARN", "EXPECTATION_MATCHED": "INFO"}}'
```

As an environment variable, `MOCKSERVER_LOG_LEVEL_OVERRIDES='{"MATCHING":"WARN","EXPECTATION_MANAGEMENT":"WARN"}'`
hides matching and expectation management events. A value that is not valid JSON, given as a system property or an
environment variable, is ignored.

### Detailed match failures

When a request is compared with an expectation it does not match, the event the server logs names each field that
differed and why. [Troubleshooting matching](troubleshooting-matching.md) shows how to read it. Turn it off for shorter
events.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.detailedMatchFailures`
- **Environment variable:** `MOCKSERVER_DETAILED_MATCH_FAILURES`

### Max logged match failures

At `INFO`, a request writes a "request didn't match expectation" event for each expectation it is compared with and
does not match, up to this many. With a thousand expectations and no limit, every unmatched request would write a
thousand events, crowding out the received requests that verifications count.

- **Type** integer, **default** `50`
- **System property and properties-file key:** `mockserver.maxLoggedMatchFailures`
- **Environment variable:** `MOCKSERVER_MAX_LOGGED_MATCH_FAILURES`

- The events are written in the order expectations are compared; once 64 or more are stored, the ones whose method and
  path can match come first. An OpenAPI expectation writes one event per operation.
- Every expectation is still compared: which one answers, the closest-match event and the closest-match header do
  not change. For a request that matched nothing, the closest-match event ends with how many events were left out,
  such as `990 further did-not-match entries were not logged (maxLoggedMatchFailures)`.
- A negative value (`-1`) writes them all; set it when a test or tool counts one event per expectation. `0` writes
  none.
- The MCP and dashboard tools that explain a mismatch work their answer out again when asked, so this limit does not
  change them; the dashboard's log lists only the events written.

### Detailed verification failures

A failed verification's message shows how each recorded request differed from the expected one, field by field, and
ends with a `verification summary:` block: how many matching requests were expected and found, the three recorded
requests that came closest (with every field that differed), and how many requests arrived after the verification
began, which tells you whether a verification with a `timeout` saw any traffic. A response verification's block
covers responses; a sequence's names the step that failed and the requests closest to it. The block is added after the
rest of the message, so code that reads the message's start is not affected.

Turn it off for short messages.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.detailedVerificationFailures`
- **Environment variable:** `MOCKSERVER_DETAILED_VERIFICATION_FAILURES`

### Fail verification when event log has evicted entries

The event log is bounded (by [`maxLogEntries`](#maximum-log-entries-to-hold-in-memory) and
[`maxEventLogSizeInBytes`](#maximum-event-log-size-in-bytes)), drops its oldest entries when full, and on a very busy
server may drop events before it records them. Once entries are gone, a verification that a request was **not** made,
or not made more than *n* times, can no longer tell "never sent" from "sent, then forgotten".

With this on, a verification with an upper bound fails when the log has lost entries since it was last reset, and its
message says what was lost, how many entries, and the fix. The dashboard shows the same on the `VERIFICATION_FAILED`
entry. A lost entry can only make a count too low, so a verification with only a lower bound is never affected.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.failVerificationOnEvictedLog`
- **Environment variable:** `MOCKSERVER_FAIL_VERIFICATION_ON_EVICTED_LOG`

| Verification | Fails over a lossy log | Why |
| --- | --- | --- |
| `never()` | yes | at most 0 |
| `atMost(n)` | yes | at most *n* |
| `exactly(n)` | yes | at most *n* |
| `once()` | yes | exactly one: a lost second call would go unseen |
| `between(a, b)` | yes | at most *b* |
| `atLeast(n)` | no | no upper bound |
| `verify(request)` with no count | no | at least one |

The message names only the causes that occurred since the last reset:

| The message says | What happened | What to do |
| --- | --- | --- |
| **DROPPED** … because the ring buffer was full | Events arrived faster than the log could record them | Set the log level to `WARN` or `ERROR`, or lower [`maxLoggedMatchFailures`](#max-logged-match-failures) (to `10`, say). A larger [`ringBufferSize`](#log-event-ring-buffer-size) absorbs only short bursts. |
| **DROPPED** … exceeded the in-flight byte budget | Bodies waiting to be logged went over their memory budget | Set the log level to `WARN` or `ERROR`, or raise [`maxEventLogSizeInBytes`](#maximum-event-log-size-in-bytes) above the figure in the message. `maxLoggedBodyBytes` does not help. |
| **EVICTED** … maximum number of entries | The log reached `maxLogEntries` | Raise [`maxLogEntries`](#maximum-log-entries-to-hold-in-memory), raise the log level, or lower `maxLoggedMatchFailures`: at `INFO` a request logs two entries plus one per expectation it did not match (50 at most by default). |
| **EVICTED** … maximum size in bytes | The log reached `maxEventLogSizeInBytes` | Raise `maxEventLogSizeInBytes`, or set [`maxLoggedBodyBytes`](#maximum-logged-body-bytes-per-entry) to make each entry smaller. |

Resetting the server, or clearing the whole log, between tests also clears this state; clearing only the entries of one
request does not. Set it to `false` and such verifications may pass over an incomplete log.

### ClientAndServer launches UI when log level DEBUG

Read by the Java client's `ClientAndServer`, the [Java launcher](../java-launcher.md)'s too: with the log level at
`DEBUG`, it opens the dashboard in the default browser when it starts.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.launchUIForLogLevelDebug`
- **Environment variable:** `MOCKSERVER_LAUNCH_UI_FOR_LOG_LEVEL_DEBUG`

### Enable metrics

Counts what the server does and serves the counters in Prometheus text format at `GET /mockserver/metrics`, with the
standard process series (`process_cpu_seconds_total`, `process_resident_memory_bytes`, `process_open_fds` and the
rest). [Observability](observability.md) lists the series.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.metricsEnabled`
- **Environment variable:** `MOCKSERVER_METRICS_ENABLED`

```bash
curl -s -X PUT http://localhost:1080/mockserver/configuration -d '{"metricsEnabled": true}'
```

### Slow request threshold

A forwarded request whose round trip takes longer than this many milliseconds logs a `WARN` entry and, with
[metrics](#enable-metrics) on, adds one to `mock_server_slow_requests_total`. `0` turns the check off.
[Network latency](network-latency.md) shows it in use.

- **Type** integer (milliseconds), **default** `0` (off)
- **System property and properties-file key:** `mockserver.slowRequestThresholdMillis`
- **Environment variable:** `MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS`

### Per-Method request duration histogram labels

Adds the histogram `mock_server_request_duration_by_method_seconds`, labelled with the HTTP method, for latency
percentiles per method. Its labels are only the standard methods, so its size is bounded. Needs
[`metricsEnabled`](#enable-metrics); [Network latency](network-latency.md) has example queries.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.metricsRequestDurationRouteLabels`
- **Environment variable:** `MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS`

### Custom log event listener

A log event listener is a Java object (`Configuration.logEventListener(...)`,
`ClientAndServer.setLogEventListener(...)`)
and has no property form. The server runs outside the test's JVM, so with the [Java launcher](../java-launcher.md)
the first throws when the server starts and the second throws `UnsupportedOperationException`. Read events with
`PUT /mockserver/retrieve?type=LOGS` instead:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS'
```

## Developer mode

### Dev mode

Sizes the server for a laptop or a test suite: [`maxLogEntries`](#maximum-log-entries-to-hold-in-memory) and
[`maxExpectations`](#maximum-expectations-to-hold-in-memory) default to `1000` each in place of their memory-based
defaults. A value you set for either one, by any means, still wins. While dev mode is in effect the server logs one
`INFO` line with the sizes it uses and how to change them.

- **Type** boolean, **default** `false`; the Java client's JUnit 4 rule and JUnit 5 extension set it to `true`
- **System property and properties-file key:** `mockserver.devMode`
- **Environment variable:** `MOCKSERVER_DEV_MODE`

`mock-server run --dev` sets it on the command line.

The JUnit 4 rule (`MockServerRule`) and the JUnit 5 extension (`MockServerExtension`) turn it on, because a suite that
starts many short-lived servers gains most from the small footprint (about 117 MB down to about 52 MB over 32
servers). Its cost is the 1000-entry log: a test that records more than 1000 entries against one server loses the
oldest, and a `verify` that needs them stops matching. Raise `maxLogEntries` and `maxExpectations`, or set
`devMode=false`. The Spring integration and a `ClientAndServer` you construct do not turn it on. The setting is global
to the test JVM: once a JUnit rule or extension has run in a fork, a `ClientAndServer` started later in that fork
gets the small sizes too, unless it sets its own.

## Memory usage configuration

The server keeps its expectations and its event log in memory, each bounded by a count and, optionally, by bytes.
Several defaults are sized from memory: from the heap a JVM would be given under the same limit, which is 45% of the
container's memory limit, or of the machine's memory when there is none, with `-Xmx` and the other heap flags in
`JAVA_TOOL_OPTIONS`, `JDK_JAVA_OPTIONS` or `_JAVA_OPTIONS` applied. That figure is only an input to the defaults: the
server has no heap and no garbage collector, and frees an entry's memory when the entry is evicted. Its resident
memory grows by about 4.6 KiB per retained log entry with small bodies ([Operations](operations.md#memory)).
[Sizing the memory](#memory-tuning-guide) puts these settings together.

### Maximum expectations to hold in memory

The most expectations the server holds. Once it is full, adding one drops the oldest expectation of the lowest
priority.

-  **Type** integer, **default** memory-based: the assumed heap in KB divided by 10, at most `15000`; `1000` when no
  memory limit can be read
- **System property and properties-file key:** `mockserver.maxExpectations`
- **Environment variable:** `MOCKSERVER_MAX_EXPECTATIONS`

The default is worked out once, at start, from the assumed heap (above), not from memory in use: a 256 MB heap gives
about 15,000. An expectation with a large body takes more memory than a small one; lower the count when they are large.

### Maximum expectations size in bytes

A byte budget for the expectations, on top of the count: once their estimated size passes it, the oldest
expectations of the lowest priority are dropped until they fit. It catches what a count cannot, such as a few
expectations with 10 MB bodies; a JSON request matcher is the heaviest case, as its parsed tree is many times the size
of its text. The first eviction it causes is logged once per server.

- **Type** integer (bytes), **default** `0` (off)
- **System property and properties-file key:** `mockserver.maxExpectationsSizeInBytes`
- **Environment variable:** `MOCKSERVER_MAX_EXPECTATIONS_SIZE_IN_BYTES`

It is off by default because dropping an expectation removes a mock you set up. Turn it on when you register many large
expectations; about an eighth of the assumed heap leaves room for the log, network buffers and the rest. Whichever of
the two limits is reached first evicts.

### Maximum log entries to hold in memory

The most entries the event log keeps: received requests, responses, match results and every other event. When it is
full, each new entry drops the oldest. A request at `INFO` makes two or three entries that are kept whatever the log
level, plus one for each expectation it did not match (see [`maxLoggedMatchFailures`](#max-logged-match-failures)).

-  **Type** integer, **default** memory-based: the assumed heap in KB divided by 8, at most `250000`; `1000` when no
  memory limit can be read
- **System property and properties-file key:** `mockserver.maxLogEntries`
- **Environment variable:** `MOCKSERVER_MAX_LOG_ENTRIES`

With a 256 MB heap the default is about 30,000 entries, which covers 10,000 to 15,000 requests. Lower it for high
request rates or large bodies. Any value works; it is not rounded. It sets how much history is kept, not the size of
the [ring buffer](#log-event-ring-buffer-size) events pass through on their way in.

### Log event ring buffer size

The number of slots in the buffer that carries events from the request threads to the one thread that writes the
event log. It only has to absorb bursts, so it can be much smaller than the log. It is read at start.

- **Type** integer, **default** `16384`, or `maxLogEntries` when that is smaller, rounded up to a power of two
- **System property and properties-file key:** `mockserver.ringBufferSize`
- **Environment variable:** `MOCKSERVER_RING_BUFFER_SIZE`

A larger buffer rides out a short burst. It does not help when events arrive faster than the writing thread can keep
up, which happens at `INFO` on a busy server: by our own load tests, from about 8,000 to 10,000 requests a second on six
cores with four expectations (the request matching the last one, about six entries per request), and at roughly half
that rate with ten. Run at `WARN` or `ERROR`, or keep `INFO` and lower
[`maxLoggedMatchFailures`](#max-logged-match-failures) (to `10`, say).

When the buffer is full, events are dropped. The first drop after each reset logs one `WARN` line (`Log event ring
buffer full — dropping log events…`) naming both remedies, unless logging or stdout is off. With
[metrics](#enable-metrics) on, `mock_server_dropped_log_events{reason="ring_full"}` counts the drops and the dashboard
shows a banner saying what to change. A smaller buffer saves a little memory on a server that keeps a long history but
receives requests slowly.

### Maximum event log size in bytes

A byte budget for the event log, on top of [`maxLogEntries`](#maximum-log-entries-to-hold-in-memory): a count cannot
see that one body is 10 MB and another 10 bytes, so a few thousand large bodies (an LLM's tool schemas and growing
conversation, accumulated event streams) could fill the memory while the count stays low. Once the kept entries pass
the budget, the oldest are evicted until they fit. Whichever bound is reached first evicts.

-  **Type** integer (bytes), **default** memory-based: a twentieth of the assumed heap less 20 MiB at `INFO`, `WARN`,
  `ERROR` and `OFF`, a twelfth at `DEBUG` and `TRACE`; `0` turns the budget off
- **System property and properties-file key:** `mockserver.maxEventLogSizeInBytes`
- **Environment variable:** `MOCKSERVER_MAX_EVENT_LOG_SIZE_IN_BYTES`

- **What it counts:** each entry's body and header bytes and a fixed overhead per entry, not the rendered message. An
  entry weighs the same when it is evicted as when it was added.
- **On a 1 GiB heap** the default is about 50 MiB at `INFO` and `WARN` and 84 MiB at `DEBUG`; on 2 GiB, about 101 MiB
  and 169 MiB. It is fixed for the server's life; changing the log level changes it with the waiting cap below.
- **Entries still waiting to be logged** have their own cap, the larger of this budget and a seventh of the assumed
  heap (a twelfth at `DEBUG` and `TRACE`), so that a small budget does not drop events during a burst. Raising the
  budget above that cap raises the cap with it; `0` removes both. A budget below the default bounds only the kept
  entries: to bound the waiting ones too, lower [`ringBufferSize`](#log-event-ring-buffer-size). With the defaults the
  whole log, kept and waiting, stays at about a quarter of the assumed heap at any log level, even under overload.
- **When the waiting cap is reached**, new entries are dropped rather than the memory exhausted;
  `mock_server_dropped_log_events{reason="in_flight_bytes"}` counts them.
- **Eviction is announced:** the first eviction logs one `WARN` naming the bound that was hit, its value, and how to
  keep more. With [`failVerificationOnEvictedLog`](#fail-verification-when-event-log-has-evicted-entries) on, an
  upper-bound verification then fails rather than pass over the missing entries.

[Proxying LLM and large-body traffic](#proxying-llm--large-body-traffic-without-oom) pairs it with disk capture.

### Maximum logged body bytes per entry

Cuts each request and response body kept in the event log to this many bytes, and adds the header
`x-mockserver-body-truncated: <original length>` to the kept copy, so a reader sees it was cut and from what size. `0`
keeps bodies whole.

- **Type** integer (bytes), **default** `0` (no limit)
- **System property and properties-file key:** `mockserver.maxLoggedBodyBytes`
- **Environment variable:** `MOCKSERVER_MAX_LOGGED_BODY_BYTES`

- Log messages, on the console and retrieved as text, quote the cut copy and show its body as base64, since a cut body
  is kept as bytes. The bodies of an expectation an entry names or quotes (the closest match, a removed expectation)
  are cut the same way, and so is a long explanation of a mismatch, which ends with how many characters were left out.
  The stored expectations are not changed.
- For binary (non-HTTP) messages the server proxies or mocks, each entry shows the hex of the first bytes up to the
  limit and the full length: `...(70000 bytes, only the first 4096 logged, maxLoggedBodyBytes)`. A binary proxy
  listener still receives every byte.
- [Disk capture](#persist-recorded-requests-to-disk-ndjson) writes the whole body before it is cut.
- **A verification on body content fails** against a cut entry: it answers `406` where the whole body would give `202`.
  A verification on the path, method or headers is not affected.

Streamed responses have their own cap, [`maxStreamingCaptureBytes`](#maximum-streaming-response-body-capture).

### Maximum WebSockets for object callback expectations

The most WebSocket callback clients (a client library answering requests for an expectation over a WebSocket) the
server keeps registered. When full, registering one drops the oldest.

- **Type** integer, **default** `1500`
- **System property and properties-file key:** `mockserver.maxWebSocketExpectations`
- **Environment variable:** `MOCKSERVER_MAX_WEB_SOCKET_EXPECTATIONS`

### Maximum recorded frames per proxied WebSocket

When the server relays a WebSocket upgrade to a real server (no WebSocket expectation matched), it records the frames
each way (text, binary, ping, pong, close) and writes them to the event log when the connection closes, so recorded
requests and the dashboard show the conversation. Past this many frames on one connection, frames are still relayed but
not recorded. `0` records no frames; the upgrade itself is still recorded.

- **Type** integer, **default** `1000`
- **System property and properties-file key:** `mockserver.webSocketProxyMaxRecordedFrames`
- **Environment variable:** `MOCKSERVER_WEB_SOCKET_PROXY_MAX_RECORDED_FRAMES`

### Proxied WebSocket idle timeout

Closes a relayed WebSocket once neither side has sent anything for this many seconds, to clear abandoned or half-open
relays. `0` keeps idle relays open, leaving them to TCP keep-alive, which suits connections that wait a long time for
pushed events.

- **Type** integer (seconds), **default** `0` (never)
- **System property and properties-file key:** `mockserver.webSocketProxyIdleTimeoutSeconds`
- **Environment variable:** `MOCKSERVER_WEB_SOCKET_PROXY_IDLE_TIMEOUT_SECONDS`

### Output JVM memory usage

Writes memory figures to a CSV file, `memoryUsage_<yyyy-MM-dd>.csv`, after every 50th change to the expectations or the
event log. Its columns are `mockServerPort`, `eventLogSize`, `maxLogEntries`, `expectationsSize`, `maxExpectations`,
then the process's `residentMemoryBytes`, `virtualMemoryBytes` and `maxResidentMemoryBytes`.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.outputMemoryUsageCsv`
- **Environment variable:** `MOCKSERVER_OUTPUT_MEMORY_USAGE_CSV`

### Directory for outputting JVM memory usage

Where [`outputMemoryUsageCsv`](#output-jvm-memory-usage) writes its files. Set it before the server starts: a
`PUT /mockserver/configuration` with another value is ignored and logs a warning, so a caller of the API cannot choose
where the server writes.

- **Type** string (directory), **default** `.`
- **System property and properties-file key:** `mockserver.memoryUsageCsvDirectory`
- **Environment variable:** `MOCKSERVER_MEMORY_USAGE_CSV_DIRECTORY`

## Memory tuning guide

The server's memory is mostly its event log and its expectations; four settings bound them.

| Setting | Bounds | Turn it when |
| --- | --- | --- |
| [`maxLogEntries`](#maximum-log-entries-to-hold-in-memory) | entries in the event log | the request rate is high: at thousands of requests a second the default holds only seconds of history anyway |
| [`maxEventLogSizeInBytes`](#maximum-event-log-size-in-bytes) | body bytes in the event log | bodies are large |
| [`maxExpectations`](#maximum-expectations-to-hold-in-memory) | expectations | expectations carry large bodies |
| [`logLevel`](#log-level) `WARN` | the "did not match" entries, and the work of writing them | many expectations are stored |

Values to start from, for the heap the defaults assume (45% of the container's limit), with bodies of 1 to 5 KB:

| Assumed heap | `maxExpectations` | `maxLogEntries` | Requests kept, about |
| --- | --- | --- | --- |
| 256 MB | 1,000 | 5,000 | 1,500 to 2,500 |
| 512 MB | 2,000 | 15,000 | 5,000 to 7,500 |
| 1 GB | 5,000 | 40,000 | 13,000 to 20,000 |

```bash nocheck
docker run -d --rm -p 1080:1080 --memory=512m \
  -e MOCKSERVER_MAX_EXPECTATIONS=1000 \
  -e MOCKSERVER_MAX_LOG_ENTRIES=5000 \
  quay.io/oxidestack/mock-server:9.4.1
```

### What the log level changes

The entries a verification reads, the received requests and the responses, are kept at every level, so changing the
level never breaks a verification. Below `INFO`, the server neither builds nor keeps the "matched" and "did not
match because…" entries for each expectation it compares, which is the largest cost on the matching path when many
expectations are stored: `WARN` means fewer entries per request, less work per request, and a writing thread that
keeps up (from `DEBUG` or `TRACE` it also widens the cap on waiting entries by about 70%). It does not shrink large
bodies, which are on the entries that are always kept: the byte budget bounds those. The kept history's default byte
budget is the same at `INFO` and `WARN` and larger at `DEBUG` and `TRACE`, so coming down from those, raise
`maxEventLogSizeInBytes` if it is what evicts.

[`disableLogging`](#disable-all-logging) and [`disableSystemOut`](#disable-logging-to-system-out) only stop printing;
they
do not save memory or time.

### Settings for common workloads

For a high request rate, at any body size:

```bash nocheck
docker run -d --rm -p 1080:1080 -e MOCKSERVER_MAX_LOG_ENTRIES=5000 quay.io/oxidestack/mock-server:9.4.1
```

For responses over about 100 KB:

```bash nocheck
docker run -d --rm -p 1080:1080 --memory=1g \
  -e MOCKSERVER_MAX_LOG_ENTRIES=1000 -e MOCKSERVER_MAX_EXPECTATIONS=100 \
  quay.io/oxidestack/mock-server:9.4.1
```

For the most throughput in the least memory, verifying only the latest requests:

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_MAX_LOG_ENTRIES=100 -e MOCKSERVER_LOG_LEVEL=WARN \
  quay.io/oxidestack/mock-server:9.4.1
```

With many regular-expression matchers on trusted patterns and input, `-e MOCKSERVER_REGEX_MATCHING_TIMEOUT_MILLIS=0`
also runs each regex inline, without its guard against runaway backtracking ([Regex matching
timeout](#regex-matching-timeout)). The same settings work in Docker Compose (`environment:`) and for the binary
(`MOCKSERVER_MAX_LOG_ENTRIES=5000 mock-server run -p 1080`).

### Size the container

Always give the container a memory limit (`--memory=1g`, or `resources.limits.memory` in Kubernetes): without one, the
memory-based defaults are sized from the whole host and the server may keep more than the container should hold.
Under representative load, watch the resident memory, or turn on [`outputMemoryUsageCsv`](#output-jvm-memory-usage),
and set `maxLogEntries` to what the limit allows.

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_OUTPUT_MEMORY_USAGE_CSV=true -e MOCKSERVER_MEMORY_USAGE_CSV_DIRECTORY=/config \
  -v "$(pwd)":/config quay.io/oxidestack/mock-server:9.4.1
```

A container that goes over its limit is killed by the kernel from outside, with nothing in the server's log: it exits
with `137`, and `docker inspect --format '{{json .State}}' <container>` shows `"OOMKilled": true`. Give it a larger
limit or a lower `maxLogEntries` (and a lower `maxEventLogSizeInBytes` with large bodies).

`-Xmx` in `JAVA_TOOL_OPTIONS` (for example `-e JAVA_TOOL_OPTIONS="-Xmx512m"`) changes the heap the defaults are sized
from; it does not limit the server's memory.

### Buffers for bodies in flight

Bodies on their way through the server are held in buffers limited to a quarter of the assumed heap, and at least
64 MiB: 64 MiB in a 512 MiB container, 115 MiB in a 1 GiB one.

- A large response to a slow client costs little: the server sends it a slice at a time, as the client reads.
- A forwarded or proxied response is held whole while the server collects it, and so is a request body while it
  arrives; several large ones at once can reach the limit. So is a response through a `CONNECT` or SOCKS tunnel.

At the limit, the connection that next needs a buffer is closed, which may not be the one holding the memory, and the
server serves everything else. A client whose request was being forwarded gets `502`; a client whose own connection was
closed sees it drop. The log says `direct memory limit (io.netty.maxDirectMemory) reached`. To raise the limit, set
`-XX:MaxDirectMemorySize` or `-Dio.netty.maxDirectMemory=<bytes>` in `JAVA_TOOL_OPTIONS`, for example
`-e JAVA_TOOL_OPTIONS="-XX:MaxDirectMemorySize=256m"`.

### When the server slows down under load

A server that gets slower and slower under sustained load is most often spending its time on the event log: it
records every request and response whatever the log level, because verification, recorded requests and the dashboard
read them, and a full log evicts and replaces entries continuously. The request rate drives this more than body size:
even a tiny response's entry is mostly the request's headers and the match context. Lower `maxLogEntries` first, then
apply the rest of the table above.

Connections refused or failing to open are a different problem. `Too many open files` means the process has no file
descriptors left: raise `ulimit -n` or the container's `nofile` limit. `Can't assign requested address` (a
`BindException`) means the client machine ran out of source ports. [Performance](performance.md) covers both. The
server's measured throughput, latency and memory are on the
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page.

### Proxying LLM / large-body traffic without OOM

When the server proxies traffic with large bodies, such as an LLM's tool schemas and growing conversations, bound the
event log by bytes and keep the full record on disk:

```bash nocheck
MOCKSERVER_MAX_LOG_ENTRIES=5000 \
MOCKSERVER_MAX_EVENT_LOG_SIZE_IN_BYTES=268435456 \
MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK=true \
MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH=recordedRequests.ndjson \
  mock-server run -p 1080
```

- Every exchange is appended in full to `recordedRequests.ndjson` as it completes, in small batches once the log has
  caught up; an entry evicted from memory stays on disk, and a hard kill loses at most the last few KB.
- The event log, and so the dashboard, keeps the latest 256 MB of bodies and at most 5,000 entries. For a 4 GB
  container, 256 MB is a good start for the budget.
- [`maxLoggedBodyBytes`](#maximum-logged-body-bytes-per-entry) can shorten the bodies kept in memory without touching
  the file; it breaks verification on body content.
- The file holds whole requests and responses, credentials included: turn on
  [`redactSecretsInLog`](#redact-secrets-in-event-log-and-dashboard), which masks the file as it masks the dashboard,
  keep the file on a protected volume, and delete it when done.

## Scalability configuration

Threads, connections and the limits that keep a busy server answering.

### Use native transport (Epoll)

The server always uses the platform's native poller (epoll on Linux, kqueue on macOS). This setting keeps one effect:
`false` stops the [response write stall timeout](#response-write-stall-timeout) on Linux from counting the kernel's
record of bytes sent as the client reading. It is read at start, and a `false` is named in the start-up warning
`JVM-only settings have no effect in mock-server: [...]`.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.useNativeTransport`
- **Environment variable:** `MOCKSERVER_USE_NATIVE_TRANSPORT`

### TCP accept queue depth (SO_BACKLOG)

How many connections the kernel may hold, handshake done, until the server accepts them. It matters when many clients
connect at once: a load test ramping up, a pool refilling, a fleet of containers starting together. Traffic on open
keep-alive connections never touches it.

- **Type** integer, **default** `1024`
- **System property and properties-file key:** `mockserver.soBacklog`
- **Environment variable:** `MOCKSERVER_SO_BACKLOG`

A full queue does not refuse a connection: the kernel drops the handshake and the client retries after its first
timeout, about a second on Linux. The sign is a median latency that jumps to around a second **with no errors**. When
you see it, raise this first, together with the operating system's cap, which silently lowers the value you set:

- Linux: `sysctl -w net.core.somaxconn=16384` (often 4096 by default)
- Docker: `docker run --sysctl net.core.somaxconn=16384 ...`; a container has its own value, so the host's is not enough
- macOS: `sysctl -w kern.ipc.somaxconn=16384`

Raise it when you have measured drops at the queue, not as a habit: the default is back-pressure, and a deeper queue
admits connections the server may not be able to serve, so a slow server becomes a stuck one.

### Idle connection timeout

Closes a client connection that has been idle this many milliseconds. An open connection costs memory even when
quiet, about 4 KB of kernel socket memory plus the server's own state, so clients that open keep-alive connections and
never close them can slowly fill a container. `0` never closes them. A change applies to connections accepted after it.

- **Type** integer (milliseconds), **default** `300000` (5 minutes)
- **System property and properties-file key:** `mockserver.inboundConnectionIdleTimeoutMillis`
- **Environment variable:** `MOCKSERVER_INBOUND_CONNECTION_IDLE_TIMEOUT_MILLIS`

Idle means nothing read or written for the whole timeout and nothing in progress. The timeout never closes a
connection that is:

- waiting for a response: a delay, a slow forward, a request held at a breakpoint;
- streaming a response (server-sent events, chunked or gRPC streaming), however long the gaps;
- carrying an open HTTP/2 stream;
- a WebSocket, or a raw (non-HTTP) proxied connection.

A `CONNECT` or SOCKS tunnel is closed, with the server's own internal connection for it, once nothing has passed
through it for the timeout and no request sent through it awaits its response; one with an upload in progress, a delayed
or streamed response or an open HTTP/2 stream stays open.

Some connections count as idle although an expectation answered on them:

- **An `error` action that keeps the connection open** is waiting for nothing once its bytes are sent, so the
  connection (or the tunnel it came through) closes when the timeout passes.
- **A `1xx` response other than `101`** (`102`, `103`) is all its expectation sends. Over HTTP/1.1 the connection
  closes when the timeout passes. Over HTTP/2 the server sends the `1xx`, then resets the stream (`RST_STREAM`,
  `NO_ERROR`), so the client's request fails at once. Over HTTP/3 it sends the `1xx` (`101` too, as HTTP/3 has no
  upgrade) without body or trailers, then resets the stream with `H3_NO_ERROR`; the client may not see the `1xx` first.
  Over HTTP/2 and HTTP/3 the first use of each such expectation logs a warning.

**Pipelined HTTP/1.1 requests.** Requests pipelined on one connection are always answered in the order they arrived: the
server handles one request of a connection at a time, so pipelined requests take the sum of their delays rather than the
longest, and a request queued behind a breakpoint or a stream is not recorded until its turn. The `http1PipeliningInOrder`
property, which once switched this off, was removed in 9.3.0; a configuration that still sets it is ignored, with a warning
at start. A request queued behind a response still being produced is not waiting on its own account. If that response makes no
progress at all, no byte written and no stream event, for the timeout, the connection is closed, so a lost response
cannot hold the queue forever. This also cuts a long deliberate delay or breakpoint, or a stream gap longer than the
timeout, when another request is queued behind it: raise the timeout if you rely on both. With the timeout at `0` such
connections stay open, and the server logs one warning per connection after 5 minutes without progress.

The usual HTTP clients (Java's, OkHttp, Apache, Python's, Node's, Go's) notice a closed idle connection and open a new
one. Rarely, a request sent at the very moment of closing fails and needs a retry, as with any server that closes idle
connections.

### Maximum open connections

The most client connections the server holds open at once. At the limit, a new connection is closed at once (the
client sees a reset, not a hang), a warning is logged at most every 10 seconds, and
`mock_server_inbound_connections_rejected_total` counts it. Read for each new connection, so it can change while the
server runs. `0` means no limit.

- **Type** integer, **default** `0` (no limit)
- **System property and properties-file key:** `mockserver.maxInboundConnections`
- **Environment variable:** `MOCKSERVER_MAX_INBOUND_CONNECTIONS`

Use it as a ceiling on connection memory in a small container, for example when many load-test clients each keep a pool
of connections; `mock_server_inbound_connections_open` helps choose the value. A `CONNECT` or SOCKS tunnel takes two
connections, the client's and the server's own internal one; if the second is refused, the client gets `502`. HTTP/3
connections are not counted. The server's own warm-up request ([`startupWarmup`](#startup-warmup)) holds one connection
for a few seconds after start: allow for it with a very small limit.

### Response write stall timeout

Gives up on a response whose client has stopped reading it: when bytes have waited this many milliseconds and the
client took none, the response ends incomplete, a warning is logged, and
`mock_server_response_write_stalls_total` counts it ([Observability](observability.md)). Otherwise a hung test, a paused
debugger or a consumer that stopped reading a stream would hold the waiting data as long as its connection stays open:
a whole response, or for a streamed forward up to [`maxResponseBodySize`](#maximum-upstream-response-body-size) and an
open upstream connection. `0` never gives up. A change applies to connections accepted after it.

- **Type** integer (milliseconds), **default** `60000` (1 minute)
- **System property and properties-file key:** `mockserver.responseWriteStallTimeoutMillis`
- **Environment variable:** `MOCKSERVER_RESPONSE_WRITE_STALL_TIMEOUT_MILLIS`

What ends:

- **HTTP/1.1:** the connection, or the tunnel it came through.
- **HTTP/2** (also inside a tunnel) **and HTTP/3:** only that stream is reset; the others carry on. An HTTP/2 client
  that stops reading the whole connection has the connection closed.
- **A streamed forward:** its upstream connection is closed too.

On HTTP/2, a stream that was waiting only for flow-control window held by the stalled stream is not reset with it,
and gets another period to receive the window once the stalled stream is reset; flow-control frames that let no data
through (a `WINDOW_UPDATE` while the connection's window is used up, a changed initial window size) do not count as
reading. On HTTP/3, a stream starved of the connection's flow-control credit by stalled streams likewise gets another
period.

A client that takes some of the response at least once per period is never cut off, and neither is one waiting for a
delayed or slow response, since nothing is waiting for it. A WebSocket whose client stops reading is treated the same
way. The kernel sends to a slow reader in bursts, sometimes seconds apart: keep the timeout well above a few seconds.

### Number of event loop threads

The number of worker threads that run everything: accepting and reading requests, matching, actions, forwarding, the
control plane and the WebSocket client. It is read at start.

-  **Type** integer, **default** `5` is what the configuration reports; unset, the server starts one worker per
  available core
- **System property and properties-file key:** `mockserver.nioEventLoopThreadCount`
- **Environment variable:** `MOCKSERVER_NIO_EVENT_LOOP_THREAD_COUNT`

### Number of action handler threads

Sizes the pool that renders response and forward templates. Every other action runs on the
[worker threads](#number-of-event-loop-threads). Setting it names it in the start-up warning
`JVM-only settings have no effect in mock-server: [...]`.

- **Type** integer, **default** the larger of 5 and the number of available cores (`6` on a six-core machine)
- **System property and properties-file key:** `mockserver.actionHandlerThreadCount`
- **Environment variable:** `MOCKSERVER_ACTION_HANDLER_THREAD_COUNT`

### Maximum pending delayed responses

The most matched requests that may wait at once for a delay before their response is sent: a response or forward
`delay`, [`globalResponseDelayMillis`](#global-response-delay) or chaos latency. Each waiting request is held in
memory: 1,000 requests a second against a 10-second delay keeps 10,000 waiting. Past the limit, a request is answered
at once with `503 Service Unavailable` and `Retry-After: 1`. `0` removes the limit, which is not advised.

-  **Type** integer, **default** memory-based: the assumed heap divided by 64 KB, at most `100000` (about 8,000 for a
  512 MB heap; `1000` when no memory limit can be read)
- **System property and properties-file key:** `mockserver.maxPendingDelayedResponses`
- **Environment variable:** `MOCKSERVER_MAX_PENDING_DELAYED_RESPONSES`

- A request refused this way has still matched: it counts towards the expectation's `times` (a `once()` expectation is
  used up), may have spent a rate-limit allowance, and has no response entry in the log.
- A forwarded response waiting only for chaos latency is sent at once without it, since the upstream was already
  called.
- Delayed side actions (after-actions, secondary actions, step side effects) have their own allowance of the same size;
  past it they are skipped and logged, never answered with `503`.
- Delayed replies of a two-way WebSocket mock have a third allowance of the same size, counted in messages. A reply to
  one incoming message is sent whole or not at all: when the allowance is full, the WebSocket is closed with `1013`
  (Try Again Later). Before that, a connection with more than 128 delayed replies waiting stops being read until they
  drain, which slows a fast client rather than failing it.

Refusals log a `WARN` at most every 10 seconds and, with [metrics](#enable-metrics) on, count in
`mock_server_overload_rejections` (`reason` is `delayed_responses`, `delay_skipped`, `side_actions` or
`websocket_replies`); `mock_server_pending_delayed_tasks` shows how many are waiting.

### Maximum queued template actions

The most response or forward templates that may wait to be rendered. Templates render on their own pool
([`actionHandlerThreadCount`](#number-of-action-handler-threads) threads), and each waiting request is held in memory.
Past the limit, a templated request is answered at once with `503 Service Unavailable` and `Retry-After: 1`; it still
counts as a match and has no response entry in the log. `0` removes the limit, which is not advised.

-  **Type** integer, **default** memory-based, as [`maxPendingDelayedResponses`](#maximum-pending-delayed-responses): at
  most `100000`
- **System property and properties-file key:** `mockserver.maxQueuedTemplateActions`
- **Environment variable:** `MOCKSERVER_MAX_QUEUED_TEMPLATE_ACTIONS`

Refusals log a `WARN` at most every 10 seconds and count in
`mock_server_overload_rejections{reason="template_actions"}`;
`mock_server_template_action_queued_tasks` is the queue's length. If they appear at a load you expect to handle,
simplify the template or add render threads before raising the limit.

### Number of client event loop threads

Accepted for compatibility and has no effect: forwarding runs on the [worker threads](#number-of-event-loop-threads).
Setting it names it in the start-up warning `JVM-only settings have no effect in mock-server: [...]`.

- **Type** integer, **default** `5`
- **System property and properties-file key:** `mockserver.clientNioEventLoopThreadCount`
- **Environment variable:** `MOCKSERVER_CLIENT_NIO_EVENT_LOOP_THREAD_COUNT`

### Number of client web socket event loop threads

Accepted for compatibility and has no effect in the server: its WebSocket client runs on the
[worker threads](#number-of-event-loop-threads). The Java client reads the same property for the threads that answer
its method and closure callbacks. Setting it names it in the start-up warning.

- **Type** integer, **default** `5`
- **System property and properties-file key:** `mockserver.webSocketClientEventLoopThreadCount`
- **Environment variable:** `MOCKSERVER_WEB_SOCKET_CLIENT_EVENT_LOOP_THREAD_COUNT`

### Maximum future timeout in millis

The longest any wait may last: an answer from a WebSocket callback, and every forward, whatever
[`maxSocketTimeout`](#maximum-socket-timeout-in-millis) and
[`socketConnectionTimeout`](#maximum-socket-connection-timeout-in-millis) say. Whichever limit comes first ends the
wait, so to wait more than 90 seconds for a forward, raise this too.

- **Type** integer (milliseconds), **default** `90000`
- **System property and properties-file key:** `mockserver.maxFutureTimeout`
- **Environment variable:** `MOCKSERVER_MAX_FUTURE_TIMEOUT`
- **Type** integer (milliseconds), **default** `90000`
- **System property and properties-file key:** `mockserver.maxFutureTimeoutInMillis`
- **Environment variable:** `MOCKSERVER_MAX_FUTURE_TIMEOUT_IN_MILLIS`

The two names are one setting; the second is the name in the Java API (`Configuration.maxFutureTimeoutInMillis()`)
and in the configuration JSON.

### Request matchers fail fast

A request matcher stops at the first field that does not match. Set it to `false` while you debug a mismatch: each
`didn't match` log event then lists every field, matched or not
([Troubleshooting matching](troubleshooting-matching.md)). The closest-match search compares every field of every
expectation too: the closest one is the one with the fewest differing fields, and its hint names one field with
`+N more field(s) differ`. `debugMismatch` and `explainUnmatched` list them all.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.matchersFailFast`
- **Environment variable:** `MOCKSERVER_MATCHERS_FAIL_FAST`

### Candidate-Index engagement threshold (advanced)

A tuning knob for very large expectation sets, and for benchmarks. Below this many expectations, matching compares a
request with each in turn; from this many on, an index of the literal methods and paths narrows the comparison first.
Values below `2` count as `2`. It is read when a request matcher is built, so changing it on a running server does
nothing; a value in the properties file or the environment is reported as ignored, with the `-D` form to use.

- **Type** integer, **default** `64`
- **System property and properties-file key:** `mockserver.candidateIndexThreshold`
- **Environment variable:** none: read only as a system property

### Maximum LLM conversation body size

The largest request body, in bytes, that the conversation matchers of an LLM mock (`whenLatestMessageContains`,
`whenContainsToolResultFor` and the others) parse to read the message history. A larger body skips them and counts as
not matching them; the scenario's state is not touched. Values outside 16 KiB to 64 MiB are brought to the nearer
bound each time it is read, with an `INFO` entry naming the value used.

- **Type** integer (bytes), **default** `1048576` (1 MiB)
- **System property and properties-file key:** `mockserver.maxLlmConversationBodySize`
- **Environment variable:** `MOCKSERVER_MAX_LLM_CONVERSATION_BODY_SIZE`

Raise it when conversations carry very large tool results or long histories; lower it to bound the memory one match may
take.

### Load generation metric labels

The custom label names, comma-separated, that a [load scenario](load-injection.md)'s `withLabels(...)` may add to the
`mock_server_load_*` Prometheus series. Prometheus fixes a series' label names when it is registered, so only the
names listed here appear there; other custom labels are left out of Prometheus and still sent as OpenTelemetry
attributes. Set it at start to the labels your scenarios use, such as `env,region,team`.

-  **Type** list of names, **default** empty: the series carry only `scenario`, `run_id`, `step`, `route`, `method` and
  `status_class`
- **System property and properties-file key:** `mockserver.loadGenerationMetricLabels`
- **Environment variable:** `MOCKSERVER_LOAD_GENERATION_METRIC_LABELS`

[Observability and metrics](load-injection.md#observability-and-metrics) lists the series.

### Connection delay

Waits this many milliseconds after accepting a TCP connection before reading from it, to show a client a slow
connection set-up: its connect timeout, its pool under latency.

- **Type** integer (milliseconds), **default** `0`
- **System property and properties-file key:** `mockserver.connectionDelayMillis`
- **Environment variable:** `MOCKSERVER_CONNECTION_DELAY_MILLIS`

## Socket configuration

Where the server listens, and how long it waits on a socket.

### Server port

The port, or comma-separated ports, the server listens on. One port serves everything: HTTP and HTTPS, the control
plane, and forward, transparent and binary proxying. Each port listed gets its own listener, so `1080,1081` can serve
mocks on one and a transparent proxy on the other. [Running the server](running.md) lists every way to start it.

-  **Type** integer, or a comma-separated list, **default** none: `mock-server run` needs it; the image sets
  `SERVER_PORT=1080`
- **System property and properties-file key:** `mockserver.serverPort`
- **Environment variable:** `MOCKSERVER_SERVER_PORT`

`-p 1080,1081` on the command line; the Java launcher passes the ports given to
`ClientAndServer.startClientAndServer(...)`.
[How a value is read](#how-a-value-is-read) gives the order of the sources for this one.

### HTTP/3 (QUIC) port

The UDP port of an HTTP/3 listener, beside the TCP ports; `0` means none. HTTP/3 is experimental
([HTTP/3](http3.md)). While it is on, every HTTP/1.1 and HTTP/2 response carries an `Alt-Svc` header pointing clients
at it ([`http3AdvertiseAltSvc`](#http3-advertise-alt-svc)). It listens on
[`localBoundIP`](#local-bound-ip-for-accepting-socket-connection),
or on every address when that is empty.

- **Type** integer, **default** `0` (off)
- **System property and properties-file key:** `mockserver.http3Port`
- **Environment variable:** `MOCKSERVER_HTTP3_PORT`

If the port cannot be bound, most often because another server was given the same value (parallel test forks sharing
one properties file), the server does not start, and says which port and why in one line. Give each server its own
port, or set it only where HTTP/3 is needed.

### HTTP/3 max idle timeout

Closes a QUIC connection after this many milliseconds without traffic. Raise it to keep long-lived idle HTTP/3
connections, as for server-sent events.

- **Type** integer (milliseconds), **default** `5000`
- **System property and properties-file key:** `mockserver.http3MaxIdleTimeout`
- **Environment variable:** `MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT`

### HTTP/3 initial max data

How many bytes a client may send over one QUIC connection, all streams together, before it needs more flow-control
credit. Lower it to imitate a constrained connection, raise it for very large bodies.

- **Type** integer (bytes), **default** `10000000` (10 MB)
- **System property and properties-file key:** `mockserver.http3InitialMaxData`
- **Environment variable:** `MOCKSERVER_HTTP3_INITIAL_MAX_DATA`

### HTTP/3 initial max stream data (bidirectional)

The same credit for one stream, local or remote. Each HTTP/3 request is one stream, so this is how much of a request
or response may be in flight before flow control steps in.

- **Type** integer (bytes), **default** `1000000`
- **System property and properties-file key:** `mockserver.http3InitialMaxStreamDataBidirectional`
- **Environment variable:** `MOCKSERVER_HTTP3_INITIAL_MAX_STREAM_DATA_BIDIRECTIONAL`

### HTTP/3 initial max streams (bidirectional)

How many streams, and so requests, may be open at once on one QUIC connection.

- **Type** integer, **default** `100`
- **System property and properties-file key:** `mockserver.http3InitialMaxStreamsBidirectional`
- **Environment variable:** `MOCKSERVER_HTTP3_INITIAL_MAX_STREAMS_BIDIRECTIONAL`

### HTTP/3 QPACK max table capacity

The size of the QPACK dynamic table that compresses repeated headers. `0` uses the static table only. A larger table
compresses repeated headers better and costs memory on each connection.

- **Type** integer (bytes), **default** `0` (static table only)
- **System property and properties-file key:** `mockserver.http3QpackMaxTableCapacity`
- **Environment variable:** `MOCKSERVER_HTTP3_QPACK_MAX_TABLE_CAPACITY`

### HTTP/3 alt-svc max age

The `ma` (max-age), in seconds, of the `Alt-Svc` header: how long a client remembers the HTTP/3 port before it looks
again. Used only while `http3Port` is set and [`http3AdvertiseAltSvc`](#http3-advertise-alt-svc) is on.

- **Type** integer (seconds), **default** `86400` (24 hours)
- **System property and properties-file key:** `mockserver.http3AltSvcMaxAge`
- **Environment variable:** `MOCKSERVER_HTTP3_ALT_SVC_MAX_AGE`

### HTTP/3 advertise alt-svc

Adds the `Alt-Svc` header for the HTTP/3 port to HTTP/1.1 and HTTP/2 responses, so capable clients move to QUIC and
fall back when it fails. `false` keeps HTTP/3 for clients that dial it directly without advertising it.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.http3AdvertiseAltSvc`
- **Environment variable:** `MOCKSERVER_HTTP3_ADVERTISE_ALT_SVC`

### HTTP/3 CONNECT-UDP (MASQUE) enabled

Turns the HTTP/3 listener into a CONNECT-UDP relay (MASQUE, RFC 9298): it advertises
`SETTINGS_ENABLE_CONNECT_PROTOCOL` (RFC 9220), and for an extended `CONNECT` with `:protocol=connect-udp` opens a UDP
socket to the target and relays datagrams both ways. Other HTTP/3 requests are not affected.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.http3ConnectUdpEnabled`
- **Environment variable:** `MOCKSERVER_HTTP3_CONNECT_UDP_ENABLED`

> [!CAUTION]
> The relay reaches any UDP host and port the server can, private networks, loopback and cloud metadata addresses
>  (`169.254.169.254`) included. Limit it with
> [`http3ConnectUdpAllowedTargets`](#http3-connect-udp-masque-allowed-targets)
> or [`forwardProxyBlockPrivateNetworks`](#block-forwarding-to-private-networks-ssrf-protection), which blocks those
> targets here as it does for forwarded requests, and never expose a relaying port to untrusted clients.

### HTTP/3 CONNECT-UDP (MASQUE) allowed targets

The targets the CONNECT-UDP relay may reach, comma-separated, as `host` or `host:port` (an IPv6 literal in brackets:
`[::1]:53`). Matching is exact and ignores case; an entry without a port allows every port. A request for any other
target gets `403` and nothing is relayed. Empty allows every target, still subject to
`forwardProxyBlockPrivateNetworks`.

- **Type** list, **default** empty: every target
- **System property and properties-file key:** `mockserver.http3ConnectUdpAllowedTargets`
- **Environment variable:** `MOCKSERVER_HTTP3_CONNECT_UDP_ALLOWED_TARGETS`

For example `-Dmockserver.http3ConnectUdpAllowedTargets="dns.example.com:53,[::1]:9090"`.

### Maximum socket timeout in millis

How long a forward waits, in milliseconds, for the first byte of the upstream's response, and how long a proxied
WebSocket upgrade waits for the upstream's handshake; past it, the client gets `502 Bad Gateway` and the upstream
connection is closed. Every wait is also capped by [`maxFutureTimeout`](#maximum-future-timeout-in-millis), 90 seconds
by default, so to wait longer raise both: a reasoning LLM can take minutes before its first token. `0` turns this
timeout off, and a stalled forward then ends with `502` at `maxFutureTimeout`.

- **Type** integer (milliseconds), **default** `20000`
- **System property and properties-file key:** `mockserver.maxSocketTimeout`
- **Environment variable:** `MOCKSERVER_MAX_SOCKET_TIMEOUT`
- **Type** integer (milliseconds), **default** `20000`
- **System property and properties-file key:** `mockserver.maxSocketTimeoutInMillis`
- **Environment variable:** `MOCKSERVER_MAX_SOCKET_TIMEOUT_IN_MILLIS`

The two names are one setting; the second is the Java API's and the configuration JSON's name.

### Maximum socket connection timeout in millis

How long, in milliseconds, the server allows to open a connection, its TLS handshake included: inbound HTTPS and
`CONNECT` tunnels the server terminates, and outbound TLS to an upstream when it forwards HTTP, binary or WebSocket
(`wss`) traffic. An inbound handshake gets it twice, once to receive the client's ClientHello and make a certificate
for it and once for the rest, so a client can hold a handshake open for at most twice the value. Lower it against slow
or hostile clients. For an inbound handshake, `0` or less means 10 seconds.

- **Type** integer (milliseconds), **default** `20000`
- **System property and properties-file key:** `mockserver.socketConnectionTimeout`
- **Environment variable:** `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT`
- **Type** integer (milliseconds), **default** `20000`
- **System property and properties-file key:** `mockserver.socketConnectionTimeoutInMillis`
- **Environment variable:** `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT_IN_MILLIS`

The two names are one setting; the second is the Java API's and the configuration JSON's name.

### Always close socket connection after response

Closes the connection after every response. Otherwise a connection closes only when the request asks for it
(`Connection: close`).

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.alwaysCloseSocketConnections`
- **Environment variable:** `MOCKSERVER_ALWAYS_CLOSE_SOCKET_CONNECTIONS`

### Local bound IP for accepting socket connection

The local address every listener binds to: the HTTP(S) ports, the [DNS port](#dns-port) and the
[HTTP/3 port](#http3-quic-port). `127.0.0.1` keeps the server off the network. Empty binds every address, as `0.0.0.0`
does.

- **Type** string (IP address), **default** empty: every address
- **System property and properties-file key:** `mockserver.localBoundIP`
- **Environment variable:** `MOCKSERVER_LOCAL_BOUND_IP`

The default is planned to become `127.0.0.1` in a future major release. Until you set it, the server logs a warning at
start saying so; set it to either value to keep the behaviour you want and silence the warning. In a container, or
wherever other machines must reach the server, set `MOCKSERVER_LOCAL_BOUND_IP=0.0.0.0`.

## HTTP request parsing configuration

How the server reads requests, how much it accepts, and what it does with one that matches nothing.

### Match exact case

By default the method, the path and a regex body match whatever their case, so an expectation for `/Inventory`
matches a request for `/inventory`. With this on they match only in the same case, and so does the reason phrase in a
response verification. A plain string body always matches case-sensitively. Header names and values, cookies and query
parameters always match whatever their case.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.matchExactCase`
- **Environment variable:** `MOCKSERVER_MATCH_EXACT_CASE`

### Maximum HTTP request initial line length

The longest HTTP/1.1 request line, in bytes: the method, the URL with its query and the protocol. A longer one is
answered `414 Request-URI Too Long`, the connection is closed, and nothing is matched. It also bounds each chunk-size
line of a chunked request body; whatever the value, a chunk-size line with more than 8 KiB waiting is answered `400`
and the connection closed. HTTP/2 and HTTP/3 count the URL with the headers, against
[`maxHeaderSize`](#maximum-http-request-header-size).

- **Type** integer (bytes), **default** `65536` (64 KB)
- **System property and properties-file key:** `mockserver.maxInitialLineLength`
- **Environment variable:** `MOCKSERVER_MAX_INITIAL_LINE_LENGTH`

`2147483647` removes the limit, and lets a client that never ends its line hold memory; `0` or less counts as `1`. Web
servers and load balancers usually accept 8 to 16 KB. The default is planned to become `8192` in a future major
release; until you set it, the server logs a warning at start saying so.

### Maximum HTTP request header size

The largest total size of a request's headers, in bytes, over HTTP/1.1, HTTP/2 and HTTP/3. A larger request is
refused and nothing is matched:

- **HTTP/1.1:** `431 Request Header Fields Too Large`, and the connection is closed.
- **HTTP/2:** `431` on that stream, which is then reset; other requests carry on. Headers more than a quarter over the
  limit as sent (compressed) close the connection.
- **HTTP/3:** the connection is closed with `H3_EXCESSIVE_LOAD`, with no `431`.

- **Type** integer (bytes), **default** `262144` (256 KB)
- **System property and properties-file key:** `mockserver.maxHeaderSize`
- **Environment variable:** `MOCKSERVER_MAX_HEADER_SIZE`

- HTTP/2 and HTTP/3 count each header's name and value plus 32 bytes, after decompression, with the method, host and
  URL among them; a long URL or many small headers reach the limit sooner there. The server tells those clients the
  limit when they connect, and some will not send a larger request.
- Their trailers are limited like their headers: over HTTP/2 the stream is reset (through a tunnel, after a `431` if no
  response has started), over HTTP/3 the connection is closed with `H3_EXCESSIVE_LOAD`. The trailers after a chunked
  HTTP/1.1 body are limited too; whatever the value, more than 8 KiB of trailers waiting is answered `400` and the
  connection closed.
- It also bounds what the server reads from an upstream when it forwards: the response's headers and trailers over
  HTTP/1.1 and HTTP/2, an upstream proxy's reply to `CONNECT`
  ([`forwardHttpsProxy`](#https-proxy-for-forwarded-requests)),
  and the reply to a proxied WebSocket handshake. Past it the client gets `502` with the reason as the body (such as
  `upstream response headers are larger than maxHeaderSize (262144 bytes)`), logged once at `WARN`. Mocked responses
  are not limited.
- A request the server accepts is forwarded even when the upstream allows less, and the upstream's answer (usually
  `431`) is passed on.

`2147483647` removes the limit; `0` or less counts as `1`. Web servers and load balancers usually accept 8 to 64 KB.
`8192` limits headers to 8 KB on every protocol. The default is planned to become `16384` in a future major release;
until you set it, the server logs a warning at start saying so.

### Maximum HTTP request chunk size

The largest piece of a body the HTTP/1.1 decoder hands on at once, in bytes; it does not limit the body's size.

- **Type** integer (bytes), **default** `2147483647`
- **System property and properties-file key:** `mockserver.maxChunkSize`
- **Environment variable:** `MOCKSERVER_MAX_CHUNK_SIZE`

The default is planned to become `16384` in a future major release; until you set it, the server logs a warning at
start saying so.

### Maximum inbound request body size

The largest request body the server accepts, in bytes, over HTTP/1.1 and HTTP/2; it protects the server from a client
that uploads without end. A larger request gets `413 Payload Too Large` over HTTP/1.1 and a reset stream over HTTP/2.
When the connection closes after the `413` (the request asked for it, or its body had begun), the server reads and
discards the rest for up to 5 seconds, so a client that sends its whole body before reading sees the `413` rather than
a reset.

- **Type** integer (bytes), **default** `10485760` (10 MiB)
- **System property and properties-file key:** `mockserver.maxRequestBodySize`
- **Environment variable:** `MOCKSERVER_MAX_REQUEST_BODY_SIZE`

- Through a `CONNECT` tunnel it also bounds how much of a streamed response, decompressed, may wait for the client;
  past it the stream stops and the client gets an incomplete response.
- With [`binaryMessageFraming`](#binary-message-framing) naming a protocol, it is the largest binary message the
  server holds while the rest arrives; a connection that declares a longer one is closed.
- `0` or less counts as `1`: it never means "no limit". Raise it only to mock large uploads; many large uploads at once
  take memory.

### Maximum gRPC message size

The largest single decoded gRPC message, in bytes. A larger request message is answered `grpc-status: 8`
(`RESOURCE_EXHAUSTED`), the status gRPC uses for an oversized message. The limit holds while decompressing, so a small
compressed message cannot grow past it. It applies to each message, while
[`maxRequestBodySize`](#maximum-inbound-request-body-size) bounds the whole body, which can carry several messages.

- **Type** integer (bytes), **default** `4194304` (4 MiB, as gRPC's own servers)
- **System property and properties-file key:** `mockserver.maxGrpcMessageSize`
- **Environment variable:** `MOCKSERVER_MAX_GRPC_MESSAGE_SIZE`

### Maximum upstream response body size

The largest response body the server accepts from an upstream when it forwards or proxies, in bytes.

- **Type** integer (bytes), **default** `52428800` (50 MiB)
- **System property and properties-file key:** `mockserver.maxResponseBodySize`
- **Environment variable:** `MOCKSERVER_MAX_RESPONSE_BODY_SIZE`

A streamed response (`text/event-stream` and the like) passes to the client as it arrives, so its total size is not
limited; this bounds how much of it, decompressed, may wait for a client slower than the upstream. The server reads
more from the upstream only when the client has taken nearly all that waits, so a slow client holds the upstream
back; only a response that decompresses to nearly the limit from one read, such as a compression bomb, is stopped, and
the client gets an incomplete response. Waiting for a slow client does not count towards
[`streamIdleTimeoutSeconds`](#streaming-response-idle-timeout). A streamed response in a coding the server does not
decompress (a list of codings, say) passes on still encoded. `0` or less counts as `1`.

### Regex matching timeout

The longest one regular expression may run while matching, in milliseconds. A pattern that runs away, such as
`(a+)+b` on a long input, counts as not matching and logs a `WARN`, so neither an expectation nor a request can stall
the server. `0` or less turns the guard off.

- **Type** integer (milliseconds), **default** `5000`
- **System property and properties-file key:** `mockserver.regexMatchingTimeoutMillis`
- **Environment variable:** `MOCKSERVER_REGEX_MATCHING_TIMEOUT_MILLIS`

The guard runs each regex on a shared executor and waits for it, a hand-off per regex, per matcher, per request. `0`
runs them inline, which is measurably faster for matchers with many regexes, but only safe when patterns and inputs
are trusted: one runaway pattern then blocks a worker thread. There is no per-pattern switch, since even a short pattern
can run away.

### XPath matching timeout

The longest one XPath expression may run against an XML body while matching, in milliseconds. Past it, the matcher
counts as not matching and a `WARN` is logged. `0` or less turns the guard off.

- **Type** integer (milliseconds), **default** `5000`
- **System property and properties-file key:** `mockserver.xpathMatchingTimeoutMillis`
- **Environment variable:** `MOCKSERVER_XPATH_MATCHING_TIMEOUT_MILLIS`

### Custom JSON body matchers

The class name of a provider of custom JsonUnit matchers (for `${json-unit.matches:name}` placeholders in a JSON body).
The server loads no Java classes, so the setting is accepted and does nothing: JSON bodies use JsonUnit's built-in
placeholders. Set at start-up only: `PUT /mockserver/configuration` and a client's `updateConfiguration` leave it
unchanged and log a warning; the value stays readable in `GET /mockserver/configuration`.

- **Type** string (class name), **default** empty
- **System property and properties-file key:** `mockserver.customJsonUnitMatchersClass`
- **Environment variable:** `MOCKSERVER_CUSTOM_JSON_UNIT_MATCHERS_CLASS`

### JSON schema remote \$ref resolution

Lets a JSON Schema body matcher fetch a remote `$ref` (`http`, `https`, `file`, `jar`). It is off because a schema with
`"$ref": "https://attacker.example/evil.json"` would make the server send a request each time a request is matched
against it (server-side request forgery). Inline definitions and local `#/...` references work either way. Turn it on
only when you control every `$ref`.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.jsonSchemaAllowRemoteRefs`
- **Environment variable:** none: read only as a system property

It is read only as a system property, `-Dmockserver.jsonSchemaAllowRemoteRefs=true`; in the properties file or the
environment it is reported as ignored.

### Attach mismatch diagnostic to unmatched response

When nothing matches a request, its `404` carries the full closest-match diagnostic: an `x-mockserver-closest-match`
header and a JSON body naming the expectation that came closest and every field that differed. Use it while
debugging; it shows the expectations' contents to whoever sent the request.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.attachMismatchDiagnosticToResponse`
- **Environment variable:** `MOCKSERVER_ATTACH_MISMATCH_DIAGNOSTIC_TO_RESPONSE`

It is independent of the [closest match hint](#closest-match-hint-on-unmatched-response): with both on, the `404`
carries both headers.

### Closest match hint on unmatched response

When nothing matches a request, its `404` carries one `x-mockserver-closest-match-hint` header naming the closest
expectation and the first field that differed, so the response itself says why a mock did not match. The header is
bounded in length and adds no body, so it shows little of the expectations.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.closestMatchHintEnabled`
- **Environment variable:** `MOCKSERVER_CLOSEST_MATCH_HINT_ENABLED`

With an expectation for the inventory service's item 42:

```json expectation
{
  "id": "inventory-42",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}" }
}
```

a request for item 41 gets `404` and the hint says why:

```bash status=404
curl -s -o /dev/null -D - http://localhost:1080/inventory/41 | grep -i closest-match-hint
```

```text
x-mockserver-closest-match-hint: expectation inventory-42: path did not match (  string or regex match failed expected:     /inventory/42    found:     /inventory/41 )
```

The search is bounded so that a flood of unmatched requests stays cheap: it checks at most the first 1,000
expectations, in the order they are served, and remembers its answer for each method and path until the expectations
change. With more expectations, the hint ends with `; only the first 1000 expectations were checked`, and the
diagnostic body carries `"truncated": true` and `expectationsChecked`. Turn the hint off when a test asserts an
unmatched `404` byte for byte.

### Static files directory

A directory the server serves files from when a `GET` or `HEAD` request matches no expectation and is not proxied:
`/assets/site.css` is answered with `assets/site.css` from the directory, its `Content-Type` from the extension
(`application/octet-stream` when it is unknown), and a path ending in `/` gets the folder's `index.html`. A `HEAD` gets
the headers and the `Content-Length`, without the body.

- **Type** string (directory), **default** empty: off
- **System property and properties-file key:** `mockserver.staticFilesDirectory`
- **Environment variable:** `MOCKSERVER_STATIC_FILES_DIRECTORY`

- Expectations always come first. A missing file, a folder, another method, a path under `/mockserver/`, or a file over
  50 MiB gets the usual `404`.
- Files are read on a small pool of their own, shared with `FILE` response bodies, so slow reads hold up nothing else.
  With more than 1,000 reads waiting, the next requests get `503 Service Unavailable` with `Retry-After: 1`, logged at
  most every 10 seconds and counted as `mock_server_overload_rejections{reason="static_files"}`.
- The request chooses the file, so only plain paths inside the directory are served: paths with `..`, encoded or
  double-encoded separators, backslashes, drive letters or control characters are refused, as are hidden names
  (`.env`, `.git`) and symbolic links that lead outside. Folders are never listed. Point it only at files anyone who
  can reach the server may read.
- It is set before start: `PUT /mockserver/configuration` ignores it with a warning. A directory missing at start logs a
  warning, and unmatched requests get `404`.

### Block forwarding to private networks (SSRF protection)

Refuses to send requests to loopback, link-local, RFC 1918 private, IPv6 unique-local, carrier-grade NAT
(`100.64.0.0/10`, used by Tailscale) and cloud metadata addresses (`169.254.169.254`), so that whoever can create
expectations cannot reach internal systems through the server (server-side request forgery). A refused HTTP request
gets `502 Bad Gateway`, a refused binary or WebSocket connection is closed, and a warning names the address.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.forwardProxyBlockPrivateNetworks`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS`

It applies to everything the server sends:

- every forward action: `httpForward`, forward templates, forwards with a fallback, validating forwards, overridden
  forwarded requests, class and object forward callbacks;
- unmatched requests it proxies, whether to the destination the client named, to
  [`proxyRemoteHost`](#proxy-remote-host) or to a [`proxyPass`](#proxypass-mappings) target; binary forwarding;
  WebSocket
  proxying; the [CONNECT-UDP relay](#http3-connect-udp-masque-enabled);
- before-action, after-action and step webhooks (not sent; a blocking webhook with `FAIL_FAST` makes the response
  `502`, with `BEST_EFFORT` the response goes ahead);
- load scenario requests (not sent, counted as failed with error kind `blocked`, one warning per run);
- drift alert webhooks ([`driftAlertWebhookUrl`](#drift-detection));
-  the MCP tools that call a service you name (`run_contract_test`, `run_resiliency_test`, `run_mcp_contract_test`),
  which
  then return an error naming the address and follow no redirects;
- fetching an OpenAPI spec from a URL, its remote `$ref`s, and every redirect on the way; a refused fetch fails the
  spec with a message naming the address. Each server applies its own value to the specs it loads.

The upstream proxies the server sends through ([`forwardHttpProxy`](#http-proxy-for-forwarded-requests) and the others)
are not checked; the destination behind them is. Through `forwardHttpsProxy` or `forwardSocksProxy` the destination's
name is still looked up where the server runs, so a name it cannot resolve is refused; through `forwardHttpProxy` the
`Host` header is checked as well. Without an upstream proxy the server connects to the very address it checked, so a
name whose DNS answer changes in between (DNS rebinding) cannot reach a blocked address. Targets you configure, such as
`proxyRemoteHost`, are checked too: do not turn it on if the server itself must proxy to a private address.

An unmatched request whose `Host` names the server by a name it does not know as its own, such as a Compose or
Kubernetes service name, is taken as a request to proxy, and with this on it gets `502` and a warning, since the name
resolves to a private address. Add the name to [`noProxyHosts`](#hosts-that-bypass-proxy), or set
[`attemptToProxyIfNoMatchingExpectation`](#attempt-to-proxy-request-if-no-matching-expectation) to `false` when the
server
is not a proxy, to get `404` back.

It is fixed at start: `PUT /mockserver/configuration` ignores a different value with a warning, so a caller of the API
cannot turn it off. It is off by default because a mock most often stands in for services on localhost, a Docker network
or Kubernetes service addresses; turn it on where untrusted callers can create expectations. The default is planned to
become `true` in a future major release; until you set it, the server logs a warning at start saying so, so set
`false` if you forward to such addresses.

### Hosts forwarding is allowed to

The only hosts the server may send requests to. A forward, proxied request, replayed request or webhook to any other
host is refused as [`forwardProxyBlockPrivateNetworks`](#block-forwarding-to-private-networks-ssrf-protection) refuses
one, wherever that applies, OpenAPI fetches by URL included (a spec from a file or the class path is not affected).

- **Type** list, **default** empty: every host
- **System property and properties-file key:** `mockserver.forwardProxyAllowedHosts`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_ALLOWED_HOSTS`

A comma-separated list of:

- host names, such as `api.example.com`, matched exactly, ignoring case and a trailing dot;
- domains, `*.example.com` or `.example.com`, matching `example.com` and every name under it;
- IP addresses, such as `203.0.113.7`, and CIDR blocks, such as `10.0.0.0/8` or `fd00::/8`, matched against a target
  given as an address and against the address a name resolves to. An IPv4 address written as IPv6 (`::ffff:10.1.2.3`,
  `::10.1.2.3`) matches as IPv4.

When the server connects itself (forwards, proxying, webhooks, binary and WebSocket proxying, CONNECT-UDP), it
connects to the address it checked, which defeats DNS rebinding. That protection does not hold through an upstream
proxy, which resolves the name itself; for the MCP tools and OpenAPI fetches, which look the name up again to connect;
and when the lists hold only names, as names are then not resolved to be checked.

A host on both this list and [`forwardProxyDeniedHosts`](#hosts-forwarding-is-denied-to) is refused. A host must pass
both lists and `forwardProxyBlockPrivateNetworks`. The list is fixed at start (a `PUT` cannot widen it), and an entry
that is none of the forms above is rejected when set; if one arrives another way, every target is refused until it is
fixed. Example: `api.example.com,*.partner.example,203.0.113.0/24`.

### Hosts forwarding is denied to

Hosts the server must not send requests to, in the same forms as
[`forwardProxyAllowedHosts`](#hosts-forwarding-is-allowed-to); a listed host is refused even when the allow list has
it. Fixed at start.

- **Type** list, **default** empty: no host
- **System property and properties-file key:** `mockserver.forwardProxyDeniedHosts`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_DENIED_HOSTS`

A CIDR block also refuses names that resolve into it, which keeps out names pointing at internal addresses:
`10.0.0.0/8,169.254.169.254`. A listed name refuses only that name, not its address. A list with any loopback address
(`127.0.0.0/8`, `::1`) refuses every address of the server's own machine: all of `127.0.0.0/8`, `::1`, `0.0.0.0` and
`::`. To refuse every private and metadata address at once, use
[`forwardProxyBlockPrivateNetworks`](#block-forwarding-to-private-networks-ssrf-protection).

### Treat semicolon as query parameter separator

Splits a query string at `;` as well as `&`. With it off, a `;` is part of the value.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.useSemicolonAsQueryParameterSeparator`
- **Environment variable:** `MOCKSERVER_USE_SEMICOLON_AS_QUERY_PARAMETER_SEPARATOR`

### Startup warmup

Right after it starts listening, the server sends itself one request in the background, so the one-off cost of a
first request falls on that request and not on your first test or readiness poll. It never delays the start. Turn it
off where the server must not connect to itself.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.startupWarmup`
- **Environment variable:** `MOCKSERVER_STARTUP_WARMUP`

### Assume all requests are HTTP

The server reads the first bytes of each connection to decide what it carries: HTTP, TLS, SOCKS, HTTP/2, or anything
else, which it treats as binary. With this on, anything else is read as HTTP instead.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.assumeAllRequestsAreHttp`
- **Environment variable:** `MOCKSERVER_ASSUME_ALL_REQUESTS_ARE_HTTP`

**Deciding.** Bytes that cannot begin any of those protocols are decided at once, however few. Bytes that still could
(`GET` and nothing more) wait up to one second for the rest. Once a connection is binary it stays binary, except for a
TLS handshake.

**A binary message** that matches a binary expectation is answered by it. When the server is proxying the connection,
every other message is forwarded as it is (with
[`matchBinaryExpectationsWhenProxying`](#match-binary-expectations-when-proxying)
off, every message is). Otherwise an unmatched message gets the text `unknown message format, only HTTP requests are
supported for mocking or HTTP & binary requests for proxying, but request is not being proxied and request is not valid
HTTP`, and the connection is closed.

**What counts as one message.** Unless [`binaryMessageFraming`](#binary-message-framing) names the protocol, the server
cannot see where a message ends, so it takes whatever it can read in one go, up to 256 KiB, however many network reads
or TLS records that is. A session of small messages followed by a larger one (a query or result of a few kilobytes) is
matched message by message, in the clear and over TLS, and over TLS a one-record message (up to about 16 KiB) is always
matched whole. But:

- a message that arrives over time is matched in pieces, none of which has an expectation: anything over 256 KiB; over
  TLS, a message of several records that do not arrive together; in the clear, a message written in several steps or
  delivered in packets with a gap. With the client on the same host, messages up to 16,000 bytes over TLS and 40,000
  bytes in the clear were always whole in measurements; across a network, a clear message larger than one packet
  (about 1,400 bytes) can be split;
- messages sent back to back without waiting for replies are matched as one when they arrive together, as they do when
  written in one go, TLS records included: give one expectation all their bytes and reply with all the replies.

**A message with no reply** needs a binary expectation whose response has no data (`"binaryResponse": {}`, or an empty
`binaryData`, which is returned without `binaryData`): the server writes nothing and keeps the connection open. A
message with no expectation at all gets the "unknown message format" text and a closed connection, harmless for a
message like PostgreSQL's `Terminate`.

**Delays.** A binary response may have a `delay`. Replies on one connection keep the order of the messages they answer,
so a reply waits for every earlier delayed reply; an unmatched message is answered, and its connection closed, only
after them. A client that does not read its replies stops being read once 32 KiB of replies wait for it, as when
forwarding: nothing is dropped, its writes stall.

**TLS part way through.** A protocol that starts in the clear and then switches to TLS on the same connection can be
mocked. For PostgreSQL: answer the 8-byte `SSLRequest` (`00 00 00 08 04 d2 16 2f`) with the byte `S`, and when the
client
starts its handshake the server answers it with its own certificate, under the same TLS settings as any connection,
then matches the decrypted messages against binary expectations and replies over TLS. Answer `N` and the connection
stays in the clear. The handshake is recognised by its first six bytes, so a clear message that begins like a
ClientHello is taken for one, and a message of one to five bytes that could begin one (most likely a lone `0x16`) waits
up to a second. When proxying rather than mocking, the server still answers the handshake itself and forwards each
decrypted message over a new TLS connection, which a server that expects the upgrade request on every connection will
not accept.

### Binary message framing

How the server cuts a binary connection into messages before it matches, forwards or logs each. `RAW` reads what
arrives in one go as one message ([above](#assume-all-requests-are-http)). Naming the protocol lets the server read
each message's end from the message itself.

-  **Type** `RAW`, `POSTGRESQL`, `MYSQL`, `REDIS` or `LENGTH_PREFIX`, in any case; another value is logged once and read
  as `RAW`, **default** `RAW`
- **System property and properties-file key:** `mockserver.binaryMessageFraming`
- **Environment variable:** `MOCKSERVER_BINARY_MESSAGE_FRAMING`

- `POSTGRESQL`: the length each message carries (the start-up message, `SSLRequest`, `GSSENCRequest` and
  `CancelRequest` have no type byte; every later message has one).
- `MYSQL`: the 3-byte length that starts each packet. A payload of 16 MiB or more, sent as several full packets and a
  shorter last one, is one message with all its headers. A MySQL server speaks first, so the server can only proxy
  MySQL, not mock it alone: set [`forwardBinaryServerFirstWaitMillis`](#forward-binary-server-first-wait) (`250`, say)
  on a connection with a forward target (port forwarding, transparent proxy, PROXY protocol), and the server opens the
  upstream, relays its greeting, and frames the client's packets so that each can be answered by an expectation or
  forwarded.
- `REDIS`: one complete RESP2 or RESP3 value with all it contains (a command is an array of bulk strings), or one inline
  command line such as `PING`; at most 64 levels deep.
- `LENGTH_PREFIX`: a length field you describe with the four settings below, for protocols that start each message with
  its length: Thrift's framed transport, MongoDB's wire protocol, DNS over TCP, many in-house protocols.

With any of these:

- a message is matched whole however it arrives: in steps, in packets, over several TLS records, over 256 KiB;
- messages sent together (an extended-query batch of `Parse`, `Bind`, `Execute`, `Sync`; pipelined Redis commands) are
  matched one by one, each needing its own expectation (one with an empty response for a message with no reply), and
  their replies are written in order;
- it works in the clear and over TLS from the first byte. A handshake part way through is recognised only where a
  message could start: for PostgreSQL after an `SSLRequest`, for MySQL only right after an `SSLRequest` packet, for
  Redis and length prefixes at any message boundary; bytes inside a message are never taken for a handshake;
- it applies to proxied connections, where each message is matched or forwarded on its own. Replies from the upstream
  are relayed as they arrive; with `POSTGRESQL` the server follows them only to know where each reply ends, and if the
  upstream sends a length PostgreSQL does not allow, it logs a warning and relays the rest unchanged.

A message may be at most [`maxRequestBodySize`](#maximum-inbound-request-body-size) bytes. A connection that declares a
longer one, or breaks the protocol (a PostgreSQL length below the minimum, MySQL continuation packets out of sequence,
a Redis value without its type byte or CRLF or nested too deep, a length prefix shorter than what it must count), is
closed at once with a warning. A message still incomplete when its connection closes is dropped. The setting covers
every binary connection on every port, so use it on a server that serves one protocol; it is read when a connection
turns out binary.

### Binary message length prefix bytes

With `LENGTH_PREFIX` framing, the width of the length field: 1, 2, 4 or 8 bytes, read as unsigned. Another value is
logged once and read as `4`.

- **Type** integer, **default** `4`
- **System property and properties-file key:** `mockserver.binaryMessageLengthPrefixBytes`
- **Environment variable:** `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTES`

### Binary message length prefix byte order

With `LENGTH_PREFIX` framing, the length field's byte order: `BIG_ENDIAN` (network order) or `LITTLE_ENDIAN`, in any
case. Another value is logged once and read as `BIG_ENDIAN`.

- **Type** string, **default** `BIG_ENDIAN`
- **System property and properties-file key:** `mockserver.binaryMessageLengthPrefixByteOrder`
- **Environment variable:** `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTE_ORDER`

### Binary message length prefix offset

With `LENGTH_PREFIX` framing, how many bytes come before the length field, such as a type byte or a magic number; they
are part of the message that is matched. A negative or non-numeric value is logged once and read as `0`.

- **Type** integer (bytes), **default** `0`
- **System property and properties-file key:** `mockserver.binaryMessageLengthPrefixOffset`
- **Environment variable:** `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_OFFSET`

### Binary message length includes prefix

With `LENGTH_PREFIX` framing, whether the length counts the whole message, the bytes before the field and the field
itself included (`true`, as MongoDB does), or only what follows the field (`false`, as Thrift's framed transport and DNS
over TCP do). A whole-message length shorter than the bytes before the body closes the connection.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.binaryMessageLengthIncludesPrefix`
- **Environment variable:** `MOCKSERVER_BINARY_MESSAGE_LENGTH_INCLUDES_PREFIX`

### HTTP/2 enabled

With it off, the server does not offer `h2` in TLS ALPN and does not take up an `h2c` upgrade, so HTTP/2 clients fall
back to HTTP/1.1: a way to test a client over HTTP/1.1 without changing it.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.http2Enabled`
- **Environment variable:** `MOCKSERVER_HTTP2_ENABLED`

### gRPC bidi-streaming enabled

Answers bidirectional-streaming gRPC methods of the loaded descriptors from their expectations, over HTTP/2 and HTTP/3.
With it off, an expectation for such a method answers `501` with `gRPC bidi streaming requires the multiplex pipeline
(grpcBidiStreamingEnabled=true)`. Unary and server-streaming methods work either way. It needs
[gRPC](#grpc-configuration)
with descriptors loaded.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.grpcBidiStreamingEnabled`
- **Environment variable:** `MOCKSERVER_GRPC_BIDI_STREAMING_ENABLED`

## CORS configuration

Two separate rules decide what a browser may do with the server:

- **The control plane** (every `/mockserver/...` path, MCP and metrics included), the dashboard's live log and the
  callback WebSocket answer only the pages they trust, set by
  [`controlPlaneCorsAllowOrigin`](#control-plane-cors-allow-origin).
- **Mocked and proxied responses** carry CORS headers only with
  [`enableCORSForAllResponses`](#enable-cors-for-all-responses) on, and then follow
  [`corsAllowOrigin`](#cors-allow-origin-value) and the other `cors*` settings.

```mermaid
flowchart TD
    accTitle: How the server decides whether a browser page may call its control plane
    A["Request to /mockserver/... with an Origin header"] --> B{"Origin listed in controlPlaneCorsAllowOrigin?"}
    B -- yes --> OK["Answered, origin echoed"]
    B -- "no, or list empty" --> C{"Page on localhost, 127.0.0.1 or [::1]?"}
    C -- yes --> OK
    C -- no --> D{"Page served by this server at a trusted host name?"}
    D -- yes --> OK
    D -- no --> R["403, preflight gets no CORS headers"]
```

### Which pages the control plane trusts

With `controlPlaneCorsAllowOrigin` empty, a page is trusted when it is:

-  on `localhost`, `127.0.0.1` or `[::1]`, any port, `http` or `https`: a front-end dev server on
  `http://localhost:3000`,
  a browser test; or
- served by the same server at the same host and port, such as the dashboard, when the server is reached by
  `localhost`, an IP address, a one-word name (a Docker, Compose or Kubernetes short service name such as
  `http://mockserver:1080`), a name ending in `.svc` or in `.svc.cluster.` and the cluster domain, a name ending in
  `.internal` (Docker's name for the host, an EC2 internal name), or a suffix in
  [`controlPlaneTrustedHostSuffixes`](#control-plane-trusted-host-suffixes).

A page the server serves at any other name, `https://mockserver.example.com` say, is trusted only if listed, even when
the list names other origins: this stops a web site from pointing its own name at the server (DNS rebinding) so that
its page looks like one the server served.

Requests and WebSocket connections from any other page are refused with `403` before anything handles them, whatever
their method, and no expectation can answer them; their preflights get no `Access-Control-Allow-*` headers. That
includes `Origin: null`, sent by sandboxed iframes and pages opened from a file. curl, the client libraries and test
HTTP clients send no `Origin` and are not affected.

To let a page on another host use the control plane (a front-end at `https://app.example.com`, the dashboard pointed at
a server elsewhere), list its origin in `controlPlaneCorsAllowOrigin`. Behind a reverse proxy or ingress that rewrites
`Host`, the dashboard looks like a page on another host: list the address you open it at.

A preflight for a request the control plane serves (any `/mockserver/...` path, or a legacy path such as `/reset` or
`/graphql` with a method served there) is answered by the server under this rule, not by an expectation. An unmatched
preflight for another method on such a legacy path, `POST /graphql` for a mocked GraphQL API say, allows only the method
asked for.

This stops other web sites using the control plane through a visitor's browser, DNS rebinding included. It does not
stop:

- someone who controls your name lookups (a hostile Wi-Fi network, a spoofing machine on the local network, write access
  to your cluster's DNS), who can rebind any trusted name except an IP address or `localhost`;
- rebinding of a public name you chose to trust;
- a site visited in a browser that uses the server as its proxy, as its pages are then same-origin with the server.

Where any of these applies (a laptop on public Wi-Fi, untrusted pages in a browser that can reach the server), turn on
[control plane authentication](control-plane-auth.md) as well.

### Enable CORS for mock-server REST API

Answers CORS preflights (`OPTIONS`) that no expectation matches, on every path, by the
[`corsAllowOrigin`](#cors-allow-origin-value) rule. The first preflight the server answers itself turns it on for good.
The control plane answers its own preflights by [its own rule](#which-pages-the-control-plane-trusts) either way.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.enableCORSForAPI`
- **Environment variable:** `MOCKSERVER_ENABLE_CORS_FOR_API`

### Enable CORS for all responses

Adds CORS headers to mocked and proxied responses, by the [`corsAllowOrigin`](#cors-allow-origin-value) rule.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.enableCORSForAllResponses`
- **Environment variable:** `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES`

### CORS allow origin value

The `access-control-allow-origin` of mocked and proxied responses, with
[`enableCORSForAllResponses`](#enable-cors-for-all-responses) on. Empty echoes the request's `Origin`, and so does
[`corsAllowCredentials`](#cors-allow-credentials-value) `true`, whatever this says. It does not touch the control plane,
the dashboard or the callback WebSocket.

- **Type** string, **default** empty: the request's `Origin`
- **System property and properties-file key:** `mockserver.corsAllowOrigin`
- **Environment variable:** `MOCKSERVER_CORS_ALLOW_ORIGIN`

### Control plane CORS allow origin

The browser origins allowed to use the control plane, the dashboard's live log and the callback WebSocket,
comma-separated: `https://app.example.com, http://ci-browser:8080`. An allowed page gets its origin back in
`access-control-allow-origin`; [Which pages the control plane trusts](#which-pages-the-control-plane-trusts) says what
empty allows. `*` lets every web site read and change the server through its visitors' browsers: use it only where
nothing sensitive can be reached.

- **Type** list of origins, **default** empty: local pages and the server's own
- **System property and properties-file key:** `mockserver.controlPlaneCorsAllowOrigin`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN`

It is set at start: `PUT /mockserver/configuration` ignores it with a warning, so the control plane cannot widen it.

### Control plane trusted host suffixes

More host-name endings at which a page the server serves itself, such as the dashboard, may use the control plane:
`corp.example, k8s.example`. Use it for a cluster domain other than `cluster.local`, or a private name such as
`mockserver.corp.example`.

- **Type** list, **default** empty
- **System property and properties-file key:** `mockserver.controlPlaneTrustedHostSuffixes`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES`

- A suffix covers the names below it, not itself; `corp.example`, `.corp.example` and `*.corp.example` are the same.
- A public suffix under which anyone can register a name (`com`, `co.uk`, `github.io`) trusts nothing and logs an error
  at start; any other unusable entry logs a warning.
- List only names public DNS cannot resolve: a site that can point a listed name at the server can use the control
  plane through its visitors. Someone who controls your network's lookups can still rebind a private name, so use
  authentication where that matters.
- It is set at start; `PUT /mockserver/configuration` ignores it with a warning.

### CORS allow methods value

The `access-control-allow-methods` of a CORS response. Empty sends `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT,
PATCH, TRACE`; set it only to narrow the list.

- **Type** string, **default** empty: `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`
- **System property and properties-file key:** `mockserver.corsAllowMethods`
- **Environment variable:** `MOCKSERVER_CORS_ALLOW_METHODS`

### CORS allow headers value

The headers a CORS response always allows and exposes, in `access-control-allow-headers` and
`access-control-expose-headers`; the headers a preflight asks for (`access-control-request-headers`) are added to them.
Empty, it sends back what the preflight asked for, or, when it asked for nothing, `Allow, Content-Encoding,
Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization`.

- **Type** string, **default** empty
- **System property and properties-file key:** `mockserver.corsAllowHeaders`
- **Environment variable:** `MOCKSERVER_CORS_ALLOW_HEADERS`

### CORS allow credentials value

The `access-control-allow-credentials` of a CORS response. When `true`, `access-control-allow-origin` echoes the
request's `Origin` rather than [`corsAllowOrigin`](#cors-allow-origin-value), as credentials require.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.corsAllowCredentials`
- **Environment variable:** `MOCKSERVER_CORS_ALLOW_CREDENTIALS`

### CORS max age value

The `access-control-max-age`, in seconds: how long a browser may cache a preflight answer. `0` asks it not to; raise it
to cut the preflights a browser client sends to a long-running server.

- **Type** integer (seconds), **default** `0`
- **System property and properties-file key:** `mockserver.corsMaxAgeInSeconds`
- **Environment variable:** `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS`

## Default response headers configuration

### Default response headers

Headers added to every response the server sends (mocked, forwarded and proxied responses, the control plane and the
dashboard) when the response does not already have a header of that name, ignoring case; a header the expectation sets
always wins. Use it for organisation-wide headers such as a build or trace id.

- **Type** string, **default** empty: none added
- **System property and properties-file key:** `mockserver.defaultResponseHeaders`
- **Environment variable:** `MOCKSERVER_DEFAULT_RESPONSE_HEADERS`

The value is `name=value` pairs separated by `|`: only `|` separates headers, so a value may hold commas
(`Cache-Control=no-cache, no-store`), and only the first `=` of a pair splits name from value. Spaces around names and
values are trimmed. For example `X-Served-By=inventory-mock|X-Build=2026.12`.

## Template restriction configuration

What response and forward templates may do, and what happens when one fails. [Response
templates](response-templates.md) describes the templates.

### Allow only specific classes in javascript templates

JavaScript templates need a JavaScript engine, which the server does not include: a JavaScript template fails, and
this setting and the other `javascript*` settings are accepted, named in the start-up warning
`JVM-only settings have no effect in mock-server: [...]`, and do nothing.

Set at start-up only: `PUT /mockserver/configuration` and a client's `updateConfiguration` leave it unchanged and log a warning; the value stays readable in `GET /mockserver/configuration`.

- **Type** list of class names, **default** empty
- **System property and properties-file key:** `mockserver.javascriptAllowedClasses`
- **Environment variable:** `MOCKSERVER_JAVASCRIPT_ALLOWED_CLASSES`

### Disable classes in javascript templates

Accepted and does nothing (see [above](#allow-only-specific-classes-in-javascript-templates)). Set at start-up only, as above.

- **Type** list of class names, **default** empty
- **System property and properties-file key:** `mockserver.javascriptDisallowedClasses`
- **Environment variable:** `MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES`

### Restrict content allowed in javascript templates

Accepted and does nothing (see [above](#allow-only-specific-classes-in-javascript-templates)).

- **Type** list of strings, **default** empty
- **System property and properties-file key:** `mockserver.javascriptDisallowedText`
- **Environment variable:** `MOCKSERVER_JAVASCRIPT_DISALLOWED_TEXT`

### JavaScript template execution timeout

Accepted and does nothing (see [above](#allow-only-specific-classes-in-javascript-templates)).

- **Type** integer (milliseconds), **default** `5000`
- **System property and properties-file key:** `mockserver.javascriptTemplateExecutionTimeout`
- **Environment variable:** `MOCKSERVER_JAVASCRIPT_TEMPLATE_EXECUTION_TIMEOUT`

### Velocity template execution timeout

The longest a Velocity template may run, in milliseconds. When time is up the template stops with a timeout error at its
next `#foreach` iteration, macro call, `#parse`, `#evaluate` or use of a `#define` block, so an endless loop (over
`[1..2147483647]`, or nested loops), a recursive macro or a chain of blocks cannot hold a template thread. One slow call
inside the template (a backtracking regex, a walk over a huge range) cannot be stopped part way, and the limit is on
time, not memory. `0` or less removes the limit.

- **Type** integer (milliseconds), **default** `5000`
- **System property and properties-file key:** `mockserver.velocityTemplateExecutionTimeout`
- **Environment variable:** `MOCKSERVER_VELOCITY_TEMPLATE_EXECUTION_TIMEOUT`

### Answer a failed template with a 500

A response or forward template that fails (it throws, does not parse, times out, or produces something that is not a
valid response or request) answers `500 Internal Server Error` with `x-mockserver-template-error: true` and the error as
a plain-text body: the template's line and column and a hint when the engine gives them, or the list of what is wrong
with the output. The same holds for the response template of a forward with overrides.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.templateFailureAsServerError`
- **Environment variable:** `MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR`

With it off, the error goes only to the log, and the request gets:

| What failed | Answer |
| --- | --- |
| a response or forward template that throws | `404 Not Found`, like a request nothing matched |
| a response template whose output is not a valid response | `404 Not Found` |
| a forward template whose output is not a valid request | `502 Bad Gateway` |
| a forward's response template that throws | `502 Bad Gateway` |
| a forward's response template whose output is not valid | the upstream's response, unchanged |

The `500` body can quote the template or its output: turn it off when callers of the mock must not see template
details, or when tests expect the `404`.

### Disable class loading in velocity templates

Velocity templates cannot load Java classes (through `$request.class.classLoader.loadClass(...)` and the like), which
would let anyone who can create an expectation run commands on the host. Values from the request, `$uuid`, `$now`,
`$faker`, and the `$json`, `$xml` and `$math` tools all work. Templates stay sandboxed whatever the value: `false` logs
a
warning that it would need a JVM, and is named in the start-up warning. Set at start-up only: `PUT /mockserver/configuration`
and a client's `updateConfiguration` leave it unchanged and log a warning; the value stays readable in
`GET /mockserver/configuration`.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.velocityDisallowClassLoading`
- **Environment variable:** `MOCKSERVER_VELOCITY_DISALLOW_CLASS_LOADING`

### Restrict content allowed in velocity templates

Comma-separated text that a Velocity template must not contain. Each entry is a plain, case-sensitive substring (not a
regex); a template containing one is refused before it runs. A second line of defence beside the sandbox, for example
against `request.class`.

- **Type** list of strings, **default** empty: no restriction
- **System property and properties-file key:** `mockserver.velocityDisallowedText`
- **Environment variable:** `MOCKSERVER_VELOCITY_DISALLOWED_TEXT`

### Restrict content allowed in mustache templates

The same for Mustache templates. `{{{,{{&` refuses both forms that render a value unescaped, for templates that must
never emit raw output.

- **Type** list of strings, **default** empty: no restriction
- **System property and properties-file key:** `mockserver.mustacheDisallowedText`
- **Environment variable:** `MOCKSERVER_MUSTACHE_DISALLOWED_TEXT`

### Template faker seed

Seeds the templates' `faker` helper (Velocity `$faker`, Mustache `{{faker.*}}`) so the same renders, in the same order,
give the same values on every run: stable generated fixtures. `0` leaves it unseeded, random on every render. The
sequence is most reproducible when fixtures are generated one after another.

- **Type** integer, **default** `0` (random)
- **System property and properties-file key:** `mockserver.templateFakerSeed`
- **Environment variable:** `MOCKSERVER_TEMPLATE_FAKER_SEED`

### Template system value allow list

The environment variables and system properties a template may read with the `systemValue` helper (Velocity
`$systemValue.env('APP_REGION')`, Mustache `{{#systemValue.env}}APP_REGION{{/systemValue.env}}`, and `property` in place
of `env` for a system property).

- **Type** list of names, **default** empty: templates read nothing
- **System property and properties-file key:** `mockserver.templateSystemValueAllowList`
- **Environment variable:** `MOCKSERVER_TEMPLATE_SYSTEM_VALUE_ALLOW_LIST`

- Entries are exact names (`APP_REGION`) or prefixes ending in `*` (`APP_*`), case-sensitive. A `*` elsewhere, or alone,
  is ignored with a warning, so there is no "allow everything".
- One list covers both kinds, so `app.*` also allows an environment variable of that name (on Windows, in any case).
- A name not on the list reads as empty, exactly as an unset one, and logs one warning naming it; a template cannot
  list names or values.
- Whatever the list says, templates never read the server's own settings: names starting with `mockserver.` or
  `MOCKSERVER_` in any case, and `javax.net.ssl.keyStorePassword` and `javax.net.ssl.trustStorePassword`. An entry that
  covers them is reported at start.
- Anyone who can create expectations can return these values, and anyone who can call the mock or read its log or
  dashboard can then read them: never list secrets, avoid broad prefixes such as `java.*`, prefer exact names. A
  non-empty list logs a warning at every start naming what templates can read.
- It is set at start; `PUT /mockserver/configuration` ignores it with a warning.

Of the system properties a JVM supplies, `user.home`, `user.dir` and `user.name` are worked out as a JVM would; in the
image, which has no user entry and no working directory, they read `?` (or `HOME` when set), `/` and `?`.

## Initialization and persistence configuration

Expectations loaded at start, and what the server writes to disk. [Initializing
expectations](initializing-expectations.md) and [Persisting expectations](persisting-expectations.md) show them in
use.

### Expectation initialization class

The name of a class that creates expectations at start. The server loads no Java classes: the name is looked up among
the [callback plugins](../callback-plugins.md), and one no plugin provides is named in the start-up warning
`JVM-only settings have no effect in mock-server: [...]`. For expectations in a file, use
[`initializationJsonPath`](#expectation-initialization-json-file-path).

- **Type** string (class name), **default** none
- **System property and properties-file key:** `mockserver.initializationClass`
- **Environment variable:** `MOCKSERVER_INITIALIZATION_CLASS`

### Expectation initialization JSON file path

A JSON file of expectations to create at start: an array of expectations in the [REST API's form](api.md), as
`PUT /mockserver/expectation` takes them. A glob pattern loads several files. `mock-server run --init <path>` sets it.
Set before the server starts (startup only): `PUT /mockserver/configuration` and a client's `updateConfiguration` leave it
unchanged and log a warning, and `GET /mockserver/configuration` keeps showing the value the server started with. To
load more expectations while the server runs, send them to `PUT /mockserver/expectation`.

- **Type** string (path or glob), **default** none
- **System property and properties-file key:** `mockserver.initializationJsonPath`
- **Environment variable:** `MOCKSERVER_INITIALIZATION_JSON_PATH`

```bash nocheck
MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json mock-server run -p 1080
```

### Expectation initialization OpenAPI file path

An OpenAPI v3 specification, YAML or JSON, to turn into expectations at start: one per operation, answering with
examples drawn from its schemas. A glob pattern loads several ([Initializing
expectations](initializing-expectations.md)).
`mock-server run --openapi <spec>` and `mock-server openapi <spec>` set it.
Set before the server starts (startup only): `PUT /mockserver/configuration` and a client's `updateConfiguration` leave it
unchanged and log a warning, and `GET /mockserver/configuration` keeps showing the value the server started with. To
add the operations of a specification while the server runs, send it to `PUT /mockserver/openapi`.

- **Type** string (path, URL or glob), **default** none
- **System property and properties-file key:** `mockserver.initializationOpenAPIPath`
- **Environment variable:** `MOCKSERVER_INITIALIZATION_OPENAPI_PATH`

### Watch expectation initialization files

Polls the initialization JSON and OpenAPI files and applies changes: expectations are created, updated or removed by
their key. `--watch` on the command line sets it.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.watchInitializationJson`
- **Environment variable:** `MOCKSERVER_WATCH_INITIALIZATION_JSON`

New expectations are created in the file's order, but reordering existing ones does not change the order they are
matched in. When two expectations share an `id`, in one file or across files, the last one is kept, in the place of the
first; `mock-server lint` reports each such replacement as `DUPLICATE_ID`.

### Watch expectation initialization files poll period

How often, in milliseconds, watched files are read for changes. Lower is quicker to reload, higher reads less. `0` or
less counts as `1`.

- **Type** integer (milliseconds), **default** `5000` (5 seconds)
- **System property and properties-file key:** `mockserver.watchInitializationJsonPollPeriodMillis`
- **Environment variable:** `MOCKSERVER_WATCH_INITIALIZATION_JSON_POLL_PERIOD_MILLIS`

### Fail on initialization error

Stops the server from starting when an initializer fails (a malformed JSON or OpenAPI file, an initializer class that
cannot be found), rather than logging one `WARN` and starting without those expectations, which in CI or Kubernetes can
go unnoticed.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.failOnInitializationError`
- **Environment variable:** `MOCKSERVER_FAIL_ON_INITIALIZATION_ERROR`

An invalid expectation in an otherwise valid JSON file (a `statusCode` outside 100 to 999, say) is skipped with a
`WARN` naming its position, id and path, and the rest loads; with this on, it stops the start too. For initializers that
are slow but valid, wait on the readiness probe `GET /mockserver/ready`, which answers `503` until they finish and `200`
after.

### Persist expectations as JSON

Writes the active expectations to a JSON file each time they change (added, cleared, expired), so a restart can load
them again. `mock-server run --persist <path>` turns it on and sets the path.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.persistExpectations`
- **Environment variable:** `MOCKSERVER_PERSIST_EXPECTATIONS`

When the file written is also the file loaded at start (the same path as `initializationJsonPath`, or a file a cloud
blob store restores), an expectation in it that failed to load would vanish at the first save. So before that save the
server copies the file once to `<file>.invalid-entries-<timestamp>.bak` beside it and logs a `WARN` naming the copy:
fix the expectations there and copy them back. If the copy cannot be written, the server logs an error, does not save
over the file, and tries again at the next save.

### Persisted expectations file path

Where [`persistExpectations`](#persist-expectations-as-json) writes. Set it before start: a
`PUT /mockserver/configuration` with another value is ignored with a warning, so a caller of the API cannot choose where
the server writes.

- **Type** string (path), **default** `persistedExpectations.json`
- **System property and properties-file key:** `mockserver.persistedExpectationsPath`
- **Environment variable:** `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH`

### Persist recorded expectations as JSON

Writes the expectations recorded from proxied traffic to a JSON file, updated with each forwarded request. Loaded at
start with [`initializationJsonPath`](#expectation-initialization-json-file-path), it replays the recorded traffic as
mocks ([Record and replay](record-and-replay.md)).

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.persistRecordedExpectations`
- **Environment variable:** `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS`

### Persisted recorded expectations file path

Where [`persistRecordedExpectations`](#persist-recorded-expectations-as-json) writes. Set before start; a `PUT` cannot
change it.

- **Type** string (path), **default** `persistedRecordedExpectations.json`
- **System property and properties-file key:** `mockserver.persistedRecordedExpectationsPath`
- **Environment variable:** `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH`

### Persist recorded requests to disk (NDJSON)

Appends every exchange, proxied (`FORWARDED_REQUEST`) and mocked (`EXPECTATION_RESPONSE`), to an NDJSON file as it
completes: one compact JSON object, request and response, per line. Lines are written in small batches: when the server
has caught up with recording, before an import from disk reads the file, and at shutdown, so a hard kill loses at most
the last few KB. The file is opened for appending and survives restarts, so it keeps the whole history while the event
log in memory evicts old entries.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.persistRecordedRequestsToDisk`
- **Environment variable:** `MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK`

Bodies are written whole, before [`maxLoggedBodyBytes`](#maximum-logged-body-bytes-per-entry) cuts the copy in memory.
[Proxying LLM and large-body traffic](#proxying-llm--large-body-traffic-without-oom) pairs it with
[`maxEventLogSizeInBytes`](#maximum-event-log-size-in-bytes).

### Persisted recorded requests file path

Where [`persistRecordedRequestsToDisk`](#persist-recorded-requests-to-disk-ndjson) appends. A new session extends the
same file: truncate it yourself between sessions to start afresh. Set before start; a `PUT` cannot change it.

- **Type** string (path), **default** `recordedRequests.ndjson`
- **System property and properties-file key:** `mockserver.persistedRecordedRequestsPath`
- **Environment variable:** `MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH`

## Verification configuration

### Maximum number of requests to return in verification failure

The most recorded requests a failed verification lists one by one; past it, the message does not list them.

- **Type** integer, **default** `10`
- **System property and properties-file key:** `mockserver.maximumNumberOfRequestToReturnInVerificationFailure`
- **Environment variable:** `MOCKSERVER_MAXIMUM_NUMBER_OF_REQUESTS_TO_RETURN_IN_VERIFICATION_FAILURE`

The environment variable's name says `REQUESTS`, unlike the property's.

## Proxying configuration

How the server forwards requests and proxies traffic: what it proxies, how it connects upstream, and what it does when
the upstream fails. [Proxying](proxy.md) covers the tasks.

```mermaid
flowchart TD
    accTitle: What the server does with a request no expectation matches
    A["Request matches no expectation"] --> B{"proxyPass prefix matches?"}
    B -- yes --> F["Forward to the mapping's target"]
    B -- no --> C{"Port forwarding: proxyRemotePort set?"}
    C -- yes --> G["Forward to proxyRemoteHost:proxyRemotePort"]
    C -- no --> D{"attemptToProxyIfNoMatchingExpectation and Host names another server?"}
    D -- yes --> H["Proxy to the Host it names"]
    D -- no --> N["404"]
```

### Proxy setup — generate unique secure CA

Generates the server's own certificate authority, a key pair unique to it, on first start and saves it in
[`directoryToSaveDynamicSSLCertificate`](#directory-to-save-dynamic-inbound-certificate-authority-x509-and-private-key),
in place of the built-in CA, whose private key is public. It is the same as
[`dynamicallyCreateCertificateAuthorityCertificate`](#dynamically-create-inbound-certificate-authority-x509), named for
proxy set-ups. Use it for anything shared, long-lived or used by a team. `mock-server run --proxy-setup` sets it and
prints the set-up block below.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.proxySetup`
- **Environment variable:** `MOCKSERVER_PROXY_SETUP`

`GET /mockserver/proxyConfiguration` returns the CA certificate and the proxy settings whenever asked, however the
server was started.

### Proxy setup logging — print copy-paste block at startup

Prints a "Proxy Setup" block at start: the absolute path of the CA certificate and the variables to export
(`HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE`), as Unix `export` lines and PowerShell
`$env:` lines, ready to paste. With it on, the server also writes the CA certificate to `mockserver-ca.pem` in the
certificate directory at start; with it off, it writes the file on the first `GET /mockserver/proxyConfiguration`.

- **Type** boolean, **default** `false`; the binary and the image turn it on when they start the server
- **System property and properties-file key:** `mockserver.proxySetupLogging`
- **Environment variable:** `MOCKSERVER_PROXY_SETUP_LOGGING`

A server a test suite starts through `ClientAndServer` stays quiet unless you set it.

### Attempt to proxy request if no matching expectation

When no expectation matches and the request's `Host` names another server, not one of the server's own addresses
(`localhost`, `127.0.0.1`, the machine's name), the server proxies the request there; an unreachable upstream
(refused, TLS error, timeout) gives `502 Bad Gateway`. A request that is not for another host gets `404`. With it
off, an unmatched request always gets `404` unless the server runs as a proxy (port forwarding, `proxyPass`).

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.attemptToProxyIfNoMatchingExpectation`
- **Environment variable:** `MOCKSERVER_ATTEMPT_TO_PROXY_IF_NO_MATCHING_EXPECTATION`

The default is planned to become `false` in a future major release; until you set it, the server logs a warning at
start saying so. If you use the server as a proxy, set it to `true`.

### Binary proxying

Not a setting: how the server relays a binary (non-HTTP) connection when its upstream is fixed (port forwarding with
`proxyRemotePort`, a PROXY protocol header, or transparent proxying).

- **One upstream connection per client connection**, open as long as the client's, even when idle; bytes pass both ways
  as they arrive. A session protocol (a database login followed by queries) works, and so does a server that sends data
  unasked.
- **No answer deadline.** A client whose upstream never answers stays connected until one side closes; TCP keep-alive
  ([`forwardSocketKeepAlive`](#forward-upstream-tcp-keepalive)) still notices an upstream that has gone.
- **Closing.** When the upstream closes, the server passes on what it sent and closes the client's connection. When the
  client closes, the server delivers what the client sent and closes the upstream; an upstream that has stopped reading
  is closed 5 seconds later regardless.
- **Back-pressure.** Neither side is buffered for the other: the server stops reading the faster side until the slower
  catches up, so a client that does not read its replies is not read. It also stops when more than 64 messages wait to
  be reported to a binary proxy listener. Nothing is dropped. An upstream that takes nothing for
  [`responseWriteStallTimeoutMillis`](#response-write-stall-timeout) has both connections closed.
- **The log** gets a "returning binary response" entry for each read from the upstream, including reads that answer no
  message.
- **A binary proxy listener** is told of each client message as soon as it is read, in order, on its own thread. The
  response it gets completes with the upstream's first bytes after that message, or `null` if the client's next message
  or a close comes first; other upstream bytes go to its `onUpstreamMessage`, if it has one.
-  **Refusals.** An upstream address that
  [`forwardProxyBlockPrivateNetworks`](#block-forwarding-to-private-networks-ssrf-protection)
  blocks, or an unreachable upstream, closes the client's connection with a warning.
- **TLS part way through** (PostgreSQL's `sslmode=require`): the `SSLRequest` goes upstream in the clear and the answer
  comes back; when the client starts TLS, the server answers with its own certificate and starts TLS with the upstream
  on
  the same connection. It checks the upstream's certificate as for any forward
  ([`forwardProxyTLSX509CertificatesTrustManagerType`](#outbound-trusted-certificates-group), whose default `ANY`
  accepts any certificate: use `JVM` or `CUSTOM` to verify it), and presents
  [`forwardProxyPrivateKey`](#fixed-outbound-client-private-key) and its chain if the upstream asks for a client
  certificate. A failed handshake, or one longer than
  [`socketConnectionTimeout`](#maximum-socket-connection-timeout-in-millis),
  closes both connections with a warning.
- **TLS from the first byte** works the same way: one upstream connection that starts with TLS, with the same checks.
- **Through an upstream proxy**, the one upstream connection is a tunnel: SOCKS5 for `forwardSocksProxy`, HTTP `CONNECT`
  for `forwardHttpsProxy` or `forwardHttpProxy` (`forwardHttpsProxy` when both are set), with
  [`forwardProxyAuthenticationUsername`](#proxy-authentication-username-for-forwarded-requests) and the password if set.
  A host in [`noProxyHosts`](#hosts-that-bypass-proxy) is reached directly. If the proxy refuses the tunnel (`407`, say)
  or cannot be reached, the client's connection is closed and the warning names the proxy, its setting and its answer.
- **The name sent upstream over TLS** (as SNI, and checked against the certificate with host-name verification on) is
  the upstream's host name; when only its address is known (a PROXY header, transparent proxying, an address in
  `proxyRemoteHost`), it is the name the client sent, if any.

`forwardBinaryRequestsUseSingleConnection` and `forwardBinaryRequestsWithoutWaitingForResponse` no longer exist: set as
a
system property, environment variable or properties-file key, each is ignored with one warning at start; in a JSON
configuration file, silently.

**PostgreSQL through the server** works with `sslmode=require`. The client sees the server's certificate, not the
database's, so:

- **SCRAM channel binding** (`SCRAM-SHA-256-PLUS`, which recent clients use when offered over TLS) fails. Turn it off in
  the client (`channelBinding=disable` for JDBC, `channel_binding=disable` for libpq and `psql`), or give the server the
  database's certificate and key: [`privateKeyPath`](#fixed-inbound-private-key),
  [`x509CertificatePath`](#fixed-inbound-x509-certificate-chain), and
  [`certificateAuthorityCertificate`](#fixed-inbound-certificate-authority-x509-certificate-chain) set to the CA that
  signed it.
- **Client certificates** do not pass through: a database using `cert` authentication sees the server's client
  certificate.
- PostgreSQL 17's direct TLS (`sslnegotiation=direct`) is not supported.

Not supported: protocols where the server speaks first (MySQL, SMTP) unless
[`forwardBinaryServerFirstWaitMillis`](#forward-binary-server-first-wait) is set, since a connection is known to be
binary only once the client sends something; and binary connections inside a `CONNECT` or SOCKS tunnel through the
server.

### Match binary expectations when proxying

On a relayed binary connection, each client message is matched against the binary expectations: one whose bytes equal
an expectation's is answered with its binary response and, by default, not sent upstream; every other message is
forwarded. With no binary expectations, everything is forwarded. With it off, nothing is matched.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.matchBinaryExpectationsWhenProxying`
- **Environment variable:** `MOCKSERVER_MATCH_BINARY_EXPECTATIONS_WHEN_PROXYING`

It lets a test use a real server for most of a session and fake one part: with a PostgreSQL client in simple query
mode and autocommit, a canned result for one `SELECT`, an error for one `INSERT` (with `Times.once()`, so the retry
reaches the database), or no reply at all to one query to test the client's timeout. It covers every relayed binary
connection, through an upstream proxy's tunnel included. Keep it on only if binary expectations you register are meant
to answer proxied messages.

What happens upstream is chosen per expectation, by the binary response's `upstream`:

| `upstream` | The server |
| --- | --- |
| `ANSWER_ONLY` (default) | writes the binary response; the message is not forwarded |
| `ANSWER_AND_FORWARD` | writes the binary response and forwards the message (an `INSERT` really happens); the upstream's reply is dropped |
| `FORWARD_AND_REPLACE` | forwards the message and, when the upstream's reply has ended, writes the binary response in its place; with a `delay`, no sooner than that after the message, holding later upstream replies behind it |

In JSON the mode is a field of the binary response: `"binaryResponse": {"binaryData": "<base64>", "upstream":
"FORWARD_AND_REPLACE"}`; the Java client's
`binaryResponse(bytes).withUpstream(BinaryResponse.Upstream.FORWARD_AND_REPLACE)`
sets the same.

The last two need [`binaryMessageFraming`](#binary-message-framing) `POSTGRESQL`, to know where a reply ends: at
`ReadyForQuery` for a simple `Query`; for an extended-query batch (`Parse`, `Bind`, `Describe`, `Execute` up to
`Sync`), at the `ReadyForQuery` after the `Sync`, so an expectation on the batch's `Parse` drops or replaces the reply
to the whole batch (give the replacement every message the client expects, `ParseComplete` to `ReadyForQuery`; for a
client that sends `Flush` and waits before `Sync`, use `ANSWER_AND_FORWARD`). `CopyData`, `Terminate` and other
messages without a reply have nothing to drop; a replacement for one is written once the replies before it end. Without
that framing, either mode is answered as `ANSWER_ONLY` with one warning per connection. Without an upstream, every
match is `ANSWER_ONLY`.

Before relying on it:

- **The upstream never sees an `ANSWER_ONLY` message**, so the canned reply must fit the upstream's real state. For
  PostgreSQL: reply with the session's real transaction status (`ReadyForQuery` with `I` outside a transaction); do not
  answer statements later ones depend on (`BEGIN`, `SET`, `PREPARE`, a named `Parse`); do not answer start-up,
  authentication or `SSLRequest`.
- **The bytes must be exact.** Without framing, what is read in one go is one message: two messages sent together are
  one, a large message may arrive in parts. Bytes that differ do not match and are forwarded unchanged, so the session
  goes on but the real server answers: check in the test that the expectation matched. To get the exact bytes, run the
  client through the server once and copy the message from the log.
- **Ordering.** Upstream replies reach the client in the upstream's order, the server's in the order of their messages,
  but nothing orders the two against each other; a client that waits for each reply is not affected. When the server
  writes a reply while a forwarded message is still unanswered, it logs a warning that they may arrive out of order.
  An upstream reply is not held behind a delayed answer, except behind a `FORWARD_AND_REPLACE` replacement.
- An expectation whose action is not a binary response does not answer a proxied message: the message is forwarded,
  with a warning. One with an empty binary request, or with `not`, matches every (or nearly every) message.
- An answered message is logged as in plain mocking and is not reported to a binary proxy listener; a connection whose
  messages are all answered opens no upstream connection. Messages forwarded with `ANSWER_AND_FORWARD` or
  `FORWARD_AND_REPLACE` are reported with what the upstream sent; an upstream message that arrives while a reply is
  dropped (a notice, say) is dropped with it.
- **Cost.** A relayed message is matched only when it could match: a binary expectation has exactly its bytes, or a
  binary expectation without bytes, with `not`, or a conditional one exists. Other messages are forwarded unmatched and
  add no match entries; the log still shows each message received and forwarded.

### Forward binary server first wait

How long, in milliseconds, the server waits for a client's first byte before it takes the connection as binary and
connects upstream, for protocols where the server speaks first (MySQL, SMTP, FTP): the client waits for a greeting that
would otherwise never come. After the wait, the server opens the upstream connection and passes the greeting, and all
that follows, to the client. A few hundred milliseconds is usually enough. `0` waits for the client.

- **Type** integer (milliseconds), **default** `0` (wait for the client)
- **System property and properties-file key:** `mockserver.forwardBinaryServerFirstWaitMillis`
- **Environment variable:** `MOCKSERVER_FORWARD_BINARY_SERVER_FIRST_WAIT_MILLIS`

It applies only where the upstream is fixed (port forwarding, a PROXY protocol header, transparent proxying), through an
upstream proxy too, and does nothing with [`assumeAllRequestsAreHttp`](#assume-all-requests-are-http) on. A client that
connects and sends HTTP only after the wait, as a pool that opens connections ahead of use does, is relayed as binary
and
its requests are not matched: leave it at `0` on a port that serves such clients.

### Reuse upstream connections (connection pooling)

Keeps idle keep-alive upstream connections, per host, port and scheme, and reuses them for the next request: no repeated
TCP and TLS handshakes, more throughput when forwarding to the same upstream, and no running out of local ports under
sustained forwarding. With it off, each forward opens a connection and closes it after the response.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.forwardConnectionPoolEnabled`
- **Environment variable:** `MOCKSERVER_FORWARD_CONNECTION_POOL_ENABLED`

HTTP/1.1 keep-alive and HTTP/2 connections are pooled (HTTP/2 with a new stream per request, so a client that speaks
HTTP/2 through a `CONNECT` tunnel does not open an upstream connection per request). HTTP/3, binary forwarding,
streamed responses and connections through an upstream proxy's tunnel are not. A connection goes back to the pool only
when it is clean: nothing left undecoded after the response. One the upstream closed, that answered
`Connection: close`, or that returned something that is not valid HTTP (as an `error` action does) is never reused.

### Maximum idle pooled connections per upstream

The most idle connections kept per upstream; more are closed rather than pooled, so the pool never blocks. Values below
`1` count as `1`.

- **Type** integer, **default** `8`
- **System property and properties-file key:** `mockserver.forwardConnectionPoolMaxIdlePerKey`
- **Environment variable:** `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_IDLE_PER_KEY`

### Idle pooled connection timeout in millis

How long an idle pooled connection is kept before it is closed, in milliseconds. `0` keeps it until the upstream closes
it. Keep it below the upstream's or a NAT's idle window, so connections are closed before they are silently dropped.

- **Type** integer (milliseconds), **default** `30000`
- **System property and properties-file key:** `mockserver.forwardConnectionPoolIdleTimeoutMillis`
- **Environment variable:** `MOCKSERVER_FORWARD_CONNECTION_POOL_IDLE_TIMEOUT_MILLIS`

### Keep pooled connections warm under sustained load

After a burst, the pool keeps at most
[`forwardConnectionPoolMaxIdlePerKey`](#maximum-idle-pooled-connections-per-upstream)
connections and closes the rest. At very high rates against a fast upstream (answers well under a millisecond), requests
are sent faster than connections come back, so each opens a new one and the surplus is closed again: throughput is
capped by connection set-up. With this on, released connections are kept, up to
[`forwardConnectionPoolMaxTotalPerKey`](#maximum-warm-pooled-connections-per-upstream), so the pool grows to the
concurrency and is reused; idle ones still close after the idle timeout. Use it for sustained forwarding or load
injection against a fast upstream.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.forwardConnectionPoolKeepAlive`
- **Environment variable:** `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE`

### Maximum warm pooled connections per upstream

The most connections kept warm per upstream with
[`forwardConnectionPoolKeepAlive`](#keep-pooled-connections-warm-under-sustained-load)
on; never below `forwardConnectionPoolMaxIdlePerKey`.

- **Type** integer, **default** `2000`
- **System property and properties-file key:** `mockserver.forwardConnectionPoolMaxTotalPerKey`
- **Environment variable:** `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_TOTAL_PER_KEY`

### Forward upstream TCP keepalive

Turns on TCP keep-alive (`SO_KEEPALIVE`) for upstream connections, so the operating system notices a dead or half-open
upstream sooner (useful on long or streamed requests) and NAT and firewall mappings stay alive while a pooled
connection waits. On Linux the timers are set from the three settings below, so a dead peer is found in about two
minutes rather than the system's usual two hours; elsewhere, the system's timers apply. It costs an occasional probe on
an
idle connection.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.forwardSocketKeepAlive`
- **Environment variable:** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE`

### Forward upstream TCP keepalive idle seconds

How long, in seconds, an upstream connection is idle before the first probe. Linux only; values below `1` count as `1`.

- **Type** integer (seconds), **default** `60`
- **System property and properties-file key:** `mockserver.forwardSocketKeepAliveIdleSeconds`
- **Environment variable:** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_IDLE_SECONDS`

### Forward upstream TCP keepalive interval seconds

Seconds between probes once probing has started. Linux only; values below `1` count as `1`.

- **Type** integer (seconds), **default** `15`
- **System property and properties-file key:** `mockserver.forwardSocketKeepAliveIntervalSeconds`
- **Environment variable:** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_INTERVAL_SECONDS`

### Forward upstream TCP keepalive probe count

Unanswered probes after which the connection is closed. Linux only; values below `1` count as `1`. With the defaults, a
dead peer is found about 60 + 4 × 15 = 120 seconds after it goes quiet.

- **Type** integer, **default** `4`
- **System property and properties-file key:** `mockserver.forwardSocketKeepAliveCount`
- **Environment variable:** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_COUNT`

### Forward upstream requests using HTTP/2

Forwards a request that arrived over HTTP/2 over HTTP/2 too; otherwise every forward is HTTP/1.1. HTTP/2 is negotiated
with ALPN over TLS only: a plain-HTTP request is forwarded over HTTP/1.1 either way. HTTP/2 upstream connections are
pooled like HTTP/1.1 ones.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.forwardProxyHttp2Enabled`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_HTTP2_ENABLED`

### Upgrade forwarded requests to HTTP/2

Offers HTTP/2 to the upstream for every TLS forward, even when the client spoke HTTP/1.1, and falls back to HTTP/1.1 if
the upstream does not take it. Some upstreams send a streamed (server-sent events) response's head at once over HTTP/2
but hold it back over HTTP/1.1; over HTTP/2 the server can pass the head on at once. It applies to `forward`
expectations
and to the HTTPS proxy path, so it is the setting to use when recording a tool such as a coding-assistant CLI whose
backend holds its stream head back over HTTP/1.1, which otherwise shows as a streaming header timeout. Plain-HTTP
requests stay HTTP/1.1; streamed HTTP/2 connections are not pooled.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.forwardProxyHttp2Upgrade`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_HTTP2_UPGRADE`

### Forward loop limit

How many times the server forwards the same request before it calls it a loop. A forward, a `proxyPass` mapping or a
forwarded WebSocket upgrade that leads back to the server itself would match again on every hop, each opening a
connection, until ports or files run out.

- **Type** integer, **default** `10`
- **System property and properties-file key:** `mockserver.forwardLoopMaxHops`
- **Environment variable:** `MOCKSERVER_FORWARD_LOOP_MAX_HOPS`

Each forward adds an `x-mockserver-forwarded-by` header with an identifier of the server, random and new at each start.
A request this server has already forwarded this many times gets `508 Loop Detected`, with a body saying why and what to
check. A server counts only its own entries, so chains of servers work, and so does a deliberate forward back to the
server (to a path another expectation answers), up to the limit. The upstream sees the header; recorded expectations
leave it out. `0` sends no header and turns detection off, for upstreams that reject unknown headers.

### Retry forwarded requests on transient failure

How many times a forwarded or proxied request is retried after a transient failure: a refused or reset connection, a
timeout, or `502`, `503` or `504` from the upstream. Only idempotent methods (`GET`, `HEAD`, `OPTIONS`, `PUT`,
`DELETE`, `TRACE`) are retried, never `POST` or `PATCH`. `0` sends each request once.

- **Type** integer, **default** `0`
- **System property and properties-file key:** `mockserver.forwardProxyRetryCount`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_RETRY_COUNT`

Not retried, since a retry would fail the same way or repeat a request the upstream already has: a forward the server
cannot set up from its own configuration (an outbound key that is not valid PEM), an upstream answer that is not
readable HTTP (the client gets `502` naming why), and an upstream proxy that cannot be reached (its name does not
resolve, or it refuses or ignores the connection), which logs a warning naming the proxy the first time.

### Retry back-off in millis

The base wait between retries, in milliseconds; it grows with each attempt (one base, then two, and so on). `0` retries
at once.

- **Type** integer (milliseconds), **default** `100`
- **System property and properties-file key:** `mockserver.forwardProxyRetryBackoffMillis`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_RETRY_BACKOFF_MILLIS`

### Upstream circuit breaker

A breaker per upstream (host and port): after
[`forwardProxyCircuitBreakerFailureThreshold`](#circuit-breaker-failure-threshold) failures in a row it opens, and
requests to that upstream get `503` at once for
[`forwardProxyCircuitBreakerWindowMillis`](#circuit-breaker-open-window-in-millis)
rather than waiting on a dead upstream. Then one trial request goes through: success closes the breaker, failure opens
it
for another window. Each server has its own breakers, cleared by its reset. With [metrics](#enable-metrics) on,
`mock_server_upstream_circuit_open` is the number of open upstreams.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.forwardProxyCircuitBreakerEnabled`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_ENABLED`

A failure that says nothing about the upstream counts neither way: the server's own configuration (an invalid outbound
key or certificate, a target `forwardProxyBlockPrivateNetworks` refuses), upstream headers over
[`maxHeaderSize`](#maximum-http-request-header-size), or an upstream proxy that cannot be reached, so one broken proxy
does not open every breaker behind it. A proxy that is reached but says it could not reach the upstream is a failure of
that upstream.

### Circuit breaker failure threshold

Failures in a row to one upstream that open its breaker. Values below `1` count as `1`.

- **Type** integer, **default** `5`
- **System property and properties-file key:** `mockserver.forwardProxyCircuitBreakerFailureThreshold`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_FAILURE_THRESHOLD`

### Circuit breaker open window in millis

How long an open breaker answers `503` before it lets a trial request through, in milliseconds. Values below `1` count
as `1`.

- **Type** integer (milliseconds), **default** `30000`
- **System property and properties-file key:** `mockserver.forwardProxyCircuitBreakerWindowMillis`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_WINDOW_MILLIS`

### HTTP proxy for forwarded requests

An HTTP proxy, `host:port`, that every forward goes through, addressed by the `Host` header. Hosts in
[`noProxyHosts`](#hosts-that-bypass-proxy) are reached directly.

- **Type** string (`host:port`), **default** none
- **System property and properties-file key:** `mockserver.forwardHttpProxy`
- **Environment variable:** `MOCKSERVER_FORWARD_HTTP_PROXY`

### HTTPS proxy for forwarded requests

An HTTPS proxy, `host:port`, that every forward goes through with `CONNECT`, which also tunnels TLS. The server does not
resolve the destination: it sends the name in the `CONNECT` and the proxy resolves it, which works where only the proxy
can resolve outside names. Hosts in `noProxyHosts` are reached directly.

- **Type** string (`host:port`), **default** none
- **System property and properties-file key:** `mockserver.forwardHttpsProxy`
- **Environment variable:** `MOCKSERVER_FORWARD_HTTPS_PROXY`

### SOCKS proxy for forwarded requests

A SOCKS proxy, `host:port`, that every forward goes through, TLS tunnelled inside. The destination's name goes to the
proxy, which resolves it; an address is sent as the address. Hosts in `noProxyHosts` are reached directly.

- **Type** string (`host:port`), **default** none
- **System property and properties-file key:** `mockserver.forwardSocksProxy`
- **Environment variable:** `MOCKSERVER_FORWARD_SOCKS_PROXY`

For example `-Dmockserver.forwardSocksProxy=127.0.0.1:1090`.

### Proxy authentication username for forwarded requests

The user name the server gives an upstream proxy for `CONNECT` (an HTTPS proxy, or a tunnel for binary traffic).

- **Type** string, **default** none
- **System property and properties-file key:** `mockserver.forwardProxyAuthenticationUsername`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_USERNAME`

### Proxy authentication password for forwarded requests

The password that goes with it. `GET /mockserver/configuration` never returns it.

- **Type** string (secret), **default** none
- **System property and properties-file key:** `mockserver.forwardProxyAuthenticationPassword`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_PASSWORD`

### Realm for proxy authentication to mock-server

The realm in the `Proxy-Authenticate` header of the `407 Proxy Authentication Required` the server sends a client that
uses it as a proxy without the [required credentials](#required-username-for-proxy-authentication-to-mock-server). It is
only a label clients show; it changes nothing about who gets in.

- **Type** string, **default** `MockServer HTTP Proxy`
- **System property and properties-file key:** `mockserver.proxyAuthenticationRealm`
- **Environment variable:** `MOCKSERVER_PROXY_SERVER_REALM`

The environment variable is `MOCKSERVER_PROXY_SERVER_REALM`, unlike the property's name.

### Required username for proxy authentication to mock-server

The user name a client must give to use the server as a proxy. With it and the password set, a proxy request without
them gets `407`.

- **Type** string, **default** none
- **System property and properties-file key:** `mockserver.proxyAuthenticationUsername`
- **Environment variable:** `MOCKSERVER_PROXY_AUTHENTICATION_USERNAME`

### Required password for proxy authentication to mock-server

The password that goes with it.

- **Type** string (secret), **default** none
- **System property and properties-file key:** `mockserver.proxyAuthenticationPassword`
- **Environment variable:** `MOCKSERVER_PROXY_AUTHENTICATION_PASSWORD`

### ProxyPass mappings

Reverse-proxy mappings: a request whose path starts with a prefix is forwarded to a target, the prefix replaced by the
target's path. They are tried after expectations and CORS, and before the server would guess a proxy target; the first
matching prefix wins.

- **Type** JSON array, **default** empty: none
- **System property and properties-file key:** `mockserver.proxyPass`
- **Environment variable:** `MOCKSERVER_PROXY_PASS`

Each entry has `pathPrefix` (required, such as `/api/`), `targetUri` (required, the target with its path, such as
`https://inventory-backend:8443/services/`) and `preserveHost` (optional, `false` by default: `true` keeps the request's
`Host` rather than the target's). With those two, `GET /api/items/42` goes to `inventory-backend:8443` over HTTPS as
`GET /services/items/42`.

```bash nocheck
MOCKSERVER_PROXY_PASS='[{"pathPrefix":"/api/","targetUri":"https://inventory-backend:8443/services/"},
  {"pathPrefix":"/auth/","targetUri":"http://auth-server:9090/","preserveHost":true}]' mock-server run -p 1080
```

### Hosts that bypass proxy

Hosts, comma-separated, that the server reaches directly, never through an upstream proxy, and never proxies an
unmatched request to by its `Host`.

- **Type** list, **default** empty
- **System property and properties-file key:** `mockserver.noProxyHosts`
- **Environment variable:** `MOCKSERVER_NO_PROXY_HOSTS`

- **Upstream proxies:** a forward, proxied request, webhook or binary message to a listed host skips
  `forwardHttpProxy`, `forwardHttpsProxy` and `forwardSocksProxy`, as curl and Java do with `no_proxy` and
  `http.nonProxyHosts`. A forward that names no host and port is checked by its `Host` header. A direct connection is
  still subject to [`forwardProxyBlockPrivateNetworks`](#block-forwarding-to-private-networks-ssrf-protection).
- **Unmatched requests:** one whose `Host` is listed gets `404` rather than being proxied.
- **Entries** are host names, matched exactly (`example.com`); domains, `*.internal.corp` or `.internal.corp`, matching
  the name and all below it; or IP addresses (`192.168.1.1`, `::1`), matching only a destination given as that address.
  Case and port are ignored. A bare `*` and CIDR ranges match nothing. Names are not resolved, so to reach a named host
  directly, list its name.
- It is fixed at start: a `PUT` with another value is ignored with a warning, so the API cannot route traffic around a
  proxy you rely on for logging or data-loss checks.

### Auto-Adjust host header when forwarding

When a forward with overrides or a forward template sends to a `socketAddress` and nothing sets the `Host` header, the
server sets it to the target, which avoids `421 Misdirected Request` from upstreams that check it. With it off, the
original `Host` is kept. A `Host` the override sets explicitly, or that a template changes, is always kept; changes made
by a `requestModifier` are still adjusted.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.forwardAdjustHostHeader`
- **Environment variable:** `MOCKSERVER_FORWARD_ADJUST_HOST_HEADER`

### Default host header for forwarded requests

A `Host` header for every forwarded request, whatever the target, for an upstream proxy that routes by it.

- **Type** string, **default** none
- **System property and properties-file key:** `mockserver.forwardDefaultHostHeader`
- **Environment variable:** `MOCKSERVER_FORWARD_DEFAULT_HOST_HEADER`

### Credentials for forwarded requests

Adds a header, such as `Authorization`, to every request the server forwards or proxies to a given host, taking its value
from an environment variable, for an upstream that needs a token or API key that must stay out of your expectations,
templates, logs, recordings and dashboard. The property names the variables; their values are read once, at start.

- **Type** string, **default** empty: adds nothing
- **System property and properties-file key:** `mockserver.forwardCredentialHeadersByHost`
- **Environment variable:** `MOCKSERVER_FORWARD_CREDENTIAL_HEADERS_BY_HOST`

A comma-separated list of `host=Header-Name:ENV_VAR` entries; separate several headers for one host with `;`. Add
`:port` after the host to match that port only: without one the entry matches every HTTPS port of the host, so name the
port where you can. An entry with a port wins over one without. A variable name holds only letters, digits and `_` and
does not start with `MOCKSERVER_`. The header replaces one of the same name on the request.

```sh
MOCKSERVER_FORWARD_CREDENTIAL_HEADERS_BY_HOST='api.example.com:443=Authorization:API_TOKEN;X-Tenant:TENANT_ID'
MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE=JVM
API_TOKEN='Bearer eyJhbGciOi...'
```

- **HTTPS only by default.** To send a credential over plain HTTP, which anyone on the path can read, write the entry
  as `http://host:port=Header-Name:ENV_VAR`; the port is required.
- **HTTPS entries need a verified upstream.** They do nothing, with a warning at start, unless
  [`forwardProxyTLSX509CertificatesTrustManagerType`](#outbound-trusted-certificates-group) is `JVM` (or `CUSTOM` with
  `forwardProxyTLSCustomTrustX509Certificates`) and `forwardProxyTLSHostnameVerificationEnabled` stays `true`. A
  credential goes out only on a new connection made for that request and closed after it, which trusts only the JVM's
  roots (or only the `CUSTOM` file) as they were at start, never the server's own certificate authority, checks the host
  name, and never uses TLS 1.0 or 1.1. It offers the client certificate of `forwardProxyPrivateKey` and
  `forwardProxyCertificateChain` when one is set. Changing the trust settings with `PUT /mockserver/configuration` does
  not change what these connections trust.
- **Which requests get the header.** Only when the address the request is sent to, its one `Host` header (a host name
  or IP address and an optional port, with no spaces or control characters) and its path (which must start with `/`) all
  fit the entry; never on `TRACE` or `CONNECT`. Names are compared ignoring case and without a DNS lookup, so
  `localhost` and `127.0.0.1` differ; an IPv6 address matches however it is written, but one with a zone never does.
- **Where it applies.** Forward expectations, proxied requests (decrypted HTTPS included), HTTP/2, WebSocket upgrades,
  webhooks and callbacks. Not binary relays or HTTPS the server does not decrypt, whose contents it cannot change.
- **Never shown.** Forwarded requests are logged and recorded as received, without the header, even with
  `redactSecretsInLog` off. Start logs which hosts receive which header names, never values, and a warning for each
  entry it ignores, named by its position (`entry 2 header 1`), never its content: a malformed entry, an unset or empty
  variable, a value with a line break or a character other than printable ASCII, or a header the server or the
  connection controls (`Host`, `Content-Length`, `Cookie`, `Transfer-Encoding`, `Connection` and similar).
- **Templates.** `systemValue` never reads a variable named here, even in an ignored entry and even when
  [`templateSystemValueAllowList`](#template-system-value-allow-list) covers it. A template that can use Java classes
  may still reach the environment, so while this is set the start warns if `javascriptAllowedClasses` is set,
  `javascriptDisallowedClasses` is used or `velocityDisallowClassLoading` is `false`, and those three can be changed only
  before the server starts.
- **Fixed at start.** `PUT /mockserver/configuration` ignores it with a warning, and `GET` never returns it.

Anyone who can create expectations or send requests through the server as a proxy can make it send requests to that host
with the credential, though not read it: name only hosts everyone who can use the server may call, and keep the control
plane authenticated. If the upstream echoes the header, the client receives it and it is logged; a plain HTTP request
gives it to any upstream proxy on the way; never name the server's own host and port.

### Proxy remote host

The host every unmatched request is forwarded to (port forwarding), with [`proxyRemotePort`](#proxy-remote-port); the
`Host` header becomes this host unless [`forwardDefaultHostHeader`](#default-host-header-for-forwarded-requests) is set.
A `CONNECT` or SOCKS request is the exception: the server tunnels it to itself, and an unmatched request inside goes to
the tunnel's own target. `mock-server proxy --to <host[:port]>` and `--proxy-to` set both.

- **Type** string, **default** none; `localhost` when only the port is set
- **System property and properties-file key:** `mockserver.proxyRemoteHost`
- **Environment variable:** `MOCKSERVER_PROXY_REMOTE_HOST`

### Proxy remote port

The port of the [remote host](#proxy-remote-host), `1` to `65535`. Setting it turns port forwarding on.

- **Type** integer, **default** none
- **System property and properties-file key:** `mockserver.proxyRemotePort`
- **Environment variable:** `MOCKSERVER_PROXY_REMOTE_PORT`

## Data plane authentication configuration

Credentials a request to a mocked endpoint (the data plane) must carry. It is off by default, and separate from the
[control plane's](#control-plane-authentication-configuration) and from proxy authentication.

With it on, a request must satisfy any one of the schemes set below (Basic, Bearer, API key); one that does not gets
`401 Unauthorized` before any expectation is matched. A gRPC request without credentials, a bidirectional stream or
server reflection included, gets the gRPC status `UNAUTHENTICATED`.

- **Open whatever the setting:** the requests the server handles as control plane, the health, status and readiness
  probes, the gRPC health check (`grpc.health.v1.Health/Check`) and `CONNECT` requests. Any other path, a
  `/mockserver/...` path the server does not serve or `/mockserverfoo` among them, is a mocked endpoint.
- **Not covered:** DNS mocking, as a DNS query carries no credentials.
- **Fails closed:** with the switch on and no scheme set, every mocked request is refused.

```bash nocheck
MOCKSERVER_DATA_PLANE_AUTHENTICATION_REQUIRED=true \
MOCKSERVER_DATA_PLANE_BEARER_AUTHENTICATION_TOKEN=inventory-test-token \
  mock-server run -p 1080
```

### Require authentication on mocked endpoints

The switch for the rules above.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.dataPlaneAuthenticationRequired`
- **Environment variable:** `MOCKSERVER_DATA_PLANE_AUTHENTICATION_REQUIRED`

### Data plane basic authentication username

The user name HTTP Basic requires. Basic is on when the user name and the password are both set.

- **Type** string, **default** none
- **System property and properties-file key:** `mockserver.dataPlaneBasicAuthenticationUsername`
- **Environment variable:** `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_USERNAME`

### Data plane basic authentication password

The password HTTP Basic requires.

- **Type** string (secret), **default** none
- **System property and properties-file key:** `mockserver.dataPlaneBasicAuthenticationPassword`
- **Environment variable:** `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_PASSWORD`

### Data plane basic authentication realm

The realm in the `WWW-Authenticate: Basic realm="..."` challenge of a `401`, when Basic is set.

- **Type** string, **default** `MockServer`
- **System property and properties-file key:** `mockserver.dataPlaneBasicAuthenticationRealm`
- **Environment variable:** `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_REALM`

### Data plane bearer authentication token

The token a request must carry as `Authorization: Bearer <token>`. Bearer is on when it is set.

- **Type** string (secret), **default** none
- **System property and properties-file key:** `mockserver.dataPlaneBearerAuthenticationToken`
- **Environment variable:** `MOCKSERVER_DATA_PLANE_BEARER_AUTHENTICATION_TOKEN`

### Data plane API key header name

The header that carries an API key, such as `X-API-Key`. API keys are on when the header and the value are both set.

- **Type** string, **default** none
- **System property and properties-file key:** `mockserver.dataPlaneApiKeyAuthenticationHeader`
- **Environment variable:** `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_HEADER`

### Data plane API key value

The value that header must have.

- **Type** string (secret), **default** none
- **System property and properties-file key:** `mockserver.dataPlaneApiKeyAuthenticationValue`
- **Environment variable:** `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_VALUE`

## Streaming proxy configuration

How the server relays streamed responses, such as an LLM's server-sent events, and the AI features that call a real
model. [Inspect AI agent traffic](ai-traffic-inspection.md) shows them in use.

### Streaming responses enabled

Relays a streamed upstream response to the client as it arrives, rather than collecting it whole first, so streamed APIs
stay responsive through the server. A response counts as streamed by its `Content-Type` (`text/event-stream`,
`application/vnd.amazon.eventstream`, `application/x-ndjson`), or when the request asks for a stream (`Accept:
text/event-stream`, a JSON body with `"stream": true`, a Gemini `:streamGenerateContent` call). It applies to every
proxied response, from any host. A chunked response with none of these is collected as usual. With it off, every
proxied response is collected whole.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.streamingResponsesEnabled`
- **Environment variable:** `MOCKSERVER_STREAMING_RESPONSES_ENABLED`

### Maximum streaming response body capture

How many bytes of a streamed response the event log keeps, for the dashboard's traffic inspector and the retrieve API.
The client always gets the whole stream; past the limit the logged body is cut and the response marked
`x-mockserver-stream-truncated: true`. Raise it to keep LLM completions longer than 256 KB.

- **Type** integer (bytes), **default** `262144` (256 KB)
- **System property and properties-file key:** `mockserver.maxStreamingCaptureBytes`
- **Environment variable:** `MOCKSERVER_MAX_STREAMING_CAPTURE_BYTES`

### Maximum OpenAI responses store size

An `OPENAI_RESPONSES` mock keeps every response it returns, streamed or not, so a client can continue with
`previous_response_id` or fetch it again with `GET /v1/responses/{id}`. Each kept response holds the request's `tools`,
`instructions` and `metadata`, which add up for an agent that sends large tool definitions every turn. This caps their
estimated memory: past it, the least recently used go first, though the latest is always kept, and a discarded one can
no longer be chained from or fetched. At most 10,000 are kept whatever the value; `0` limits by that count only. A
request with `"store": false` is never kept. It can be changed while the server runs.

- **Type** integer (bytes), **default** memory-based: a twentieth of the assumed heap (about 50 MB for a 1 GB heap)
- **System property and properties-file key:** `mockserver.maxOpenAiResponsesSizeInBytes`
- **Environment variable:** `MOCKSERVER_MAX_OPEN_AI_RESPONSES_SIZE_IN_BYTES`

### Runtime LLM backend (optional)

Some features call a real LLM you run: drift detection replaying recorded fixtures against the live provider,
exploratory semantic matching, and the plain-language summary of `PUT /mockserver/explain?narrate=true`
([Troubleshooting matching](troubleshooting-matching.md)). They are off until a backend is set, and they fail closed: a
backend that times out or errors leaves the feature as if unset, with one log line. A live model is never on the
matching or assertion path.

A backend comes from, in order of simplicity:

1. **The providers' own variables.** If `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` or `OLLAMA_HOST` is
   set, as each provider's SDK reads it, the server finds the backend itself.
2. **One default backend**, set with the properties below.
3. **Named backends** in a JSON file, [`llmBackendsConfig`](#runtime-llm-backend-optional), for several or advanced
   set-ups.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.llmProvider` | `MOCKSERVER_LLM_PROVIDER` | string | none | The provider of the default backend: `ANTHROPIC`, `OPENAI`, `OPENAI_RESPONSES`, `GEMINI`, `AZURE_OPENAI`, `OLLAMA` or `BEDROCK`. Ollama needs no key and runs locally. |
| `mockserver.llmApiKey` | `MOCKSERVER_LLM_API_KEY` | string (secret) | none | The default backend's key; masked wherever configuration is shown. |
| `mockserver.llmModel` | `MOCKSERVER_LLM_MODEL` | string | the provider's default | The model, such as `gpt-4o`, `claude-sonnet-4-5` or a model pulled into Ollama. |
| `mockserver.llmBaseUrl` | `MOCKSERVER_LLM_BASE_URL` | string (URL) | the provider's endpoint | Another endpoint: a local Ollama, an OpenAI-compatible gateway. `AZURE_OPENAI` has no standard one and sends nothing without it (`https://my-resource.openai.azure.com`). |
| `mockserver.llmBackendsConfig` | `MOCKSERVER_LLM_BACKENDS_CONFIG` | string (path, or JSON) | none | The named backends: the path of a JSON file, or the JSON itself. |
| `mockserver.llmRequestTimeoutMillis` | `MOCKSERVER_LLM_REQUEST_TIMEOUT_MILLIS` | integer (milliseconds) | `30000` | How long each call to a backend may take; a backend's own `timeoutMillis` in `llmBackendsConfig` wins. A timeout leaves the feature as if unset, never failing the mocked request. Raise it for a model on a CPU. |
| `mockserver.llmSemanticMatchingEnabled` | `MOCKSERVER_LLM_SEMANTIC_MATCHING_ENABLED` | boolean | `false` | Lets the `semanticMatch` conversation predicate ask a live model whether intent matches. It is not deterministic: use it to explore, never to gate CI. Needs a backend. |
| `mockserver.llmExplainNarrationEnabled` | `MOCKSERVER_LLM_EXPLAIN_NARRATION_ENABLED` | boolean | `false` | Lets `PUT /mockserver/explain?narrate=true` and `explainUnmatched` send the explanation, credentials removed, to the backend and return its short summary beside it. Off, no explanation leaves the server even with a backend set. |
| `mockserver.llmInferUsageEnabled` | `MOCKSERVER_LLM_INFER_USAGE_ENABLED` | boolean | `false` | Fills in approximate `prompt_tokens` and `completion_tokens` for a mocked completion that has no `usage`, estimated from the text by a simple heuristic, not a provider's billing count. A completion with `usage` is never changed. |
| `mockserver.llmEmbeddingMaxResponseValues` | `MOCKSERVER_LLM_EMBEDDING_MAX_RESPONSE_VALUES` | integer | `262144` | The most numbers one mocked embedding response may hold (inputs × dimensions, × Cohere's embedding types; four times as many with `encoding_format: "base64"`). More gets `400` in the provider's error format. The default keeps a response near 5.6 MB; a batch of 1,000 inputs at 1,536 dimensions needs `384000`. |
| `mockserver.llmEmbeddingMaxInputCharacters` | `MOCKSERVER_LLM_EMBEDDING_MAX_INPUT_CHARACTERS` | integer (characters) | `1048576` | The longest input a `deterministicFromInput` embedding turns into a vector; longer gets `400` in the provider's error format. Building the vector takes memory with the text's length (about 175 MB for 1,048,576 characters of all-different words). The default is above any real provider's single-input limit. Random embeddings have no limit. |

```properties
mockserver.llmProvider=OLLAMA
mockserver.llmRequestTimeoutMillis=15000
```

**Changing the endpoint at run time clears the key.** A `PUT /mockserver/configuration` that changes `llmBaseUrl`, or
changes `llmProvider` while `llmBaseUrl` is empty, without a new `llmApiKey` in the same request, clears the key and
logs
a warning, so a key never goes to an endpoint it was not set for. The `***REDACTED***` a `GET` returns does not count as
a key.

**`llmBackendsConfig` and its keys.** Given a path, the path is shown as set, and the keys stay in the file, which the
server never returns. Given the JSON itself, each `apiKey` reads back as `***REDACTED***` and the rest is shown; a value
that holds JSON but is not exactly one document is masked whole. Sending a masked document back is safe. Renaming or
reordering a backend whose key you only saw masked, or changing its `baseUrl` or `provider` with the key still masked,
applies none of the document and logs a warning: send that backend's real key with the change.

### LLM fixture (VCR) recording and replay

Recording LLM and MCP traffic to fixture files you can commit, and replaying it, with the MCP tools
[`record_llm_fixtures`](mcp-tools.md#record_llm_fixtures) and
[`load_expectations_from_file`](mcp-tools.md#load_expectations_from_file).

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.fixtureBodyRedactFields` | `MOCKSERVER_FIXTURE_BODY_REDACT_FIELDS` | list of JSON field names | empty | Fields whose values are redacted from recorded bodies, besides the headers that are always redacted: `api_key,password,token`. |
| `mockserver.llmVcrStrict` | `MOCKSERVER_LLM_VCR_STRICT` | boolean | `false` | Loading a fixture adds a low-priority catch-all per cassette path, so a request no recording matches gets `599` rather than falling through: un-recorded calls show up in tests. The tool's `strict` parameter sets it per call. |
| `mockserver.llmOptimisationMaxCalls` | `MOCKSERVER_LLM_OPTIMISATION_MAX_CALLS` | integer | `200` | The most captured LLM calls an optimisation report or brief takes (`GET /mockserver/llm/optimisationReport`, the `export_optimisation_report` tool); the latest are kept. |

### Drift detection

Whether the server compares forwarded responses with the mocks for the same requests, to notice when the real service
has moved away from them. [Drift detection](drift-detection.md) explains the records.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.driftDetectionEnabled` | `MOCKSERVER_DRIFT_DETECTION_ENABLED` | boolean | `true` | The switch. Off, the comparison and its small cost per request are skipped. Analysis runs in the background and is best-effort: responses that arrive faster than they can be analysed are skipped, not queued, and counted in `mock_server_dropped_drift_analyses`. |
| `mockserver.driftSampleRate` | `MOCKSERVER_DRIFT_SAMPLE_RATE` | number, `0.0` to `1.0` | `1.0` | The share of forwarded responses analysed: `0.1` is one in ten. Values outside the range are brought to the nearer bound. |
| `mockserver.driftSemanticAnalysisEnabled` | `MOCKSERVER_DRIFT_SEMANTIC_ANALYSIS_ENABLED` | boolean | `false` | With a [runtime LLM backend](#runtime-llm-backend-optional), adds to each drift record a severity (`BREAKING`, `WARNING`, `INFORMATIONAL`) and a one-sentence explanation from the model; without the backend, records keep their structural data. |
| `mockserver.driftResponseTimeThresholdMs` | `MOCKSERVER_DRIFT_RESPONSE_TIME_THRESHOLD_MS` | integer (milliseconds) | `0` (off) | A `PERFORMANCE` drift record whenever an expectation's p95 response time, over its last 100 responses, passes this. |
| `mockserver.driftAlertWebhookEnabled` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_ENABLED` | boolean | `false` | `POST`s each drift of enough severity to `driftAlertWebhookUrl`, for a CI job or chat bot to react without polling `GET /mockserver/drift`. Best-effort: a slow or failing endpoint changes nothing else. |
| `mockserver.driftAlertWebhookUrl` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_URL` | string (URL) | empty: no webhook | Where the alert goes. The body is `{"event":"mockserver.drift.alert","epochTimeMs":...,"severity":...,"drift":{...}}`. |
| `mockserver.driftAlertSeverityThreshold` | `MOCKSERVER_DRIFT_ALERT_SEVERITY_THRESHOLD` | `BREAKING`, `WARNING` or `INFORMATIONAL` | `BREAKING` | The least severity that alerts; `INFORMATIONAL` alerts on every drift. Without semantic analysis, severity comes from the drift's kind: status and removed or changed schema are `BREAKING`, headers `WARNING`, additions `INFORMATIONAL`. |
| `mockserver.driftAlertCooldownMillis` | `MOCKSERVER_DRIFT_ALERT_COOLDOWN_MILLIS` | integer (milliseconds) | `60000` | The same drift (expectation, kind and field) alerts at most once per window. |

### Control-Plane audit log

A bounded, append-only log in memory of the changes made through the control plane (creating or clearing
expectations, and so on): who changed what, when, and from where, for a server a team shares. It is not a traffic log:
it keeps no headers or bodies, only the call's structure with secrets removed and a short summary ("Created or updated
expectations"). A reset empties it except for the record of the reset. Read it with `GET /mockserver/audit`
(`?limit=<n>`, 200 by default, at most 1000). The dashboard's Audit Trail shows whether it is on, but cannot turn it on.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.controlPlaneAuditEnabled` | `MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED` | boolean | `false` | Records each authorised change. Set at start: a `PUT` cannot change it, so a caller cannot turn it off to hide what it does next. |
| `mockserver.controlPlaneAuditMaxEntries` | `MOCKSERVER_CONTROL_PLANE_AUDIT_MAX_ENTRIES` | integer | `1000` | How many entries are kept; the oldest goes first. Read at start. |
| `mockserver.controlPlaneAuditReads` | `MOCKSERVER_CONTROL_PLANE_AUDIT_READS` | boolean | `false` | Records read-only calls too (`GET`s, `/retrieve`, `/verify`). |
| `mockserver.auditLogFile` | `MOCKSERVER_AUDIT_LOG_FILE` | string (path) | empty: no file | Also appends each entry as one JSON line to this file, a trail that survives restarts and resets. Missing directories are created; the file only grows, so rotate it with `logrotate` or the like. If it cannot be written, one warning is logged and the file is dropped; requests and the log in memory are never affected. Set at start. |

### Control-Plane OIDC authentication

Requires control-plane calls to carry an OIDC bearer token (`Authorization: Bearer <jwt>`) issued by your identity
provider, so only its holders can read or change the server's state. The server checks the signature against the
provider's JWKS, the issuer and/or the audience (at least one must be set), and the required scopes if any; the token's
`sub` becomes the principal in the [audit log](#control-plane-audit-log). Mocked traffic is not affected. Every OIDC
setting is fixed at start: a `PUT` cannot turn authentication off or trust another provider.
[Control plane authentication](control-plane-auth.md) puts it together with the other methods.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.controlPlaneOidcAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED` | boolean | `false` | The switch. |
| `mockserver.controlPlaneOidcIssuer` | `MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER` | string (URL) | empty | The expected `iss`; with no JWKS URI, the keys are found through its `/.well-known/openid-configuration`. |
| `mockserver.controlPlaneOidcJwksUri` | `MOCKSERVER_CONTROL_PLANE_OIDC_JWKS_URI` | string (URL) | empty: found from the issuer | Where the signing keys are; `https` for a remote host. |
| `mockserver.controlPlaneOidcAudience` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE` | string | empty | The expected `aud`. |
| `mockserver.controlPlaneOidcRequiredScopes` | `MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES` | list, by commas or spaces | empty: any valid token | Scopes the token must hold: `mockserver.write,mockserver.read`. |
| `mockserver.controlPlaneOidcScopeClaim` | `MOCKSERVER_CONTROL_PLANE_OIDC_SCOPE_CLAIM` | string | `scope` | The claim that holds the scopes, such as `roles`. |

### Control-Plane authorization

Roles for control-plane calls, from the scopes or groups of a principal [OIDC](#control-plane-oidc-authentication) has
verified: `read`, `mutate` and `admin`, each including the one before. Reads (retrieve, verify, diff and every `GET`)
need `read`; everything else (creating expectations, clear, reset) needs `mutate`. Both settings are fixed at start, so
a caller cannot turn it off or grant itself a role.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.controlPlaneAuthorizationEnabled` | `MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED` | boolean | `false` | The switch. Off, an authenticated call is not checked further. |
| `mockserver.controlPlaneScopeMapping` | `MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING` | list of `scope=role` | empty | `platform-admins=admin,qa-team=mutate,viewers=read`. The highest role among a principal's scopes wins. A principal with no mapped scope is refused every change, and every read unless a role maps: refusals answer `403` with `Forbidden for control plane` (the reason is logged, not sent) and are audited with `outcome=FORBIDDEN`. |

### Interactive breakpoints

Pauses proxied or forwarded exchanges at a request (before forwarding), a response (from the upstream), a stream frame,
or an inbound frame of a two-way connection, for you to inspect, change, continue or abort them over the callback
WebSocket or in the dashboard. They switch on by registering a matcher with `PUT /mockserver/breakpoint/matcher`, and
cost nothing while none is registered. A held exchange takes no thread while it waits.
[Interactive breakpoints](interactive-breakpoints.md) has the API.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | integer (milliseconds) | `30000` | How long an exchange or frame may be held before it continues by itself; one value for all four kinds. |
| `mockserver.breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | integer | `50` | The most exchanges held at once, requests and responses together; past it, new ones pass straight through. |

### Chaos auto-halt circuit-breaker

A safety stop for service-scoped [chaos experiments](chaos-testing.md): it counts the destructive faults the chaos
profiles inject (`error` 5xx, `drop`, `quota`) over a sliding window, and past the threshold turns every active
service-scoped profile off. `latency`, `slow`, `truncate`, `malformed` and `graphql` faults do not count, so a
latency-only experiment never halts. A halt sets `mock_server_active_service_chaos` to `0` and adds one to
`mock_server_chaos_auto_halt_total`.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | boolean | `false` | The switch; off, it costs nothing. |
| `mockserver.chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | integer | `50` | Destructive faults in the window that halt chaos. |
| `mockserver.chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | integer (milliseconds) | `60000` | The window. |

For example, halt after more than 20 errors in 30 seconds: `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED=true`,
`MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD=20`, `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS=30000`.

### Rate limit max named quotas

An expectation's `rateLimit` answers `429 Too Many Requests`, with `Retry-After` and `X-RateLimit-*` headers, once its
requests pass a limit; each named limit, or each expectation without a name, keeps a counter. This caps how many
counters
the server keeps. Past the cap, a request that would need a new counter is let through, so many names can neither
exhaust memory nor start throttling unexpectedly.

- **Type** integer, **default** `10000`
- **System property and properties-file key:** `mockserver.rateLimitMaxNamedQuotas`
- **Environment variable:** `MOCKSERVER_RATE_LIMIT_MAX_NAMED_QUOTAS`

Two limits on the inventory service, a fixed window of 100 requests a minute and a token bucket of 20 refilled at 5 a
second:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}" },
  "rateLimit": {
    "name": "inventory-account", "algorithm": "fixed_window", "limit": 100, "windowMillis": 60000, "retryAfter": "60"
  }
}
```

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory" },
  "httpResponse": { "statusCode": 200, "body": "[]" },
  "rateLimit": { "algorithm": "token_bucket", "burst": 20, "refillPerSecond": 5 }
}
```

### Connection-Lifecycle faults and preemption simulation

Faults that imitate a server dying or shutting down: a reset in the middle of a response (`resetMidResponse`), a slow
close (`slowCloseDelay`) and an HTTP/2 `GOAWAY` (`http2GoAway`), registered with `PUT /mockserver/tcpChaos`; and a
preemption simulation (`PUT /mockserver/preemption`), in which the server cordons itself: new data-plane requests are
turned away (HTTP/1.1 gets `503` with `Retry-After` and `Connection: close`, HTTP/2 a `GOAWAY`) while those in flight
drain, as on a Kubernetes node drain or a Spot reclaim. It never stops the server, and the control plane is never
cordoned.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.connectionLifecycleChaosEnabled` | `MOCKSERVER_CONNECTION_LIFECYCLE_CHAOS_ENABLED` | boolean | `true` | The switch for these faults and the cordon. Nothing changes on the response path until a fault is registered; off, none ever applies. |
| `mockserver.preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | integer (milliseconds) | `86400000` (24 hours) | A ceiling on a simulation's drain window and on its dead-man's-switch TTL, so a mistaken value cannot cordon the server for longer. |
| `mockserver.connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | boolean | `true` | Counts a mid-response reset as a destructive fault for the [auto-halt](#chaos-auto-halt-circuit-breaker). `GOAWAY` and the `503` cordon never count. |

### SLO verdicts

Keeps a sample (latency, error or not, scope, host) of each forwarded round trip, so that `PUT /mockserver/verifySLO`
can judge objectives such as "p95 under 500 ms" or "error rate under 1%" against them and answer `PASS`, `FAIL` or
`INCONCLUSIVE`. It does not need [metrics](#enable-metrics). With tracking off, `verifySLO` answers `403`; a `400` means
the objectives are malformed.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | boolean | `false` | The switch; off, the forward path records nothing. |
| `mockserver.sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | integer (milliseconds) | `600000` (10 minutes) | The oldest a sample may be, counted from the newest. |
| `mockserver.sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | integer | `50000` | The most samples kept; the oldest goes first. |

### Load generation

Lets the server drive load at a target from named [load scenarios](load-injection.md): registered with
`PUT /mockserver/loadScenario` (which does not run them), started by name, several at once and each with an optional
delay, with `PUT /mockserver/loadScenario/start`, followed with `GET /mockserver/loadScenario` and
`GET /mockserver/loadScenario/{name}`, stopped with `PUT /mockserver/loadScenario/stop`. A scenario's steps run through
stages that hold or ramp virtual users (`VU`, closed model) or an arrival rate (`RATE`, open model), or pause; ramps
follow a `LINEAR`, `QUADRATIC` or `EXPONENTIAL` curve, and templates vary each iteration (`$iteration.index`). The
traffic feeds the samples `verifySLO` judges.

Registering is always allowed; starting answers `403` until load generation is on, so the server never makes traffic
unasked. Even then, the caps below and live limits on requests in flight and per second keep a scenario from overloading
the server.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.loadGenerationEnabled` | `MOCKSERVER_LOAD_GENERATION_ENABLED` | boolean | `false` | Allows starting runs. |
| `mockserver.loadGenerationMaxVirtualUsers` | `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | integer | `50` | The most virtual users a scenario may drive; a profile asking more is refused. |
| `mockserver.loadGenerationMaxInFlightRequests` | `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | integer | `200` | The most unanswered requests, enforced live so a slow target cannot pile up work. |
| `mockserver.loadGenerationMaxRequestsPerSecond` | `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | integer | `500` | The most requests sent per second, enforced live by a token bucket. |
| `mockserver.loadGenerationMaxDurationMillis` | `MOCKSERVER_LOAD_GENERATION_MAX_DURATION_MILLIS` | integer (milliseconds) | `3600000` (1 hour) | The longest a scenario may run; a longer profile is refused. |
| `mockserver.loadGenerationMaxSteps` | `MOCKSERVER_LOAD_GENERATION_MAX_STEPS` | integer | `50` | The most steps in one scenario. |
| `mockserver.loadGenerationMaxRate` | `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | number | `5000.0` | The highest arrival rate, in iterations a second, a `RATE` stage may ask. |
| `mockserver.loadGenerationMaxStages` | `MOCKSERVER_LOAD_GENERATION_MAX_STAGES` | integer | `20` | The most stages in one profile; a named shape counts the stages it expands to (each `STAIRS` step is one), and never expands past 10,000. |
| `mockserver.loadGenerationMaxConcurrentScenarios` | `MOCKSERVER_LOAD_GENERATION_MAX_CONCURRENT_SCENARIOS` | integer | `10` | The most scenarios pending or running at once; a start past it is refused. Registering is not limited. |
| `mockserver.loadGenerationSuppressEventLog` | `MOCKSERVER_LOAD_GENERATION_SUPPRESS_EVENT_LOG` | boolean | `true` | Read and reported, and changes nothing: the requests a scenario sends are never entries of the sending server's log, and a scenario aimed at the server's own port is received like any request and recorded, whatever the value. |
| `mockserver.loadScenarioInitializationJsonPath` | `MOCKSERVER_LOAD_SCENARIO_INITIALIZATION_JSON_PATH` | string (path) | empty | A JSON array of scenarios registered at start, `LOADED` and ready to start by name. |

### LLM token and cost metrics

With [metrics](#enable-metrics) on, reads the token usage of forwarded LLM responses and counts it in
`mock_server_llm_input_tokens`, `mock_server_llm_output_tokens` and `mock_server_llm_cost_usd`, labelled by `provider`
and `model`. The cost comes from published provider prices: an estimate, not an invoice. It is the same reading the
GenAI spans use, done even when tracing is off.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | boolean | `false` | The switch; off, forwarded bodies are not read for usage. |
| `mockserver.llmCostBudgetUsd` | `MOCKSERVER_LLM_COST_BUDGET_USD` | number (US dollars) | `-1.0` (off) | A budget for the cost of all LLM completions, mocked and forwarded. Once passed, every LLM forward (forward expectations, breakpoint continuations, unmatched proxying, `proxyPass` routes) gets `429`; other forwards go on. A negative, empty or malformed value never blocks. Trips show in the dashboard's Circuit Breakers and in `mock_server_llm_cost_budget_tripped`; a reset clears them. |

A streamed call is counted when its stream ends, from the usage the provider reports in it; a stream with no usage is
not counted and logs a warning (OpenAI Chat Completions reports it only when the client sets
`stream_options.include_usage`). Calls through `proxyPass` routes are blocked once the budget is passed but not yet
counted towards it. [LLM response mocking](llm-response-mocking.md) covers the budget.

### Per-Expectation match counters

With [metrics](#enable-metrics) on, counts each time an expectation answers a request, as
`mock_server_expectation_matched_total{expectation_id="..."}`, to show which expectations are used and which never
are. Each expectation adds a label value, so the series grow with the expectations: fine in CI, worth thinking about on
a long-running server with many.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.perExpectationMetricsEnabled`
- **Environment variable:** `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED`
- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.perExpectationMetrics`
- **Environment variable:** `MOCKSERVER_PER_EXPECTATION_METRICS`

The second name is an older spelling of the same switch.

### Redact secrets in recorded expectations

Masks credential headers (`Authorization`, `Cookie`, `Set-Cookie`, `x-api-key`, `api-key`), cookies and query
credentials with `***REDACTED***` in expectations recorded from proxied traffic, wherever they are retrieved: as JSON,
as generated client code, and in files written to disk. A masked recording can no longer replay against an upstream that
needs the credential: turn it on to share or store recordings, leave it off to replay against a protected upstream.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.redactSecretsInRecordedExpectations`
- **Environment variable:** `MOCKSERVER_REDACT_SECRETS_IN_RECORDED_EXPECTATIONS`

### Deduplicate recorded expectations

When recorded expectations are retrieved (as JSON, as code, or persisted), collapses requests that differ only by an id
in the path (`/inventory/41`, `/inventory/42`) into one templated expectation (`/inventory/{id}`). It is cautious: it
never merges expectations whose responses differ, never widens a single recorded id, and keeps the order. The recorded
entries themselves are not changed. It also enables [`templatizeRecordedValues`](#templatize-recorded-values).

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.deduplicateRecordedExpectations`
- **Environment variable:** `MOCKSERVER_DEDUPLICATE_RECORDED_EXPECTATIONS`

### Templatize recorded values

With [`deduplicateRecordedExpectations`](#deduplicate-recorded-expectations) on, also turns values that look volatile
into matchers, so a recording matches the next run's traffic: in query parameters, headers and JSON bodies, UUIDs, long
numeric ids, ISO-8601 dates and date-times, epoch-millisecond timestamps, JWTs and long opaque tokens become a regex
(`.+` in a query or header, a `${json-unit.regex}` placeholder in a JSON body). Credential and correlation headers
(`Authorization`, `Cookie`, `x-api-key`, …) are always generalised. Short strings, words, booleans, small numbers (a
page
size, a status) and common content types stay as recorded. Without deduplication it does nothing.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.templatizeRecordedValues`
- **Environment variable:** `MOCKSERVER_TEMPLATIZE_RECORDED_VALUES`

### Recorded body files directory

Where large response bodies go when recorded expectations are retrieved with `extractBodiesLargerThan=<bytes>`: each
larger body is saved under a hash of its content, and the expectation points at the file, so recordings stay small.
While it is empty, such a retrieve answers `400`. Files are written only here, never where the call says; the directory
is created if missing. Use a directory of its own: a file of the same name is reused or replaced, and the server never
deletes these files. Set before start; `PUT /mockserver/configuration` ignores it with a warning.

- **Type** string (directory), **default** empty: off
- **System property and properties-file key:** `mockserver.recordedBodyFilesDirectory`
- **Environment variable:** `MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY`

Bodies are written as recorded, secrets included:
[`redactSecretsInRecordedExpectations`](#redact-secrets-in-recorded-expectations)
masks headers, cookies and query parameters, not bodies. Keep the directory private and review files before you share
them.

### Redact secrets in event log and dashboard

Masks credentials with `***REDACTED***` wherever the event log is shown: the console, retrieved logs and recorded
requests in every format (HAR and cURL included), the dashboard, mismatch explanations and verification failure
messages. It covers the headers `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, `x-api-key` and
`api-key`,
cookie values, query credentials (`?key=`, `access_token`), the JSON body fields listed in
[`fixtureBodyRedactFields`](#llm-fixture-vcr-recording-and-replay), error messages, and the
[disk capture](#persist-recorded-requests-to-disk-ndjson) file.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.redactSecretsInLog`
- **Environment variable:** `MOCKSERVER_REDACT_SECRETS_IN_LOG`

- Masking happens each time the log is shown, so it also covers requests recorded before it was turned on; console
  lines and files already written are not rewritten.
- Matching and verification still see the real values: nothing about which expectation matches changes.
- Where text quotes a credential (a mismatch explanation), every occurrence of the value is masked, so a short or common
  value may mask the same text elsewhere in that message. Values over 4,096 characters, or past the first 10,000 values
  or 262,144 characters of one entry, are masked only in their own field, with a one-time warning.
- It costs CPU each time the log is shown: retrieving 2,000 proxied entries took about 1.6 times as long, and a
  verification failure listing 10,000 requests about 2.5 times.

Turn on [`redactSecretsInRecordedExpectations`](#redact-secrets-in-recorded-expectations) as well to mask secrets
everywhere they can be seen.

### Log raw network traffic

Accepted, and has no effect: the server writes no raw traffic to its console, with it on or off. It is set before start
(`PUT /mockserver/configuration` refuses it). To see what a client sent, retrieve the recorded requests or the event
log's `LOG_ENTRIES` ([Debugging](debugging.md)), or capture the traffic outside the server with `tcpdump` or a proxy in
front of it.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.logRawNetworkTraffic`
- **Environment variable:** `MOCKSERVER_LOG_RAW_NETWORK_TRAFFIC`

## Dashboard analytics configuration

The dashboard can send anonymous usage events to a PostHog instance you run. It sends nothing unless an endpoint and a
key are both set, and the image sets neither. [Dashboard privacy](dashboard-privacy.md) lists what would be sent and
every way to turn it off.

### Dashboard analytics enabled

The kill switch: `false` keeps the analytics code from loading at all, with no fetch, no events and no consent banner,
whatever else is set. `true` alone does nothing without an endpoint and a key.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.dashboardAnalyticsEnabled`
- **Environment variable:** `MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED`

### Dashboard analytics endpoint

The base URL of your PostHog instance (its `api_host`, such as `https://posthog.example.com`). Empty, analytics is off;
the server never falls back to PostHog's cloud. Set before start: a `PUT` cannot change it, so a caller cannot send
every
dashboard viewer's events elsewhere.

- **Type** string (URL), **default** empty: analytics off
- **System property and properties-file key:** `mockserver.dashboardAnalyticsEndpoint`
- **Environment variable:** `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT`

### Dashboard analytics key

The PostHog project key, write-only, for that instance. Empty, analytics is off. It reaches the dashboard in the
browser with the configuration, and can only send events, not read them.

- **Type** string, **default** empty: analytics off
- **System property and properties-file key:** `mockserver.dashboardAnalyticsKey`
- **Environment variable:** `MOCKSERVER_DASHBOARD_ANALYTICS_KEY`

### Dashboard analytics distribution

Which build of the server sent an event, as the `distribution` of each `app_open` event: `docker-standard`,
`docker-graaljs`, `docker-clustered`, `docker-http3`, `helm` or `binary`; any other value is sent as `unknown`. The
image sets
`docker-standard` (`docker-clustered` for its clustered build) and the Helm chart `helm`; there is no need to set it.

- **Type** string, **default** empty
- **System property and properties-file key:** `mockserver.dashboardAnalyticsDistribution`
- **Environment variable:** `MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION`

### OpenTelemetry (metrics, GenAI spans and trace context)

Export to an OpenTelemetry collector over OTLP (HTTP and protobuf), in parts that are each off by default and fail
softly: a start-up error logs one line and never stops the server or touches a response.
[Observability](observability.md)
lists what is exported.

**Metrics** pushes the server's metrics (requests, matches, actions, the LLM and chaos counters) to OTLP, beside or in
place of the Prometheus endpoint; they read the same values, so both views agree. The process metrics are
OpenTelemetry's (`process.cpu.time`, `process.memory.usage`, `process.thread.count` and the rest). **GenAI spans** emit
one span per LLM completion the server answers or forwards, following the GenAI semantic conventions: provider
(`gen_ai.system`, found from the target host when forwarding), model, token usage and finish reason. Neither adds
automatic instrumentation. **Trace context** reads the W3C `traceparent` and `tracestate` of incoming requests.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | boolean | `false` | Pushes metrics. |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | integer (seconds) | `60` | How often. |
| `mockserver.otelMetricsTemporality` | `MOCKSERVER_OTEL_METRICS_TEMPORALITY` | `cumulative` or `delta` | `cumulative` | How counters and histograms are reported: running totals or changes since the last push. `delta` suits backends such as New Relic, which then keep fewer series. Prometheus is always cumulative; another value means `cumulative`. |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | boolean | `false` | Emits GenAI spans. |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | string (URL) | empty: `OTEL_EXPORTER_OTLP_ENDPOINT`, else `http://localhost:4318` | The collector's base URL; `/v1/metrics` and `/v1/traces` are added. Blank counts as unset. |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | boolean | `false` | Copies the request's `traceparent` (and `tracestate`) onto the mocked response, to correlate pairs in a distributed trace. |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | boolean | `false` | Gives a request without `traceparent` a new random trace id. |

```bash nocheck
MOCKSERVER_OTEL_METRICS_ENABLED=true MOCKSERVER_OTEL_TRACES_ENABLED=true \
MOCKSERVER_OTEL_ENDPOINT=http://otel-collector:4318 mock-server run -p 1080
```

### Prometheus remote write (push metrics)

Pushes the series `/mockserver/metrics` serves, the whole registry, to a Prometheus remote-write endpoint at an
interval,
for short-lived pods and set-ups without a scraper: Prometheus with `--web.enable-remote-write-receiver`, Grafana Cloud
and Mimir, New Relic, VictoriaMetrics, Thanos Receive. Always cumulative. It is off by default and fails softly: a
failed
push logs one line. Credentials are never logged.

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.prometheusRemoteWriteEnabled` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_ENABLED` | boolean | `false` | Pushes. |
| `mockserver.prometheusRemoteWriteUrl` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_URL` | string (URL) | empty | Where to `POST`, such as `http://prometheus:9090/api/v1/write`. Empty with pushing on logs a warning and pushes nothing. |
| `mockserver.prometheusRemoteWriteProtocolVersion` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_PROTOCOL_VERSION` | `v1` or `v2` | `v1` | `v2` (Remote-Write 2.0) interns labels and carries metadata; use it only if the receiver takes it. Another value means `v1`. |
| `mockserver.prometheusRemoteWriteIntervalSeconds` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_INTERVAL_SECONDS` | integer (seconds) | `60` | How often; at least `1`. |
| `mockserver.prometheusRemoteWriteBearerToken` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BEARER_TOKEN` | string (secret) | none | A bearer token; wins over Basic. |
| `mockserver.prometheusRemoteWriteBasicAuthUsername` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_USERNAME` | string | none | Basic user name, used when there is no token. |
| `mockserver.prometheusRemoteWriteBasicAuthPassword` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_PASSWORD` | string (secret) | none | Basic password. |
| `mockserver.prometheusRemoteWriteHeaders` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_HEADERS` | list of `name=value` | empty | Extra headers, comma-separated, applied last (so a custom `Authorization` wins): New Relic's `Api-Key`, Mimir's `X-Scope-OrgID`. |

`GET /mockserver/configuration` masks the credential headers of the list: `Api-Key=NRAK-1234,X-Scope-OrgID=tenant-a`
reads back as `Api-Key=***REDACTED***,X-Scope-OrgID=tenant-a`, and sending that back keeps the real key. [Credentials
when you read the configuration back](#credentials-when-you-read-the-configuration-back) says how to edit such a list.

### Streaming response idle timeout

Closes a streamed upstream response that has sent nothing for this many seconds, logging the captured part as cut
short; the client's response ends incomplete. Each chunk restarts the clock, and time spent waiting for a slow client to
take what already arrived does not count; a client that stops reading is cut off by the
[response write stall timeout](#response-write-stall-timeout) instead. `0` never closes a stream for idleness, so a
stalled upstream holds its connection for good.

- **Type** integer (seconds), **default** `60`
- **System property and properties-file key:** `mockserver.streamIdleTimeoutSeconds`
- **Environment variable:** `MOCKSERVER_STREAM_IDLE_TIMEOUT_SECONDS`

### Record client-closed streams as complete

A streamed forward whose client closes it part way (a disconnect, or a reset of its HTTP/2 or HTTP/3 stream) is
recorded truncated, with no chunk timing. With this on, it is recorded complete instead, keeping
`x-mockserver-chunk-delays-ms` and marked `x-mockserver-stream-closed-by-client: true`, so a recording of a stream that
a client chose to leave early replays as a whole one. Only a close the client makes counts: a stream the upstream
breaks, and every close the server makes itself (a response write stall, an error or chaos action, a protocol or QUIC
transport error, the leg of a tunnel, a stop, a breakpoint `CLOSE`), is still recorded truncated, and the first close
decides. A close-delimited upstream response (no `Content-Length`, not chunked) that the server closes for a reason of its own
is recorded truncated too, with this on or off. `PUT /mockserver/configuration` changes it for the streams that start afterwards.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.recordClientClosedStreamsComplete`
- **Environment variable:** `MOCKSERVER_RECORD_CLIENT_CLOSED_STREAMS_COMPLETE`

### Record open streams on stop

A streamed forward is recorded when its stream ends, so a stream the upstream never ends (an event stream, say) is lost
if the server stops first. With this on, a stop (`PUT /mockserver/stop`, an in-process `stop()`, or `SIGINT` or `SIGTERM`
of the command line) first ends each open recorded stream: the client sees the normal end of the stream, and the forward
is recorded as complete, with its `x-mockserver-chunk-delays-ms` and the header
`x-mockserver-stream-closed-by-mockserver-stop: true`. The stop then waits for the recording to reach
`persistedRecordedExpectationsPath`. Every path of a stop shares one wait of 5 seconds: a later call still ends the
streams opened since, but waits only for what is left, and a stream not recorded in time is reported once in a `WARN`.
[`maxStreamingCaptureBytes`](#maximum-streaming-response-body-capture) still limits what is kept. Setting it also makes a signal stop the server the way
`PUT /mockserver/stop` does ([Stopping](operations.md#stopping)). `PUT /mockserver/configuration` changes it for the
streams that start afterwards.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.recordOpenStreamsOnStop`
- **Environment variable:** `MOCKSERVER_RECORD_OPEN_STREAMS_ON_STOP`

### Record truncated stream timing

A streamed forward recorded truncated (the upstream closes or resets without ending it, it goes idle past
[`streamIdleTimeoutSeconds`](#streaming-response-idle-timeout), its upstream call fails, or it passes
[`maxStreamingCaptureBytes`](#maximum-streaming-response-body-capture)) is recorded without chunk timing. With this on it
keeps `x-mockserver-chunk-delays-ms` for the chunks captured before the cut and stays marked
`x-mockserver-stream-truncated: true`; nothing is timed after the cut, so memory stays bounded. `record_llm_fixtures` then
turns a truncated `text/event-stream` recording with that timing into an SSE response that replays the events captured
before the cut with their recorded delays, leaves out an event the cut ended part way, adds an
`x-mockserver-fixture-warning` header, and ends the stream normally. A truncated recording of any other content type,
and every recording with this off, becomes a single static response as before. A stream the client closes is covered by
[Record client-closed streams as complete](#record-client-closed-streams-as-complete). `PUT /mockserver/configuration`
changes it for the streams that start afterwards.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.recordTruncatedStreamTiming`
- **Environment variable:** `MOCKSERVER_RECORD_TRUNCATED_STREAM_TIMING`

### Global response delay

Adds this many milliseconds to every response an expectation sends, on top of the expectation's own delay: 200 here and
100 on the expectation make 300. A quick way to give every mocked endpoint some latency.

- **Type** integer (milliseconds), **default** empty: no delay
- **System property and properties-file key:** `mockserver.globalResponseDelayMillis`
- **Environment variable:** `MOCKSERVER_GLOBAL_RESPONSE_DELAY_MILLIS`

### Graceful shutdown connection drain

On stop (`PUT /mockserver/stop`, `ClientAndServer.stop()`), the server stops accepting connections and waits
up to this many milliseconds for requests in progress to finish; at the deadline it logs a `WARN` with how many were
left and stops anyway. A streamed response is in progress until its last event; a kept-alive connection, a WebSocket or
a `CONNECT` tunnel does not hold the stop. `0` stops at once.

- **Type** integer (milliseconds), **default** `15000` (15 seconds)
- **System property and properties-file key:** `mockserver.stopDrainMillis`
- **Environment variable:** `MOCKSERVER_STOP_DRAIN_MILLIS`

## Liveness configuration

### Path for HTTP GET liveness / healthcheck probes

A path that answers `GET` with the server's status (`200`, its version and bound ports), as `PUT /mockserver/status`
does, for probes that can only send a `GET`. It is answered before any expectation or proxying. Empty, only
`PUT /mockserver/status` answers.

- **Type** string (path), **default** empty: none
- **System property and properties-file key:** `mockserver.livenessHttpGetPath`
- **Environment variable:** `MOCKSERVER_LIVENESS_HTTP_GET_PATH`

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{"livenessHttpGetPath": "/health"}'
curl -s http://localhost:1080/health
```

```text
{
  "artifactId" : "mockserver-core",
  "gitHash" : "98be534e",
  "groupId" : "org.mock-server",
  "ports" : [ 1080 ],
  "version" : "9.4.1"
}
```

## Multi-Tenancy (namespacing) configuration

### Request header that scopes matching to a namespace (tenant)

Lets several teams or suites share one server without their expectations colliding. An expectation may have a
`namespace`; a request picks its namespace with this header, and then matches the expectations of that namespace and
the global ones (with no namespace), never another's. A request without the header matches only global expectations.
With no namespaced expectations, nothing changes.

- **Type** string (header name), **default** `X-MockServer-Namespace`
- **System property and properties-file key:** `mockserver.matchNamespaceHeader`
- **Environment variable:** `MOCKSERVER_MATCH_NAMESPACE_HEADER`

`PUT /mockserver/clear?type=expectations&namespace=T` clears only namespace `T`, and
`PUT /mockserver/retrieve?type=active_expectations&namespace=T` returns `T`'s expectations and the global ones; both
also take the namespace as the header. [Running tests in parallel](running-tests-in-parallel.md) uses it.

## OpenAPI configuration

How expectations made from OpenAPI specifications behave, and the validating proxy. [OpenAPI](openapi.md) covers them.

### OpenAPI context path prefix

A prefix added to every path taken from a specification: with `/api/v1`, the spec's `/items` is matched at
`/api/v1/items`.

- **Type** string (path), **default** empty
- **System property and properties-file key:** `mockserver.openAPIContextPathPrefix`
- **Environment variable:** `MOCKSERVER_OPENAPI_CONTEXT_PATH_PREFIX`

### OpenAPI response validation

Checks each response of an expectation made from a specification against the schema it came from, and logs any
violation as `OPENAPI_RESPONSE_VALIDATION_FAILED`. The response is sent either way.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.openAPIResponseValidation`
- **Environment variable:** `MOCKSERVER_OPENAPI_RESPONSE_VALIDATION`

### Enforce response validation for mocks

With [`openAPIResponseValidation`](#openapi-response-validation) on, replaces a response that fails validation with
`502`
and the list of violations, as [`validateProxyEnforce`](#validation-proxy-enforce) does for proxied traffic.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.enforceResponseValidationForMocks`
- **Environment variable:** `MOCKSERVER_ENFORCE_RESPONSE_VALIDATION_FOR_MOCKS`

### Validate requests against OpenAPI spec

Checks a request matched by an expectation made from a specification against that specification before answering: one
that breaks it (a missing or malformed body) gets `400` with the violations and is logged as
`OPENAPI_REQUEST_VALIDATION_FAILED`. Expectations with their own request matcher are not affected.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.validateRequestsAgainstOpenApiSpec`
- **Environment variable:** `MOCKSERVER_VALIDATE_REQUESTS_AGAINST_OPENAPI_SPEC`

### Validation proxy OpenAPI spec

A specification (URL, file path, or the JSON or YAML itself) that every forwarded or proxied request, and its upstream
response, is checked against. Violations are logged as `OPENAPI_REQUEST_VALIDATION_FAILED` and
`OPENAPI_RESPONSE_VALIDATION_FAILED`; traffic passes unless [`validateProxyEnforce`](#validation-proxy-enforce) is on.
`--validate-openapi <spec>` on the command line sets it.

- **Type** string, **default** empty: off
- **System property and properties-file key:** `mockserver.validateProxyOpenAPISpec`
- **Environment variable:** `MOCKSERVER_VALIDATE_PROXY_OPENAPI_SPEC`

### Validation proxy enforce

With a [validation spec](#validation-proxy-openapi-spec) set, refuses a forwarded request that breaks it with `400` and
replaces an upstream response that breaks it with `502`. A streamed response is already on its way when it is checked,
so it is only reported. `--validate-enforce` on the command line sets it.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.validateProxyEnforce`
- **Environment variable:** `MOCKSERVER_VALIDATE_PROXY_ENFORCE`

### Generate realistic example values

Fills a schema without an `example` with plausible values for its format (email addresses, dates, UUIDs) instead of
fixed placeholders. The values are deterministic: the same seed gives the same output.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.generateRealisticExampleValues`
- **Environment variable:** `MOCKSERVER_GENERATE_REALISTIC_EXAMPLE_VALUES`

## Async messaging configuration

Defaults for AsyncAPI broker mocking ([AsyncAPI](asyncapi.md)). A `brokerConfig` in the body of
`PUT /mockserver/asyncapi` overrides them for that request.

### Default Kafka bootstrap servers

The Kafka brokers used when a request gives no `brokerConfig.kafkaBootstrapServers`. Empty, every request must name its
brokers. They are the only brokers a SASL request (`securityProtocol` `SASL_PLAINTEXT` or `SASL_SSL`) may use, because
the server holds its login, so a SASL request needs this set. Set at start; a `PUT` ignores it with a warning.

- **Type** string (`host:port`, comma-separated), **default** empty
- **System property and properties-file key:** `mockserver.asyncKafkaBootstrapServers`
- **Environment variable:** `MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS`

### Default MQTT broker URL

The MQTT broker used when a request gives no `brokerConfig.mqttBrokerUrl`, such as `tcp://localhost:1883`.

- **Type** string (URL), **default** empty
- **System property and properties-file key:** `mockserver.asyncMqttBrokerUrl`
- **Environment variable:** `MOCKSERVER_ASYNC_MQTT_BROKER_URL`

### Default AMQP (RabbitMQ) URI

The AMQP broker used when a request gives no `brokerConfig.amqpUri`, such as `amqp://guest:guest@localhost:5672/`. Each
channel's exchange and routing key come from its `bindings.amqp`.

- **Type** string (URI), **default** empty
- **System property and properties-file key:** `mockserver.asyncAmqpUri`
- **Environment variable:** `MOCKSERVER_ASYNC_AMQP_URI`

### Kafka SASL JAAS configuration

The Kafka SASL login (a JAAS configuration) the server uses when a request asks for `SASL_PLAINTEXT` or `SASL_SSL`; the
request picks the protocol and the `saslMechanism`, this gives the user name and password.

- **Type** string (secret), **default** none
- **System property and properties-file key:** `mockserver.asyncKafkaSaslJaasConfig`
- **Environment variable:** `MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG`

The login goes only to the brokers of [`asyncKafkaBootstrapServers`](#default-kafka-bootstrap-servers): a SASL request
must name none or the same ones (in any order), and one naming others gets `400` with nothing sent, so a caller cannot
collect the password with a broker of its own. It is set at start: `PUT /mockserver/asyncapi` refuses a `saslJaasConfig`
with `400`, `PUT /mockserver/configuration` ignores it with a warning, and it is never returned or printed.

```bash nocheck
MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG='org.apache.kafka.common.security.plain.PlainLoginModule required username="inventory" password="change-me";'
```

### Kafka TLS key and trust stores

The trust store, and the key store for mutual TLS, the Kafka client uses when a request asks for the `SSL` or `SASL_SSL`
`securityProtocol`. Each of the five is a system property, a properties-file key and an environment variable:

- `mockserver.asyncKafkaSslTruststoreLocation` / `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION` (a file path)
- `mockserver.asyncKafkaSslTruststorePassword` / `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD` (a password; secret)
- `mockserver.asyncKafkaSslKeystoreLocation` / `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_LOCATION` (a file path)
- `mockserver.asyncKafkaSslKeystorePassword` / `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_PASSWORD` (a password; secret)
- `mockserver.asyncKafkaSslKeyPassword` / `MOCKSERVER_ASYNC_KAFKA_SSL_KEY_PASSWORD` (a password; secret)

They are set at start. `PUT /mockserver/asyncapi` refuses a `kafkaSecurity` `ssl*` field (in any spelling, and the same
keys directly in `brokerConfig`) with `400` naming the property and the environment variable that replace it, never
echoing the value; `PUT /mockserver/configuration` ignores all five with a warning, a password whatever its value. The
passwords are never returned, printed or logged; `GET /mockserver/configuration` shows the two locations. While any is
set, an `SSL` request is bound to [`asyncKafkaBootstrapServers`](#default-kafka-bootstrap-servers) as a SASL request is,
so the certificate goes only to brokers you chose.

### MQTT TLS key and trust stores

The key store and trust store the MQTT client uses for an `ssl://` or `wss://` broker (any scheme but `tcp://` and
`ws://`), with their passwords and types (`PKCS12` or `JKS`). Each of the six is a system property, a properties-file
key and an environment variable:

- `mockserver.asyncMqttSslKeystoreLocation` / `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_LOCATION` (a file path)
- `mockserver.asyncMqttSslKeystorePassword` / `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_PASSWORD` (a password; secret)
- `mockserver.asyncMqttSslKeystoreType` / `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_TYPE` (a store type)
- `mockserver.asyncMqttSslTruststoreLocation` / `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_LOCATION` (a file path)
- `mockserver.asyncMqttSslTruststorePassword` / `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_PASSWORD` (a password; secret)
- `mockserver.asyncMqttSslTruststoreType` / `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_TYPE` (a store type)

They are set at start. `PUT /mockserver/asyncapi` refuses every `mqttSecurity.sslProperties` key with `400`, never
echoing the value; `PUT /mockserver/configuration` ignores all six with a warning, a password whatever its value. The
passwords are never returned, printed or logged; `GET /mockserver/configuration` shows the other four. While any is set,
a request's `mqttBrokerUrl` that is not `tcp://` or `ws://` must be omitted or equal (ignoring ASCII case)
[`asyncMqttBrokerUrl`](#default-mqtt-broker-url), which the client then connects to, and `asyncMqttBrokerUrl` is itself
fixed at start.

### Maximum recorded messages per channel

The most messages a subscriber keeps per channel; past it the oldest go first, so a busy topic cannot fill the memory.

- **Type** integer, **default** `1000`
- **System property and properties-file key:** `mockserver.asyncRecordedMessageMaxEntries`
- **Environment variable:** `MOCKSERVER_ASYNC_RECORDED_MESSAGE_MAX_ENTRIES`

## MCP (model context protocol) configuration

### Enable MCP endpoint

Serves MCP (the Model Context Protocol, over its streamable HTTP transport, JSON-RPC 2.0) at `/mockserver/mcp`, so AI
assistants can create expectations, verify requests, read traffic and debug mismatches ([MCP setup](mcp-setup.md)). It
is under the same control-plane authentication as the REST API.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.mcpEnabled`
- **Environment variable:** `MOCKSERVER_MCP_ENABLED`

## WASM configuration

### Enable WASM body matching

Lets you upload WebAssembly modules as custom body matchers, run sandboxed from the host ([WASM rules](wasm-rules.md)).

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.wasmEnabled`
- **Environment variable:** `MOCKSERVER_WASM_ENABLED`

### WASM maximum memory pages

The most 64 KiB pages of linear memory a module may use: 256 pages is 16 MiB. Raise it for modules that work on large
bodies.

- **Type** integer (pages), **default** `256`
- **System property and properties-file key:** `mockserver.wasmMaxMemoryPages`
- **Environment variable:** `MOCKSERVER_WASM_MAX_MEMORY_PAGES`

### WASM execution timeout

The longest one call into a module may run, in milliseconds. Modules run while a request is matched, so an endless loop
would hold that thread; a module over the limit is stopped and counts as not matching. `0` removes the limit.

- **Type** integer (milliseconds), **default** `5000`
- **System property and properties-file key:** `mockserver.wasmExecutionTimeoutMillis`
- **Environment variable:** `MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS`

## Extension configuration

Extensions are classes the server loads at start to add behaviour ([Extensions](extensions.md)). This server takes them
from the [callback plugins](../callback-plugins.md), which provide no extensions yet: an extension named in
`extensions` stops the start with the message for a class that is not on the class path, and a jar in `/extensions` is
named on stderr and ignored. The limits below are accepted for the extensions to come. All are set before start;
`PUT /mockserver/configuration` ignores them with a warning, so the control plane can never load code. A limit set
below `1` counts as `1`, except `extensionListenerMaxBytes`.

### Extensions

Extensions to load and start. Each must implement `org.mockserver.extension.Extension` with a public no-argument
constructor; one that cannot load or start stops the start. `--extensions` on the command line sets it.

- **Type** list of class names, **default** empty
- **System property and properties-file key:** `mockserver.extensions`
- **Environment variable:** `MOCKSERVER_EXTENSIONS`

### Extension scanning

Also loads every extension listed in a `META-INF/services/org.mockserver.extension.Extension` file on the class path,
logging where each came from. Only when you control everything on it.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.extensionScanning`
- **Environment variable:** `MOCKSERVER_EXTENSION_SCANNING`

### Extension start timeout

How long each extension's `start`, `onStarted` and `stop` may take; a slow `start` or `onStarted` stops the start.

- **Type** integer (milliseconds), **default** `30000`
- **System property and properties-file key:** `mockserver.extensionStartTimeoutMillis`
- **Environment variable:** `MOCKSERVER_EXTENSION_START_TIMEOUT_MILLIS`

### Extension admin route limit

The most [admin route](extensions.md#serving-your-own-control-plane-routes) calls (under
`/mockserver/extensions/<name>/`) at once; more get `503` with `Retry-After: 1`, logged at most every 10 seconds and
counted as `mock_server_overload_rejections{reason="extension_admin"}`. A call holds its place until its code returns,
even past its timeout.

- **Type** integer, **default** `32`
- **System property and properties-file key:** `mockserver.extensionAdminMaxInFlight`
- **Environment variable:** `MOCKSERVER_EXTENSION_ADMIN_MAX_IN_FLIGHT`

### Extension admin route timeout

How long an admin route may take; past it, the server answers `500`, interrupts the code and drops what it returns
later.

- **Type** integer (milliseconds), **default** `30000`
- **System property and properties-file key:** `mockserver.extensionAdminTimeoutMillis`
- **Environment variable:** `MOCKSERVER_EXTENSION_ADMIN_TIMEOUT_MILLIS`

### Extension listener queue size

Events a listener may have waiting; each listener has its own thread. Past it, events for it are dropped, counted in
`mock_server_extension_listener_dropped_total`, with one warning.

- **Type** integer, **default** `10000`
- **System property and properties-file key:** `mockserver.extensionListenerQueueSize`
- **Environment variable:** `MOCKSERVER_EXTENSION_LISTENER_QUEUE_SIZE`

### Extension listener maximum bytes

The most data events waiting for `ServeEventListener` and `ExpectationLifecycleListener` extensions may hold, split
evenly between them, so one that stops reading fills only its share; what does not fit is dropped and counted. Bodies
are already cut to `maxLoggedBodyBytes` when set. Values below `1` mean the default.

- **Type** integer (bytes), **default** memory-based: about 5% of the assumed heap; 16 MB with no limit
- **System property and properties-file key:** `mockserver.extensionListenerMaxBytes`
- **Environment variable:** `MOCKSERVER_EXTENSION_LISTENER_MAX_BYTES`

### Extension helper timeout

The total time one template may spend in [extension helpers](extensions.md#template-helpers); a call still running when
it is spent is interrupted and the template fails.

- **Type** integer (milliseconds), **default** `1000`
- **System property and properties-file key:** `mockserver.extensionHelperTimeoutMillis`
- **Environment variable:** `MOCKSERVER_EXTENSION_HELPER_TIMEOUT_MILLIS`

### Extension helper maximum in flight

Helper calls at once; one over it fails its template at once rather than wait.

- **Type** integer, **default** `32`
- **System property and properties-file key:** `mockserver.extensionHelperMaxInFlight`
- **Environment variable:** `MOCKSERVER_EXTENSION_HELPER_MAX_IN_FLIGHT`

### Extension request filter and response transformer timeout

The time all [request filters](extensions.md#filtering-every-request-and-transforming-every-response) of one request may
take together, and again for the response transformers. One still running is interrupted and the request gets `500`,
unless it and every extension after it fail open. A gRPC call's `grpc-timeout` includes this time. Keep twice the value
well below `inboundConnectionIdleTimeoutMillis` and `stopDrainMillis`; the server warns at start when it is not.

- **Type** integer (milliseconds), **default** `1000`
- **System property and properties-file key:** `mockserver.extensionDataPlaneTimeoutMillis`
- **Environment variable:** `MOCKSERVER_EXTENSION_DATA_PLANE_TIMEOUT_MILLIS`

### Extension request filter and response transformer maximum in flight

Filter and transformer runs at once, shared; past it a request gets `503` with `Retry-After: 1` (or skips them, when all
involved fail open), counted as `mock_server_overload_rejections{reason="extension_dataplane"}`.

- **Type** integer, **default** `32`
- **System property and properties-file key:** `mockserver.extensionDataPlaneMaxInFlight`
- **Environment variable:** `MOCKSERVER_EXTENSION_DATA_PLANE_MAX_IN_FLIGHT`



## gRPC configuration

[gRPC](grpc.md) covers mocking gRPC services.

### Enable gRPC support

Takes gRPC requests on HTTP/2, turns their protobuf into JSON and matches them against expectations, once descriptors
are loaded (from the two directories below or with `PUT /mockserver/grpc/descriptors`); without descriptors nothing is
intercepted.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.grpcEnabled`
- **Environment variable:** `MOCKSERVER_GRPC_ENABLED`

### gRPC descriptor directory

A directory of compiled descriptor sets (`.dsc` or `.desc`), all loaded at start. Make one with
`protoc --descriptor_set_out=inventory.dsc --include_imports inventory.proto`.

- **Type** string (directory), **default** none
- **System property and properties-file key:** `mockserver.grpcDescriptorDirectory`
- **Environment variable:** `MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY`

### gRPC proto source directory

A directory of `.proto` files compiled with `protoc` at start.

- **Type** string (directory), **default** none
- **System property and properties-file key:** `mockserver.grpcProtoDirectory`
- **Environment variable:** `MOCKSERVER_GRPC_PROTO_DIRECTORY`

### gRPC protoc path

The `protoc` to run for [`grpcProtoDirectory`](#grpc-proto-source-directory); the default finds it on `PATH`. Set
before start: a `PUT` cannot choose which program the server runs.

- **Type** string (path), **default** `protoc`
- **System property and properties-file key:** `mockserver.grpcProtocPath`
- **Environment variable:** `MOCKSERVER_GRPC_PROTOC_PATH`

## DNS configuration

[DNS](dns.md) covers mocking DNS answers.

### Enable DNS mocking

Starts a UDP DNS server that answers queries from DNS expectations (record types `A`, `AAAA`, `CNAME`, `MX`, `SRV`,
`TXT`
and `PTR`). If its [port](#dns-port) cannot be opened, the server does not start at all, rather than run without DNS.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.dnsEnabled`
- **Environment variable:** `MOCKSERVER_DNS_ENABLED`

### DNS port

The UDP port of the DNS server. `0` picks a free one, skipping ports another program holds, so queries to it on
`127.0.0.1` reach this server. It listens on [`localBoundIP`](#local-bound-ip-for-accepting-socket-connection), or on
every address when that is empty. Used only with [`dnsEnabled`](#enable-dns-mocking).

- **Type** integer, **default** `0`
- **System property and properties-file key:** `mockserver.dnsPort`
- **Environment variable:** `MOCKSERVER_DNS_PORT`

The port in use is in the `dnsPort` field of `PUT /mockserver/status` (`{"ports":[1080],"dnsPort":53053,...}`, absent
while DNS is off), and in the start-up line `DNS mock server started on port: ...`. With the
[Java launcher](../java-launcher.md), `ClientAndServer.getDnsPort()` throws `UnsupportedOperationException`: read the
status instead.

When the port cannot be opened, the server closes the ports it had opened, prints one line and exits with a non-zero
status, so a container stops (and in Kubernetes shows `CrashLoopBackOff`) rather than run without DNS:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=5353) but UDP port 5353 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false to run without DNS mocking (underlying error: NativeIoException: bind(..) failed with error(-98): Address already in use)
```

The text after `underlying error:` varies by platform; look for `Address already in use` or `Permission denied`.

- **Another program holds the port.** On `53` it is often the host's resolver (`systemd-resolved`, `dnsmasq`); `5353`
  is mDNS, taken on macOS and on Linux with Avahi. On macOS that includes a program listening on IPv4 only, since
  queries
  to `127.0.0.1` would reach it; the error then names the conflict and gives an `lsof` command to find it.
- **Another server has the same `dnsPort`**, as parallel test forks sharing one properties file: every one but the first
  fails to start. Give each its own port, or `0`.
- **The port needs privileges** (`Permission denied`): on Linux a port below 1024 needs root unless
  `net.ipv4.ip_unprivileged_port_start` allows it. The image runs as a non-root user, so this happens with
  `--network host` or wherever that setting is 1024 (Docker sets it to 0 inside a container, so `53` usually works
  there). The message lists the fixes: a port from 1024 published as the one you want (`-p 53:5053/udp` with
  `dnsPort=5053`), running as root (`--user 0`), or `--sysctl net.ipv4.ip_unprivileged_port_start=53`.
  `--cap-add NET_BIND_SERVICE` does not help a non-root user.

A `dnsPort` that is not a port number (above 65535) fails the same way, with `its server could not start on UDP port
...` in the line.

### DNS response size and record limits

The DNS server speaks UDP only. An answer larger than the client's UDP limit (512 bytes, or the larger size an EDNS(0)
client advertises, usually 4096) is sent with as many whole records as fit and the `TC` (truncated) flag; a resolver
then
retries over TCP, which is not served. To return many records, stay under the limit or use an EDNS(0) client.

- A `TXT` value over 255 bytes is split into several strings, as RFC 1035 requires; resolvers join them, so a long DKIM
  key arrives whole.
- A record that cannot be encoded (an IP address that does not parse, an IPv6 value in an `A` record, a label over 63
  bytes, a name over 255 bytes) makes the answer `SERVFAIL`, with the reason logged, rather than a plausible but wrong
  answer.

## Service mesh / sidecar configuration

Running the server as a Kubernetes sidecar that intercepts traffic transparently. [Transparent
proxy](transparent-proxy.md) has the set-ups.

### Transparent proxy enabled

Treats every connection as a proxy request whose target is its `Host` header, so iptables `REDIRECT` interception works
without clients sending `CONNECT` or knowing about a proxy. A request an expectation matches is answered by it; any
other is forwarded to its original target.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.transparentProxyEnabled`
- **Environment variable:** `MOCKSERVER_TRANSPARENT_PROXY_ENABLED`

On Linux, the original destination of a `REDIRECT`ed connection (`SO_ORIGINAL_DST`) is read from the connection-tracking
table.

### Transparent proxy TPROXY mode

Finds the original destination with Linux TPROXY instead of `REDIRECT`: it is the socket's local address, which the
TPROXY target keeps, so the server forwards to the real address rather than trusting `Host`. Needs Linux,
`CAP_NET_ADMIN`, and TPROXY iptables rules.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.transparentProxyTproxy`
- **Environment variable:** `MOCKSERVER_TRANSPARENT_PROXY_TPROXY`

### Transparent proxy eBPF original destination resolution

Finds the original destination in a pinned eBPF hash map, keyed by socket cookie, that an external `cgroup/connect4`
program fills: another way to recover it than TPROXY. Needs Linux, `CAP_BPF`, a kernel with BTF, and that program.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.transparentProxyEbpf`
- **Environment variable:** `MOCKSERVER_TRANSPARENT_PROXY_EBPF`

### Transparent proxy eBPF map path

The pinned map for [eBPF resolution](#transparent-proxy-ebpf-original-destination-resolution): a BPF hash map with a
`u64` key (the socket cookie) and a 6-byte value (IPv4 address and port, network byte order).

- **Type** string (path), **default** `/sys/fs/bpf/mockserver_orig_dst`
- **System property and properties-file key:** `mockserver.transparentProxyEbpfMapPath`
- **Environment variable:** `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH`

### Proxy protocol trusted sources

The connection sources a [PROXY protocol header](transparent-proxy.md#a-proxy-protocol-header) is accepted from when
`transparentProxyEnabled` is on: IPv4 and IPv6 addresses and CIDR blocks, separated by commas (`10.0.1.17`,
`10.0.1.0/24`, `fd00:1::/64`). A connection from any other source that starts with a PROXY protocol header, version 1
or 2, is closed as soon as the signature is read; the header is neither applied nor passed on. A connection that sends
no header is not affected, and neither is the loopback leg of a tunnel. List the load balancer that adds the header,
never a range clients connect from.

The source is the TCP peer of the connection, which behind a load balancer that keeps client addresses is the client,
not the balancer. An IPv4-mapped IPv6 peer is matched as the IPv4 address it carries. An entry is refused, and so is
the start, before any port is bound, when it is a host name, is negated, has bits set after its prefix (`10.1.2.3/8`),
is `/0`, covers every IPv4 address (an IPv6 block that contains `::ffff:0:0/96`), has a zone ID, has an IPv4 part with
a leading zero, is written `::a.b.c.d`, or when the value is not blank and lists no entry. The check is made even
while `transparentProxyEnabled` is off, because a configuration update can turn it on. The entries in force are logged
at start.

A refusal is logged as a warning at most once a minute, with the number of refusals since the last warning, and at
`DEBUG` in between, so a client that keeps sending headers cannot fill the event log.

It is fixed at startup: a configuration update that supplies another value is ignored, and a warning is logged.

- **Type** string (comma-separated IP addresses and CIDR blocks), **default** empty, which accepts a header from any
  source
- **System property and properties-file key:** `mockserver.proxyProtocolTrustedSources`
- **Environment variable:** `MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES`

## Clustering configuration

Several servers sharing one state: expectations and scenario state replicate across the servers that share a cluster
name, over a JGroups-compatible transport built into the binary. Each server still records only the requests it
received; [fan-in](#cluster-verify-fan-in) gathers them for verification. [Persisting
expectations](persisting-expectations.md) shows a cluster.

```mermaid
flowchart LR
    accTitle: Three clustered servers behind a load balancer share expectations and gather recorded requests for verification
    LB["Load balancer"] --> A["mock-server A"]
    LB --> B["mock-server B"]
    LB --> C["mock-server C"]
    A <-- "expectations (JGroups)" --> B
    B <-- "expectations (JGroups)" --> C
    T["Test: PUT /mockserver/verify"] --> A
    A -. "clusterVerifyFanIn: recorded requests" .-> B
    A -. "clusterVerifyFanIn: recorded requests" .-> C
```

### State backend

Where expectations and the request log live: `memory`, each server on its own, or `infinispan`, replicated across a
cluster. Both are part of the binary; nothing has to be added.

- **Type** `memory` or `infinispan`, **default** `memory`
- **System property and properties-file key:** `mockserver.stateBackend`
- **Environment variable:** `MOCKSERVER_STATE_BACKEND`

### Cluster enabled

Joins a cluster over the network. Off, a server runs alone, with no transport.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.clusterEnabled`
- **Environment variable:** `MOCKSERVER_CLUSTER_ENABLED`

### Cluster name

Servers with the same name form one cluster. Change it to keep separate clusters apart on one network.

- **Type** string, **default** `mockserver-cluster`
- **System property and properties-file key:** `mockserver.clusterName`
- **Environment variable:** `MOCKSERVER_CLUSTER_NAME`

### Cluster transport config

A JGroups XML file describing the transport. Empty uses a built-in `SHARED_LOOPBACK` stack, for one process only (no
network). For hosts on a network, give a file with a real transport and a discovery protocol. The protocols the server
runs are `TCP`, `SHARED_LOOPBACK`, `TCPPING`, `dns.DNS_PING`, `SHARED_LOOPBACK_PING`, `MERGE3`, `FD_ALL3`,
`VERIFY_SUSPECT2`, `NAKACK2`, `UNICAST3`, `STABLE`, `GMS`, `UFC`, `MFC` and `FRAG2`; a file naming another stops the
start with `unsupported protocol ...` before anything binds.

- **Type** string (path), **default** empty: the built-in `SHARED_LOOPBACK` stack
- **System property and properties-file key:** `mockserver.clusterTransportConfig`
- **Environment variable:** `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG`

### Cluster shared times enabled

How a limited-use expectation (`Times.exactly(n)`) counts its uses in a cluster. On, the count is shared by a
compare-and-set on the replicated store, so it answers exactly *n* times across the cluster, at the cost of a
synchronous replicated write each time it matches. Off, each server counts on its own, faster, and the cluster may
answer up to *n* times per server.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.clusterSharedTimesEnabled`
- **Environment variable:** `MOCKSERVER_CLUSTER_SHARED_TIMES_ENABLED`

### Cluster verify fan-in

Each server keeps its own record of the requests it received, so behind a load balancer a verification sees only the
traffic that reached the server it asked, and can pass or fail on a part of the picture. With fan-in on, a server asks
every peer in [`clusterVerifyFanInPeers`](#cluster-verify-fan-in-peers) for its records, merges them, and verifies or
retrieves over the whole cluster; if a peer cannot be reached, the call fails rather than answer from part of the data.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.clusterVerifyFanIn`
- **Environment variable:** `MOCKSERVER_CLUSTER_VERIFY_FAN_IN`

### Cluster verify fan-in peers

The base URLs of the other servers, comma-separated (`http://mockserver-1:1080,http://mockserver-2:1080`): every server
but this one. Empty, fan-in does nothing. Fixed at start: fan-in sends the [peer token](#cluster-fan-in-peer-auth-token)
to each, so a caller of the API must not be able to add a host.

- **Type** list of URLs, **default** empty
- **System property and properties-file key:** `mockserver.clusterVerifyFanInPeers`
- **Environment variable:** `MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS`

### Cluster fan-in peer auth token

The `Authorization` value sent to peers during fan-in, used exactly as given (so with its scheme: `Bearer eyJ...`),
for a control plane that requires authentication. Set the same on every server; leave it empty when the control plane is
open. Treat it as a shared secret and prefer TLS between servers. It is never returned by
`GET /mockserver/configuration`, and is fixed at start (a `PUT` is ignored with a warning that does not show it).

- **Type** string (secret), **default** empty: none sent
- **System property and properties-file key:** `mockserver.clusterFanInPeerAuthToken`
- **Environment variable:** `MOCKSERVER_CLUSTER_FAN_IN_PEER_AUTH_TOKEN`

## Cloud blob store configuration

Where blobs (persisted expectations, recorded cassettes, fixture files) are kept: the local disk, memory, or a cloud
object store. The S3, GCS and Azure stores are built in; a cloud type starts only when its module is listed in
[`blobStoreModules`](#cloud-blob-store-modules), which stands for the module being on a class path. The Azure store
signs an account SAS from the connection string's key.

### Blob store type

`filesystem` writes to the local disk; `memory` keeps blobs in the process, lost when it exits; `s3`, `gcs` and `azure`
use that object store, configured below.

- **Type** `filesystem`, `memory`, `s3`, `gcs` or `azure`, **default** `filesystem`
- **System property and properties-file key:** `mockserver.blobStoreType`
- **Environment variable:** `MOCKSERVER_BLOB_STORE_TYPE`

| Property | Environment variable | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `mockserver.blobStoreBucket` | `MOCKSERVER_BLOB_STORE_BUCKET` | string | empty | The S3 or GCS bucket; required for those. |
| `mockserver.blobStoreRegion` | `MOCKSERVER_BLOB_STORE_REGION` | string | empty: `us-east-1` | The S3 region. |
| `mockserver.blobStoreEndpoint` | `MOCKSERVER_BLOB_STORE_ENDPOINT` | string (URL) | empty: the cloud's own | Another endpoint: an S3-compatible store (MinIO, LocalStack) or a GCS emulator (fake-gcs-server), such as `http://localhost:9000`. |
| `mockserver.blobStoreKeyPrefix` | `MOCKSERVER_BLOB_STORE_KEY_PREFIX` | string | empty | A prefix for every key, to share a bucket. The prefix and key are joined by exactly one `/`, so `mockserver`, `mockserver/` and `/mockserver/` all give `mockserver/persistedExpectations.json`; a leading `/` and doubled `//` are removed, as S3-compatible stores reject `//`. |
| `mockserver.blobStoreContainer` | `MOCKSERVER_BLOB_STORE_CONTAINER` | string | empty | The Azure container; required for Azure. |
| `mockserver.blobStoreConnectionString` | `MOCKSERVER_BLOB_STORE_CONNECTION_STRING` | string (secret) | empty | The Azure connection string, with account name, key and endpoint; required for Azure. |
| `mockserver.blobStoreAccessKeyId` | `MOCKSERVER_BLOB_STORE_ACCESS_KEY_ID` | string (secret) | empty: the default AWS credential chain | An explicit S3 access key id; empty uses the environment, profile or instance (IRSA) role. |
| `mockserver.blobStoreSecretAccessKey` | `MOCKSERVER_BLOB_STORE_SECRET_ACCESS_KEY` | string (secret) | empty: the default AWS credential chain | The secret key that goes with it. |
| `mockserver.blobStoreProjectId` | `MOCKSERVER_BLOB_STORE_PROJECT_ID` | string | empty: from Application Default Credentials | The GCS project. |
| `mockserver.blobStoreRestoreTimeoutSeconds` | `MOCKSERVER_BLOB_STORE_RESTORE_TIMEOUT_SECONDS` | integer (seconds) | `10` | How long the start waits to read persisted expectations back from a cloud store before it starts without them, with a warning; otherwise an unreachable endpoint would hold the start for the cloud SDK's retries (about two minutes on AWS), failing readiness probes. `0` skips the restore. Only with `persistExpectations` and a cloud type (the `filesystem` store reloads through `initializationJsonPath`). Read once at start. |

## Control plane authentication configuration

Who may use the control plane: create expectations, clear, reset, verify, retrieve, stop. Four methods: mTLS, JWT,
[OIDC](#control-plane-oidc-authentication) and HTTP Basic. With several on, mTLS is checked first and every one of mTLS,
JWT and OIDC that is on must pass; Basic is an alternative, so a request passes with valid Basic credentials **or** by
passing the others. Every setting here is fixed at start: a `PUT /mockserver/configuration` with another value is
ignored with a warning, so a caller cannot change who may use the control plane. [Control plane
authentication](control-plane-auth.md) walks through each method.

### Enabled control plane mTLS authentication

Requires control-plane requests to arrive over mTLS, with a client certificate that
[`controlPlaneTLSMutualAuthenticationCAChain`](#control-plane-mtls-authentication-ca-chain) validates.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.controlPlaneTLSMutualAuthenticationRequired`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_REQUIRED`

### Control plane mTLS authentication CA chain

The CA chain, a file or class-path location, that a client certificate must be signed by. Only this chain counts. Unset,
certificates signed by the server's own CA are accepted, unless that is the bundled CA, whose private key is public:
then the server refuses to start (and refuses a change that would lead there) until you set this chain or give it its
own CA with [`certificateAuthorityCertificate`](#fixed-inbound-certificate-authority-x509-certificate-chain) and
[`certificateAuthorityPrivateKey`](#fixed-inbound-certificate-authority-private-key). A chain that contains the bundled
CA
also stops the start, since anyone could make an accepted certificate.

- **Type** string (path), **default** none
- **System property and properties-file key:** `mockserver.controlPlaneTLSMutualAuthenticationCAChain`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`

In the JVM of the Java client, the same property is the only set of CAs the client trusts for the server's certificate,
so it must include the CA that signed it (the server's CA, unless the server has a certificate of its own). If the
client
and a server share the property in one JVM, give the server its own CA and put that CA in the chain.

The environment variable is `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`, unlike the
property's
name.

### Control plane mTLS authentication client private key

The private key, a file or class-path location, that the Java client presents for mTLS. With
[the certificate below](#control-plane-mtls-authentication-client-certificate) it must be a valid pair, signed by a
certificate of the [CA chain](#control-plane-mtls-authentication-ca-chain), directly or through intermediate CAs placed
after it in the certificate file, and must not be a CA or self-signed certificate.

- **Type** string (path), **default** none
- **System property and properties-file key:** `mockserver.controlPlanePrivateKeyPath`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH`

### Control plane mTLS authentication client certificate

The certificate, a file or class-path location, that goes with that key, followed by any intermediate CAs.

- **Type** string (path), **default** none
- **System property and properties-file key:** `mockserver.controlPlaneX509CertificatePath`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH`

### Enabled control plane JWT authentication

Requires control-plane requests to carry a JWT in `Authorization: Bearer <jwt>`, whose signature a key of
[`controlPlaneJWTAuthenticationJWKSource`](#control-plane-jwt-authentication-jwk-source) verifies.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.controlPlaneJWTAuthenticationRequired`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED`

### Control plane JWT authentication JWK source

Where the keys that verify JWT signatures are: a URL, a file or a class-path location of a JWK set.

- **Type** string, **default** none
- **System property and properties-file key:** `mockserver.controlPlaneJWTAuthenticationJWKSource`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_JWK_SOURCE`

### Control plane JWT authentication required audience

The `aud` a JWT must carry. Empty, the audience is not checked, and any validly signed token passes; set it to reject
tokens issued for other services.

- **Type** string, **default** empty: not checked
- **System property and properties-file key:** `mockserver.controlPlaneJWTAuthenticationExpectedAudience`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_EXPECTED_AUDIENCE`

### Control plane JWT authentication matching claims

Claims a JWT must carry with these values, as comma-separated `name=value` pairs: `scope=internal,sub=user-123`.

- **Type** list of `name=value`, **default** none
- **System property and properties-file key:** `mockserver.controlPlaneJWTAuthenticationMatchingClaims`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_MATCHING_CLAIMS`

### Control plane JWT authentication required claims

Claims a JWT must carry, with any value, comma-separated: `scope,sub`.

- **Type** list, **default** none
- **System property and properties-file key:** `mockserver.controlPlaneJWTAuthenticationRequiredClaims`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED_CLAIMS`

### Enabled control plane OIDC authentication

[Control-Plane OIDC authentication](#control-plane-oidc-authentication) has the six settings. It is safe by default: if
one of these does not hold, the OIDC check does not start and every control-plane request is refused with `401`:

- at least one of [`controlPlaneOidcIssuer`](#control-plane-oidc-authentication) and `controlPlaneOidcAudience` is set,
  or a validly signed token issued for anything would pass;
- a remote `controlPlaneOidcJwksUri`, or an issuer used to find it, is `https://`; plain `http://` is allowed only for
  `localhost` and loopback. A file or class-path location also works;
- tokens carry `exp`, and are checked only against asymmetric algorithms (`RS*`, `PS*`, `ES*`, EdDSA): HMAC and
  `alg=none` are always refused.

A request that fails gets a plain `Unauthorized for control plane`; the reason (the expected issuer, audience or scopes)
goes only to the server's log. `controlPlaneOidcRequiredScopes` must all be present. `controlPlaneOidcScopeClaim`
`scope` is read as a space-separated string; array claims such as `scp`, `roles` or `groups` work too. A verified
principal's scopes can then give it a role: [Control-Plane authorization](#control-plane-authorization).

### Enabled control plane basic authentication

Accepts HTTP Basic credentials, a user name and password, for the control plane; the users come from
[`controlPlaneBasicAuthenticationCredentials`](#control-plane-basic-authentication-credentials) and
[`controlPlaneBasicAuthenticationUsersFile`](#control-plane-basic-authentication-users-file). The user name is the
principal in the [audit log](#control-plane-audit-log).

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.controlPlaneBasicAuthenticationRequired`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED`

- Only over HTTPS: credentials sent over plain HTTP get `401`, as anyone on the path could read them (and a plain-HTTP
  `401` never asks a browser for a password).
- After 5 wrong passwords from one address, that address waits 1 second, then 2, 4 and so on up to 60, before new
  credentials are checked. A user who has already logged in is not locked out. Clients behind one shared address (a
  NAT, a load balancer that hides addresses) share the wait.
- With no user configured, or an entry not in the forms below, the server does not start.

### Control plane basic authentication credentials

The users, each `username:passwordHash` or `username:passwordHash:scopes`, separated by `;` or new lines. A plain-text
password is refused; the hash is one of:

- **bcrypt** (`$2y$`, `$2b$`, `$2a$`): `htpasswd -nbB -C 12 admin 'my password'` prints a line to use as it is;
- **argon2** (`$argon2id$`, `$argon2i$`, `$argon2d$`): `echo -n 'my password' | argon2 "$(openssl rand -hex 8)" -id -e`;
- **PBKDF2** (`$pbkdf2-sha256$`, `$pbkdf2-sha512$`): Python passlib's `pbkdf2_sha256.hash('my password')`.

- **Type** string (secret), **default** empty
- **System property and properties-file key:** `mockserver.controlPlaneBasicAuthenticationCredentials`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS`

The scopes, separated by spaces or commas, give the user roles through
[`controlPlaneScopeMapping`](#control-plane-authorization), as OIDC scopes do. Work factors must be within bcrypt cost 4
to 16, PBKDF2 10,000 to 10,000,000 iterations, and argon2 at most 256 MiB, 16 passes and 16 lanes, since every check
runs while requests wait; the server warns at start about a hash below current OWASP guidance (bcrypt cost 10,
PBKDF2-SHA256 600,000 iterations, argon2id 19 MiB with 2 passes). `htpasswd -B` uses cost 5 unless given `-C 12`. The
value is masked when the configuration is printed and never returned by `GET /mockserver/configuration`.

```bash nocheck
MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true \
MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS='admin:$2y$12$Qv0yN...:platform-admins;ci:$2y$12$9fT2a...:qa-team' \
  mock-server run -p 1080
```

### Control plane basic authentication users file

A file of users, one `username:passwordHash[:scopes]` per line in the same forms, as `htpasswd -B` writes it; blank
lines
and lines starting with `#` are skipped. Its users add to those of the credentials property. It holds hashes, so let
only the server's user read it. It is read at start, and again whenever another control-plane authentication setting
changes.

- **Type** string (path), **default** empty
- **System property and properties-file key:** `mockserver.controlPlaneBasicAuthenticationUsersFile`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_USERS_FILE`

### Control plane basic authentication allow insecure (tests only)

Accepts Basic credentials over plain HTTP, where anyone on the path can decode the password: for tests on a network you
do not share, never elsewhere. Behind a proxy that terminates TLS, have the proxy connect to the server over HTTPS
instead. The server warns at start when it is on.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.controlPlaneBasicAuthenticationAllowInsecure`
- **Environment variable:** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_ALLOW_INSECURE`

## TLS configuration

Certificates on the way in (the server's own, which clients see) and on the way out (what the server trusts and
presents when it forwards). [HTTPS and TLS](tls.md) shows the set-ups.

```mermaid
flowchart LR
    accTitle: Which TLS settings apply to which connection
    C["Client or test"] -- "inbound TLS: certificateAuthority*, privateKeyPath, x509CertificatePath, ssl*, tlsMutualAuthentication*" --> M["mock-server"]
    M -- "outbound TLS: forwardProxyTLS*, forwardProxyPrivateKey, forwardProxyCertificateChain, forwardProxyClientCertificatesByHost" --> U["Upstream service"]
    J["Java client"] -- "control plane: controlPlaneTLS*, tlsMutualAuthenticationCertificateChain" --> M
```

Both directions use [`tlsProtocols`](#tls-protocol-versions).

### Inbound TLS (for received requests)

Unless given a certificate of its own, the server makes one for each connection, signed by its certificate authority
(CA), with the names clients use as Subject Alternative Names (SANs). The CA is the bundled one, whose private key is
public, unless you have the server generate its own or give it one.

#### Dynamic inbound certificate authority X.509 and private key

### Dynamically create inbound certificate authority X.509

Generates a CA certificate and key unique to this server, so trusting its CA does not mean trusting a key anyone can
download. The two PEM files go in
[`directoryToSaveDynamicSSLCertificate`](#directory-to-save-dynamic-inbound-certificate-authority-x509-and-private-key),
and are made only when they are not there yet, so restarts with the same directory keep the same CA.
[`proxySetup`](#proxy-setup--generate-unique-secure-ca) sets the same.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.dynamicallyCreateCertificateAuthorityCertificate`
- **Environment variable:** `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE`

### Directory to save dynamic inbound certificate authority X.509 and private key

Where the generated CA (and, with [`preventCertificateDynamicUpdate`](#prevent-dynamic-inbound-x509-update), the
generated
certificate) are written: the working directory by default. Set before start: a `PUT` with another value is ignored
with a warning, so a caller cannot choose where the server writes.

- **Type** string (directory), **default** `.` (the working directory)
- **System property and properties-file key:** `mockserver.directoryToSaveDynamicSSLCertificate`
- **Environment variable:** `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE`

The environment variable is `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE`.

### Proactively initialise TLS during start up

Sets TLS up at start, not at the first TLS connection: a generated CA is made then, and configured keys and certificates
are loaded then, so a mistake in them shows at once.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.proactivelyInitialiseTLS`
- **Environment variable:** `MOCKSERVER_PROACTIVELY_INITIALISE_TLS`

### TLS protocol versions

The TLS versions allowed, inbound and outbound, comma-separated. `TLSv1` and `TLSv1.1` are deprecated (RFC 8996) and
stay off unless [`tlsAllowInsecureProtocols`](#allow-insecure-tls-protocols) allows them: for a client that can speak
only
those, set this to `TLSv1,TLSv1.1,TLSv1.2` and that to `true`.

- **Type** list, **default** `TLSv1.2,TLSv1.3`
- **System property and properties-file key:** `mockserver.tlsProtocols`
- **Environment variable:** `MOCKSERVER_TLS_PROTOCOLS`

### Allow insecure TLS protocols

Keeps `TLSv1` and `TLSv1.1` when [`tlsProtocols`](#tls-protocol-versions) lists them; otherwise they are dropped from
it.
Only for a legacy client that cannot speak TLS 1.2 or 1.3.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.tlsAllowInsecureProtocols`
- **Environment variable:** `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS`

#### Dynamic inbound private key and X.509

### Prevent dynamic inbound X.509 update

The server adds the names it sees (the `Host` of requests and of expectations, the SNI name) to its certificate's SANs.
With this on it uses only [`sslSubjectAlternativeNameDomains`](#inbound-x509-subject-alternative-name-domains) and
[`sslSubjectAlternativeNameIps`](#inbound-x509-subject-alternative-name-ips), and saves the certificate and key it made
as
`Certificate.pem` and `PKCS8PrivateKey.pem` in the certificate directory.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.preventCertificateDynamicUpdate`
- **Environment variable:** `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE`

### Inbound X.509 domain name

The Common Name of the generated certificate, also its first SAN. Change it when clients reach the server by another
name, such as a Compose service name, to have it on the certificate from the start.

- **Type** string, **default** `localhost`
- **System property and properties-file key:** `mockserver.sslCertificateDomainName`
- **Environment variable:** `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME`

### Inbound X.509 subject alternative name domains

The domain names always on the generated certificate, comma-separated: `localhost,inventory.test`.

- **Type** list, **default** `localhost`
- **System property and properties-file key:** `mockserver.sslSubjectAlternativeNameDomains`
- **Environment variable:** `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS`

A Java `Configuration` can add to the list (`addSslSubjectAlternativeNameDomains(String...)`) or clear it
(`clearSslSubjectAlternativeNameDomains()`) rather than replace it.

### Inbound X.509 subject alternative name IPs

The IP addresses always on the generated certificate, comma-separated.

- **Type** list, **default** `127.0.0.1,0.0.0.0`
- **System property and properties-file key:** `mockserver.sslSubjectAlternativeNameIps`
- **Environment variable:** `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS`

A Java `Configuration` has `addSslSubjectAlternativeNameIps(String...)` and `clearSslSubjectAlternativeNameIps()`.

### Maximum dynamic subject alternative names

The most names the server adds to its certificate from what it sees (SNI, `Host`), each addition making a new
certificate. Past it, the oldest added name goes, with a warning, so many distinct names cannot grow the certificate
without bound (and past what a handshake can carry). Configured names, `localhost` among them, never go. Raise it when
one
server proxies more than 100 hosts and you see those warnings, or name mismatches for hosts used early in a long
session.

- **Type** integer, **default** `100`
- **System property and properties-file key:** `mockserver.maxSubjectAlternativeNames`
- **Environment variable:** `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES`

### Inbound X.509 certificate validity (days)

How many days the generated certificate is valid. 397 keeps within Apple's 825-day limit for server certificates (iOS
13,
macOS 10.15), which longer certificates break. The server makes a new one well before it expires. `0` or less means the
default. The generated CA keeps its own ten-year life.

- **Type** integer (days), **default** `397`
- **System property and properties-file key:** `mockserver.sslCertificateLeafValidityInDays`
- **Environment variable:** `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS`

#### Fixed (i.e. custom) inbound certificate authority X.509 and private key

### Fixed inbound certificate authority private key

A CA private key of your own, PKCS#8 or PKCS#1 PEM, matching
[`certificateAuthorityCertificate`](#fixed-inbound-certificate-authority-x509-certificate-chain). To turn PKCS#1 into
PKCS#8: `openssl pkcs8 -topk8 -inform PEM -in key_pkcs1.pem -out key_pkcs8.pem -nocrypt`.

- **Type** string (path), **default** the bundled CA's key, built into the binary
- **System property and properties-file key:** `mockserver.certificateAuthorityPrivateKey`
- **Environment variable:** `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY`

### Fixed inbound certificate authority X.509 certificate chain

A CA certificate of your own, X.509 PEM, matching the key above.

-  **Type** string (path), **default** `org/mockserver/socket/CertificateAuthorityCertificate.pem`, the bundled CA built
  into the binary
- **System property and properties-file key:** `mockserver.certificateAuthorityCertificate`
- **Environment variable:** `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE`

Set to a blank value, it names the working directory, which is `/` in the image.

#### Fixed (i.e. custom) inbound private key and X.509

### Fixed inbound private key

A server key of your own, a file or class-path location, PKCS#8 or PKCS#1 PEM, for the certificate in
[`x509CertificatePath`](#fixed-inbound-x509-certificate-chain). Used only when that is set too.
[`certificateAuthorityCertificate`](#fixed-inbound-certificate-authority-x509-certificate-chain) must be the CA that
signed the certificate.

- **Type** string (path), **default** none
- **System property and properties-file key:** `mockserver.privateKeyPath`
- **Environment variable:** `MOCKSERVER_TLS_PRIVATE_KEY_PATH`

The environment variable is `MOCKSERVER_TLS_PRIVATE_KEY_PATH`.

### Fixed inbound X.509 certificate chain

The certificate, X.509 PEM, that goes with [`privateKeyPath`](#fixed-inbound-private-key); used only when that is set
too, and signed by `certificateAuthorityCertificate`.

- **Type** string (path), **default** none
- **System property and properties-file key:** `mockserver.x509CertificatePath`
- **Environment variable:** `MOCKSERVER_TLS_X509_CERTIFICATE_PATH`

The environment variable is `MOCKSERVER_TLS_X509_CERTIFICATE_PATH`.

#### Inbound mTLS client authentication (for received requests)

### Require inbound mTLS client authentication

Requires a client certificate on every TLS connection to the server. It must be signed by a CA of
[`tlsMutualAuthenticationCertificateChain`](#fixed-inbound-mtls-client-authentication-x509-certificate-chain-for-trusting-client-x509-certificates)
or by the server's own CA, never by the bundled CA: the server refuses to start if mTLS would trust only that
([`tlsMutualAuthenticationAllowBundledCa`](#allow-inbound-mtls-to-trust-the-bundled-ca-unsafe) lists the fixes).

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.tlsMutualAuthenticationRequired`
- **Environment variable:** `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED`

### Fixed inbound mTLS client authentication X.509 certificate chain (for trusting client X.509 certificates)

The CA chain, X.509 PEM, a file or class-path location, that client certificates must be signed by when
[`tlsMutualAuthenticationRequired`](#require-inbound-mtls-client-authentication) is on. The Java client reads the same
property for the CAs it trusts when it connects to the server over TLS
([below](#mockserverclient-trust-x509-certificate-chain-for-trusting-mock-server--load-balancer-certificates)).

- **Type** string (path), **default** none
- **System property and properties-file key:** `mockserver.tlsMutualAuthenticationCertificateChain`
- **Environment variable:** `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`

### Allow inbound mTLS to trust the bundled CA (unsafe)

Lets inbound mTLS trust client certificates signed by the bundled CA. Its private key is public, so **anyone can then
make a certificate the server accepts**, under any name, meeting any client-certificate condition of your expectations:
only for throwaway local tests. While it is on, a warning is logged each time the bundled CA becomes trusted (at start,
on a configuration change, when the TLS context is rebuilt). It is set at start.

- **Type** boolean, **default** `false`
- **System property and properties-file key:** `mockserver.tlsMutualAuthenticationAllowBundledCa`
- **Environment variable:** `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA`

Without it, when mTLS would trust the bundled CA, the server refuses to start and `PUT /mockserver/configuration`
answers `400`. Instead: give the server its own CA
([`certificateAuthorityCertificate`](#fixed-inbound-certificate-authority-x509-certificate-chain)
and [`certificateAuthorityPrivateKey`](#fixed-inbound-certificate-authority-private-key)), set
[`dynamicallyCreateCertificateAuthorityCertificate`](#dynamically-create-inbound-certificate-authority-x509), or set
`tlsMutualAuthenticationCertificateChain` to the CA that signs your client certificates.

### Outbound client TLS/mTLS (for forwarded or proxied requests)

### Outbound trusted certificates group

Which upstream certificates the server trusts when it forwards or proxies over TLS:

| Value | Trusts | Checks the host name |
| --- | --- | --- |
| `ANY` | every certificate (not secure) | no |
| `JVM` | the 118 roots of a standard Java trust store, built into the binary | yes, unless [turned off](#outbound-host-name-verification) |
| `CUSTOM` | the certificates in [`forwardProxyTLSCustomTrustX509Certificates`](#fixed-outbound-x509-certificate-trust-chain) | yes, unless turned off |

- **Type** `ANY`, `JVM` or `CUSTOM`, **default** `ANY`
- **System property and properties-file key:** `mockserver.forwardProxyTLSX509CertificatesTrustManagerType`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE`

When TLS with the upstream fails (an untrusted certificate, another host's certificate, an upstream that does not speak
TLS or closes during the handshake, a handshake longer than
[`socketConnectionTimeout`](#maximum-socket-connection-timeout-in-millis)),
the request gets `502 Bad Gateway` with the reason as the body, and the failure is logged with the request. An untrusted
issuer reads `TLS with the upstream failed: SSLHandshakeException: PKIX path building failed: ...`; an upstream closing
during the handshake, which is how some refuse a version or cipher, reads `TLS with the upstream failed:
SSLHandshakeException: upstream closed the connection during the TLS handshake`.

### Outbound host name verification

With `JVM` or `CUSTOM` trust, checks that the upstream's certificate is for the host the server connects to; otherwise
any certificate from a trusted CA, for any host, would pass, which defeats the check. Turn it off to reach an upstream
whose certificate names another host (common in tests) while still checking its chain. `ANY` never checks.

- **Type** boolean, **default** `true`
- **System property and properties-file key:** `mockserver.forwardProxyTLSHostnameVerificationEnabled`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED`

#### Fixed (i.e. custom) outbound CA X.509, private key and X.509

### Fixed outbound X.509 certificate trust chain

The CA certificates, X.509 PEM, a file or class-path location, that `CUSTOM` trust accepts: an upstream certificate must
chain to one of them. Ignored with `ANY` or `JVM`.

- **Type** string (path), **default** none
- **System property and properties-file key:** `mockserver.forwardProxyTLSCustomTrustX509Certificates`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES`

### Fixed outbound client private key

The private key, PKCS#8 or PKCS#1 PEM, the server presents when an upstream asks for a client certificate.

- **Type** string (path), **default** none
- **System property and properties-file key:** `mockserver.forwardProxyPrivateKey`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY`

If it or its certificate chain is not valid PEM, every TLS forward gets `502 Bad Gateway` with `connection to the
upstream could not be set up: RuntimeException: Exception creating SSL context for client`, and the error is logged.
Such a forward is not retried and does not count for the circuit breaker: the upstream was never reached. The
environment
variable is `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY`.

### Fixed outbound client X.509 certificate chain

The certificate chain, X.509 PEM, that goes with that key.

- **Type** string (path), **default** none
- **System property and properties-file key:** `mockserver.forwardProxyCertificateChain`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN`

The environment variable is `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN`.

### Per-Host outbound client Certificate/Key (mTLS)

A different client certificate and key per upstream host: comma-separated `host=certificateChainPath;privateKeyPath`
entries, hosts matched ignoring case. A host not listed gets the fixed key and chain above, or, without them, the
server's own generated certificate.

- **Type** string, **default** none
- **System property and properties-file key:** `mockserver.forwardProxyClientCertificatesByHost`
- **Environment variable:** `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST`

For example
`api.example.com=/certs/api-chain.pem;/certs/api-key.pem,billing.example.com=/certs/billing-chain.pem;/certs/billing-key.pem`.

#### mock-server client

### MockServerClient trust X.509 certificate chain (for trusting mock-server / load-balancer certificates)

For the Java client: the CAs, X.509 PEM, it trusts when it calls the server over TLS, for example through a load
balancer that terminates TLS with its own certificate. It is the same property as the server's
[inbound mTLS
chain](#fixed-inbound-mtls-client-authentication-x509-certificate-chain-for-trusting-client-x509-certificates),
`mockserver.tlsMutualAuthenticationCertificateChain` (`MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`), read in
the client's JVM.


## Property index

Every property on this page, alphabetically, with the section that describes it.

| Property | Environment variable | Section |
| --- | --- | --- |
| `mockserver.actionHandlerThreadCount` | `MOCKSERVER_ACTION_HANDLER_THREAD_COUNT` | [Number of action handler threads](#number-of-action-handler-threads) |
| `mockserver.alwaysCloseSocketConnections` | `MOCKSERVER_ALWAYS_CLOSE_SOCKET_CONNECTIONS` | [Always close socket connection after response](#always-close-socket-connection-after-response) |
| `mockserver.assumeAllRequestsAreHttp` | `MOCKSERVER_ASSUME_ALL_REQUESTS_ARE_HTTP` | [Assume all requests are HTTP](#assume-all-requests-are-http) |
| `mockserver.asyncAmqpUri` | `MOCKSERVER_ASYNC_AMQP_URI` | [Default AMQP (RabbitMQ) URI](#default-amqp-rabbitmq-uri) |
| `mockserver.asyncKafkaBootstrapServers` | `MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS` | [Default Kafka bootstrap servers](#default-kafka-bootstrap-servers) |
| `mockserver.asyncKafkaSaslJaasConfig` | `MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG` | [Kafka SASL JAAS configuration](#kafka-sasl-jaas-configuration) |
| `mockserver.asyncKafkaSslKeyPassword` | `MOCKSERVER_ASYNC_KAFKA_SSL_KEY_PASSWORD` | [Kafka TLS key and trust stores](#kafka-tls-key-and-trust-stores) |
| `mockserver.asyncKafkaSslKeystoreLocation` | `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_LOCATION` | [Kafka TLS key and trust stores](#kafka-tls-key-and-trust-stores) |
| `mockserver.asyncKafkaSslKeystorePassword` | `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_PASSWORD` | [Kafka TLS key and trust stores](#kafka-tls-key-and-trust-stores) |
| `mockserver.asyncKafkaSslTruststoreLocation` | `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION` | [Kafka TLS key and trust stores](#kafka-tls-key-and-trust-stores) |
| `mockserver.asyncKafkaSslTruststorePassword` | `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD` | [Kafka TLS key and trust stores](#kafka-tls-key-and-trust-stores) |
| `mockserver.asyncMqttBrokerUrl` | `MOCKSERVER_ASYNC_MQTT_BROKER_URL` | [Default MQTT broker URL](#default-mqtt-broker-url) |
| `mockserver.asyncMqttSslKeystoreLocation` | `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_LOCATION` | [MQTT TLS key and trust stores](#mqtt-tls-key-and-trust-stores) |
| `mockserver.asyncMqttSslKeystorePassword` | `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_PASSWORD` | [MQTT TLS key and trust stores](#mqtt-tls-key-and-trust-stores) |
| `mockserver.asyncMqttSslKeystoreType` | `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_TYPE` | [MQTT TLS key and trust stores](#mqtt-tls-key-and-trust-stores) |
| `mockserver.asyncMqttSslTruststoreLocation` | `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_LOCATION` | [MQTT TLS key and trust stores](#mqtt-tls-key-and-trust-stores) |
| `mockserver.asyncMqttSslTruststorePassword` | `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_PASSWORD` | [MQTT TLS key and trust stores](#mqtt-tls-key-and-trust-stores) |
| `mockserver.asyncMqttSslTruststoreType` | `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_TYPE` | [MQTT TLS key and trust stores](#mqtt-tls-key-and-trust-stores) |
| `mockserver.asyncRecordedMessageMaxEntries` | `MOCKSERVER_ASYNC_RECORDED_MESSAGE_MAX_ENTRIES` | [Maximum recorded messages per channel](#maximum-recorded-messages-per-channel) |
| `mockserver.attachMismatchDiagnosticToResponse` | `MOCKSERVER_ATTACH_MISMATCH_DIAGNOSTIC_TO_RESPONSE` | [Attach mismatch diagnostic to unmatched response](#attach-mismatch-diagnostic-to-unmatched-response) |
| `mockserver.attemptToProxyIfNoMatchingExpectation` | `MOCKSERVER_ATTEMPT_TO_PROXY_IF_NO_MATCHING_EXPECTATION` | [Attempt to proxy request if no matching expectation](#attempt-to-proxy-request-if-no-matching-expectation) |
| `mockserver.auditLogFile` | `MOCKSERVER_AUDIT_LOG_FILE` | [Control-Plane audit log](#control-plane-audit-log) |
| `mockserver.binaryMessageFraming` | `MOCKSERVER_BINARY_MESSAGE_FRAMING` | [Binary message framing](#binary-message-framing) |
| `mockserver.binaryMessageLengthIncludesPrefix` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_INCLUDES_PREFIX` | [Binary message length includes prefix](#binary-message-length-includes-prefix) |
| `mockserver.binaryMessageLengthPrefixByteOrder` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTE_ORDER` | [Binary message length prefix byte order](#binary-message-length-prefix-byte-order) |
| `mockserver.binaryMessageLengthPrefixBytes` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTES` | [Binary message length prefix bytes](#binary-message-length-prefix-bytes) |
| `mockserver.binaryMessageLengthPrefixOffset` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_OFFSET` | [Binary message length prefix offset](#binary-message-length-prefix-offset) |
| `mockserver.blobStoreAccessKeyId` | `MOCKSERVER_BLOB_STORE_ACCESS_KEY_ID` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreBucket` | `MOCKSERVER_BLOB_STORE_BUCKET` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreConnectionString` | `MOCKSERVER_BLOB_STORE_CONNECTION_STRING` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreContainer` | `MOCKSERVER_BLOB_STORE_CONTAINER` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreEndpoint` | `MOCKSERVER_BLOB_STORE_ENDPOINT` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreKeyPrefix` | `MOCKSERVER_BLOB_STORE_KEY_PREFIX` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreModules` | `MOCKSERVER_BLOB_STORE_MODULES` | [Cloud blob store modules](#cloud-blob-store-modules) |
| `mockserver.blobStoreProjectId` | `MOCKSERVER_BLOB_STORE_PROJECT_ID` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreRegion` | `MOCKSERVER_BLOB_STORE_REGION` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreRestoreTimeoutSeconds` | `MOCKSERVER_BLOB_STORE_RESTORE_TIMEOUT_SECONDS` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreSecretAccessKey` | `MOCKSERVER_BLOB_STORE_SECRET_ACCESS_KEY` | [Blob store type](#blob-store-type) |
| `mockserver.blobStoreType` | `MOCKSERVER_BLOB_STORE_TYPE` | [Blob store type](#blob-store-type) |
| `mockserver.breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | [Interactive breakpoints](#interactive-breakpoints) |
| `mockserver.breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | [Interactive breakpoints](#interactive-breakpoints) |
| `mockserver.callbackPlugins` | `MOCKSERVER_CALLBACK_PLUGINS` | [Plugins](#plugins) |
| `mockserver.candidateIndexThreshold` | none | [Candidate-Index engagement threshold (advanced)](#candidate-index-engagement-threshold-advanced) |
| `mockserver.certificateAuthorityCertificate` | `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE` | [Fixed inbound certificate authority X.509 certificate chain](#fixed-inbound-certificate-authority-x509-certificate-chain) |
| `mockserver.certificateAuthorityPrivateKey` | `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY` | [Fixed inbound certificate authority private key](#fixed-inbound-certificate-authority-private-key) |
| `mockserver.chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | [Chaos auto-halt circuit-breaker](#chaos-auto-halt-circuit-breaker) |
| `mockserver.chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | [Chaos auto-halt circuit-breaker](#chaos-auto-halt-circuit-breaker) |
| `mockserver.chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | [Chaos auto-halt circuit-breaker](#chaos-auto-halt-circuit-breaker) |
| `mockserver.clientNioEventLoopThreadCount` | `MOCKSERVER_CLIENT_NIO_EVENT_LOOP_THREAD_COUNT` | [Number of client event loop threads](#number-of-client-event-loop-threads) |
| `mockserver.closestMatchHintEnabled` | `MOCKSERVER_CLOSEST_MATCH_HINT_ENABLED` | [Closest match hint on unmatched response](#closest-match-hint-on-unmatched-response) |
| `mockserver.clusterEnabled` | `MOCKSERVER_CLUSTER_ENABLED` | [Cluster enabled](#cluster-enabled) |
| `mockserver.clusterFanInPeerAuthToken` | `MOCKSERVER_CLUSTER_FAN_IN_PEER_AUTH_TOKEN` | [Cluster fan-in peer auth token](#cluster-fan-in-peer-auth-token) |
| `mockserver.clusterName` | `MOCKSERVER_CLUSTER_NAME` | [Cluster name](#cluster-name) |
| `mockserver.clusterSharedTimesEnabled` | `MOCKSERVER_CLUSTER_SHARED_TIMES_ENABLED` | [Cluster shared times enabled](#cluster-shared-times-enabled) |
| `mockserver.clusterTransportConfig` | `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG` | [Cluster transport config](#cluster-transport-config) |
| `mockserver.clusterVerifyFanIn` | `MOCKSERVER_CLUSTER_VERIFY_FAN_IN` | [Cluster verify fan-in](#cluster-verify-fan-in) |
| `mockserver.clusterVerifyFanInPeers` | `MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS` | [Cluster verify fan-in peers](#cluster-verify-fan-in-peers) |
| `mockserver.compactLogFormat` | `MOCKSERVER_COMPACT_LOG_FORMAT` | [Compact log format](#compact-log-format) |
| `mockserver.connectionDelayMillis` | `MOCKSERVER_CONNECTION_DELAY_MILLIS` | [Connection delay](#connection-delay) |
| `mockserver.connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | [Connection-Lifecycle faults and preemption simulation](#connection-lifecycle-faults-and-preemption-simulation) |
| `mockserver.connectionLifecycleChaosEnabled` | `MOCKSERVER_CONNECTION_LIFECYCLE_CHAOS_ENABLED` | [Connection-Lifecycle faults and preemption simulation](#connection-lifecycle-faults-and-preemption-simulation) |
| `mockserver.controlPlaneAuditEnabled` | `MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED` | [Control-Plane audit log](#control-plane-audit-log) |
| `mockserver.controlPlaneAuditMaxEntries` | `MOCKSERVER_CONTROL_PLANE_AUDIT_MAX_ENTRIES` | [Control-Plane audit log](#control-plane-audit-log) |
| `mockserver.controlPlaneAuditReads` | `MOCKSERVER_CONTROL_PLANE_AUDIT_READS` | [Control-Plane audit log](#control-plane-audit-log) |
| `mockserver.controlPlaneAuthorizationEnabled` | `MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED` | [Control-Plane authorization](#control-plane-authorization) |
| `mockserver.controlPlaneBasicAuthenticationAllowInsecure` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_ALLOW_INSECURE` | [Control plane basic authentication allow insecure (tests only)](#control-plane-basic-authentication-allow-insecure-tests-only) |
| `mockserver.controlPlaneBasicAuthenticationCredentials` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS` | [Control plane basic authentication credentials](#control-plane-basic-authentication-credentials) |
| `mockserver.controlPlaneBasicAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED` | [Enabled control plane basic authentication](#enabled-control-plane-basic-authentication) |
| `mockserver.controlPlaneBasicAuthenticationUsersFile` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_USERS_FILE` | [Control plane basic authentication users file](#control-plane-basic-authentication-users-file) |
| `mockserver.controlPlaneCorsAllowOrigin` | `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN` | [Control plane CORS allow origin](#control-plane-cors-allow-origin) |
| `mockserver.controlPlaneJWTAuthenticationExpectedAudience` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_EXPECTED_AUDIENCE` | [Control plane JWT authentication required audience](#control-plane-jwt-authentication-required-audience) |
| `mockserver.controlPlaneJWTAuthenticationJWKSource` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_JWK_SOURCE` | [Control plane JWT authentication JWK source](#control-plane-jwt-authentication-jwk-source) |
| `mockserver.controlPlaneJWTAuthenticationMatchingClaims` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_MATCHING_CLAIMS` | [Control plane JWT authentication matching claims](#control-plane-jwt-authentication-matching-claims) |
| `mockserver.controlPlaneJWTAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED` | [Enabled control plane JWT authentication](#enabled-control-plane-jwt-authentication) |
| `mockserver.controlPlaneJWTAuthenticationRequiredClaims` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED_CLAIMS` | [Control plane JWT authentication required claims](#control-plane-jwt-authentication-required-claims) |
| `mockserver.controlPlaneOidcAudience` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE` | [Control-Plane OIDC authentication](#control-plane-oidc-authentication) |
| `mockserver.controlPlaneOidcAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED` | [Control-Plane OIDC authentication](#control-plane-oidc-authentication) |
| `mockserver.controlPlaneOidcIssuer` | `MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER` | [Control-Plane OIDC authentication](#control-plane-oidc-authentication) |
| `mockserver.controlPlaneOidcJwksUri` | `MOCKSERVER_CONTROL_PLANE_OIDC_JWKS_URI` | [Control-Plane OIDC authentication](#control-plane-oidc-authentication) |
| `mockserver.controlPlaneOidcRequiredScopes` | `MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES` | [Control-Plane OIDC authentication](#control-plane-oidc-authentication) |
| `mockserver.controlPlaneOidcScopeClaim` | `MOCKSERVER_CONTROL_PLANE_OIDC_SCOPE_CLAIM` | [Control-Plane OIDC authentication](#control-plane-oidc-authentication) |
| `mockserver.controlPlanePrivateKeyPath` | `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH` | [Control plane mTLS authentication client private key](#control-plane-mtls-authentication-client-private-key) |
| `mockserver.controlPlaneScopeMapping` | `MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING` | [Control-Plane authorization](#control-plane-authorization) |
| `mockserver.controlPlaneTLSMutualAuthenticationCAChain` | `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | [Control plane mTLS authentication CA chain](#control-plane-mtls-authentication-ca-chain) |
| `mockserver.controlPlaneTLSMutualAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | [Enabled control plane mTLS authentication](#enabled-control-plane-mtls-authentication) |
| `mockserver.controlPlaneTrustedHostSuffixes` | `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES` | [Control plane trusted host suffixes](#control-plane-trusted-host-suffixes) |
| `mockserver.controlPlaneX509CertificatePath` | `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH` | [Control plane mTLS authentication client certificate](#control-plane-mtls-authentication-client-certificate) |
| `mockserver.corsAllowCredentials` | `MOCKSERVER_CORS_ALLOW_CREDENTIALS` | [CORS allow credentials value](#cors-allow-credentials-value) |
| `mockserver.corsAllowHeaders` | `MOCKSERVER_CORS_ALLOW_HEADERS` | [CORS allow headers value](#cors-allow-headers-value) |
| `mockserver.corsAllowMethods` | `MOCKSERVER_CORS_ALLOW_METHODS` | [CORS allow methods value](#cors-allow-methods-value) |
| `mockserver.corsAllowOrigin` | `MOCKSERVER_CORS_ALLOW_ORIGIN` | [CORS allow origin value](#cors-allow-origin-value) |
| `mockserver.corsMaxAgeInSeconds` | `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS` | [CORS max age value](#cors-max-age-value) |
| `mockserver.customJsonUnitMatchersClass` | `MOCKSERVER_CUSTOM_JSON_UNIT_MATCHERS_CLASS` | [Custom JSON body matchers](#custom-json-body-matchers) |
| `mockserver.dashboardAnalyticsDistribution` | `MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION` | [Dashboard analytics distribution](#dashboard-analytics-distribution) |
| `mockserver.dashboardAnalyticsEnabled` | `MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED` | [Dashboard analytics enabled](#dashboard-analytics-enabled) |
| `mockserver.dashboardAnalyticsEndpoint` | `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT` | [Dashboard analytics endpoint](#dashboard-analytics-endpoint) |
| `mockserver.dashboardAnalyticsKey` | `MOCKSERVER_DASHBOARD_ANALYTICS_KEY` | [Dashboard analytics key](#dashboard-analytics-key) |
| `mockserver.dataPlaneApiKeyAuthenticationHeader` | `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_HEADER` | [Data plane API key header name](#data-plane-api-key-header-name) |
| `mockserver.dataPlaneApiKeyAuthenticationValue` | `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_VALUE` | [Data plane API key value](#data-plane-api-key-value) |
| `mockserver.dataPlaneAuthenticationRequired` | `MOCKSERVER_DATA_PLANE_AUTHENTICATION_REQUIRED` | [Require authentication on mocked endpoints](#require-authentication-on-mocked-endpoints) |
| `mockserver.dataPlaneBasicAuthenticationPassword` | `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_PASSWORD` | [Data plane basic authentication password](#data-plane-basic-authentication-password) |
| `mockserver.dataPlaneBasicAuthenticationRealm` | `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_REALM` | [Data plane basic authentication realm](#data-plane-basic-authentication-realm) |
| `mockserver.dataPlaneBasicAuthenticationUsername` | `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_USERNAME` | [Data plane basic authentication username](#data-plane-basic-authentication-username) |
| `mockserver.dataPlaneBearerAuthenticationToken` | `MOCKSERVER_DATA_PLANE_BEARER_AUTHENTICATION_TOKEN` | [Data plane bearer authentication token](#data-plane-bearer-authentication-token) |
| `mockserver.deduplicateRecordedExpectations` | `MOCKSERVER_DEDUPLICATE_RECORDED_EXPECTATIONS` | [Deduplicate recorded expectations](#deduplicate-recorded-expectations) |
| `mockserver.defaultResponseHeaders` | `MOCKSERVER_DEFAULT_RESPONSE_HEADERS` | [Default response headers](#default-response-headers) |
| `mockserver.detailedMatchFailures` | `MOCKSERVER_DETAILED_MATCH_FAILURES` | [Detailed match failures](#detailed-match-failures) |
| `mockserver.detailedVerificationFailures` | `MOCKSERVER_DETAILED_VERIFICATION_FAILURES` | [Detailed verification failures](#detailed-verification-failures) |
| `mockserver.devMode` | `MOCKSERVER_DEV_MODE` | [Dev mode](#dev-mode) |
| `mockserver.directoryToSaveDynamicSSLCertificate` | `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE` | [Directory to save dynamic inbound certificate authority X.509 and private key](#directory-to-save-dynamic-inbound-certificate-authority-x509-and-private-key) |
| `mockserver.disableLogging` | `MOCKSERVER_DISABLE_LOGGING` | [Disable all logging](#disable-all-logging) |
| `mockserver.disableSystemOut` | `MOCKSERVER_DISABLE_SYSTEM_OUT` | [Disable logging to system out](#disable-logging-to-system-out) |
| `mockserver.dnsEnabled` | `MOCKSERVER_DNS_ENABLED` | [Enable DNS mocking](#enable-dns-mocking) |
| `mockserver.dnsPort` | `MOCKSERVER_DNS_PORT` | [DNS port](#dns-port) |
| `mockserver.driftAlertCooldownMillis` | `MOCKSERVER_DRIFT_ALERT_COOLDOWN_MILLIS` | [Drift detection](#drift-detection) |
| `mockserver.driftAlertSeverityThreshold` | `MOCKSERVER_DRIFT_ALERT_SEVERITY_THRESHOLD` | [Drift detection](#drift-detection) |
| `mockserver.driftAlertWebhookEnabled` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_ENABLED` | [Drift detection](#drift-detection) |
| `mockserver.driftAlertWebhookUrl` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_URL` | [Drift detection](#drift-detection) |
| `mockserver.driftDetectionEnabled` | `MOCKSERVER_DRIFT_DETECTION_ENABLED` | [Drift detection](#drift-detection) |
| `mockserver.driftResponseTimeThresholdMs` | `MOCKSERVER_DRIFT_RESPONSE_TIME_THRESHOLD_MS` | [Drift detection](#drift-detection) |
| `mockserver.driftSampleRate` | `MOCKSERVER_DRIFT_SAMPLE_RATE` | [Drift detection](#drift-detection) |
| `mockserver.driftSemanticAnalysisEnabled` | `MOCKSERVER_DRIFT_SEMANTIC_ANALYSIS_ENABLED` | [Drift detection](#drift-detection) |
| `mockserver.dynamicallyCreateCertificateAuthorityCertificate` | `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE` | [Dynamically create inbound certificate authority X.509](#dynamically-create-inbound-certificate-authority-x509) |
| `mockserver.enableCORSForAllResponses` | `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES` | [Enable CORS for all responses](#enable-cors-for-all-responses) |
| `mockserver.enableCORSForAPI` | `MOCKSERVER_ENABLE_CORS_FOR_API` | [Enable CORS for mock-server REST API](#enable-cors-for-mock-server-rest-api) |
| `mockserver.enforceResponseValidationForMocks` | `MOCKSERVER_ENFORCE_RESPONSE_VALIDATION_FOR_MOCKS` | [Enforce response validation for mocks](#enforce-response-validation-for-mocks) |
| `mockserver.extensionAdminMaxInFlight` | `MOCKSERVER_EXTENSION_ADMIN_MAX_IN_FLIGHT` | [Extension admin route limit](#extension-admin-route-limit) |
| `mockserver.extensionAdminTimeoutMillis` | `MOCKSERVER_EXTENSION_ADMIN_TIMEOUT_MILLIS` | [Extension admin route timeout](#extension-admin-route-timeout) |
| `mockserver.extensionDataPlaneMaxInFlight` | `MOCKSERVER_EXTENSION_DATA_PLANE_MAX_IN_FLIGHT` | [Extension request filter and response transformer maximum in flight](#extension-request-filter-and-response-transformer-maximum-in-flight) |
| `mockserver.extensionDataPlaneTimeoutMillis` | `MOCKSERVER_EXTENSION_DATA_PLANE_TIMEOUT_MILLIS` | [Extension request filter and response transformer timeout](#extension-request-filter-and-response-transformer-timeout) |
| `mockserver.extensionHelperMaxInFlight` | `MOCKSERVER_EXTENSION_HELPER_MAX_IN_FLIGHT` | [Extension helper maximum in flight](#extension-helper-maximum-in-flight) |
| `mockserver.extensionHelperTimeoutMillis` | `MOCKSERVER_EXTENSION_HELPER_TIMEOUT_MILLIS` | [Extension helper timeout](#extension-helper-timeout) |
| `mockserver.extensionListenerMaxBytes` | `MOCKSERVER_EXTENSION_LISTENER_MAX_BYTES` | [Extension listener maximum bytes](#extension-listener-maximum-bytes) |
| `mockserver.extensionListenerQueueSize` | `MOCKSERVER_EXTENSION_LISTENER_QUEUE_SIZE` | [Extension listener queue size](#extension-listener-queue-size) |
| `mockserver.extensions` | `MOCKSERVER_EXTENSIONS` | [Extensions](#extensions) |
| `mockserver.extensionScanning` | `MOCKSERVER_EXTENSION_SCANNING` | [Extension scanning](#extension-scanning) |
| `mockserver.extensionStartTimeoutMillis` | `MOCKSERVER_EXTENSION_START_TIMEOUT_MILLIS` | [Extension start timeout](#extension-start-timeout) |
| `mockserver.failOnInitializationError` | `MOCKSERVER_FAIL_ON_INITIALIZATION_ERROR` | [Fail on initialization error](#fail-on-initialization-error) |
| `mockserver.failVerificationOnEvictedLog` | `MOCKSERVER_FAIL_VERIFICATION_ON_EVICTED_LOG` | [Fail verification when event log has evicted entries](#fail-verification-when-event-log-has-evicted-entries) |
| `mockserver.fixtureBodyRedactFields` | `MOCKSERVER_FIXTURE_BODY_REDACT_FIELDS` | [LLM fixture (VCR) recording and replay](#llm-fixture-vcr-recording-and-replay) |
| `mockserver.forwardAdjustHostHeader` | `MOCKSERVER_FORWARD_ADJUST_HOST_HEADER` | [Auto-Adjust host header when forwarding](#auto-adjust-host-header-when-forwarding) |
| `mockserver.forwardBinaryServerFirstWaitMillis` | `MOCKSERVER_FORWARD_BINARY_SERVER_FIRST_WAIT_MILLIS` | [Forward binary server first wait](#forward-binary-server-first-wait) |
| `mockserver.forwardConnectionPoolEnabled` | `MOCKSERVER_FORWARD_CONNECTION_POOL_ENABLED` | [Reuse upstream connections (connection pooling)](#reuse-upstream-connections-connection-pooling) |
| `mockserver.forwardConnectionPoolIdleTimeoutMillis` | `MOCKSERVER_FORWARD_CONNECTION_POOL_IDLE_TIMEOUT_MILLIS` | [Idle pooled connection timeout in millis](#idle-pooled-connection-timeout-in-millis) |
| `mockserver.forwardConnectionPoolKeepAlive` | `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE` | [Keep pooled connections warm under sustained load](#keep-pooled-connections-warm-under-sustained-load) |
| `mockserver.forwardConnectionPoolMaxIdlePerKey` | `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_IDLE_PER_KEY` | [Maximum idle pooled connections per upstream](#maximum-idle-pooled-connections-per-upstream) |
| `mockserver.forwardConnectionPoolMaxTotalPerKey` | `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_TOTAL_PER_KEY` | [Maximum warm pooled connections per upstream](#maximum-warm-pooled-connections-per-upstream) |
| `mockserver.forwardCredentialHeadersByHost` | `MOCKSERVER_FORWARD_CREDENTIAL_HEADERS_BY_HOST` | [Credentials for forwarded requests](#credentials-for-forwarded-requests) |
| `mockserver.forwardDefaultHostHeader` | `MOCKSERVER_FORWARD_DEFAULT_HOST_HEADER` | [Default host header for forwarded requests](#default-host-header-for-forwarded-requests) |
| `mockserver.forwardHttpProxy` | `MOCKSERVER_FORWARD_HTTP_PROXY` | [HTTP proxy for forwarded requests](#http-proxy-for-forwarded-requests) |
| `mockserver.forwardHttpsProxy` | `MOCKSERVER_FORWARD_HTTPS_PROXY` | [HTTPS proxy for forwarded requests](#https-proxy-for-forwarded-requests) |
| `mockserver.forwardLoopMaxHops` | `MOCKSERVER_FORWARD_LOOP_MAX_HOPS` | [Forward loop limit](#forward-loop-limit) |
| `mockserver.forwardProxyAllowedHosts` | `MOCKSERVER_FORWARD_PROXY_ALLOWED_HOSTS` | [Hosts forwarding is allowed to](#hosts-forwarding-is-allowed-to) |
| `mockserver.forwardProxyAuthenticationPassword` | `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_PASSWORD` | [Proxy authentication password for forwarded requests](#proxy-authentication-password-for-forwarded-requests) |
| `mockserver.forwardProxyAuthenticationUsername` | `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_USERNAME` | [Proxy authentication username for forwarded requests](#proxy-authentication-username-for-forwarded-requests) |
| `mockserver.forwardProxyBlockPrivateNetworks` | `MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS` | [Block forwarding to private networks (SSRF protection)](#block-forwarding-to-private-networks-ssrf-protection) |
| `mockserver.forwardProxyCertificateChain` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN` | [Fixed outbound client X.509 certificate chain](#fixed-outbound-client-x509-certificate-chain) |
| `mockserver.forwardProxyCircuitBreakerEnabled` | `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_ENABLED` | [Upstream circuit breaker](#upstream-circuit-breaker) |
| `mockserver.forwardProxyCircuitBreakerFailureThreshold` | `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_FAILURE_THRESHOLD` | [Circuit breaker failure threshold](#circuit-breaker-failure-threshold) |
| `mockserver.forwardProxyCircuitBreakerWindowMillis` | `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_WINDOW_MILLIS` | [Circuit breaker open window in millis](#circuit-breaker-open-window-in-millis) |
| `mockserver.forwardProxyClientCertificatesByHost` | `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST` | [Per-Host outbound client Certificate/Key (mTLS)](#per-host-outbound-client-certificatekey-mtls) |
| `mockserver.forwardProxyDeniedHosts` | `MOCKSERVER_FORWARD_PROXY_DENIED_HOSTS` | [Hosts forwarding is denied to](#hosts-forwarding-is-denied-to) |
| `mockserver.forwardProxyHttp2Enabled` | `MOCKSERVER_FORWARD_PROXY_HTTP2_ENABLED` | [Forward upstream requests using HTTP/2](#forward-upstream-requests-using-http2) |
| `mockserver.forwardProxyHttp2Upgrade` | `MOCKSERVER_FORWARD_PROXY_HTTP2_UPGRADE` | [Upgrade forwarded requests to HTTP/2](#upgrade-forwarded-requests-to-http2) |
| `mockserver.forwardProxyPrivateKey` | `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY` | [Fixed outbound client private key](#fixed-outbound-client-private-key) |
| `mockserver.forwardProxyRetryBackoffMillis` | `MOCKSERVER_FORWARD_PROXY_RETRY_BACKOFF_MILLIS` | [Retry back-off in millis](#retry-back-off-in-millis) |
| `mockserver.forwardProxyRetryCount` | `MOCKSERVER_FORWARD_PROXY_RETRY_COUNT` | [Retry forwarded requests on transient failure](#retry-forwarded-requests-on-transient-failure) |
| `mockserver.forwardProxyTLSCustomTrustX509Certificates` | `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES` | [Fixed outbound X.509 certificate trust chain](#fixed-outbound-x509-certificate-trust-chain) |
| `mockserver.forwardProxyTLSHostnameVerificationEnabled` | `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED` | [Outbound host name verification](#outbound-host-name-verification) |
| `mockserver.forwardProxyTLSX509CertificatesTrustManagerType` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE` | [Outbound trusted certificates group](#outbound-trusted-certificates-group) |
| `mockserver.forwardSocketKeepAlive` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE` | [Forward upstream TCP keepalive](#forward-upstream-tcp-keepalive) |
| `mockserver.forwardSocketKeepAliveCount` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_COUNT` | [Forward upstream TCP keepalive probe count](#forward-upstream-tcp-keepalive-probe-count) |
| `mockserver.forwardSocketKeepAliveIdleSeconds` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_IDLE_SECONDS` | [Forward upstream TCP keepalive idle seconds](#forward-upstream-tcp-keepalive-idle-seconds) |
| `mockserver.forwardSocketKeepAliveIntervalSeconds` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_INTERVAL_SECONDS` | [Forward upstream TCP keepalive interval seconds](#forward-upstream-tcp-keepalive-interval-seconds) |
| `mockserver.forwardSocksProxy` | `MOCKSERVER_FORWARD_SOCKS_PROXY` | [SOCKS proxy for forwarded requests](#socks-proxy-for-forwarded-requests) |
| `mockserver.generateRealisticExampleValues` | `MOCKSERVER_GENERATE_REALISTIC_EXAMPLE_VALUES` | [Generate realistic example values](#generate-realistic-example-values) |
| `mockserver.globalResponseDelayMillis` | `MOCKSERVER_GLOBAL_RESPONSE_DELAY_MILLIS` | [Global response delay](#global-response-delay) |
| `mockserver.grpcBidiStreamingEnabled` | `MOCKSERVER_GRPC_BIDI_STREAMING_ENABLED` | [gRPC bidi-streaming enabled](#grpc-bidi-streaming-enabled) |
| `mockserver.grpcDescriptorDirectory` | `MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY` | [gRPC descriptor directory](#grpc-descriptor-directory) |
| `mockserver.grpcEnabled` | `MOCKSERVER_GRPC_ENABLED` | [Enable gRPC support](#enable-grpc-support) |
| `mockserver.grpcProtocPath` | `MOCKSERVER_GRPC_PROTOC_PATH` | [gRPC protoc path](#grpc-protoc-path) |
| `mockserver.grpcProtoDirectory` | `MOCKSERVER_GRPC_PROTO_DIRECTORY` | [gRPC proto source directory](#grpc-proto-source-directory) |
| `mockserver.http2Enabled` | `MOCKSERVER_HTTP2_ENABLED` | [HTTP/2 enabled](#http2-enabled) |
| `mockserver.http3AdvertiseAltSvc` | `MOCKSERVER_HTTP3_ADVERTISE_ALT_SVC` | [HTTP/3 advertise alt-svc](#http3-advertise-alt-svc) |
| `mockserver.http3AltSvcMaxAge` | `MOCKSERVER_HTTP3_ALT_SVC_MAX_AGE` | [HTTP/3 alt-svc max age](#http3-alt-svc-max-age) |
| `mockserver.http3ConnectUdpAllowedTargets` | `MOCKSERVER_HTTP3_CONNECT_UDP_ALLOWED_TARGETS` | [HTTP/3 CONNECT-UDP (MASQUE) allowed targets](#http3-connect-udp-masque-allowed-targets) |
| `mockserver.http3ConnectUdpEnabled` | `MOCKSERVER_HTTP3_CONNECT_UDP_ENABLED` | [HTTP/3 CONNECT-UDP (MASQUE) enabled](#http3-connect-udp-masque-enabled) |
| `mockserver.http3InitialMaxData` | `MOCKSERVER_HTTP3_INITIAL_MAX_DATA` | [HTTP/3 initial max data](#http3-initial-max-data) |
| `mockserver.http3InitialMaxStreamDataBidirectional` | `MOCKSERVER_HTTP3_INITIAL_MAX_STREAM_DATA_BIDIRECTIONAL` | [HTTP/3 initial max stream data (bidirectional)](#http3-initial-max-stream-data-bidirectional) |
| `mockserver.http3InitialMaxStreamsBidirectional` | `MOCKSERVER_HTTP3_INITIAL_MAX_STREAMS_BIDIRECTIONAL` | [HTTP/3 initial max streams (bidirectional)](#http3-initial-max-streams-bidirectional) |
| `mockserver.http3MaxIdleTimeout` | `MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT` | [HTTP/3 max idle timeout](#http3-max-idle-timeout) |
| `mockserver.http3Port` | `MOCKSERVER_HTTP3_PORT` | [HTTP/3 (QUIC) port](#http3-quic-port) |
| `mockserver.http3QpackMaxTableCapacity` | `MOCKSERVER_HTTP3_QPACK_MAX_TABLE_CAPACITY` | [HTTP/3 QPACK max table capacity](#http3-qpack-max-table-capacity) |
| `mockserver.inboundConnectionIdleTimeoutMillis` | `MOCKSERVER_INBOUND_CONNECTION_IDLE_TIMEOUT_MILLIS` | [Idle connection timeout](#idle-connection-timeout) |
| `mockserver.initializationClass` | `MOCKSERVER_INITIALIZATION_CLASS` | [Expectation initialization class](#expectation-initialization-class) |
| `mockserver.initializationJsonPath` | `MOCKSERVER_INITIALIZATION_JSON_PATH` | [Expectation initialization JSON file path](#expectation-initialization-json-file-path) |
| `mockserver.initializationOpenAPIPath` | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH` | [Expectation initialization OpenAPI file path](#expectation-initialization-openapi-file-path) |
| `mockserver.javascriptAllowedClasses` | `MOCKSERVER_JAVASCRIPT_ALLOWED_CLASSES` | [Allow only specific classes in javascript templates](#allow-only-specific-classes-in-javascript-templates) |
| `mockserver.javascriptDisallowedClasses` | `MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES` | [Disable classes in javascript templates](#disable-classes-in-javascript-templates) |
| `mockserver.javascriptDisallowedText` | `MOCKSERVER_JAVASCRIPT_DISALLOWED_TEXT` | [Restrict content allowed in javascript templates](#restrict-content-allowed-in-javascript-templates) |
| `mockserver.javascriptTemplateExecutionTimeout` | `MOCKSERVER_JAVASCRIPT_TEMPLATE_EXECUTION_TIMEOUT` | [JavaScript template execution timeout](#javascript-template-execution-timeout) |
| `mockserver.jsonSchemaAllowRemoteRefs` | none | [JSON schema remote \$ref resolution](#json-schema-remote-ref-resolution) |
| `mockserver.launchUIForLogLevelDebug` | `MOCKSERVER_LAUNCH_UI_FOR_LOG_LEVEL_DEBUG` | [ClientAndServer launches UI when log level DEBUG](#clientandserver-launches-ui-when-log-level-debug) |
| `mockserver.livenessHttpGetPath` | `MOCKSERVER_LIVENESS_HTTP_GET_PATH` | [Path for HTTP GET liveness / healthcheck probes](#path-for-http-get-liveness--healthcheck-probes) |
| `mockserver.llmApiKey` | `MOCKSERVER_LLM_API_KEY` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmBackendsConfig` | `MOCKSERVER_LLM_BACKENDS_CONFIG` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmBaseUrl` | `MOCKSERVER_LLM_BASE_URL` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmCostBudgetUsd` | `MOCKSERVER_LLM_COST_BUDGET_USD` | [LLM token and cost metrics](#llm-token-and-cost-metrics) |
| `mockserver.llmEmbeddingMaxInputCharacters` | `MOCKSERVER_LLM_EMBEDDING_MAX_INPUT_CHARACTERS` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmEmbeddingMaxResponseValues` | `MOCKSERVER_LLM_EMBEDDING_MAX_RESPONSE_VALUES` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmExplainNarrationEnabled` | `MOCKSERVER_LLM_EXPLAIN_NARRATION_ENABLED` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmInferUsageEnabled` | `MOCKSERVER_LLM_INFER_USAGE_ENABLED` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | [LLM token and cost metrics](#llm-token-and-cost-metrics) |
| `mockserver.llmModel` | `MOCKSERVER_LLM_MODEL` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmOptimisationMaxCalls` | `MOCKSERVER_LLM_OPTIMISATION_MAX_CALLS` | [LLM fixture (VCR) recording and replay](#llm-fixture-vcr-recording-and-replay) |
| `mockserver.llmProvider` | `MOCKSERVER_LLM_PROVIDER` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmRequestTimeoutMillis` | `MOCKSERVER_LLM_REQUEST_TIMEOUT_MILLIS` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmSemanticMatchingEnabled` | `MOCKSERVER_LLM_SEMANTIC_MATCHING_ENABLED` | [Runtime LLM backend (optional)](#runtime-llm-backend-optional) |
| `mockserver.llmVcrStrict` | `MOCKSERVER_LLM_VCR_STRICT` | [LLM fixture (VCR) recording and replay](#llm-fixture-vcr-recording-and-replay) |
| `mockserver.loadGenerationEnabled` | `MOCKSERVER_LOAD_GENERATION_ENABLED` | [Load generation](#load-generation) |
| `mockserver.loadGenerationMaxConcurrentScenarios` | `MOCKSERVER_LOAD_GENERATION_MAX_CONCURRENT_SCENARIOS` | [Load generation](#load-generation) |
| `mockserver.loadGenerationMaxDurationMillis` | `MOCKSERVER_LOAD_GENERATION_MAX_DURATION_MILLIS` | [Load generation](#load-generation) |
| `mockserver.loadGenerationMaxInFlightRequests` | `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | [Load generation](#load-generation) |
| `mockserver.loadGenerationMaxRate` | `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | [Load generation](#load-generation) |
| `mockserver.loadGenerationMaxRequestsPerSecond` | `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | [Load generation](#load-generation) |
| `mockserver.loadGenerationMaxStages` | `MOCKSERVER_LOAD_GENERATION_MAX_STAGES` | [Load generation](#load-generation) |
| `mockserver.loadGenerationMaxSteps` | `MOCKSERVER_LOAD_GENERATION_MAX_STEPS` | [Load generation](#load-generation) |
| `mockserver.loadGenerationMaxVirtualUsers` | `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | [Load generation](#load-generation) |
| `mockserver.loadGenerationMetricLabels` | `MOCKSERVER_LOAD_GENERATION_METRIC_LABELS` | [Load generation metric labels](#load-generation-metric-labels) |
| `mockserver.loadGenerationSuppressEventLog` | `MOCKSERVER_LOAD_GENERATION_SUPPRESS_EVENT_LOG` | [Load generation](#load-generation) |
| `mockserver.loadScenarioInitializationJsonPath` | `MOCKSERVER_LOAD_SCENARIO_INITIALIZATION_JSON_PATH` | [Load generation](#load-generation) |
| `mockserver.localBoundIP` | `MOCKSERVER_LOCAL_BOUND_IP` | [Local bound IP for accepting socket connection](#local-bound-ip-for-accepting-socket-connection) |
| `mockserver.logLevel` | `MOCKSERVER_LOG_LEVEL` | [Log level](#log-level) |
| `mockserver.logLevelOverrides` | `MOCKSERVER_LOG_LEVEL_OVERRIDES` | [Log level overrides (per-category)](#log-level-overrides-per-category) |
| `mockserver.logRawNetworkTraffic` | `MOCKSERVER_LOG_RAW_NETWORK_TRAFFIC` | [Log raw network traffic](#log-raw-network-traffic) |
| `mockserver.matchBinaryExpectationsWhenProxying` | `MOCKSERVER_MATCH_BINARY_EXPECTATIONS_WHEN_PROXYING` | [Match binary expectations when proxying](#match-binary-expectations-when-proxying) |
| `mockserver.matchersFailFast` | `MOCKSERVER_MATCHERS_FAIL_FAST` | [Request matchers fail fast](#request-matchers-fail-fast) |
| `mockserver.matchExactCase` | `MOCKSERVER_MATCH_EXACT_CASE` | [Match exact case](#match-exact-case) |
| `mockserver.matchNamespaceHeader` | `MOCKSERVER_MATCH_NAMESPACE_HEADER` | [Request header that scopes matching to a namespace (tenant)](#request-header-that-scopes-matching-to-a-namespace-tenant) |
| `mockserver.maxChunkSize` | `MOCKSERVER_MAX_CHUNK_SIZE` | [Maximum HTTP request chunk size](#maximum-http-request-chunk-size) |
| `mockserver.maxEventLogSizeInBytes` | `MOCKSERVER_MAX_EVENT_LOG_SIZE_IN_BYTES` | [Maximum event log size in bytes](#maximum-event-log-size-in-bytes) |
| `mockserver.maxExpectations` | `MOCKSERVER_MAX_EXPECTATIONS` | [Maximum expectations to hold in memory](#maximum-expectations-to-hold-in-memory) |
| `mockserver.maxExpectationsSizeInBytes` | `MOCKSERVER_MAX_EXPECTATIONS_SIZE_IN_BYTES` | [Maximum expectations size in bytes](#maximum-expectations-size-in-bytes) |
| `mockserver.maxFutureTimeout` | `MOCKSERVER_MAX_FUTURE_TIMEOUT` | [Maximum future timeout in millis](#maximum-future-timeout-in-millis) |
| `mockserver.maxFutureTimeoutInMillis` | `MOCKSERVER_MAX_FUTURE_TIMEOUT_IN_MILLIS` | [Maximum future timeout in millis](#maximum-future-timeout-in-millis) |
| `mockserver.maxGrpcMessageSize` | `MOCKSERVER_MAX_GRPC_MESSAGE_SIZE` | [Maximum gRPC message size](#maximum-grpc-message-size) |
| `mockserver.maxHeaderSize` | `MOCKSERVER_MAX_HEADER_SIZE` | [Maximum HTTP request header size](#maximum-http-request-header-size) |
| `mockserver.maximumNumberOfRequestToReturnInVerificationFailure` | `MOCKSERVER_MAXIMUM_NUMBER_OF_REQUESTS_TO_RETURN_IN_VERIFICATION_FAILURE` | [Maximum number of requests to return in verification failure](#maximum-number-of-requests-to-return-in-verification-failure) |
| `mockserver.maxInboundConnections` | `MOCKSERVER_MAX_INBOUND_CONNECTIONS` | [Maximum open connections](#maximum-open-connections) |
| `mockserver.maxInitialLineLength` | `MOCKSERVER_MAX_INITIAL_LINE_LENGTH` | [Maximum HTTP request initial line length](#maximum-http-request-initial-line-length) |
| `mockserver.maxLlmConversationBodySize` | `MOCKSERVER_MAX_LLM_CONVERSATION_BODY_SIZE` | [Maximum LLM conversation body size](#maximum-llm-conversation-body-size) |
| `mockserver.maxLogEntries` | `MOCKSERVER_MAX_LOG_ENTRIES` | [Maximum log entries to hold in memory](#maximum-log-entries-to-hold-in-memory) |
| `mockserver.maxLoggedBodyBytes` | `MOCKSERVER_MAX_LOGGED_BODY_BYTES` | [Maximum logged body bytes per entry](#maximum-logged-body-bytes-per-entry) |
| `mockserver.maxLoggedMatchFailures` | `MOCKSERVER_MAX_LOGGED_MATCH_FAILURES` | [Max logged match failures](#max-logged-match-failures) |
| `mockserver.maxOpenAiResponsesSizeInBytes` | `MOCKSERVER_MAX_OPEN_AI_RESPONSES_SIZE_IN_BYTES` | [Maximum OpenAI responses store size](#maximum-openai-responses-store-size) |
| `mockserver.maxPendingDelayedResponses` | `MOCKSERVER_MAX_PENDING_DELAYED_RESPONSES` | [Maximum pending delayed responses](#maximum-pending-delayed-responses) |
| `mockserver.maxQueuedTemplateActions` | `MOCKSERVER_MAX_QUEUED_TEMPLATE_ACTIONS` | [Maximum queued template actions](#maximum-queued-template-actions) |
| `mockserver.maxRequestBodySize` | `MOCKSERVER_MAX_REQUEST_BODY_SIZE` | [Maximum inbound request body size](#maximum-inbound-request-body-size) |
| `mockserver.maxResponseBodySize` | `MOCKSERVER_MAX_RESPONSE_BODY_SIZE` | [Maximum upstream response body size](#maximum-upstream-response-body-size) |
| `mockserver.maxSocketTimeout` | `MOCKSERVER_MAX_SOCKET_TIMEOUT` | [Maximum socket timeout in millis](#maximum-socket-timeout-in-millis) |
| `mockserver.maxSocketTimeoutInMillis` | `MOCKSERVER_MAX_SOCKET_TIMEOUT_IN_MILLIS` | [Maximum socket timeout in millis](#maximum-socket-timeout-in-millis) |
| `mockserver.maxStreamingCaptureBytes` | `MOCKSERVER_MAX_STREAMING_CAPTURE_BYTES` | [Maximum streaming response body capture](#maximum-streaming-response-body-capture) |
| `mockserver.maxSubjectAlternativeNames` | `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES` | [Maximum dynamic subject alternative names](#maximum-dynamic-subject-alternative-names) |
| `mockserver.maxWebSocketExpectations` | `MOCKSERVER_MAX_WEB_SOCKET_EXPECTATIONS` | [Maximum WebSockets for object callback expectations](#maximum-websockets-for-object-callback-expectations) |
| `mockserver.mcpEnabled` | `MOCKSERVER_MCP_ENABLED` | [Enable MCP endpoint](#enable-mcp-endpoint) |
| `mockserver.memoryUsageCsvDirectory` | `MOCKSERVER_MEMORY_USAGE_CSV_DIRECTORY` | [Directory for outputting JVM memory usage](#directory-for-outputting-jvm-memory-usage) |
| `mockserver.metricsEnabled` | `MOCKSERVER_METRICS_ENABLED` | [Enable metrics](#enable-metrics) |
| `mockserver.metricsRequestDurationRouteLabels` | `MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS` | [Per-Method request duration histogram labels](#per-method-request-duration-histogram-labels) |
| `mockserver.mustacheDisallowedText` | `MOCKSERVER_MUSTACHE_DISALLOWED_TEXT` | [Restrict content allowed in mustache templates](#restrict-content-allowed-in-mustache-templates) |
| `mockserver.nioEventLoopThreadCount` | `MOCKSERVER_NIO_EVENT_LOOP_THREAD_COUNT` | [Number of event loop threads](#number-of-event-loop-threads) |
| `mockserver.noProxyHosts` | `MOCKSERVER_NO_PROXY_HOSTS` | [Hosts that bypass proxy](#hosts-that-bypass-proxy) |
| `mockserver.openAPIContextPathPrefix` | `MOCKSERVER_OPENAPI_CONTEXT_PATH_PREFIX` | [OpenAPI context path prefix](#openapi-context-path-prefix) |
| `mockserver.openAPIResponseValidation` | `MOCKSERVER_OPENAPI_RESPONSE_VALIDATION` | [OpenAPI response validation](#openapi-response-validation) |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | [OpenTelemetry (metrics, GenAI spans and trace context)](#opentelemetry-metrics-genai-spans-and-trace-context) |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | [OpenTelemetry (metrics, GenAI spans and trace context)](#opentelemetry-metrics-genai-spans-and-trace-context) |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | [OpenTelemetry (metrics, GenAI spans and trace context)](#opentelemetry-metrics-genai-spans-and-trace-context) |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | [OpenTelemetry (metrics, GenAI spans and trace context)](#opentelemetry-metrics-genai-spans-and-trace-context) |
| `mockserver.otelMetricsTemporality` | `MOCKSERVER_OTEL_METRICS_TEMPORALITY` | [OpenTelemetry (metrics, GenAI spans and trace context)](#opentelemetry-metrics-genai-spans-and-trace-context) |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | [OpenTelemetry (metrics, GenAI spans and trace context)](#opentelemetry-metrics-genai-spans-and-trace-context) |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | [OpenTelemetry (metrics, GenAI spans and trace context)](#opentelemetry-metrics-genai-spans-and-trace-context) |
| `mockserver.outputMemoryUsageCsv` | `MOCKSERVER_OUTPUT_MEMORY_USAGE_CSV` | [Output JVM memory usage](#output-jvm-memory-usage) |
| `mockserver.perExpectationMetrics` | `MOCKSERVER_PER_EXPECTATION_METRICS` | [Per-Expectation match counters](#per-expectation-match-counters) |
| `mockserver.perExpectationMetricsEnabled` | `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED` | [Per-Expectation match counters](#per-expectation-match-counters) |
| `mockserver.persistedExpectationsPath` | `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH` | [Persisted expectations file path](#persisted-expectations-file-path) |
| `mockserver.persistedRecordedExpectationsPath` | `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH` | [Persisted recorded expectations file path](#persisted-recorded-expectations-file-path) |
| `mockserver.persistedRecordedRequestsPath` | `MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH` | [Persisted recorded requests file path](#persisted-recorded-requests-file-path) |
| `mockserver.persistExpectations` | `MOCKSERVER_PERSIST_EXPECTATIONS` | [Persist expectations as JSON](#persist-expectations-as-json) |
| `mockserver.persistRecordedExpectations` | `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS` | [Persist recorded expectations as JSON](#persist-recorded-expectations-as-json) |
| `mockserver.persistRecordedRequestsToDisk` | `MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK` | [Persist recorded requests to disk (NDJSON)](#persist-recorded-requests-to-disk-ndjson) |
| `mockserver.preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | [Connection-Lifecycle faults and preemption simulation](#connection-lifecycle-faults-and-preemption-simulation) |
| `mockserver.preventCertificateDynamicUpdate` | `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE` | [Prevent dynamic inbound X.509 update](#prevent-dynamic-inbound-x509-update) |
| `mockserver.privateKeyPath` | `MOCKSERVER_TLS_PRIVATE_KEY_PATH` | [Fixed inbound private key](#fixed-inbound-private-key) |
| `mockserver.proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | [Proactively initialise TLS during start up](#proactively-initialise-tls-during-start-up) |
| `mockserver.prometheusRemoteWriteBasicAuthPassword` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_PASSWORD` | [Prometheus remote write (push metrics)](#prometheus-remote-write-push-metrics) |
| `mockserver.prometheusRemoteWriteBasicAuthUsername` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_USERNAME` | [Prometheus remote write (push metrics)](#prometheus-remote-write-push-metrics) |
| `mockserver.prometheusRemoteWriteBearerToken` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BEARER_TOKEN` | [Prometheus remote write (push metrics)](#prometheus-remote-write-push-metrics) |
| `mockserver.prometheusRemoteWriteEnabled` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_ENABLED` | [Prometheus remote write (push metrics)](#prometheus-remote-write-push-metrics) |
| `mockserver.prometheusRemoteWriteHeaders` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_HEADERS` | [Prometheus remote write (push metrics)](#prometheus-remote-write-push-metrics) |
| `mockserver.prometheusRemoteWriteIntervalSeconds` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_INTERVAL_SECONDS` | [Prometheus remote write (push metrics)](#prometheus-remote-write-push-metrics) |
| `mockserver.prometheusRemoteWriteProtocolVersion` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_PROTOCOL_VERSION` | [Prometheus remote write (push metrics)](#prometheus-remote-write-push-metrics) |
| `mockserver.prometheusRemoteWriteUrl` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_URL` | [Prometheus remote write (push metrics)](#prometheus-remote-write-push-metrics) |
| `mockserver.propertyFile` | `MOCKSERVER_PROPERTY_FILE` | [In a properties file](#in-a-properties-file) |
| `mockserver.proxyAuthenticationPassword` | `MOCKSERVER_PROXY_AUTHENTICATION_PASSWORD` | [Required password for proxy authentication to mock-server](#required-password-for-proxy-authentication-to-mock-server) |
| `mockserver.proxyAuthenticationRealm` | `MOCKSERVER_PROXY_SERVER_REALM` | [Realm for proxy authentication to mock-server](#realm-for-proxy-authentication-to-mock-server) |
| `mockserver.proxyAuthenticationUsername` | `MOCKSERVER_PROXY_AUTHENTICATION_USERNAME` | [Required username for proxy authentication to mock-server](#required-username-for-proxy-authentication-to-mock-server) |
| `mockserver.proxyPass` | `MOCKSERVER_PROXY_PASS` | [ProxyPass mappings](#proxypass-mappings) |
| `mockserver.proxyProtocolTrustedSources` | `MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES` | [Proxy protocol trusted sources](#proxy-protocol-trusted-sources) |
| `mockserver.proxyRemoteHost` | `MOCKSERVER_PROXY_REMOTE_HOST` | [Proxy remote host](#proxy-remote-host) |
| `mockserver.proxyRemotePort` | `MOCKSERVER_PROXY_REMOTE_PORT` | [Proxy remote port](#proxy-remote-port) |
| `mockserver.proxySetup` | `MOCKSERVER_PROXY_SETUP` | [Proxy setup — generate unique secure CA](#proxy-setup--generate-unique-secure-ca) |
| `mockserver.proxySetupLogging` | `MOCKSERVER_PROXY_SETUP_LOGGING` | [Proxy setup logging — print copy-paste block at startup](#proxy-setup-logging--print-copy-paste-block-at-startup) |
| `mockserver.rateLimitMaxNamedQuotas` | `MOCKSERVER_RATE_LIMIT_MAX_NAMED_QUOTAS` | [Rate limit max named quotas](#rate-limit-max-named-quotas) |
| `mockserver.recordClientClosedStreamsComplete` | `MOCKSERVER_RECORD_CLIENT_CLOSED_STREAMS_COMPLETE` | [Record client-closed streams as complete](#record-client-closed-streams-as-complete) |
| `mockserver.recordOpenStreamsOnStop` | `MOCKSERVER_RECORD_OPEN_STREAMS_ON_STOP` | [Record open streams on stop](#record-open-streams-on-stop) |
| `mockserver.recordTruncatedStreamTiming` | `MOCKSERVER_RECORD_TRUNCATED_STREAM_TIMING` | [Record truncated stream timing](#record-truncated-stream-timing) |
| `mockserver.recordedBodyFilesDirectory` | `MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY` | [Recorded body files directory](#recorded-body-files-directory) |
| `mockserver.redactSecretsInLog` | `MOCKSERVER_REDACT_SECRETS_IN_LOG` | [Redact secrets in event log and dashboard](#redact-secrets-in-event-log-and-dashboard) |
| `mockserver.redactSecretsInRecordedExpectations` | `MOCKSERVER_REDACT_SECRETS_IN_RECORDED_EXPECTATIONS` | [Redact secrets in recorded expectations](#redact-secrets-in-recorded-expectations) |
| `mockserver.regexMatchingTimeoutMillis` | `MOCKSERVER_REGEX_MATCHING_TIMEOUT_MILLIS` | [Regex matching timeout](#regex-matching-timeout) |
| `mockserver.reportedVersion` | `MOCKSERVER_REPORTED_VERSION` | [Reported version](#reported-version) |
| `mockserver.responseWriteStallTimeoutMillis` | `MOCKSERVER_RESPONSE_WRITE_STALL_TIMEOUT_MILLIS` | [Response write stall timeout](#response-write-stall-timeout) |
| `mockserver.ringBufferSize` | `MOCKSERVER_RING_BUFFER_SIZE` | [Log event ring buffer size](#log-event-ring-buffer-size) |
| `mockserver.serverPort` | `MOCKSERVER_SERVER_PORT` | [Server port](#server-port) |
| `mockserver.sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | [SLO verdicts](#slo-verdicts) |
| `mockserver.sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | [SLO verdicts](#slo-verdicts) |
| `mockserver.sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | [SLO verdicts](#slo-verdicts) |
| `mockserver.slowRequestThresholdMillis` | `MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS` | [Slow request threshold](#slow-request-threshold) |
| `mockserver.soBacklog` | `MOCKSERVER_SO_BACKLOG` | [TCP accept queue depth (SO_BACKLOG)](#tcp-accept-queue-depth-so_backlog) |
| `mockserver.socketConnectionTimeout` | `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT` | [Maximum socket connection timeout in millis](#maximum-socket-connection-timeout-in-millis) |
| `mockserver.socketConnectionTimeoutInMillis` | `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT_IN_MILLIS` | [Maximum socket connection timeout in millis](#maximum-socket-connection-timeout-in-millis) |
| `mockserver.sslCertificateDomainName` | `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME` | [Inbound X.509 domain name](#inbound-x509-domain-name) |
| `mockserver.sslCertificateLeafValidityInDays` | `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS` | [Inbound X.509 certificate validity (days)](#inbound-x509-certificate-validity-days) |
| `mockserver.sslSubjectAlternativeNameDomains` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS` | [Inbound X.509 subject alternative name domains](#inbound-x509-subject-alternative-name-domains) |
| `mockserver.sslSubjectAlternativeNameIps` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS` | [Inbound X.509 subject alternative name IPs](#inbound-x509-subject-alternative-name-ips) |
| `mockserver.startupWarmup` | `MOCKSERVER_STARTUP_WARMUP` | [Startup warmup](#startup-warmup) |
| `mockserver.stateBackend` | `MOCKSERVER_STATE_BACKEND` | [State backend](#state-backend) |
| `mockserver.staticFilesDirectory` | `MOCKSERVER_STATIC_FILES_DIRECTORY` | [Static files directory](#static-files-directory) |
| `mockserver.stopDrainMillis` | `MOCKSERVER_STOP_DRAIN_MILLIS` | [Graceful shutdown connection drain](#graceful-shutdown-connection-drain) |
| `mockserver.streamIdleTimeoutSeconds` | `MOCKSERVER_STREAM_IDLE_TIMEOUT_SECONDS` | [Streaming response idle timeout](#streaming-response-idle-timeout) |
| `mockserver.streamingResponsesEnabled` | `MOCKSERVER_STREAMING_RESPONSES_ENABLED` | [Streaming responses enabled](#streaming-responses-enabled) |
| `mockserver.templateFailureAsServerError` | `MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR` | [Answer a failed template with a 500](#answer-a-failed-template-with-a-500) |
| `mockserver.templateFakerSeed` | `MOCKSERVER_TEMPLATE_FAKER_SEED` | [Template faker seed](#template-faker-seed) |
| `mockserver.templateSystemValueAllowList` | `MOCKSERVER_TEMPLATE_SYSTEM_VALUE_ALLOW_LIST` | [Template system value allow list](#template-system-value-allow-list) |
| `mockserver.templatizeRecordedValues` | `MOCKSERVER_TEMPLATIZE_RECORDED_VALUES` | [Templatize recorded values](#templatize-recorded-values) |
| `mockserver.tlsAllowInsecureProtocols` | `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS` | [Allow insecure TLS protocols](#allow-insecure-tls-protocols) |
| `mockserver.tlsMutualAuthenticationAllowBundledCa` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA` | [Allow inbound mTLS to trust the bundled CA (unsafe)](#allow-inbound-mtls-to-trust-the-bundled-ca-unsafe) |
| `mockserver.tlsMutualAuthenticationCertificateChain` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | [Fixed inbound mTLS client authentication X.509 certificate chain (for trusting client X.509 certificates)](#fixed-inbound-mtls-client-authentication-x509-certificate-chain-for-trusting-client-x509-certificates) |
| `mockserver.tlsMutualAuthenticationRequired` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | [Require inbound mTLS client authentication](#require-inbound-mtls-client-authentication) |
| `mockserver.tlsProtocols` | `MOCKSERVER_TLS_PROTOCOLS` | [TLS protocol versions](#tls-protocol-versions) |
| `mockserver.transparentProxyEbpf` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF` | [Transparent proxy eBPF original destination resolution](#transparent-proxy-ebpf-original-destination-resolution) |
| `mockserver.transparentProxyEbpfMapPath` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH` | [Transparent proxy eBPF map path](#transparent-proxy-ebpf-map-path) |
| `mockserver.transparentProxyEnabled` | `MOCKSERVER_TRANSPARENT_PROXY_ENABLED` | [Transparent proxy enabled](#transparent-proxy-enabled) |
| `mockserver.transparentProxyTproxy` | `MOCKSERVER_TRANSPARENT_PROXY_TPROXY` | [Transparent proxy TPROXY mode](#transparent-proxy-tproxy-mode) |
| `mockserver.useNativeTransport` | `MOCKSERVER_USE_NATIVE_TRANSPORT` | [Use native transport (Epoll)](#use-native-transport-epoll) |
| `mockserver.useSemicolonAsQueryParameterSeparator` | `MOCKSERVER_USE_SEMICOLON_AS_QUERY_PARAMETER_SEPARATOR` | [Treat semicolon as query parameter separator](#treat-semicolon-as-query-parameter-separator) |
| `mockserver.validateProxyEnforce` | `MOCKSERVER_VALIDATE_PROXY_ENFORCE` | [Validation proxy enforce](#validation-proxy-enforce) |
| `mockserver.validateProxyOpenAPISpec` | `MOCKSERVER_VALIDATE_PROXY_OPENAPI_SPEC` | [Validation proxy OpenAPI spec](#validation-proxy-openapi-spec) |
| `mockserver.validateRequestsAgainstOpenApiSpec` | `MOCKSERVER_VALIDATE_REQUESTS_AGAINST_OPENAPI_SPEC` | [Validate requests against OpenAPI spec](#validate-requests-against-openapi-spec) |
| `mockserver.velocityDisallowClassLoading` | `MOCKSERVER_VELOCITY_DISALLOW_CLASS_LOADING` | [Disable class loading in velocity templates](#disable-class-loading-in-velocity-templates) |
| `mockserver.velocityDisallowedText` | `MOCKSERVER_VELOCITY_DISALLOWED_TEXT` | [Restrict content allowed in velocity templates](#restrict-content-allowed-in-velocity-templates) |
| `mockserver.velocityTemplateExecutionTimeout` | `MOCKSERVER_VELOCITY_TEMPLATE_EXECUTION_TIMEOUT` | [Velocity template execution timeout](#velocity-template-execution-timeout) |
| `mockserver.wasmEnabled` | `MOCKSERVER_WASM_ENABLED` | [Enable WASM body matching](#enable-wasm-body-matching) |
| `mockserver.wasmExecutionTimeoutMillis` | `MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS` | [WASM execution timeout](#wasm-execution-timeout) |
| `mockserver.wasmMaxMemoryPages` | `MOCKSERVER_WASM_MAX_MEMORY_PAGES` | [WASM maximum memory pages](#wasm-maximum-memory-pages) |
| `mockserver.watchInitializationJson` | `MOCKSERVER_WATCH_INITIALIZATION_JSON` | [Watch expectation initialization files](#watch-expectation-initialization-files) |
| `mockserver.watchInitializationJsonPollPeriodMillis` | `MOCKSERVER_WATCH_INITIALIZATION_JSON_POLL_PERIOD_MILLIS` | [Watch expectation initialization files poll period](#watch-expectation-initialization-files-poll-period) |
| `mockserver.webSocketClientEventLoopThreadCount` | `MOCKSERVER_WEB_SOCKET_CLIENT_EVENT_LOOP_THREAD_COUNT` | [Number of client web socket event loop threads](#number-of-client-web-socket-event-loop-threads) |
| `mockserver.webSocketProxyIdleTimeoutSeconds` | `MOCKSERVER_WEB_SOCKET_PROXY_IDLE_TIMEOUT_SECONDS` | [Proxied WebSocket idle timeout](#proxied-websocket-idle-timeout) |
| `mockserver.webSocketProxyMaxRecordedFrames` | `MOCKSERVER_WEB_SOCKET_PROXY_MAX_RECORDED_FRAMES` | [Maximum recorded frames per proxied WebSocket](#maximum-recorded-frames-per-proxied-websocket) |
| `mockserver.x509CertificatePath` | `MOCKSERVER_TLS_X509_CERTIFICATE_PATH` | [Fixed inbound X.509 certificate chain](#fixed-inbound-x509-certificate-chain) |
| `mockserver.xpathMatchingTimeoutMillis` | `MOCKSERVER_XPATH_MATCHING_TIMEOUT_MILLIS` | [XPath matching timeout](#xpath-matching-timeout) |
