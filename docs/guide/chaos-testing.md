# Chaos testing

Injecting realistic faults — dropped connections, errors, latency, corrupted or dribbled bodies, quotas, outages — into
mocked and forwarded responses, and controlling, scheduling and observing them. The [API reference](api.md) lists the
REST endpoints its examples call.

<!-- example-env: MOCKSERVER_SLO_TRACKING_ENABLED=true -->

mock-server's chaos testing feature lets you inject realistic faults into HTTP responses — both **mocked responses** and
**forwarded/proxied upstream responses** — so you can verify that your application handles errors, latency, and outages
gracefully.

Attach a declarative **chaos profile** to any expectation to control:

- **Connection drop injection** — drop the TCP connection without sending any response, simulating a hard network
  failure or connection reset
- **Error injection** — return an HTTP error status (e.g. 500, 503, 429) instead of the normal response, with an
  optional `Retry-After` header
- **Latency injection** — add artificial delay to responses to test timeout handling, deadline propagation, and
  slow-response UX
- **Probabilistic or deterministic** — control what fraction of requests are affected, from "every request" (`1.0`) to
  "10% of requests" (`0.1`)
- **Reproducible results** — set a `seed` to make probabilistic outcomes identical across test runs

Because chaos profiles work on **both mocked and forwarded responses**, mock-server can act as a chaos proxy — sit it in
front of a real service (upstream, third-party API, or internal dependency) and inject faults into the responses it
relays. That makes it useful for SRE resilience testing, not just unit/integration test mocking.

## Chaos profile fields

A chaos profile is a JSON object (or `HttpChaosProfile` in the Java client) with the following fields. All fields are
optional — omit any you don't need.

| Field | Type | Description | Valid range |
|----|----|----|----|
| `errorStatus` | integer | The HTTP status code to return when an error is injected (e.g. `500`, `503`, `429`). When an error is injected the response body is a JSON object: `{"error":{"type":"chaos_injected","message":"injected HTTP chaos error"}}`. | 100 – 599 |
| `errorProbability` | number | The probability (0.0 to 1.0) that a matched request will receive the error instead of the normal response. `0.0` or omitted means errors are never injected; `1.0` means every request gets the error (deterministic). Fractional values (e.g. `0.3`) inject errors on approximately 30% of requests. | 0.0 – 1.0 |
| `dropConnectionProbability` | number | The probability (0.0 to 1.0) that a matched request will have its TCP connection dropped without any response being sent, simulating a hard connection failure or network blip. When a connection drop fires it takes priority over error and latency injection. Uses a derived seed for independent but reproducible draws. | 0.0 – 1.0 |
| `retryAfter` | string | Value for the `Retry-After` HTTP header on injected error responses. Typically a number of seconds (e.g. `"30"`) or an HTTP-date. Only included when an error is actually injected. | any string (max 100 chars) |
| `latency` | object | Artificial delay added to every matched response (both normal and error responses). Specified as a Delay ([Creating expectations](creating-expectations.md)) object with `timeUnit` (e.g. `MILLISECONDS`, `SECONDS`) and `value`. Latency is applied in addition to any delay on the action itself and the global response delay. | valid Delay object |
| `seed` | integer | A fixed seed for the random number generator used by `errorProbability`. When set, the same seed + probability always yields the same inject/skip outcome, making tests reproducible. Note: a fixed seed produces the *same* decision on every request (always inject or always skip for a given probability), so it is most useful for making a known-fractional probability deterministic in a specific test. | any long integer |
| `succeedFirst` | integer | The first N matching requests bypass chaos (normal response). Requests 1..N succeed; chaos becomes eligible from request N+1. Combine with `failRequestCount` for a finite fault window. | ≥ 0 (default: omitted = 0) |
| `failRequestCount` | integer | After the `succeedFirst` window, the next M matching requests receive chaos; after `succeedFirst` + M matches the expectation recovers (normal responses). Omit for unlimited faults after the succeed window. | ≥ 1 (default: omitted = unlimited) |
| `outageAfterMillis` | integer | Time-based outage window: chaos becomes active this many milliseconds after the expectation's *first* matched request. Before this point requests behave normally. Combine with `outageDurationMillis` for a self-healing outage. | ≥ 0 (default: omitted = 0) |
| `outageDurationMillis` | integer | Time-based outage window: once the outage has started, chaos stays active for this many milliseconds, then the expectation self-heals and serves normal responses again. Omit for an outage that never ends. | ≥ 1 (default: omitted = unbounded) |
| `truncateBodyAtFraction` | number | Corrupt the response body by keeping only this leading fraction of its bytes (e.g. `0.5` keeps the first half, `0.0` empties the body). Tests how a client copes with a partial / cut-off payload. Applies to the real (non-error) response only and is skipped for streaming bodies. | 0.0 – 1.0 (default: omitted = no truncation) |
| `malformedBody` | boolean | Corrupt the response body by appending a broken-JSON fragment so it fails to parse. Tests client-side body-parsing resilience. Applies to the real (non-error) response only and is skipped for streaming bodies. | true / false (default: omitted = false) |
| `slowResponseChunkSize` | integer | Dribble the response body in chunks of this many bytes (chunked transfer-encoding). Combine with `slowResponseChunkDelay` to trickle the body slowly and test read timeouts. Applies to the real (non-error) response only and is skipped for streaming bodies. | ≥ 1 (default: omitted = no dribble) |
| `slowResponseChunkDelay` | delay | The delay between dribbled chunks (a `{ "timeUnit": ..., "value": ... }` object). Required alongside `slowResponseChunkSize` for the slow response to take effect. | (default: omitted = no dribble) |
| `quotaName` | string | Stateful rate-limit counter key. Expectations sharing the same `quotaName` share one counter (model an upstream account limit). Required (with `quotaLimit` and `quotaWindowMillis`) to enable the quota. | (default: omitted = no quota) |
| `quotaLimit` | integer | Maximum number of requests allowed within the window before requests are rejected. | ≥ 1 (default: omitted = no quota) |
| `quotaWindowMillis` | integer | Fixed-window length in milliseconds. The first request starts the window; it resets after this duration elapses. | ≥ 1 (default: omitted = no quota) |
| `quotaErrorStatus` | integer | The HTTP status returned when the quota is exceeded. | 100–599 (default: 429) |
| `degradationRampMillis` | integer | Gradual degradation: ramp `errorProbability` and `dropConnectionProbability` linearly from 0 up to their configured values over this many milliseconds from the expectation's first match, modelling a dependency that deteriorates over time. Measured with the controllable clock. | ≥ 1 (default: omitted = no ramp) |
| `graphqlErrors` | boolean | Rewrite the response as a GraphQL error envelope: HTTP 200 with a JSON body of the form `{"data":null,"errors":[{"message":"...","extensions":{"code":"..."}}]}`, `Content-Type: application/json`, and `Content-Length` stripped. Takes precedence over `truncateBodyAtFraction` and `malformedBody`. Metered as `fault_type=graphql`. | true / false (default: omitted = false) |
| `graphqlErrorMessage` | string | The message placed in `errors[0].message`. Only used when `graphqlErrors` is true. Defaults to `"simulated GraphQL error"` when omitted. | any string (default: "simulated GraphQL error") |
| `graphqlErrorCode` | string | Optional value placed in `errors[0].extensions.code` (for example `"INTERNAL_SERVER_ERROR"` or `"UNAUTHENTICATED"`). The `extensions` object is omitted entirely when this field is not set. | any string (default: omitted = no extensions) |
| `graphqlNullifyData` | boolean | Controls the `data` field in the GraphQL error envelope. When `true` (the default), `data` is `null` — a full error. When `false`, mock-server tries to parse the original response body as JSON and embed it as the `data` value, simulating a partial success (data plus errors). Falls back to `data: null` if the original body is not valid JSON. | true / false (default: omitted = true, i.e. data:null) |

## Outage windows (time-based)

The `outageAfterMillis` and `outageDurationMillis` fields define a self-healing outage window measured relative to the
expectation's first matched request: chaos is active only from `outageAfterMillis` until `outageAfterMillis` +
`outageDurationMillis` have elapsed, after which the service recovers automatically. This models a dependency that is
healthy for a while, degrades for a bounded period, then comes back — ideal for testing how a service behaves across a
transient downstream outage. The time window composes with the count window and the probability fields: a fault fires
only when the request falls inside the time window *and* the count window *and* the probability draw passes.

Outage windows are measured with mock-server's controllable clock, so tests do not have to wait in real time. Freeze and
advance the clock with the `PUT /mockserver/clock` ([Clock control](clock-control.md)) control-plane endpoint to step deterministically
from "before the outage" to "during the outage" to "recovered" without any `sleep` calls.

### Simulate a complete outage (deterministic)

Setting `errorProbability` to `1.0` makes every matched request return the error. This simulates a complete outage of
the downstream service — useful for game-day exercises and verifying circuit-breaker behaviour.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/critical-service")
    )
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(1.0)
            .withRetryAfter("120")
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"healthy\":true}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/critical-service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"healthy\":true}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "retryAfter": "120"
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/critical-service")
).with_chaos(
    HttpChaosProfile(error_status=503, error_probability=1.0, retry_after="120")
).respond(
    HttpResponse.response('{"healthy":true}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/critical-service')
).with_chaos(
    MockServer::HttpChaosProfile.new(error_status: 503, error_probability: 1.0, retry_after: '120')
).respond(
    MockServer::HttpResponse.response(body: '{"healthy":true}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/critical-service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"healthy\":true}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "retryAfter": "120"
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/critical-service""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""healthy\"":true}""
    },
    ""chaos"": {
        ""errorStatus"": 503,
        ""errorProbability"": 1.0,
        ""retryAfter"": ""120""
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/critical-service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"healthy\":true}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "retryAfter": "120"
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/critical-service'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"healthy":true}'],
        'chaos' => [
            'errorStatus' => 503,
            'errorProbability' => 1.0,
            'retryAfter' => '120',
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/critical-service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"healthy\":true}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "retryAfter": "120"
    }
}'
```

<!-- /tabs -->

## Where chaos applies

Chaos profiles apply to most expectation action types:

| Action type | Chaos supported |
|----|----|
| Mocked response (`httpResponse`) | Yes |
| Response template (`httpResponseTemplate`) | Yes |
| Response class callback | Yes |
| Response object callback | Not yet (uses its own write path) |
| Forward (`httpForward`) | Yes |
| Forward template | Yes |
| Forward class callback | Yes |
| Forward with override (`httpOverrideForwardedRequest`) | Yes |
| Forward with validation | Yes |
| Forward object callback | Not yet (uses its own write path) |
| Unmatched proxy pass-through | Not yet |
| Error (`httpError`) | Not applicable (already a fault action) |

> [!WARNING]
> **Not in this server.** A class callback names a Java class on MockServer's class path, which this server does not
> load; here the class callback rows mean a [callback plugin](../callback-plugins.md).

## Connection drop injection

Connection drop injection closes the TCP connection without sending any response, simulating a hard network failure or
connection reset. This is the most severe fault type and takes priority over error and latency injection when multiple
fault types are configured.

**How it works:** on each matched request, mock-server first draws against `dropConnectionProbability`. If the draw says
"drop," the TCP connection is closed immediately with no response written. When the draw says "skip," the chaos profile
falls through to error injection (if configured) and then latency injection. This ordering ensures that connection
drops, errors, and latency are evaluated as independent faults with a clear priority: **drop \> error \> latency**.

**Common use cases:**

- **Test connection timeout handling:** verify that your HTTP client detects and handles a dropped connection (e.g.
  retries, circuit-breaker tripping)
- **Test network blip resilience:** inject connection drops at a fractional probability to simulate intermittent network
  instability
- **Test proxy/load balancer failover:** simulate a backend disappearing mid-request to verify failover behaviour

### Drop ~50% of connections without a response

Close the TCP connection without sending any response on approximately 50% of matched requests, simulating a hard
network failure or connection reset. Connection drops take priority over error and latency injection.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/service")
    )
    .withChaos(
        httpChaosProfile()
            .withDropConnectionProbability(0.5)
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"status\":\"ok\"}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "dropConnectionProbability": 0.5
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/service")
).with_chaos(
    HttpChaosProfile(drop_connection_probability=0.5)
).respond(
    HttpResponse.response('{"status":"ok"}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/service')
).with_chaos(
    MockServer::HttpChaosProfile.new(drop_connection_probability: 0.5)
).respond(
    MockServer::HttpResponse.response(body: '{"status":"ok"}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "dropConnectionProbability": 0.5
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/service""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""status\"":\""ok\""}""
    },
    ""chaos"": {
        ""dropConnectionProbability"": 0.5
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "dropConnectionProbability": 0.5
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/service'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"status":"ok"}'],
        'chaos' => [
            'dropConnectionProbability' => 0.5,
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "dropConnectionProbability": 0.5
    }
}'
```

<!-- /tabs -->

## Error injection

Error injection replaces the normal response with a synthetic HTTP error. This is the primary mechanism for simulating
downstream service failures.

**How it works:** on each matched request, mock-server draws against `errorProbability`. If the draw says "inject," the
configured `errorStatus` is returned instead of the real response. The response body is a JSON error object and, if
`retryAfter` is set, a `Retry-After` header is included. When the draw says "skip," the normal response (or forwarded
upstream response) is returned unchanged.

**Common use cases:**

- **Test retry logic:** inject 503 errors at 30% probability and verify your client retries with exponential backoff
- **Test rate-limit handling:** inject 429 errors at 100% probability with a `Retry-After` header and verify your client
  respects the wait period
- **Simulate outages:** inject 503 at 100% probability to verify circuit-breaker tripping and fallback behaviour
- **Test error pages and user experience:** inject 500 errors and verify your UI displays a useful error message

### Inject 503 errors 30% of the time with Retry-After

