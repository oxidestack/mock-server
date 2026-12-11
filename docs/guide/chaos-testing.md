# Chaos testing

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/chaos-testing.md) · [中文](../i18n/zh/guide/chaos-testing.md) · [Español](../i18n/es/guide/chaos-testing.md)
<!-- languages:end -->

Chaos testing breaks a dependency on purpose, so you can see what your code does when it fails: retries, falls back,
opens a circuit breaker, or shows the user a useful message. mock-server can break any answer it gives, mocked or
forwarded from a real service, in the ways real services fail: an error status, a late answer, a dropped connection, a
cut-off or garbled body, a body that trickles in, a rate limit, an outage that heals itself. It can also break whole
hosts, gRPC services and raw TCP connections, run a timed experiment through several stages, and tell you whether your
service-level objectives held.

The examples on this page break an inventory service that the code under test calls as `GET /inventory/<sku>`, as on
[Getting started](getting-started.md); each section uses an item of its own.

<!-- example-env: MOCKSERVER_SLO_TRACKING_ENABLED=true MOCKSERVER_METRICS_ENABLED=true -->

## Fail a few requests, then recover

A **chaos profile** is a `chaos` object on an expectation. It changes the answer the expectation's action produces, for
the requests it matches. This one answers the first two requests for item 42 with `503 Service Unavailable` and a
`Retry-After` of 5 seconds, and every request after them with the stock level, which is what a client with retries
should get through:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpChaosProfile.httpChaosProfile;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/42"))
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(1.0)
            .withFailRequestCount(2)
            .withRetryAfter("5")
    )
    .respond(
        response()
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: {
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
  chaos: { errorStatus: 503, errorProbability: 1.0, failRequestCount: 2, retryAfter: '5' },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/42")
).with_chaos(
    HttpChaosProfile(error_status=503, error_probability=1.0, fail_request_count=2, retry_after="5")
).respond(
    HttpResponse(
        headers={"Content-Type": ["application/json"]},
        body='{"sku": "42", "inStock": 3}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "failRequestCount": 2, "retryAfter": "5" }
}'
```

<!-- /tabs -->

```bash status=503,503,200
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

An injected error has a body that says so:

```text
HTTP/1.1 503 Service Unavailable
content-type: application/json
Retry-After: 5
content-length: 73

{"error":{"type":"chaos_injected","message":"injected HTTP chaos error"}}
```

Every field of a profile is optional; the [reference](#chaos-profile-fields) lists them all. The clients take the same
fields: in Java as `httpChaosProfile().with<Field>(…)`, in Python as `HttpChaosProfile(<field_in_snake_case>=…)`, and in
the other clients as the `chaos` object of the expectation.

### Choose which requests fail

Two counts set a **window** of matched requests in which faults happen; the expectation counts its matches from 1:

| Requests | What they get |
| --- | --- |
| 1 to `succeedFirst` | the normal answer |
| `succeedFirst` + 1 to `succeedFirst` + `failRequestCount` | the faults, each subject to its probability |
| after that | the normal answer again |

Without `failRequestCount`, every request after the first `succeedFirst` is in the window; without either, every
request is. So:

- **fail the first N, then recover**: `failRequestCount: N`;
- **succeed N times, then fail for good**: `succeedFirst: N`;
- **fail only the Nth request**: `succeedFirst: N-1`, `failRequestCount: 1`.

Every fault on this page keeps to the window, latency included. A mocked answer that only needs to fail a number of
times can also use its response's own `recoverAfter` ([Creating expectations](creating-expectations.md)).

## Fail a share of requests

`errorProbability` is the chance, from `0.0` to `1.0`, that a matched request gets `errorStatus` instead of its answer:
`1.0` always, `0.3` about three in ten, `0.0` never. A profile with an `errorStatus` and no `errorProbability` fails
every request in its window. This expectation fails about 30% of the requests for
item 17 with `503`, and tells the client to wait 30 seconds:

```json expectation
{
  "httpRequest": { "path": "/inventory/17" },
  "httpResponse": { "body": "{\"sku\": \"17\", \"inStock\": 0}" },
  "chaos": { "errorStatus": 503, "errorProbability": 0.3, "retryAfter": "30" }
}
```

`retryAfter` becomes the `Retry-After` header of the injected error only, in seconds or as an HTTP date, at most 100
characters. A `429` with `errorProbability: 1.0` stands for a rate-limited API on every call; for a limit that lets a
number of calls through first, use a [quota](#rate-limit-after-a-number-of-calls).

The expectation's own `percentage` decides how often it matches at all; `errorProbability` applies to the requests it
matched. The two multiply: `percentage: 50` and `errorProbability: 0.5` fail about a quarter of the requests.

### Make it reproducible

A fractional probability draws at random for each request. With a `seed`, the draw is made from that seed every time,
so the same seed and probability give the same decision on every request and in every run: a test that must not be
flaky can pin the outcome.

```json expectation
{
  "httpRequest": { "path": "/inventory/18" },
  "httpResponse": { "body": "{\"sku\": \"18\", \"inStock\": 5}" },
  "chaos": {
    "errorStatus": 500,
    "errorProbability": 0.1,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 },
    "seed": 42
  }
}
```

`errorProbability` of `0.0` never injects and `1.0` always does, whatever the seed. Leave the seed out where you want
the share to vary between requests. Connection drops draw from a seed derived from it, so they too are reproducible.

## Answer late

`latency` delays every matched answer, the injected errors included, by a fixed time. It adds to the action's own
`delay` and to the server's `globalResponseDelayMillis`; a socket timeout (`maxSocketTimeout`) shorter than the total
cuts it off. This one makes item 19 take two seconds:

```json expectation
{
  "httpRequest": { "path": "/inventory/19" },
  "httpResponse": { "body": "{\"sku\": \"19\", \"inStock\": 8}" },
  "chaos": { "latency": { "timeUnit": "MILLISECONDS", "value": 2000 } }
}
```

Use it to see a client time out, a deadline carried down a call chain, or a page show its loading state. A delay that
varies (uniform, log-normal, Gaussian) is the action's own `delay` with a distribution
([Creating expectations](creating-expectations.md)).

## Drop the connection

`dropConnectionProbability` closes the connection without writing any answer, as a crashed server or a network fault
does; the client sees the connection close with no response (`curl` exits with code 52, *Empty reply from server*).
It is the most severe fault and is decided first: a dropped request gets no error and no delay. This drops about half
the requests for item 20:

```json expectation
{
  "httpRequest": { "path": "/inventory/20" },
  "httpResponse": { "body": "{\"sku\": \"20\", \"inStock\": 1}" },
  "chaos": { "dropConnectionProbability": 0.5 }
}
```

## Rate-limit after a number of calls

A **quota** is a counter in a fixed window: the first `quotaLimit` matched requests in the window are answered, and the
rest get `quotaErrorStatus` (`429` by default) with `retryAfter`, until the window ends. The window starts with its
first request and lasts `quotaWindowMillis`. This one lets two searches a minute through:

```json expectation
{
  "httpRequest": { "path": "/inventory/search" },
  "httpResponse": { "body": "[]" },
  "chaos": { "quotaName": "inventory-account", "quotaLimit": 2, "quotaWindowMillis": 60000, "retryAfter": "60" }
}
```

```bash status=200,200,429
curl -i http://localhost:1080/inventory/search
curl -i http://localhost:1080/inventory/search
curl -i http://localhost:1080/inventory/search
```

```text
HTTP/1.1 429 Too Many Requests
content-type: application/json
Retry-After: 60

{"error":{"type":"quota_exceeded","message":"HTTP request quota exceeded"}}
```

- Expectations with the same `quotaName` share one counter, as calls to several endpoints of one account do.
- All three of `quotaName`, `quotaLimit` and `quotaWindowMillis` are needed; with one missing, there is no quota.
- A request over the quota always gets the quota's status: only a dropped connection comes before it.
- With a count window, only the requests inside it count against the quota.
- The counters are the server's, shared by every connection, and a reset clears them.

## Damage the body

These faults keep the status and damage the payload, to test how the client parses what it receives. They are not
drawn at random: they apply to every request in the count and outage windows, to the real answer only (an injected
error keeps its own body), and not to streamed bodies.

### Cut it off, or garble it

`truncateBodyAtFraction` keeps that leading share of the body's bytes (`0.5` the first half, `0.0` none);
`malformedBody: true` appends a fragment of broken JSON. With both, the body is cut first and the fragment appended.
The `Content-Length` follows the new body, and the `Content-Type` is kept:

```json expectation
{
  "httpRequest": { "path": "/inventory/7" },
  "httpResponse": { "body": "{\"sku\": \"7\", \"inStock\": 12, \"warehouse\": \"north\"}" },
  "chaos": { "truncateBodyAtFraction": 0.5, "malformedBody": true }
}
```

```bash
curl -i http://localhost:1080/inventory/7
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-length: 47

{"sku": "7", "inStock": {"__chaos_malformed__":
```

### Trickle it in

`slowResponseChunkSize` and `slowResponseChunkDelay` together send the body in chunks of that many bytes, with that
delay between them, as chunked transfer encoding. Unlike `latency`, which holds the whole answer back, this keeps the
connection busy, which is what a client's read timeout is for. A chunk size without a delay only chunks the body. This
one sends item 21's body a byte a second:

```json expectation
{
  "httpRequest": { "path": "/inventory/21" },
  "httpResponse": { "body": "{\"sku\": \"21\", \"inStock\": 4}" },
  "chaos": {
    "slowResponseChunkSize": 1,
    "slowResponseChunkDelay": { "timeUnit": "SECONDS", "value": 1 }
  }
}
```

### Return GraphQL errors

A GraphQL server reports errors with `200 OK` and an `errors` array, so a status fault does not test a GraphQL client's
error handling. `graphqlErrors: true` replaces the body with an error envelope, as `application/json` with status
`200`:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/graphql" },
  "httpResponse": { "body": "{\"data\":{\"item\":{\"sku\":\"42\",\"inStock\":3}}}" },
  "chaos": {
    "graphqlErrors": true,
    "graphqlErrorMessage": "inventory database unavailable",
    "graphqlErrorCode": "INTERNAL_SERVER_ERROR"
  }
}
```

```bash
curl -s -X POST http://localhost:1080/graphql -d '{"query": "{ item(sku: \"42\") { inStock } }"}'
```

```text
{"data":null,"errors":[{"message":"inventory database unavailable","extensions":{"code":"INTERNAL_SERVER_ERROR"}}]}
```

- `graphqlErrorMessage` is `errors[0].message`, `simulated GraphQL error` by default.
- `graphqlErrorCode` is `errors[0].extensions.code`; without it there is no `extensions`. A code the client acts on,
  such as `UNAUTHENTICATED`, tests that branch.
- `graphqlNullifyData: false` keeps the original body, when it is JSON, as `data`, for a partial success with errors
  beside the data; a body that is not JSON gives `data: null`.
- The envelope takes the place of truncation and malformed JSON; a slow dribble still applies to it.

## An outage that heals itself

`outageAfterMillis` and `outageDurationMillis` set a window in time, from the expectation's first matched request: the
faults apply from `outageAfterMillis` after it until `outageDurationMillis` later, and the answers are normal before and
after. Without `outageDurationMillis` the outage never ends. A request gets a fault only when it is inside the time
window, the count window, and its probability draw.

Time is the server's controllable clock ([Clock control](clock-control.md)), so a test can step through the outage
without waiting. Freeze the clock, and set up an outage of item 30 that starts a minute after the first request and
lasts two:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "freeze" }'
```

```json expectation
{
  "httpRequest": { "path": "/inventory/30" },
  "httpResponse": { "body": "{\"sku\": \"30\", \"inStock\": 2}" },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "outageAfterMillis": 60000, "outageDurationMillis": 120000 }
}
```

The first request starts the clock of the outage and is answered:

```bash status=200
curl -i http://localhost:1080/inventory/30
```

A minute later the outage has begun:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "advance", "durationMillis": 60000 }'
```

```bash status=503
curl -i http://localhost:1080/inventory/30
```

Two minutes after that it is over:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "advance", "durationMillis": 120000 }'
```

```bash status=200
curl -i http://localhost:1080/inventory/30
```

## Degrade gradually

`degradationRampMillis` raises `errorProbability` and `dropConnectionProbability` from nothing to their values in a
straight line, over that many milliseconds from the expectation's first matched request, and then holds them. With
`errorProbability: 1.0` and a ten-minute ramp, no request fails at first, about half fail after five minutes, and all
fail after ten. That is how a dependency that slowly runs out of a resource looks to alerting and to an error budget.
The ramp follows the controllable clock too; the other faults do not ramp.

```json expectation
{
  "httpRequest": { "path": "/inventory/31" },
  "httpResponse": { "body": "{\"sku\": \"31\", \"inStock\": 6}" },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "degradationRampMillis": 600000 }
}
```

Put the clock back for the rest of the page:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "reset" }'
```

## Break a real service

A profile on a forwarding expectation breaks a real service's answers: mock-server forwards the request, receives the
service's answer, and applies the profile to it before passing it on. This makes mock-server a **chaos proxy** between
your code and the dependency. Here every request to the real inventory service is forwarded, 30% come back as `503`,
and all come back half a second late:

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpForward": { "host": "inventory.example.com", "port": 443, "scheme": "HTTPS" },
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.3,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
  }
}
```

The code under test calls mock-server, and mock-server calls the service: point the code at it with its base URL, its
`HTTP_PROXY`, or `proxyRemoteHost`, or redirect its traffic with [Transparent proxy](transparent-proxy.md).
[Chaos proxy in Kubernetes](chaos-kubernetes.md) shows the placements in a cluster, and
[Isolating a single service](isolating-single-service.md) the proxy set-ups in general.

Three things put faults into forwarded traffic:

- **a forwarding expectation with a `chaos` profile**, as above;
- **a host profile**, for every forwarding expectation to that host ([below](#break-every-call-to-a-host));
- **TCP chaos**, on the connections themselves ([below](#break-the-connection-itself)).

A request that no expectation matches, and passes straight through to its host, gets no HTTP faults.

### Where a profile applies

| The expectation's action | `chaos` applies |
| --- | --- |
| `httpResponse` | yes |
| `httpResponseTemplate` | yes |
| a response class callback ([callback plugin](../callback-plugins.md)) | yes |
| a response object callback | no |
| `httpForward` | yes |
| a forward template | yes |
| a forward class callback ([callback plugin](../callback-plugins.md)) | yes |
| `httpOverrideForwardedRequest` | yes |
| a forward with validation | yes |
| a forward object callback | no |
| none: a request that matched nothing and is proxied | no |
| `httpError` | not applicable: it is a fault already |

## Break every call to a host

A **host profile** applies to every forwarding expectation whose request's `Host` header names the host (in any case,
with any port), when the expectation has no `chaos` of its own. It is registered and removed without touching an
expectation, which suits a deployment already running:

```bash
curl -s -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "inventory.svc",
  "chaos": { "errorStatus": 503, "errorProbability": 0.3 },
  "ttlMillis": 600000
}'
```

```text
{
  "status" : "registered",
  "host" : "inventory.svc",
  "ttlMillis" : 600000
}
```

- **Replace** a host's profile by registering it again; **remove** it with `{ "host": "inventory.svc", "remove": true
  }`; remove them all with `{ "clear": true }`. A reset of the server removes them too.
- **`ttlMillis`** removes the profile on its own that long after it was registered: an experiment that crashes cannot
  leave the host broken. It counts on the controllable clock. Without it, the profile stays until it is removed.
- **`GET /mockserver/serviceChaos`** lists the profiles, `services`, and each one's time left, `ttlRemainingMillis`.
- **The windows that start with an expectation's first match**, the count window, the outage window and the
  degradation ramp, have no expectation to start from in a host profile. Use it for the faults that need none: errors,
  drops, latency, body damage, slow bodies, GraphQL errors, quotas.
- **The clients** have the same calls: in Java `setServiceChaos(host, chaos)` (or with a TTL), `removeServiceChaos`,
  `clearServiceChaos`, `serviceChaosStatus`; in Node the same names; in Python `set_service_chaos`,
  `remove_service_chaos`, `clear_service_chaos`, `service_chaos_status`. AI assistants use the MCP tool
  `manage_service_chaos`, with `action` `register`, `remove` or `clear`.
- **The dashboard**'s Chaos tab registers a host with an error status, an error probability, a drop probability, a
  latency and a TTL, lists the profiles with their countdowns, and removes them ([Dashboard](dashboard.md)).

[Chaos orchestrators](chaos-orchestrators.md) drives these calls from Chaos Toolkit, AWS FIS, Azure Chaos Studio and
LitmusChaos.

### Change a host profile while it runs

`PATCH /mockserver/serviceChaos` changes only the fields it is given, as a JSON merge patch, and keeps the rest of the
profile and its time to live. Raise the error rate of the running experiment:

```bash
curl -s -X PATCH http://localhost:1080/mockserver/serviceChaos -d '{ "host": "inventory.svc", "chaos": { "errorProbability": 0.9 } }'
```

```text
{
  "status" : "patched",
  "host" : "inventory.svc",
  "chaos" : {
    "errorProbability" : 0.9,
    "errorStatus" : 503
  }
}
```

The body needs a `host` and a `chaos` with at least one field. A patch for a host with no profile registers the fields
as a new profile, with no time to live; a patch never changes a time to live. To replace a profile whole, use `PUT`.

## Break the connection itself

**TCP chaos** acts on the bytes of a connection before they are read as HTTP, so it can do what an HTTP fault cannot:
reset the connection, never close it, throttle it or cut its data into pieces. It is registered per host, like a host
profile, at `/mockserver/tcpChaos`, and applies to every connection for that host, forwarded and proxied traffic
included:

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{
  "host": "inventory.svc",
  "chaos": { "latencyMs": 250, "slicerChunkSize": 64 },
  "ttlMillis": 300000
}'
```

`GET /mockserver/tcpChaos` lists the profiles under `hosts`, with `ttlRemainingMillis`; `PATCH` merges fields into one;
`remove` and `clear` work as for host profiles, and so does a reset. The faults:

| Fault | Field | What it does |
| --- | --- | --- |
| down | `down: true` | discards everything the client sends, as if the service were gone |
| reset | `resetPeer: true` | resets the connection (TCP RST) at its first data; the client sees *connection reset*, over TLS and through a `CONNECT` or SOCKS tunnel too |
| limit | `limitDataBytes` | closes the connection after that many bytes received |
| slicer | `slicerChunkSize` | cuts the incoming data into pieces of that many bytes |
| bandwidth | `bandwidthBytesPerSec` | passes the incoming data at that rate, in order |
| latency | `latencyMs` | delays the incoming data by that many milliseconds, in order; about 64 KiB is held per connection, beyond which the server stops reading, so a fast sender is slowed by TCP flow control to roughly 64 to 128 KiB per latency period |
| slow close | `slowClose: true` | delays closing the connection by 2 seconds |
| hang on close | `timeout: true` | never closes the connection, which hangs |

When a profile has several, `down` comes first, then `resetPeer`, `limitDataBytes`, `slicerChunkSize`, and bandwidth
and latency last, combined as on a real link: each piece arrives after the time to send it plus the latency.

### Fail as the answer is sent

Three more TCP faults act on the way back, as the answer is written, through the same endpoint:

| Fault | Field | What it does |
| --- | --- | --- |
| reset after the answer | `resetMidResponse: true` | sends the answer, then resets the connection instead of closing it cleanly: the client gets the answer, and *connection reset* when it reads on or sends its next request on the connection (a client that stops at `Content-Length` may not notice); over TLS and through tunnels too |
| slow close | `slowCloseDelay` (a delay) | delays closing the connection after the answer by that time |
| HTTP/2 GOAWAY | `http2GoAway: true` | sends a GOAWAY frame before the answer, so the client opens no more streams on the connection; `http2GoAwayErrorCode` (default `0`) and `http2GoAwayLastStreamId` set its fields. On HTTP/1.1 the answer is `503` with `Connection: close` instead |

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{ "host": "inventory.svc", "chaos": { "resetMidResponse": true } }'
```

They apply to answers that are not streamed. A reset after the answer counts as a dropped connection for the
[safety stop](#stop-chaos-that-goes-too-far), unless `connectionLifecycleAutoHaltCountsRst` is `false`; a GOAWAY and the
`503` do not count.

Clean up the host's TCP and HTTP faults before the next section:

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{ "clear": true }'
curl -s -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "clear": true }'
```

## Break gRPC calls

For [gRPC](grpc.md) services the server mocks, a **gRPC chaos profile** per service answers calls with a gRPC status,
late, over a quota, or with broken trailers, before the call is handled as usual. A gRPC client's retries, deadlines
and circuit breakers are its own, and react to gRPC statuses, not HTTP ones. This one fails 30% of the calls to the
inventory service with `UNAVAILABLE`, and delays all of them by 200 ms:

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpcChaos -d '{
  "service": "inventory.v1.InventoryService",
  "chaos": { "errorStatusCode": "UNAVAILABLE", "errorProbability": 0.3, "latencyMs": 200 }
}'
```

- The service `""` holds a profile for every service that has none of its own.
- `GET /mockserver/grpcChaos` lists the profiles under `services` (with the service names in lower case), with
  `ttlRemainingMillis` when one has a time to live; `PATCH`, `remove`, `clear`, `ttlMillis` and a reset work as for
  host profiles.
- `abortAfterMessages` answers a client-streaming call with `ABORTED` once it has sent that many messages.
- `omitGrpcStatus: true` sends no `grpc-status` trailer at all, and `corruptGrpcStatus: true` sends `malformed` as its
  value: a client should treat the call as failed, not succeeded.
- `customTrailers` adds trailers of your own to the fault, such as `x-ratelimit-remaining: 0`.

This is separate from the health service's answer, which `PUT /mockserver/grpc/health` sets ([gRPC](grpc.md)) and which
decides whether a readiness probe passes. The [reference](#grpc-chaos-profile-fields) lists every field.

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpcChaos -d '{ "clear": true }'
```

## Break an LLM provider

A mocked LLM answer (`httpLlmResponse`, [LLM response mocking](llm-response-mocking.md)) takes a chaos profile of its
own that knows about streaming: provider errors with `Retry-After`, a stream cut off half-way, a malformed event, and a
quota. This mocked chat completion fails 30% of the time with `529`, cuts its stream after half its events, includes a
broken event, and allows 100 calls a minute:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": { "text": "Item 42 has 3 in stock.", "streaming": true },
    "chaos": {
      "errorStatus": 529,
      "errorProbability": 0.3,
      "retryAfter": "2",
      "truncateMode": "MID_STREAM",
      "truncateAtFraction": 0.5,
      "malformedSse": true,
      "quotaName": "openai",
      "quotaLimit": 100,
      "quotaWindowMillis": 60000
    }
  }
}
```

An injected error has the provider's error shape. In Java the profile is an `LlmChaosProfile` passed to the LLM
response's `withChaos(…)`; the other clients send the `chaos` object as above, and the MCP tool `mock_llm_completion`
takes it as its `chaos` argument. The [reference](#llm-chaos-profile-fields) lists every field.

## Drain the server, as a node shutdown does

`PUT /mockserver/preemption` makes the server behave as a node being drained (a Kubernetes drain, a reclaimed spot
instance): it refuses new requests, lets those in flight finish for a while, and tells HTTP/2 clients to go away. It
stops nothing; the control plane keeps answering, so you can watch and undo it.

```bash
curl -s -X PUT http://localhost:1080/mockserver/preemption -d '{ "mode": "both", "drainMillis": 30000, "ttlMillis": 60000 }'
```

A new request then gets:

```bash status=503
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 503 Service Unavailable
connection: close
Retry-After: 30
content-type: application/json; charset=utf-8

