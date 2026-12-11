# Getting started

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/getting-started.md) · [中文](../i18n/zh/guide/getting-started.md) · [Español](../i18n/es/guide/getting-started.md)
<!-- languages:end -->

mock-server stands in for the HTTP services your code depends on. You tell it what to answer, point your code at it
instead of the real service, and afterwards ask it what your code sent. This page takes you through that loop once,
with `curl` and then from test code, in about ten minutes.

mock-server is a drop-in replacement for MockServer: it serves the same REST API on the same port, so the client
libraries and Testcontainers modules made for MockServer work against it unchanged
([Moving from MockServer](migrating.md)).

```mermaid
sequenceDiagram
    accTitle: A test drives mock-server in three steps
    accDescr: The test sets up an expectation, runs the code under test, which calls mock-server, then verifies what was sent.
    participant T as Your test
    participant M as mock-server
    participant C as Code under test
    T->>M: PUT /mockserver/expectation
    M-->>T: 201 Created
    T->>C: run the scenario
    C->>M: GET /inventory/42
    M-->>C: 200 OK, the stock level
    T->>M: PUT /mockserver/verify
    M-->>T: 202 Accepted
```

The examples on this page mock an inventory service: the code under test asks it how many of an item are in stock,
`GET /inventory/42`, and gets back a small JSON document.

## Start the server

Run the image. The server listens on port `1080`, for the requests it mocks and for the requests that control it:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

No Docker? Build the binary from this repository ([Installation](installation.md#build-the-binary)) and run it:

```sh
target/release/mock-server run -p 1080
```

Ask it whether it is ready. It answers `200` with its version and the ports it listens on:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

Until you tell it otherwise, the server has nothing to answer with, so every request gets `404 Not Found`:

```bash status=404
curl -i http://localhost:1080/inventory/1
```

[Running the server](running.md) covers the other ways to run it: Docker Compose, Helm, Testcontainers, and from Java
tests through the JUnit and Spring integrations.

## Tell it what to answer

An **expectation** pairs a request matcher with an action. The matcher says which requests it applies to; the action
says what to do with them, here to answer with a response. This one answers `GET /inventory/42` with the stock level.
Send it from your test code, or with `curl` (the **REST API** tab):

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/inventory/42")
    )
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(
        status_code=200,
        headers={"Content-Type": ["application/json"]},
        body='{"sku": "42", "inStock": 3}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42"
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

<!-- /tabs -->

The server answers `201 Created` with the expectation as it stored it, now with an `id` and the defaults it filled in:
unlimited `times` and `timeToLive`, so it answers every matching request for as long as the server runs. The request
now gets the stock level:

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 27

{"sku": "42", "inStock": 3}
```

A matcher can test much more than a method and a path: query parameters, headers, cookies, the body as text, JSON,
XML or a schema, or an operation of an OpenAPI specification. An action can also forward the request to a real
service, call back to your code, or break the connection. [Creating expectations](creating-expectations.md) has
every one; [Clients](clients.md) says where to get the client for your language.

## Point your code at it

Configure the code under test to call `http://localhost:1080` where it would call the inventory service: the base URL
in its configuration, an environment variable, or a property your test sets. Requests for every mocked service go to
the same port; give each service's expectations their own paths, or tell them apart by their `Host` header.

When the code under test cannot be reconfigured, for example because the address is fixed in a library, the server
can sit in the path as a proxy instead ([Getting started proxying](proxy.md)).

## Check what your code sent

The server records every request it receives, whether an expectation matched it or not. A **verification** asks
whether the recorded requests include the ones you expect, as often as you expect. This one checks that the code
under test asked for item 42 exactly once:

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withMethod("GET")
        .withPath("/inventory/42"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
// at least once and at most once
await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

A verification that holds answers `202 Accepted`, and the clients return normally. One that fails answers
`406 Not Acceptable`, and the clients fail with the same message. Ask for item 7, which the code never
requested:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/7" },
  "times": { "atLeast": 1 }
}'
```

The message names what was expected, lists the requests that were received, and ends with a summary of the closest
ones and the fields in which they differ:

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. GET /inventory/42 differs in: path
    2. GET /inventory/1 differs in: path
```

To see the recorded requests themselves, retrieve them, filtered by any request matcher:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/42" }'
```

[Verification](verification.md) covers sequences of requests, verifying the responses the server gave, and waiting
for a request that arrives later.

## Reset between tests

Expectations and recorded requests stay until you remove them. Reset the server before each test, so that one test's
expectations cannot answer another's requests and its requests do not count in another's verifications:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

The clients have the same call: `mockServer.reset()` in Java and JavaScript, `mock_server.reset()` in Python. After a
reset, item 42 is unknown again:

```bash status=404
curl -i http://localhost:1080/inventory/42
```

To remove only some expectations or some recorded requests, see [Clearing and resetting](clearing-and-resetting.md).
One server shared by a whole test suite, reset between tests, is much faster than a server per test
([Fast tests](fast-tests.md)).

## How the server picks an answer

When several expectations match a request, the server takes the one with the highest `priority` (`0` unless you set
one); among equal priorities, the one created first. An expectation with a limited number of `times` stops matching
once it has been used up, and the next one in that order answers. When no expectation matches, the server answers
`404 Not Found`, unless it is set up to proxy such requests to a real service ([Getting started proxying](proxy.md)).

```mermaid
flowchart TD
    accTitle: How mock-server chooses the answer to a request
    R[A request arrives] --> Q{Does an active expectation match it?}
    Q -->|yes| P[Take the highest priority, then the oldest]
    P --> A[Run its action and count one use]
    Q -->|no| N[Answer 404 Not Found]
```

That order makes failures easy to stage. To test that the code under test retries when the inventory service is
briefly unavailable, add an expectation that answers `503` once, with a higher priority than the one that answers
normally. Send both, as in [Tell it what to answer](#tell-it-what-to-answer):

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}
```

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 503 },
  "times": { "remainingTimes": 1 },
  "priority": 10
}
```

The first request gets the `503`, which uses that expectation up; every request after it gets the stock level:

```bash status=503,200,200
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

Responses that follow a sequence, a share of requests that fail at random, and flows whose answer depends on the
requests before are on [Creating expectations](creating-expectations.md) and [Stateful scenarios](stateful-scenarios.md).

## Where to go next

| To | Read |
| --- | --- |
| match on headers, query parameters or the body, and forward or call back instead of answering | [Creating expectations](creating-expectations.md) |
| start a server for each test run from the test itself | [Testcontainers](testcontainers.md) |
| create expectations from an OpenAPI specification, or load them from files at start-up | [OpenAPI and WSDL](openapi.md), [Initializing expectations](initializing-expectations.md) |
| record a real service's traffic and replay it | [Record and replay](record-and-replay.md) |
| find out why a request did not match | [Troubleshooting matching](troubleshooting-matching.md) |
| see expectations and requests as they happen | [Dashboard](dashboard.md) |
| mock gRPC, GraphQL or an LLM provider | [gRPC](grpc.md), [GraphQL](graphql.md), [LLM response mocking](llm-response-mocking.md) |
| change ports, logging, memory limits or TLS | [Configuration](configuration.md) |
