# Verifying proxied requests

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/proxy-verification.md) · [中文](../i18n/zh/guide/proxy-verification.md) · [Español](../i18n/es/guide/proxy-verification.md)
<!-- languages:end -->

When mock-server proxies your code's requests, it records both sides of each exchange: what your code sent and what the
real service answered. A test can therefore check more than its calls: that the service answered as it should, that a
request really reached the service rather than an expectation, and that the calls came in the right order. This page
verifies the order service of [Getting started proxying](proxy.md) as it runs against the real inventory service.

```mermaid
sequenceDiagram
    accTitle: A test verifies the requests and responses mock-server recorded while proxying
    participant T as Your test
    participant C as Order service
    participant M as mock-server
    participant I as Inventory service
    T->>C: place an order for item 42
    C->>M: GET /inventory/42
    M->>I: GET /inventory/42
    I-->>M: 200 OK
    M-->>C: 200 OK
    C->>M: POST /reservations
    M->>I: POST /reservations
    I-->>M: 201 Created
    M-->>C: 201 Created
    T->>M: PUT /mockserver/verify
    M-->>T: 202 Accepted, or 406 with what differs
```

In the examples, the order service has checked the stock of item 42 and then reserved one, `POST /reservations`, and
the inventory service answered `200` and `201 Created`.

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-inventory", "httpRequest": {"method": "GET", "path": "/stand-in/inventory/42"}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-reservations", "httpRequest": {"method": "POST", "path": "/stand-in/reservations"}, "httpResponse": {"statusCode": 201, "reasonPhrase": "Created", "headers": {"Content-Type": ["application/json"]}, "body": "{\"reservation\": \"r-1001\", \"sku\": \"42\"}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-inventory", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-reservations", "httpRequest": {"path": "/reservations"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/reservations", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X POST http://localhost:1080/reservations -H 'Content-Type: application/json' -d '{"sku": "42", "quantity": 1}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"path": "/.*"}'
-->

## Verify the requests your code sent

A proxied request is verified as any other: a request matcher and how many times it should have arrived. The order
service should have asked for item 42 exactly once:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    request().withMethod("GET").withPath("/inventory/42"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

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

`times` takes `atLeast`, `atMost` or both; `{ "atMost": 0 }` checks that a request never came. The matcher can be
anything an expectation matches on, an OpenAPI operation or an expectation's id included: [Verification](verification.md)
has every form, and verifying that the server received no request at all.

## Check that a request reached the real service

When some requests are mocked and the rest proxied, a matching request may have been answered by either. A
**disposition** counts only one kind: `FORWARDED`, requests the server sent on to a service, or `MOCKED`, requests an
expectation answered. This checks that the stock check went to the real inventory service:

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.Verification.verification;

import org.mockserver.verify.Disposition;

mockServer.verify(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1))
);
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

The Node and Python clients have no disposition; send the REST request. Without one, every matching request counts.
A disposition applies to a verification by request matcher; a verification by expectation id ignores it, and one with
a response matcher, or one counting DNS queries or binary messages, is refused with `400`. When it fails, the summary
says how many matching requests went the other way:

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  1 recorded request matched but was forwarded, not mocked
```

## Verify what the service answered

Add a response matcher, `httpResponse`, and the verification counts recorded exchanges instead of requests: those
whose response matches, and whose request matches too when you give a request matcher. This checks that the stock
check got a `200` whose body has the shape the order service relies on, a JSON object with `sku` and a non-negative
whole `inStock`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonSchemaBody.jsonSchema;

mockServer.verify(
    request().withMethod("GET").withPath("/inventory/42"),
    response()
        .withStatusCode(200)
        .withBodyMatching(jsonSchema(
            "{\"type\": \"object\", \"required\": [\"sku\", \"inStock\"],"
                + " \"properties\": {\"inStock\": {\"type\": \"integer\", \"minimum\": 0}}}"
        )),
    VerificationTimes.atLeast(1)
);
```

**JavaScript**

```javascript
await mockServer.verifyRequestAndResponse(
  { method: 'GET', path: '/inventory/42' },
  {
    statusCode: 200,
    body: {
      type: 'JSON_SCHEMA',
      jsonSchema: {
        type: 'object',
        required: ['sku', 'inStock'],
        properties: { inStock: { type: 'integer', minimum: 0 } },
      },
    },
  },
  1,
);
```