{"error":"server is draining (simulated preemption); retry elsewhere"}
```

`GET /mockserver/preemption` reports the `state` (`inactive`, `draining`, `drained`), the requests in flight and the
drain time left. Stop it:

```bash
curl -s -X DELETE http://localhost:1080/mockserver/preemption
```

| `mode` | A new HTTP/1.1 request | A new HTTP/2 request |
| --- | --- | --- |
| `reject503` | `503`, `Retry-After`, `Connection: close` | `503`, `Retry-After` |
| `goaway` | served as usual | a GOAWAY on the connection; the request in flight completes |
| `both` (default) | `503`, `Retry-After`, `Connection: close` | a GOAWAY and `503`, `Retry-After` |

| Field | Default | Meaning |
| --- | --- | --- |
| `mode` | `both` | as above |
| `drainMillis` | `stopDrainMillis` | how long requests in flight may finish; at most `preemptionSimulationMaxDrainMillis` (24 hours) |
| `ttlMillis` | `0`, none | ends the simulation on its own after that time |
| `lastStreamId` | the connection's last stream | the GOAWAY frame's last stream id |

A reset ends it too. With an [SLO check](#check-a-service-level-objective) you can assert that a load balancer sent the
traffic elsewhere without spending error budget.

## Run an experiment in stages

A **chaos experiment** applies host profiles in timed stages: each stage sets profiles for some hosts for its
duration, and the next replaces them. When the last stage ends, its faults are removed. This one degrades the
inventory service for a minute, then drops its connections for 30 seconds:

```bash
curl -s -X PUT http://localhost:1080/mockserver/chaosExperiment -d '{
  "name": "inventory-degradation",
  "stages": [
    {
      "durationMillis": 60000,
      "profiles": {
        "inventory.svc": { "errorStatus": 429, "errorProbability": 0.1, "latency": { "timeUnit": "MILLISECONDS", "value": 200 } }
      }
    },
    {
      "durationMillis": 30000,
      "profiles": { "inventory.svc": { "dropConnectionProbability": 1.0 } }
    }
  ]
}'
```

```text
{
  "status" : "started",
  "name" : "inventory-degradation",
  "stages" : 2,
  "loop" : false
}
```

With `"loop": true` it starts again from the first stage after the last. One experiment runs at a time: starting
another stops the one running. In Java, `startChaosExperiment(json)` sends the same body and returns the answer; it
throws `IllegalArgumentException` with the server's message on a `400`. Chaos needs no setting to turn it on; control
plane authentication ([Control plane authentication](control-plane-auth.md)) is the only thing that can refuse it.

```mermaid
stateDiagram-v2
    accTitle: The states of a chaos experiment
    [*] --> scheduled: startDelayMillis or cronSchedule
    [*] --> running: PUT /mockserver/chaosExperiment
    [*] --> aborted_baseline_unhealthy: baseline does not hold
    scheduled --> running: start time
    running --> completed: last stage ends
    running --> stopped: DELETE
    scheduled --> stopped: DELETE
    running --> halted_by_auto_halt: safety stop
    running --> halted_by_slo_breach: an objective breached
    completed --> scheduled: recurring
