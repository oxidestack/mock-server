# Stateful scenarios

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/stateful-scenarios.md) · [中文](../i18n/zh/guide/stateful-scenarios.md) · [Español](../i18n/es/guide/stateful-scenarios.md)
<!-- languages:end -->

Some services answer the same request differently over time: an order is pending until it is paid, a payment
provider fails twice and then succeeds, a job finishes a few seconds after it starts. This page shows how to make
mock-server do the same, so that you can test code that polls, retries or follows a multi-step flow.

There are two tools, and they combine:

- a **scenario** is a named state that expectations read and change: an expectation can apply only in one state,
  and move the scenario to another when it answers;
- an expectation with **several responses** answers each matching request with the next one of them, without any
  scenario.

The examples follow one order, `1001`, through a shop's order service. It is pending until the code under test pays
for it, then paid, then shipped:

```mermaid
stateDiagram-v2
    accTitle: The states of the scenario Order1001
    accDescr: The scenario starts in Started, moves to Paid when the payment is sent, and to Shipped when a timer fires or the test moves it.
    [*] --> Started
    Started --> Paid: POST /orders/1001/payment
    Paid --> Shipped: a timer, or the test
```

## Answer differently after a request

Give the expectations of one flow the same `scenarioName`. `scenarioState` says in which state an expectation
applies; `newScenarioState` says which state the scenario moves to when it answers. Every scenario starts in the
state `Started`.

These three expectations make `GET /orders/1001` answer `PENDING` until the code under test sends the payment, and
`PAID` after it:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/orders/1001"))
    .withScenarioName("Order1001")
    .withScenarioState("Started")
    .respond(response().withBody("{\"id\": \"1001\", \"status\": \"PENDING\"}"));

mockServer
    .when(request().withMethod("POST").withPath("/orders/1001/payment"))
    .withScenarioName("Order1001")
    .withScenarioState("Started")
    .withNewScenarioState("Paid")
    .respond(response().withStatusCode(202));

mockServer
    .when(request().withMethod("GET").withPath("/orders/1001"))
    .withScenarioName("Order1001")
    .withScenarioState("Paid")
    .respond(response().withBody("{\"id\": \"1001\", \"status\": \"PAID\"}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse([
  {
    httpRequest: { method: 'GET', path: '/orders/1001' },
    httpResponse: { body: JSON.stringify({ id: '1001', status: 'PENDING' }) },
    scenarioName: 'Order1001',
    scenarioState: 'Started',
  },
  {
    httpRequest: { method: 'POST', path: '/orders/1001/payment' },
    httpResponse: { statusCode: 202 },
    scenarioName: 'Order1001',
    scenarioState: 'Started',
    newScenarioState: 'Paid',
  },
  {
    httpRequest: { method: 'GET', path: '/orders/1001' },
    httpResponse: { body: JSON.stringify({ id: '1001', status: 'PAID' }) },
    scenarioName: 'Order1001',
    scenarioState: 'Paid',
  },
]);
```

**Python**

```python
from mockserver import MockServerClient, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="GET", path="/orders/1001"),
        http_response=HttpResponse(body='{"id": "1001", "status": "PENDING"}'),
        scenario_name="Order1001",
        scenario_state="Started",
    ),
    Expectation(
        http_request=HttpRequest(method="POST", path="/orders/1001/payment"),
        http_response=HttpResponse(status_code=202),
        scenario_name="Order1001",
        scenario_state="Started",
        new_scenario_state="Paid",
    ),
    Expectation(
        http_request=HttpRequest(method="GET", path="/orders/1001"),
        http_response=HttpResponse(body='{"id": "1001", "status": "PAID"}'),
        scenario_name="Order1001",
        scenario_state="Paid",
    ),
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "GET", "path": "/orders/1001" },
    "httpResponse": { "body": "{\"id\": \"1001\", \"status\": \"PENDING\"}" },
    "scenarioName": "Order1001",
    "scenarioState": "Started"
  },
  {
    "httpRequest": { "method": "POST", "path": "/orders/1001/payment" },
    "httpResponse": { "statusCode": 202 },
    "scenarioName": "Order1001",
    "scenarioState": "Started",
    "newScenarioState": "Paid"
  },
  {
    "httpRequest": { "method": "GET", "path": "/orders/1001" },
    "httpResponse": { "body": "{\"id\": \"1001\", \"status\": \"PAID\"}" },
    "scenarioName": "Order1001",
    "scenarioState": "Paid"
  }
]'
```

<!-- /tabs -->

Poll the order, pay for it (the server answers `202`), and poll again:

```bash
curl -s http://localhost:1080/orders/1001; echo
curl -s -o /dev/null -X POST http://localhost:1080/orders/1001/payment
curl -s http://localhost:1080/orders/1001; echo
```

```text
{"id": "1001", "status": "PENDING"}
{"id": "1001", "status": "PAID"}
```

The payment expectation applies only in `Started`, so a second payment finds no expectation and gets `404`, as a
double payment would fail against a real service:

```bash status=404
curl -i -X POST http://localhost:1080/orders/1001/payment
```

Ask the server where a scenario is at any time:

```bash
curl -s http://localhost:1080/mockserver/scenario/Order1001
```

```text
{
  "scenarioName" : "Order1001",
  "currentState" : "Paid"
}
```

## Answer each call with the next response

An expectation with `httpResponses`, a list, instead of `httpResponse` answers the first matching request with the
first response, the second with the second, and so on. This needs no scenario. The payment provider below fails
twice with `503` and then accepts the payment, which is what a test of a retry loop needs:

<!-- tabs -->

**Java**

```java
import java.util.List;

