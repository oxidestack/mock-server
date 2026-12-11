# Before and after actions

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/before-and-after-actions.md) · [中文](../i18n/zh/guide/before-and-after-actions.md) · [Español](../i18n/es/guide/before-and-after-actions.md)
<!-- languages:end -->

An expectation answers a request; it can also send requests of its own. An **after-action** sends a request (a
**webhook**) or calls a callback once the response has gone out: to tell a warehouse about a new order, to copy
traffic to a second service, to notify several systems. A **before-action** runs before the response, and can hold
it back until a dependency has answered, or replace it with `502` when the dependency cannot be reached.

```mermaid
sequenceDiagram
    accTitle: The order of before-actions, the response and after-actions
    participant C as Code under test
    participant M as mock-server
    participant F as Fraud check
    participant W as Warehouse
    C->>M: POST /orders
    M->>F: before-action (the response waits)
    F-->>M: any answer
    M-->>C: 201 Created
    M->>W: after-action (nobody waits)
```

The examples follow a shop's order service. Every webhook is sent to `localhost:1080`, the server itself, so that
you can run them with nothing else and check with a verification that the webhook arrived.

## Notify another service after answering

`afterActions` lists what to do once the response is sent. Here a new order is answered `201`, and the warehouse is
told about it. The webhook's `Host` header says where it goes:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.AfterAction.afterAction;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("POST").withPath("/orders"))
    .withAfterActions(
        afterAction().withHttpRequest(
            request()
                .withMethod("POST")
                .withPath("/warehouse/notifications")
                .withHeader("Host", "localhost:1080")
                .withBody("new order from {$request.body#/customer}")
        )
    )
    .respond(response().withStatusCode(201));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'POST', path: '/orders' },
  httpResponse: { statusCode: 201 },
  afterActions: [
    {
      httpRequest: {
        method: 'POST',
        path: '/warehouse/notifications',
        headers: { Host: ['localhost:1080'] },
        body: 'new order from {$request.body#/customer}',
      },
    },
  ],
});
```

**Python**

```python
from mockserver import MockServerClient, AfterAction, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/orders"),
        http_response=HttpResponse(status_code=201),
        after_actions=[
            AfterAction(
                http_request=HttpRequest(
                    method="POST",
                    path="/warehouse/notifications",
                    headers={"Host": ["localhost:1080"]},
                    body="new order from {$request.body#/customer}",
                )
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/orders" },
  "httpResponse": { "statusCode": 201 },
  "afterActions": [
    {
      "httpRequest": {
        "method": "POST",
        "path": "/warehouse/notifications",
        "headers": { "Host": ["localhost:1080"] },
        "body": "new order from {$request.body#/customer}"
      }
    }
  ]
}'
```

<!-- /tabs -->

Give the warehouse an expectation too, so that it answers, then place an order:

```bash status=201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/warehouse/notifications" },
  "httpResponse": { "statusCode": 202 }
}'
curl -i -X POST http://localhost:1080/orders -d '{"customer": "c-1001"}'
```

The order gets its `201` at once; the notification follows. A moment later the warehouse has received it, with the
customer filled in from the order's body:

```bash status=202
sleep 1
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/warehouse/notifications", "body": "new order from c-1001" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

An after-action never changes or delays the response: whatever the webhook's target answers, or if it cannot be
reached, the client has its response already. Its answer is discarded and a failure is logged. Several after-actions
run independently of each other.

## Use values from the request in a webhook

A webhook's fields can hold **runtime expressions**, which the server replaces with values of the request that
triggered it before sending:

| Expression | Value |
| --- | --- |
| `{$url}` | the request's scheme, `Host` and path, as `http://localhost:1080/orders` |
| `{$request.method}` | the method |
| `{$request.path.sku}` | a path parameter |
| `{$request.query.currency}` | a query parameter |
| `{$request.header.X-Request-Id}` | a header |
| `{$request.body#/customer}` | a field of a JSON body, by [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) |

They are resolved in the webhook's path, header values and body. A value that is missing becomes empty text. A path
that resolves to an absolute URL, such as `{$request.body#/callbackUrl}`, also sets the webhook's host and scheme, so
the code under test can say where its callback goes. These are the expressions of OpenAPI callbacks
([OpenAPI](openapi.md)).

### Build the webhook from a template

