# Record and replay

Recording live traffic through the proxy once and replaying it as expectations: the one-call recording, consolidating
and shaping a recording, promoting it to active mocks, exporting it as client code or HAR, persisting it, and retrieving
what was recorded. The [API reference](api.md) lists the REST endpoints its examples call.

<!-- example-env: MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY=/tmp -->

**Record & replay** means proxying live HTTP(S) traffic through mock-server once, capturing the real requests and the
responses the upstream returned, then serving those captured responses back as mock expectations — so the same
interactions can be replayed on demand with the real dependency switched off.

This turns a one-off recording into a reusable, deterministic test fixture. Unlike re-recording against the live service
on every run, a replayed recording is fast, offline, repeatable, and immune to upstream outages, rate limits, or
drifting data — which is exactly what you want for CI and for reproducing a specific scenario. The steps below cover
recording the traffic and retrieving it as expectations ready to replay.

## Analysing behaviour

To analyse the requests that a system makes the proxy can be used to record all requests and their corresponding
responses.

All requests and responses can be retrieved as expectations (called recorded expectations) in Java code or JSON. This
allows an easy way to replay a recording from the proxy.

Unlike conventional record-replay approaches typically provided by other proxies, mock-server allows easy editing of the
recorded requests because the recording is provided as Java code or JSON. This ensures that if minor changes are made to
an API the recording can easily be modified and no re-recording required avoiding the need to update test assertions.

Recorded expectations never require the headers that only describe how the recording client connected: `Content-Length`,
`Connection` (and any header it names), `Keep-Alive`, `TE`, `Trailer`, `Transfer-Encoding`, `Upgrade` and every
`Proxy-*` header such as the `Proxy-Connection` that `curl -x` sends. They are left out of every recorded expectation
(retrieved in any format, promoted to mocks, written to a cassette or persisted to a file), so a recording replays for a
different client, not only for the client that made it. The `Host` header is kept, so recordings of two upstreams that
share a path stay distinct; promoting a recording to active mocks (from the dashboard, the promote endpoint or the
`promote_recordings` and `create_expectations_from_recorded_traffic` MCP tools) drops it as well, so an application that
calls mock-server directly matches the promoted mock. The recorded requests themselves still show every header.

## One-command record and replay

The fastest way to record from a real upstream is a single retrieve call with the optional **forwardUnmatchedTo**
parameter. It arms record-and-forward in one step — any request that does not match an existing expectation is forwarded
to the upstream and recorded — so you no longer need to separately configure `proxyRemoteHost` / `proxyRemotePort` and
`attemptToProxyIfNoMatchingExpectation` before you start:

```bash
# 1. point mock-server at the upstream (this call arms recording for the session)
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java&forwardUnmatchedTo=https://api.example.com"

# 2. run your application / tests against http://localhost:1080 so real traffic is recorded

# 3. retrieve the recording as ready-to-use code (or JSON) — in any supported format
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java"
```

The **forwardUnmatchedTo** value accepts a bare host (`api.example.com`), a host and port (`api.example.com:9090`), or a
full URL (`http://api.example.com:9090` / `https://api.example.com`, which default to port 80/443). The upstream host is
validated against the same private-network / cloud-metadata [SSRF protection](configuration.md) as the normal forward
and replay paths before any connection is made — a blocked upstream returns **403** and a malformed value returns
**400**, in both cases leaving the configuration untouched. Because it changes where unmatched requests are forwarded, a
retrieve with this parameter needs a role that may change expectations when [control-plane
authorization](configuration.md) is on.

Recording is traffic-driven: the first call only arms recording, it does not generate any traffic itself. Combine with
the `deduplicateRecordedExpectations` property to collapse structurally-identical calls (e.g. `/users/1` and `/users/2`)
into a single templatized `/users/{id}` expectation in the retrieved output.