Inject a 503 Service Unavailable error on 30% of matched requests, with a `Retry-After` header telling the client to
wait 30 seconds before retrying. Useful for testing retry logic and backoff strategies.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/service")
    )
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(0.3)
            .withRetryAfter("30")
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"status\":\"ok\"}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "retryAfter": "30"
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/service")
).with_chaos(
    HttpChaosProfile(error_status=503, error_probability=0.3, retry_after="30")
).respond(
    HttpResponse.response('{"status":"ok"}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/service')
).with_chaos(
    MockServer::HttpChaosProfile.new(error_status: 503, error_probability: 0.3, retry_after: '30')
).respond(
    MockServer::HttpResponse.response(body: '{"status":"ok"}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "retryAfter": "30"
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/service""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""status\"":\""ok\""}""
    },
    ""chaos"": {
        ""errorStatus"": 503,
        ""errorProbability"": 0.3,
        ""retryAfter"": ""30""
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "retryAfter": "30"
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/service'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"status":"ok"}'],
        'chaos' => [
            'errorStatus' => 503,
            'errorProbability' => 0.3,
            'retryAfter' => '30',
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "retryAfter": "30"
    }
}'
```

<!-- /tabs -->

## Latency injection

Latency injection adds artificial delay to the response without changing its content or status code. This is useful for
testing how your application handles slow dependencies.

**How it works:** the `latency` delay is applied to **every** matched response — whether or not an error is also
injected. It is added on top of any delay configured on the action itself and any global response delay
(`mockserver.globalResponseDelayMillis`).

**Common use cases:**

- **Test timeout handling:** inject 5-second latency and verify your client times out gracefully
- **Test deadline propagation:** inject latency into one service in a call chain and verify deadlines propagate
  correctly
- **Test loading states:** inject 2-second latency and verify your UI shows a loading indicator
- **Test slow upstream in proxy mode:** forward requests to a real service with added latency to see how your
  application copes with a sluggish dependency

For more complex latency patterns (uniform distribution, log-normal, gaussian), use the `delay` field on the response
action itself. See [Creating expectations](creating-expectations.md) and Scalability & Latency ([Performance](performance.md)) for details.

### Inject latency into responses

Add artificial latency to responses without changing the status code. Useful for testing timeout handling, slow-response
UX, and deadline propagation across services.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/slow-dependency")
    )
    .withChaos(
        httpChaosProfile()
            .withLatency(
                new Delay(TimeUnit.MILLISECONDS, 2000)
            )
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"result\":\"delayed\"}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/slow-dependency"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"result\":\"delayed\"}"
    },
    "chaos": {
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 2000
        }
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile, Delay

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/slow-dependency")
).with_chaos(
    HttpChaosProfile(latency=Delay(time_unit="MILLISECONDS", value=2000))
).respond(
    HttpResponse.response('{"result":"delayed"}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/slow-dependency')
).with_chaos(
    MockServer::HttpChaosProfile.new(latency: MockServer::Delay.new(time_unit: 'MILLISECONDS', value: 2000))
).respond(
    MockServer::HttpResponse.response(body: '{"result":"delayed"}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/slow-dependency"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"result\":\"delayed\"}"
    },
    "chaos": {
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 2000
        }
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/slow-dependency""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""result\"":\""delayed\""}""
    },
    ""chaos"": {
        ""latency"": {
            ""timeUnit"": ""MILLISECONDS"",
            ""value"": 2000
        }
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/slow-dependency"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"result\":\"delayed\"}"
    },
    "chaos": {
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 2000
        }
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/slow-dependency'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"result":"delayed"}'],
        'chaos' => [
            'latency' => ['timeUnit' => 'MILLISECONDS', 'value' => 2000],
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/slow-dependency"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"result\":\"delayed\"}"
    },
    "chaos": {
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 2000
        }
    }
}'
```

<!-- /tabs -->

## Body corruption

Body corruption damages the *payload* of an otherwise-successful response so you can test how robustly your client
parses what it receives — independently of the status code. Two fields are available and can be combined:

- **`truncateBodyAtFraction`** — keeps only a leading fraction of the body bytes (for example `0.5` returns the first
  half of the body, `0.0` returns an empty body). Simulates a connection that delivered a partial / cut-off payload.
- **`malformedBody`** — appends a broken-JSON fragment to the body so a JSON parser fails. Simulates a corrupted or
  truncated-then-garbled payload.

**How it works:** body corruption is **deterministic** — it is not subject to a probability draw. It applies to the real
(mocked or forwarded) response whenever the request is inside the active count window and time-based outage window. When
both fields are set, the body is truncated first and the malformed fragment is then appended. To keep the response
well-framed, mock-server removes any stale `Content-Length` header so the response encoder sets the correct length for
the corrupted body, and preserves the original `Content-Type`.

**Priority:** connection-drop and error injection take precedence — when an error status is injected, its synthetic
error body is returned *uncorrupted*. Body corruption only affects the real response that would otherwise have been
returned. Streaming response bodies are not corrupted (the LLM response path has its own mid-stream truncation).

**Common use cases:**

- **Test JSON-parsing resilience:** set `malformedBody: true` and verify your client surfaces a clear parse error rather
  than crashing.
- **Test partial-response handling:** set `truncateBodyAtFraction: 0.5` and verify your client detects the short /
  incomplete payload.
- **Test a flaky upstream in proxy mode:** attach body corruption to a forward action to see how your application copes
  with a dependency returning damaged payloads.

### Truncate and malform the response body

Corrupt the response body on every matched request: keep only the first half of the bytes (`truncateBodyAtFraction:
0.5`) then append a broken-JSON fragment (`malformedBody: true`). Body corruption is deterministic — no probability draw
— and tests how robustly your client parses a partial / garbled payload.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/service")
    )
    .withChaos(
        httpChaosProfile()
            .withTruncateBodyAtFraction(0.5)
            .withMalformedBody(true)
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"status\":\"ok\",\"items\":[1,2,3,4]}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\",\"items\":[1,2,3,4]}"
    },
    "chaos": {
        "truncateBodyAtFraction": 0.5,
        "malformedBody": true
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/service")
).with_chaos(
    HttpChaosProfile(truncate_body_at_fraction=0.5, malformed_body=True)
).respond(
    HttpResponse.response('{"status":"ok","items":[1,2,3,4]}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/service')
).with_chaos(
    MockServer::HttpChaosProfile.new(truncate_body_at_fraction: 0.5, malformed_body: true)
).respond(
    MockServer::HttpResponse.response(body: '{"status":"ok","items":[1,2,3,4]}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\",\"items\":[1,2,3,4]}"
    },
    "chaos": {
        "truncateBodyAtFraction": 0.5,
        "malformedBody": true
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/service""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""status\"":\""ok\"",\""items\"":[1,2,3,4]}""
    },
    ""chaos"": {
        ""truncateBodyAtFraction"": 0.5,
        ""malformedBody"": true
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\",\"items\":[1,2,3,4]}"
    },
    "chaos": {
        "truncateBodyAtFraction": 0.5,
        "malformedBody": true
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/service'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"status":"ok","items":[1,2,3,4]}'],
        'chaos' => [
            'truncateBodyAtFraction' => 0.5,
            'malformedBody' => true,
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\",\"items\":[1,2,3,4]}"
    },
    "chaos": {
        "truncateBodyAtFraction": 0.5,
        "malformedBody": true
    }
}'
```

<!-- /tabs -->

## GraphQL error injection

GraphQL APIs always return HTTP 200, even for errors — error details are carried in a JSON `errors` array in the
response body. Standard HTTP error injection (which changes the status code to 500 or 503) does not reproduce this
pattern. The `graphqlErrors` flag rewrites the response into a spec-compliant GraphQL error envelope so your GraphQL
client's error-handling logic is exercised correctly.

**How it works:** when `graphqlErrors: true` is set, mock-server replaces the response body with a JSON envelope of the
form:

```json
{"data":null,"errors":[{"message":"simulated GraphQL error","extensions":{"code":"INTERNAL_SERVER_ERROR"}}]}
```

The response is sent as HTTP 200 with `Content-Type: application/json`. Any stale `Content-Length` header is removed.
Set `graphqlNullifyData: false` to embed the original response body JSON as the `data` value instead — this simulates a
partial success where the server returns some data alongside errors (a common pattern in GraphQL APIs that use partial
responses).

**Priority:** `graphqlErrors` takes precedence over `truncateBodyAtFraction` and `malformedBody` — when GraphQL
injection is active, body corruption is skipped because the envelope is the intended body. The slow-response dribble
(`slowResponseChunkSize` + `slowResponseChunkDelay`) still applies to trickle the envelope. Like body corruption,
GraphQL injection is deterministic (no probability draw) and respects the count window (`succeedFirst` /
`failRequestCount`). Error and connection-drop injection (which change the HTTP status) still take priority over
everything — GraphQL injection only fires on the real, non-error response path.

**Works with service-scoped chaos too:** `graphqlErrors` can be set on a service-scoped profile (`PUT
/mockserver/serviceChaos`), making it easy to inject GraphQL errors into all matching forwards to a GraphQL upstream
without touching individual expectations.

```text
// Simulate a full GraphQL error on all calls to a GraphQL service
PUT /mockserver/serviceChaos
{
  "host": "graphql.api.svc",
  "chaos": {
    "graphqlErrors": true,
    "graphqlErrorMessage": "upstream database unavailable",
    "graphqlErrorCode": "INTERNAL_SERVER_ERROR"
  }
}

// Simulate a partial success (data present alongside errors)
PUT /mockserver/serviceChaos
{
  "host": "graphql.api.svc",
  "chaos": {
    "graphqlErrors": true,
    "graphqlNullifyData": false,
    "graphqlErrorMessage": "partial result: one field failed",
    "graphqlErrorCode": "DOWNSTREAM_ERROR"
  }
}
```

**Common use cases:**

- **Test GraphQL error handling:** verify that your client reads `errors[0].message` and surfaces it to the user instead
  of silently treating the HTTP 200 as a success.
- **Test per-error-code branching:** set `graphqlErrorCode` to a code your client acts on (e.g. `"UNAUTHENTICATED"`) and
  verify the client triggers a re-authentication flow.
- **Test partial-success handling:** set `graphqlNullifyData: false` and verify your client renders the partial data
  while also surfacing the error.

## Slow (dribbled) response

A slow response trickles the response body to the client in small chunks with a delay between each, instead of sending
it all at once. This is useful for testing read timeouts and slow-network behaviour — distinct from `latency` (which
delays the *whole* response by a fixed amount before sending it).

**How it works:** set `slowResponseChunkSize` (bytes per chunk) *and* `slowResponseChunkDelay` (the delay between
chunks). mock-server then sends the body using chunked transfer-encoding, writing one chunk at a time with the
configured delay between them. Both fields are required — a chunk size with no delay simply chunks the body without
slowing it down. Like body corruption, the slow response is deterministic, applies to the real (mocked or forwarded)
response within the active count and outage windows, and is skipped for streaming bodies. It is metered as
`fault_type=slow`.

**Common use cases:**

- **Test read timeouts:** dribble a body in 1-byte chunks with a 1-second delay and verify your client's socket read
  timeout fires.
- **Test slow-network handling:** trickle a large payload to verify progress indicators and partial-read handling.

### Dribble the response body one byte per second

Trickle the response body to the client one byte at a time with a one-second delay between chunks, instead of sending it
all at once. Both `slowResponseChunkSize` (bytes per chunk) *and* `slowResponseChunkDelay` (the delay between chunks)
are required for the slow response to take effect. Useful for exercising read timeouts.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/service")
    )
    .withChaos(
        httpChaosProfile()
            .withSlowResponseChunkSize(1)
            .withSlowResponseChunkDelay(
                new Delay(TimeUnit.MILLISECONDS, 1000)
            )
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"status\":\"ok\"}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "slowResponseChunkSize": 1,
        "slowResponseChunkDelay": {
            "timeUnit": "MILLISECONDS",
            "value": 1000
        }
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile, Delay

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/service")
).with_chaos(
    HttpChaosProfile(
        slow_response_chunk_size=1,
        slow_response_chunk_delay=Delay(time_unit="MILLISECONDS", value=1000)
    )
).respond(
    HttpResponse.response('{"status":"ok"}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/service')
).with_chaos(
    MockServer::HttpChaosProfile.new(
        slow_response_chunk_size: 1,
        slow_response_chunk_delay: MockServer::Delay.new(time_unit: 'MILLISECONDS', value: 1000)
    )
).respond(
    MockServer::HttpResponse.response(body: '{"status":"ok"}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "slowResponseChunkSize": 1,
        "slowResponseChunkDelay": {
            "timeUnit": "MILLISECONDS",
            "value": 1000
        }
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/service""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""status\"":\""ok\""}""
    },
    ""chaos"": {
        ""slowResponseChunkSize"": 1,
        ""slowResponseChunkDelay"": {
            ""timeUnit"": ""MILLISECONDS"",
            ""value"": 1000
        }
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "slowResponseChunkSize": 1,
        "slowResponseChunkDelay": {
            "timeUnit": "MILLISECONDS",
            "value": 1000
        }
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/service'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"status":"ok"}'],
        'chaos' => [
            'slowResponseChunkSize' => 1,
            'slowResponseChunkDelay' => ['timeUnit' => 'MILLISECONDS', 'value' => 1000],
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "slowResponseChunkSize": 1,
        "slowResponseChunkDelay": {
            "timeUnit": "MILLISECONDS",
            "value": 1000
        }
    }
}'
```

<!-- /tabs -->

## Stateful request quota (rate limit)

The request quota is a **deterministic, stateful** fixed-window rate limit — the counterpart to the probabilistic 429
(which fires randomly per request). It lets you drive an application into a *hard* rate limit: "the 5th call within 60
seconds gets 429."

**How it works:** set `quotaName`, `quotaLimit` and `quotaWindowMillis`. mock-server counts matched requests against the
named quota; once the count exceeds `quotaLimit` within the current window, further requests are rejected with
`quotaErrorStatus` (default 429) and the `retryAfter` header. The window is fixed: the first request starts it and it
resets `quotaWindowMillis` later. Expectations that share a `quotaName` share one counter, so you can model a single
upstream account limit spread across several mocks. The counter is process-wide and is cleared on server reset.

The quota gate takes priority over the probabilistic error and the body/slow faults (it is evaluated right after the
connection-drop check), so a rate-limited request always returns the quota status. A misconfigured quota (any of the
three fields missing) is ignored.

