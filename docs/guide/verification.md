# Verifying requests

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/verification.md) · [中文](../i18n/zh/guide/verification.md) · [Español](../i18n/es/guide/verification.md)
<!-- languages:end -->

A test that mocks a service usually needs to know what the code under test sent it: that it charged the card once,
never asked for a refund, reserved the stock before it took the payment. The server records every request it
receives, and a **verification** asks whether the recorded requests include the ones you expect, as often as you
expect and, when you ask, in the order you expect.

```mermaid
flowchart TD
    accTitle: How the server decides a verification
    accDescr: The server counts the recorded requests that match, compares the count with the expected times, and answers 202 or 406; with a timeout it waits for more requests before it fails.
    V[PUT /mockserver/verify] --> C[Count the recorded requests that match]
    C --> Q{Count within the expected times?}
    Q -->|yes| A[202 Accepted]
    Q -->|no| W{Time left in the timeout?}
    W -->|yes, a request arrives| C
    W -->|no| F[406 Not Acceptable, with what was recorded]
```

The examples on this page test a checkout service. To place order `o-17` it reserves item 42 at the inventory service
and then captures the payment at the payment service; mock-server stands in for both. Set up the two services, giving
the payment expectation an id the later examples use:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
    "httpResponse": { "statusCode": 200, "body": "{\"reserved\": 1}" }
  },
  {
    "id": "capture-payment",
    "httpRequest": { "method": "POST", "path": "/payments" },
    "httpResponse": { "statusCode": 201, "body": "{\"paymentId\": \"p-1\", \"status\": \"CAPTURED\"}" }
  }
]'
```

Then play the checkout service's part, as the code under test would when it places the order:

```bash
curl -s -X POST http://localhost:1080/inventory/42/reserve \
  -H 'Content-Type: application/json' -d '{"orderId": "o-17", "qty": 1}'
curl -s -X POST http://localhost:1080/payments \
  -H 'Content-Type: application/json' -d '{"orderId": "o-17", "amount": "19.90"}'
```

## Check that a request was sent

Give a request matcher and how many times it should have matched. This checks that the payment was captured exactly
once:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/payments"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// at least once and at most once
await mockServer.verify({ method: 'POST', path: '/payments' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

mock_server.verify(
    HttpRequest(method="POST", path="/payments"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

A verification that holds answers `202 Accepted`. One that does not answers `406 Not Acceptable` with a message that
says why ([Read a failed verification](#read-a-failed-verification)); the Java client throws an `AssertionError` with
that message, the Node client rejects with it, and the Python client raises `MockServerVerificationError`.

The matcher is any request matcher: method, path, query parameters, headers, cookies, body
([Creating expectations](creating-expectations.md) has them all). This one checks that the payment carried the
order's id, matching the body as JSON that contains this field:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/payments",
    "body": { "type": "JSON", "json": { "orderId": "o-17" } }
  },
  "times": { "atLeast": 1 }
}'
```

The **times** say how many matching requests are allowed. Over the REST API they are `atLeast` and `atMost`; leave
one out for no bound on that side, and leave `times` out for exactly once:

| Java `VerificationTimes` | Python `VerificationTimes` | JavaScript | REST API `times` |
| --- | --- | --- | --- |
| `once()` | `once()` | `verify(m, 1, 1)` | `{ "atLeast": 1, "atMost": 1 }`, or no `times` |
| `exactly(2)` | `exactly(2)` | `verify(m, 2, 2)` | `{ "atLeast": 2, "atMost": 2 }` |
| `atLeast(2)` | `at_least(2)` | `verify(m, 2)` | `{ "atLeast": 2 }` |
| `atMost(2)` | `at_most(2)` | `verify(m, 0, 2)` | `{ "atMost": 2 }` |
| `between(1, 3)` | `between(1, 3)` | `verify(m, 1, 3)` | `{ "atLeast": 1, "atMost": 3 }` |
| `never()` | `exactly(0)` | `verify(m, 0, 0)` | `{ "atMost": 0 }` |

## Check that a request was never sent

A checkout that succeeds must not refund the payment. Verify the refund with no request allowed:

<!-- tabs -->

**Java**

```java
mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/payments/p-1/refund"),
    VerificationTimes.never()
);
```

**JavaScript**

```javascript
await mockServer.verify({ method: 'POST', path: '/payments/p-1/refund' }, 0, 0);
```