```

### Watch it and stop it

`GET /mockserver/chaosExperiment` answers its `status` (`none` when there is no experiment), the stage it is in, the
time left in the stage, the loop count and the definition:

```bash
curl -s http://localhost:1080/mockserver/chaosExperiment
```

`DELETE` stops it and removes its faults; with nothing running, it does nothing:

```bash
curl -s -X DELETE http://localhost:1080/mockserver/chaosExperiment
```

### Start it later

- `startDelayMillis` starts the first stage after that delay, at most 7 days.
- `cronSchedule` starts it at the next time a five-field cron expression (`minute hour day-of-month month day-of-week`)
  names, in the server's time zone, with `*`, ranges (`9-17`), lists (`0,30`) and steps (`0-59/5`); day of week `0` is
  Sunday.
- With both, the later time wins.

Until then the experiment applies nothing and reports `scheduled` with `startRemainingMillis`, and `DELETE` cancels it.
A cron experiment runs once; with `"recurring": true` it is set again for the next time after each run that completes,
and an explicit stop, a safety stop or a breached objective ends it for good. `recurring` without `cronSchedule` is
refused with `400`. This one rehearses an incident every night at two:

```json
{
  "name": "nightly-inventory-incident",
  "cronSchedule": "0 2 * * *",
  "recurring": true,
  "stages": [
    { "durationMillis": 600000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.3 } } }
  ]
}
```

### Pass or fail on an objective

With `sloCriteria`, the experiment checks a [service-level objective](#check-a-service-level-objective) over its own
time, with no window to set:

- if an objective breaks while it runs, the experiment stops at once as `halted_by_slo_breach`, with verdict `FAIL`;
- when it ends, its status carries `experimentVerdict`: `PASS`, `FAIL` (an objective broke, or a safety stop halted it),
  or `INCONCLUSIVE` (fewer samples than `minimumSampleCount`).

With `baselineWindowMillis` too, it first checks the same objectives over that much traffic before it: when they do not
hold already, it does not start, so an existing problem is not taken for the experiment's effect. The `PUT` then answers
`400`, `aborted_baseline_unhealthy: …`, with the baseline verdict. Both need `sloTrackingEnabled=true`.

```json
{
  "name": "inventory-resilience",
  "baselineWindowMillis": 60000,
  "stages": [
    { "durationMillis": 120000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.2 } } }
  ],
  "sloCriteria": {
    "minimumSampleCount": 20,
    "objectives": [
      { "sli": "ERROR_RATE", "comparator": "LESS_THAN", "threshold": 0.25 },
      { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 800 }
    ]
  }
}
```

### Stage TCP faults

A stage can carry `tcpProfiles`, host to [TCP chaos](#break-the-connection-itself) profile, besides or instead of
`profiles`, set and removed at the stage's boundaries in the same way. Only an experiment with `tcpProfiles` touches the
TCP profiles; others leave those you registered by hand alone.

```json
{
  "name": "transport-then-application",
  "stages": [
    { "durationMillis": 60000, "tcpProfiles": { "inventory.svc": { "latencyMs": 250 } } },
    { "durationMillis": 60000, "tcpProfiles": { "inventory.svc": { "resetPeer": true } } },
    { "durationMillis": 60000, "profiles": { "inventory.svc": { "errorStatus": 503 } } }
  ]
}
```

### Look at past runs

`GET /mockserver/chaosExperiment/history` lists the last 50 experiments that ended, newest first, each with its `name`,
`status`, `terminatedAtMillis` and, with `sloCriteria`, its `verdict`; a recurring experiment leaves one record a run. A
reset clears it.

```bash
curl -s http://localhost:1080/mockserver/chaosExperiment/history
```

### Save experiments by name

A **saved experiment** is a definition stored under a name, started when you apply it. Saved experiments outlive a
reset, and in a cluster they are on every node.

```bash
curl -s -X PUT http://localhost:1080/mockserver/chaosExperiment/profiles/inventory-outage -d '{
  "stages": [
    { "durationMillis": 60000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.5 } } }
  ]
}'
curl -s -X POST http://localhost:1080/mockserver/chaosExperiment/apply/inventory-outage
curl -s -X DELETE http://localhost:1080/mockserver/chaosExperiment
```

`GET /mockserver/chaosExperiment/profiles` lists the names, `GET …/profiles/{name}` returns one, and
`DELETE …/profiles/{name}` deletes it. Applying a name that does not exist answers `404`. The dashboard's Chaos tab
lists them, saves the current experiment as one, and applies or deletes them.

### Limits

| Limit | Value |
| --- | --- |
| stages in an experiment | 50 |
| a stage's duration | 24 hours |
| `baselineWindowMillis` | 24 hours |
| `startDelayMillis` | 7 days |
| experiments running at once | 1 |

## Check a service-level objective

With `sloTrackingEnabled=true`, the server records the latency and outcome of every request it forwards, load-test
traffic included ([Load injection](load-injection.md)). `PUT /mockserver/verifySLO` checks objectives over a window of
those records and answers with a verdict, its status code telling a CI step the result without reading the body:

```bash
curl -s -X PUT http://localhost:1080/mockserver/verifySLO -d '{
  "name": "inventory-slo",
  "window": { "type": "LOOKBACK", "lookbackMillis": 60000 },
  "minimumSampleCount": 20,
  "upstreamHosts": ["inventory.svc"],
  "objectives": [
    { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 250.0 },
    { "sli": "ERROR_RATE", "comparator": "LESS_THAN_OR_EQUAL", "threshold": 0.01 }
  ]
}'
```

On this page's server, which has forwarded nothing to `inventory.svc`, there are no samples, so the verdict is
`INCONCLUSIVE`, each objective with its reason:

```text
{
  "name" : "inventory-slo",
  "objectiveResults" : [ {
    "comparator" : "LESS_THAN",
    "detail" : "no samples in window",
    "result" : "INCONCLUSIVE",
    "sli" : "LATENCY_P95",
    "threshold" : 250.0
  }, {
    "comparator" : "LESS_THAN_OR_EQUAL",
    "detail" : "no requests in window",
    "result" : "INCONCLUSIVE",
    "sli" : "ERROR_RATE",
    "threshold" : 0.01
  } ],
  "result" : "INCONCLUSIVE",
  "sampleCount" : 0,
  "windowFromEpochMillis" : 1796163004819,
  "windowToEpochMillis" : 1796163064819
}
```

When the window has the samples, each objective has its `observedValue` and its own `result`.

| `result` | Status | Meaning |
| --- | --- | --- |
| `PASS` | `200` | every objective held over the window |
| `INCONCLUSIVE` | `200` | fewer samples than `minimumSampleCount`, or an objective could not be computed |
| `FAIL` | `406` | at least one objective did not hold |
| — | `400` | the criteria are malformed |
| — | `403` | `sloTrackingEnabled` is off |

The dashboard's SLO panel builds the same criteria, runs the check and shows the verdict with its samples and breaches.

## Stop chaos that goes too far

The **safety stop** (auto-halt) watches how many destructive faults the server injects, and when they reach
`chaosAutoHaltErrorThreshold` within `chaosAutoHaltWindowMillis`, it:

1. removes every host profile, gRPC profile and TCP profile;
2. stops a running experiment, as `halted_by_auto_halt`;
3. adds one to the metric `mock_server_chaos_auto_halt_total`, and logs a warning with the count, threshold and window;
4. empties its window, so new profiles are not stopped at once.

The `chaos` profiles of expectations stay. It is off by default:

```sh
docker run -d -p 1080:1080 \
  -e MOCKSERVER_CHAOS_AUTO_HALT_ENABLED=true \
  -e MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD=20 \
  -e MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS=30000 \
  quay.io/oxidestack/mock-server:9.2.1