import org.mockserver.mock.ResponseMode;

mockServer
    .when(request().withMethod("POST").withPath("/payments"))
    .withResponseMode(ResponseMode.SWITCH)
    .withSwitchAfter(2)
    .respond(List.of(
        response().withStatusCode(503),
        response().withStatusCode(201).withBody("{\"paymentId\": \"p-77\"}")
    ));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { method: 'POST', path: '/payments' },
  httpResponses: [
    { statusCode: 503 },
    { statusCode: 201, body: JSON.stringify({ paymentId: 'p-77' }) },
  ],
  responseMode: 'SWITCH',
  switchAfter: 2,
});
```

**Python**

```python
from mockserver import ResponseMode

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/payments"),
        http_responses=[
            HttpResponse(status_code=503),
            HttpResponse(status_code=201, body='{"paymentId": "p-77"}'),
        ],
        response_mode=ResponseMode.SWITCH,
        switch_after=2,
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "httpResponses": [
    { "statusCode": 503 },
    { "statusCode": 201, "body": "{\"paymentId\": \"p-77\"}" }
  ],
  "responseMode": "SWITCH",
  "switchAfter": 2
}'
```

<!-- /tabs -->

The first two payments fail, and every one after them succeeds:

```bash status=503,503,201,201
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
```

`responseMode` decides which response a request gets:

| `responseMode` | Request *n* gets | Use it for |
| --- | --- | --- |
| `SEQUENTIAL` (the default) | the responses in order, then the first again: with three, requests 1, 4, 7 get the first | a value that alternates, a page that repeats |
| `SWITCH` | each response for `switchAfter` requests (default `1`), then the next; the last one from then on | failures before a success, a service that degrades |
| `RANDOM` | any response, each as likely as the others | noise in a long-running test |
| `WEIGHTED` | any response, in proportion to its entry in `responseWeights` | a share of failures, such as one request in five |

With `SWITCH` and three responses, `"switchAfter": 2` serves the first to requests 1 and 2, the second to requests 3
and 4, and the third to every request after that. Without `responseMode`, the same two responses would alternate:
`503`, `201`, `503`, `201`.

For a share of failures, weight the responses. Weights are relative: `[4, 1]` and `[80, 20]` both fail about one
request in five. A missing weight, or one below `1`, counts as `1`.

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/exchange-rates/EUR" },
  "httpResponses": [
    { "statusCode": 200, "body": "{\"currency\": \"EUR\", \"rate\": 1.08}" },
    { "statusCode": 504 }
  ],
  "responseMode": "WEIGHTED",
  "responseWeights": [4, 1]
}
```

