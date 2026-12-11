# Record and replay

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/record-and-replay.md) · [中文](../i18n/zh/guide/record-and-replay.md) · [Español](../i18n/es/guide/record-and-replay.md)
<!-- languages:end -->

Record what a real service answers once, then let mock-server answer the same requests from the recording, with the
service switched off. A replayed recording is fast, works offline, and gives the same answers on every run, whatever
happens to the service or its data. Because the recording is a list of ordinary expectations, in JSON or as code for
your client, you can read it, edit it when the API changes, and keep it in version control beside the tests.

```mermaid
flowchart LR
    accTitle: Recording traffic once and replaying it as expectations
    A[Proxy traffic to the real service] --> B[Recorded requests and responses]
    B --> C[Promote to active expectations]
    B --> D[Retrieve as JSON or client code]
    D --> E[Load them in a test or at start-up]
    C --> F[Replay with the service switched off]
    E --> F
```

The examples follow the order service of [Getting started proxying](proxy.md): it asks the inventory service, here a
stand-in on `localhost:8081`, for item 42.

<!-- example-env: MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY=/tmp -->

## Record a service in one call

Tell the server where the real service is, and it forwards every request that no expectation matches there and
records the request and the answer. One retrieve call with `forwardUnmatchedTo` does it:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&forwardUnmatchedTo=http://localhost:8081"
```

The call answers with what is recorded so far, an empty list. Now run the code under test, or your test suite, against
`http://localhost:1080` instead of the service. Here, two requests for item 42 stand in for it (the example check has
no service on port 8081, so it does not run this block):

```bash nocheck
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/42
```

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{"proxyRemoteHost": ""}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "priority": 5, "httpRequest": {"path": "/inventory/.*", "headers": {"X-Stand-In": ["true"]}}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/.*"}, "httpOverrideForwardedRequest": {"httpRequest": {"headers": {"Host": ["localhost:1080"], "X-Stand-In": ["true"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "stand-in"}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "forward"}'
-->