```

| Fault | Counts |
| --- | --- |
| `error`, an injected error status | yes |
| `drop`, a dropped connection (and a reset after the answer) | yes |
| `quota`, a request over a quota | yes |
| `latency`, `slow`, `truncate`, `malformed`, `graphql` | no: the call still gets an answer |

So an experiment of latency alone is never stopped. The metric is the only view of the safety stop's state; a reset
sets it back to zero.

## Watch the faults

With `metricsEnabled=true`, `GET /mockserver/metrics` counts the faults the server has injected, by kind:

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_http_chaos_injected_total'
```

| Metric | Type | What it counts |
| --- | --- | --- |
| `mock_server_http_chaos_injected_total` | counter | HTTP faults injected, by `fault_type`: `drop`, `error`, `latency`, `truncate`, `malformed`, `slow`, `quota`, `graphql` |
| `mock_server_active_service_chaos` | gauge | host profiles active, by the `fault_type` they inject (a profile with several counts under each); back to 0 as they are removed or expire |
| `mock_server_chaos_auto_halt_total` | counter | times the safety stop has acted |

```text
# error faults a second, over five minutes
rate(mock_server_http_chaos_injected_total{fault_type="error"}[5m])

# a host profile is still active
sum(mock_server_active_service_chaos) > 0

# the safety stop has acted
mock_server_chaos_auto_halt_total > 0
```

