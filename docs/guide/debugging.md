# Logging and debugging

**If your expectations are not matching requests,** see the [Troubleshooting matching](troubleshooting-matching.md)
guide for a step-by-step
debugging checklist and common pitfalls.

**For any other symptom** — a 502 from forwarding, a failed TLS handshake, an empty dashboard, an unexpected
verification failure, and more — see [Troubleshooting](troubleshooting.md) for the
exact endpoint, log line or config property that tells the causes apart.

mock-server supports the following features to simplify debugging

- A UI ([Dashboard](dashboard.md)) to easily view logs, active expectations, received requests and proxied
  requests
- Retrieve the following items:

  - **[active expectations](#retrieving-active-expectations)**
  - **[recorded expectations](#retrieving-recorded-expectations)**
  - **[recorded requests](#retrieving-recorded-requests)**
  - **[recorded requests and responses](#retrieve-recorded-requests-and-responses)**
  - **[logs](#retrieving-recorded-logs)**
  - **[metrics](#retrieving-metrics)**
- Configurable [log level](#logging)
- A debug mismatch endpoint ([Troubleshooting matching](troubleshooting-matching.md)) to programmatically
  analyze why requests don't match expectations
- Clear and simple log messages for all actions
- JSON Schema validation of all requests to the REST API, with clear failure messages
- Clear failure messages when verifying requests (that support "show difference" in IntelliJ)

## Retrieval methods quick reference

Most retrieval endpoints use `PUT /mockserver/retrieve` with a `type` query parameter; metrics and configuration are
separate `GET` endpoints (see table). Java client methods take an optional request matcher (pass `null` to retrieve
everything). Click the row to jump to full code examples.

Instead of a request matcher you can send an **expectation id** — the body `{"id": "..."}`, or the `...ById` client
methods — just as you can when [clearing](clearing-and-resetting.md) or
verifying ([Verification](verification.md)). For `ACTIVE_EXPECTATIONS` that returns only the expectation with that
id; for the other types it returns the entries matching that expectation's request. An id that does not exist is
rejected with `400 No expectation found with id ...`.

A retrieve builds its whole response in memory, and the response is much larger than the request and response bodies it
reports: a body is written several times in each log entry, and bytes that are not printable text take six characters
each. To retrieve less, send a request matcher that matches fewer requests, [clear](clearing-and-resetting.md) the log,
or keep less in it with [`maxLogEntries`](configuration.md#maximum-log-entries-to-hold-in-memory),
[`maxEventLogSizeInBytes`](configuration.md#maximum-event-log-size-in-bytes) or
[`maxLoggedBodyBytes`](configuration.md#maximum-logged-body-bytes-per-entry).

> [!WARNING]
> **Differs from MockServer.** MockServer answers `500` with a message starting `the retrieve response is too large to
> build in memory` when the response does not fit in its JVM heap (with a 1 GB heap, a log holding a few tens of
> megabytes of binary bodies can be enough). This server has no heap of its own to run out of: it builds the response
> in the memory the process may use, so a container's memory limit is what a very large retrieve can reach. See
> [`docs/divergences.md`](../divergences.md) ("A retrieve whose response does not fit in memory").

| What you retrieve | REST path | Java client method | Returns |
| --- | --- | --- | --- |
| [Active expectations](#retrieving-active-expectations) | `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` | `retrieveActiveExpectations()` | Expectation array |
| [Recorded expectations](#retrieving-recorded-expectations) | `PUT /mockserver/retrieve?type=RECORDED_EXPECTATIONS` | `retrieveRecordedExpectations()` | Expectation array |
| [Recorded requests](#retrieving-recorded-requests) | `PUT /mockserver/retrieve?type=REQUESTS` | `retrieveRecordedRequests()` | HttpRequest array |
| [Recorded requests & responses](#retrieve-recorded-requests-and-responses) | `PUT /mockserver/retrieve?type=REQUEST_RESPONSES` | `retrieveRecordedRequestsAndResponses()` | LogEventRequestAndResponse array |
| [Logs](#retrieving-recorded-logs) | `PUT /mockserver/retrieve?type=LOGS` | `retrieveLogMessagesArray()` | String array |
| [Metrics](#retrieving-metrics) | `GET /mockserver/metrics` | `retrieveMetrics()` (JSON counter snapshot via `PUT /mockserver/retrieve?type=METRICS`; the Prometheus text endpoint itself has no client accessor) | Prometheus text format |
| [Configuration](#retrieving-and-updating-configuration) | `GET /mockserver/configuration` | `retrieveConfiguration()` | JSON |

> [!TIP]
> **The simplest way to debug the server is to use the UI ([Dashboard](dashboard.md)) to view logs, requests and expectations.**

## Retrieving active expectations

It is possible to retrieve the active expectations, as show below in the code examples.

Expectations are returned in the order they are matched: highest priority first, then in the order they were added. The
expectations returned can be filtered using a [request
matcher](creating-expectations.md#request-matchers), or narrowed to a single expectation using its
**expectation id**.

You can also narrow the result with these query parameters on `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS`. An
expectation is returned only if it matches all of the filters you give:

- `metadataKey`, optionally with `metadataValue`, or `metadataJsonPath`: only expectations whose
  [metadata](creating-expectations.md#metadata) matches. A text value is compared as text; any other
  value as JSON.
- `unmatched=true`: only expectations that have never matched a request since they were created or last changed. This is
  a quick way to find mocks your tests no longer use. Each server keeps its own count.
- `offset` and `limit`: return one page of the result. Expectations are listed highest priority first, then oldest
  first, so the pages stay stable while the expectations do not change. `offset` and `limit` also work for
  `type=RECORDED_EXPECTATIONS`, which lists in the order requests were received.

### Retrieve active expectations by metadata, unused expectations, or one page

<!-- tabs -->

**Java**

```java
MockServerClient client = new MockServerClient("localhost", 1080);

// by metadata
Expectation[] owned = client.retrieveActiveExpectationsByMetadata("owner", "team-checkout");
Expectation[] smoke = client.retrieveActiveExpectations(
    null,
    ExpectationFilter.expectationFilter().withMetadataJsonPath("$.tags[?(@ == 'smoke')]")
);

// expectations that have never matched a request
Expectation[] unused = client.retrieveUnmatchedExpectations();

// the second page of 50 active expectations, and of recorded expectations
Expectation[] page = client.retrieveActiveExpectations(null, ExpectationFilter.expectationFilter().withOffset(50).withLimit(50));
Expectation[] recorded = client.retrieveRecordedExpectations(null, 50, 50);
```

**JavaScript**

```javascript
var client = require('mockserver-client').mockServerClient("localhost", 1080);

client.retrieveActiveExpectationsByMetadata("owner", "team-checkout").then(console.log);
client.retrieveUnmatchedExpectations().then(console.log);
client.retrieveActiveExpectations({}, {offset: 50, limit: 50}).then(console.log);
client.retrieveRecordedExpectations({}, 50, 50).then(console.log);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import ExpectationFilter

client = MockServerClient("localhost", 1080)
owned = client.retrieve_active_expectations_by_metadata("owner", "team-checkout")
unused = client.retrieve_unmatched_expectations()
page = client.retrieve_active_expectations(None, ExpectationFilter().with_offset(50).with_limit(50))
recorded = client.retrieve_recorded_expectations(None, offset=50, limit=50)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
owned = client.retrieve_active_expectations_by_metadata('owner', 'team-checkout')
unused = client.retrieve_unmatched_expectations
page = client.retrieve_active_expectations(filter: MockServer::ExpectationFilter.new.with_offset(50).with_limit(50))
recorded = client.retrieve_recorded_expectations(offset: 50, limit: 50)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
owned, err := client.RetrieveActiveExpectationsByMetadata("owner", "team-checkout")
unused, err := client.RetrieveUnmatchedExpectations()
page, err := client.RetrieveActiveExpectationsWithFilter(nil, mockserver.NewExpectationFilter().WithOffset(50).WithLimit(50))
recorded, err := client.RetrieveRecordedExpectationsPage(nil, 50, 50)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
var owned = client.RetrieveActiveExpectationsByMetadata("owner", "team-checkout");
var unused = client.RetrieveUnmatchedExpectations();
var page = client.RetrieveActiveExpectations(null, ExpectationFilter.Filter().WithOffset(50).WithLimit(50));
var recorded = client.RetrieveRecordedExpectations(null, 50, 50);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, ExpectationFilter};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let owned = client.retrieve_active_expectations_by_metadata("owner", "team-checkout").unwrap();
let unused = client.retrieve_unmatched_expectations().unwrap();
let page = client.retrieve_active_expectations_with_filter(None, &ExpectationFilter::new().offset(50).limit(50)).unwrap();
let recorded = client.retrieve_recorded_expectations_page(None, 50, 50).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\ExpectationFilter;

$client = new MockServerClient('localhost', 1080);
$owned = $client->retrieveActiveExpectationsByMetadata('owner', 'team-checkout');
$unused = $client->retrieveUnmatchedExpectations();
$page = $client->retrieveActiveExpectationsWithFilter(null, ExpectationFilter::expectationFilter()->withOffset(50)->withLimit(50));
$recorded = $client->retrieveRecordedExpectationsPage(null, 50, 50);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&metadataKey=owner&metadataValue=team-checkout"

curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&unmatched=true"

curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&offset=50&limit=50"

curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&offset=50&limit=50"
```

<!-- /tabs -->

### Retrieve all active expectations

<!-- tabs -->

**Java**

```java
Expectation[] activeExpectations = new MockServerClient("localhost", 1080)
    .retrieveActiveExpectations(
        request()
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveActiveExpectations({})
    .then(
        function (activeExpectations) {
            console.log(JSON.stringify(activeExpectations));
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
active_expectations = client.retrieve_active_expectations(
    HttpRequest.request()
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
active_expectations = client.retrieve_active_expectations
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
activeExpectations, err := client.RetrieveActiveExpectations(nil)
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var activeExpectations = client.RetrieveActiveExpectations();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let active_expectations = client.retrieve_active_expectations(None).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$activeExpectations = $client->retrieveActiveExpectations();
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"
```

<!-- /tabs -->

### Retrieve active expectations using request matcher

<!-- tabs -->

**Java**

```java
Expectation[] activeExpectations = new MockServerClient("localhost", 1080)
    .retrieveActiveExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveActiveExpectations({
    "path": "/some/path",
    "method": "POST"
}).then(
    function (activeExpectations) {
        console.log(JSON.stringify(activeExpectations));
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
active_expectations = client.retrieve_active_expectations(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
active_expectations = client.retrieve_active_expectations(
    request: MockServer::HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
activeExpectations, err := client.RetrieveActiveExpectations(
    mockserver.Request().Path("/some/path").Method("POST"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
var activeExpectations = client.RetrieveActiveExpectations(
    HttpRequest.Request().WithPath("/some/path").WithMethod("POST")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let active_expectations = client.retrieve_active_expectations(
    Some(&HttpRequest::new().path("/some/path").method("POST"))
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$activeExpectations = $client->retrieveActiveExpectations(
    HttpRequest::request()->path('/some/path')->method('POST')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

### Retrieve active expectation that matches expectation id

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559",
    "httpRequest": { "path": "/some/path" },
    "httpResponse": { "body": "some_response_body" }
}'
-->

Retrieving by **expectation id** returns only the expectation with that id. This differs from retrieving by request
matcher, which returns every expectation whose matcher matches that request — often more than one. An id that does not
exist is rejected with `400 No expectation found with id ...`.

The same expectation id can be sent when retrieving recorded requests, recorded request-responses, recorded expectations
or log messages; for those it returns the entries matching that expectation's request, exactly as verifying by
expectation id matches them.

<!-- tabs -->

**Java**

```java
Expectation[] activeExpectations = new MockServerClient("localhost", 1080)
    .retrieveActiveExpectationsById("31e4ca35-66c6-4645-afeb-6e66c4ca0559");
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveActiveExpectationsById("31e4ca35-66c6-4645-afeb-6e66c4ca0559")
    .then(
        function (activeExpectations) {
            console.log(JSON.stringify(activeExpectations));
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
active_expectations = client.retrieve_active_expectations_by_id("31e4ca35-66c6-4645-afeb-6e66c4ca0559")
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
active_expectations = client.retrieve_active_expectations_by_id('31e4ca35-66c6-4645-afeb-6e66c4ca0559')
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
activeExpectations, err := client.RetrieveActiveExpectationsByID("31e4ca35-66c6-4645-afeb-6e66c4ca0559")
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var activeExpectations = client.RetrieveActiveExpectationsById("31e4ca35-66c6-4645-afeb-6e66c4ca0559");
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let active_expectations = client
    .retrieve_active_expectations_by_id("31e4ca35-66c6-4645-afeb-6e66c4ca0559")
    .unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$activeExpectations = $client->retrieveActiveExpectationsById('31e4ca35-66c6-4645-afeb-6e66c4ca0559');
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS" -d '{
    "id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"
}'
```

<!-- /tabs -->

### Retrieve active expectations as java

<!-- tabs -->

**Java**

```java
String activeExpectations = new MockServerClient("localhost", 1080)
    .retrieveActiveExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.JAVA
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveExpectationsAsCode("java", {
    "path": "/some/path",
    "method": "POST"
}).then(
    function (activeExpectations) {
        // activeExpectations is the generated Java setup code as a String
        console.log(activeExpectations);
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
# returns the expectations rendered as Java setup code
active_expectations = client.retrieve_expectations_as_code(
    "java", HttpRequest.request(path="/some/path")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
# returns the expectations rendered as Java setup code
active_expectations = client.retrieve_expectations_as_code(
    format: 'java',
    request: MockServer::HttpRequest.new(path: '/some/path')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
// returns the expectations rendered as Java setup code
activeExpectations, err := client.RetrieveExpectationsAsCode(
    mockserver.Request().Path("/some/path"),
    mockserver.FormatJava,
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
// returns the expectations rendered as Java setup code
var activeExpectations = client.RetrieveExpectationsAsCode(
    "java",
    HttpRequest.Request().WithPath("/some/path")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, RetrieveFormat};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
// returns the expectations rendered as Java setup code
let active_expectations = client.retrieve_expectations_as_code(
    RetrieveFormat::Java,
    Some(&HttpRequest::new().path("/some/path"))
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
// returns the expectations rendered as Java setup code
$activeExpectations = $client->retrieveExpectationsAsCode(
    'java',
    HttpRequest::request()->path('/some/path')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=JAVA" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

### Retrieve active expectations as json

<!-- tabs -->

**Java**

```java
String activeExpectations = new MockServerClient("localhost", 1080)
    .retrieveActiveExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST"),
        Format.JSON
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveActiveExpectations({
    "path": "/some/path",
    "method": "POST"
}).then(
    function (activeExpectations) {
        console.log(JSON.stringify(activeExpectations));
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
# Python client always returns JSON-deserialized objects
active_expectations = client.retrieve_active_expectations(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
# Ruby client always returns parsed JSON objects
active_expectations = client.retrieve_active_expectations(
    request: MockServer::HttpRequest.new(path: '/some/path')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
// Go client always returns JSON-deserialized structs
activeExpectations, err := client.RetrieveActiveExpectations(
    mockserver.Request().Path("/some/path"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
// .NET client always returns deserialized objects
var activeExpectations = client.RetrieveActiveExpectations(
    HttpRequest.Request().WithPath("/some/path")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
// Rust client always returns deserialized structs
let active_expectations = client.retrieve_active_expectations(
    Some(&HttpRequest::new().path("/some/path"))
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
// PHP client always returns JSON-deserialized arrays
$activeExpectations = $client->retrieveActiveExpectations(
    HttpRequest::request()->path('/some/path')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=JSON" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

## Retrieving recorded expectations

All proxied requests including those proxied using a [forward
actions](creating-expectations.md#forward-action) are recorded containing the request received and response
returned.

It is possible to retrieve the recorded requests and responses as expectations so that they can be easily used as
expectations to simulation a system.

Expectations are returned in the order they have been recorded. The expectations are returned can be filter using a
[request matcher](getting-started.md#request-matchers-and-actions).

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

### Retrieve recorded expectations as java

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

### Retrieve recorded expectations as javascript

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

### Retrieve recorded expectations as python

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

### Retrieve recorded expectations as go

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

### Retrieve recorded expectations as csharp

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

### Retrieve recorded expectations as ruby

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

### Retrieve recorded expectations as rust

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

### Retrieve recorded expectations as php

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

### Retrieve recorded expectations as json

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

All requests the mock-server receives are recorded, including both proxied requests and requests that have matched an
expectation.

It is possible to retrieve the recorded requests, as show below in the code examples.

Requests are returned in the order they have been recorded. Which requests are returned can be filter using a [request
matcher](getting-started.md#request-matchers-and-actions).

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

### Retrieve recorded requests as java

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

### Retrieve recorded requests as json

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

## Retrieve recorded requests and responses

All requests the mock-server receives are recorded, including both proxied requests and requests that have matched an
expectation.

It is possible to retrieve the recorded requests and their responses, as show below in the code examples.

Requests and responses are returned in the order they have been recorded. Which requests are returned can be filter
using a [request matcher](getting-started.md#request-matchers-and-actions).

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

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

## Request forwarding timings

When the server forwards a request (in proxy mode or via a forward action), it records a `timing` object with the
forwarded response: connection, time-to-first-byte, and total round-trip timing information. It is in the
`FORWARDED_REQUEST` entries of the log and in the HAR export, and can be used to monitor upstream service latency or
detect connectivity issues during testing.

The `timing` object contains:

- **connectionTimeInMillis** — the time taken to establish the TCP connection (and TLS handshake, if HTTPS) to the
  upstream server
- **timeToFirstByteInMillis** — the time from the start of the request until the first byte of the response is received
  (connect time plus the upstream server's processing time)
- **totalTimeInMillis** — the total time from sending the request to receiving the complete response
- **requestStartedMillis**, **connectionEstablishedMillis** and **responseReceivedMillis** — the moments those
  durations are measured between, in milliseconds since the Unix epoch

Example forwarded-request log entry with timing information (as returned by the retrieve log entries API, shortened):

```json
{
    "type": "FORWARDED_REQUEST",
    "httpRequest": {
        "method": "GET",
        "path": "/api/users"
    },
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

Timings are available when retrieving the log entries via the REST API:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES"
```

The recorded request-response pairs (`type=REQUEST_RESPONSES`) carry no `timing`; the HAR export (`format=HAR`) turns it
into each entry's `timings`.

For a detailed guide on using these timing fields to diagnose slow or intermittently slow upstream services, including
HAR export with timing breakdowns, slow-request flagging, and Prometheus latency percentiles, see [Network latency](network-latency.md).

## Why a forward failed (502 bad gateway)

When mock-server cannot get a response from the server it forwards or proxies a request to, it answers with `502 Bad
Gateway`. The body of the `502` says why and what to change. The same text is in the log entry for the request, which
you can see in the [Dashboard](dashboard.md). For a connection that could not be made, the body
never contains the upstream's host name or address.

| The 502 body starts with | What happened | What to change |
| --- | --- | --- |
| `upstream host name could not be resolved` | The upstream's host name could not be looked up where mock-server runs | Check the spelling of the host, and that it resolves from mock-server's machine or container (its DNS, hosts file or container network) |
| `upstream refused the connection` | Nothing was listening on the upstream's port | Start the upstream, or correct the port in the forward |
| `connection to the upstream timed out` | The upstream did not accept the connection within `socketConnectionTimeoutInMillis` | Check a firewall, route, VPN or required proxy is not blocking it; raise `socketConnectionTimeoutInMillis` if the upstream is slow to accept connections. A request that matched no expectation and was proxied only because its `Host` header is not mock-server's waits one second, so this setting does not apply to it |
| `upstream address could not be reached` | There is no network route to the upstream | Check the address, and the network, VPN or proxy mock-server needs to reach it |
| `upstream proxy set by forwardHttpProxy could not be reached` (or `forwardHttpsProxy`, `forwardSocksProxy`) | The proxy mock-server is configured to forward through could not be reached; the upstream itself was not contacted | Start the proxy, or correct the property's host and port |
| `upstream closed the pooled keep-alive connection` | The upstream closed a connection mock-server reused, without answering a request such as a `POST`, which mock-server does not send twice. Requests such as `GET` are sent again on a new connection instead | If the upstream closes idle connections, set `forwardConnectionPoolIdleTimeoutMillis` below its keep-alive timeout, or turn pooling off with `forwardConnectionPoolEnabled=false`. An upstream can also close a connection to reject a request, for example one whose headers are too large |
| `the forward's target is the address MockServer received the request on` (on its own, or after another cause) | The forward may point at mock-server itself, so the forwarded request comes back to mock-server and can be forwarded again | Point the forward at the real upstream's host and port |
| `MockServer ran out of local ports or open files` | mock-server could not open another connection. A forward whose target is mock-server itself causes this | Check the forward's host and port; otherwise lower the number of concurrent forwards or raise the open-file limit |
| `TLS with the upstream failed` | The TLS handshake with the upstream failed | See HTTPS & TLS ([HTTPS and TLS](tls.md)) |

Other failures, such as an HTTP/2 error from the upstream or a response mock-server could not decode, are also named in
the body. A `502` with an empty body is a failure mock-server could not classify; run mock-server with `logLevel` set to
`TRACE` to see the underlying exception.

An AI assistant connected to the server's MCP endpoint can read the same reasons with the `explain_forward_failure`
tool (*MCP tools*).

## Retrieving recorded logs

mock-server and the proxy record log messages for all major actions, including:

- adding expectations
- [matching requests](creating-expectations.md#request-matchers)
- executing actions ([response](creating-expectations.md#response-action),
  [forward](creating-expectations.md#forward-action),
  [callback](creating-expectations.md) &
  [error](creating-expectations.md#error-action))
- returning responses
- **forwarded requests and responses when mock-server is used as a proxy** - both the request sent to the destination
  server and the actual response received are logged
- clearing logs, expectations & recorded requests
- resetting logs, expectations & recorded requests

**Note:** When mock-server is used as a proxy (forwarding requests to destination servers), the logs include both the
original request *and* the actual response received from the destination server. These are logged with type
`FORWARDED_REQUEST` and can be filtered in the [Dashboard](dashboard.md) or retrieved
programmatically.

It is possible to retrieve the recorded log messages, as show below in the code examples.

Log messages are returned in the order they have been recorded, and which log messages are returned can be filter using
a [request matcher](creating-expectations.md#request-matchers).

With no request matcher, or an empty one (`{}`), every log message is returned, including those for DNS and binary
requests. A request matcher that sets any field, such as a path, returns only the log messages for matching requests,
plus the messages that are not about a request.

### Retrieve all recorded log messages

<!-- tabs -->

**Java**

```java
String logMessages = new MockServerClient("localhost", 1080)
    .retrieveLogMessages(
        request()
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveLogMessages({})
    .then(
        function (logMessages) {
            // logMessages is a String[]
            console.log(logMessages);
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
log_messages = client.retrieve_log_messages(
    HttpRequest.request()
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
log_messages = client.retrieve_log_messages
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
logMessages, err := client.RetrieveLogMessages(nil)
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var logMessages = client.RetrieveLogMessages();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let log_messages = client.retrieve_log_messages(None).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$logMessages = $client->retrieveLogMessages();
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS"
```

<!-- /tabs -->

### Retrieve recorded log messages using request matcher

<!-- tabs -->

**Java**

```java
String logMessages = new MockServerClient("localhost", 1080)
    .retrieveLogMessages(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveLogMessages({
        "path": "/some/path",
        "method": "POST"
    })
    .then(
        function (logMessages) {
            // logMessages is a String[]
            console.log(logMessages);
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
log_messages = client.retrieve_log_messages(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
log_messages = client.retrieve_log_messages(
    request: MockServer::HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
logMessages, err := client.RetrieveLogMessages(
    mockserver.Request().Path("/some/path").Method("POST"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
var logMessages = client.RetrieveLogMessages(
    HttpRequest.Request().WithPath("/some/path").WithMethod("POST")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let log_messages = client.retrieve_log_messages(
    Some(&HttpRequest::new().path("/some/path").method("POST"))
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$logMessages = $client->retrieveLogMessages(
    HttpRequest::request()->path('/some/path')->method('POST')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

### Retrieve recorded log messages as array

<!-- tabs -->

**Java**

```java
String[] logMessages = new MockServerClient("localhost", 1080)
    .retrieveLogMessagesArray(
        request()
            .withPath("/some/path")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveLogMessages({
        "path": "/some/path"
    })
    .then(
        function (logMessages) {
            // logMessages is a String[]
            console.log(logMessages);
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
# returns a list of log message strings
log_messages = client.retrieve_log_messages(
    HttpRequest.request(path="/some/path")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
# returns an array of log message strings
log_messages = client.retrieve_log_messages(
    request: MockServer::HttpRequest.new(path: '/some/path')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
// returns raw JSON bytes containing log messages
logMessages, err := client.RetrieveLogMessages(
    mockserver.Request().Path("/some/path"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
// returns List<string>
var logMessages = client.RetrieveLogMessages(
    HttpRequest.Request().WithPath("/some/path")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
// returns Vec<String>
let log_messages = client.retrieve_log_messages(
    Some(&HttpRequest::new().path("/some/path"))
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
// returns an array of log message strings/arrays
$logMessages = $client->retrieveLogMessages(
    HttpRequest::request()->path('/some/path')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

## Retrieving metrics

It is possible to retrieve mock-server metrics as a JSON object containing counts for each metric. Metrics must be
enabled by setting `metricsEnabled` to `true`.

The available metrics include request counts, expectation match counts, action counts, and WebSocket connection counts.

### Retrieve metrics via REST API

<!-- tabs -->

**Java**

```java
String metrics = new MockServerClient("localhost", 1080)
    .retrieveMetrics();
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .retrieveMetrics()
    .then(
        function (metrics) {
            console.log(JSON.stringify(metrics));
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
metrics = client.retrieve_metrics()
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
metrics = client.retrieve_metrics
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
metrics, err := client.RetrieveMetrics()
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var metrics = client.RetrieveMetrics();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let metrics = client.retrieve_metrics().unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$metrics = $client->retrieveMetrics();
```

**REST API**

```bash
curl -X PUT "http://localhost:1080/mockserver/retrieve?type=METRICS"
```

<!-- /tabs -->

Metrics are also available in [Prometheus](https://prometheus.io/) format via the `GET /mockserver/metrics` endpoint
when metrics are enabled.

## Retrieving and updating configuration

The current runtime configuration can be retrieved and updated via the REST API.

### Retrieve and update configuration via REST API

<!-- tabs -->

**Java**

```java
// retrieve current configuration
String config = new MockServerClient("localhost", 1080)
    .retrieveConfiguration();

// update configuration (only the properties supplied are changed)
new MockServerClient("localhost", 1080)
    .updateConfiguration("{\"logLevel\": \"DEBUG\", \"maxExpectations\": 5000}");
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
var client = mockServerClient("localhost", 1080);

// retrieve current configuration
client.retrieveConfiguration().then(
    function (config) {
        console.log(JSON.stringify(config));
    },
    function (error) {
        console.log(error);
    }
);

// update configuration (only the properties supplied are changed)
client.updateConfiguration({
    "logLevel": "DEBUG",
    "maxExpectations": 5000
});
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)

# retrieve current configuration
config = client.retrieve_configuration()

# update configuration (only the properties supplied are changed)
client.update_configuration('{"logLevel": "DEBUG", "maxExpectations": 5000}')
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)

# retrieve current configuration
config = client.retrieve_configuration

# update configuration (only the properties supplied are changed)
client.update_configuration('{"logLevel": "DEBUG", "maxExpectations": 5000}')
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)

// retrieve current configuration
config, err := client.RetrieveConfiguration()

// update configuration (only the properties supplied are changed)
_, err = client.UpdateConfiguration(`{"logLevel": "DEBUG", "maxExpectations": 5000}`)
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);

// retrieve current configuration
var config = client.RetrieveConfiguration();

// update configuration (only the properties supplied are changed)
client.UpdateConfiguration(@"{""logLevel"": ""DEBUG"", ""maxExpectations"": 5000}");
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();

// retrieve current configuration
let config = client.retrieve_configuration().unwrap();

// update configuration (only the properties supplied are changed)
client.update_configuration(r#"{"logLevel": "DEBUG", "maxExpectations": 5000}"#).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);

// retrieve current configuration
$config = $client->retrieveConfiguration();

// update configuration (only the properties supplied are changed)
$client->updateConfiguration('{"logLevel": "DEBUG", "maxExpectations": 5000}');
```

**REST API**

```bash
curl -X GET "http://localhost:1080/mockserver/configuration"
```

```bash
curl -X PUT "http://localhost:1080/mockserver/configuration" \
  -H "Content-Type: application/json" \
  -d '{"logLevel": "DEBUG", "maxExpectations": 5000}'
```

Only the properties included in the request body are updated; all other properties retain their current values.

<!-- /tabs -->

## Logging

All interactions with the server are logged, including setting up expectations, matching expectations, clearing
expectations and verifying requests. The log can be particularly helpful when trying to debug why a test is failing or
expectations are not being matched.

The following information is logged:

- **WARN** - exceptions, errors
- **INFO** - all interactions with the server including setting up expectations, matching expectations, clearing
  expectations and verifying requests
- **DEBUG** - all matcher results, including when specific matchers fail (such as HeaderMatcher)
- **TRACE** - low level details or exceptions that aren't usually considered an error

The **TRACE** level logging results in a lot of verbose logging but can be very helpful to debug why a complex matcher
(such as the JSON Schema matcher) is not matching.

To disable logging, set the log level to `OFF`:

- `-Dmockserver.logLevel=OFF` (or `MOCKSERVER_LOG_LEVEL=OFF`) - to disable logging from the server and proxy

MockServer also reads `-Droot.logLevel=OFF` to silence the other Java libraries in its JVM. This server has no such
libraries: everything it writes is governed by `mockserver.logLevel`, and `root.logLevel` is not read.

### Logging raw network traffic

When the event log does not show enough, for example to find a malformed header, a wrong `Content-Length` or a missing
`\r\n`, MockServer can be started with [logRawNetworkTraffic](configuration.md#log-raw-network-traffic) to write the
bytes of every connection to its console, including the requests it forwards or proxies: HTTP/1.1 is shown as text
after TLS decryption, HTTP/2 as decoded frames and other protocols as a hex dump, at most 4,096 bytes per read or
write.

```text
java -Dmockserver.logRawNetworkTraffic=true -jar mockserver-netty-jar-with-dependencies.jar -serverPort 1080
```

```text
docker run -e MOCKSERVER_LOG_RAW_NETWORK_TRAFFIC=true -p 1080:1080 mockserver/mockserver
```

> [!WARNING]
> **Not in this server.** The setting is accepted, but this server writes no raw traffic to its console. To see
> exactly what a client sent, retrieve the recorded requests or the `LOG_ENTRIES` of the event log
> ([Retrieving recorded logs](#retrieving-recorded-logs)), or capture the traffic outside the server (for example with
> `tcpdump`, or a proxy in front of it).

The following sections explain how to configure logging when running the server via:

- [JUnit 4 @Rule, JUnit 5 Test Extension or Java API (i.e. maven or gradle
  project)](#configuring-logging-for-junit-4-rule-junit-5-test-extension-or-java-api-ie-maven-or-gradle-project)
- [Command Line](#configuring-logging-via-the-command-line)
- [Maven Plugin](#configuring-logging-via-the-maven-plugin)
- [npm module or Grunt plugin](#configuring-logging-via-the-npm-module)

### Configuring logging for JUnit 4 @Rule, JUnit 5 test extension or Java API (i.e. maven or gradle project)

> [!WARNING]
> **Differs from MockServer.** With the [Java launcher](../java-launcher.md), the [JUnit 4
> @Rule](running.md#running-via-a-junit-4-rule), the [JUnit 5 test
> extension](running.md#running-via-a-junit-5-test-extension) and
> [ClientAndServer](running.md#client-api-starting-and-stopping) start this server as a process, not inside the test
> JVM. The server's own log is its console output, which the launcher copies to the test JVM's standard output, or
> appends to the file named by the `mockServer.log` system property; its level is `mockserver.logLevel`, passed on to
> the process like every `mockserver.*` property. SLF4J and `java.util.logging` configure only what runs in the test
> JVM: MockServer's client classes. The shaded `-no-dependencies` artifacts bundle an in-JVM server and cannot be used
> with the launcher. See [`docs/divergences.md`](../divergences.md) ("In-JVM entry points (`ClientAndServer`,
> `MockServerRule`, `MockServerExtension`, `@MockServerTest`) through the Java launcher").

```text
-Dmockserver.logLevel=DEBUG -DmockServer.log=target/mock-server.log
```

MockServer's client classes, which run in your test JVM, log through [SLF4J](https://www.slf4j.org/faq.html), so the
project that uses them configures their output by configuring SLF4J. They rely on an SLF4J provider being on the
classpath for logs to be output.

How the client classes find a logging provider depends on which artifact you use:

- **Your project has its own SLF4J provider** (Logback, Log4j 2's `log4j-slf4j2-impl`, `slf4j-simple`, …): they log
  through it, and your logging configuration controls their output.
- **Plain artifacts (for example `mockserver-netty`) with no provider in your project:** the Java Logger provider is
  only an optional dependency, so it is not pulled in transitively, no logs are output, and SLF4J prints:

```text
SLF4J(W): No SLF4J providers were found.
SLF4J(W): Defaulting to no-operation (NOP) logger implementation
SLF4J(W): See https://www.slf4j.org/codes.html#noProviders for further details.
```

If this happens the simplest way to output these logs is to add the Java Logger SLF4J provider as a dependency. For
example, in Maven this would be as follows:

```text
<dependency>
    <groupId>org.slf4j</groupId>
    <artifactId>slf4j-jdk14</artifactId>
    <version>2.0.17</version>
</dependency>
```

It is possible to configure the Java Logger using a configuration file by specifying the java.util.logging.config.file
system property, as follows.

```text
-Djava.util.logging.config.file=/path/to/example_logging_configuration.properties
```

It is possible to configure the logger programmatically, for example, as follows.

```java
ConfigurationProperties.logLevel("DEBUG");
String loggingConfiguration = "" +
    "handlers=org.mockserver.logging.StandardOutConsoleHandler\n" +
    "org.mockserver.logging.StandardOutConsoleHandler.level=ALL\n" +
    "org.mockserver.logging.StandardOutConsoleHandler.formatter=java.util.logging.SimpleFormatter\n" +
    "java.util.logging.SimpleFormatter.format=%1$tF %1$tT  %3$s  %4$s  %5$s %6$s%n\n" +
    ".level=" + javaLoggerLogLevel() + "\n" +
    "io.netty.handler.ssl.SslHandler.level=WARNING";
LogManager.getLogManager().readConfiguration(new ByteArrayInputStream(loggingConfiguration.getBytes(UTF_8)));
```

### Configuring logging via the command line

When running the server directly from [the command line](running.md#running-from-the-command-line) the command line
argument `-logLevel` can be used to set the log level, as follows:

```text
mock-server -serverPort 1080 -logLevel DEBUG
```

Alternatively a system property `mockserver.logLevel`, or the environment variable `MOCKSERVER_LOG_LEVEL`, can be used
to set the log level, as follows:

```text
mock-server run -p 1080 -Dmockserver.logLevel=INFO
```

#### Configuring Java logger

When MockServer runs from the command line it relies on the Java Logger `java.util.logging.Logger`, and the underlying
logging framework can be configured (overriding the default configuration) by specifying the system property
`java.util.logging.config.file` or `java.util.logging.config.class`, as detailed in the [LogManager
JavaDoc](https://docs.oracle.com/en/java/javase/17/docs/api/java.logging/java/util/logging/LogManager.html):

```text
java -Djava.util.logging.config.file=/path/to/example_logging_configuration.properties -jar ~/Downloads/mockserver-netty-9.2.0-no-dependencies.jar -serverPort 1080 -logLevel DEBUG
```

> [!WARNING]
> **Not in this server.** There is no Java Logger in this server, so `java.util.logging.config.file` and
> `java.util.logging.config.class` are not read, and there are no `shaded_package.` library loggers to tune. The
> server writes one line per entry to its console, in its own format (time, level, source, message); the level is
> `logLevel`, and `disableSystemOut` turns the console output off.

### Configuring logging via the Maven plugin

The mockserver-maven-plugin provides a logLevel setting that can be used to define the log level for all MockServer
classes, as follows:

```text
<plugin>
     <groupId>org.mock-server</groupId>
     <artifactId>mockserver-maven-plugin</artifactId>
     <version>9.2.0</version>
     <configuration>
        <serverPort>1080</serverPort>
        <logLevel>DEBUG</logLevel>
     </configuration>
     <executions>
         <execution>
             <id>process-test-classes</id>
             <phase>process-test-classes</phase>
             <goals>
                 <goal>runForked</goal>
             </goals>
         </execution>
         <execution>
             <id>verify</id>
             <phase>verify</phase>
             <goals>
                 <goal>stopForked</goal>
             </goals>
         </execution>
     </executions>
 </plugin>
```

> [!WARNING]
> **Not in this server.** The Maven plugin starts Java MockServer and cannot start this server; see
> [Running the server](running.md#maven-plugin) for what to use instead. Started any of those ways, the server's log
> level is `mockserver.logLevel` (`-logLevel` on its command line).

### Configuring logging via the npm module

When running MockServer using the [**mockserver-node**](running.md#npm-module-and-grunt-plugin) Grunt plugin and
Node.js (npm) module the `verbose` option can be used to enable **INFO** level logging and the `trace` option can be
used to enable **TRACE** level logging.

```javascript
var mockserver = require('mockserver-node');

mockserver
    .start_mockserver({
        serverPort: 1080,
        verbose: true,
        trace: true
    })
    .then(
        function () {
            console.log("started MockServer");
        },
        function (error) {
            console.log(JSON.stringify(error));
        }
    );
```

It is generally recommended to enable `verbose` which should provide the correct amount of information, `trace` is only
required for very low level debugging.

> [!WARNING]
> **Not in this server.** `mockserver-node` starts Java MockServer; see
> [Running the server](running.md#npm-module-and-grunt-plugin) for how to start this server from Node.js. Its log level
> is then `MOCKSERVER_LOG_LEVEL` in the child process's environment.

### Configuring logging via the grunt plugin

When running MockServer using the [**mockserver-node**](running.md#npm-module-and-grunt-plugin) as a Grunt plugin
module the `verbose` option can be used to enable **INFO** level logging and the `trace` option can be used to enable
**TRACE** level logging. The `--verbose` command line flag can also be used to enable the **mockserver-node** verbose
option from the command line.

```javascript
grunt.initConfig({
        start_mockserver: {
            options: {
                serverPort: 1080,
                verbose: true,
                trace: true
            }
        },
        stop_mockserver: {
            options: {
                serverPort: 1080
            }
        }
});

grunt.loadNpmTasks('mockserver-node');
```

It is generally recommended to enable `verbose` which should provide the correct amount of information, `trace` is only
required for very low level debugging.

> [!WARNING]
> **Not in this server.** The Grunt task is `mockserver-node`'s, and starts Java MockServer, as above.

---

*Derived from MockServer's documentation, [Logging & Debugging](https://www.mock-server.com/mock_server/debugging_issues.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