By default only id-like *path segments* are templatized. Enable the `templatizeRecordedValues` property (in addition to
`deduplicateRecordedExpectations`) to also generalize volatile-looking **query parameter**, **header** and **JSON body**
values — UUIDs, long ids, ISO-8601 / epoch-millis timestamps, JWTs and long opaque tokens — into regex matchers, so the
recorded expectation matches future requests instead of being pinned to one captured value. It is conservative: stable
values (short strings, words, booleans, small numbers such as a page size or status code) are kept verbatim. Both
properties are off by default, so recorded output is unchanged unless you opt in.

## Consolidate a recording into reusable mocks

Without any options, a recording is a verbatim one-to-one dump: recording 50 hits to `GET /users/123` gives you 50
identical single-use expectations. Add **consolidate=true** to the retrieve call to collapse a recording into a compact,
reusable mock set in one step — without having to set any server property first:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&consolidate=true"
```

With `consolidate=true` mock-server groups recorded calls by request shape and, for each shape, returns a **single
unlimited-use expectation** (so it keeps matching instead of expiring after one call). Calls that differ only in an id
path segment (`/users/123`, `/users/456`) collapse into one `/users/{id}` expectation; volatile request headers
(`Authorization`, `User-Agent`, tracing headers, …) are dropped from the matcher; and when the same request returned
*different* responses over time, those responses are attached as a **sequence** (the first call gets the first response,
the next call the second, and so on). Add **parameterize=true** as well to also generalize volatile query-parameter,
header and JSON-body values (UUIDs, timestamps, tokens) into matchers.

Recording with no query parameter is unchanged, so existing scripts keep working.

## Shape a recording: response sequences, headers and body files

Three more options on the same retrieve call control what a recording turns into. Each is off unless you add it, and
each only changes the expectations returned; the recorded traffic itself is not changed.

- **repeatsAsScenarios=true** — when the same request was recorded several times with *different* responses (for example
  a job status that goes `pending`, `running`, `done`), you get one expectation that replays those responses in the
  order they were recorded, then keeps returning the last one. Two recordings count as the same request only when
  everything the expectation would match on is the same, every header included, so calls to different hosts, from
  different users (`Authorization`) or asking for different formats (`Accept`) stay separate expectations. If your
  client sends a header that changes on every call, such as `traceparent` or `x-request-id`, add `captureHeaders` to say
  which headers matter. A request that got the same response every time is left as it was; response headers that change
  on every call, such as `Date`, are ignored when comparing responses.
- **captureHeaders=X-Tenant,Accept** — keeps only the request headers you name (the case of the names does not matter)
  in each recorded expectation, so it matches on the headers that matter rather than every header the client happened to
  send. An empty value (`captureHeaders=`) keeps no headers. Without it every recorded header is kept, except connection
  headers such as `Connection`. When you combine it with `repeatsAsScenarios`, only the headers you name are used to
  tell requests apart.
- **extractBodiesLargerThan=1024** — writes each recorded response body larger than this many bytes to a file and
  returns a file body ([Creating expectations](creating-expectations.md)) that points at it, so a recording with large payloads stays small and
  readable. Files are written only to the directory set by the [`recordedBodyFilesDirectory`](configuration.md)
  configuration property; the retrieve call cannot choose the directory, and it is rejected with a 400 when the property
  is not set. Each file is named after a hash of its contents (for example `3f2a…9c.json`), so the same body is stored
  once, and an existing file with that name is reused or replaced. Files are readable only by the user mock-server runs
  as, and MockServer never deletes them, not even on reset, so clear the directory yourself when you no longer need
  them. One retrieve writes at most 1,000 files and 256 MB, and stops starting new files after `maxFutureTimeout` (90
  seconds by default); bodies beyond that stay in the expectations. Because it writes files, a retrieve with this option
  needs a role that may change expectations when [control-plane authorization](configuration.md) is on.

Every client library takes the same options when retrieving recorded expectations:

### Retrieve recorded expectations as response sequences, with chosen headers and large bodies in files

<!-- tabs -->

**Java**

```java
Expectation[] recorded = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request().withPath("/jobs/.*"),
        recordedExpectationsOptions()
            .withRepeatsAsScenarios(true)
            .withCaptureHeaders("X-Tenant")
            .withExtractBodiesLargerThan(1024L)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