- With OTLP metrics export on ([Observability](observability.md)), the gauge is exported for every fault type, and the
  counter for `drop`, `error` and `latency`.
- TCP chaos and gRPC chaos are not counted.
- The dashboard's Metrics view has an *HTTP Chaos Faults* section, with a figure per fault type and charts of the
  counter and the gauge, once either has data. Its expectation editor has an *Inject fault / chaos* switch that adds a
  profile to an expectation, and its expectations list marks the ones that have one.

## In a cluster

With replicated state ([Centralised deployment](centralised-deployment.md)), host profiles, TCP profiles and gRPC
profiles are on every node: registered or removed on one, they apply or end on all, and their time to live and a reset
act on all. Saved experiments are replicated too. Without it, each node has its own.

## How a fault is chosen

For a request an expectation with a profile matched, inside its count and outage windows:

```mermaid
flowchart TD
    accTitle: The order in which a chaos profile decides what a matched request gets
    R[A matched request in the windows] --> D{Drop drawn?}
    D -->|yes| X[Close the connection, no answer]
    D -->|no| Q{Over the quota?}
    Q -->|yes| QE[quotaErrorStatus with Retry-After]
    Q -->|no| E{Error drawn?}
    E -->|yes| EE[errorStatus with Retry-After]
    E -->|no| A[The action's answer]
    A --> G{graphqlErrors?}
    G -->|yes| GE[GraphQL error envelope]
    G -->|no| B[Truncate, then append broken JSON]
    QE --> L[Add latency]
    EE --> L
    GE --> L
    B --> L
    L --> S[Send, in slow chunks if set]
```