Each request a list answers uses one of the expectation's `times`, whichever response it gets: an expectation with
`"times": { "remainingTimes": 3 }` answers three requests in all, not three rounds of its list.

### Ask for one response of the list

A request with the header `x-mockserver-response-index` gets the response at that index of the list, counting from
`0`, whatever the mode. A test can check its handling of the failure case directly:

```bash status=504
curl -i -H 'x-mockserver-response-index: 1' http://localhost:1080/exchange-rates/EUR
```

Such a request does not move the list on: the next request without the header gets the response it would have got
anyway. An index that is negative, past the end of the list or not a number is ignored, and the request is answered
as any other. An expectation with a single `httpResponse` ignores the header.

## Carry a value into a later response

A flow often hands a value from one call to the next: the code under test creates a cart with a customer id, and
later reads the cart back expecting the same id. A `capture` rule on the first expectation copies a value out of the
request it matches; a response template on a later expectation reads it with `scenario.get`.

The cart is created with `POST /carts`; the rule captures the customer id from the JSON body under the name
`customer`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.CaptureRule.capture;
import static org.mockserver.model.HttpTemplate.template;

import org.mockserver.model.CaptureRule;
import org.mockserver.model.HttpTemplate;

mockServer
    .when(request().withMethod("POST").withPath("/carts"))
    .withCapture(capture(CaptureRule.Source.jsonPath, "$.customer", "customer"))
    .respond(response().withStatusCode(201));