mockServerClient("localhost", 1080)
    .retrieveRecordedExpectations("/jobs/.*", {
        repeatsAsScenarios: true,
        captureHeaders: ["X-Tenant"],
        extractBodiesLargerThan: 1024
    })
    .then(function (recorded) {
        console.log(JSON.stringify(recorded, null, "  "));
    });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, RecordedExpectationsOptions

client = MockServerClient("localhost", 1080)
recorded = client.retrieve_recorded_expectations(
    HttpRequest.request("/jobs/.*"),
    options=RecordedExpectationsOptions()
    .with_repeats_as_scenarios()
    .with_capture_headers("X-Tenant")
    .with_extract_bodies_larger_than(1024),
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
recorded = client.retrieve_recorded_expectations(
  request: MockServer::HttpRequest.new(path: '/jobs/.*'),
  options: MockServer::RecordedExpectationsOptions.new
                                                  .with_repeats_as_scenarios
                                                  .with_capture_headers('X-Tenant')
                                                  .with_extract_bodies_larger_than(1024)
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
recorded, err := client.RetrieveRecordedExpectationsWithOptions(
    mockserver.Request().Path("/jobs/.*"),
    mockserver.NewRecordedExpectationsOptions().
        WithRepeatsAsScenarios(true).
        WithCaptureHeaders("X-Tenant").
        WithExtractBodiesLargerThan(1024),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
var recorded = client.RetrieveRecordedExpectations(
    HttpRequest.Request().WithPath("/jobs/.*").Build(),
    RecordedExpectationsOptions.Options()
        .WithRepeatsAsScenarios()
        .WithCaptureHeaders("X-Tenant")
        .WithExtractBodiesLargerThan(1024));
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, RecordedExpectationsOptions};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let recorded = client
    .retrieve_recorded_expectations_with_options(
        Some(&HttpRequest::new().path("/jobs/.*")),
        &RecordedExpectationsOptions::new()
            .repeats_as_scenarios(true)
            .capture_headers(["X-Tenant"])
            .extract_bodies_larger_than(1024),
    )
    .unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\RecordedExpectationsOptions;

$client = new MockServerClient('localhost', 1080);
$recorded = $client->retrieveRecordedExpectationsWithOptions(
    HttpRequest::request()->path('/jobs/.*'),
    RecordedExpectationsOptions::recordedExpectationsOptions()
        ->withRepeatsAsScenarios()
        ->withCaptureHeaders('X-Tenant')
        ->withExtractBodiesLargerThan(1024),
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&repeatsAsScenarios=true&captureHeaders=X-Tenant&extractBodiesLargerThan=1024" -d '{
    "path": "/jobs/.*"
}'
```

<!-- /tabs -->

These options work together with `consolidate`, `parameterize` and the recording configuration properties. A request
turned into a response sequence by `repeatsAsScenarios` is kept as that sequence and is not merged again by
`consolidate`.

**Extracted bodies are written exactly as recorded, secrets included.** `redactSecretsInRecordedExpectations` masks
headers, cookies and query parameters only; it does not redact response bodies, so a recorded token response or personal
data lands in the file as it was sent. Use a private directory, treat it as sensitive, and do not commit or share its
files without reviewing them. Files are readable only by the user mock-server runs as, so a mock-server replaying them
under a different user (for example in another container) needs them made readable first.

## Promote a recording to active mocks

To turn a recording directly into **active mocks** on the running server — consolidated, parameterized, secret-redacted
and ready to serve — call the promote endpoint after recording:

```bash
# promote all recorded traffic to active mocks
curl -v -X PUT "http://localhost:1080/mockserver/recordings/promote"

# or promote only traffic matching a request filter (JSON body)
curl -v -X PUT "http://localhost:1080/mockserver/recordings/promote" \
  -d '{ "path": "/users/.*" }'
```

The promote endpoint retrieves the matching recorded traffic, redacts credentials (on by default), consolidates and
parameterizes it (both on by default — add `?consolidate=false` or `?parameterize=false` to turn either off), then
**activates** the resulting unlimited-use expectations and returns them as JSON with a **201 Created** status. After
that you can switch the real dependency off and serve the recording back with no further configuration.

## Export recorded expectations as client code

Recorded (and active) expectations can be exported as ready-to-paste client code so you can drop a recording straight
into a test. Use the retrieve API with **type=RECORDED_EXPECTATIONS** (or **type=ACTIVE_EXPECTATIONS**) and a code
**format**:

- **format=java** — MockServer Java client builder DSL
- **format=javascript** — Node.js client calls (`mockServerClient(...).mockAnyResponse(…)`)
- **format=python** — Python client calls (`client.upsert(Expectation.from_dict(…))`)
- **format=go** — Go client calls (`client.Upsert(…)`)
- **format=csharp** — C# client calls (`client.Upsert(…)`)
- **format=ruby** — Ruby client calls (`client.upsert(…)`)
- **format=rust** — Rust client calls (`client.upsert(…)`)
- **format=php** — PHP client calls (`$client->upsertExpectation(…)`)
- **format=json** — round-trippable MockServer JSON (the format every client and this server read)

One client call is generated per expectation. For example, to export the recorded expectations as JavaScript:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=javascript"
```

or as Python:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=python"
```

or as Go, C#, Ruby, Rust or PHP — e.g. Go:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=go"
```

Every language's output embeds the expectation's JSON inside a real client call, so it is correct for the published
client packages (`mockserver-client` for Node.js, `mockserver` for Python, `mockserver-client-go` for Go,
`MockServer.Client` for C#, the `mockserver-client` gem for Ruby, the `mockserver-client` crate for Rust, and
`mock-server/mockserver-client` for PHP) and round-trips back into mock-server. In the dashboard, all of these formats
are available under **Library → Export**, each with a **Copy as code** button; the same Export tab can also generate
**verification code** from the recorded requests in Java, JavaScript, Python, Go, C#, Ruby and Rust.

## HAR export

Recorded requests and responses can be exported as a [HAR (HTTP Archive)
1.2](http://www.softwareishard.com/blog/har-12-spec/) file, which is a standard format supported by browser DevTools and
other HTTP analysis tools.

To export as HAR, use the retrieve API with **type=REQUEST_RESPONSES** and **format=HAR**:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR"
```

## Automatic persistence of recorded expectations

By default, recorded proxy traffic is only held in memory and lost when mock-server restarts. To automatically persist
recorded expectations to a JSON file, configure the following properties:

- **persistRecordedExpectations** - set to `true` to enable automatic persistence of recorded expectations
- **persistedRecordedExpectationsPath** - file path for saving the recorded expectations (default:
  `persistedRecordedExpectations.json`)

The file is updated whenever a new request is forwarded through the proxy. The saved file can be loaded back into
mock-server using the **initializationJsonPath** property to replay the recorded traffic.

## Retrieving recorded expectations

All proxied requests including those proxied using [forward actions](getting-started.md) are recorded containing the
request received and response returned.

It is possible to retrieve the recorded requests and responses as expectations so that they can be easily used as
expectations to simulate a system.

Expectations are returned in the order they have been recorded. The expectations returned can be filtereded using a
[request matcher](getting-started.md).

### Retrieve all recorded expectations

<!-- tabs -->

**Java**

```java
Expectation[] recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveRecordedExpectations({})
    .then(
        function (recordedExpectations) {
            console.log(JSON.stringify(recordedExpectations));
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
recorded_expectations = client.retrieve_recorded_expectations()
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
recorded_expectations = client.retrieve_recorded_expectations
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
recordedExpectations, err := client.RetrieveRecordedExpectations(nil)
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var recordedExpectations = client.RetrieveRecordedExpectations();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let recorded_expectations = client.retrieve_recorded_expectations(None).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$recordedExpectations = $client->retrieveRecordedExpectations();
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS"
```

<!-- /tabs -->

### Retrieve recorded expectations using request matcher

<!-- tabs -->

**Java**

```java
Expectation[] recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveRecordedExpectations({
    "path": "/some/path",
    "method": "POST"
}).then(
    function (recordedExpectations) {
        console.log(JSON.stringify(recordedExpectations));
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
recorded_expectations = client.retrieve_recorded_expectations(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
recorded_expectations = client.retrieve_recorded_expectations(
    request: MockServer::HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
recordedExpectations, err := client.RetrieveRecordedExpectations(
    mockserver.Request().Path("/some/path").Method("POST"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
var recordedExpectations = client.RetrieveRecordedExpectations(
    HttpRequest.Request().WithPath("/some/path").WithMethod("POST")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let filter = HttpRequest::new().path("/some/path").method("POST");
let recorded_expectations = client.retrieve_recorded_expectations(Some(&filter)).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$recordedExpectations = $client->retrieveRecordedExpectations(
    HttpRequest::request()->path('/some/path')->method('POST')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

### Retrieve recorded expectations as Java

<!-- tabs -->

**Java**

```java
String recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.JAVA
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JAVA" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

### Retrieve recorded expectations as JavaScript

<!-- tabs -->

**Java**

```java
String recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.JAVASCRIPT
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JAVASCRIPT" -d '{
    "path": "/some/path"
}'
```

Returns copy-paste-ready code for the Node.js (`mockserver-client`) client, embedding each expectation's JSON in a
`mockAnyResponse(...)` call. Also available for `type=ACTIVE_EXPECTATIONS`.

<!-- /tabs -->

### Retrieve recorded expectations as Python

<!-- tabs -->

**Java**

```java
String recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.PYTHON
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=PYTHON" -d '{
    "path": "/some/path"
}'
```

Returns copy-paste-ready code for the Python (`mockserver`) client, embedding each expectation's JSON in a
`client.upsert(...)` call. Also available for `type=ACTIVE_EXPECTATIONS`.

<!-- /tabs -->

### Retrieve recorded expectations as Go

<!-- tabs -->

**Java**

```java
String recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.GO
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=GO" -d '{
    "path": "/some/path"
}'
```

Returns copy-paste-ready code for the Go (`mockserver-client-go`) client, embedding each expectation's JSON in a
`client.Upsert(...)` call. Also available for `type=ACTIVE_EXPECTATIONS`.

<!-- /tabs -->

### Retrieve recorded expectations as C#

<!-- tabs -->

**Java**

```java
String recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.CSHARP
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=CSHARP" -d '{
    "path": "/some/path"
}'
```

Returns copy-paste-ready code for the C# (`MockServer.Client`) client, embedding each expectation's JSON in a
`client.Upsert(...)` call. Also available for `type=ACTIVE_EXPECTATIONS`.

<!-- /tabs -->

### Retrieve recorded expectations as Ruby

<!-- tabs -->

**Java**

```java
String recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.RUBY
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=RUBY" -d '{
    "path": "/some/path"
}'
```

Returns copy-paste-ready code for the Ruby (`mockserver-client`) client, embedding each expectation's JSON in a
`client.upsert(...)` call. Also available for `type=ACTIVE_EXPECTATIONS`.

<!-- /tabs -->

### Retrieve recorded expectations as Rust

<!-- tabs -->

**Java**

```java
String recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.RUST
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=RUST" -d '{
    "path": "/some/path"
}'
```

Returns copy-paste-ready code for the Rust (`mockserver-client`) crate, embedding each expectation's JSON in a
`client.upsert(...)` call. Also available for `type=ACTIVE_EXPECTATIONS`.

<!-- /tabs -->

### Retrieve recorded expectations as PHP

<!-- tabs -->

**Java**

```java
String recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.PHP
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=PHP" -d '{
    "path": "/some/path"
}'
```

Returns copy-paste-ready code for the PHP (`mock-server/mockserver-client`) client, embedding each expectation's JSON in
a `$client->upsertExpectation(...)` call. Also available for `type=ACTIVE_EXPECTATIONS`.

<!-- /tabs -->

### Retrieve recorded expectations as JSON

<!-- tabs -->

**Java**

```java
String recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.JSON
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveRecordedExpectations({
    "path": "/some/path",
    "method": "POST"
}).then(
    function (recordedExpectations) {
        console.log(JSON.stringify(recordedExpectations));
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
# retrieve returns JSON by default
recorded_expectations = client.retrieve_recorded_expectations(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
# retrieve returns JSON by default
recorded_expectations = client.retrieve_recorded_expectations(
    request: MockServer::HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
// RetrieveRecordedExpectations returns JSON-parsed expectations
recordedExpectations, err := client.RetrieveRecordedExpectations(
    mockserver.Request().Path("/some/path").Method("POST"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
// RetrieveRecordedExpectations returns JSON-parsed expectations
var recordedExpectations = client.RetrieveRecordedExpectations(
    HttpRequest.Request().WithPath("/some/path").WithMethod("POST")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let filter = HttpRequest::new().path("/some/path").method("POST");
// retrieve_recorded_expectations returns JSON-parsed expectations
let recorded_expectations = client.retrieve_recorded_expectations(Some(&filter)).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
// retrieveRecordedExpectations returns JSON-parsed expectations
$recordedExpectations = $client->retrieveRecordedExpectations(
    HttpRequest::request()->path('/some/path')->method('POST')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

## Retrieving recorded requests

All requests mock-server receives are recorded, including both proxied requests and requests that have matched an
expectation.

It is possible to retrieve the recorded requests, as shown below in the code examples.

Requests are returned in the order they have been recorded. Which requests are returned can be filtered using a [request
matcher](getting-started.md).

### Retrieve all recorded requests

<!-- tabs -->

**Java**

```java
HttpRequest[] recordedRequests = new MockServerClient("localhost", 1080)
    .retrieveRecordedRequests(
        request()
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveRecordedRequests({})
    .then(
        function (recordedRequests) {
            console.log(JSON.stringify(recordedRequests));
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
recorded_requests = client.retrieve_recorded_requests()
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
recorded_requests = client.retrieve_recorded_requests
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
recordedRequests, err := client.RetrieveRecordedRequests(nil)
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var recordedRequests = client.RetrieveRecordedRequests();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let recorded_requests = client.retrieve_recorded_requests(None).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$recordedRequests = $client->retrieveRecordedRequests();
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS"
```

<!-- /tabs -->

### Retrieve recorded requests using request matcher

<!-- tabs -->

**Java**

```java
HttpRequest[] recordedRequests = new MockServerClient("localhost", 1080)
    .retrieveRecordedRequests(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveRecordedRequests({
    "path": "/some/path",
    "method": "POST"
}).then(
    function (recordedRequests) {
        console.log(JSON.stringify(recordedRequests));
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
recorded_requests = client.retrieve_recorded_requests(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
recorded_requests = client.retrieve_recorded_requests(
    request: MockServer::HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
recordedRequests, err := client.RetrieveRecordedRequests(
    mockserver.Request().Path("/some/path").Method("POST"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
var recordedRequests = client.RetrieveRecordedRequests(
    HttpRequest.Request().WithPath("/some/path").WithMethod("POST")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let filter = HttpRequest::new().path("/some/path").method("POST");
let recorded_requests = client.retrieve_recorded_requests(Some(&filter)).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$recordedRequests = $client->retrieveRecordedRequests(
    HttpRequest::request()->path('/some/path')->method('POST')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

### Retrieve recorded requests as Java

<!-- tabs -->

**Java**

```java
String recordedRequests = new MockServerClient("localhost", 1080)
    .retrieveRecordedRequests(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.JAVA
    );
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS&format=JAVA" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

### Retrieve recorded requests as JSON

<!-- tabs -->

**Java**

```java
String recordedRequests = new MockServerClient("localhost", 1080)
    .retrieveRecordedRequests(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.JSON
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveRecordedRequests({
    "path": "/some/path",
    "method": "POST"
}).then(
    function (recordedRequests) {
        console.log(JSON.stringify(recordedRequests));
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
# retrieve returns JSON by default
recorded_requests = client.retrieve_recorded_requests(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
# retrieve returns JSON by default
recorded_requests = client.retrieve_recorded_requests(
    request: MockServer::HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
// RetrieveRecordedRequests returns JSON-parsed requests
recordedRequests, err := client.RetrieveRecordedRequests(
    mockserver.Request().Path("/some/path").Method("POST"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
// RetrieveRecordedRequests returns JSON-parsed requests
var recordedRequests = client.RetrieveRecordedRequests(
    HttpRequest.Request().WithPath("/some/path").WithMethod("POST")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let filter = HttpRequest::new().path("/some/path").method("POST");
// retrieve_recorded_requests returns JSON-parsed requests
let recorded_requests = client.retrieve_recorded_requests(Some(&filter)).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
// retrieveRecordedRequests returns JSON-parsed requests
$recordedRequests = $client->retrieveRecordedRequests(
    HttpRequest::request()->path('/some/path')->method('POST')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS&format=JSON" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

## Retrieving recorded requests and responses

All requests mock-server receives are recorded, including both proxied requests and requests that have matched an
expectation.

It is possible to retrieve the recorded requests and their responses, as shown below in the code examples.

Requests and responses are returned in the order they have been recorded. Which requests are returned can be filtered
using a [request matcher](getting-started.md).

### Retrieve all recorded requests and responses

<!-- tabs -->

**Java**

```java
HttpRequestAndHttpResponse[] httpRequestAndHttpResponse = new MockServerClient("localhost", 1080)
    .retrieveRecordedRequestsAndResponses(
        request()
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveRecordedRequestsAndResponses({})
    .then(
        function (recordedRequestsAndResponses) {
            console.log(JSON.stringify(recordedRequestsAndResponses));
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
recorded = client.retrieve_recorded_requests_and_responses()
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
recorded = client.retrieve_recorded_requests_and_responses
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
// use the raw Retrieve method for request/response pairs
data, err := client.Retrieve(nil, mockserver.RetrieveRequestResponses, mockserver.FormatJSON)
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var recorded = client.RetrieveRecordedRequests();
// note: .NET client retrieves requests; for full request/response pairs use the REST API
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let recorded = client.retrieve_request_responses(None).unwrap();
```

**PHP**

```php
// no built-in request/response pair retrieve method; use curl
$ch = curl_init('http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
$recorded = json_decode(curl_exec($ch), true);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES"
```

<!-- /tabs -->

### Retrieve recorded requests and responses using request matcher

<!-- tabs -->

**Java**

```java
HttpRequestAndHttpResponse[] httpRequestAndHttpResponse = new MockServerClient("localhost", 1080)
    .retrieveRecordedRequestsAndResponses(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveRecordedRequestsAndResponses({
    "path": "/some/path",
    "method": "POST"
}).then(
    function (recordedRequestsAndResponses) {
        console.log(JSON.stringify(recordedRequestsAndResponses));
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
recorded = client.retrieve_recorded_requests_and_responses(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
recorded = client.retrieve_recorded_requests_and_responses(
    request: MockServer::HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
data, err := client.Retrieve(
    mockserver.Request().Path("/some/path").Method("POST"),
    mockserver.RetrieveRequestResponses,
    mockserver.FormatJSON,
)
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""path"": ""/some/path"",
    ""method"": ""POST""
}";
var response = await httpClient.PutAsync(
    "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES",
    new StringContent(json, Encoding.UTF8, "application/json")
);
var recorded = await response.Content.ReadAsStringAsync();
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let filter = HttpRequest::new().path("/some/path").method("POST");
let recorded = client.retrieve_request_responses(Some(&filter)).unwrap();
```

**PHP**

{% raw %}

```php
// no built-in request/response pair retrieve method; use curl
$ch = curl_init('http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode(['path' => '/some/path', 'method' => 'POST']),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
$recorded = json_decode(curl_exec($ch), true);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

### Retrieve all recorded requests and responses as HAR

<!-- tabs -->

**Java**

```java
String har = new MockServerClient("localhost", 1080)
    .retrieveRecordedRequestsAndResponses(
        request(),
        Format.HAR
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveRecordedRequestsAndResponsesAsHar({})
    .then(
        function (har) {
            console.log(JSON.stringify(har));
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
import requests

# no built-in HAR retrieve method; use the REST API directly
response = requests.put(
    "http://localhost:1080/mockserver/retrieve",
    params={"type": "REQUEST_RESPONSES", "format": "HAR"}
)
har = response.json()
```

**Ruby**

```ruby
require 'net/http'
require 'json'

# no built-in HAR retrieve method; use the REST API directly
uri = URI("http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR")
response = Net::HTTP.start(uri.host, uri.port) do |http|
    http.put(uri, '')
end
har = JSON.parse(response.body)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
// use raw Retrieve with empty format to get HAR via query params
data, err := client.Retrieve(nil, "request_responses", "har")
```

**.NET**

```csharp
using System.Net.Http;

// no built-in HAR retrieve method; use the REST API directly
using var httpClient = new HttpClient();
var response = await httpClient.PutAsync(
    "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR",
    new StringContent("", System.Text.Encoding.UTF8, "application/json")
);
var har = await response.Content.ReadAsStringAsync();
```

**Rust**

```rust
use reqwest::blocking::Client;

// no built-in HAR retrieve method; use the REST API directly
let client = Client::new();
let response = client.put("http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR")
    .header("Content-Type", "application/json")
    .body("")
    .send()
    .unwrap();
let har = response.text().unwrap();
```

**PHP**

```php
// no built-in HAR retrieve method; use curl
$ch = curl_init('http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
$har = json_decode(curl_exec($ch), true);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR"
```

<!-- /tabs -->

### Retrieve recorded requests and responses as HAR using request matcher

<!-- tabs -->

**Java**

```java
String har = new MockServerClient("localhost", 1080)
    .retrieveRecordedRequestsAndResponses(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.HAR
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveRecordedRequestsAndResponsesAsHar({
    "path": "/some/path",
    "method": "POST"
}).then(
    function (har) {
        console.log(JSON.stringify(har));
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
import requests

# no built-in HAR retrieve method; use the REST API directly
response = requests.put(
    "http://localhost:1080/mockserver/retrieve",
    params={"type": "REQUEST_RESPONSES", "format": "HAR"},
    json={"path": "/some/path", "method": "POST"}
)
har = response.json()
```

**Ruby**

```ruby
require 'net/http'
require 'json'

# no built-in HAR retrieve method; use the REST API directly
uri = URI("http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR")
response = Net::HTTP.start(uri.host, uri.port) do |http|
    req = Net::HTTP::Put.new(uri)
    req['Content-Type'] = 'application/json'
    req.body = JSON.generate({ path: '/some/path', method: 'POST' })
    http.request(req)
end
har = JSON.parse(response.body)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
data, err := client.Retrieve(
    mockserver.Request().Path("/some/path").Method("POST"),
    "request_responses",
    "har",
)
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// no built-in HAR retrieve method; use the REST API directly
using var httpClient = new HttpClient();
var json = @"{
    ""path"": ""/some/path"",
    ""method"": ""POST""
}";
var response = await httpClient.PutAsync(
    "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR",
    new StringContent(json, Encoding.UTF8, "application/json")
);
var har = await response.Content.ReadAsStringAsync();
```

**Rust**

```rust
use reqwest::blocking::Client;

// no built-in HAR retrieve method; use the REST API directly
let client = Client::new();
let response = client.put("http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR")
    .header("Content-Type", "application/json")
    .body(r#"{"path": "/some/path", "method": "POST"}"#.to_string())
    .send()
    .unwrap();
let har = response.text().unwrap();
```

**PHP**

{% raw %}

```php
// no built-in HAR retrieve method; use curl
$ch = curl_init('http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode(['path' => '/some/path', 'method' => 'POST']),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
$har = json_decode(curl_exec($ch), true);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

---

*Derived from MockServer's documentation, [Record & Replay](https://www.mock-server.com/proxy/record_and_replay.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