Latency applies to every answer the profile touches, the injected errors included; only a dropped connection has none.

## Reference

### Chaos profile fields

| Field | Type | Meaning | Values |
| --- | --- | --- | --- |
| `errorStatus` | integer | the status of an injected error | 100–599 |
| `errorProbability` | number | the chance a request gets the error | 0.0–1.0; none: every request |
| `dropConnectionProbability` | number | the chance a request's connection is closed with no answer; decided before everything else | 0.0–1.0 |
| `retryAfter` | string | the `Retry-After` of an injected error or a quota error | seconds or an HTTP date, at most 100 characters |
| `latency` | delay | added to every answer the profile touches | `{ "timeUnit", "value" }` |
| `seed` | integer | makes the probability draws the same each time | any long integer |
| `succeedFirst` | integer | the first matched requests that get the normal answer | ≥ 0; none: 0 |
| `failRequestCount` | integer | the matched requests after those that get the faults | ≥ 1; none: all |
| `outageAfterMillis` | integer | the faults start this long after the first matched request | ≥ 0; none: 0 |
| `outageDurationMillis` | integer | the faults last this long, then the answers are normal | ≥ 1; none: no end |
| `truncateBodyAtFraction` | number | the leading share of the body's bytes kept | 0.0–1.0 |
| `malformedBody` | boolean | append broken JSON to the body | none: `false` |
| `slowResponseChunkSize` | integer | send the body in chunks of this many bytes | ≥ 1 |
| `slowResponseChunkDelay` | delay | the delay between chunks; needed with the size | |
| `quotaName` | string | the quota's counter, shared by expectations with the same name | |
| `quotaLimit` | integer | requests allowed in a window | ≥ 1 |
| `quotaWindowMillis` | integer | the fixed window's length, from its first request | ≥ 1 |
| `quotaErrorStatus` | integer | the status over the quota | 100–599; none: `429` |
| `degradationRampMillis` | integer | raise the two probabilities from 0 over this long from the first matched request | ≥ 1 |
| `graphqlErrors` | boolean | replace the body with a GraphQL error envelope, status `200` | none: `false` |
| `graphqlErrorMessage` | string | `errors[0].message` | none: `simulated GraphQL error` |
| `graphqlErrorCode` | string | `errors[0].extensions.code` | none: no `extensions` |
| `graphqlNullifyData` | boolean | `data: null`; `false` keeps a JSON body as `data` | none: `true` |

