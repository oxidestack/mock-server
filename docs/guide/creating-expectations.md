# Creating expectations

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/creating-expectations.md) · [中文](../i18n/zh/guide/creating-expectations.md) · [Español](../i18n/es/guide/creating-expectations.md)
<!-- languages:end -->

An expectation is one rule the server follows: when a request like this arrives, do that. This page shows how to
create, limit, order, label and replace expectations; the pages it links to have every request matcher and every
action in detail. Read [Getting started](getting-started.md) first if you have not yet run the server.

```mermaid
flowchart TD
    accTitle: The parts of an expectation
    accDescr: An expectation holds a request matcher, an action, and the settings that decide when it is active and in which order it is tried.
    E[Expectation] --> M[Request matcher: which requests]
    E --> A[Action: what to do with them]
    E --> L[times and timeToLive: how long it stays active]
    E --> P[priority and percentage: when it wins]
    E --> I[id, namespace, metadata: how you find it again]
```

The examples on this page mock the inventory service of [Getting started](getting-started.md): the code under test
asks `GET /inventory/42` how many of item 42 are in stock.

## Create an expectation

Send the expectation from your test code, or as JSON to `PUT /mockserver/expectation` (the **REST API** tab). This one
answers every `GET /inventory/42` with the stock level:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(response().withStatusCode(200).withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ method: 'GET', path: '/inventory/42' })
  .respond({ statusCode: 200, body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

The server answers `201 Created` with the expectations it stored, as a JSON array, each with the `id` it was given and
the defaults it filled in. To create several at once, send a JSON array of expectations in one request. An expectation
with no action is refused with `400 Bad Request` and a message listing what is missing.

The JSON is the same whichever client sends it, so every example on these pages can be sent with `curl`; the
[API reference](api.md) has the endpoint, and [Clients](clients.md) says where to get the client for your language.
Clients without a typed setter for a field take the expectation as JSON: `mockAnyResponse({...})` in JavaScript,
`upsert(Expectation.from_dict({...}))` in Python.

## Choose which requests it applies to

The `httpRequest` part is the **request matcher**. Every field you give must match; a field you leave out matches
anything, so `{}` matches every request. A request matcher can test:

| To match on | See |
| --- | --- |
| method, path, path parameters, query parameters, headers, cookies | [Request matchers](request-matchers.md) |
| the protocol, TLS, the client's address, the claims of a JWT | [Request matchers](request-matchers.md#the-connection-and-the-caller) |
| the body: text, JSON, XML, a schema, a form, a file upload, GraphQL | [Matching the request body](body-matchers.md) |
| one of several matchers, or an if/then/else | [Request matchers](request-matchers.md#combine-matchers) |
| an operation of an OpenAPI specification | [Request matchers](request-matchers.md#match-the-operations-of-an-openapi-specification) |

The same request matcher JSON selects requests everywhere the server takes one: in an expectation, in a
[verification](verification.md), when [retrieving recorded requests](debugging.md) and when
[clearing](clearing-and-resetting.md).

## Choose what it does

The rest of the expectation is its **action**, exactly one of these fields:

| Action | Field | Page |
| --- | --- | --- |
| Answer with a response you describe | `httpResponse` | [Responses](response-actions.md) |
| Answer with a response a template builds from the request | `httpResponseTemplate` | [Response templates](response-templates.md) |
| Send the request on to a real service | `httpForward`, `httpOverrideForwardedRequest`, `httpForwardTemplate` | [Forwarding requests](forward-actions.md) |
| Forward, and answer with a fallback when the service fails | `httpForwardWithFallback` | [Forwarding requests](forward-actions.md#answer-from-a-fallback-when-the-service-fails) |
| Let your test code or a plugin decide | `httpResponseObjectCallback`, `httpResponseClassCallback`, and their forward forms | [Callbacks](callbacks.md) |
| Break the connection or send bytes that are not HTTP | `httpError` | [Errors and broken connections](error-actions.md) |
| Answer as an LLM provider would | `httpLlmResponse` | [Responses](response-actions.md#answer-as-an-llm-provider) |
| Accept a WebSocket and exchange messages | `httpWebSocketResponse` | [Responses](response-actions.md#open-a-websocket) |
| Answer from a list of responses in turn | `httpResponses` | [Stateful scenarios](stateful-scenarios.md) |

## Limit how often and how long it answers

By default an expectation answers every matching request for as long as the server runs. `times` limits the number of
requests it answers; `timeToLive` limits the time it stays active, counted from when it was created. Once either runs
out, the expectation stops matching and the next one in [matching order](#matching-order) answers, or `404` when there
is none.

This expectation answers the first two requests for item 42 within the next minute:

<!-- tabs -->

**Java**

```java
import java.util.concurrent.TimeUnit;
import org.mockserver.matchers.TimeToLive;
import org.mockserver.matchers.Times;

mockServer
    .when(
        request().withPath("/inventory/42"),
        Times.exactly(2),
        TimeToLive.exactly(TimeUnit.SECONDS, 60L)
    )
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withTimes(2)
  .withTimeToLive({ timeUnit: 'SECONDS', timeToLive: 60, unlimited: false })
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import Times, TimeToLive

mock_server.when(
    HttpRequest(path="/inventory/42"),
    times=Times.exactly(2),
    time_to_live=TimeToLive.exactly(60, "SECONDS"),
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=200,201
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "times": { "remainingTimes": 2 },
  "timeToLive": { "timeUnit": "SECONDS", "timeToLive": 60 }
}'
```

<!-- /tabs -->

The third request finds no active expectation:

```bash status=200,200,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

## Matching order

When more than one active expectation matches a request, the server takes the one with the highest `priority`;
among equal priorities, the one created first. Only that one answers, and only it counts a use against its `times`.

```mermaid
flowchart TD
    accTitle: How the server picks the expectation that answers a request
    R[A request arrives] --> C[Take the active expectations in its namespace and the global ones]
    C --> O[Order them: highest priority first, then oldest first]
    O --> N{Does the next one match the request?}
    N -->|no| N2{Any left?}
    N2 -->|yes| N
    N2 -->|no| X[404 Not Found, or proxy the request]
    N -->|yes| PC{Does its percentage let it answer this time?}
    PC -->|no| N2
    PC -->|yes| A[Run its action and count one use]
```

Two expectations with the same matcher, the first answering three times and the second twice, answer five requests in
that order: first, first, first, second, second.

### A default answer

A negative priority puts an expectation behind every other. With a matcher that matches everything, it answers
whatever nothing else does, here with `503` instead of `404`:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {},
  "httpResponse": { "statusCode": 503, "body": "inventory is down" },
  "priority": -10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

Item 42 gets its stock level; every other request gets the default:

```bash status=200,503
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/7
```

### Answer only some of the requests: `percentage`

`percentage` (`0` to `100`) makes an expectation answer only that share of the requests it matches, chosen at random
for each request. The requests it lets go fall through to the next expectation in matching order. Leave it out, or set
`100`, to answer every request; `0` never answers. Use it for a dependency that fails some of the time: with the
expectations below, about one request in five for item 42 gets `503` and the rest get the stock level.

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withPercentage(20)
    .withPriority(10)
    .respond(response().withStatusCode(503));

mockServer
    .when(request().withPath("/inventory/42"))
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { statusCode: 503 },
  percentage: 20,
  priority: 10,
});
await mockServer
  .when({ path: '/inventory/42' })
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import Expectation

mock_server.upsert(Expectation(
    http_request=HttpRequest(path="/inventory/42"),
    http_response=HttpResponse(status_code=503),
    percentage=20,
    priority=10,
))
mock_server.when(HttpRequest(path="/inventory/42")).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "statusCode": 503 },
  "percentage": 20,
  "priority": 10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

A failure that should happen a fixed number of times, then stop, is a `times` limit (as in
[Getting started](getting-started.md#how-the-server-picks-an-answer)) or a response that
[recovers after some failures](response-actions.md#fail-a-few-times-then-recover). Failures injected across a whole
service are on [Chaos testing](chaos-testing.md).

## Change an expectation: update it by id

An expectation created with an `id` that an active expectation already has replaces that expectation, in its place in
the matching order; an expectation created without one gets a new random UUID. Give expectations your own ids when a
test needs to change one, for example when item 42 sells out:

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withId("stock-42")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

// later in the test: the same id replaces it
mockServer
    .when(request().withPath("/inventory/42"))
    .withId("stock-42")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 0}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withId('stock-42')
  .respond({ body: '{"sku": "42", "inStock": 3}' });

// later in the test: the same id replaces it
await mockServer
  .when({ path: '/inventory/42' })
  .withId('stock-42')
  .respond({ body: '{"sku": "42", "inStock": 0}' });
```

**Python**

```python
mock_server.when(HttpRequest(path="/inventory/42")).with_id("stock-42").respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)

# later in the test: the same id replaces it
mock_server.when(HttpRequest(path="/inventory/42")).with_id("stock-42").respond(
    HttpResponse(body='{"sku": "42", "inStock": 0}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 0}" }
}'
```

<!-- /tabs -->

The server now holds one expectation, and item 42 is out of stock:

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku": "42", "inStock": 0}
```

The id also removes one expectation ([Clearing and resetting](clearing-and-resetting.md)) and finds it in the
[dashboard](dashboard.md) and the logs.

## Share one server between teams: namespaces

An expectation with a `namespace` answers only requests that name the same namespace in the `X-MockServer-Namespace`
header (the header's name is the `matchNamespaceHeader` setting, [Configuration](configuration.md)). An expectation
without one is **global**: it answers requests with any namespace or none. A request without the header is answered by
global expectations only. A namespace that is empty or only spaces is no namespace.

This lets several test suites share one server without answering each other's requests: each suite sends its own
header and creates its expectations in its own namespace.

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withNamespace("checkout-tests")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { body: '{"sku": "42", "inStock": 3}' },
  namespace: 'checkout-tests',
});
```

**Python**

```python
mock_server.upsert(Expectation(
    http_request=HttpRequest(path="/inventory/42"),
    http_response=HttpResponse(body='{"sku": "42", "inStock": 3}'),
    namespace="checkout-tests",
))
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "namespace": "checkout-tests"
}'
```

<!-- /tabs -->

Only a request in that namespace gets the stock level:

```bash status=200,404,404
curl -i -H 'X-MockServer-Namespace: checkout-tests' http://localhost:1080/inventory/42
curl -i -H 'X-MockServer-Namespace: search-tests' http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

Each suite can then remove only its own expectations and requests
([Clearing and resetting](clearing-and-resetting.md#clearing-by-namespace-multi-tenancy)); see also
[Running tests in parallel](running-tests-in-parallel.md).

## Label expectations: metadata

`metadata` is a JSON object of labels you attach to an expectation: an owner, a test name, a list of tags. The server
stores it with the expectation and returns it when you retrieve expectations, shows it in the dashboard, and writes it
to persisted expectation files; it never changes which requests the expectation matches. Keys are strings; values are
any JSON. Changing only the metadata of an expectation, by its id, updates it in place.

<!-- tabs -->

**Java**

```java
import java.util.List;

mockServer
    .when(request().withPath("/inventory/42"))
    .withMetadata("owner", "checkout-team")
    .withMetadata("tags", List.of("smoke", "inventory"))
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withMetadata('owner', 'checkout-team')
  .withMetadata('tags', ['smoke', 'inventory'])
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
mock_server.when(HttpRequest(path="/inventory/42")).with_metadata(
    {"owner": "checkout-team", "tags": ["smoke", "inventory"]}
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "metadata": { "owner": "checkout-team", "tags": ["smoke", "inventory"] }
}'
```

<!-- /tabs -->

Retrieve or clear expectations by their metadata with the `metadataKey`, `metadataValue` and `metadataJsonPath` query
parameters ([Clearing and resetting](clearing-and-resetting.md#clearing-by-metadata-or-unused-expectations),
[Logging and debugging](debugging.md)). Metadata counts towards the memory the server allows for expectations: keep it
small, and never put secrets in it. The other clients take it too: Go `.WithMetadataEntry(key, value)`, .NET
`.WithMetadata(key, value)`, Ruby `.with_metadata(...)`, Rust `.metadata_entry(key, value)`, PHP `->withMetadata([...])`.

## Responses that change over time

An expectation can also answer with a different response on each request (`httpResponses`), or take part in a named
scenario whose state the requests move on (`scenarioName`, `scenarioState`, `newScenarioState`). Both are on
[Stateful scenarios](stateful-scenarios.md). Extra calls made before or after the response, such as a webhook, are
[Before and after actions](before-and-after-actions.md).

## Reference

The fields of an expectation, as JSON:

| Field | What it holds | Default |
| --- | --- | --- |
| `httpRequest` | The request matcher ([Request matchers](request-matchers.md)) | matches every request |
| one action field | What to do ([Choose what it does](#choose-what-it-does)) | required |
| `times` | `{ "remainingTimes": n }`, or `{ "unlimited": true }` | unlimited |
| `timeToLive` | `{ "timeUnit": "SECONDS", "timeToLive": n }`; units `NANOSECONDS` to `DAYS`, or `{ "unlimited": true }` | unlimited |
| `priority` | An integer; higher is tried first, negative goes behind the default `0` | `0` |
| `percentage` | `0` to `100`: the share of matching requests it answers | `100` |
| `id` | Its identity; a new expectation with an existing id replaces that one | a random UUID |
| `namespace` | The value of `X-MockServer-Namespace` a request must carry | none: global |
| `metadata` | A JSON object of labels | none |
| `httpResponses`, `responseMode`, `scenarioName`, `scenarioState`, `newScenarioState` | Changing answers ([Stateful scenarios](stateful-scenarios.md)) | none |
| `beforeActions`, `afterActions` | Extra calls around the action ([Before and after actions](before-and-after-actions.md)) | none |

The client methods that set them:

| Field | Java | JavaScript | Python |
| --- | --- | --- | --- |
| `times`, `timeToLive`, `priority` | `when(request, Times, TimeToLive, priority)` | `.withTimes(n)`, `.withTimeToLive({...})`, `.withPriority(n)` | `when(request, times=, time_to_live=, priority=)` |
| `id` | `.withId(id)` | `.withId(id)` | `.with_id(id)` |
| `percentage` | `.withPercentage(n)` | the JSON, `mockAnyResponse` | `Expectation(percentage=n)` |
| `namespace` | `.withNamespace(name)` | the JSON, `mockAnyResponse` | `Expectation(namespace=name)` |
| `metadata` | `.withMetadata(key, value)`, `.withMetadata(map)` | `.withMetadata(key, value)`, `.withMetadata(object)` | `.with_metadata(key, value)`, `.with_metadata(dict)` |

## Where to go next

| To | Read |
| --- | --- |
| match on more than a path | [Request matchers](request-matchers.md), [Matching the request body](body-matchers.md) |
| shape the response, slow it down or break it | [Responses](response-actions.md), [Errors and broken connections](error-actions.md) |
| pass requests to a real service | [Forwarding requests](forward-actions.md) |
| work out why a request did not match | [Troubleshooting matching](troubleshooting-matching.md) |
| check what your code sent | [Verification](verification.md) |
| load expectations from files, or from an OpenAPI specification | [Initializing expectations](initializing-expectations.md), [OpenAPI and WSDL](openapi.md) |
