# Logging and debugging

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/debugging.md) · [中文](../i18n/zh/guide/debugging.md) · [Español](../i18n/es/guide/debugging.md)
<!-- languages:end -->

When a test does not get the answer it expects, the server can tell you what it holds and what it saw: the
expectations it has, the requests it received and what it answered, its log, its counters and its configuration. This
page shows how to read each of them from a test or with `curl`, and how to set the log level.

- A request that matches no expectation: [Troubleshooting matching](troubleshooting-matching.md) walks through it.
- Any other symptom (a `502`, a TLS failure, an empty dashboard): [Troubleshooting](troubleshooting.md) names the first
  step.
- To look rather than call: the [Dashboard](dashboard.md) shows the log, expectations and requests live.

## The examples on this page

The examples follow the inventory service of [Getting started](getting-started.md): one expectation for item 42, and two
requests, one it answers and one it does not.

```bash status=201,200,404
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "inventory-42",
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "httpResponse": {"statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}"},
  "metadata": {"owner": "team-inventory"}
}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null http://localhost:1080/inventory/41
```

The client examples use a client made once:

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.log.model.LogEntry;
import org.mockserver.mock.Expectation;
import org.mockserver.mock.ExpectationFilter;
import org.mockserver.model.Format;
import org.mockserver.model.HttpRequest;
import org.mockserver.model.LogEventRequestAndResponse;
import static org.mockserver.model.HttpRequest.request;

