# Forwarding requests

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/forward-actions.md) · [中文](../i18n/zh/guide/forward-actions.md) · [Español](../i18n/es/guide/forward-actions.md)
<!-- languages:end -->

A forward action sends a matched request on to another service and returns that service's answer. Use it to mock some
endpoints of a service while the rest reach the real one, to point a request at another environment, or to change a
request or its answer on the way through. This page covers forwarding as received, with changes, through a template,
and with a fallback for when the service fails.

```mermaid
sequenceDiagram
    accTitle: A forward action passes a request through to the real service
    participant C as Code under test
    participant M as mock-server
    participant R as inventory.svc:8080
    C->>M: GET /inventory/42
    Note over M: an expectation with a forward action matches
    M->>R: GET /inventory/42 (changed, if the action says so)
    R-->>M: 200 OK
    M-->>C: 200 OK (changed, if the action says so)
```

The examples send the inventory requests of [Getting started](getting-started.md) to the real inventory service,
running at `inventory.svc:8080`. The server records forwarded requests with the responses they got, so you can
[verify](verification.md) and [retrieve](debugging.md) them as any other.

## Forward a request as it arrived

An `httpForward` names the `host`, `port` and `scheme` (`HTTP` or `HTTPS`, default `HTTP`) to send the request to. The
request goes unchanged: same method, path, query, headers and body.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.model.HttpForward;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/.*"))
    .forward(
        forward()
            .withHost("inventory.svc")
            .withPort(8080)
            .withScheme(HttpForward.Scheme.HTTP)
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ path: '/inventory/.*' })
  .forward({ host: 'inventory.svc', port: 8080, scheme: 'HTTP' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/.*")
).forward(
    HttpForward(host="inventory.svc", port=8080, scheme="HTTP")
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/.*" },
  "httpForward": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
}'
```

<!-- /tabs -->

Give an expectation that answers one item itself a higher priority, and that item is mocked while every other goes to
the real service ([Matching order](creating-expectations.md#matching-order)). A forward whose target leads back to this
server, where the request matches the same forward again, is stopped after `forwardLoopMaxHops` hops (10) with an error
response that says so ([Configuration](configuration.md)).

A request that no expectation matches, and whose `Host` header names another host than this server, is proxied to
that host; a host that cannot be resolved gets `502`. Running the server as a proxy is on
[Getting started proxying](proxy.md).

## Change the request or the answer

An `httpOverrideForwardedRequest` forwards a changed request. Its `requestOverride` holds the fields to replace, in the
form of a request matcher's fields, with `socketAddress` for where to send it; its `responseOverride` holds fields to
replace in the answer. This sends stock requests to the service's new path and marks the answer:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpOverrideForwardedRequest.forwardOverriddenRequest;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.model.SocketAddress;

mockServer
    .when(request().withPath("/inventory/42"))
    .forward(
        forwardOverriddenRequest(
            request()
                .withPath("/v2/stock/42")
                .withSocketAddress("inventory.svc", 8080, SocketAddress.Scheme.HTTP),
            response().withHeader("X-Served-By", "inventory-v2")
        )
    );
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .forward({
    requestOverride: {
      path: '/v2/stock/42',
      socketAddress: { host: 'inventory.svc', port: 8080, scheme: 'HTTP' },
    },
    responseOverride: { headers: { 'X-Served-By': ['inventory-v2'] } },
  });
```

**Python**

```python
from mockserver import HttpOverrideForwardedRequest, SocketAddress

mock_server.when(HttpRequest(path="/inventory/42")).forward(
    HttpOverrideForwardedRequest(
        request_override=HttpRequest(
            path="/v2/stock/42",
            socket_address=SocketAddress(host="inventory.svc", port=8080, scheme="HTTP"),
        ),
        response_override=HttpResponse(headers={"X-Served-By": ["inventory-v2"]}),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "path": "/v2/stock/42",
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "responseOverride": { "headers": { "X-Served-By": ["inventory-v2"] } }
  }
}'
```

<!-- /tabs -->

Fields the override does not name keep the request's or the answer's values; headers named in an override replace
the ones of that name. Without `socketAddress`, the request goes to the host its `Host` header names, so an override
can also change only that header: `"headers": { "Host": ["inventory.svc:8080"] }`. In the JSON, `httpRequest` and
`httpResponse` are accepted as other names for `requestOverride` and `responseOverride`.

### Add, replace or remove parts

`requestModifier` and `responseModifier` edit the request and the answer instead of replacing fields: they `add`,
`replace` and `remove` headers and cookies (and, for the request, query parameters), and rewrite the request's `path`
with a regular expression and a substitution. `replace` changes only what the request or answer already has: a name
it does not carry is not added.

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "requestModifier": {
      "path": { "regex": "^/inventory/(.+)$", "substitution": "/v2/stock/$1" },
      "headers": {
        "add": { "X-Caller": ["checkout-tests"] },
        "replace": { "Authorization": ["Bearer test-token"] },
        "remove": ["Cookie"]
      },
      "queryStringParameters": { "add": { "warehouse": ["LON"] } }
    },
    "responseModifier": {
      "headers": { "remove": ["Set-Cookie"] }
    }
  }
}
```

The override is applied first, the modifier after it, so a modifier can edit what the override set.

A header whose name or value holds a carriage return, a line feed or a NUL byte cannot be written to a request, because it would let
the value start another header. The forward logs an ERROR `exception encoding request` and sends the request line alone, with no
headers and no body, as MockServer does.

### Build the answer from the real one

A `responseTemplate` on the override renders the answer with a Velocity or Mustache template that reads both the
original `request` and the service's `response` ([Response templates](response-templates.md)). It must render a
response as JSON:

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "responseTemplate": {
      "templateType": "VELOCITY",
      "template": "{ \"statusCode\": $response.statusCode, \"headers\": { \"X-Requested-Path\": [ \"$!request.path\" ] }, \"body\": \"in stock: $!response.body\" }"
    }
  }
}
```