mockServer
    .when(request().withMethod("GET").withPath("/carts/current"))
    .respond(template(
        HttpTemplate.TemplateType.VELOCITY,
        "{ \"statusCode\": 200, \"body\": { \"customer\": \"$!scenario.get('customer')\", \"items\": [] } }"
    ));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse([
  {
    httpRequest: { method: 'POST', path: '/carts' },
    capture: [{ source: 'jsonPath', expression: '$.customer', into: 'customer' }],
    httpResponse: { statusCode: 201 },
  },
  {
    httpRequest: { method: 'GET', path: '/carts/current' },
    httpResponseTemplate: {
      templateType: 'VELOCITY',
      template: '{ "statusCode": 200, "body": { "customer": "$!scenario.get(\'customer\')", "items": [] } }',
    },
  },
]);
```

**Python**

```python
from mockserver import CaptureRule, CaptureSource, HttpTemplate

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/carts"),
        capture=[CaptureRule(source=CaptureSource.JSON_PATH, expression="$.customer", into="customer")],
        http_response=HttpResponse(status_code=201),
    ),
    Expectation(
        http_request=HttpRequest(method="GET", path="/carts/current"),
        http_response_template=HttpTemplate(
            template_type="VELOCITY",
            template='{ "statusCode": 200, "body": { "customer": "$!scenario.get(\'customer\')", "items": [] } }',
        ),
    ),
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/carts" },
    "capture": [ { "source": "jsonPath", "expression": "$.customer", "into": "customer" } ],
    "httpResponse": { "statusCode": 201 }
  },
  {
    "httpRequest": { "method": "GET", "path": "/carts/current" },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{ \"statusCode\": 200, \"body\": { \"customer\": \"$!scenario.get('\''customer'\'')\", \"items\": [] } }"
    }
  }
]'
```

<!-- /tabs -->

Create a cart for customer `c-1001`, then read it back:

```bash
curl -s -o /dev/null -X POST http://localhost:1080/carts -d '{"customer": "c-1001"}'
curl -s http://localhost:1080/carts/current
```

```text
{
  "customer" : "c-1001",
  "items" : [ ]
}
```

A capture rule names where the value comes from (`source`), how to find it there (`expression`) and the name to keep
it under (`into`). The sources are `jsonPath` and `xpath` on the body, and `header`, `queryStringParameter`,
`cookie` and `pathParameter`, whose expression is the name to read. A rule that finds nothing, or an empty value,
changes nothing.

A captured value is kept as the state of a scenario named after `into`, so `GET /mockserver/scenario/customer`
answers `c-1001` as its `currentState`, and a reset forgets it. The templates read it with:

| Template | Read | Write |
| --- | --- | --- |
| Velocity | `$!scenario.get('customer')` | `$scenario.set('Order1001', 'Paid')` |
| Mustache | `{{#scenario.get}}customer{{/scenario.get}}` | — |

`scenario.get` gives `Started` for a name nothing has set. Velocity also has `scenario.matches('Order1001', 'Paid')`,
which is `true` when the scenario is in that state, and `scenario.set`, which moves a scenario from inside a template.
A JavaScript template is not run by this server (its request gets `500`): read captured values with Velocity or
Mustache. [Response templates](response-templates.md) covers the template engines.

## Move a scenario from your test

A test can put a scenario in any state, without a request from the code under test: to start a flow half-way, or
to make a dependency fail at the moment the test chooses. Move order `1001` on to `Shipped` (the
[first example's](#answer-differently-after-a-request) expectations know nothing of that state, so `GET /orders/1001`
now finds none):

<!-- tabs -->

**Java**

```java
mockServer.scenario("Order1001").trigger("Shipped");
```

**JavaScript**

```javascript
await mockServer.scenario('Order1001').trigger('Shipped');
```

**Python**

```python
mock_server.scenario("Order1001").trigger("Shipped")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/Order1001/trigger -d '{ "newState": "Shipped" }'
```

<!-- /tabs -->

The server answers with the scenario's new state:

```text
{
  "scenarioName" : "Order1001",
  "currentState" : "Shipped"
}
```

### Move it later, on a timer

Setting a state can also schedule the next one: the scenario enters `state` now and moves to `nextState` after
`transitionAfterMs` milliseconds. This models work that finishes on its own, such as a shipment leaving the
warehouse a moment after the order is paid:

<!-- tabs -->

**Java**

```java
mockServer.scenario("Order1001").set("Paid", 500L, "Shipped");
```

**JavaScript**

```javascript
await mockServer.scenario('Order1001').set('Paid', { transitionAfterMs: 500, nextState: 'Shipped' });
```

**Python**

```python
mock_server.scenario("Order1001").set("Paid", transition_after_ms=500, next_state="Shipped")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/Order1001 \
  -d '{ "state": "Paid", "transitionAfterMs": 500, "nextState": "Shipped" }'
```

<!-- /tabs -->

The order is paid now, and shipped half a second later:

```bash
curl -s http://localhost:1080/orders/1001; echo
sleep 1
curl -s http://localhost:1080/mockserver/scenario/Order1001
```

```text
{"id": "1001", "status": "PAID"}
{
  "scenarioName" : "Order1001",
  "currentState" : "Shipped"
}
```

The timer moves the scenario only if it is still in `state` when the delay ends: if a request or the test has moved
it elsewhere meanwhile, the timer does nothing. A scenario has at most one timer; setting it again replaces the
timer, and a reset cancels every timer.

## Let one request move another flow

An expectation can move a scenario other than its own. Its `crossProtocolScenarios` entries name an event, a
scenario and a state: when the event happens, the scenario moves to that state. This joins two flows that the code
under test drives separately, such as a warehouse that ships order `1001` when it receives the dispatch note:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/warehouse/dispatch-notes" },
  "httpResponse": { "statusCode": 202 },
  "crossProtocolScenarios": [
    {
      "trigger": "HTTP_REQUEST",
      "matchPattern": "/warehouse/dispatch-notes",
      "scenarioName": "Order1001",
      "targetState": "Shipped"
    }
  ]
}
```

| `trigger` | The event | `matchPattern` is looked for in |
| --- | --- | --- |
| `HTTP_REQUEST` | a request this expectation answers | the request's path |
| `WEBSOCKET_CONNECT` | a WebSocket connection the server accepts, on a mocked or a forwarded WebSocket | the connection's path |
| `DNS_QUERY`, `GRPC_REQUEST` | accepted and stored, never raised (only the two events above are raised): the scenario does not move | — |

The scenario moves when the event's identifier contains `matchPattern`, or on every such event when there is no
pattern. One event moves every scenario registered for it, from any expectation. A registration stays until the
server is reset, even when its expectation is cleared. In Java, `withCrossProtocolScenario(...)` adds one entry and
`CrossProtocolScenario.onHttpPath("/warehouse", "Order1001", "Shipped")` builds it.

## Keep sessions apart

A scenario has one state for the whole server. When several clients run the same flow at once, such as concurrent
conversations with a mocked LLM, each needs its own: [LLM response mocking](llm-response-mocking.md#keep-sessions-apart)
keys a conversation's scenario on a header, a query parameter or a cookie of the request, so that every session
moves through the states on its own. The list of scenarios shows such a state as `name[value]`.

## How it works

- **The state.** A scenario is a name and a state. A name nothing has set is in `Started`; the list of scenarios,
  `GET /mockserver/scenario`, shows only the names something has set.
- **Matching.** An expectation with both `scenarioName` and `scenarioState` matches a request only while the
  scenario is in that state; with no `scenarioState`, the scenario does not limit it. Among the expectations that
  match, the server picks as it always does: the highest `priority`, then the oldest
  ([Getting started](getting-started.md#how-the-server-picks-an-answer)).
- **Moving on.** After an expectation answers, the scenario moves to its `newScenarioState`. With `scenarioState`,
  the move happens only if the scenario is still in that state, so two requests arriving together cannot both move
  it; without `scenarioState`, the scenario moves from whatever state it is in.
- **Resetting.** A reset forgets every scenario state, captured value, timer and cross-protocol registration.
  Clearing some expectations leaves the states as they are.

## Reference

### Expectation fields

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `scenarioName` | string | none | the scenario the expectation reads and moves |
| `scenarioState` | string | none (any state) | the state in which the expectation applies |
| `newScenarioState` | string | none (no move) | the state the scenario moves to after the expectation answers |
| `httpResponses` | list of responses, at least one | none | the responses to choose from, instead of `httpResponse` |
| `responseMode` | `SEQUENTIAL`, `RANDOM`, `WEIGHTED` or `SWITCH` (upper case) | `SEQUENTIAL` | how a response of `httpResponses` is chosen |
| `switchAfter` | integer | `1` | with `SWITCH`, how many requests each response answers |
| `responseWeights` | list of integers, one per response | `1` each | with `WEIGHTED`, the relative weight of each response |
| `capture` | list of capture rules (or one) | none | values to copy from the matched request |
| `crossProtocolScenarios` | list of entries | none | scenarios to move when an event happens |

A capture rule has `source` (`jsonPath`, `xpath`, `header`, `queryStringParameter`, `cookie`, `pathParameter`),
`expression` and `into`. A header name is matched in any case; the other names exactly. A cross-protocol entry has
`trigger`, `scenarioName`, `targetState` and, optionally, `matchPattern`.

### Control plane

| Request | Body | Answer |
| --- | --- | --- |
| `GET /mockserver/scenario` | none | `{"scenarios": [{"scenarioName", "currentState"}, ...]}` |
| `GET /mockserver/scenario/{name}` | none | `{"scenarioName", "currentState"}` |
| `PUT /mockserver/scenario/{name}` | `{"state"}`, optionally with `"transitionAfterMs"` and `"nextState"` | the new state, and the timer when one was set |
| `PUT /mockserver/scenario/{name}/trigger` | `{"newState"}` | the new state |

A `PUT` without its required field answers `400` with `{"error": "'state' field is required"}` (or `'newState'`).
A timer is set only with both `transitionAfterMs` above `0` and `nextState`.

| Client | List | Read | Set | Trigger |
| --- | --- | --- | --- | --- |
| Java | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, afterMs, next])` | `scenario(name).trigger(state)` |
| JavaScript | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, {transitionAfterMs, nextState}])` | `scenario(name).trigger(state)` |
| Python | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, transition_after_ms, next_state])` | `scenario(name).trigger(state)` |

The [Dashboard](dashboard.md) shows every scenario, the states it has visited and the expectations bound to it, and
can move it.

## Where to go next

| To | Read |
| --- | --- |
| build a response from the request, or from captured values | [Response templates](response-templates.md) |
| check that the code under test sent each step of a flow, in order | [Verification](verification.md) |
| script a multi-turn conversation with a mocked LLM | [LLM response mocking](llm-response-mocking.md) |
| fail a share of requests at the network level instead | [Chaos testing](chaos-testing.md) |