When the quota is combined with a count window (`succeedFirst` / `failRequestCount`), only requests inside that window
count against the quota — requests in the "succeed" or "recovered" phases are not counted. Most setups use the quota on
its own, where every matched request counts.

### Simulate 429 rate limiting

Always return a 429 Too Many Requests error with a `Retry-After` header. Set `errorProbability` to `1.0` for
deterministic behaviour (every request is rejected). Useful for testing how your application handles rate limiting from
third-party APIs.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/external-service")
    )
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(429)
            .withErrorProbability(1.0)
            .withRetryAfter("60")
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"data\":\"result\"}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/external-service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"data\":\"result\"}"
    },
    "chaos": {
        "errorStatus": 429,
        "errorProbability": 1.0,
        "retryAfter": "60"
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/external-service")
).with_chaos(
    HttpChaosProfile(error_status=429, error_probability=1.0, retry_after="60")
).respond(
    HttpResponse.response('{"data":"result"}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/external-service')
).with_chaos(
    MockServer::HttpChaosProfile.new(error_status: 429, error_probability: 1.0, retry_after: '60')
).respond(
    MockServer::HttpResponse.response(body: '{"data":"result"}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/external-service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"data\":\"result\"}"
    },
    "chaos": {
        "errorStatus": 429,
        "errorProbability": 1.0,
        "retryAfter": "60"
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/external-service""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""data\"":\""result\""}""
    },
    ""chaos"": {
        ""errorStatus"": 429,
        ""errorProbability"": 1.0,
        ""retryAfter"": ""60""
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/external-service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"data\":\"result\"}"
    },
    "chaos": {
        "errorStatus": 429,
        "errorProbability": 1.0,
        "retryAfter": "60"
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/external-service'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"data":"result"}'],
        'chaos' => [
            'errorStatus' => 429,
            'errorProbability' => 1.0,
            'retryAfter' => '60',
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/external-service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"data\":\"result\"}"
    },
    "chaos": {
        "errorStatus": 429,
        "errorProbability": 1.0,
        "retryAfter": "60"
    }
}'
```

<!-- /tabs -->

## Service-scoped chaos

Instead of attaching a `chaos` block to every forwarding expectation, you can register one chaos profile for an entire
upstream **host** and have it applied to all matched forwards to that host — the ergonomic "break service X" control.
This is useful when running mock-server as a chaos proxy in front of one or more upstreams.

Register, read and clear service-scoped chaos through a control-plane endpoint (protected by control-plane
authentication when configured):

```text
// register a profile for a host (replaces any existing one for that host)
PUT /mockserver/serviceChaos
{ "host": "payments.svc", "chaos": { "errorStatus": 503, "errorProbability": 0.3, "latency": { "timeUnit": "MILLISECONDS", "value": 500 } } }

// one call = "break payments.svc for 5 minutes, then auto-heal" (time-boxed chaos)
PUT /mockserver/serviceChaos
{ "host": "payments.svc", "chaos": { "errorStatus": 503, "errorProbability": 0.3 }, "ttlMillis": 300000 }

// remove the profile for a host
PUT /mockserver/serviceChaos
{ "host": "payments.svc", "remove": true }

// clear all service-scoped chaos
PUT /mockserver/serviceChaos
{ "clear": true }

// read the current host -> profile registrations
GET /mockserver/serviceChaos
```

**How it works:** on a matched *forward* expectation that has no `chaos` of its own, mock-server looks up the profile
registered for the request's `Host` header (matched case-insensitively, ignoring any `:port`) and applies it to the
forwarded response. An expectation that defines its own `chaos` always takes precedence. The anonymous, unmatched proxy
fall-through path is not affected, and the registrations are cleared on server reset. Because a service-scoped profile
has no single owning expectation, the per-expectation count window, outage window and degradation ramp are not anchored
— service-scoped profiles are best used for the steady-state faults (errors, drops, latency, body corruption, slow
response, and the host-independent quota).

**Time-to-live (auto-revert):** add an optional `ttlMillis` to a registration and the chaos automatically reverts that
many milliseconds later — a "dead-man's switch" so the fault self-heals even if the matching clear is never sent (for
example, an external chaos orchestrator crashes mid-experiment). It is the time-boxed one-shot form: a single call
breaks a host for a bounded window. Expiry is measured with the controllable clock, so it tracks real time by default
but is deterministic under `PUT /mockserver/clock` freeze/advance. Without `ttlMillis` a registration persists until
explicitly cleared or the server is reset. `GET /mockserver/serviceChaos` reports a `ttlRemainingMillis` map alongside
the active profiles, so you can see the countdown for each time-boxed registration.

Besides the REST endpoint, convenience wrappers are available in the client libraries — Java
(`mockServerClient.setServiceChaos(host, chaos)` / `removeServiceChaos(host)` / `clearServiceChaos()` /
`serviceChaosStatus()`), Node (`setServiceChaos` / `removeServiceChaos` / `clearServiceChaos` / `serviceChaosStatus`),
Python (`set_service_chaos` / `remove_service_chaos` / `clear_service_chaos` / `service_chaos_status`), and Ruby (the
same snake-case names) — and via the `manage_service_chaos` MCP tool (`action` of `register` / `remove` / `clear`) for
AI assistants.

The dashboard UI ([Dashboard](dashboard.md)) also has a **Chaos** tab for managing service-scoped chaos interactively: register a host
with an error status / error probability / drop probability / latency (and an optional TTL), see every active
registration with a summary of its faults, watch the live TTL auto-revert countdown, and remove a single host or clear
them all.

Because the control plane is a single HTTP call with a built-in TTL safety timer, it is also the integration point for
external chaos orchestrators — register the fault at the start of an experiment, verify the application copes, and let
the TTL revert it even if the orchestrator never sends the clear. [See Driving mock-server from Chaos
Orchestrators](chaos-orchestrators.md) for Chaos Toolkit, AWS FIS, Azure Chaos Studio and LitmusChaos recipes.

## Live tuning of service chaos (PATCH)

Once a service-scoped chaos profile is registered, you can update individual fields without replacing the whole profile
and without restarting mock-server. Use `PATCH /mockserver/serviceChaos` to apply **JSON Merge Patch** semantics: only
non-null fields in the request body are updated; all other fields and the current TTL are preserved.

This is useful when you want to adjust a live experiment's fault rates mid-run — for example, ramp error probability up
or down while the application is running — without having to recreate the profile or lose the TTL countdown on an active
time-boxed registration.

```text
// Increase the error probability on an already-active profile without touching latency or TTL
PATCH /mockserver/serviceChaos
{ "host": "payments.svc", "chaos": { "errorProbability": 0.9 } }

// Switch from error injection to connection-drop injection mid-experiment
PATCH /mockserver/serviceChaos
{ "host": "payments.svc", "chaos": { "errorProbability": 0.0, "dropConnectionProbability": 0.5 } }

// Add latency to an existing error-injection profile
PATCH /mockserver/serviceChaos
{ "host": "payments.svc", "chaos": { "latency": { "timeUnit": "MILLISECONDS", "value": 2000 } } }
```

**Semantics:** the `PATCH` request requires a `host` field and a `chaos` object containing at least one field to update.
Only the fields you supply are changed — unspecified fields in the existing profile are left unchanged. If no profile
exists yet for the host, the partial is registered as a new profile with no TTL. The TTL of an existing timed
registration is always preserved; `PATCH` cannot change or extend it. To replace a profile entirely, use `PUT
/mockserver/serviceChaos`.

The response body echoes the host and the resulting merged chaos profile:

```jsonc
{ "status": "patched", "host": "payments.svc", "chaos": { "errorStatus": 503, "errorProbability": 0.9, "latency": { ... } } }
```

## Gradual degradation

Gradual degradation models a dependency that **deteriorates over time** rather than failing all at once — useful for
testing alerting thresholds and SLO error-budget burn.

**How it works:** set `degradationRampMillis`. The probabilistic fault rates — `errorProbability` and
`dropConnectionProbability` — are scaled by a factor that climbs linearly from `0.0` at the expectation's first matched
request to `1.0` once the ramp duration has elapsed, then stays at full strength. So an expectation with
`errorProbability: 1.0` and `degradationRampMillis: 600000` injects no errors at first, ~50% of requests at the 5-minute
mark, and 100% after 10 minutes. The ramp is measured with mock-server's controllable clock, so it is deterministic
under clock freeze/advance (`PUT /mockserver/clock`) with no real-time waiting. Only the probabilistic rates ramp — the
deterministic faults (latency, body corruption, slow response, quota) are unaffected.

### Ramp the error rate up to 100% over 10 minutes

Model a dependency that deteriorates over time: with `errorProbability: 1.0` and `degradationRampMillis: 600000`, no
errors are injected at first, ~50% of requests fail at the 5-minute mark, and 100% fail after 10 minutes. The ramp is
measured with mock-server's controllable clock, so it is deterministic under clock freeze/advance.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/service")
    )
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(1.0)
            .withDegradationRampMillis(600000L)
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"status\":\"ok\"}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "degradationRampMillis": 600000
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/service")
).with_chaos(
    HttpChaosProfile(error_status=503, error_probability=1.0, degradation_ramp_millis=600000)
).respond(
    HttpResponse.response('{"status":"ok"}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/service')
).with_chaos(
    MockServer::HttpChaosProfile.new(error_status: 503, error_probability: 1.0, degradation_ramp_millis: 600000)
).respond(
    MockServer::HttpResponse.response(body: '{"status":"ok"}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "degradationRampMillis": 600000
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/service""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""status\"":\""ok\""}""
    },
    ""chaos"": {
        ""errorStatus"": 503,
        ""errorProbability"": 1.0,
        ""degradationRampMillis"": 600000
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "degradationRampMillis": 600000
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/service'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"status":"ok"}'],
        'chaos' => [
            'errorStatus' => 503,
            'errorProbability' => 1.0,
            'degradationRampMillis' => 600000,
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "degradationRampMillis": 600000
    }
}'
```

<!-- /tabs -->

## Reproducibility with seed

When `errorProbability` is fractional (not 0.0 or 1.0), the inject/skip decision is random by default. Set the `seed`
field to a fixed value to make this decision deterministic and reproducible across test runs.

**Determinism rules:**

- `errorProbability` of `0.0` (or omitted) — errors are **never** injected, regardless of seed
- `errorProbability` of `1.0` — errors are **always** injected, regardless of seed
- Fractional values — the decision depends on a single random draw; with a fixed `seed`, the same draw is made every
  time (same result on every request)

**Note:** a fixed seed with a fractional probability yields the same decision on *every* request (always inject or
always skip), because the seed resets the random state for each evaluation. This is by design — it ensures test
reproducibility. For probabilistic variation within a single test run, omit the seed.

### Combined error and latency injection with reproducible seed