Every request that went through is now a **recorded expectation**: the request as a matcher, the service's answer as
its response. Ask for them:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS"
```

`forwardUnmatchedTo` takes a host (`localhost`), a host and port (`localhost:8081`) or a URL (`https://api.example.com`,
port 443; `http://...`, port 80). The server checks the host against the same private-network and cloud-metadata
protection as every forward ([Configuration](configuration.md#block-forwarding-to-private-networks-ssrf-protection))
before it connects: a blocked host answers `403`, a malformed value `400`, and neither changes anything. With
control-plane authorisation on, the call needs a role that may change expectations.

The call sets the `proxyRemoteHost` and `proxyRemotePort` properties, so the server keeps forwarding unmatched
requests until you turn it off; a reset does not. Turn it off when you have recorded enough:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{ "proxyRemoteHost": "" }'
```

Any way of putting the server in the path records the same way: a client's proxy setting, port forwarding, or a
forward action ([Configuring the system under test](configuring-sut.md)).

## Replay the recording

### Promote it to active expectations

One call turns the recording into active expectations on the running server:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/recordings/promote
```

The server answers `201 Created` with the expectations it added. On the way it masks credentials (the
`Authorization` header and other secrets), merges repeated requests (`consolidate`) and generalises volatile values
(`parameterize`), as [Turn a recording into reusable expectations](#turn-a-recording-into-reusable-expectations)
describes; each of the expectations answers any number of times. Add `?consolidate=false` or `?parameterize=false` to
leave a step out, and send a request matcher as the body to promote only part of the recording:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/recordings/promote -d '{ "path": "/inventory/.*" }'
```

A request body recorded as JSON is stored as the compact text the server saw (`{"a":1}`), and
matched as that text: a replayed request with the same JSON in other spacing (`{ "a": 1 }`) gets 404.

The service can go now. Item 42 comes from the recording:

```bash
curl -i http://localhost:1080/inventory/42
```

### Keep it with your tests

To replay in another run, save the recording and load it there. Retrieve it as JSON:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON&consolidate=true" \
  -o inventory-recording.json
```

then load the file into a server at start-up with the `initializationJsonPath` property
([Initializing expectations](initializing-expectations.md)), or send it to `PUT /mockserver/expectation`, which takes a
list. Without `consolidate`, each recorded expectation answers once (`"times": { "remainingTimes": 1 }`), in the order
the requests were recorded, which replays a run exactly as it happened.

To keep the recording on disk as it grows, turn on `persistRecordedExpectations`: the server writes every recorded
expectation to `persistedRecordedExpectationsPath` (`persistedRecordedExpectations.json` by default) each time it
forwards a request, so a restart loses nothing ([Configuration](configuration.md)). Load the file the same way.

## Turn a recording into reusable expectations

Recorded as it is, a recording holds one single-use expectation per request: fifty requests for item 42 are fifty
expectations. The retrieve call takes options that turn it into a compact set; each is off unless you add it, and each
changes only what the call returns, not what is recorded.

| Option | What it does |
| --- | --- |
| `consolidate=true` | One expectation per request shape, answering any number of times. Requests that differ only in an id in the path (`/inventory/42`, `/inventory/7`) become one `/inventory/{id}` expectation; volatile request headers (`Authorization`, `User-Agent`, tracing headers) leave the matcher; a request that got different answers over time replays them as a sequence. |
| `parameterize=true` | Also turns volatile values in query parameters, headers and JSON bodies (UUIDs, long ids, timestamps, JWTs, long tokens) into regular-expression matchers, so the expectation matches the next request, not only the recorded one. Short strings, words, booleans and small numbers stay as they were. |
| `repeatsAsScenarios=true` | A request recorded several times with different answers (an order going `pending`, `packed`, `shipped`) becomes one expectation that replays the answers in the recorded order and then keeps giving the last. Requests are the same only when everything the matcher holds is the same, every header included; a request that got the same answer each time stays as it is, and response headers that change on every call, such as `Date`, are ignored. |
| `captureHeaders=X-Tenant,Accept` | Keeps only the request headers you name (in any case) in each matcher; `captureHeaders=` keeps none. With `repeatsAsScenarios`, only these headers tell requests apart, so name them when a client sends a header that changes on every call (`traceparent`, `x-request-id`). |
| `extractBodiesLargerThan=1024` | Writes each response body larger than this many bytes to a file and answers with a file body that names it, so a recording with large payloads stays readable. |

Combine them as you need. A request that `repeatsAsScenarios` made into a sequence stays that sequence under
`consolidate`. This retrieves the recorded inventory requests as sequences, matching on the `X-Tenant` header only,
with large bodies in files:

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.RecordedExpectationsOptions.recordedExpectationsOptions;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

Expectation[] recorded = mockServer.retrieveRecordedExpectations(
    request().withPath("/inventory/.*"),
    recordedExpectationsOptions()
        .withRepeatsAsScenarios(true)
        .withCaptureHeaders("X-Tenant")
        .withExtractBodiesLargerThan(1024L)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const recorded = await mockServer.retrieveRecordedExpectations(
  { path: '/inventory/.*' },
  { repeatsAsScenarios: true, captureHeaders: ['X-Tenant'], extractBodiesLargerThan: 1024 },
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, RecordedExpectationsOptions

mock_server = MockServerClient("localhost", 1080)

recorded = mock_server.retrieve_recorded_expectations(
    HttpRequest(path="/inventory/.*"),
    options=RecordedExpectationsOptions()
    .with_repeats_as_scenarios()
    .with_capture_headers("X-Tenant")
    .with_extract_bodies_larger_than(1024),
)
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&repeatsAsScenarios=true&captureHeaders=X-Tenant&extractBodiesLargerThan=1024" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Bodies in files

`extractBodiesLargerThan` writes only to the directory the `recordedBodyFilesDirectory` property names; the call cannot
choose another, and without the property it answers `400`. Each file is named after a hash of its content (such as
`3f2a…9c.json`), so a body is stored once and a file of that name is reused or replaced. One call writes at most 1,000
files and 256 MB, and starts no new file after `maxFutureTimeout` (90 seconds by default); the bodies past that stay in
the expectations. With control-plane authorisation on, the call needs a role that may change expectations.

> [!WARNING]
> Body files hold the responses exactly as recorded, tokens and personal data included:
> `redactSecretsInRecordedExpectations` masks headers, cookies and query parameters, not bodies. Keep the directory
> private and review its files before you share or commit them. The server never deletes them, not even on reset.
> They are readable only by the user the server runs as, so a server that replays them as another user (in another
> container, say) needs them made readable first.

### Settings for every retrieval

Two properties apply the same shaping to every retrieval, without query parameters: `deduplicateRecordedExpectations`
collapses requests that differ only in an id path segment into one `/inventory/{id}` expectation, and
`templatizeRecordedValues`, with it, generalises volatile query, header and JSON body values as `parameterize` does.
Both are off by default ([Configuration](configuration.md)).

### Headers a recording leaves out

A recorded expectation never matches on the headers that describe only how the recording client connected:
`Content-Length`, `Connection` and the headers it names, `Keep-Alive`, `TE`, `Trailer`, `Transfer-Encoding`, `Upgrade`,
and every `Proxy-*` header, such as the `Proxy-Connection` that `curl -x` sends. They are left out of every recorded
expectation, whatever the format, promoted, written to a file or persisted, so a recording replays for another client.
`Host` stays, so recordings of two services with the same paths stay apart; promoting drops it too, so code that calls
mock-server directly matches the promoted expectations. The recorded requests themselves keep every header.

## Export a recording as code

A recording, or the active expectations, can come back as code for your client, ready to paste into a test: one client
call per expectation, with the imports it needs. Set `format`:

| `format` | Code for |
| --- | --- |
| `java` | the Java client's builder DSL |
| `javascript` | the Node client, `mockserver-client` (`mockAnyResponse`) |
| `python` | the Python client, `mockserver` (`upsert`) |
| `go` | the Go client (`Upsert`) |
| `csharp` | the .NET client, `MockServer.Client` (`Upsert`) |
| `ruby` | the Ruby client, the `mockserver-client` gem (`upsert`) |
| `rust` | the Rust client, the `mockserver-client` crate (`upsert`) |
| `php` | the PHP client, `mock-server/mockserver-client` (`upsertExpectation`) |
| `json` | the JSON every client and the server read |

Every language but Java embeds the expectation's JSON in the client call, so the code works with the published client
and creates the same expectation. `type=ACTIVE_EXPECTATIONS` exports the active expectations the same way.

<!-- tabs -->

**Java**

```java
import org.mockserver.model.Format;

String code = mockServer.retrieveRecordedExpectations(
    request().withPath("/inventory/42"),
    Format.JAVA
);
```

**JavaScript**

```javascript
const code = await mockServer.retrieveRecordedExpectationsAsCode('javascript', { path: '/inventory/42' });
```

**Python**

```python
code = mock_server.retrieve_recorded_expectations_as_code("python", HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java" -d '{
  "path": "/inventory/42"
}'
```

<!-- /tabs -->

For the recording above, the Java format gives:

```java
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("GET")
                .withPath("/inventory/42")
                .withHeaders(
                        new Header("Host", "localhost:1080"),
                        new Header("User-Agent", "curl/8.7.1"),
                        new Header("Accept", "*/*")
                )
                .withSecure(false)
                .withKeepAlive(true)
                .withProtocol(Protocol.HTTP_1_1),
        Times.once(),
        TimeToLive.unlimited(),
        0
)
.respond(
        response()
                .withStatusCode(200)
                .withReasonPhrase("OK")
                .withHeaders(
                        new Header("Content-Type", "application/json"),
                        new Header("x-mockserver-response-time-ms", "13")
                )
                .withBody("{\"sku\": \"42\", \"inStock\": 3}")
);
```

In the [dashboard](dashboard.md), **Library → Export** offers the same formats, each with **Copy as code**, and makes
verification code from the recorded requests in Java, JavaScript, Python, Go, C#, Ruby and Rust.

## Retrieve what was recorded

The server records every request it receives, proxied or matched by an expectation, and every response it gave or
passed on. Three types of retrieval read them, oldest first, filtered by a request matcher sent as the body:

| `type` | What comes back | `format` |
| --- | --- | --- |
| `RECORDED_EXPECTATIONS` | each proxied or forwarded request and its response, as an expectation | `json` (default), and the code formats above |
| `REQUESTS` | every received request | `json` (default), `log_entries`, `curl` |
| `REQUEST_RESPONSES` | every received request with its response | `json` (default), `log_entries`, `har`, `curl` |

The options of [Turn a recording into reusable expectations](#turn-a-recording-into-reusable-expectations) apply to
`RECORDED_EXPECTATIONS`.

### Retrieving recorded expectations

<!-- tabs -->

**Java**

```java
Expectation[] recorded = mockServer.retrieveRecordedExpectations(
    request().withMethod("GET").withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const recorded = await mockServer.retrieveRecordedExpectations({ method: 'GET', path: '/inventory/.*' });
```

**Python**

```python
recorded = mock_server.retrieve_recorded_expectations(HttpRequest(method="GET", path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{
  "method": "GET",
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Retrieving recorded requests

<!-- tabs -->

**Java**

```java
import org.mockserver.model.HttpRequest;

HttpRequest[] requests = mockServer.retrieveRecordedRequests(
    request().withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const requests = await mockServer.retrieveRecordedRequests({ path: '/inventory/.*' });
```

**Python**

```python
recorded_requests = mock_server.retrieve_recorded_requests(HttpRequest(path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Retrieving requests with their responses

<!-- tabs -->

**Java**

```java
import org.mockserver.model.LogEventRequestAndResponse;

LogEventRequestAndResponse[] exchanges = mockServer.retrieveRecordedRequestsAndResponses(
    request().withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const exchanges = await mockServer.retrieveRecordedRequestsAndResponses({ path: '/inventory/.*' });
```

**Python**

```python
exchanges = mock_server.retrieve_recorded_requests_and_responses(HttpRequest(path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Retrieving them as HAR

A [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) file opens in browser developer tools and other HTTP
tools:

<!-- tabs -->

**Java**

```java
String har = mockServer.retrieveRecordedRequestsAndResponses(
    request().withPath("/inventory/.*"),
    Format.HAR
);
```

**JavaScript**

```javascript
const har = await mockServer.retrieveRecordedRequestsAndResponsesAsHar({ path: '/inventory/.*' });
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -d '{
  "path": "/inventory/.*"
}' -o inventory.har
```

<!-- /tabs -->

[Debugging proxied traffic](debugging-proxied-traffic.md) shows what to do with these: the dashboard, `curl` commands
to replay a single request, and what each format holds.