The body faults (`truncateBodyAtFraction`, `malformedBody`, `slowResponseChunk*`, `graphql*`) are not drawn at random,
apply to the action's own answer only, and skip streamed bodies.

### gRPC chaos profile fields

| Field | Type | Meaning |
| --- | --- | --- |
| `errorStatusCode` | string | the gRPC status of a fault, by name; sent as `200` with that `grpc-status` |
| `errorMessage` | string | the `grpc-message` of a fault |
| `errorProbability` | number | the chance a call gets the fault, 0.0–1.0 |
| `seed` | integer | makes the draw the same each time |
| `latencyMs` | integer | milliseconds added before every answer |
| `succeedFirst`, `failRequestCount` | integer | the count window, as for HTTP |
| `quotaName`, `quotaLimit`, `quotaWindowMillis` | | a quota, as for HTTP; calls over it get `RESOURCE_EXHAUSTED` |
| `omitGrpcStatus` | boolean | send the fault with no `grpc-status` trailer; wins over `corruptGrpcStatus` |
| `corruptGrpcStatus` | boolean | send `grpc-status: malformed` |
| `customTrailers` | object | trailers added to the fault |
| `abortAfterMessages` | integer | answer `ABORTED` (or `errorMessage`) once a client-streaming call has sent this many messages |