**Python**

```python
mock_server.verify(
    HttpRequest(method="POST", path="/payments/p-1/refund"),
    VerificationTimes.exactly(0),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments/p-1/refund" },
  "times": { "atMost": 0 }
}'
```

<!-- /tabs -->

To check that the server received **no requests at all**, call `verifyZeroInteractions()` (Java and JavaScript) or
`verify_zero_interactions()` (Python). Over the REST API it is an empty request matcher, which matches every request,
with `"atMost": 0`. After the checkout it fails, of course, since the server holds two requests:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {},
  "times": { "atMost": 0 }
}'
```

## Read a failed verification

Ask whether the payment was captured twice, as a checkout that retries too eagerly would do:

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "times": { "atLeast": 2 }
}'
```

The message has three parts. It starts with what failed and the matcher, `Request not found at least 2 times,
expected:<{ "method" : "POST", "path" : "/payments" }>`; then `but was:<[ … ]>` with every recorded request in full,
headers and bodies included; and it ends with a summary:

```text
verification summary:
  expected at least 2 times but matched 1 time among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. POST /inventory/42/reserve differs in: path
```

- When **no** request matched, a `closest match diff:` comes before the summary and shows, field by field, how the
  nearest recorded request differs from the matcher.
- The **closest requests** are listed when too few requests matched, ranked from the 500 most recently recorded by
  how many fields differ. They name methods, paths, status codes and field names, never header or body values.
- When more requests were recorded than the failure may list (ten by default; set
  `maximumNumberOfRequestToReturnInVerificationFailure` in the verification to change it), the middle part only counts
  them: `but was found 1 time among 2 total requests`.
- A verification that matched **too many** requests says so: `Request found 3 times but should have been found at
  most 2 times`.