**Python**

```python
mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.at_least(1),
    response=HttpResponse(
        status_code=200,
        body={
            "type": "JSON_SCHEMA",
            "jsonSchema": {
                "type": "object",
                "required": ["sku", "inStock"],
                "properties": {"inStock": {"type": "integer", "minimum": 0}},
            },
        },
    ),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "type": "JSON_SCHEMA",
      "jsonSchema": {
        "type": "object",
        "required": ["sku", "inStock"],
        "properties": { "inStock": { "type": "integer", "minimum": 0 } }
      }
    }
  },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

Leave the request matcher out to check responses whatever request they answered. A status range makes a check for
the whole run, such as no server error from any service the order service called:

<!-- tabs -->

**Java**

```java
mockServer.verify(
    response().withStatusCodeRange("5XX"),
    VerificationTimes.exactly(0)
);
```

**JavaScript**

```javascript
await mockServer.verifyResponse({ statusCodeRange: '5XX' }, 0, 0);
```

**Python**

```python
mock_server.verify(
    times=VerificationTimes.exactly(0),
    response=HttpResponse(status_code_range="5XX"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpResponse": { "statusCodeRange": "5XX" },
  "times": { "atMost": 0 }
}'
```

<!-- /tabs -->

Only exchanges with a real answer count: the responses expectations gave and the responses services returned through
the proxy. The `404` the server gives a request nothing matched is not one of them. A failed response verification
answers `406` with `Response not found ...` (or `Response found 2 times but should have been found at most once ...`),
lists the recorded responses, and ends with the closest ones:

```text
verification summary:
  expected at least once but matched 0 times among 1 recorded response
  closest non-matching responses (fewest differing fields first):
    1. POST /reservations returned 201 differs in: response status
```

### What a response matcher can check

| Field | How it matches |
| --- | --- |
| `statusCode` | exactly: `200` |
| `statusCodeRange` | a class, `2XX` or `5xx` (in any case), or a comparison: `>= 400`, `> 200`, `< 300`, `<= 204`, `== 201`; it wins over `statusCode` |
| `reasonPhrase` | as text or a regular expression; case-sensitive when `matchExactCase` is on |
| `headers` | as on a request: the listed headers must be there, others may be; several values, and `!` to negate one |
| `cookies` | as on a request: the listed cookies must be there, others may be; `!` to negate one |
| `body` | any body matcher of a request: JSON, JSON Schema, JsonPath, XML, XML Schema, XPath, text, regular expression, form, multipart, binary, with `not`, `subString` and `matchType`; an `optional` body also matches a response with none |

In Java, a body matcher goes on the response through `withBodyMatching(...)`, for example
`response().withBodyMatching(regex("r-[0-9]+"))`; a response built that way verifies, and an expectation cannot return
it. [Body matchers](body-matchers.md) describes each matcher.

## Verify the order of calls

A **verification sequence** checks that requests arrived in the given order, each at least once, each after the one
before. With `httpResponses` beside `httpRequests`, each step checks a request and its response in the same exchange,
paired by position: the first request with the first response. A step's request or response may be left empty to
match any.

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.VerificationSequence.verificationSequence;

mockServer.verify(
    verificationSequence()
        .withRequests(
            request().withMethod("GET").withPath("/inventory/42"),
            request().withMethod("POST").withPath("/reservations")
        )
        .withResponses(
            response().withStatusCode(200),
            response().withStatusCode(201)
        )
);
```

**JavaScript**

```javascript
await mockServer.verifySequenceWithResponses([
  { request: { method: 'GET', path: '/inventory/42' }, response: { statusCode: 200 } },
  { request: { method: 'POST', path: '/reservations' }, response: { statusCode: 201 } },
]);
```

**Python**

```python
mock_server.verify_sequence(
    HttpRequest(method="GET", path="/inventory/42"),
    HttpRequest(method="POST", path="/reservations"),
    responses=[HttpResponse(status_code=200), HttpResponse(status_code=201)],
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "method": "GET", "path": "/inventory/42" },
    { "method": "POST", "path": "/reservations" }
  ],
  "httpResponses": [
    { "statusCode": 200 },
    { "statusCode": 201 }
  ]
}'
```

<!-- /tabs -->

A sequence that fails says which step it could not find, and whether a request for that step came too early, which
usually means the calls came in another order. Asking for the reservation before the stock check:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "method": "POST", "path": "/reservations" },
    { "method": "GET", "path": "/inventory/42" }
  ]
}'
```

```text
verification summary:
  step 2 of 2 not found in the 0 recorded requests after step 1 matched recorded request 2 of 2
  1 recorded request matched step 2 but came before step 1's match