The status names are the 17 of gRPC: `OK`, `CANCELLED`, `UNKNOWN`, `INVALID_ARGUMENT`, `DEADLINE_EXCEEDED` (4),
`NOT_FOUND`, `ALREADY_EXISTS`, `PERMISSION_DENIED`, `RESOURCE_EXHAUSTED` (8), `FAILED_PRECONDITION`, `ABORTED` (10),
`OUT_OF_RANGE`, `UNIMPLEMENTED`, `INTERNAL` (13), `UNAVAILABLE` (14), `DATA_LOSS`, `UNAUTHENTICATED` (16). The ones
numbered are those resilience tests use most: deadlines, quotas, conflicts, failures, outages and expired credentials.

### LLM chaos profile fields

| Field | Type | Meaning |
| --- | --- | --- |
| `errorStatus` | integer | the status of an injected provider error, such as `429`, `529` or `500`; on every request unless `errorProbability` is set |
| `errorProbability` | number | the chance of the error, drawn once per answer |
| `retryAfter` | string | the `Retry-After` of an injected error or a quota error |
| `truncateMode` | string | `NONE` (default), or `MID_STREAM` to cut the event stream short |
| `truncateAtFraction` | number | the share of events sent before the cut |
| `malformedSse` | boolean | send a broken event |
| `seed` | integer | makes the draw the same each time |
| `quotaName`, `quotaLimit`, `quotaWindowMillis` | | a quota shared by answers with the same name |
| `quotaErrorStatus` | integer | the status over the quota; `429` by default |

### SLO criteria

| Field | Meaning |
| --- | --- |
| `name` | returned in the answer |
| `window.type` | `LOOKBACK`: the last `lookbackMillis`, on the controllable clock; `EXPLICIT`: `fromEpochMillis` to `toEpochMillis` |
| `minimumSampleCount` | fewer samples give `INCONCLUSIVE` |
| `upstreamHosts` | only the samples for these hosts; none: all |
| `objectives` | all must hold for `PASS`: each an `sli`, a `comparator` (`LESS_THAN`, `LESS_THAN_OR_EQUAL`) and a `threshold` |

| SLI | Threshold |
| --- | --- |
| `LATENCY_P50`, `LATENCY_P95`, `LATENCY_P99` | milliseconds |
| `ERROR_RATE` | a fraction, 0.0–1.0; an error is a status of 500 or more, or no status |

Forwarded traffic and load-test traffic are recorded together, by host: narrow a check with `upstreamHosts` or an
`EXPLICIT` window. A reset clears the samples.

### Properties

| Property | Environment variable | Default | Effect |
| --- | --- | --- | --- |
| `sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | `false` | record forwarded requests for SLO checks |
| `sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | `600000` | the oldest sample kept, relative to the newest |
| `sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | `50000` | the most samples kept |
| `chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | `false` | turn the safety stop on |
| `chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | `50` | destructive faults in the window that stop chaos |
| `chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | `60000` | the window's length |
| `connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | `true` | count a reset after the answer for the safety stop |
| `preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | `86400000` | the longest drain a preemption may ask for |

### Endpoints

| Endpoint | What it does |
| --- | --- |
| `PUT`, `PATCH`, `GET /mockserver/serviceChaos` | host profiles |
| `PUT`, `PATCH`, `GET /mockserver/tcpChaos` | TCP profiles, per host |
| `PUT`, `PATCH`, `GET /mockserver/grpcChaos` | gRPC profiles, per service |
| `PUT`, `GET`, `DELETE /mockserver/preemption` | the drain simulation |
| `PUT`, `GET`, `DELETE /mockserver/chaosExperiment` | the experiment |
| `GET /mockserver/chaosExperiment/history` | experiments that ended |
| `PUT`, `GET`, `DELETE /mockserver/chaosExperiment/profiles/{name}`, `GET …/profiles` | saved experiments |
| `POST /mockserver/chaosExperiment/apply/{name}` | start a saved experiment |
| `PUT /mockserver/verifySLO` | check objectives |

[API reference](api.md) has their full request and response shapes.

## Where to go next

| To | Read |
| --- | --- |
| put mock-server between services in a cluster | [Chaos proxy in Kubernetes](chaos-kubernetes.md) |
| run experiments from Chaos Toolkit, AWS FIS, Azure Chaos Studio or LitmusChaos | [Chaos orchestrators](chaos-orchestrators.md) |
| send load while the faults run | [Load injection](load-injection.md) |
| redirect real traffic to mock-server | [Transparent proxy](transparent-proxy.md), [Transparent interception](transparent-interception.md) |
| control time in tests | [Clock control](clock-control.md) |
