# Getting started

Using mock-server follows four steps:

0. [Start the server](#0-start-the-server).
1. [Set up expectations](#1-set-up-expectations): which requests to match, and what to answer.
2. [Run your test scenarios](#2-run-your-test-scenarios) against it.
3. [Verify requests](#3-verify-requests): check that your code sent what it should have.

Most of the work is in step 1. An expectation **matches** a request (by method, path, query, headers, cookies or
body, or by an OpenAPI operation), takes an **action** (a response, a forward, a callback or an error), and can be
**sequenced**: matched in order, a percentage of the time, or as one step of a stateful scenario. This page shows the
first example of each; [Creating expectations](creating-expectations.md) and [Verification](verification.md) hold every one.

![Mocking service dependencies with mock-server](../../site/src/assets/upstream/system_under_test_with_mockserver_cropped.png)

## 0. Start the server

The fastest way to run mock-server is its image. The server mocks and proxies HTTP and HTTPS on one port, `1080` by
default:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

or, built from this repository ([Installation](installation.md#build-the-binary)), the binary itself:

```sh
target/release/mock-server run -p 1080
```

Confirm it is up; the status endpoint answers `200` once the server is ready:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

> [!WARNING]
> **Not in this server.** MockServer's other one-line starts, `npx -p mockserver-node mockserver run` and
> `brew install mockserver`, download and run Java MockServer, not this server; neither has a package of
> mock-server.

### Ways to run it

mock-server can be run ([Running the server](running.md) covers each way):

- as a **container**, in any environment with Docker ([Installation](installation.md#run-the-image));
- through **its Helm chart**, `oci://quay.io/oxidestack/charts/mock-server`, in any Kubernetes cluster; MockServer's
  own chart runs this image too ([Helm and Kubernetes](kubernetes.md));
- from the **command line**, as a stand-alone process, the binary above;
- as a throwaway **Testcontainers** container, started and stopped by your test run, with MockServer's
  Testcontainers module ([Testcontainers](testcontainers.md));
- **from Java tests through MockServer's own API**: `ClientAndServer`, the JUnit 4 `@Rule`, the JUnit 5
  `@ExtendWith` extension and the Spring `@MockServerTest` listener, with the
  [Java launcher](../java-launcher.md) in place of `mockserver-netty`: the same classes, starting this server as a
  process;
- as a shared, **centralised deployment** used by several teams or pipelines.

> [!WARNING]
> **Not in this server.** MockServer also runs in-process without an HTTP server (requests passed as Java method
> calls, for example in AWS Lambda), as a Maven plugin, as a Node.js module or Grunt plugin (`mockserver-node`), as a
> deployable WAR, and as the binary bundle its Node, Python, Ruby, Go, .NET and Rust clients can download. Each of
> those starts Java MockServer. Against this server, use the image or the binary, and the clients only as clients.

Every way above serves the control plane (the REST API under `/mockserver/`) and the data plane (the requests your
code sends) on the one port, over HTTP, HTTPS or SOCKS.

[Fast tests](fast-tests.md) says how to keep a test suite quick: one server per suite with a `reset` between tests, container reuse,
memory limits.

### Where to get it

- the **container image**, `quay.io/oxidestack/mock-server`, mirrored to `ghcr.io/oxidestack/mock-server`
  ([Installation](installation.md#run-the-image));
- the **source**, which builds the binary ([Installation](installation.md#build-the-binary));
- the **Helm chart**, published with each release, and mirrored to ghcr.io ([Helm and Kubernetes](kubernetes.md));
- the **Java launcher**, built from this repository (`make java-launcher`); it is not published yet.

## 1. Set up expectations

An expectation tells the server what to answer to which request. This one answers a login `POST` with a redirect and
a session cookie. Every client of MockServer's sets it up the same way, as does the REST API; the
[API reference](api.md) lists the endpoints. An expectation can also run webhooks or callbacks before or after its
response: [Before and after actions](before-and-after-actions.md) covers mirroring, fan-out, shadow and gating.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withMethod("POST")
            .withPath("/login")
            .withBody("{username: 'foo', password: 'bar'}")
    )
    .respond(
        response()
            .withStatusCode(302)
            .withCookie(
                "sessionId", "2By8LOhBmaW5nZXJwcmludCIlMDAzMW"
            )
            .withHeader(
                "Location", "https://www.mock-server.com"
            )
    );
```

The Java examples leave out their static imports; add these when you copy one:

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
```

**JavaScript**

The Node client has two styles. The fluent `when().respond()` style is the recommended one: it mirrors the Java
client and makes the request matcher, times and priority explicit.

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
// Recommended: fluent when().respond() DSL
mockServerClient("localhost", 1080)
    .when({
        method: 'POST',
        path: '/login',
        body: { username: 'foo', password: 'bar' }
    })
    .withTimes(1)
    .withPriority(10)
    .respond({
        statusCode: 302,
        headers: { Location: ['https://www.mock-server.com'] },
        cookies: { sessionId: '2By8LOhBmaW5nZXJwcmludCIlMDAzMW' }
    })
    .then(
        function () { console.log("expectation created"); },
        function (error) { console.log(error); }
    );
```

`.withTimes(n)` limits the expectation to `n` matched requests, `.withTimeToLive({ unlimited: false, timeToLive: 60,
timeUnit: 'SECONDS' })` sets how long it stays active, and `.withPriority(n)` its place in the matching order (the
higher value wins). The terminal actions are `.respond()`, `.forward()`, `.error()` and `.callback()`.

The procedural `mockAnyResponse` style passes the whole expectation as JSON:

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "method": "POST",
        "path": "/login",
        "body": {
            "username": "foo",
            "password": "bar"
        }
    },
    "httpResponse": {
        "statusCode": 302,
        "headers": {
            "Location": [
                "https://www.mock-server.com"
            ]
        },
        "cookies": {
            "sessionId": "2By8LOhBmaW5nZXJwcmludCIlMDAzMW"
        }
    }
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest(
        method="POST",
        path="/login",
        body="{username: 'foo', password: 'bar'}"
    )
).respond(
    HttpResponse(
        status_code=302,
        headers={"Location": ["https://www.mock-server.com"]}
    )
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.when(
  HttpRequest.new(
    method: 'POST',
    path: '/login',
    body: "{username: 'foo', password: 'bar'}"
  )
).respond(
  HttpResponse.new(
    status_code: 302,
    headers: { 'Location' => ['https://www.mock-server.com'] }
  )
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.When(
    mockserver.Request().
        Method("POST").
        Path("/login").
        Body("{username: 'foo', password: 'bar'}"),
).Respond(
    mockserver.Response().
        StatusCode(302).
        Header("Location", "https://www.mock-server.com"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.When(
    HttpRequest.Request()
        .WithMethod("POST")
        .WithPath("/login")
        .WithBody("{username: 'foo', password: 'bar'}")
).Respond(
    HttpResponse.Response()
        .WithStatusCode(302)
        .WithHeader("Location", "https://www.mock-server.com")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.when(
    HttpRequest::new()
        .method("POST")
        .path("/login")
        .body("{username: 'foo', password: 'bar'}"),
).respond(
    HttpResponse::new()
        .status_code(302)
        .header("Location", "https://www.mock-server.com"),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;

$client = new MockServerClient('localhost', 1080);
$client->when(
    HttpRequest::request()
        ->method('POST')
        ->path('/login')
        ->body("{username: 'foo', password: 'bar'}")
)->respond(
    HttpResponse::response()
        ->statusCode(302)
        ->header('Location', 'https://www.mock-server.com')
);
```

**REST API**

```bash status=201
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest" : {
    "method" : "POST",
    "path" : "/login",
    "body" : "{username: '\''foo'\'', password: '\''bar'\''}"
  },
  "httpResponse" : {
    "statusCode" : 302,
    "headers" : {
      "Location" : [ "https://www.mock-server.com" ]
    },
    "cookies" : {
      "sessionId" : "2By8LOhBmaW5nZXJwcmludCIlMDAzMW"
    }
  }
}'
```

<!-- /tabs -->

A request that matches now gets the redirect, with the cookie as a `Set-Cookie` header:

```bash status=302
curl -i -X POST "http://localhost:1080/login" -d "{username: 'foo', password: 'bar'}"
```

The Java client is MockServer's, used unchanged against this server: add the
`org.mock-server:mockserver-client-java-no-dependencies:9.2.0` dependency. The `-no-dependencies` artifact bundles
its dependencies under relocated packages, so it declares no transitive dependencies, which avoids class-path
conflicts and the noise of scanning dependencies it does not use. In Maven:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-client-java-no-dependencies</artifactId>
    <version>9.2.0</version>
</dependency>
```

The other clients come from their languages' registries, as MockServer publishes them.

An expectation holds:

- a **request matcher**, which requests it applies to;
- an **action**, what to do with them: a **response**, a **forward**, a **forward with fallback**, a **callback** or
  an **error**;
- **times** *(optional)*, how many times the action is taken;
- **timeToLive** *(optional)*, how long the expectation stays active;
- **priority** *(optional)*: expectations are matched by priority, highest first, then by creation, earliest first;
- **id** *(optional)*: an expectation sent with the id of an existing one replaces it;
- a **scenario** *(optional)*, for stateful flows whose answer depends on the requests before;
- **httpResponses** *(optional)*, responses to cycle through, in order or at random, one per match.

An **OpenAPI** v3 specification can also create the expectations: one request matcher per operation, each answering
with an example from the specification ([OpenAPI and WSDL](openapi.md)).

### Matching order

Active expectations are matched in the order they were added, when their priority is the same. If an expectation A
is added with `Times.exactly(3)` and then an expectation B with `Times.exactly(2)` and the same request matcher, the
requests get A, A, A, B, B. A priority changes the order: expectations are matched by priority, highest first, then
by creation, earliest first.

A negative priority and a lax request matcher make a default answer: the lax matcher matches every request, and the
low priority makes it the last expectation tried.

### Probabilistic matching

An expectation with a `percentage` (0 to 100) is applied to only that share of the requests its matcher matches. It
simulates intermittent failures, flaky services or A/B tests. With `50`, about half the matching requests get this
expectation and the other half fall through to the next matching expectation, or to the server's default answer.
Without a percentage, or with `100`, it applies to every matching request; with `0`, to none. In Java,
`withPercentage(Integer percentage)` sets it.

### Namespaces

An expectation scoped to a **namespace** (a tenant) matches only requests that carry that namespace, so several teams
or test suites can share one server without their expectations colliding:

```java
new MockServerClient("localhost", 1080)
    .when(request().withMethod("GET").withPath("/account"))
    .withNamespace("team-checkout")
    .respond(response().withStatusCode(200));
```

In JSON the field is `namespace`:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/account" },
  "httpResponse": { "statusCode": 200 },
  "namespace": "team-checkout"
}
```

A request matches a namespaced expectation only when its namespace header (`matchNamespaceHeader`, by default
`X-MockServer-Namespace`) carries exactly that namespace. An expectation without a namespace is global, and matches
whatever namespace a request carries:

```bash status=200,404
curl -i "http://localhost:1080/account" -H "X-MockServer-Namespace: team-checkout"
curl -i "http://localhost:1080/account"
```

### Metadata

An expectation can carry **metadata**: labels of your own, such as an owner, a ticket number or a list of tags. It
is returned when the expectation is retrieved, expectations can be retrieved or cleared by it, and it never changes
which requests an expectation matches. Each key is a string and each value any JSON value. In Java,
`withMetadata(String key, Object value)` or `withMetadata(Map<String, ?> metadata)`:

```java
new MockServerClient("localhost", 1080)
    .when(request().withMethod("GET").withPath("/account"))
    .withMetadata("owner", "team-checkout")
    .withMetadata("ticket", 4211)
    .withMetadata("tags", Arrays.asList("smoke", "checkout"))
    .respond(response().withStatusCode(200));
```

In JSON, a `metadata` object:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/account" },
  "httpResponse": { "statusCode": 200 },
  "metadata": { "owner": "team-checkout", "ticket": 4211, "tags": [ "smoke", "checkout" ] }
}
```

The other clients set it the same way: JavaScript `.withMetadata(key, value)`, Python and Ruby `.with_metadata(...)`,
Go `.WithMetadataEntry(key, value)`, .NET `.WithMetadata(key, value)`, Rust `.metadata_entry(key, value)` and PHP
`->withMetadata([...])`. The dashboard shows an expectation's metadata. Sending an expectation again with the same id
and only its metadata changed updates it in place. Metadata is stored and returned with the expectation, persisted
expectation files included, and counts towards the memory the server allows for expectations: keep it small, and
never put a secret in it.

### Updating expectations

An expectation sent with the `id` of an existing one replaces it. An expectation sent without an id is given a UUID.

### Request matchers and actions

The request matchers (by method, path, path parameters, query parameters, headers, cookies, body, and their string,
regex, JSON schema and negated forms), the body matchers (string, JSON, XML, JSON schema, JsonPath, XPath, GraphQL,
binary), the matchers that combine others, and every action are on [Creating expectations](creating-expectations.md), each with its example in
every client.

## 2. Run your test scenarios

With the server running and the expectations set up, run your application or its test suite, configured to send its
requests to the server, on its port, in place of the real dependencies. The server matches each request against the
expectations and answers as they say.

## 3. Verify requests

The server records every request it receives, matched or proxied, and can verify them and the responses it gave.

What can be verified:

- **The responses of a system under test, while proxying it**: not only that the right requests were sent, but that
  it answered with the expected status, headers and body.
- **Whether a request was forwarded or mocked**: with a disposition, `FORWARDED` counts only the requests proxied
  upstream and `MOCKED` only the ones an expectation answered.
- **Requests that arrive later** (Java client): `verify(request, times, Duration)` polls until a request arrives,
  and `verifyNever(request, Duration)` asserts that none does within a window.
- **All failures at once**: `verifyAll(...)` evaluates every verification it is given and reports every mismatch
  together, not only the first.

A verification is:

- a **request matcher** and how many times it must have matched;
- a **response matcher**, alone or with a request matcher, and how many times a matching response must have been
  recorded;
- a **sequence of request matchers**, matched in order;
- a **sequence of request and response matcher pairs**, matched in order.

### How verification works

The server keeps every request it receives in its event log, apart from its console log, and a verification reads
that log. For a request matcher and a count, it counts the received requests that match and compares the count with
the constraint (`atLeast(n)`, `exactly(n)`, …): `202` when it holds, `406` with the reason when it does not:

<!-- example-setup
curl -s "http://localhost:1080/some/path"
curl -s "http://localhost:1080/some/path"
-->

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

```bash status=202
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

A failed verification's message starts with what was expected and what was found, then the closest recorded request
and how it differs:

```bash status=406
curl -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": { "path": "/some/path" },
    "times": { "atLeast": 3 }
}'
```

### Verifying request sequences

A sequence verification checks that each request of the sequence was received at least once, in the order given:
each one after the match of the one before.

<!-- example-setup
curl -s "http://localhost:1080/some/path/one"
curl -s "http://localhost:1080/some/path/two"
curl -s "http://localhost:1080/some/path/three"
-->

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

```bash status=202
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

Verifying by expectation id, by OpenAPI operation, never or with zero interactions, verifying responses, the
timing of verification and its use in parallel tests are on [Verification](verification.md).

## Advanced sequencing

Beyond a single fixed response, the server can control exactly what each call gets.

### Stateful scenarios

A **stateful scenario** is a named state machine that tracks which step of a multi-step conversation the client has
reached. Each expectation names the state it requires (`scenarioState`) and the state it moves the scenario to when
it matches (`newScenarioState`). Every scenario starts in the state `"Started"`. This models login flows, pagination,
and any API whose answer depends on what came before.

The first `POST /login` moves the scenario from `"Started"` to `"LoggedIn"` and returns a token:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/clear" -d '{"path": "/login"}'
-->

```json expectation
{
    "httpRequest":  { "method": "POST", "path": "/login" },
    "httpResponse": { "statusCode": 200, "body": "{\"token\": \"abc123\"}" },
    "scenarioName": "LoginFlow",
    "scenarioState": "Started",
    "newScenarioState": "LoggedIn",
    "times": { "remainingTimes": 1 }
}
```

`GET /profile` matches only once the scenario is in `"LoggedIn"`:

```json expectation
{
    "httpRequest":  { "method": "GET", "path": "/profile" },
    "httpResponse": { "statusCode": 200, "body": "{\"name\": \"Alice\"}" },
    "scenarioName": "LoginFlow",
    "scenarioState": "LoggedIn"
}
```

```bash status=404,200,200
curl -i "http://localhost:1080/profile"
curl -i -X POST "http://localhost:1080/login"
curl -i "http://localhost:1080/profile"
```

[Stateful scenarios](stateful-scenarios.md) is the full reference, with pagination, correlation across protocols and timed flows.

### Probabilistic matching

**Probabilistic matching** gives an expectation a `percentage` (0 to 100): the server applies it to only that share
of the requests that match it, and the rest fall through to the next expectation. It simulates intermittent failures
and flaky upstreams. Here `GET /api/data` succeeds 80% of the time:

```json expectation
{
    "httpRequest":  { "path": "/api/data" },
    "httpResponse": { "statusCode": 200, "body": "{\"result\": \"ok\"}" },
    "times": { "unlimited": true },
    "timeToLive": { "unlimited": true },
    "priority": 10,
    "percentage": 80
}
```

and the other 20% get a `503`:

```json expectation
{
    "httpRequest":  { "path": "/api/data" },
    "httpResponse": { "statusCode": 503, "body": "{\"error\": \"Service Unavailable\"}" }
}
```

[Matching order](#matching-order) and [Probabilistic matching](#probabilistic-matching) above say how the two
combine.

### Sequential and cycling responses

An expectation with an `httpResponses` array in place of a single `httpResponse` returns the next response on each
call, and starts over after the last. With `responseMode` set to `RANDOM` it picks one at random instead, to simulate
an unpredictable upstream:

```json expectation
{
    "httpRequest": { "path": "/api/status" },
    "httpResponses": [
        { "statusCode": 200, "body": "{\"status\": \"ok\"}" },
        { "statusCode": 503, "body": "{\"status\": \"degraded\"}" },
        { "statusCode": 200, "body": "{\"status\": \"ok\"}" }
    ]
}
```

The first call gets `200`, the second `503`, the third `200`, and the fourth starts over:

```bash status=200,503,200,200
curl -i "http://localhost:1080/api/status"
curl -i "http://localhost:1080/api/status"
curl -i "http://localhost:1080/api/status"
curl -i "http://localhost:1080/api/status"
```

[Stateful scenarios](stateful-scenarios.md) covers the random mode and the Java client's API for it.

## What else it can do

The flow above covers the common case. The server also handles more specialised protocols and workflows:

| Capability | When to use it |
| --- | --- |
| [gRPC](grpc.md) | your service talks protobuf over HTTP/2 |
| [LLM response mocking](llm-response-mocking.md) | testing an AI application that calls OpenAI, Anthropic, Bedrock or another LLM provider |
| [Chaos testing](chaos-testing.md) | checking that your system degrades gracefully when its dependencies misbehave |
| [Load injection](load-injection.md) | driving traffic at a target with multi-stage virtual-user or arrival-rate profiles, and asserting SLOs over the results |
| [Interactive breakpoints](interactive-breakpoints.md) | pausing live requests in the dashboard to inspect or change them before they continue |
| [Drift detection](drift-detection.md) | being warned when a mock no longer matches the real API's contract |
| [WASM rules](wasm-rules.md) | matching or answering with logic written in any language that compiles to WebAssembly |
| [AsyncAPI](asyncapi.md) | publishing or recording Kafka or MQTT messages driven by an AsyncAPI specification |

## Next steps

- [Creating expectations](creating-expectations.md): every request matcher, and the response, forward, callback and error actions.
- [Verification](verification.md): checking that the code under test sent the requests it should have.
- [Testcontainers](testcontainers.md): a container of this server for your tests, with MockServer's Testcontainers module.
- [Importing expectations](importing-expectations.md): expectations in bulk from JSON or an OpenAPI specification, not
  one at a time.

## Spring Boot compatibility

MockServer's Java client and its test integrations (the JUnit rule and extension, the Spring test listener and the
Spring Boot starter) target Java 17 and the `jakarta` namespace (Jakarta EE, Spring Framework 6 and later), so they
work with Spring Boot 3 and later. The [Java launcher](../java-launcher.md), which runs them over this server, is
built for Java 17 as well. Spring Boot 2 (Spring Framework 5, the `javax` namespace) is not a target: run the server
as a container or a process and use the client alone.

| Spring Boot | Spring Framework | Namespace | Supported |
| --- | --- | --- | --- |
| 3.x and later | 6 and later | `jakarta` | yes |
| 2.x | 5.x | `javax` | no: use the container or the binary |

## Upgrading

The image and the binary need no Java: a JVM upgrade never comes into it. [Upgrading](upgrading.md) lists, release by
release, what changes and what to do; [Moving from MockServer](migrating.md) says how to swap MockServer's image for this one and
what MockServer's own 9.x changes mean here. Expectation files (`initializationJsonPath`) are read as MockServer
9.2.0 reads them; run your test suite after any upgrade.

## HTTP/2 when proxying

The server accepts HTTP/2 and serves mock responses over it. When it forwards or proxies a request, HTTP/2 goes out
only over TLS:

- **Forward actions** go out over HTTP/1.1, unless the forward is secure and either `forwardProxyHttp2Upgrade` is on,
  or `forwardProxyHttp2Enabled` is on and the request came in over HTTP/2.
- **Proxied requests** (those no expectation matched) keep the protocol they came in with when the upstream is
  reached over TLS, and go out over HTTP/2 under `forwardProxyHttp2Upgrade`; in plain text they go out over HTTP/1.1.

## One port

The server serves mocks and the proxy on the same port, `1080` by default; there is no separate proxy port.
`proxyRemoteHost` and `proxyRemotePort` name the upstream that unmatched requests are forwarded to: they open no
port of their own. Expectations, forwarding and every protocol (HTTP, HTTPS, SOCKS) share `serverPort`.

---

*Derived from MockServer's documentation, [Getting Started Mocking](https://www.mock-server.com/mock_server/getting_started.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