A template that renders something that is not a response answers `500`, with the reason.

## Build the forwarded request with a template

An `httpForwardTemplate` renders the request to send with a Velocity or Mustache template that reads the request
received. The rendered request goes to the host its `Host` header names, or its `socketAddress`. This strips the
`/legacy` prefix from every path:

```json expectation
{
  "httpRequest": { "path": "/legacy/.*" },
  "httpForwardTemplate": {
    "templateType": "VELOCITY",
    "template": "{ \"method\": \"$!request.method\", \"path\": \"$!request.path.substring(7)\", \"headers\": { \"Host\": [ \"inventory.svc:8080\" ] } }",
    "responseOverride": { "headers": { "X-Rewritten": ["true"] } }
  }
}
```

A forward template may also carry `responseOverride` and `responseModifier`, applied to the answer as above, and a
`delay`. `JAVASCRIPT` templates need a JavaScript engine, which this server does not have: such an expectation answers
`500`.

## Delay the forwarded answer

Each forward action takes a `delay`, fixed or drawn from a distribution, as a [response's](response-actions.md#slow-it-down)
does, to add latency to the real service:

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "delay": { "timeUnit": "MILLISECONDS", "distribution": { "type": "LOG_NORMAL", "median": 200, "p99": 800 } }
  }
}
```

## Answer from a fallback when the service fails

An `httpForwardWithFallback` forwards as `httpForward` does, and answers with `fallbackResponse` when the service
answers one of `fallbackOnStatusCodes` (default: `500` to `599`) or, with `fallbackOnTimeout` (default `true`), when it
cannot be reached or does not answer in time. Use it to keep working against a service that is sometimes down, or to
test what the code under test does with a cached answer. (The reset removes the forwards created above, which would
otherwise match first.)

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpForwardWithFallback": {
    "httpForward": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" },
    "fallbackResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3, \"cached\": true}" },
    "fallbackOnStatusCodes": [502, 503, 504],
    "fallbackOnTimeout": true
  }
}'
```

`inventory.svc` cannot be reached from here, so the fallback answers:

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku": "42", "inStock": 3, "cached": true}
```

## Let code decide

A forward can also be decided by a function in your test (a closure callback) or by a callback plugin loaded by the
server: [Callbacks](callbacks.md#change-a-forwarded-request). To inject failures into forwarded traffic, see
[Chaos testing](chaos-testing.md); to send copies of a request to other services as well, see
[Before and after actions](before-and-after-actions.md).

## Reference

| Action | Fields |
| --- | --- |
| `httpForward` | `host`, `port`, `scheme` (`HTTP`, `HTTPS`), `delay` |
| `httpOverrideForwardedRequest` | `requestOverride` (or `httpRequest`) with `socketAddress`, `requestModifier`, `responseOverride` (or `httpResponse`), `responseModifier`, `responseTemplate`, `delay` |
| `httpForwardTemplate` | `templateType` (`VELOCITY`, `MUSTACHE`), `template`, `responseOverride`, `responseModifier`, `delay` |
| `httpForwardWithFallback` | `httpForward`, `fallbackResponse`, `fallbackOnStatusCodes`, `fallbackOnTimeout`, `delay` |

A modifier:

| Field | Holds |
| --- | --- |
| `path` | `regex` and `substitution` (`$1` for the first group); request only |
| `headers`, `cookies`, `queryStringParameters` | `add` (name to values), `replace` (name to values), `remove` (list of names); query parameters for the request only |