- A verification that waited ([Wait for requests sent in the background](#wait-for-requests-sent-in-the-background))
  adds how many requests arrived meanwhile, `0 requests arrived after verification started`.

The summary is on while `detailedVerificationFailures` is on, as it is by default ([Configuration](configuration.md)).
[Troubleshooting matching](troubleshooting-matching.md) takes a request that did not match apart field by field.

## Check by expectation id

An expectation's id stands for its request matcher: verifying by id counts the requests that expectation answered or
forwarded. The payment was captured through `capture-payment` once:

<!-- tabs -->

**Java**

```java
mockServer.verify("capture-payment", VerificationTimes.once());
```

**JavaScript**

```javascript
await mockServer.verifyById({ id: 'capture-payment' }, 1, 1);
```

**Python**

```python
# the Python client has no call to verify by expectation id: use the REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "expectationId": { "id": "capture-payment" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

The id keeps working after the expectation is gone, used up or cleared, until the next reset: the server remembers the
matchers of removed expectations. An id the server never had, or one of an expectation evicted because
`maxExpectations` was reached, answers `400` with `No expectation found with id …`.

## Check against an OpenAPI operation

When the payment service has an OpenAPI specification, verify by its operations instead of writing matchers. A
request matches when it is a valid request for the operation named by `operationId`; without `operationId`, when it is
valid for any operation of the specification. The specification is a URL, a file the server can read, or the document
itself, as here:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.OpenAPIDefinition.openAPI;

mockServer.verify(
    openAPI("payments-api.yaml", "capturePayment"),
    VerificationTimes.once()
);
```

**JavaScript**

```javascript
await mockServer.verify(
  { specUrlOrPayload: 'payments-api.yaml', operationId: 'capturePayment' },
  1, 1,
);
```

**Python**

```python
# the Python client verifies HTTP request matchers only: use the REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "specUrlOrPayload": {
      "openapi": "3.0.0",
      "info": { "title": "Payments", "version": "1" },
      "paths": {
        "/payments": { "post": { "operationId": "capturePayment", "responses": { "201": { "description": "captured" } } } },
        "/payments/{id}/refund": { "post": { "operationId": "refundPayment", "responses": { "200": { "description": "refunded" } } } }
      }
    },
    "operationId": "capturePayment"
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

A `servers` URL in the specification puts its path in front of every operation's: with
`"servers": [{ "url": "https://payments.example.com/v1" }]`, `capturePayment` is `POST /v1/payments`.

## Check the responses

Add a **response matcher**, and the verification counts recorded exchanges, a request with the response the server
gave it, instead of requests. The responses are those of expectations and of forwarded requests; the `404` the server
answers when nothing matches is not one. This checks that the payment request got a success with a captured payment:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

mockServer.verify(
    request().withPath("/payments"),
    response()
        .withStatusCodeRange("2XX")
        .withBodyMatching(json("{\"status\": \"CAPTURED\"}")),
    VerificationTimes.once()
);
```

**JavaScript**

```javascript
await mockServer.verifyRequestAndResponse(
  { path: '/payments' },
  { statusCodeRange: '2XX', body: { type: 'JSON', json: { status: 'CAPTURED' } } },
  1, 1,
);
```

**Python**

```python
mock_server.verify(
    HttpRequest(path="/payments"),
    VerificationTimes.once(),
    response=HttpResponse(status_code_range="2XX"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/payments" },
  "httpResponse": {
    "statusCodeRange": "2XX",
    "body": { "type": "JSON", "json": { "status": "CAPTURED" } }
  }
}'
```

<!-- /tabs -->

With both matchers, the request and the response must belong to the same exchange. Leave the request matcher out to
count responses whatever the request was: no exchange of the checkout got a server error, for example
(`verifyResponse` in JavaScript, `verify(response, times)` in Java):

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpResponse": { "statusCodeRange": ">= 500" },
  "times": { "atMost": 0 }
}'
```

A response matcher tests:

- **the status**: `statusCode` for one code, or `statusCodeRange` for a class (`2XX`, `5xx`) or a comparison (`>= 400`,
  `> 200`, `< 300`, `<= 204`, `== 201`); a range wins over a code;
- **the reason phrase**, as text or a regular expression, its case significant when `matchExactCase` is on;
- **headers and cookies**, as a request matcher tests them: the ones named must be there, others may be;
- **the body**, with every body matcher a request matcher has (JSON, JSON Schema, JSONPath, XML, XPath, a regular
  expression, a substring, and the rest) and their options. In Java, `withBodyMatching(…)` takes any of them; a
  response built that way only verifies, it cannot be returned by an expectation. An `optional` body matcher also
  matches a response with no body.

A failed response verification starts `Response not found …` (or `Response found 2 times but should have been found at
most once …`), lists the recorded responses, and its summary names each near miss by its request and status, such as
`1. GET /payments returned 500 differs in: response status`.

## Check the order of requests

A **verification sequence** checks that requests arrived in the given order: each matcher must match a request
recorded after the one the matcher before it matched. Other requests may come between them. The checkout reserves the
stock before it takes the payment:

<!-- tabs -->

**Java**

```java
mockServer.verify(
    request().withPath("/inventory/42/reserve"),
    request().withPath("/payments")
);
```

**JavaScript**

```javascript
await mockServer.verifySequence(
  { path: '/inventory/42/reserve' },
  { path: '/payments' },
);
```

**Python**

```python
mock_server.verify_sequence(
    HttpRequest(path="/inventory/42/reserve"),
    HttpRequest(path="/payments"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory/42/reserve" },
    { "path": "/payments" }
  ]
}'
```

<!-- /tabs -->

The other order fails, and the summary says which step was not found and that a matching request came too early:

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/payments" },
    { "path": "/inventory/42/reserve" }
  ]
}'
```

```text
verification summary:
  step 2 of 2 not found in the 0 recorded requests after step 1 matched recorded request 2 of 2
  1 recorded request matched step 2 but came before step 1's match
```

A sequence can also check the responses: `httpResponses` pairs with `httpRequests` by position, and a step matches an
exchange whose request and response both match. A `null` on either side matches any. In Java that is
`verify(verificationSequence().withRequests(…).withResponses(…))`, in JavaScript `verifySequenceWithResponses([{ request,
response }, …])`, in Python `verify_sequence(*requests, responses=[…])`:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory/42/reserve" },
    { "path": "/payments" }
  ],
  "httpResponses": [
    { "statusCode": 200 },
    { "statusCode": 201 }
  ]
}'
```

Steps can be expectation ids as well, `"expectationIds": [{ "id": "…" }, …]` (`verify(String...)` in Java,
`verifySequenceById` in JavaScript), and OpenAPI operations, as in [Check against an OpenAPI
operation](#check-against-an-openapi-operation).

## Wait for requests sent in the background

A request the code under test sends from a background task may not have reached the server when the test verifies.
Give the verification a `timeout` in milliseconds, at most 60,000: the server checks again each time a request arrives,
answers `202` as soon as the verification holds, and `406` when the time is up. The checkout sends the confirmation
e-mail from a queue:

<!-- example-setup
curl -s -X POST http://localhost:1080/notifications -d '{"orderId": "o-17", "template": "order-confirmed"}'
-->

<!-- tabs -->

**Java**

```java
import java.time.Duration;