Combine error injection and latency injection in a single chaos profile. The `seed` makes the probabilistic error
decision reproducible across runs — the same seed always produces the same inject/skip outcome for a given probability.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/payments")
    )
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(500)
            .withErrorProbability(0.1)
            .withRetryAfter("10")
            .withLatency(
                new Delay(TimeUnit.MILLISECONDS, 500)
            )
            .withSeed(42L)
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"transactionId\":\"abc-123\"}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/payments"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"transactionId\":\"abc-123\"}"
    },
    "chaos": {
        "errorStatus": 500,
        "errorProbability": 0.1,
        "retryAfter": "10",
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 500
        },
        "seed": 42
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile, Delay

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/payments")
).with_chaos(
    HttpChaosProfile(
        error_status=500,
        error_probability=0.1,
        retry_after="10",
        latency=Delay(time_unit="MILLISECONDS", value=500),
        seed=42
    )
).respond(
    HttpResponse.response('{"transactionId":"abc-123"}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/payments')
).with_chaos(
    MockServer::HttpChaosProfile.new(
        error_status: 500,
        error_probability: 0.1,
        retry_after: '10',
        latency: MockServer::Delay.new(time_unit: 'MILLISECONDS', value: 500),
        seed: 42
    )
).respond(
    MockServer::HttpResponse.response(body: '{"transactionId":"abc-123"}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/payments"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"transactionId\":\"abc-123\"}"
    },
    "chaos": {
        "errorStatus": 500,
        "errorProbability": 0.1,
        "retryAfter": "10",
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 500
        },
        "seed": 42
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/payments""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""transactionId\"":\""abc-123\""}""
    },
    ""chaos"": {
        ""errorStatus"": 500,
        ""errorProbability"": 0.1,
        ""retryAfter"": ""10"",
        ""latency"": {
            ""timeUnit"": ""MILLISECONDS"",
            ""value"": 500
        },
        ""seed"": 42
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/payments"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"transactionId\":\"abc-123\"}"
    },
    "chaos": {
        "errorStatus": 500,
        "errorProbability": 0.1,
        "retryAfter": "10",
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 500
        },
        "seed": 42
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/payments'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"transactionId":"abc-123"}'],
        'chaos' => [
            'errorStatus' => 500,
            'errorProbability' => 0.1,
            'retryAfter' => '10',
            'latency' => ['timeUnit' => 'MILLISECONDS', 'value' => 500],
            'seed' => 42,
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/payments"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"transactionId\":\"abc-123\"}"
    },
    "chaos": {
        "errorStatus": 500,
        "errorProbability": 0.1,
        "retryAfter": "10",
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 500
        },
        "seed": 42
    }
}'
```

<!-- /tabs -->

## Chaos proxy: injecting faults into real services

A main use of chaos profiles is on **forwarded/proxied responses**. Instead of mocking a service, you
can forward requests to the real upstream and inject faults into the responses mock-server relays back to the caller.

This turns mock-server into a **chaos proxy** — sit it between your application and a dependency (internal service or
external API) and test what happens when that dependency becomes unreliable.

### How HTTP chaos reaches proxied traffic

The plain proxy fall-through (when no expectation matches a request) does not add HTTP-level chaos. HTTP faults on
proxied traffic flow through one of three mechanisms:

- **Forwarding expectation with a chaos clause** — an expectation whose action is `httpForward` (pointing at the real
  upstream) and that carries a `chaos` block. mock-server forwards the request, receives the real upstream response,
  applies the chaos profile to it, and returns the degraded response to the caller.
- **[Service-scoped chaos](#service-scoped-chaos)** — register a chaos profile for an upstream host with `PUT
  /mockserver/serviceChaos`. mock-server applies it to all matched forwards to that host without touching any
  expectation. Useful for live-patching a running deployment.
- **[TCP-layer chaos](#tcp-layer-chaos)** — register connection-level faults with `PUT /mockserver/tcpChaos`. These
  operate before HTTP is parsed, so they affect all traffic on a connection including proxied responses.

### Pattern 1: catch-all forward expectation with chaos

The most common "misbehaving upstream" pattern: match everything, forward to the real backend, and degrade every
response. Register a single catch-all expectation:

### Catch-all forward expectation with chaos

Match *all* requests, forward each to the real backend, and degrade every response — a 503 error on 30% of responses
plus 500 ms latency on every response. This turns mock-server into a misbehaving upstream for `payments.example.com`
without any application code change.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
    )
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(0.3)
            .withLatency(
                new Delay(TimeUnit.MILLISECONDS, 500)
            )
    )
    .forward(
        forward()
            .withHost("payments.example.com")
            .withPort(443)
            .withScheme(HttpForward.Scheme.HTTPS)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {},
    "httpForward": {
        "host": "payments.example.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 500
        }
    },
    "times": {
        "unlimited": true
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpChaosProfile, HttpForward, Delay

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request()
).with_chaos(
    HttpChaosProfile(
        error_status=503,
        error_probability=0.3,
        latency=Delay(time_unit="MILLISECONDS", value=500)
    )
).forward(
    HttpForward(host="payments.example.com", port=443, scheme="HTTPS")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request
).with_chaos(
    MockServer::HttpChaosProfile.new(
        error_status: 503,
        error_probability: 0.3,
        latency: MockServer::Delay.new(time_unit: 'MILLISECONDS', value: 500)
    )
).forward(
    MockServer::HttpForward.new(host: 'payments.example.com', port: 443, scheme: 'HTTPS')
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
    body := []byte(`{
    "httpRequest": {},
    "httpForward": {
        "host": "payments.example.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 500
        }
    },
    "times": {
        "unlimited": true
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {},
    ""httpForward"": {
        ""host"": ""payments.example.com"",
        ""port"": 443,
        ""scheme"": ""HTTPS""
    },
    ""chaos"": {
        ""errorStatus"": 503,
        ""errorProbability"": 0.3,
        ""latency"": {
            ""timeUnit"": ""MILLISECONDS"",
            ""value"": 500
        }
    },
    ""times"": {
        ""unlimited"": true
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {},
    "httpForward": {
        "host": "payments.example.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 500
        }
    },
    "times": {
        "unlimited": true
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => new stdClass(),
        'httpForward' => [
            'host' => 'payments.example.com',
            'port' => 443,
            'scheme' => 'HTTPS',
        ],
        'chaos' => [
            'errorStatus' => 503,
            'errorProbability' => 0.3,
            'latency' => ['timeUnit' => 'MILLISECONDS', 'value' => 500],
        ],
        'times' => ['unlimited' => true],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {},
    "httpForward": {
        "host": "payments.example.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 500
        }
    },
    "times": {
        "unlimited": true
    }
}'
```

<!-- /tabs -->

This expectation matches *all* requests, forwards each one to `payments.example.com:443`, and — before returning the
response to the caller — injects a 503 error on 30% of responses and adds 500 ms latency to every response. Your
application connects to mock-server; mock-server connects to the real backend. No application code changes are required.

To restrict chaos injection to a specific path, add `path` (or any other matcher) to `httpRequest`. Requests that do not
match the expectation are forwarded unchanged by the default proxy fall-through (`attemptToProxyIfNoMatchingExpectation:
true`).

### Inject faults into forwarded/proxied upstream responses

Chaos profiles work on forwarded (proxied) responses too — not just mocked responses. This lets you inject faults into
calls to real upstream services, making mock-server a chaos proxy for testing how your application handles unreliable
dependencies.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/upstream-service")
    )
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(0.5)
            .withLatency(
                new Delay(TimeUnit.MILLISECONDS, 1000)
            )
    )
    .forward(
        forward()
            .withHost("upstream.example.com")
            .withPort(443)
            .withScheme(HttpForward.Scheme.HTTPS)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/upstream-service"
    },
    "httpForward": {
        "host": "upstream.example.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.5,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 1000
        }
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpChaosProfile, HttpForward, Delay

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/upstream-service")
).with_chaos(
    HttpChaosProfile(
        error_status=503,
        error_probability=0.5,
        latency=Delay(time_unit="MILLISECONDS", value=1000)
    )
).forward(
    HttpForward(host="upstream.example.com", port=443, scheme="HTTPS")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/upstream-service')
).with_chaos(
    MockServer::HttpChaosProfile.new(
        error_status: 503,
        error_probability: 0.5,
        latency: MockServer::Delay.new(time_unit: 'MILLISECONDS', value: 1000)
    )
).forward(
    MockServer::HttpForward.new(host: 'upstream.example.com', port: 443, scheme: 'HTTPS')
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/upstream-service"
    },
    "httpForward": {
        "host": "upstream.example.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.5,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 1000
        }
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/upstream-service""
    },
    ""httpForward"": {
        ""host"": ""upstream.example.com"",
        ""port"": 443,
        ""scheme"": ""HTTPS""
    },
    ""chaos"": {
        ""errorStatus"": 503,
        ""errorProbability"": 0.5,
        ""latency"": {
            ""timeUnit"": ""MILLISECONDS"",
            ""value"": 1000
        }
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/upstream-service"
    },
    "httpForward": {
        "host": "upstream.example.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.5,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 1000
        }
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/upstream-service'],
        'httpForward' => [
            'host' => 'upstream.example.com',
            'port' => 443,
            'scheme' => 'HTTPS',
        ],
        'chaos' => [
            'errorStatus' => 503,
            'errorProbability' => 0.5,
            'latency' => ['timeUnit' => 'MILLISECONDS', 'value' => 1000],
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/upstream-service"
    },
    "httpForward": {
        "host": "upstream.example.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.5,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 1000
        }
    }
}'
```

<!-- /tabs -->

### Pattern 2: service-scoped chaos (live-patch without an expectation)