```

## Wait for requests that arrive later

Code that calls a service in the background may not have sent its request when the test verifies. The Java client
waits for you, by asking the server again with a short back-off until the verification holds or the time is up:

```java
import java.time.Duration;

// passes as soon as the request has arrived once; fails with the last answer after 5 seconds
mockServer.verify(
    request().withMethod("POST").withPath("/reservations"),
    VerificationTimes.once(),
    Duration.ofSeconds(5)
);

// fails as soon as a matching request arrives; passes when 2 seconds go by without one
mockServer.verifyNever(
    request().withMethod("DELETE").withPath("/reservations/.*"),
    Duration.ofSeconds(2)
);
```

Both also take a whole `Verification`. They are the client's own loop over `PUT /mockserver/verify`; with another
client, retry the verification the same way. A request the server has received is visible to the next verification,
so a retry waits for your code, never for the server.

## Collect every failure at once

`verify(...)` stops at the first verification that fails. The Java client's `verifyAll(...)` runs all it is given and
throws one `AssertionError` that lists every failure, so one run of a test shows everything that went wrong:

```java
mockServer.verifyAll(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1)),
    verification()
        .withRequest(request().withMethod("POST").withPath("/reservations"))
        .withResponse(response().withStatusCode(201))
        .withTimes(VerificationTimes.exactly(1))
);
```

## How verification works

The server keeps every request it receives, and every response it gives or passes on, in its event log, in arrival
order. A verification reads that log:

- **By request matcher**, it counts the received requests the matcher matches (only `FORWARDED` or `MOCKED` ones with a
  disposition) and compares the count with `times`.
- **With a response matcher**, it counts the exchanges whose response, and request if given, match.
- **By expectation id**, it counts the requests that expectation answered. The id stays usable after the expectation
  is used up or cleared: the server remembers removed expectations' matchers until the next reset, up to
  `maxExpectations` of them and about a sixteenth of the memory it may use, oldest dropped first; an id that has aged
  out is refused with `No expectation found with id ...`.
- **As a sequence**, it walks the log in order, finding each step after the previous step's match.

It answers `202 Accepted` when the verification holds, and `406 Not Acceptable` with a message when it does not. The
message names what was expected and lists what was recorded (up to
`maximumNumberOfRequestToReturnInVerificationFailure` requests, `10` by default), then a `closest match diff:` of the
nearest one. With `detailedVerificationFailures` on, the default, a `verification summary:` ends it: the count among
how many recorded, up to the closest non-matching requests or responses with the fields they differ in (ranked among the
500 most recent), how many arrived after the verification started or while it waited, and, as above, the disposition
and sequence notes. It names methods, paths, statuses and field names, never header or body values.

DNS queries and binary messages are in the log too, so a DNS or binary request matcher verifies them, and an
expectation id counts the ones its DNS or binary response answered. An empty request matcher counts HTTP requests only.
With `maxLoggedBodyBytes` set, only the first bytes of a binary message are kept, so match those; with
`redactSecretsInLog` on, retrieved messages show `***REDACTED***`, while verification still matches the real bytes and
header values.

### Shared servers and parallel tests

- The log holds at most `maxLogEntries` entries (derived from the memory available, at most 250,000), and drops the
  oldest when full. A long run with heavy traffic can push out a request before its test verifies it; raise the limit,
  or reset between tests. `maxExpectations` (at most 15,000 by default) bounds the expectations the same way
  ([Configuration](configuration.md)).
- Tests that share a server see each other's requests. Give each test its own paths, a header or query parameter of its
  own in its matchers, or its own server; avoid broad matchers such as a bare `/inventory/.*`. A `clear` or `reset`
  affects every test on the server. [Running tests in parallel](running-tests-in-parallel.md) covers the options.
- To see what the server recorded while you debug a verification, retrieve the requests
  ([Record and replay](record-and-replay.md#retrieving-recorded-requests)).