mockServer.verify(
    request().withPath("/notifications"),
    VerificationTimes.once(),
    Duration.ofSeconds(5)
);
```

**JavaScript**

```javascript
// the Node client has no timeout: retry the verification until it passes or your limit is reached
```

**Python**

```python
# the Python client has no timeout: retry the verification until it passes or your limit is reached
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/notifications" },
  "times": { "atLeast": 1 },
  "timeout": 5000
}'
```

<!-- /tabs -->

A sequence takes a `timeout` the same way. The Java client's `verify(request, times, Duration)` and
`verify(Verification, Duration)` wait on the client side, verifying again with a short pause until the verification
holds or the time is up.

The opposite question, *no* request within a time, is `verifyNever` in Java: it fails as soon as a matching request
arrives and returns once the window has passed without one. Here it checks that no second e-mail goes out within two
seconds:

```java
mockServer.verifyNever(
    request().withPath("/notifications").withBody(json("{\"template\": \"order-cancelled\"}")),
    Duration.ofSeconds(2)
);
```

`verifyNever(Verification, Duration)` takes a whole verification. Without a timeout, a verification looks at the
requests recorded at that moment, and every request the server has answered is already among them, so a request your
test sent itself and got a response to needs no waiting.

## Forwarded or mocked

When the server [forwards](proxy.md) some requests to real services and answers others itself, a verification can
count one kind only: `"disposition": "FORWARDED"` counts the requests it forwarded or proxied, `"MOCKED"` the ones an
expectation answered with a response. Without it, both count. Say the checkout's fraud check, `GET /fraud/check`, goes
to the real fraud service through a forwarding expectation:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"path": "/fraud/check", "headers": {"!x-forwarded": [".*"]}}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/fraud/service", "headers": {"x-forwarded": ["yes"]}}}}'
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"path": "/fraud/service"}, "httpResponse": {"body": "clean"}}'
curl -s http://localhost:1080/fraud/check
-->

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.Verification.verification;

import org.mockserver.verify.Disposition;

mockServer.verify(
    verification()
        .withRequest(request().withPath("/fraud/check"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.once())
);
```

**JavaScript**

```javascript
// the Node client has no disposition: use the REST API
```

**Python**

```python
# the Python client has no disposition: use the REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/fraud/check" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

The payment was mocked, not forwarded, so the same question about it fails, and its summary says why:
`1 recorded request matched but was mocked, not forwarded`.

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/payments" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1 }
}'
```

A disposition applies to request counts only; a verification with a response matcher or an expectation id ignores it.

## Report every failure at once

`verify` stops at the first verification that fails. The Java client's `verifyAll` runs every verification it is given
and throws one `AssertionError` listing all the failures, so a test run shows everything that is wrong:

```java
mockServer.verifyAll(
    verification().withRequest(request().withPath("/inventory/42/reserve")).withTimes(VerificationTimes.once()),
    verification().withRequest(request().withPath("/payments")).withTimes(VerificationTimes.once()),
    verification().withRequest(request().withPath("/notifications")).withTimes(VerificationTimes.once())
);
```

## DNS queries and binary messages

The server records the [DNS](dns.md) queries and the binary messages it receives as well, so a DNS or binary request
matcher verifies them, alone or as a step of a sequence: `verify(dnsRequest("payments.example.com."), once())`, or
`verify(binaryRequest(bytes), never())`. Verifying by the id of a DNS or binary expectation counts the queries and
messages it answered. A verification with no request matcher, or an empty HTTP one, counts HTTP requests only, and a
verification with a response matcher or a disposition cannot count DNS queries or binary messages: it is refused with
`400` and the reason.