To degrade all forwarded traffic to a host without creating or modifying any expectation, use [service-scoped
chaos](#service-scoped-chaos):

```text
// Break payments.example.com for 5 minutes, then auto-heal
PUT /mockserver/serviceChaos
{ "host": "payments.example.com", "chaos": { "errorStatus": 503, "errorProbability": 0.3 }, "ttlMillis": 300000 }

// Clear it immediately
PUT /mockserver/serviceChaos
{ "host": "payments.example.com", "remove": true }
```

See the [Service-scoped Chaos](#service-scoped-chaos) section below for the full endpoint reference, PATCH live-tuning,
TTL countdown, and client library wrappers.

### Deployment patterns

- **Forward proxy:** configure your application's `HTTP_PROXY` / `HTTPS_PROXY` environment variables to point at
  mock-server, then create forward expectations with chaos profiles for specific hosts/paths
- **Reverse proxy:** put mock-server in front of a specific upstream service (using mock-server's `proxyRemoteHost` /
  `proxyRemotePort` configuration) and add chaos profiles to inject faults
- **Kubernetes sidecar or egress proxy:** deploy mock-server as a sidecar container or egress proxy in your K8s
  pod/namespace and route specific traffic through it with chaos injection enabled

mock-server operates at the **HTTP layer (L7)** and requires either explicit routing **or** transparent interception
(Linux iptables `REDIRECT` / `TPROXY`) to place it in-path — see [Transparent Proxy / Sidecar
Mode](transparent-proxy.md). [See Isolating Single Service](isolating-single-service.md) for detailed proxy deployment
patterns.

## Stateful / count-based faults

The `succeedFirst` and `failRequestCount` fields let you define a **window** of request numbers where chaos is active.
This enables deterministic, count-based fault patterns without writing custom test logic.

**How the window works:** mock-server tracks the 1-based match count for each expectation. For every matched request,
the chaos profile checks whether the current match count falls within the eligible window:

1.  **Requests 1 .. succeedFirst** — normal response (chaos is suppressed)
2.  **Requests (succeedFirst + 1) .. (succeedFirst + failRequestCount)** — chaos is eligible (subject to
    `errorProbability`)
3.  **Requests beyond succeedFirst + failRequestCount** — normal response (recovery)

When both fields are omitted, every request is eligible for chaos (backward compatible with the original
probabilistic-only behaviour).

**Canonical patterns:**

- **Fail first N then recover** (retry/backoff testing) — `succeedFirst: 0`, `failRequestCount: N`. The first N requests
  receive the chaos error; subsequent requests succeed normally.
- **Succeed first N then fail** (delayed failure testing) — `succeedFirst: N`, `failRequestCount` omitted. Requests 1..N
  succeed; every request after N receives the chaos error.
- **Fail only the Nth request** (single-fault testing) — `succeedFirst: N-1`, `failRequestCount: 1`. Only request N gets
  the error; requests before and after succeed normally.

The count window composes with `errorProbability`: a request must be within the window **and** pass the probability
check to receive a fault. Latency injection follows the same window — chaos latency is only applied to requests within
the eligible window.

### Fail the first 2 requests then recover (retry/backoff testing)

Use `failRequestCount` to make the first N requests fail, then recover automatically. This is ideal for testing that
your client retries and eventually succeeds. In this example the first 2 matching requests return a 503 error; from
request 3 onward the normal 200 response is returned.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/api/service")
    )
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(1.0)
            .withFailRequestCount(2)
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"status\":\"ok\"}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "failRequestCount": 2
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest.request("/api/service")
).with_chaos(
    HttpChaosProfile(error_status=503, error_probability=1.0, fail_request_count=2)
).respond(
    HttpResponse.response('{"status":"ok"}', status_code=200)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.request(path: '/api/service')
).with_chaos(
    MockServer::HttpChaosProfile.new(error_status: 503, error_probability: 1.0, fail_request_count: 2)
).respond(
    MockServer::HttpResponse.response(body: '{"status":"ok"}', status_code: 200)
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
    body := []byte(`{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "failRequestCount": 2
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/api/service""
    },
    ""httpResponse"": {
        ""statusCode"": 200,
        ""body"": ""{\""status\"":\""ok\""}""
    },
    ""chaos"": {
        ""errorStatus"": 503,
        ""errorProbability"": 1.0,
        ""failRequestCount"": 2
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "failRequestCount": 2
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// chaos profiles are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => ['path' => '/api/service'],
        'httpResponse' => ['statusCode' => 200, 'body' => '{"status":"ok"}'],
        'chaos' => [
            'errorStatus' => 503,
            'errorProbability' => 1.0,
            'failRequestCount' => 2,
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/api/service"
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "{\"status\":\"ok\"}"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 1.0,
        "failRequestCount": 2
    }
}'
```

<!-- /tabs -->

## Interaction with other features

- **percentage (match probability)** — the expectation's `percentage` field controls how often a request *matches* the
  expectation; `errorProbability` controls how often a *matched* request gets an error. These compose multiplicatively:
  an expectation with `percentage: 50` and `errorProbability: 0.5` injects errors on roughly 25% of structurally
  matching requests.
- **Global response delay** — `mockserver.globalResponseDelayMillis` is added on top of any chaos latency.
- **Action delay** — a delay on the response or forward action itself is combined with chaos latency.
- **maxSocketTimeout** — latency that exceeds `maxSocketTimeout` will be cut off by the socket timeout.

## Observability

When [metrics are enabled](configuration.md), mock-server exposes Prometheus metrics for chaos: a counter that tracks
every fault injected, and a gauge for the number of hosts with currently-active service-scoped chaos:

| Metric | Type | Labels | Description |
|----|----|----|----|
| `mock_server_http_chaos_injected_total` | Counter | `fault_type` = `drop` \| `error` \| `latency` \| `truncate` \| `malformed` \| `slow` \| `quota` \| `graphql` | Cumulative count of HTTP chaos faults injected, split by fault type |
| `mock_server_active_service_chaos` | Gauge | `fault_type` = `drop` \| `error` \| `latency` \| `truncate` \| `malformed` \| `slow` \| `quota` \| `graphql` | Number of currently-active service-scoped chaos profiles configured with each fault type (a profile with several faults counts under each); drops to 0 as profiles are cleared or their TTLs lapse |

Both metrics are also surfaced in the dashboard UI ([Dashboard](dashboard.md)) Metrics view as an "HTTP Chaos Faults" section — a stat
per fault type the server emits (`drop`, `error`, `latency`, `truncate`, `malformed`, `slow`, `quota`, `graphql`), a
per-fault-type chart of cumulative injections, and a per-fault-type chart of the active service-scoped chaos gauge
(visible only when a chaos metric has non-zero data).

Both metrics are also mirrored over OpenTelemetry OTLP when [OTLP metrics export is enabled](configuration.md), so
OTLP-only consumers can observe them without a Prometheus scrape. Note: over OTLP the `mock_server_active_service_chaos`
gauge mirrors every fault type, but the `mock_server_http_chaos_injected_total` counter currently mirrors only the
`drop`, `error` and `latency` fault types — the full set of fault types is available on the Prometheus endpoint.

These metrics currently cover **HTTP chaos only**; TCP-layer chaos and gRPC chaos are not yet metered, so faults
injected by those features do not appear in the chaos counter or gauge.

Example PromQL queries:

```text
# Rate of error faults injected over the last 5 minutes
rate(mock_server_http_chaos_injected_total{fault_type="error"}[5m])

# Total latency faults injected
mock_server_http_chaos_injected_total{fault_type="latency"}

# Alert while any service-scoped chaos is still live (across all fault types)
sum(mock_server_active_service_chaos) > 0

# Active service-scoped chaos injecting connection drops
mock_server_active_service_chaos{fault_type="drop"}
```

## SLO resilience verdicts

After injecting faults and driving load, you can ask mock-server synchronously: **"did the traffic just handled meet a
service-level objective?"** The SLO verdict endpoint evaluates latency percentiles and error rates over a configurable
time window and returns a PASS / FAIL verdict, with the HTTP status code encoding the result so a CI step or chaos gate
can assert on it without parsing the body.

**Enable tracking first.** SLO tracking is off by default — set `sloTrackingEnabled=true` so mock-server records a
latency + error sample for every forwarded upstream round-trip. The endpoint returns `403` with an error message if
tracking is disabled (a `400` means the criteria themselves are malformed).

```sh
docker run -e MOCKSERVER_SLO_TRACKING_ENABLED=true quay.io/oxidestack/mock-server:9.2.0-rc.1
```

### How it works

Each proxied upstream round-trip is recorded into a bounded sample window. `PUT /mockserver/verifySLO` evaluates a named
set of objectives over that window and returns a verdict. The HTTP status encodes the outcome:

| Result | HTTP status | Meaning |
|----|----|----|
| `PASS` | `200` | All objectives met over the window |
| `INCONCLUSIVE` | `200` | Fewer than `minimumSampleCount` samples in the window, or an objective could not be computed (empty window) |
| `FAIL` | `406` | At least one objective did not hold |
| Error | `400` | Malformed request body, or `sloTrackingEnabled=false` |

### Request and response

```bash
curl -s -i -X PUT http://localhost:1080/mockserver/verifySLO \
  -H "Content-Type: application/json" \
  -d '{
    "name": "checkout-slo",
    "window": { "type": "LOOKBACK", "lookbackMillis": 60000 },
    "minimumSampleCount": 20,
    "upstreamHosts": ["payments.svc"],
    "objectives": [
      { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 250.0 },
      { "sli": "ERROR_RATE",  "comparator": "LESS_THAN_OR_EQUAL", "threshold": 0.01 }
    ]
  }'
```

A passing response body looks like:

```json
{
  "name": "checkout-slo",
  "result": "PASS",
  "windowFromEpochMillis": 1700000000000,
  "windowToEpochMillis":   1700000060000,
  "sampleCount": 137,
  "objectiveResults": [
    { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 250.0, "observedValue": 210.0, "result": "PASS" },
    { "sli": "ERROR_RATE",  "comparator": "LESS_THAN_OR_EQUAL", "threshold": 0.01, "observedValue": 0.0, "result": "PASS" }
  ]
}
```

### SloCriteria fields

| Field | Description |
|----|----|
| `name` | Display name echoed in the response (useful for CI logs). |
| `window.type` | `LOOKBACK` — `[now - lookbackMillis, now]` evaluated with mock-server's controllable clock; `EXPLICIT` — use `fromEpochMillis` / `toEpochMillis` verbatim. |
| `minimumSampleCount` | If the window holds fewer than this many samples, the verdict is `INCONCLUSIVE` rather than `PASS`. Prevents a misleadingly clean result over an empty window. |
| `upstreamHosts` | Optional list of target hostnames to restrict evaluation to samples from those hosts. Omit to evaluate across all recorded traffic. |
| `objectives` | One or more SLI objectives. **All** must hold for a PASS verdict. |

### Supported SLIs

| SLI | Comparators | Threshold |
|----|----|----|
| `LATENCY_P50` | `LESS_THAN`, `LESS_THAN_OR_EQUAL` | Milliseconds. P50 latency over the window's samples. |
| `LATENCY_P95` | `LESS_THAN`, `LESS_THAN_OR_EQUAL` | Milliseconds. P95 latency over the window's samples. |
| `LATENCY_P99` | `LESS_THAN`, `LESS_THAN_OR_EQUAL` | Milliseconds. P99 latency over the window's samples. |
| `ERROR_RATE` | `LESS_THAN`, `LESS_THAN_OR_EQUAL` | Fraction 0.0 – 1.0. Errors are responses with status `≥ 500` or no status. |

### Configuration

| Property | Environment variable | Default | Description |
|----|----|----|----|
| `mockserver.sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | `false` | Enable the forward-path recording funnel. Must be `true` for `verifySLO` to evaluate over real traffic. |
| `mockserver.sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | `600000` (10 min) | Maximum sample age relative to the newest sample. Older samples are evicted automatically. |
| `mockserver.sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | `50000` | Maximum number of samples retained. Oldest samples are evicted when the cap is reached. |

SLO samples are cleared on server reset. Both load-scenario traffic and real proxied traffic are recorded under the same
`FORWARD` scope, keyed by host — use `upstreamHosts` or a narrow `EXPLICIT` window to scope a verdict to a specific run.
See also [Load injection](load-injection.md) for driving synthetic traffic that feeds the SLO sample store.

## Dashboard UI

Chaos profiles can be configured directly from the [Dashboard](dashboard.md) (MockServer's UI, embedded in this server) when composing
a standard HTTP expectation. Toggle the **Inject fault / chaos** switch in the expectation composer to reveal fields for
the chaos profile. The dashboard generates the correct JSON payload (with `chaos` as a top-level expectation field) and
the equivalent Java client and curl snippets. Active expectations that have a chaos profile display a **Chaos** summary
chip in the expectations panel.

### SLO verification panel

The dashboard includes an **SLO** panel where you can author SLO criteria and run a verification against recorded
traffic without leaving the browser (SLO verification requires `sloTrackingEnabled=true` on the server; the panel
reports when tracking is disabled). Enter your latency and error-rate thresholds, choose an upstream host or leave the
scope empty to cover all hosts, then click **Verify SLO**. The panel calls the [`PUT
/mockserver/verifySLO`](#slo-resilience-verdicts) endpoint and displays the result as **PASS**, **FAIL**, or
**INCONCLUSIVE** with the supporting sample counts and breach details inline. This is the fastest way to confirm that a
chaos experiment has not degraded SLO compliance during a load run.

## GRPC fault injection

mock-server can inject gRPC-level faults — error status codes, latency, and rate-limit exhaustion — on matched gRPC RPC
calls. This is **distinct from the gRPC health-check chaos** (which controls the `grpc.health.v1.Health/Check`
serving-status response): gRPC fault injection fires *before* normal gRPC request conversion in
`GrpcToHttpRequestHandler` and applies to any RPC method on any loaded service, not just health probes.

Register one chaos profile per gRPC service name. The profile is applied to every matched call to that service. An empty
string (`""`) registers a default profile that applies to all services without a more-specific override.

**Why use this:** gRPC clients have their own retry, deadline, and circuit-breaker logic that is separate from HTTP
clients. Injecting `UNAVAILABLE`, `DEADLINE_EXCEEDED`, or `RESOURCE_EXHAUSTED` statuses at the RPC layer tests that
gRPC-native error handling, backoff, and deadline propagation work correctly — without having to modify the real
service.

The gRPC chaos profile covers: status injection, latency, request quota, count windows, trailer manipulation
(`omitGrpcStatus`, `corruptGrpcStatus`, `customTrailers`), and client-streaming abort (`abortAfterMessages`). Drop or
truncation of individual stream messages mid-stream is planned for a future release.

### GRPC chaos profile fields

A gRPC chaos profile is a JSON object (or `GrpcChaosProfile` in the Java model) with the following fields. All fields
are optional — omit any you don't need.

| Field | Type | Description | Valid values / range |
|----|----|----|----|
| `errorStatusCode` | string | The gRPC status code name to return when a fault fires. When set, the handler writes an HTTP 200 response with the corresponding `grpc-status` trailer. Must be one of the 17 canonical gRPC status code names. | See table below |
| `errorMessage` | string | The `grpc-message` trailer value sent alongside the error status code. Optional — omit to send no message. | any string |
| `errorProbability` | number | Probability (0.0 to 1.0) that a matched call receives the error instead of normal processing. `0.0` or omitted means no error injection; `1.0` means every call gets the error. | 0.0 – 1.0 |
| `seed` | integer | Fixed seed for the random number generator used by `errorProbability`. When set, the same seed + probability always produces the same inject/skip outcome, making tests reproducible. | any long integer |
| `latencyMs` | integer | Artificial delay in milliseconds added before the response (whether an error is injected or not). | ≥ 0 |
| `succeedFirst` | integer | The first N calls to this service bypass fault injection (succeed normally). Combine with `failRequestCount` for a finite fault window. | ≥ 0 (default: omitted = 0) |
| `failRequestCount` | integer | After the `succeedFirst` window, the next M calls receive the fault; after that the service recovers. Omit for unlimited faults after the succeed window. | ≥ 1 (default: omitted = unlimited) |
| `quotaName` | string | Stateful rate-limit counter key. Required (with `quotaLimit` and `quotaWindowMillis`) to enable quota enforcement. Calls over the limit return `RESOURCE_EXHAUSTED`. | (default: omitted = no quota) |
| `quotaLimit` | integer | Maximum number of calls allowed within the window before quota is exceeded. | ≥ 1 (default: omitted = no quota) |
| `quotaWindowMillis` | integer | Fixed-window length in milliseconds. The first call starts the window; it resets after this duration elapses. Calls beyond `quotaLimit` within the window return `RESOURCE_EXHAUSTED`. | ≥ 1 (default: omitted = no quota) |
| `omitGrpcStatus` | boolean | When `true`, the fault response is sent with **no** `grpc-status` trailer at all. This simulates an incomplete or broken RPC stream — the server starts a response but never terminates it correctly, causing gRPC clients to raise a stream-reset or missing-trailer error. Takes precedence over `corruptGrpcStatus`. | true / false (default: omitted = false) |
| `corruptGrpcStatus` | boolean | When `true` (and `omitGrpcStatus` is false), the fault response sets `grpc-status` to the non-numeric value `malformed`, which violates the gRPC spec (grpc-status must be a decimal integer). Tests how clients cope with an unparseable status trailer — a genuine protocol violation rather than merely an unrecognised numeric code. | true / false (default: omitted = false) |
| `customTrailers` | object | A JSON object of arbitrary trailer key/value pairs injected on the fault response. These are written in addition to (or instead of, when `omitGrpcStatus` is set) the normal status trailers. Useful for injecting vendor-specific error metadata that your client reads (e.g. `x-ratelimit-remaining: 0`). | any string-to-string map (default: omitted = no custom trailers) |
| `abortAfterMessages` | integer | For client-streaming RPCs: when the number of decoded gRPC messages in the request body reaches this threshold, mock-server immediately responds with `ABORTED` (or the profile's `errorMessage` if set). The message count is determined by decoding the 5-byte gRPC length-prefixed frames in the request body. Use this to test how a streaming client handles mid-stream server abort — for example, a server that rejects an oversized batch. | ≥ 1 (default: omitted = no abort) |

### Supported gRPC status codes

The `errorStatusCode` field accepts any of the 17 canonical gRPC status code names. The most commonly injected for
resilience testing are:

| Code | Name | Typical test scenario |
|----|----|----|
| 4 | `DEADLINE_EXCEEDED` | Client deadline propagation, timeout handling |
| 8 | `RESOURCE_EXHAUSTED` | Rate-limit / quota exhaustion handling (also the quota fault code) |
| 13 | `INTERNAL` | Unexpected server-side failure handling |
| 14 | `UNAVAILABLE` | Service outage, retry and circuit-breaker testing |
| 16 | `UNAUTHENTICATED` | Auth-token expiry and re-authentication flows |
| 10 | `ABORTED` | Optimistic concurrency, transaction conflict handling |

All 17 canonical codes are accepted: `OK`, `CANCELLED`, `UNKNOWN`, `INVALID_ARGUMENT`, `DEADLINE_EXCEEDED`, `NOT_FOUND`,
`ALREADY_EXISTS`, `PERMISSION_DENIED`, `RESOURCE_EXHAUSTED`, `FAILED_PRECONDITION`, `ABORTED`, `OUT_OF_RANGE`,
`UNIMPLEMENTED`, `INTERNAL`, `UNAVAILABLE`, `DATA_LOSS`, `UNAUTHENTICATED`.

### GRPC chaos REST API

```text
// register a fault profile for a specific gRPC service (replaces any existing one)
PUT /mockserver/grpcChaos
{ "service": "com.example.payments.PaymentService", "chaos": { "errorStatusCode": "UNAVAILABLE", "errorProbability": 0.3, "latencyMs": 200 } }

// register with a TTL (auto-revert after 5 minutes)
PUT /mockserver/grpcChaos
{ "service": "com.example.payments.PaymentService", "chaos": { "errorStatusCode": "UNAVAILABLE", "errorProbability": 1.0 }, "ttlMillis": 300000 }

// register a default profile that applies to ALL gRPC services (empty string key)
PUT /mockserver/grpcChaos
{ "service": "", "chaos": { "errorStatusCode": "DEADLINE_EXCEEDED", "errorProbability": 0.2 } }

// remove the profile for a service
PUT /mockserver/grpcChaos
{ "service": "com.example.payments.PaymentService", "remove": true }

// clear all gRPC chaos profiles
PUT /mockserver/grpcChaos
{ "clear": true }

// read all active gRPC chaos profiles and TTL countdowns
GET /mockserver/grpcChaos

// merge-patch — update only the specified fields, preserve the rest and the TTL
PATCH /mockserver/grpcChaos
{ "service": "com.example.payments.PaymentService", "chaos": { "errorProbability": 0.9 } }

// simulate a server that omits the grpc-status trailer (broken stream)
PUT /mockserver/grpcChaos
{ "service": "com.example.orders.OrderService", "chaos": { "omitGrpcStatus": true } }

// simulate a server that sends a non-numeric grpc-status (genuine protocol violation)
PUT /mockserver/grpcChaos
{ "service": "com.example.orders.OrderService", "chaos": { "corruptGrpcStatus": true } }

// inject custom trailers alongside the error (e.g. rate-limit metadata)
PUT /mockserver/grpcChaos
{
  "service": "com.example.orders.OrderService",
  "chaos": {
    "errorStatusCode": "RESOURCE_EXHAUSTED",
    "errorProbability": 1.0,
    "customTrailers": { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1748700000" }
  }
}

// abort a client-streaming RPC after 5 messages
PUT /mockserver/grpcChaos
{ "service": "com.example.upload.UploadService", "chaos": { "abortAfterMessages": 5 } }
```

The `GET` response reports active profiles under a `services` map (service name → profile) and, when any registrations
carry a TTL, a `ttlRemainingMillis` map alongside it.

The `PATCH` endpoint applies JSON Merge Patch semantics: only the fields you supply are updated; unspecified fields in
the existing profile and the current TTL are left unchanged. If no profile exists yet for the service, the partial is
registered as a new profile with no TTL.

Like [service-scoped HTTP chaos](#service-scoped-chaos) and [TCP chaos](#tcp-layer-chaos), registrations support an
optional `ttlMillis` for automatic expiry and are cleared on server reset.

**Relationship to gRPC health-check chaos:** the gRPC health-check feature (`PUT /mockserver/grpc/health`) controls the
`grpc.health.v1.Health/Check` serving-status response — changing it makes a Kubernetes readiness probe fail. gRPC fault
injection (this section, `PUT /mockserver/grpcChaos`) injects status errors into any RPC method on your application
services. The two mechanisms are independent.

## TCP-layer chaos

In addition to HTTP-level chaos (which operates on decoded HTTP requests and responses), mock-server supports
**TCP-layer chaos** that operates on raw bytes *before* HTTP decoding. This enables transport-layer fault injection that
mirrors [Toxiproxy's](https://github.com/Shopify/toxiproxy) named toxics.

TCP-layer chaos is managed separately from HTTP chaos profiles. It is registered against a **host** and applied to all
connections from that host at the raw byte level.

### TCP chaos fault types

| Fault type | Field | Type | Description |
|----|----|----|----|
| **latency** | `latencyMs` | long | Delays all inbound data by the specified milliseconds before it reaches the HTTP decoder, keeping it in the order it arrived. Like a real link, only about 64 KiB is held in transit per connection: once more is waiting, mock-server stops reading from the connection until it drains, so a client sending a large body at full speed is slowed by TCP flow control to roughly 64 to 128 KiB per latency period (about 1 MB/s at 100 ms) rather than buffered in memory |
| **down** | `down` | boolean | Silently drops all inbound data so the service appears completely down |
| **bandwidth** | `bandwidthBytesPerSec` | long | Throttles inbound data to the specified bytes per second, releasing it in arrival order as if it were sent over a link of that speed; combined with `latencyMs`, each chunk arrives after the time to send it plus the latency |
| **slow_close** | `slowClose` | boolean | Delays the TCP FIN by 2 seconds on close, simulating a slow connection teardown |
| **timeout** | `timeout` | boolean | Never sends FIN on close; the connection hangs indefinitely |
| **reset_peer** | `resetPeer` | boolean | Sends a TCP RST and closes the connection immediately on first data. The client sees "connection reset", also over TLS and through a CONNECT or SOCKS tunnel |
| **slicer** | `slicerChunkSize` | integer | Fragments inbound data into chunks of the specified size (bytes) |
| **limit_data** | `limitDataBytes` | long | Closes the connection after the specified total bytes have been received |

When multiple fault types are configured on the same profile, they are evaluated in priority order: **down \> reset_peer
\> limit_data \> slicer \> bandwidth and latency** (bandwidth and latency combine, as on a real link).

### TCP chaos REST API

```text
// register a TCP chaos profile for a host
PUT /mockserver/tcpChaos
{ "host": "upstream.svc", "chaos": { "latencyMs": 500, "slicerChunkSize": 64 } }

// register with a TTL (auto-revert after 5 minutes)
PUT /mockserver/tcpChaos
{ "host": "upstream.svc", "chaos": { "down": true }, "ttlMillis": 300000 }

// remove the profile for a host
PUT /mockserver/tcpChaos
{ "host": "upstream.svc", "remove": true }

// clear all TCP chaos profiles
PUT /mockserver/tcpChaos
{ "clear": true }

// read all active TCP chaos profiles
GET /mockserver/tcpChaos

// merge-patch an existing profile (only update specified fields)
PATCH /mockserver/tcpChaos
{ "host": "upstream.svc", "chaos": { "down": true } }
```

The API follows the same patterns as [service-scoped HTTP chaos](#service-scoped-chaos): host matching is
case-insensitive and ignores port suffixes, registrations support optional TTL-based auto-expiry, and all registrations
are cleared on server reset.

**Difference from HTTP chaos:** TCP chaos operates at the raw byte level before HTTP decoding. This means it can
simulate faults that are impossible to reproduce with HTTP-level chaos, such as TCP RST, connection timeouts (never
sending FIN), bandwidth throttling, and data fragmentation. HTTP chaos operates on decoded HTTP requests/responses and
can inject application-level faults like error status codes, body corruption, and rate limiting.

## Connection-lifecycle faults

Connection-lifecycle faults simulate the patterns that appear when a server crashes *mid-response*, closes connections
slowly, or signals graceful shutdown to HTTP/2 clients. These faults fire at response time — the client sees them while
or after the response head is written — and are registered via the same `PUT /mockserver/tcpChaos` endpoint as
connect-time TCP faults, keyed by upstream host.

| Fault | Field on `TcpChaosProfile` | Behaviour |
|----|----|----|
| **Mid-response RST** | `resetMidResponse` (boolean) | Sends the response, then resets the connection with a TCP RST (SO_LINGER 0 + immediate close) instead of a clean FIN or keeping it open. The client receives the response and then sees "connection reset" when it reads on past it or sends another request on the same connection — simulates a server that crashed while replying. A client that stops reading at the end of a response with a `Content-Length` may not notice. This holds over TLS too (no TLS close is sent first) and through a CONNECT or SOCKS tunnel, where the client receives the response and then its own connection is reset. |
| **Slow close** | `slowCloseDelay` (Delay object) | Delays the socket FIN on the response path by the configured amount (with optional jitter). Simulates a connection that lingers on teardown without requiring a per-expectation `ConnectionOptions.closeSocketDelay`. |
| **HTTP/2 GOAWAY** | `http2GoAway` (boolean) | On HTTP/2 connections, emits a GOAWAY frame on the response path before the response head, signalling the client to stop opening new streams. Configurable with `http2GoAwayErrorCode` (default 0 = NO_ERROR) and `http2GoAwayLastStreamId`. HTTP/1.1 connections have no GOAWAY — mock-server degrades to `Connection: close` + 503. |

**Register via `PUT /mockserver/tcpChaos`** (same endpoint as connect-time TCP faults):

```text
// Mid-response RST — simulate server crash while replying
PUT /mockserver/tcpChaos
{ "host": "payments.svc", "chaos": { "resetMidResponse": true } }

// Slow close — connection lingers for 2 seconds after the response
PUT /mockserver/tcpChaos
{ "host": "payments.svc", "chaos": { "slowCloseDelay": { "timeUnit": "SECONDS", "value": 2 } } }

// HTTP/2 GOAWAY — client stops opening new streams on that connection
PUT /mockserver/tcpChaos
{ "host": "payments.svc", "chaos": { "http2GoAway": true, "http2GoAwayErrorCode": 0 } }
```

**Auto-halt integration.** A mid-response RST is counted as a `drop` fault and contributes to the [auto-halt
circuit-breaker](#chaos-auto-halt-circuit-breaker) window (controlled by `connectionLifecycleAutoHaltCountsRst`, default
`true`). A GOAWAY and the preemption 503 are graceful signals and are not counted.

**Streaming carve-out.** The response-path faults (`resetMidResponse`, `slowCloseDelay`, `http2GoAway`) apply to the
non-streaming response path only. Streaming responses (SSE, chunked streaming) are not affected in the current version.

## Preemption simulation

The preemption endpoint simulates a Kubernetes node drain, EC2 Spot reclamation, or pre-SIGTERM sequence: mock-server
**cordons** itself (turning away new data-plane exchanges), allows in-flight requests to drain for a bounded window, and
signals HTTP/2 clients to drain via GOAWAY. It is a pure simulation — it never stops the JVM or event loops. The control
plane (`/mockserver/...` paths) is always exempt so you can observe and uncordon at any time.

### Behaviour by protocol and mode

| Mode | HTTP/1.1 new requests | HTTP/2 new requests |
|----|----|----|
| `reject503` | 503 + `Retry-After` + `Connection: close` | 503 + `Retry-After` (no GOAWAY) |
| `goaway` | Served normally (no GOAWAY in HTTP/1.1) | Connection-level GOAWAY; in-flight request still completes normally |
| `both` (default) | 503 + `Retry-After` + `Connection: close` | GOAWAY **and** 503 + `Retry-After` |

### Control-plane endpoints

```text
// Start a preemption simulation (default mode = "both", drain = stop drain config value)
PUT /mockserver/preemption
{ "mode": "both", "drainMillis": 30000, "ttlMillis": 60000 }

// Check current state (state: "inactive" | "draining" | "drained")
GET /mockserver/preemption
// -> { "state": "draining", "inFlight": 3, "drainRemainingMillis": 25000, "mode": "both" }

// Uncordon immediately
DELETE /mockserver/preemption
```

### Request fields

| Field | Default | Description |
|----|----|----|
| `mode` | `both` | Rejection + GOAWAY strategy. See table above. |
| `drainMillis` | `stopDrainMillis` config value | Duration of the drain window in milliseconds. Clamped to `preemptionSimulationMaxDrainMillis` (default 24 h). |
| `ttlMillis` | `0` (no auto-uncordon) | Dead-man's switch: auto-clears the cordon after this many ms. Prevents a forgotten simulation from permanently blocking traffic. |
| `lastStreamId` | `null` | The `Last-Stream-ID` value in the GOAWAY frame (HTTP/2 modes only). Defaults to the current connection's last stream. |

Preemption state is cleared on server reset. Combine with [SLO verdicts](#slo-resilience-verdicts) to assert that your
load balancer correctly routes around a cordoned instance with no error budget impact.

## LLM chaos (fault injection for mocked LLM responses)

When mocking an LLM/chat-completion endpoint, attach an **LLM chaos profile** to a mocked response to test how an AI
agent or application copes with provider faults: probabilistic provider errors (e.g. a `429` or `529` with a
`Retry-After` header), mid-stream truncation of a streaming (SSE) response, malformed SSE chunks, and a stateful request
quota (a fixed-window rate limit). This is a separate profile from the HTTP `HttpChaosProfile` above — it understands
LLM streaming physics — and it is carried on the LLM response (`LlmChaosProfile` in the Java client).

### LLM chaos profile fields

| Field | Type | Description | Valid range |
|----|----|----|----|
| `errorStatus` | integer | HTTP error status to return instead of the normal response (e.g. `429`, `529`, `500`). Fires on every request unless `errorProbability` is set. | 100–599 |
| `errorProbability` | number | Probability of injecting the error. `1.0` = always, `0.0`/omitted = never. A fractional value draws once per response. | 0.0–1.0 |
| `retryAfter` | string | Value for the `Retry-After` header on an injected error (probabilistic or quota). | — |
| `truncateMode` | string | Streaming truncation mode: `NONE` (default) or `MID_STREAM` to cut the SSE event stream short. | `NONE` \| `MID_STREAM` |
| `truncateAtFraction` | number | Fraction of SSE events to emit before truncating (when `truncateMode` is `MID_STREAM`). Deterministic. | 0.0–1.0 |
| `malformedSse` | boolean | Emit a malformed (broken-JSON) SSE chunk so the client's stream parser must cope with corruption. Deterministic. | — |
| `seed` | integer | Makes a fractional `errorProbability` reproducible (a fixed seed yields the same single decision every time). | — |
| `quotaName` | string | Stateful quota bucket name. Mocked responses sharing the same `quotaName` share one request counter. | — |
| `quotaLimit` | integer | Maximum requests allowed per window before requests are rejected. | ≥ 1 |
| `quotaWindowMillis` | integer | Fixed-window length in milliseconds for the quota counter. | ≥ 1 |
| `quotaErrorStatus` | integer | HTTP status returned when the quota is exceeded. | 100–599 (default `429`) |

**Determinism:** with `errorProbability` of `1.0` or `0.0`/omitted the error decision is fully deterministic; a
fractional probability draws once per response (set `seed` to fix it). Truncation and malformed-SSE are always
deterministic. The quota is a real cross-request counter — responses sharing a `quotaName` share one bucket — so
requests beyond `quotaLimit` within the window are rejected with `quotaErrorStatus` (default `429`) and the `retryAfter`
header.

### Attaching an LLM chaos profile

Build an `LlmChaosProfile` and attach it to the LLM response with `withChaos(...)`. The Java client has a typed fluent
DSL; every other client submits the same `chaos` block as JSON on the `httpLlmResponse`:

### Attach an LLM chaos profile to an httpLlmResponse

<!-- tabs -->

**Java**

```java
import static org.mockserver.mock.Expectation.when;
import static org.mockserver.model.Completion.completion;
import static org.mockserver.model.HttpLlmResponse.llmResponse;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.LlmChaosProfile.llmChaosProfile;
import static org.mockserver.model.Provider.OPENAI;
import org.mockserver.model.LlmChaosProfile;

new MockServerClient("localhost", 1080).upsert(
    when(
        request()
            .withMethod("POST")
            .withPath("/v1/chat/completions")
    ).thenRespondWithLlm(
        llmResponse()                            // your mocked LLM/chat-completion response
            .withProvider(OPENAI)
            .withModel("gpt-4o")
            .withCompletion(
                completion()
                    .withText("This is the normal mocked completion.")
                    .streaming()
            )
            .withChaos(
                llmChaosProfile()
                    .withErrorStatus(529)        // overloaded
                    .withErrorProbability(0.3)   // 30% of requests
                    .withRetryAfter("2")
                    .withTruncateMode(LlmChaosProfile.TruncateMode.MID_STREAM)
                    .withTruncateAtFraction(0.5) // keep first half of the SSE stream
                    .withMalformedSse(true)
                    .withQuotaName("openai")      // shared rate-limit bucket
                    .withQuotaLimit(100)
                    .withQuotaWindowMillis(60000L) // 100 requests / minute
            )
    )
);
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "method": "POST",
        "path": "/v1/chat/completions"
    },
    "httpLlmResponse": {
        "provider": "OPENAI",
        "model": "gpt-4o",
        "completion": {
            "text": "This is the normal mocked completion.",
            "streaming": true
        },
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
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
import requests

# LLM chaos is set as a JSON block on the httpLlmResponse
requests.put(
    "http://localhost:1080/mockserver/expectation",
    json={
        "httpRequest": {"method": "POST", "path": "/v1/chat/completions"},
        "httpLlmResponse": {
            "provider": "OPENAI",
            "model": "gpt-4o",
            "completion": {
                "text": "This is the normal mocked completion.",
                "streaming": True
            },
            "chaos": {
                "errorStatus": 529,
                "errorProbability": 0.3,
                "retryAfter": "2",
                "truncateMode": "MID_STREAM",
                "truncateAtFraction": 0.5,
                "malformedSse": True,
                "quotaName": "openai",
                "quotaLimit": 100,
                "quotaWindowMillis": 60000
            }
        }
    }
)
```

**Ruby**

```ruby
require 'net/http'
require 'json'

# LLM chaos is set as a JSON block on the httpLlmResponse
uri = URI('http://localhost:1080/mockserver/expectation')
http = Net::HTTP.new(uri.host, uri.port)
req = Net::HTTP::Put.new(uri.path, 'Content-Type' => 'application/json')
req.body = JSON.generate({
  'httpRequest' => { 'method' => 'POST', 'path' => '/v1/chat/completions' },
  'httpLlmResponse' => {
    'provider' => 'OPENAI',
    'model' => 'gpt-4o',
    'completion' => {
      'text' => 'This is the normal mocked completion.',
      'streaming' => true
    },
    'chaos' => {
      'errorStatus' => 529,
      'errorProbability' => 0.3,
      'retryAfter' => '2',
      'truncateMode' => 'MID_STREAM',
      'truncateAtFraction' => 0.5,
      'malformedSse' => true,
      'quotaName' => 'openai',
      'quotaLimit' => 100,
      'quotaWindowMillis' => 60000
    }
  }
})
http.request(req)
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

// LLM chaos is set as a JSON block on the httpLlmResponse
func main() {
    body := []byte(`{
    "httpRequest": {
        "method": "POST",
        "path": "/v1/chat/completions"
    },
    "httpLlmResponse": {
        "provider": "OPENAI",
        "model": "gpt-4o",
        "completion": {
            "text": "This is the normal mocked completion.",
            "streaming": true
        },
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
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// LLM chaos is set as a JSON block on the httpLlmResponse
using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""method"": ""POST"",
        ""path"": ""/v1/chat/completions""
    },
    ""httpLlmResponse"": {
        ""provider"": ""OPENAI"",
        ""model"": ""gpt-4o"",
        ""completion"": {
            ""text"": ""This is the normal mocked completion."",
            ""streaming"": true
        },
        ""chaos"": {
            ""errorStatus"": 529,
            ""errorProbability"": 0.3,
            ""retryAfter"": ""2"",
            ""truncateMode"": ""MID_STREAM"",
            ""truncateAtFraction"": 0.5,
            ""malformedSse"": true,
            ""quotaName"": ""openai"",
            ""quotaLimit"": 100,
            ""quotaWindowMillis"": 60000
        }
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

// LLM chaos is set as a JSON block on the httpLlmResponse
let client = Client::new();
let body = r#"{
    "httpRequest": {
        "method": "POST",
        "path": "/v1/chat/completions"
    },
    "httpLlmResponse": {
        "provider": "OPENAI",
        "model": "gpt-4o",
        "completion": {
            "text": "This is the normal mocked completion.",
            "streaming": true
        },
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
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
<?php
// LLM chaos is set as a JSON block on the httpLlmResponse
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([
        'httpRequest' => ['method' => 'POST', 'path' => '/v1/chat/completions'],
        'httpLlmResponse' => [
            'provider' => 'OPENAI',
            'model' => 'gpt-4o',
            'completion' => [
                'text' => 'This is the normal mocked completion.',
                'streaming' => true,
            ],
            'chaos' => [
                'errorStatus' => 529,
                'errorProbability' => 0.3,
                'retryAfter' => '2',
                'truncateMode' => 'MID_STREAM',
                'truncateAtFraction' => 0.5,
                'malformedSse' => true,
                'quotaName' => 'openai',
                'quotaLimit' => 100,
                'quotaWindowMillis' => 60000,
            ],
        ],
    ]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/chat/completions"
  },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "text": "This is the normal mocked completion.",
      "streaming": true
    },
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
}'
```

<!-- /tabs -->

For AI assistants, the same profile is supplied as the optional `chaos` object on the `mock_llm_completion` MCP tool
(and per-turn on conversation mocks) — it carries the identical field names shown above.

## Fleet-wide chaos in a clustered deployment

In a single-node deployment, chaos registrations live in memory on that node. When mock-server runs as a clustered HA
fleet ([Centralised deployment](centralised-deployment.md)) (a shared, replicated state backend across several nodes), the control-plane chaos
registrations — **service-scoped HTTP chaos** (`PUT /mockserver/serviceChaos`), **TCP chaos** (`PUT
/mockserver/tcpChaos`) and **gRPC chaos** (`PUT /mockserver/grpcChaos`) — **replicate across all nodes**. Register a
fault once on any node and every node enforces it; remove or clear it on any node and it is reverted fleet-wide. TTL
auto-revert and clearing on server reset apply consistently across the cluster, so you can break a host for the whole
fleet with a single call. With no clustered backend configured (the default) this is a no-op and chaos stays node-local.

## Scheduled multi-stage chaos experiments

For complex resilience scenarios that progress through multiple fault phases, mock-server supports **scheduled
multi-stage chaos experiments**. An experiment is an ordered sequence of stages, each applying service-scoped chaos
profiles to one or more hosts for a specified duration, advancing automatically when the stage timer elapses.

### Starting an experiment

Start an experiment with `PUT /mockserver/chaosExperiment`. The payload defines a name, an ordered list of stages (each
with a duration and per-host chaos profiles), and an optional `loop` flag:

```bash
curl -sf -X PUT http://mockserver:1080/mockserver/chaosExperiment \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "progressive-degradation",
    "loop": false,
    "stages": [
      {
        "durationMillis": 60000,
        "profiles": {
          "payments.svc": {"errorStatus": 429, "errorProbability": 0.1, "latency": {"timeUnit": "MILLISECONDS", "value": 200}}
        }
      },
      {
        "durationMillis": 60000,
        "profiles": {
          "payments.svc": {"errorStatus": 503, "errorProbability": 0.5, "latency": {"timeUnit": "MILLISECONDS", "value": 1000}}
        }
      },
      {
        "durationMillis": 30000,
        "profiles": {
          "payments.svc": {"dropConnectionProbability": 1.0}
        }
      }
    ]
  }'
```

This experiment progressively degrades `payments.svc`: first light errors and latency for one minute, then heavier
errors for another minute, then a complete connection drop for 30 seconds. After the last stage completes, chaos is
cleared automatically.

The Java client wraps the same endpoint as `mockServerClient.startChaosExperiment(experimentJson)`, where
`experimentJson` is the `{name, loop?, stages[...]}` payload built as a JSON string:

```java
String experimentJson = "{" +
    "\"name\": \"progressive-degradation\"," +
    "\"loop\": false," +
    "\"stages\": [" +
        "{\"durationMillis\": 60000, \"profiles\": {\"payments.svc\": {\"errorStatus\": 429, \"errorProbability\": 0.1}}}" +
    "]" +
"}";

String result = mockServerClient.startChaosExperiment(experimentJson);
// returns {"status":"started","name":"progressive-degradation","stages":1,"loop":false}
```

It returns the server's `{"status":"started",...}` JSON as a `String`. A malformed or rejected experiment definition
(invalid stage, unhealthy baseline, etc. — always `400`) throws an `IllegalArgumentException` carrying the server's
error body; a `403` (denied by control plane authorisation ([Control plane authentication](control-plane-auth.md)), when enabled) throws a
`ClientException`. There is no `chaosEnabled` property — chaos profiles and experiments are always available; only
control-plane authorisation can gate them.

### Scheduling the start (delayed / cron)

By default an experiment starts the moment you `PUT` it. To start it later instead, add either of two optional fields to
the experiment definition:

- `startDelayMillis` — a fixed delay before the first stage is applied (for example `300000` to start in 5 minutes).
  Maximum 7 days.
- `cronSchedule` — a standard 5-field cron expression (`minute hour day-of-month month day-of-week`) for the start time,
  evaluated in the server's local time zone. Supports `*`, ranges (`9-17`), comma lists (`0,30`), and steps (`0-59/5`).
  Day-of-week is `0-6` with `0` = Sunday.

If you set both, the later of the two start times is used. Until the start time arrives, the experiment applies no chaos
and reports `status: "scheduled"` with a `startRemainingMillis` countdown; you can cancel it with `DELETE
/mockserver/chaosExperiment` before it begins. Omitting both fields keeps the original behaviour (start immediately).

```bash
curl -sf -X PUT http://mockserver:1080/mockserver/chaosExperiment \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "nightly-error-storm",
    "cronSchedule": "0 2 * * *",
    "stages": [
      {
        "durationMillis": 600000,
        "profiles": {
          "payments.svc": {"errorStatus": 503, "errorProbability": 0.3}
        }
      }
    ]
  }'
```

This experiment waits until the next 02:00 (server local time), then injects 503s into `payments.svc` for 10 minutes —
useful for rehearsing an off-peak incident without staying up to trigger it. By default a cron experiment runs **once**
at the next matching time and then goes terminal. To make it run **every** matching time, add `"recurring": true`
alongside the `cronSchedule`: after each run completes, mock-server records the run in the [experiment
history](#experiment-history) and re-arms itself for the next cron occurrence. A recurring experiment only re-arms after
a clean completion — an explicit `DELETE`, an auto-halt, or an SLO breach ends it for good. (Without a `cronSchedule`,
`recurring` is rejected — there is nothing to re-arm from.)

### Asserting an SLO during the experiment (pass/fail verdict)

An experiment can carry an optional `sloCriteria` block — the same shape the [SLO Resilience
Verdicts](#slo-resilience-verdicts) endpoint accepts (a list of objectives such as error-rate or latency percentile,
each with a threshold). When present, mock-server turns the experiment into a self-checking resilience test:

- **Terminal verdict** — when the experiment ends, mock-server evaluates the SLO over the experiment's own time window
  and attaches an `experimentVerdict` to the status. The result is one of `PASS` (every objective held for the whole
  experiment), `FAIL` (an objective was breached at any point, or the experiment was auto-halted), or `INCONCLUSIVE`
  (fewer samples than the criteria's `minimumSampleCount`).
- **Automatic halt on breach** — if an objective is actually breached *while the experiment runs*, mock-server stops the
  experiment immediately with status `halted_by_slo_breach` and a `FAIL` verdict, so a chaos run that pushes the system
  past its SLO doesn't keep degrading it.

The SLO window is scoped to the experiment automatically — you do not need to set the window in `sloCriteria`;
mock-server measures from the experiment's start to its end (or to "now" for the live breach check). SLO sample tracking
must be enabled (`sloTrackingEnabled=true`) so the proxy records the upstream traffic the verdict is computed from.
Omitting `sloCriteria` keeps the original behaviour exactly — no verdict, no extra checking.

```bash
curl -sf -X PUT http://mockserver:1080/mockserver/chaosExperiment \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "payments-resilience-check",
    "stages": [
      {"durationMillis": 120000, "profiles": {"payments.svc": {"errorStatus": 503, "errorProbability": 0.2}}}
    ],
    "sloCriteria": {
      "minimumSampleCount": 20,
      "objectives": [
        {"sli": "ERROR_RATE", "comparator": "LESS_THAN", "threshold": 0.25},
        {"sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 800}
      ]
    }
  }'

# GET status after it ends includes the verdict:
# {"name":"payments-resilience-check","status":"completed", ... ,
#  "experimentVerdict":{"result":"PASS","objectiveResults":[ ... ]}}
```

### Staging TCP / connection-lifecycle faults

A stage can also carry **TCP-layer** faults — connection drops, RST, HTTP/2 GOAWAY, latency, bandwidth throttling and
the other [TCP chaos](#tcp-layer-chaos) primitives — alongside (or instead of) the HTTP `profiles`. Add a `tcpProfiles`
map (host → TCP chaos profile) to any stage; it is applied and reset with exactly the same discipline as `profiles` at
each stage boundary. A stage is valid with HTTP profiles, TCP profiles, or both, so you can compose transport-level and
application-level faults into one timeline. Only an experiment that actually uses `tcpProfiles` takes ownership of the
TCP chaos registry — a purely HTTP experiment leaves any manually-registered TCP chaos untouched.

```bash
curl -sf -X PUT http://mockserver:1080/mockserver/chaosExperiment \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "transport-then-app-faults",
    "stages": [
      {"durationMillis": 60000, "tcpProfiles": {"payments.svc": {"latencyMs": 250}}},
      {"durationMillis": 60000, "tcpProfiles": {"payments.svc": {"resetPeer": true}}},
      {"durationMillis": 60000, "profiles":    {"payments.svc": {"errorStatus": 503}}}
    ]
  }'
```

### Steady-state baseline pre-check

When you attach an `sloCriteria`, you can also ask mock-server to confirm the system is *already healthy* before it
injects any chaos, so a pre-existing problem is not mistaken for the experiment's effect. Add a `baselineWindowMillis`:
before applying stage 0, mock-server evaluates the same `sloCriteria` over the preceding `baselineWindowMillis` of
recorded traffic. If that steady state does not already hold (the baseline verdict is `FAIL` or `INCONCLUSIVE`), the
experiment **refuses to start** — the `PUT` returns `400` with `aborted_baseline_unhealthy`, and a `GET` reports that
terminal status with the failing baseline verdict attached. Omit `baselineWindowMillis` (the default) to skip the
pre-check.

```bash
curl -sf -X PUT http://mockserver:1080/mockserver/chaosExperiment \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "payments-resilience-check",
    "baselineWindowMillis": 60000,
    "stages": [
      {"durationMillis": 120000, "profiles": {"payments.svc": {"errorStatus": 503, "errorProbability": 0.2}}}
    ],
    "sloCriteria": {
      "minimumSampleCount": 20,
      "objectives": [{"sli": "ERROR_RATE", "comparator": "LESS_THAN", "threshold": 0.25}]
    }
  }'
```

### Experiment history

mock-server keeps a bounded ring of the most recent terminated experiments (the last 50, newest first), retrieved with
`GET /mockserver/chaosExperiment/history`. Each record has the experiment `name`, its terminal `status`, when it ended
(`terminatedAtMillis`) and its `verdict` (when it carried an `sloCriteria`). This is what lets a `recurring` nightly
experiment leave a trail of per-run verdicts, and gives a CI trend dashboard something to chart. The history is cleared
on server reset.

```bash
curl -sf http://mockserver:1080/mockserver/chaosExperiment/history
# -> {"count":2,"history":[
#      {"name":"nightly-error-storm","status":"completed","terminatedAtMillis":...,
#       "verdict":{"result":"PASS", ...}},
#      {"name":"nightly-error-storm","status":"halted_by_slo_breach","terminatedAtMillis":...,
#       "verdict":{"result":"FAIL", ...}}]}
```

### Safety limits

- **Maximum 50 stages** per experiment
- **Maximum 24 hours** per stage duration
- **Maximum 24 hours** for a `baselineWindowMillis` pre-check window
- **Maximum 7 days** for a deferred `startDelayMillis`
- **Only one experiment at a time** — starting a new experiment stops the previous one
- **Auto-halt integration** — if the [auto-halt circuit-breaker](#chaos-auto-halt-circuit-breaker) fires while an
  experiment is running, the experiment stops immediately (status: `halted_by_auto_halt`); auto-halt clears both HTTP
  and TCP chaos
- **SLO-breach halt** — for an experiment with `sloCriteria`, breaching an objective mid-run stops it immediately
  (status: `halted_by_slo_breach`, verdict `FAIL`)

### Monitoring

Check the current experiment status with `GET /mockserver/chaosExperiment`:

```bash
curl -sf http://mockserver:1080/mockserver/chaosExperiment
# -> {"name":"progressive-degradation","status":"running","currentStageIndex":1,
#     "totalStages":3,"stageElapsedMillis":15000,"stageRemainingMillis":45000,
#     "loopIteration":0,"totalElapsedMillis":75000,"experiment":{...}}
```

The `status` field is one of: `scheduled` (a delayed/cron start — or a `recurring` experiment's next occurrence — is
pending, so the status also carries `startRemainingMillis`), `running`, `completed`, `stopped`, `halted_by_auto_halt`,
`halted_by_slo_breach`, or `aborted_baseline_unhealthy` (a `baselineWindowMillis` pre-check refused the start). For an
experiment that carried an `sloCriteria`, the status also includes an `experimentVerdict` (`PASS` / `FAIL` /
`INCONCLUSIVE`) once the experiment ends. Past runs are available at `GET /mockserver/chaosExperiment/history` (see
[Experiment history](#experiment-history)).

### Stopping

Stop a running experiment and clear all chaos with `DELETE /mockserver/chaosExperiment`:

```bash
curl -sf -X DELETE http://mockserver:1080/mockserver/chaosExperiment
```

Stopping is idempotent — calling it when no experiment is running is a no-op.

### Saved profile library (save / apply by name)

Frequently-used experiments can be saved as named, reusable **profiles** instead of re-sending the full experiment JSON
every time. A profile is simply a saved experiment definition — the same JSON shape `PUT /mockserver/chaosExperiment`
accepts — stored under a name. Saving a profile does *not* start it; applying it does.

Save (or replace) a profile under a name with `PUT /mockserver/chaosExperiment/profiles/{name}`:

```bash
curl -sf -X PUT http://mockserver:1080/mockserver/chaosExperiment/profiles/progressive-degradation \
  -H 'Content-Type: application/json' \
  -d '{
    "stages": [
      {"durationMillis": 60000, "profiles": {"payments.svc": {"errorStatus": 503, "errorProbability": 0.5}}}
    ]
  }'
```

Apply (start) a saved profile by name with `POST /mockserver/chaosExperiment/apply/{name}` — this starts that experiment
exactly as if its definition had been sent to `PUT /mockserver/chaosExperiment`:

```bash
curl -sf -X POST http://mockserver:1080/mockserver/chaosExperiment/apply/progressive-degradation
```

List the saved profile names with `GET /mockserver/chaosExperiment/profiles`, fetch one definition with `GET
/mockserver/chaosExperiment/profiles/{name}`, and delete a profile with `DELETE
/mockserver/chaosExperiment/profiles/{name}`:

```bash
curl -sf http://mockserver:1080/mockserver/chaosExperiment/profiles
# -> {"profiles":["progressive-degradation"]}

curl -sf -X DELETE http://mockserver:1080/mockserver/chaosExperiment/profiles/progressive-degradation
```

Saved profiles are stored in mock-server's state backend, so they **survive a server reset** (unlike active chaos, which
a reset clears) and **replicate across all nodes** in a clustered deployment ([Centralised deployment](centralised-deployment.md)). Applying a
profile that does not exist returns `404 Not Found` with a clear error message. The dashboard Chaos panel exposes the
same library as a *Saved Profiles* list with a "Save as Profile" button and one-click apply / delete.

## Chaos auto-halt circuit-breaker

The auto-halt circuit-breaker is a safety guardrail for service-scoped chaos experiments. When enabled, mock-server
monitors the rate of *destructive* fault injections and automatically disables all active service-scoped chaos profiles
if that rate exceeds a configurable threshold — the "steady-state guardrail" that prevents a chaos experiment from
cascading into a wider outage.

### Which fault types count

Only **destructive** fault types contribute to the sliding error window:

| Fault type | Counts toward auto-halt? | Reason |
|----|----|----|
| `error` (synthetic 5xx) | **Yes** | Returns an error status to callers — directly visible failure |
| `drop` (connection drop) | **Yes** | Hard connection kill — severe disruption |
| `quota` (rate-limit rejection) | **Yes** | Rejects calls with 429 / quota error — service disruption |
| `latency` | No | Adds delay but does not fail calls — a latency-only experiment will never auto-halt |
| `slow` (dribbled response) | No | Slows delivery but the response is still returned |
| `truncate` (body truncation) | No | Corrupts payload but does not reject the call outright |
| `malformed` (body corruption) | No | Corrupts payload but does not reject the call outright |
| `graphql` (GraphQL error envelope) | No | Returns HTTP 200 with a GraphQL error body — benign at the transport layer |

### How it works

mock-server maintains a lock-free sliding window of timestamps for destructive fault injections. On every destructive
fault injection, it trims timestamps older than `chaosAutoHaltWindowMillis` from the head of the window, then checks
whether the remaining count meets or exceeds `chaosAutoHaltErrorThreshold`. If it does:

1.  All active service-scoped HTTP, gRPC, and TCP chaos registrations are cleared (equivalent to sending `PUT
    /mockserver/serviceChaos {"clear": true}`).
2.  Any running [multi-stage chaos experiment](#scheduled-multi-stage-chaos-experiments) is stopped immediately with
    status `halted_by_auto_halt`.
3.  The `mock_server_chaos_auto_halt_total` counter is incremented.
4.  A warning is logged with the window size, threshold, and window duration.
5.  The sliding window is cleared so that new registrations are not immediately re-halted.

The circuit-breaker keeps the timestamps of the faults in its window, adding each in constant time and evicting expired
ones in amortised constant time, so it adds no measurable cost to a fault injection.

### Configuration

| Property | Environment variable | Default | Description |
|----|----|----|----|
| `mockserver.chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | `false` | Master switch. The circuit-breaker is **disabled by default** — set to `true` to enable it. |
| `mockserver.chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | `50` | Number of destructive fault injections within the window that triggers a halt. Lower values make the guardrail more sensitive. |
| `mockserver.chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | `60000` (60 s) | Sliding window duration in milliseconds. Error-class faults older than this are discarded from the window. |

Example: to halt when 20 or more error-class faults fire within a 30-second window:

```sh
docker run -e MOCKSERVER_CHAOS_AUTO_HALT_ENABLED=true \
           -e MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD=20 \
           -e MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS=30000 \
           quay.io/oxidestack/mock-server:9.2.0-rc.1
```

### Observability

When [metrics are enabled](configuration.md), the `mock_server_chaos_auto_halt_total` counter increments each time the
circuit-breaker fires. Monitor it with:

```text
# Alert when the auto-halt has fired at least once
mock_server_chaos_auto_halt_total > 0
```

The counter is also reset on server reset. The circuit-breaker state (current window size, halt count) is not exposed as
a separate endpoint — use the Prometheus metric to observe it.

## Roadmap

MockServer's site lists, as planned for its future releases:

- **Advanced stateful fault injection** — token-bucket (depleting/refilling) rate limiting, beyond the existing
  fixed-window quota, and circuit-breaker windows

Neither is in this server. This project's own plans are in [ROADMAP.md](../../ROADMAP.md).

## FAQ

### How do I simulate a 429 rate limit with mock-server?

There are two ways. For a **probabilistic** 429, add a chaos profile to your expectation with `errorStatus` set to
`429`, `errorProbability` set to `1.0` (for every request) or a fraction like `0.3` (for 30% of requests), and an
optional `retryAfter` value — see [Error injection](#error-injection) above. For a **deterministic** "the Nth call
within the window gets 429" hard limit, use the stateful [Request Quota](#stateful-request-quota-rate-limit) instead.
The chaos profile works on both mocked responses and forwarded/proxied upstream calls.

### How do I inject latency into API responses?

Add a chaos profile with a `latency` field specifying the delay duration and time unit (e.g. 2000 milliseconds). Latency
is injected into every matched response regardless of whether an error is also injected. This works on both mocked and
forwarded responses. See the [Latency Injection](#latency-injection) section above.

### Can I inject faults into a real upstream or proxy?

Yes. Chaos profiles apply to forwarded and proxied responses, not just mocked ones. Set up a forward expectation
pointing at your real upstream service and attach a chaos profile to inject errors or latency into the responses
mock-server returns to the caller. See the [Chaos Proxy](#chaos-proxy-injecting-faults-into-real-services) section
above.

### How do I make chaos test results reproducible?

Set the `seed` field on your chaos profile to a fixed value (e.g. `42`). With the same seed, a given `errorProbability`
always produces the same inject-or-skip decision, making fractional-probability chaos deterministic across test runs.
See the [Reproducibility](#reproducibility-with-seed) section above.

### Does mock-server chaos testing work in Kubernetes?

Yes. Deploy mock-server as a sidecar proxy, egress proxy, or reverse proxy in your Kubernetes cluster and attach chaos
profiles to inject faults into the traffic flowing through it. mock-server operates at the HTTP layer (L7) and requires
explicit routing (e.g. `HTTP_PROXY` environment variable or Service rewrite). See [Chaos proxy in
Kubernetes](chaos-kubernetes.md) for sidecar/egress/reverse-proxy deployment patterns, and [Isolating a single
service](isolating-single-service.md) for general proxy setup.

### How do I make a mock fail the first few requests then recover?

Use the `succeedFirst` and `failRequestCount` fields on the chaos profile. Set `succeedFirst` to `0` (or omit it) and
`failRequestCount` to the number of requests that should fail. For example, `failRequestCount: 2` with `errorStatus:
503` and `errorProbability: 1.0` makes the first 2 matching requests return 503, and all subsequent requests return the
normal response. This is useful for testing retry logic and backoff strategies on a **forwarded or proxied** dependency.
See the [Stateful / Count-Based Faults](#stateful--count-based-faults) section above.

If you are mocking a **response directly** (not forwarding to a real upstream), the simpler `recoverAfter` clause on the
response action does the same thing without a chaos profile — see Response Actions: response that fails N times then
succeeds ([Creating expectations](creating-expectations.md)).

### How do I simulate a GraphQL partial error (data present alongside errors)?

Set `graphqlErrors: true` and `graphqlNullifyData: false` on your chaos profile. mock-server will try to parse the
original response body as JSON and embed it as the `data` value in the GraphQL error envelope, resulting in a response
like `{"data":{...},"errors":[{"message":"..."}]}`. If the original body is not valid JSON, `data` falls back to `null`.
Use `graphqlErrorMessage` and `graphqlErrorCode` to customise the error entry. This works on both expectation-level
chaos and service-scoped chaos (`PUT /mockserver/serviceChaos`). See the [GraphQL Error
Injection](#graphql-error-injection) section above.

### How do I simulate a broken gRPC server that omits the status trailer?

Set `omitGrpcStatus: true` on a gRPC chaos profile. mock-server will send the HTTP 200 response with a `content-type:
application/grpc` header but deliberately omit the `grpc-status` trailer. Most gRPC clients treat this as a protocol
error or stream reset — which is exactly what you want to test to ensure the client does not silently accept an
incomplete RPC as a success. Register the profile via `PUT /mockserver/grpcChaos` with `{"service": "...", "chaos":
{"omitGrpcStatus": true}}`. See the [gRPC Fault Injection](#grpc-fault-injection) section above.

## Related pages

- [Load injection](load-injection.md) — drive synthetic API traffic with multi-stage VU or arrival-rate profiles and
  assert SLOs over the
  results — the natural complement to chaos testing
- [Transparent proxy](transparent-proxy.md) — deploy mock-server in-path as a transparent sidecar so you can inject the
  faults above into live traffic without changing application config
- [Transparent interception](transparent-interception.md) — iptables REDIRECT / TPROXY recipes for routing real traffic
  through mock-server to apply chaos profiles
- [Chaos proxy in Kubernetes](chaos-kubernetes.md) — sidecar, egress, and reverse-proxy deployment patterns for
  injecting faults in a cluster
- [Chaos orchestrators](chaos-orchestrators.md) — Chaos Toolkit, AWS FIS, Azure Chaos Studio and LitmusChaos recipes
  against the control plane

---

*Derived from MockServer's documentation, [Chaos Testing & Fault Injection](https://www.mock-server.com/mock_server/chaos_testing.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