For more than placing values, such as a JSON body, a condition or a generated value, give the webhook as
`httpRequestTemplate`: a Mustache or Velocity [response template](response-templates.md) whose output is the whole
request, `Host` header included. It sees the triggering request as `request`, with every helper. When a payment is
taken, this one books it in the ledger:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "httpResponse": { "statusCode": 201 },
  "afterActions": [
    {
      "httpRequestTemplate": {
        "templateType": "VELOCITY",
        "template": "{ 'method': 'POST', 'path': '/ledger/entries', 'headers': { 'Host': [ 'localhost:1080' ] }, 'body': { 'amount': '$!esc.java($jsonPath.find(\"$.amount\"))', 'bookedAt': '$!now_iso_8601' } }"
      }
    }
  ]
}
EOF
```

The ledger receives `{"amount": "19.99", "bookedAt": "..."}` for a payment of `{"amount": "19.99"}`.

- A template that fails, or whose output is not a valid request, is logged and nothing is sent.
- Runtime expressions are not applied to a templated webhook; the template reads the request itself. It sees only the
  request, not the response the client got. Its own `delay`, `responseOverride` and `responseModifier` are ignored:
  use the action's `delay`.
- A `JAVASCRIPT` template is not run by this server: it fails, and nothing is sent.

> [!WARNING]
> The template's output is parsed as the webhook, so a request value written into it unescaped can add fields, such
> as a `Host` that sends the webhook, and any credentials in its headers, to a server of the caller's choosing. In
> Velocity, escape values inside JSON strings with `$esc.java(...)`, and in a path with `$esc.url(...)`. Mustache's
> `{{ }}` escapes HTML, which stops a quote but not a trailing backslash: prefer Velocity for values from the request.
> Never build the host, port or URL from the request unless you trust every caller, and turn on
> `forwardProxyBlockPrivateNetworks` ([Configuration](configuration.md)) where webhook destinations can come from
> requests: it refuses private, loopback and link-local addresses.

## Wait for a dependency before answering

A before-action that sends a webhook holds the response until the webhook is answered. With
`"failurePolicy": "FAIL_FAST"`, a webhook that cannot be sent, or gets no answer within `timeout`, replaces the
response with `502 Bad Gateway`. Here each account lookup first asks a fraud-check service, and gives up after two
seconds:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.AfterAction.beforeAction;

import org.mockserver.model.Delay;
import org.mockserver.model.FailurePolicy;

mockServer
    .when(request().withMethod("GET").withPath("/accounts/c-1001"))
    .withBeforeActions(
        beforeAction()
            .withHttpRequest(
                request()
                    .withMethod("GET")
                    .withPath("/fraud-check/c-1001")
                    .withHeader("Host", "localhost:1080")
            )
            .withTimeout(Delay.seconds(2))
            .withFailurePolicy(FailurePolicy.FAIL_FAST)
    )
    .respond(response().withBody("{\"customer\": \"c-1001\", \"status\": \"ACTIVE\"}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/accounts/c-1001' },
  httpResponse: { body: JSON.stringify({ customer: 'c-1001', status: 'ACTIVE' }) },
  beforeActions: [
    {
      httpRequest: { method: 'GET', path: '/fraud-check/c-1001', headers: { Host: ['localhost:1080'] } },
      timeout: { timeUnit: 'SECONDS', value: 2 },
      failurePolicy: 'FAIL_FAST',
    },
  ],
});
```

**Python**

```python
from mockserver import Delay

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="GET", path="/accounts/c-1001"),
        http_response=HttpResponse(body='{"customer": "c-1001", "status": "ACTIVE"}'),
        before_actions=[
            AfterAction(
                http_request=HttpRequest(
                    method="GET", path="/fraud-check/c-1001", headers={"Host": ["localhost:1080"]}
                ),
                timeout=Delay(time_unit="SECONDS", value=2),
                failure_policy="FAIL_FAST",
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/accounts/c-1001" },
  "httpResponse": { "body": "{\"customer\": \"c-1001\", \"status\": \"ACTIVE\"}" },
  "beforeActions": [
    {
      "httpRequest": {
        "method": "GET",
        "path": "/fraud-check/c-1001",
        "headers": { "Host": ["localhost:1080"] }
      },
      "timeout": { "timeUnit": "SECONDS", "value": 2 },
      "failurePolicy": "FAIL_FAST"
    }
  ]
}'
```

<!-- /tabs -->

The fraud check is answered by the server itself, so the lookup succeeds. A before-action gates on reaching the
dependency, not on its status: even the `404` the fraud check gets here, with no expectation for it, lets the
response through.

```bash
curl -s http://localhost:1080/accounts/c-1001; echo
```

```text
{"customer": "c-1001", "status": "ACTIVE"}
```

When the fraud-check service is down, the client gets `502` and a body that says why. Point a second account's check
at a port where nothing listens:

```bash status=201,502
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/accounts/c-2002" },
  "httpResponse": { "body": "{\"customer\": \"c-2002\", \"status\": \"ACTIVE\"}" },
  "beforeActions": [
    {
      "httpRequest": { "method": "GET", "path": "/fraud-check/c-2002", "headers": { "Host": ["localhost:1"] } },
      "failurePolicy": "FAIL_FAST"
    }
  ]
}'
curl -i http://localhost:1080/accounts/c-2002
```

The `502` carries the reason as its body:

```text
before-action failed: Unable to connect to socket localhost/127.0.0.1:1
```

A webhook that gets no answer within its `timeout` gives up then, but its reason names the server's
`maxSocketTimeout`, not the `timeout` that ran out. With the default, a fraud check that takes longer than the two
seconds above answers:

```text
before-action failed: Response was not received from MockServer after 20000 milliseconds, to wait longer please use "mockserver.maxSocketTimeout" system property or ConfigurationProperties.maxSocketTimeout(long milliseconds)
```

The default policy, `BEST_EFFORT`, logs the failure and answers as usual. A before-action with `"blocking": false`
starts before the response and is not waited for, which makes it a notification sent ahead of the response.

## Run several steps in order

`steps` describes the whole pipeline in one ordered list instead of `beforeActions`, an action and `afterActions`.
Exactly one step is the `responder`, whose action is the response; the steps before it run like before-actions,
those after it like after-actions. A refund below is first booked in the ledger (the client gets `502` if the ledger
cannot be reached), then accepted, then the warehouse is told:

```bash status=201,201,202
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/ledger/entries" },
  "httpResponse": { "statusCode": 201 }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/refunds" },
  "steps": [
    {
      "httpRequest": { "method": "POST", "path": "/ledger/entries", "headers": { "Host": ["localhost:1080"] } },
      "failurePolicy": "FAIL_FAST"
    },
    { "httpResponse": { "statusCode": 202, "body": "refund accepted" }, "responder": true },
    {
      "httpRequest": { "method": "POST", "path": "/warehouse/notifications", "headers": { "Host": ["localhost:1080"] } }
    }
  ]
}'
curl -i -X POST http://localhost:1080/refunds -d '{"order": "1001"}'
```

The server refuses a steps list it cannot run, answering `400` with the reason, such as `invalid expectation steps:
steps must contain exactly one step with responder=true, but none found`. The rules:

- exactly one step has `"responder": true`, and each step has exactly one target;
- a webhook (`httpRequest`) cannot be the responder;
- `httpError` must be the only step;
- `steps` cannot be combined with `beforeActions`, nor with a response action at the top level of the expectation;
  `afterActions` can, and run after the whole list.

From the Java client, set the list with `withSteps(ExpectationStep...)` and send it with `upsert()`, not `respond()`,
which would add a top-level action; in Python, `with_steps([...])`.

## Reference

### An action

`beforeActions` and `afterActions` each take one action or a list. An action has one target and, optionally, a
`delay` before it runs.

| Target | What it does |
| --- | --- |
| `httpRequest` | sends a webhook, with runtime expressions resolved |
| `httpRequestTemplate` | sends a webhook a Mustache or Velocity template builds |
| `httpClassCallback` | calls a class a callback plugin exports ([Creating expectations](callbacks.md#answer-from-a-callback-plugin)) |
| `httpObjectCallback` | calls back a client connected over WebSocket |

A before-action also takes:

| Field | Default | Meaning |
| --- | --- | --- |
| `blocking` | `true` | whether the response waits for the webhook |
| `timeout` | the server's `maxSocketTimeout` | how long a blocking webhook may take, as `{"timeUnit": "SECONDS", "value": 2}` |
| `failurePolicy` | `BEST_EFFORT` | `FAIL_FAST` answers `502` when the webhook fails; `BEST_EFFORT` logs it and answers as usual |

Only a webhook blocks: a callback before-action always runs without the response waiting, even when marked
blocking. A webhook fails when it cannot be sent, its connection fails or it gets no
answer in time; any status it gets back is an answer. A `FAIL_FAST` webhook that is refused because its destination
is a private address (with `forwardProxyBlockPrivateNetworks` on) fails as well.

### A step

A step has one target and the fields `responder`, `delay`, `blocking`, `timeout` and `failurePolicy` (the last three
for steps before the responder).

| Target | Responder? |
| --- | --- |
| `httpResponse` | yes |
| `httpForward`, `httpOverrideForwardedRequest` | yes; as a side step, the forwarded request's answer is discarded |
| `httpClassCallback`, `httpObjectCallback` | yes |
| `httpError` | yes, as the only step |
| `httpRequest` | no; the only target that can block |

### The order of events

1. The before-actions (or the steps before the responder), in order. A failed `FAIL_FAST` webhook answers `502`, and
   the action does not run.
2. The action, which writes the response.
3. The after-actions (or the steps after the responder), once the response is written. After a `502` from step 1,
   the after-actions still run; the steps after the responder do not.

## Where to go next

| To | Read |
| --- | --- |
| build a webhook or a response from the request | [Response templates](response-templates.md) |
| check that the webhooks reached their target | [Verification](verification.md) |
| answer callbacks from OpenAPI specifications | [OpenAPI](openapi.md) |
| forward a request to a real service instead of answering | [Creating expectations](creating-expectations.md) |