When `maxLoggedBodyBytes` is set, only the first bytes of a binary message are recorded, so match those. With
`redactSecretsInLog` on, retrieved binary messages show `***REDACTED***`, but verification still matches the real
bytes and the real values of redacted headers. In Java, `retrieveRecordedRequestDefinitions(dnsRequest(…))` retrieves
DNS queries and binary messages; `retrieveRecordedRequests` returns HTTP requests only.

## How it works

- **What is recorded.** Every request the server receives on the data plane goes into its event log, whatever
  happened to it: answered by an expectation, forwarded, answered by a [CRUD resource](crud-data-store.md), or answered
  `404`. Requests to the control plane (`/mockserver/…`) are not recorded. The request is recorded while it is handled,
  before its response goes out.
- **What a verification sees.** The requests recorded since the last reset or clear of the log
  ([Clearing and resetting](clearing-and-resetting.md)), from every test that used the server. Tests that share a
  server in parallel keep their verifications apart by what their requests carry
  ([Running tests in parallel](running-tests-in-parallel.md)).
- **How far back.** The log holds at most `maxLogEntries` entries, the oldest dropped first
  ([Configuration](configuration.md)). Once entries have been dropped, a verification with an upper bound (`never`,
  `atMost`, `exactly`) cannot be proven, since a dropped request may have matched, and fails saying so; set
  `failVerificationOnEvictedLog` to `false` to let it pass on what is left.
- **Seeing the requests.** To look at what was recorded instead of asserting on it, retrieve it:
  `PUT /mockserver/retrieve?type=REQUESTS` with a request matcher as the body, or `retrieveRecordedRequests` in the
  clients ([Getting started](getting-started.md#check-what-your-code-sent), [API reference](api.md)).

## Reference

### `PUT /mockserver/verify`

| Field | Meaning |
| --- | --- |
| `httpRequest` | the request matcher; an OpenAPI matcher (`specUrlOrPayload`, `operationId`), a DNS or binary matcher also |
| `httpResponse` | a response matcher; the verification then counts exchanges |
| `expectationId` | `{ "id": … }`, in place of `httpRequest`: the requests that expectation handled |
| `times` | `atLeast` and `atMost`; exactly once when left out |
| `disposition` | `FORWARDED` or `MOCKED`: count only requests handled that way |
| `timeout` | milliseconds to wait for the verification to hold, at most 60,000; `0` by default |
| `maximumNumberOfRequestToReturnInVerificationFailure` | how many recorded requests a failure lists in full; by default the configuration property of that name, `10` |

### `PUT /mockserver/verifySequence`

| Field | Meaning |
| --- | --- |
| `httpRequests` | the request matchers, in the order the requests must have arrived |
| `httpResponses` | response matchers, paired with `httpRequests` by position; `null` matches any |
| `expectationIds` | `[{ "id": … }, …]`, in place of `httpRequests` |
| `timeout`, `maximumNumberOfRequestToReturnInVerificationFailure` | as for `verify` |

### Answers

| Status | Means |
| --- | --- |
| `202 Accepted` | the verification holds; no body |
| `406 Not Acceptable` | it does not; the body says why, as text |
| `400 Bad Request` | the verification is not valid (JSON the server cannot read, an unknown expectation id) |

### The calls in each client

| To | Java | JavaScript | Python |
| --- | --- | --- | --- |
| count requests | `verify(request, times)` | `verify(matcher, atLeast, atMost)` | `verify(request, times)` |
| count by expectation id | `verify(id, times)` | `verifyById({ id }, atLeast, atMost)` | REST API |
| count exchanges | `verify(request, response, times)`, `verify(response, times)` | `verifyRequestAndResponse`, `verifyResponse` | `verify(request, times, response=…)` |
| no requests at all | `verifyZeroInteractions()` | `verifyZeroInteractions()` | `verify_zero_interactions()` |
| check the order | `verify(request, request, …)`, `verify(VerificationSequence)` | `verifySequence`, `verifySequenceWithResponses` | `verify_sequence(*requests, responses=…)` |
| order by expectation ids | `verify(id, id, …)` | `verifySequenceById` | REST API |
| wait | `verify(request, times, Duration)`, `verify(Verification, Duration)` | REST API `timeout` | REST API `timeout` |
| none within a window | `verifyNever(request, Duration)` | — | — |
| by disposition | `verify(verification().withDisposition(…))` | REST API | REST API |
| every failure at once | `verifyAll(Verification...)` | — | — |
