# Verification

The server verifies the requests and responses it has received, both the requests it proxied and the ones that
matched an expectation: that a request arrived a number of times, that a response was returned, or that requests
arrived in a given order.

**What you can verify:**

- **Responses while proxying a system under test (SUT)** — assert not just that the right requests were sent, but that
  the SUT returned the expected status codes, headers and bodies (see [Verifying responses](#verifying-responses)).
- **Whether a request was forwarded or mocked** — `withDisposition(Disposition.FORWARDED)` counts only requests proxied
  upstream, `withDisposition(Disposition.MOCKED)` only requests served by an expectation.
- **Asynchronous requests, with a timeout** — MockServer's Java client's `verify(request, times, Duration)` polls until
  a request eventually arrives, and `verifyNever(request, Duration)` asserts none arrives within a window; the REST API
  takes a `timeout`.
- **All failures at once** — `verifyAll(...)` evaluates every verification it is given and reports every mismatch
  together rather than failing on the first.

A verification is given as:

- a **request matcher** ([Creating expectations](creating-expectations.md) lists them) and a condition on the number of times the request should
  have been matched
- a **response matcher** (optionally with a request matcher) and a condition on the number of times a matching
  response should have been recorded
- a sequence of **request matchers** that is matched in order
- a sequence of **request and response matcher pairs** that is matched in order

The examples show each of MockServer's clients and the REST API; the [API reference](api.md) lists the `verify` and
`verifySequence` endpoints. The Java examples leave out their static imports; add these when you copy one:

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.OpenAPIDefinition.openAPI;
```

## How verification works

The server records every request it receives in its event log (separate from its console log). A verification checks
that log:

**For request matcher count verification:** the server finds every received request in the log that matches your
request matcher, counts them, and compares the count with your constraint (`atLeast(n)`, `exactly(n)`, and so on). It
answers `202` if the count satisfies it, or `406` with an error message if it does not.

**Reading a failed verification:** the `406` message starts with the count that failed (for example
`Request not found exactly 2 times, expected:<...> but was:<...>`), followed by a `closest match diff:` for the nearest
recorded request. When `detailedVerificationFailures` is on (the default) a `verification summary:` block comes last.
After `POST /orders`, `GET /orderz` and `POST /other`, verifying `GET /orders` exactly twice ends with:

```text
verification summary:
  expected exactly 2 times but matched 0 times among 3 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. GET /orderz differs in: path
    2. POST /orders differs in: method
    3. POST /other differs in: method, path
```

The closest requests are listed only when the request was found too few times; the server ranks the 500 most recent
recorded requests. A last line appears when a request arrived after the verification started, or whenever the
verification waited (`timeout`), where `0 requests arrived` means nothing reached the server during the wait. For a
verification by disposition it also says how many recorded requests matched but were handled the other way (for
example `2 recorded requests matched but were mocked, not forwarded`). The block is left out when it would only repeat
the count.

A failed **response verification** gets the same block, counting recorded responses and naming each near miss by its
request and status, for example `1. GET /orders returned 500 differs in: response status`. A failed **verification
sequence** says which step failed and lists the closest misses for that step. After `GET /a`, `GET /x` and
`POST /b`, verifying the sequence `/a`, `GET /b`, `/c` ends with:

```text
verification summary:
  step 2 of 3 not found in the 2 recorded requests after step 1 matched recorded request 1 of 3
  closest non-matching requests for step 2 (fewest differing fields first):
    1. POST /b differs in: method
    2. GET /x differs in: path
```

When a request that matches the failed step arrived before the previous step's match, the block says so
(`1 recorded request matched step 2 but came before step 1's match`), which usually means the requests were sent in a
different order. The summary names only methods, paths, status codes and field names, never header or body values.

**Verifying DNS queries and binary messages:** the server records each DNS query and binary message it receives, so
you can verify them with a DNS or binary request matcher, for example `verify(dnsRequest("api.example.com."), once())`
or `verify(binaryRequest(bytes), never())`, and use them as steps in a verification sequence. You can also verify them
by the id of the DNS or binary expectation, for example `verify("dns-mock", once())` or a sequence of expectation ids:
this counts the DNS queries and binary messages that expectation answered, not ones it matched without a DNS or binary
response. A verification with no request matcher, or with an empty HTTP request matcher, still counts only HTTP
requests. Two kinds of verification cannot count DNS queries or binary messages and are refused as invalid (`400`) with
the reason: verifying with a response, and verifying by disposition. With `maxLoggedBodyBytes` set, only the first
bytes of a binary message are recorded, so match those; with `redactSecretsInLog` on, retrieved binary messages show
`***REDACTED***` in place of their bytes, but verification, including each step of a verification sequence, still
matches the real bytes and the real values of redacted headers. To retrieve DNS queries or binary messages from the
Java client use `retrieveRecordedRequestDefinitions(dnsRequest(...))`; `retrieveRecordedRequests` returns HTTP requests
only.

**Verifying by disposition (forwarded vs mocked):** by default a request-count verification counts every matching
received request, however it was handled. `withDisposition(Disposition.FORWARDED)` (`"disposition": "FORWARDED"` in
the REST API) counts only requests the server forwarded or proxied to an upstream server, and
`withDisposition(Disposition.MOCKED)` only requests that matched an expectation and got a mocked response. This is
useful when the server proxies some paths and mocks others, and you want to assert that a particular request was (or
was not) sent upstream. Disposition applies to request-count verification only — it is ignored for response and
expectation-id verifications.

**Collecting all failures with `verifyAll(...)`:** a plain `verify(...)` call throws on the first verification that
fails. MockServer's Java client's `verifyAll(...)` instead evaluates every verification it is given and, if any fail,
throws a single `AssertionError` that lists all the failures together — so a test reports every mismatch at once
instead of one per run. If all verifications pass, nothing is thrown.

**Waiting for asynchronous requests:** a plain `verify(...)` checks the event log once. When your system under test
sends requests asynchronously (fire-and-forget, background workers), the request may not have reached the server at
the instant you verify. MockServer's Java client has two timeout-aware variants, so you need no retry helper of your
own:

- **Eventual verification** — `verify(request, VerificationTimes.once(), Duration.ofSeconds(5))` (or the
  `verify(Verification, Duration)` overload) polls the event log with a small backoff and passes as soon as the
  condition holds, throwing the last failure only if the timeout expires first. Use it to wait for a request that
  should eventually arrive.
- **Negative-within-timeout verification** — `verifyNever(request, Duration.ofSeconds(2))` (or the
  `verifyNever(Verification, Duration)` overload) asserts that no matching request arrives for the whole window. It
  fails the moment a matching request is seen and returns normally if the window passes with no match — useful for
  asserting "no request was made within N seconds".

Both are implemented in the Java client by polling the standard verify endpoint. The REST API can also wait on the
server: a verification with a `timeout`, in milliseconds (at most 60,000), is retried until it passes or the time is
up, and its summary then says how many requests arrived meanwhile:

```bash status=406
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "path": "/never/sent"
    },
    "times": {
        "atLeast": 1
    },
    "timeout": 300
}'
```

**For response verification:** when a **response matcher** is part of the verification, the server takes every
recorded request-response pair (the responses of expectations and of forwarded requests — the server's own `404` for a
request no expectation matched is not one) and filters them by the response matcher. If a request matcher is also
given, both must match the same pair. The count of matching pairs is then checked against the times. On failure, the
server answers `406` with a `"Response not found ..."` message listing the responses recorded, or, when an upper bound
was exceeded (for example `atMost(1)` with two matching responses), a
`"Response found 2 times but should have been found at most once ..."` message. Request verification words its
failures the same way (`"Request not found ..."` / `"Request found ... but should have been found ..."`). When
`detailedVerificationFailures` is on, a field-level diff against the closest recorded response is added to the
message.

**For expectation id verification:** the server takes every event of the expectation with that id (the responses it
returned and the requests it forwarded) and verifies their count.

An expectation id keeps working after its expectation has been removed — for example once an `exactly(2)` expectation
has served both of its responses, or after it was cleared — so you can verify a used-up expectation by id. The server
remembers the matchers of removed expectations until the next reset. An expectation evicted because `maxExpectations`
(or `maxExpectationsSizeInBytes`) was reached is forgotten, and its id is then refused with
`No expectation found with id ...` (`400`), as an id that never existed is.

**For sequence verification:** the server scans the recorded requests in order, checking that each expected request
appears after the previous match. This is not a count comparison — order matters. When `httpResponses` are part of a
sequence verification, each step checks both the request and the response matcher against the same recorded exchange.

**Important notes for parallel testing:**

- The event log is bounded by the `maxLogEntries` configuration property (the default is derived from the memory
  available, as MockServer's is from its heap, at most 250,000 entries — [Configuration](configuration.md)). When the
  limit is reached, the oldest entries are dropped. If you run many parallel tests sending thousands of requests,
  consider raising it. The number of expectations held is likewise bounded by `maxExpectations` (at most 15,000 by
  default).
- Once entries have been dropped, a verification that rests on an upper bound (`never()`, `atMost`, `exactly`) can no
  longer be proven, since the dropped entries may have matched, and fails saying so; `failVerificationOnEvictedLog=false`
  turns that off.
- The server records a request in its event log as it handles it, with no queue in between, so a request that has
  reached the server and been answered is visible to every verification that follows. Intermittent failures are more
  commonly caused by:
  - your application under test sending requests asynchronously — make sure it has finished sending before you verify
  - cross-test interference — one test's requests appearing in another test's verification
  - entries dropped because the request volume exceeded `maxLogEntries`
- **Best practices for parallel tests:**
  - Use separate server instances (different ports or containers) per test for complete isolation.
  - If sharing an instance, use unique paths per test (e.g. `/test/{testId}/...`) or unique headers or query parameters
    in matchers ([Running tests in parallel](running-tests-in-parallel.md)).
  - Avoid broad matchers like only `path("/api")` in parallel tests.
  - Be careful with `clear()` or `reset()` — they affect every test sharing the instance.
  - If verification fails intermittently because your system under test is asynchronous, wait for the requests to
    arrive (a `timeout`, or the Java client's `Duration` overloads) rather than retrying blindly.
- To retrieve the recorded requests for debugging, use `PUT /mockserver/retrieve?type=REQUESTS` or
  `mockServerClient.retrieveRecordedRequests(null)`.

> [!NOTE]
> MockServer's page links its event-system design notes here. This server's event log is its own; *Debugging* covers
> retrieving and reading it.

## Verification timing

MockServer hands log entries to a ring buffer that processes them asynchronously, and advises a short delay (about
100 ms) before retrying a verification that fails right after the requests were sent. This server writes each entry as
the request is handled, so no such delay is needed: a verification that fails right after your client got its
responses fails because the requests did not match. A system under test that sends its requests in the background
still needs waiting for, as above.

## Verifying repeating requests

Verify that a request has been received a specific number of times with a **verification**.

### Verify requests received at least twice

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/some/path"),
        VerificationTimes.atLeast(2)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verify(
    {
      'path': '/some/path'
    }, 2)
  .then(
    function () {
      console.log("request found at least 2 times");
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest, VerificationTimes

client = MockServerClient("localhost", 1080)
client.verify(
    HttpRequest(path="/some/path"),
    VerificationTimes.at_least(2)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify(
    MockServer::HttpRequest.new(path: '/some/path'),
    times: MockServer::VerificationTimes.at_least(2)
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.Verify(
    mockserver.Request().Path("/some/path"),
    mockserver.AtLeast(2),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Verify(
    HttpRequest.Request().WithPath("/some/path"),
    VerificationTimes.AtLeastTimes(2)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify(
    HttpRequest::new().path("/some/path"),
    VerificationTimes::at_least(2),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\VerificationTimes;

$client = new MockServerClient('localhost', 1080);
$client->verify(
    HttpRequest::request()->path('/some/path'),
    VerificationTimes::atLeast(2)
);
```

**REST API**

<!-- example-setup
curl "http://localhost:1080/some/path"
curl "http://localhost:1080/some/path"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "path": "/some/path"
    },
    "times": {
        "atLeast": 2
    }
}'
```

<!-- /tabs -->

### Verify requests received at most twice

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
.verify(
    request()
        .withPath("/some/path"),
    VerificationTimes.atMost(2)
);
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
.verify(
{
  'path': '/some/path'
}, 0, 2)
.then(
function () {
  console.log("request found at most 2 times");
},
function (error) {
  console.log(error);
}
);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest, VerificationTimes

client = MockServerClient("localhost", 1080)
client.verify(
    HttpRequest(path="/some/path"),
    VerificationTimes.at_most(2)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify(
    MockServer::HttpRequest.new(path: '/some/path'),
    times: MockServer::VerificationTimes.at_most(2)
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.Verify(
    mockserver.Request().Path("/some/path"),
    mockserver.AtMost(2),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Verify(
    HttpRequest.Request().WithPath("/some/path"),
    VerificationTimes.AtMostTimes(2)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify(
    HttpRequest::new().path("/some/path"),
    VerificationTimes::at_most(2),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\VerificationTimes;

$client = new MockServerClient('localhost', 1080);
$client->verify(
    HttpRequest::request()->path('/some/path'),
    VerificationTimes::atMost(2)
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "path": "/some/path"
    },
    "times": {
        "atMost": 2
    }
}'
```

<!-- /tabs -->

### Verify requests received exactly twice

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/some/path"),
        VerificationTimes.exactly(2)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verify(
    {
      'path': '/some/path'
    }, 2, 2)
    .then(
        function () {
            console.log("request found exactly 2 times");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest, VerificationTimes

client = MockServerClient("localhost", 1080)
client.verify(
    HttpRequest(path="/some/path"),
    VerificationTimes.exactly(2)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify(
    MockServer::HttpRequest.new(path: '/some/path'),
    times: MockServer::VerificationTimes.exactly(2)
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.Verify(
    mockserver.Request().Path("/some/path"),
    mockserver.ExactlyTimes(2),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Verify(
    HttpRequest.Request().WithPath("/some/path"),
    VerificationTimes.ExactlyTimes(2)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify(
    HttpRequest::new().path("/some/path"),
    VerificationTimes::exactly(2),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\VerificationTimes;

$client = new MockServerClient('localhost', 1080);
$client->verify(
    HttpRequest::request()->path('/some/path'),
    VerificationTimes::exactly(2)
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "path": "/some/path"
    },
    "times": {
        "atLeast": 2,
        "atMost": 2
    }
}'
```

<!-- /tabs -->

Verifying with an OpenAPI request matcher counts only requests for the **matched operation** — the operation the
request actually resolved to (and, when `operationId` is given, only requests matching that specific operation), as
MockServer has since 9.0.0. Before 9.0.0 MockServer ignored the OpenAPI matcher in a verification and counted *every*
recorded request, whether it matched the spec or not. `verifySequence` was not affected by that change. The spec's
`servers` URL sets a base path: this spec's is `/v1`, so its `listPets` operation is `GET /v1/pets`. The two examples
below show the un-scoped form (every request matching the spec) and the `operationId`-scoped form (only that one
operation).

### Verify requests received at least twice by openapi

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        openAPI(
            "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
        ),
        VerificationTimes.atLeast(2)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .verify(
        {
            'specUrlOrPayload': 'https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json'
        }, 2)
    .then(
        function () {
            console.log("request found exactly 2 times");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
import requests

# OpenAPI matchers are not supported in the Python client verify method;
# use the REST API directly
requests.put("http://localhost:1080/mockserver/verify", json={
    "httpRequest": {
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
    },
    "times": {
        "atLeast": 2
    }
})
```

**Ruby**

```ruby
require 'net/http'
require 'json'

# OpenAPI matchers are not supported in the Ruby client verify method;
# use the REST API directly
uri = URI("http://localhost:1080/mockserver/verify")
req = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
req.body = JSON.generate({
    "httpRequest" => {
        "specUrlOrPayload" => "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
    },
    "times" => { "atLeast" => 2 }
})
Net::HTTP.start(uri.host, uri.port) { |http| http.request(req) }
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    // OpenAPI matchers are not supported in the Go client;
    // use the REST API directly
    body := []byte(`{
    "httpRequest": {
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
    },
    "times": {
        "atLeast": 2
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/verify",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// OpenAPI matchers are not supported in the .NET client;
// use the REST API directly
using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""specUrlOrPayload"": ""https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json""
    },
    ""times"": {
        ""atLeast"": 2
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/verify",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

// OpenAPI matchers are not supported in the Rust client;
// use the REST API directly
let client = Client::new();
let body = r#"{
    "httpRequest": {
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
    },
    "times": {
        "atLeast": 2
    }
}"#;
client.put("http://localhost:1080/mockserver/verify")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

LIQUID {% raw %}

```php
// OpenAPI matchers are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/verify');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([
        'httpRequest' => [
            'specUrlOrPayload' => 'https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json',
        ],
        'times' => ['atLeast' => 2],
    ]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

LIQUID {% endraw %}

**REST API**

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/clear?type=log"
curl "http://localhost:1080/v1/pets"
curl "http://localhost:1080/v1/pets"
-->

This example fetches the spec from GitHub:

```bash nocheck
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
    },
    "times": {
        "atLeast": 2
    }
}'
```

<!-- example-setup
curl -f -X PUT "http://localhost:1080/mockserver/verify" -d '{"httpRequest": {"specUrlOrPayload": {"openapi":"3.0.0","info":{"version":"1.0.0","title":"Swagger Petstore","license":{"name":"MIT"}},"servers":[{"url":"http://petstore.swagger.io/v1"}],"paths":{"/pets":{"get":{"summary":"List all pets","operationId":"listPets","tags":["pets"],"parameters":[{"name":"limit","in":"query","description":"How many items to return at one time (max 100)","required":false,"schema":{"type":"integer","format":"int32"}}],"responses":{"200":{"description":"A paged array of pets","headers":{"x-next":{"description":"A link to the next page of responses","schema":{"type":"string"}}},"content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pets"}}}},"500":{"description":"unexpected error","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Error"}}}},"default":{"description":"unexpected error","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Error"}}}}}},"post":{"summary":"Create a pet","operationId":"createPets","tags":["pets"],"requestBody":{"description":"a pet","required":true,"content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"}},"*/*":{"schema":{"$ref":"#/components/schemas/Pet"}}}},"responses":{"201":{"description":"Null response"},"400":{"description":"unexpected error","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Error"}}}},"500":{"description":"unexpected error","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Error"}}}},"default":{"description":"unexpected error","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Error"}}}}}}},"/pets/{petId}":{"get":{"summary":"Info for a specific pet","operationId":"showPetById","tags":["pets"],"parameters":[{"name":"petId","in":"path","required":true,"description":"The id of the pet to retrieve","schema":{"type":"string"}},{"in":"header","name":"X-Request-ID","schema":{"type":"string","format":"uuid"},"required":true}],"responses":{"200":{"description":"Expected response to a valid request","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"}}}},"400":{"description":"unexpected error","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Error"}}}},"500":{"description":"unexpected error","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Error"}}}},"default":{"description":"unexpected error","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Error"}}}}}}},"/some/path":{"get":{"summary":"Additional request with extra matchers","operationId":"somePath","tags":["pets"],"parameters":[{"name":"limit","in":"query","description":"How many items to return at one time (max 100)","required":false,"schema":{"type":"integer","format":"int32"}},{"in":"header","name":"X-Request-ID","schema":{"type":"string","format":"uuid"},"required":true}],"responses":{"200":{"description":"Expected response to a valid request","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"}}}},"default":{"description":"unexpected error","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Error"}}}}}}}},"components":{"schemas":{"Pet":{"type":"object","required":["id","name"],"properties":{"id":{"type":"integer","format":"int64"},"name":{"type":"string"},"tag":{"type":"string"}}},"Pets":{"type":"array","items":{"$ref":"#/components/schemas/Pet"}},"Error":{"type":"object","required":["code","message"],"properties":{"code":{"type":"integer","format":"int32"},"message":{"type":"string"}}}}}}}, "times": {"atLeast": 2}}'
-->

<!-- /tabs -->

### Verify requests received at exactly once by openapi and operation

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        openAPI(
            "org/mockserver/openapi/openapi_petstore_example.json",
            "showPetById"
        ),
        VerificationTimes.once()
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .verify(
        {
            'specUrlOrPayload': 'org/mockserver/openapi/openapi_petstore_example.json',
            'operationId': 'showPetById'
        }, 1, 1)
    .then(
        function () {
            console.log("request found exactly 1 time");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
import requests

# OpenAPI matchers are not supported in the Python client verify method;
# use the REST API directly
requests.put("http://localhost:1080/mockserver/verify", json={
    "httpRequest": {
        "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
        "operationId": "showPetById"
    },
    "times": {
        "atLeast": 1,
        "atMost": 1
    }
})
```

> [!WARNING]
> **Differs from MockServer.** `org/mockserver/openapi/openapi_petstore_example.json` is a class-path resource:
> MockServer reads it from its JVM's class path. This server reads class-path resources only from the roots
> `mockServer.classPath` names, which the [Java launcher](../java-launcher.md) sets from the test JVM's class path;
> otherwise give a file path or a URL. See [the divergences](../divergences.md) ("Where class-path resources come
> from"). The example check does not run this block, for that reason.

**Ruby**

```ruby
require 'net/http'
require 'json'

# OpenAPI matchers are not supported in the Ruby client verify method;
# use the REST API directly
uri = URI("http://localhost:1080/mockserver/verify")
req = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
req.body = JSON.generate({
    "httpRequest" => {
        "specUrlOrPayload" => "org/mockserver/openapi/openapi_petstore_example.json",
        "operationId" => "showPetById"
    },
    "times" => { "atLeast" => 1, "atMost" => 1 }
})
Net::HTTP.start(uri.host, uri.port) { |http| http.request(req) }
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    // OpenAPI matchers are not supported in the Go client;
    // use the REST API directly
    body := []byte(`{
    "httpRequest": {
        "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
        "operationId": "showPetById"
    },
    "times": {
        "atLeast": 1,
        "atMost": 1
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/verify",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// OpenAPI matchers are not supported in the .NET client;
// use the REST API directly
using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""specUrlOrPayload"": ""org/mockserver/openapi/openapi_petstore_example.json"",
        ""operationId"": ""showPetById""
    },
    ""times"": {
        ""atLeast"": 1,
        ""atMost"": 1
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/verify",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

// OpenAPI matchers are not supported in the Rust client;
// use the REST API directly
let client = Client::new();
let body = r#"{
    "httpRequest": {
        "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
        "operationId": "showPetById"
    },
    "times": {
        "atLeast": 1,
        "atMost": 1
    }
}"#;
client.put("http://localhost:1080/mockserver/verify")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

LIQUID {% raw %}

```php
// OpenAPI matchers are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/verify');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([
        'httpRequest' => [
            'specUrlOrPayload' => 'org/mockserver/openapi/openapi_petstore_example.json',
            'operationId' => 'showPetById',
        ],
        'times' => ['atLeast' => 1, 'atMost' => 1],
    ]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

LIQUID {% endraw %}

**REST API**

```bash nocheck
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
        "operationId": "showPetById"
    },
    "times": {
        "atLeast": 1,
        "atMost": 1
    }
}'
```

<!-- /tabs -->

### Verify requests received at exactly once by expectation id

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        "31e4ca35-66c6-4645-afeb-6e66c4ca0559",
        VerificationTimes.once()
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .verifyById(
        {
            'id': '31e4ca35-66c6-4645-afeb-6e66c4ca0559'
        }, 1, 1)
    .then(
        function () {
            console.log("request found exactly 1 time");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
import requests

# verify by expectation ID is not supported in the Python client;
# use the REST API directly
requests.put("http://localhost:1080/mockserver/verify", json={
    "expectationId": {
        "id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"
    }
})
```

**Ruby**

```ruby
require 'net/http'
require 'json'

# verify by expectation ID is not supported in the Ruby client;
# use the REST API directly
uri = URI("http://localhost:1080/mockserver/verify")
req = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
req.body = JSON.generate({
    "expectationId" => {
        "id" => "31e4ca35-66c6-4645-afeb-6e66c4ca0559"
    }
})
Net::HTTP.start(uri.host, uri.port) { |http| http.request(req) }
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    // verify by expectation ID is not supported in the Go client;
    // use the REST API directly
    body := []byte(`{"expectationId": {"id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"}}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/verify",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// verify by expectation ID is not supported in the .NET client;
// use the REST API directly
using var httpClient = new HttpClient();
var json = @"{""expectationId"": {""id"": ""31e4ca35-66c6-4645-afeb-6e66c4ca0559""}}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/verify",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

// verify by expectation ID is not supported in the Rust client;
// use the REST API directly
let client = Client::new();
client.put("http://localhost:1080/mockserver/verify")
    .header("Content-Type", "application/json")
    .body(r#"{"expectationId": {"id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"}}"#.to_string())
    .send()
    .unwrap();
```

**PHP**

LIQUID {% raw %}

```php
// verify by expectation ID is not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/verify');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode(['expectationId' => ['id' => '31e4ca35-66c6-4645-afeb-6e66c4ca0559']]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

LIQUID {% endraw %}

**REST API**

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/expectation" -d '{ "id" : "31e4ca35-66c6-4645-afeb-6e66c4ca0559", "httpRequest" : { "path" : "/some/expectation" }, "httpResponse" : { "body" : "some_response_body" } }'
curl "http://localhost:1080/some/expectation"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "expectationId": {
        "id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"
    }
}'
```

<!-- /tabs -->

### Verify requests never received

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/some/path"),
        VerificationTimes.exactly(0)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verify(
    {
      'path': '/some/path'
    }, 0, 0)
  .then(
    function () {
      console.log("request found zero times");
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest, VerificationTimes

client = MockServerClient("localhost", 1080)
client.verify(
    HttpRequest(path="/some/path"),
    VerificationTimes.exactly(0)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify(
    MockServer::HttpRequest.new(path: '/some/path'),
    times: MockServer::VerificationTimes.at_most(0)
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.Verify(
    mockserver.Request().Path("/some/path"),
    mockserver.AtMost(0),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Verify(
    HttpRequest.Request().WithPath("/some/path"),
    VerificationTimes.AtMostTimes(0)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify(
    HttpRequest::new().path("/some/path"),
    VerificationTimes::exactly(0),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\VerificationTimes;

$client = new MockServerClient('localhost', 1080);
$client->verify(
    HttpRequest::request()->path('/some/path'),
    VerificationTimes::exactly(0)
);
```

**REST API**

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/clear?type=log"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "path": "/some/path"
    },
    "times": {
        "atMost": 0
    }
}'
```

<!-- /tabs -->

### Verify no requests received at all (zero interactions)

Unlike *verify requests never received* above (which checks a specific request matcher was matched zero times),
`verifyZeroInteractions()` verifies that **no requests of any kind** have been received by the server. It is equivalent
to verifying a match-all request matcher with `exactly(0)`.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verifyZeroInteractions();
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verifyZeroInteractions()
  .then(
    function () {
      console.log("no requests received");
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
client.verify_zero_interactions()
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify_zero_interactions
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
// verify that no requests were received
err := client.Verify(
    mockserver.Request(),
    mockserver.AtMost(0),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
// verify that no requests were received
client.Verify(
    HttpRequest.Request(),
    VerificationTimes.AtMostTimes(0)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
// verify that no requests were received
client.verify(
    HttpRequest::new(),
    VerificationTimes::at_most(0),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\VerificationTimes;

$client = new MockServerClient('localhost', 1080);
// verify that no requests were received
$client->verify(
    HttpRequest::request(),
    VerificationTimes::exactly(0)
);
```

**REST API**

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/reset"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {},
    "times": {
        "atMost": 0
    }
}'
```

<!-- /tabs -->

## Verifying responses

The server can verify the **responses** it recorded from proxied or forwarded upstream systems, or from the
expectations it served. This is especially useful when it acts as a **proxy in front of a system under test (SUT)** —
you can assert not only that the right requests were sent, but that the SUT returned the expected responses.

When a **response matcher** is part of a verification, the server switches from counting received requests to
counting **recorded request-response pairs** whose response matches. The response matcher can match by:

- **Status code** — exact match (e.g., `200`, `404`), or a **status-code range / operator** using the `statusCodeRange`
  field:
  - **Class range**: `"2XX"` matches 200–299, `"5xx"` matches 500–599 (case-insensitive).
  - **Numeric operator**: `">= 400"`, `"> 200"`, `"< 300"`, `"<= 204"`, `"== 201"`.
  - When `statusCodeRange` is set it takes priority over an exact `statusCode`.
- **Reason phrase** — string or regex match. When the `matchExactCase` configuration property is enabled, this
  comparison is case-sensitive (matching the request-side behaviour for path and method).
- **Headers** — same header matching as request matchers (subset match, multi-value, notted values supported).
- **Cookies** — structured cookie matching (subset match, extra cookies allowed, notted values supported), the same as
  request cookie matching.
- **Body** — the same body matchers available for request bodies: JSON, JSON Schema, JSONPath, XML, XML Schema, XPath,
  regex, sub-string, form parameters, multipart, binary, etc., with the same options (such as `not`, `subString` and
  `matchType`). An `optional` body template matches a response with no body. In Java, set any of these with
  `response().withBodyMatching(...)`, for example `response().withBodyMatching(regex("order-[0-9]+"))`; such a response
  can only be used to verify, not returned by an expectation.

If both a request matcher and a response matcher are given, **both must match the same recorded exchange**.
`VerificationTimes` (`atLeast`, `atMost`, `exactly`; exactly once when no `times` is given) applies to the count of matching pairs, exactly like request
verification.

**REST API:** `PUT /mockserver/verify` with body `{ "httpRequest": {...}, "httpResponse": {...}, "times": {...} }`.
It answers `202` on a pass, or `406` with a `"Response not found ..."` error message on failure. The request matcher is
optional — omit it to match responses regardless of which request produced them.

### Verify response with request and response matcher

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/some/path"),
        response()
            .withStatusCode(200)
            .withBody(json("{\"status\": \"ok\"}")),
        VerificationTimes.atLeast(1)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verify(
    {
      'path': '/some/path'
    },
    {
      'statusCode': 200,
      'body': JSON.stringify({status: 'ok'})
    }, 1)
  .then(
    function () {
      console.log("matching request-response pair found at least once");
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest, HttpResponse, VerificationTimes

client = MockServerClient("localhost", 1080)
client.verify(
    HttpRequest(path="/some/path"),
    VerificationTimes.at_least(1),
    response=HttpResponse(status_code=200, body='{"status": "ok"}')
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify(
    MockServer::HttpRequest.new(path: '/some/path'),
    response: MockServer::HttpResponse.new(status_code: 200, body: '{"status": "ok"}'),
    times: MockServer::VerificationTimes.at_least(1)
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.VerifyResponse(
    mockserver.Request().Path("/some/path"),
    mockserver.Response().StatusCode(200).Body(`{"status": "ok"}`),
    mockserver.AtLeast(1),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Verify(
    HttpRequest.Request().WithPath("/some/path"),
    HttpResponse.Response().WithStatusCode(200).WithBody("{\"status\": \"ok\"}"),
    VerificationTimes.AtLeastTimes(1)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify_request_and_response(
    HttpRequest::new().path("/some/path"),
    HttpResponse::new().status_code(200).body(r#"{"status": "ok"}"#),
    VerificationTimes::at_least(1),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\VerificationTimes;

$client = new MockServerClient('localhost', 1080);
$client->verifyRequestAndResponse(
    HttpRequest::request()->path('/some/path'),
    HttpResponse::response()->statusCode(200)->body('{"status": "ok"}'),
    VerificationTimes::atLeast(1)
);
```

**REST API**

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/expectation" -d '{ "httpRequest" : { "path" : "/some/path" }, "httpResponse" : { "statusCode" : 200, "headers" : { "Content-Type" : [ "application/json" ] }, "body" : "{\"status\": \"ok\"}" } }'
curl "http://localhost:1080/some/path"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "path": "/some/path"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\": \"ok\"}"
    },
    "times": {
        "atLeast": 1
    }
}'
```

<!-- /tabs -->

### Verify response without request matcher (response-only)

When no request matcher is given, the server matches responses from **all** recorded request-response pairs. This is
useful when you want to verify that a particular response was returned regardless of which request produced it.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        response()
            .withStatusCode(200)
            .withHeaders(
                header("Content-Type", "application/json")
            ),
        VerificationTimes.atLeast(1)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verify(
    null,
    {
      'statusCode': 200,
      'headers': {
        'Content-Type': ['application/json']
      }
    }, 1)
  .then(
    function () {
      console.log("matching response found at least once");
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpResponse, VerificationTimes

client = MockServerClient("localhost", 1080)
client.verify(
    response=HttpResponse(status_code=200, headers={"Content-Type": "application/json"}),
    times=VerificationTimes.at_least(1)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify(
    response: MockServer::HttpResponse.new(
        status_code: 200,
        headers: { 'Content-Type' => 'application/json' }
    ),
    times: MockServer::VerificationTimes.at_least(1)
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.VerifyResponse(
    nil,
    mockserver.Response().StatusCode(200).
        Header("Content-Type", "application/json"),
    mockserver.AtLeast(1),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Verify(
    null,
    HttpResponse.Response().WithStatusCode(200)
        .WithHeader("Content-Type", "application/json"),
    VerificationTimes.AtLeastTimes(1)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpResponse, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify_response(
    HttpResponse::new().status_code(200)
        .header("Content-Type", "application/json"),
    VerificationTimes::at_least(1),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpResponse;
use MockServer\VerificationTimes;

$client = new MockServerClient('localhost', 1080);
$client->verifyResponse(
    HttpResponse::response()->statusCode(200)
        ->header('Content-Type', 'application/json'),
    VerificationTimes::atLeast(1)
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpResponse": {
        "statusCode": 200,
        "headers": {
            "Content-Type": ["application/json"]
        }
    },
    "times": {
        "atLeast": 1
    }
}'
```

<!-- /tabs -->

### Verify response body matches JSON Schema

Response body matchers support the same matching types as request body matchers, including JSON Schema. This example
verifies that a response was recorded whose body conforms to a given JSON Schema.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/api/users"),
        response()
            .withStatusCode(200)
            .withBodyMatching(jsonSchema("{" +
                "  \"type\": \"object\"," +
                "  \"required\": [\"id\", \"name\"]," +
                "  \"properties\": {" +
                "    \"id\": { \"type\": \"integer\" }," +
                "    \"name\": { \"type\": \"string\" }" +
                "  }" +
                "}")),
        VerificationTimes.atLeast(1)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verifyRequestAndResponse(
    {
      'path': '/api/users'
    },
    {
      'statusCode': 200,
      'body': {
        'type': 'JSON_SCHEMA',
        'jsonSchema': JSON.stringify({
          type: 'object',
          required: ['id', 'name'],
          properties: {
            id: {type: 'integer'},
            name: {type: 'string'}
          }
        })
      }
    }, 1)
  .then(
    function () {
      console.log("matching request-response pair found at least once");
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest, HttpResponse, VerificationTimes

client = MockServerClient("localhost", 1080)
client.verify(
    HttpRequest(path="/api/users"),
    VerificationTimes.at_least(1),
    response=HttpResponse(
        status_code=200,
        body={
            "type": "JSON_SCHEMA",
            "jsonSchema": "{\"type\":\"object\",\"required\":[\"id\",\"name\"],\"properties\":{\"id\":{\"type\":\"integer\"},\"name\":{\"type\":\"string\"}}}"
        }
    )
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify(
    MockServer::HttpRequest.new(path: '/api/users'),
    times: MockServer::VerificationTimes.at_least(1),
    response: MockServer::HttpResponse.new(
        status_code: 200,
        body: {
            'type' => 'JSON_SCHEMA',
            'jsonSchema' => '{"type":"object","required":["id","name"],"properties":{"id":{"type":"integer"},"name":{"type":"string"}}}'
        }
    )
)
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    // the Go ResponseBuilder body is a plain string, so a JSON_SCHEMA
    // response-body matcher is sent via the REST API directly
    body := []byte(`{
    "httpRequest": {
        "path": "/api/users"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": {
            "type": "JSON_SCHEMA",
            "jsonSchema": "{\"type\":\"object\",\"required\":[\"id\",\"name\"],\"properties\":{\"id\":{\"type\":\"integer\"},\"name\":{\"type\":\"string\"}}}"
        }
    },
    "times": {
        "atLeast": 1
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/verify",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Collections.Generic;
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Verify(
    HttpRequest.Request().WithPath("/api/users"),
    new HttpResponse
    {
        StatusCode = 200,
        Body = new Dictionary<string, object>
        {
            ["type"] = "JSON_SCHEMA",
            ["jsonSchema"] = "{\"type\":\"object\",\"required\":[\"id\",\"name\"],\"properties\":{\"id\":{\"type\":\"integer\"},\"name\":{\"type\":\"string\"}}}"
        }
    },
    VerificationTimes.AtLeastTimes(1)
);
```

**Rust**

```rust
use reqwest::blocking::Client;

// the Rust HttpResponse body is a plain string, so a JSON_SCHEMA
// response-body matcher is sent via the REST API directly
let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/users"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": {
            "type": "JSON_SCHEMA",
            "jsonSchema": "{\"type\":\"object\",\"required\":[\"id\",\"name\"],\"properties\":{\"id\":{\"type\":\"integer\"},\"name\":{\"type\":\"string\"}}}"
        }
    },
    "times": {
        "atLeast": 1
    }
}"#;
client.put("http://localhost:1080/mockserver/verify")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

```php
// the PHP HttpResponse body() setter takes a string, so a JSON_SCHEMA
// response-body matcher is sent via the REST API directly
$json = json_encode([
    'httpRequest' => ['path' => '/api/users'],
    'httpResponse' => [
        'statusCode' => 200,
        'body' => [
            'type' => 'JSON_SCHEMA',
            'jsonSchema' => '{"type":"object","required":["id","name"],"properties":{"id":{"type":"integer"},"name":{"type":"string"}}}',
        ],
    ],
    'times' => ['atLeast' => 1],
]);

$ch = curl_init('http://localhost:1080/mockserver/verify');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => 'PUT',
    CURLOPT_POSTFIELDS     => $json,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
curl_close($ch);
```

**REST API**

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/expectation" -d '{ "httpRequest" : { "path" : "/api/users" }, "httpResponse" : { "statusCode" : 200, "body" : { "type" : "JSON", "json" : { "id" : 1, "name" : "Ada" } } } }'
curl "http://localhost:1080/api/users"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "path": "/api/users"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": {
            "type": "JSON_SCHEMA",
            "jsonSchema": "{\"type\":\"object\",\"required\":[\"id\",\"name\"],\"properties\":{\"id\":{\"type\":\"integer\"},\"name\":{\"type\":\"string\"}}}"
        }
    },
    "times": {
        "atLeast": 1
    }
}'
```

<!-- /tabs -->

## Verifying request sequences

Verify that a sequence of requests has been received in the specified order with a **verification sequence**. Each
request in the sequence is verified to have been received at least once, in the exact order given.

### Verify request sequence received

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/some/path/one"),
        request()
            .withPath("/some/path/two"),
        request()
            .withPath("/some/path/three")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verifySequence(
    {
      'path': '/some/path/one'
    },
    {
      'path': '/some/path/two'
    },
    {
      'path': '/some/path/three'
    }
  )
  .then(
    function () {
      console.log("request sequence found in the order specified");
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
client.verify_sequence(
    HttpRequest(path="/some/path/one"),
    HttpRequest(path="/some/path/two"),
    HttpRequest(path="/some/path/three"),
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify_sequence(
    MockServer::HttpRequest.new(path: '/some/path/one'),
    MockServer::HttpRequest.new(path: '/some/path/two'),
    MockServer::HttpRequest.new(path: '/some/path/three'),
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.VerifySequence(
    mockserver.Request().Path("/some/path/one"),
    mockserver.Request().Path("/some/path/two"),
    mockserver.Request().Path("/some/path/three"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.VerifySequence(
    HttpRequest.Request().WithPath("/some/path/one"),
    HttpRequest.Request().WithPath("/some/path/two"),
    HttpRequest.Request().WithPath("/some/path/three")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify_sequence(vec![
    HttpRequest::new().path("/some/path/one"),
    HttpRequest::new().path("/some/path/two"),
    HttpRequest::new().path("/some/path/three"),
]).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$client->verifySequence(
    HttpRequest::request()->path('/some/path/one'),
    HttpRequest::request()->path('/some/path/two'),
    HttpRequest::request()->path('/some/path/three')
);
```

**REST API**

<!-- example-setup
curl "http://localhost:1080/some/path/one"
curl "http://localhost:1080/some/path/two"
curl "http://localhost:1080/some/path/three"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verifySequence" -d '{
   "httpRequests":[
      {
         "path":"/some/path/one"
      },
      {
         "path":"/some/path/two"
      },
      {
         "path":"/some/path/three"
      }
   ]
}'
```

<!-- /tabs -->

### Verify request sequence received using openapi

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/status"),
        openAPI(
            "org/mockserver/openapi/openapi_petstore_example.json",
            "listPets"
        ),
        openAPI(
            "org/mockserver/openapi/openapi_petstore_example.json",
            "showPetById"
        )
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .verifySequence(
        {
            'path': '/status'
        },
        {
            'specUrlOrPayload': 'org/mockserver/openapi/openapi_petstore_example.json',
            'operationId': 'listPets'
        },
        {
            'specUrlOrPayload': 'org/mockserver/openapi/openapi_petstore_example.json',
            'operationId': 'showPetById'
        }
    )
    .then(
        function () {
            console.log("request sequence found in the order specified");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
import requests

# OpenAPI matchers in verification sequences are not supported in the
# Python client; use the REST API directly
requests.put("http://localhost:1080/mockserver/verifySequence", json={
    "httpRequests": [
        {"path": "/status"},
        {
            "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
            "operationId": "listPets"
        },
        {
            "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
            "operationId": "showPetById"
        }
    ]
})
```

**Ruby**

```ruby
require 'net/http'
require 'json'

# OpenAPI matchers in verification sequences are not supported in the
# Ruby client; use the REST API directly
uri = URI("http://localhost:1080/mockserver/verifySequence")
req = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
req.body = JSON.generate({
    "httpRequests" => [
        { "path" => "/status" },
        {
            "specUrlOrPayload" => "org/mockserver/openapi/openapi_petstore_example.json",
            "operationId" => "listPets"
        },
        {
            "specUrlOrPayload" => "org/mockserver/openapi/openapi_petstore_example.json",
            "operationId" => "showPetById"
        }
    ]
})
Net::HTTP.start(uri.host, uri.port) { |http| http.request(req) }
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    // OpenAPI matchers are not supported in the Go client;
    // use the REST API directly
    body := []byte(`{
   "httpRequests":[
      {"path": "/status"},
      {
         "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
         "operationId": "listPets"
      },
      {
         "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
         "operationId": "showPetById"
      }
   ]
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/verifySequence",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// OpenAPI matchers are not supported in the .NET client;
// use the REST API directly
using var httpClient = new HttpClient();
var json = @"{
   ""httpRequests"":[
      {""path"": ""/status""},
      {
         ""specUrlOrPayload"": ""org/mockserver/openapi/openapi_petstore_example.json"",
         ""operationId"": ""listPets""
      },
      {
         ""specUrlOrPayload"": ""org/mockserver/openapi/openapi_petstore_example.json"",
         ""operationId"": ""showPetById""
      }
   ]
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/verifySequence",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

// OpenAPI matchers are not supported in the Rust client;
// use the REST API directly
let client = Client::new();
let body = r#"{
   "httpRequests":[
      {"path": "/status"},
      {
         "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
         "operationId": "listPets"
      },
      {
         "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
         "operationId": "showPetById"
      }
   ]
}"#;
client.put("http://localhost:1080/mockserver/verifySequence")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

LIQUID {% raw %}

```php
// OpenAPI matchers in verification sequences are not supported in the
// PHP client; use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/verifySequence');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([
        'httpRequests' => [
            ['path' => '/status'],
            [
                'specUrlOrPayload' => 'org/mockserver/openapi/openapi_petstore_example.json',
                'operationId' => 'listPets',
            ],
            [
                'specUrlOrPayload' => 'org/mockserver/openapi/openapi_petstore_example.json',
                'operationId' => 'showPetById',
            ],
        ],
    ]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

LIQUID {% endraw %}

**REST API**

```bash nocheck
curl -v -X PUT "http://localhost:1080/mockserver/verifySequence" -d '{
   "httpRequests":[
      {
         "path": "/status"
      },
      {
         "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
         "operationId": "listPets"
      },
      {
         "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json",
         "operationId": "showPetById"
      }
   ]
}'
```

> [!WARNING]
> **Differs from MockServer.** `org/mockserver/openapi/openapi_petstore_example.json` is a class-path resource:
> MockServer reads it from its JVM's class path. This server reads class-path resources only from the roots
> `mockServer.classPath` names, which the [Java launcher](../java-launcher.md) sets from the test JVM's class path;
> otherwise give a file path or a URL. See [the divergences](../divergences.md) ("Where class-path resources come
> from"). The example check does not run this block, for that reason.

<!-- /tabs -->

### Verify request sequence received using expectation ids

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        "31e4ca35-66c6-4645-afeb-6e66c4ca0559",
        "66c6ca35-ca35-66f5-8feb-5e6ac7ca0559",
        "ca3531e4-23c8-ff45-88f5-4ca0c7ca0559"
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .verifySequenceById(
        {
            'id': '31e4ca35-66c6-4645-afeb-6e66c4ca0559'
        },
        {
            'id': '66c6ca35-ca35-66f5-8feb-5e6ac7ca0559'
        },
        {
            'id': 'ca3531e4-23c8-ff45-88f5-4ca0c7ca0559'
        }
    )
    .then(
        function () {
            console.log("request sequence found in the order specified");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
import requests

# verify sequence by expectation IDs is not supported in the Python
# client; use the REST API directly
requests.put("http://localhost:1080/mockserver/verifySequence", json={
    "expectationIds": [
        {"id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"},
        {"id": "66c6ca35-ca35-66f5-8feb-5e6ac7ca0559"},
        {"id": "ca3531e4-23c8-ff45-88f5-4ca0c7ca0559"}
    ]
})
```

**Ruby**

```ruby
require 'net/http'
require 'json'

# verify sequence by expectation IDs is not supported in the Ruby
# client; use the REST API directly
uri = URI("http://localhost:1080/mockserver/verifySequence")
req = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
req.body = JSON.generate({
    "expectationIds" => [
        { "id" => "31e4ca35-66c6-4645-afeb-6e66c4ca0559" },
        { "id" => "66c6ca35-ca35-66f5-8feb-5e6ac7ca0559" },
        { "id" => "ca3531e4-23c8-ff45-88f5-4ca0c7ca0559" }
    ]
})
Net::HTTP.start(uri.host, uri.port) { |http| http.request(req) }
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    // verify sequence by expectation IDs is not supported in the Go
    // client; use the REST API directly
    body := []byte(`{
    "expectationIds": [
        {"id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"},
        {"id": "66c6ca35-ca35-66f5-8feb-5e6ac7ca0559"},
        {"id": "ca3531e4-23c8-ff45-88f5-4ca0c7ca0559"}
    ]
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/verifySequence",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// verify sequence by expectation IDs is not supported in the .NET
// client; use the REST API directly
using var httpClient = new HttpClient();
var json = @"{
    ""expectationIds"": [
        {""id"": ""31e4ca35-66c6-4645-afeb-6e66c4ca0559""},
        {""id"": ""66c6ca35-ca35-66f5-8feb-5e6ac7ca0559""},
        {""id"": ""ca3531e4-23c8-ff45-88f5-4ca0c7ca0559""}
    ]
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/verifySequence",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

// verify sequence by expectation IDs is not supported in the Rust
// client; use the REST API directly
let client = Client::new();
let body = r#"{
    "expectationIds": [
        {"id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"},
        {"id": "66c6ca35-ca35-66f5-8feb-5e6ac7ca0559"},
        {"id": "ca3531e4-23c8-ff45-88f5-4ca0c7ca0559"}
    ]
}"#;
client.put("http://localhost:1080/mockserver/verifySequence")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

LIQUID {% raw %}

```php
// verify sequence by expectation IDs is not supported in the PHP
// client; use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/verifySequence');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([
        'expectationIds' => [
            ['id' => '31e4ca35-66c6-4645-afeb-6e66c4ca0559'],
            ['id' => '66c6ca35-ca35-66f5-8feb-5e6ac7ca0559'],
            ['id' => 'ca3531e4-23c8-ff45-88f5-4ca0c7ca0559'],
        ],
    ]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

LIQUID {% endraw %}

**REST API**

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/reset"
curl -X PUT "http://localhost:1080/mockserver/expectation" -d '[ { "id" : "31e4ca35-66c6-4645-afeb-6e66c4ca0559", "httpRequest" : { "path" : "/one" }, "httpResponse" : { "body" : "one" } }, { "id" : "66c6ca35-ca35-66f5-8feb-5e6ac7ca0559", "httpRequest" : { "path" : "/two" }, "httpResponse" : { "body" : "two" } }, { "id" : "ca3531e4-23c8-ff45-88f5-4ca0c7ca0559", "httpRequest" : { "path" : "/three" }, "httpResponse" : { "body" : "three" } } ]'
curl "http://localhost:1080/one"
curl "http://localhost:1080/two"
curl "http://localhost:1080/three"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verifySequence" -d '{
    "expectationIds": [
        {
            "id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"
        },
        {
            "id": "66c6ca35-ca35-66f5-8feb-5e6ac7ca0559"
        },
        {
            "id": "ca3531e4-23c8-ff45-88f5-4ca0c7ca0559"
        }
    ]
}'
```

<!-- /tabs -->

### Verify request and response sequence received

You can verify that a sequence of request-response **pairs** was recorded in order. Each step in the sequence can
include a request matcher, a response matcher, or both. The `httpRequests` and `httpResponses` arrays are matched by
index — `httpRequests[0]` is paired with `httpResponses[0]`, and so on. Either array element can be omitted (or null) to
act as a wildcard for that side of the pair.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        verificationSequence()
            .withRequests(
                request().withPath("/api/login"),
                request().withPath("/api/data")
            )
            .withResponses(
                response().withStatusCode(200),
                response().withStatusCode(200)
                    .withBody(json("{\"result\": \"success\"}"))
            )
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .verifySequence(
        {
            httpRequests: [
                { 'path': '/api/login' },
                { 'path': '/api/data' }
            ],
            httpResponses: [
                { 'statusCode': 200 },
                { 'statusCode': 200, 'body': JSON.stringify({result: 'success'}) }
            ]
        }
    )
    .then(
        function () {
            console.log("request-response sequence found in the order specified");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest, HttpResponse

client = MockServerClient("localhost", 1080)
client.verify_sequence(
    HttpRequest(path="/api/login"),
    HttpRequest(path="/api/data"),
    responses=[
        HttpResponse(status_code=200),
        HttpResponse(status_code=200, body='{"result": "success"}'),
    ]
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify_sequence(
    MockServer::HttpRequest.new(path: '/api/login'),
    MockServer::HttpRequest.new(path: '/api/data'),
    responses: [
        MockServer::HttpResponse.new(status_code: 200),
        MockServer::HttpResponse.new(status_code: 200, body: '{"result": "success"}'),
    ]
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.VerifyResponseSequence(
    []*mockserver.RequestBuilder{
        mockserver.Request().Path("/api/login"),
        mockserver.Request().Path("/api/data"),
    },
    []*mockserver.ResponseBuilder{
        mockserver.Response().StatusCode(200),
        mockserver.Response().StatusCode(200).Body(`{"result": "success"}`),
    },
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.VerifySequence(
    new HttpRequest[] {
        HttpRequest.Request().WithPath("/api/login"),
        HttpRequest.Request().WithPath("/api/data")
    },
    new HttpResponse[] {
        HttpResponse.Response().WithStatusCode(200),
        HttpResponse.Response().WithStatusCode(200).WithBody("{\"result\": \"success\"}")
    }
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify_sequence_with_responses(
    vec![
        HttpRequest::new().path("/api/login"),
        HttpRequest::new().path("/api/data"),
    ],
    vec![
        HttpResponse::new().status_code(200),
        HttpResponse::new().status_code(200).body(r#"{"result": "success"}"#),
    ],
).unwrap();
```

**PHP**

LIQUID {% raw %}

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;

$client = new MockServerClient('localhost', 1080);
$client->verifySequenceWithResponses(
    [
        HttpRequest::request()->path('/api/login'),
        HttpRequest::request()->path('/api/data'),
    ],
    [
        HttpResponse::response()->statusCode(200),
        HttpResponse::response()->statusCode(200)->body('{"result": "success"}'),
    ]
);
```

LIQUID {% endraw %}

**REST API**

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/expectation" -d '[ { "httpRequest" : { "path" : "/api/login" }, "httpResponse" : { "statusCode" : 200 } }, { "httpRequest" : { "path" : "/api/data" }, "httpResponse" : { "statusCode" : 200, "body" : "{\"result\": \"success\"}" } } ]'
curl "http://localhost:1080/api/login"
curl "http://localhost:1080/api/data"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verifySequence" -d '{
    "httpRequests": [
        {
            "path": "/api/login"
        },
        {
            "path": "/api/data"
        }
    ],
    "httpResponses": [
        {
            "statusCode": 200
        },
        {
            "statusCode": 200,
            "body": "{\"result\": \"success\"}"
        }
    ]
}'
```

<!-- /tabs -->

---

*Derived from MockServer's documentation, [Verifying Requests & Responses](https://www.mock-server.com/mock_server/verification.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