MockServerClient client = new MockServerClient("localhost", 1080);
```

**JavaScript**

```javascript
const client = require('mockserver-client').mockServerClient("localhost", 1080);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/status
```

<!-- /tabs -->

## What you can retrieve

Everything but metrics and configuration comes from `PUT /mockserver/retrieve` with a `type`; its body is an optional
request matcher, and only the entries for matching requests come back.

| What | Request | Java client | Returns |
| --- | --- | --- | --- |
| [Active expectations](#retrieving-active-expectations) | `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` | `retrieveActiveExpectations(...)` | expectations, in matching order |
| [Recorded expectations](#retrieving-recorded-expectations) | `PUT /mockserver/retrieve?type=RECORDED_EXPECTATIONS` | `retrieveRecordedExpectations(...)` | expectations made from proxied traffic |
| [Recorded requests](#retrieving-recorded-requests) | `PUT /mockserver/retrieve?type=REQUESTS` | `retrieveRecordedRequests(...)` | requests |
| [Requests and responses](#retrieve-recorded-requests-and-responses) | `PUT /mockserver/retrieve?type=REQUEST_RESPONSES` | `retrieveRecordedRequestsAndResponses(...)` | request and response pairs, or HAR |
| [Log](#retrieving-recorded-logs) | `PUT /mockserver/retrieve?type=LOGS` | `retrieveLogMessagesArray(...)` | log messages |
| [Metrics](#retrieving-metrics) | `PUT /mockserver/retrieve?type=METRICS`, `GET /mockserver/metrics` | `retrieveMetrics()` | counts as JSON; Prometheus text |
| [Configuration](#retrieving-and-updating-configuration) | `GET /mockserver/configuration` | `retrieveConfiguration()` | JSON |

- **By expectation id.** In place of a request matcher, the body `{"id": "inventory-42"}` (or a client's `...ById`
  method) narrows the answer, as it does when [clearing](clearing-and-resetting.md) or [verifying](verification.md):
  `ACTIVE_EXPECTATIONS` returns that expectation alone, and the other types the entries for the requests it matches.
  An unknown id is answered `400` with `No expectation found with id ...`.
- **Size.** A retrieve is built whole in memory, and is much larger than the bodies it contains: a body appears several
  times in a log entry, and each byte that is not printable text takes six characters. Retrieve less with a narrower
  matcher, [clear](clearing-and-resetting.md) the log, or keep less with
  [`maxLogEntries`](configuration.md#maximum-log-entries-to-hold-in-memory),
  [`maxEventLogSizeInBytes`](configuration.md#maximum-event-log-size-in-bytes) or
  [`maxLoggedBodyBytes`](configuration.md#maximum-logged-body-bytes-per-entry). A very large retrieve can take as much
  memory as the container allows.
-  **Format.** `format=` chooses the form: `JSON` (the default), `LOG_ENTRIES` for the log's structured entries, `HAR`
  for
  requests and responses, or a programming language for expectations ([as code](#as-code)).

## Retrieving active expectations

The expectations the server answers from, in the order it tries them: highest priority first, then oldest first.

### All of them, or those for one request

<!-- tabs -->

**Java**

```java
Expectation[] all = client.retrieveActiveExpectations(null);
Expectation[] forItem42 = client.retrieveActiveExpectations(request().withMethod("GET").withPath("/inventory/42"));
Expectation[] byId = client.retrieveActiveExpectationsById("inventory-42");
```

**JavaScript**

```javascript
client.retrieveActiveExpectations({}).then(console.log);
client.retrieveActiveExpectations({method: "GET", path: "/inventory/42"}).then(console.log);
client.retrieveActiveExpectationsById("inventory-42").then(console.log);
```

**Python**

```python
all_expectations = client.retrieve_active_expectations()
for_item_42 = client.retrieve_active_expectations(HttpRequest(method="GET", path="/inventory/42"))
by_id = client.retrieve_active_expectations_by_id("inventory-42")
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS' \
  -d '{"method": "GET", "path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS' -d '{"id": "inventory-42"}'
```

<!-- /tabs -->

A request matcher returns every expectation whose matcher matches that request, often more than one; an id returns
exactly one.

### By metadata, unused, or a page at a time

Query parameters narrow `ACTIVE_EXPECTATIONS` further; an expectation must pass all of those given:

- `metadataKey`, with `metadataValue` or `metadataJsonPath`: expectations whose
  [metadata](creating-expectations.md#label-expectations-metadata) matches. A text value is compared as text, any other as JSON.
- `unmatched=true`: expectations no request has matched since they were created or last changed, which finds mocks
  your tests no longer use. Each server keeps its own count.
- `offset` and `limit`: one page. The order (priority, then age) holds while the expectations do not change.
  `RECORDED_EXPECTATIONS` takes them too, in the order requests arrived.

<!-- tabs -->

**Java**

```java
Expectation[] owned = client.retrieveActiveExpectationsByMetadata("owner", "team-inventory");
Expectation[] unused = client.retrieveUnmatchedExpectations();
Expectation[] secondPage = client.retrieveActiveExpectations(null,
    ExpectationFilter.expectationFilter().withOffset(50).withLimit(50));
Expectation[] recordedPage = client.retrieveRecordedExpectations(null, 50, 50);
```

**JavaScript**

```javascript
client.retrieveActiveExpectationsByMetadata("owner", "team-inventory").then(console.log);
client.retrieveUnmatchedExpectations().then(console.log);
client.retrieveActiveExpectations({}, {offset: 50, limit: 50}).then(console.log);
client.retrieveRecordedExpectations({}, 50, 50).then(console.log);
```

**Python**

```python
from mockserver.models import ExpectationFilter

owned = client.retrieve_active_expectations_by_metadata("owner", "team-inventory")
unused = client.retrieve_unmatched_expectations()
second_page = client.retrieve_active_expectations(None, ExpectationFilter().with_offset(50).with_limit(50))
recorded_page = client.retrieve_recorded_expectations(None, offset=50, limit=50)
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&metadataKey=owner&metadataValue=team-inventory'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&unmatched=true'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&offset=50&limit=50'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&offset=50&limit=50'
```

<!-- /tabs -->

### As code

`format=JAVA` turns expectations into code that creates them again, ready to paste into a test:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=JAVA' \
  -d '{"path": "/inventory/42"}'
```

```text
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("GET")
                .withPath("/inventory/42"),
        Times.unlimited(),
        TimeToLive.unlimited(),
        0
)
.withId("inventory-42")
.withMetadata("owner", "team-inventory")
.respond(
        response()
                .withStatusCode(200)
                .withBody("{\"sku\":\"42\",\"inStock\":7}")
);
```

The other languages, for active and recorded expectations alike:

| `format=` | Code for | Each expectation becomes |
| --- | --- | --- |
| `JAVA` | the Java client | a `when(...).respond(...)` chain |
| `JAVASCRIPT` | the Node client (`mockserver-client`) | a `mockAnyResponse(...)` call with its JSON |
| `PYTHON` | the Python client (`mockserver`) | a `client.upsert(...)` call |
| `GO` | the Go client (`mockserver-client-go`) | a `client.Upsert(...)` call |
| `CSHARP` | the .NET client (`MockServer.Client`) | a `client.Upsert(...)` call |
| `RUBY` | the Ruby client (`mockserver-client`) | a `client.upsert(...)` call |
| `RUST` | the Rust crate (`mockserver-client`) | a `client.upsert(...)` call |
| `PHP` | the PHP client (`mock-server/mockserver-client`) | a `$client->upsertExpectation(...)` call |
| `JSON` | any client, or `PUT /mockserver/expectation` | the expectation as JSON (the default) |

In the clients: Java's `retrieveActiveExpectations(matcher, Format.JAVA)` and
`retrieveRecordedExpectations(matcher, Format.PYTHON)` return the code as a string; the Node client has
`retrieveExpectationsAsCode("java", matcher)` and `retrieveRecordedExpectationsAsCode(...)`; the Python client
`retrieve_expectations_as_code("java", request)` and `retrieve_recorded_expectations_as_code(...)`.

## Retrieving recorded expectations

Every request the server proxies, by a [forward action](forward-actions.md) or as a proxy, is
recorded with the response it got, and can be read back as expectations that answer the same way: a quick way to build
mocks of a real system ([Record and replay](record-and-replay.md)). They come back in the order they were recorded.

<!-- tabs -->

**Java**

```java
Expectation[] recorded = client.retrieveRecordedExpectations(request().withPath("/inventory/42"));
String asJava = client.retrieveRecordedExpectations(request().withPath("/inventory/42"), Format.JAVA);
```

**JavaScript**

```javascript
client.retrieveRecordedExpectations({path: "/inventory/42"}).then(console.log);
client.retrieveRecordedExpectationsAsCode("javascript", {path: "/inventory/42"}).then(console.log);
```

**Python**

```python
recorded = client.retrieve_recorded_expectations(HttpRequest(path="/inventory/42"))
as_python = client.retrieve_recorded_expectations_as_code("python", HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=PYTHON' \
  -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

What recorded expectations hide, collapse or extract when retrieved is set by
[`redactSecretsInRecordedExpectations`](configuration.md#redact-secrets-in-recorded-expectations),
[`deduplicateRecordedExpectations`](configuration.md#deduplicate-recorded-expectations),
[`templatizeRecordedValues`](configuration.md#templatize-recorded-values) and
[`recordedBodyFilesDirectory`](configuration.md#recorded-body-files-directory).

## Retrieving recorded requests

Every request the server receives is recorded, whether an expectation answered it, it was proxied, or nothing matched.
They come back in the order they arrived:

<!-- tabs -->

**Java**

```java
HttpRequest[] all = client.retrieveRecordedRequests(null);
HttpRequest[] forItem42 = client.retrieveRecordedRequests(request().withPath("/inventory/42"));
String asJava = client.retrieveRecordedRequests(request().withPath("/inventory/42"), Format.JAVA);
```

**JavaScript**

```javascript
client.retrieveRecordedRequests({}).then(console.log);
client.retrieveRecordedRequests({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
all_requests = client.retrieve_recorded_requests()
for_item_42 = client.retrieve_recorded_requests(HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUESTS' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

```text
[ {
  "headers" : {
    "content-length" : [ "0" ],
    "Accept" : [ "*/*" ],
    "User-Agent" : [ "curl/8.7.1" ],
    "Host" : [ "localhost:1080" ]
  },
  "keepAlive" : true,
  "method" : "GET",
  "path" : "/inventory/42",
  "protocol" : "HTTP_1_1",
  "secure" : false,
  ...
} ]
```

`format=JAVA` returns the requests as Java code that builds them, handy for a verification.

## Retrieve recorded requests and responses

The same requests, each with the response the server sent, in the order they arrived; `format=HAR` returns them as an
HTTP Archive that browsers' developer tools and HAR viewers open.

<!-- tabs -->

**Java**

```java
LogEventRequestAndResponse[] pairs = client.retrieveRecordedRequestsAndResponses(request().withPath("/inventory/42"));
String har = client.retrieveRecordedRequestsAndResponses(request().withPath("/inventory/42"), Format.HAR);
```

**JavaScript**

```javascript
client.retrieveRecordedRequestsAndResponses({path: "/inventory/42"}).then(console.log);
client.retrieveRecordedRequestsAndResponsesAsHar({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
import requests

pairs = client.retrieve_recorded_requests_and_responses(HttpRequest(path="/inventory/42"))
# the Python client has no HAR method: ask the REST API
har = requests.put("http://localhost:1080/mockserver/retrieve",
                   params={"type": "REQUEST_RESPONSES", "format": "HAR"},
                   json={"path": "/inventory/42"}).text
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

## Request forwarding timings

A forwarded or proxied response carries a `timing` object, so you can see where an upstream's time goes:

| Field | Measures |
| --- | --- |
| `connectionTimeInMillis` | opening the connection to the upstream, its TLS handshake included |
| `timeToFirstByteInMillis` | from sending the request to the response's first byte: connection plus the upstream's work |
| `totalTimeInMillis` | from sending the request to having the whole response |
| `requestStartedMillis`, `connectionEstablishedMillis`, `responseReceivedMillis` | the moments between which those are measured, milliseconds since the Unix epoch |

It is on the `FORWARDED_REQUEST` entries of the log (`PUT /mockserver/retrieve?type=LOGS&format=LOG_ENTRIES`), and
the HAR export turns it into each entry's `timings`; the request and response pairs of `REQUEST_RESPONSES` do not carry
it. A shortened entry:

```jsonc
{
  "type": "FORWARDED_REQUEST",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": "...",
    "timing": {
      "requestStartedMillis": 1796144352961,
      "connectionEstablishedMillis": 1796144352976,
      "responseReceivedMillis": 1796144353103,
      "connectionTimeInMillis": 15,
      "timeToFirstByteInMillis": 85,
      "totalTimeInMillis": 142
    }
  }
}
```

[Network latency](network-latency.md) uses these fields, the slow-request flag and the latency histograms to find slow
upstreams.

## Why a forward failed (502 bad gateway)

When the server gets no response from the upstream it forwards or proxies to, it answers `502 Bad Gateway`, and the
body says why and what to change; the log entry for the request, and the [Dashboard](dashboard.md), show the same text.
For a connection that could not be made, the body never names the upstream's host or address.

| The body starts | What happened | What to change |
| --- | --- | --- |
| `upstream host name could not be resolved` | the host name does not resolve where the server runs | the spelling, and the DNS, hosts file or container network of the server |
| `upstream refused the connection` | nothing listens on that port | start the upstream, or correct the port |
| `connection to the upstream timed out` | no connection within [`socketConnectionTimeout`](configuration.md#maximum-socket-connection-timeout-in-millis) | a firewall, route, VPN or required proxy; or raise the timeout. A request proxied only because its `Host` names another server waits one second instead |
| `upstream address could not be reached` | no network route to the upstream | the address, and the network, VPN or proxy needed |
| `upstream proxy set by forwardHttpProxy could not be reached` (or `forwardHttpsProxy`, `forwardSocksProxy`) | the upstream proxy could not be reached; the upstream was not contacted | start the proxy, or correct that property |
| `upstream closed the pooled keep-alive connection` | the upstream closed a reused connection without answering a request, such as a `POST`, that the server does not send twice (a `GET` is sent again on a new connection) | set [`forwardConnectionPoolIdleTimeoutMillis`](configuration.md#idle-pooled-connection-timeout-in-millis) below the upstream's keep-alive timeout, or turn [pooling](configuration.md#reuse-upstream-connections-connection-pooling) off; an upstream may also close to refuse a request, for example one with headers too large |
| `the forward's target is the address MockServer received the request on` (alone or after another cause) | the forward may point at the server itself | point it at the real upstream |
| `MockServer ran out of local ports or open files` | no connection could be opened, usually because a forward points back at the server | check the forward's host and port; otherwise fewer concurrent forwards or a higher open-file limit |
| `TLS with the upstream failed` | the TLS handshake failed | [HTTPS and TLS](tls.md) |

An HTTP/2 error from the upstream or a response that cannot be decoded is named the same way. An empty body is a failure
the server could not classify: set [`logLevel`](configuration.md#log-level) to `TRACE` to see it. The MCP tool
`explain_forward_failure` gives an AI assistant the same reasons ([MCP tools](mcp-tools.md)).

## Retrieving recorded logs

The server logs every step it takes: expectations created, requests [matched](request-matchers.md)
or not, actions run ([response](response-actions.md),
[forward](forward-actions.md), callback, [error](error-actions.md)), responses
returned, clears and resets. When it proxies, the `FORWARDED_REQUEST` entry holds both the request it sent and the
response it got.

<!-- tabs -->

**Java**

```java
String[] all = client.retrieveLogMessagesArray(null);
String[] forItem42 = client.retrieveLogMessagesArray(request().withPath("/inventory/42"));
LogEntry[] entries = client.retrieveLogEntries(request().withPath("/inventory/42"));
```

**JavaScript**

```javascript
client.retrieveLogMessages({}).then(console.log);
client.retrieveLogMessages({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
all_messages = client.retrieve_log_messages()
for_item_42 = client.retrieve_log_messages(HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

Messages come back in the order they were logged, as text separated by `------------------------------------` lines, or
as structured entries with their `type` with `format=LOG_ENTRIES`. With no matcher, or `{}`, every message is returned,
DNS and binary requests' too; a matcher that sets any field returns the messages for matching requests and those that
are about no request.

## Retrieving metrics

With [`metricsEnabled`](configuration.md#enable-metrics), the server counts requests, matches, actions and WebSocket
connections. `PUT /mockserver/retrieve?type=METRICS` returns the counts as one JSON object (`{}` while metrics are off),
and `GET /mockserver/metrics` the full Prometheus series ([Observability](observability.md)).

<!-- tabs -->

**Java**

```java
String metrics = client.retrieveMetrics();
```

**JavaScript**

```javascript
client.retrieveMetrics().then(console.log);
```

**Python**

```python
metrics = client.retrieve_metrics()
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=METRICS'
```

<!-- /tabs -->

## Retrieving and updating configuration

`GET /mockserver/configuration` returns the configuration in use; a `PUT` with some properties changes those and leaves
the rest as they are ([Configuration](configuration.md#while-the-server-runs)).

<!-- tabs -->

**Java**

```java
String configuration = client.retrieveConfiguration();
client.updateConfiguration("{\"logLevel\": \"DEBUG\", \"maxExpectations\": 5000}");
```

**JavaScript**

```javascript
client.retrieveConfiguration().then(console.log);
client.updateConfiguration({logLevel: "DEBUG", maxExpectations: 5000}).then(console.log);
```

**Python**

```python
configuration = client.retrieve_configuration()
client.update_configuration('{"logLevel": "DEBUG", "maxExpectations": 5000}')
```

**REST API**

```bash
curl -s -o /dev/null http://localhost:1080/mockserver/configuration
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevel": "DEBUG", "maxExpectations": 5000}'
```

<!-- /tabs -->

## Logging

Each interaction with the server is logged, which is often the quickest way to see why a test fails. The
[log level](configuration.md#log-level) decides how much:

| Level | Adds |
| --- | --- |
| `WARN` | errors and problems |
| `INFO` | every interaction: expectations created, requests matched or not, clears, verifications |
| `DEBUG` | the result of each matcher, such as which header failed to match |
| `TRACE` | low-level detail, and failures not usually counted as errors; verbose, but useful when a complex matcher (a JSON Schema) will not match |

`OFF` turns logging off: `-Dmockserver.logLevel=OFF` or `MOCKSERVER_LOG_LEVEL=OFF`. The level can change while the
server runs ([above](#retrieving-and-updating-configuration)). Everything the server writes follows it: there are no
other libraries' loggers to tune, and logging configuration files (`logback.xml`, `java.util.logging` properties) are
not read. `RUST_LOG` filters the console by target, and
[`logLevelOverrides`](configuration.md#log-level-overrides-per-category) sets levels per category.

### On the command line and in a container

```bash nocheck
mock-server run -p 1080 -l DEBUG
mock-server run -p 1080 -Dmockserver.logLevel=DEBUG
docker run -d --rm -p 1080:1080 -e MOCKSERVER_LOG_LEVEL=DEBUG quay.io/oxidestack/mock-server:9.2.1
```

`-logLevel DEBUG` with `-serverPort 1080` works too. Each console line has a UTC timestamp, the level, a target and the
port ([Operations](operations.md#logging)).

### From Java tests

With the [Java launcher](../java-launcher.md), the [JUnit 4 rule](running.md#running-via-a-junit-4-rule), the
[JUnit 5 extension](running.md#running-via-a-junit-5-test-extension) and
[`ClientAndServer`](running.md#client-api-starting-and-stopping) start the server as a process. Its log is its console,
which the launcher copies to the test JVM's standard output, or appends to the file named by the `mockServer.log`
system property; its level is `mockserver.logLevel`, passed on like every `mockserver.*` property:

```text
-Dmockserver.logLevel=DEBUG -DmockServer.log=target/mock-server.log
```

The client classes that run in the test JVM log through SLF4J, so your project's logging configures them:

- with an SLF4J provider in the project (Logback, Log4j 2's `log4j-slf4j2-impl`, `slf4j-simple`), they log through it;
- without one, SLF4J prints `No SLF4J providers were found` and they log nothing. Add a provider, for example
  `org.slf4j:slf4j-jdk14:2.0.17`, and configure it as usual (`-Djava.util.logging.config.file=...` for that one).

The shaded `-no-dependencies` artifacts start a server inside the JVM and do not work with the launcher.

### Raw network traffic

[`logRawNetworkTraffic`](configuration.md#log-raw-network-traffic) is accepted and writes nothing: to see exactly what a
client sent, retrieve the [recorded requests](#retrieving-recorded-requests) or the log's `LOG_ENTRIES`, or capture the
traffic outside the server with `tcpdump` or a proxy in front of it.

### Other launchers

The Maven plugin and the `mockserver-node` npm module and Grunt task start a different server, not this one: start this
server as [Running the server](running.md) describes, and set its level with `MOCKSERVER_LOG_LEVEL` or `-l`.
