# Pact

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/pact.md) · [中文](../i18n/zh/guide/pact.md) · [Español](../i18n/es/guide/pact.md)
<!-- languages:end -->
[Pact](https://docs.pact.io/) contracts record what a consumer expects of a provider, one interaction per request.
mock-server writes such a contract from the expectations your consumer tests already use, checks its expectations
against a contract someone else wrote, and turns a contract into expectations, so a provider's contract can stand in
for the provider itself. All three use Pact specification 3.0.0.

The examples follow a web shop (the consumer) that reads orders from an orders service (the provider):

```mermaid
flowchart TD
    accTitle: Pact contracts around mock-server
    accDescr: The consumer's tests run against expectations, which are exported as a contract and published to a broker; on the provider side the contract is verified against expectations or imported as a stub.
    E["Expectations for GET /orders/7"] --> T["The web shop's tests pass against mock-server"]
    T --> X["PUT /mockserver/pact: export the contract"]
    X --> B["Pact Broker"]
    B --> V["PUT /mockserver/pact/verify: do these expectations honour it?"]
    B --> I["PUT /mockserver/pact/import: stub the orders service from it"]
```

## Export a contract from your mocks

Give each expectation an `id` that reads well as the name of an interaction; the export uses it as the interaction's
`description`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/orders/7"))
    .withId("get order 7")
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody(json("{\"id\": 7, \"status\": \"shipped\"}"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  id: 'get order 7',
  httpRequest: { method: 'GET', path: '/orders/7' },
  httpResponse: {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: { type: 'JSON', json: { id: 7, status: 'shipped' } },
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/orders/7")
).with_id("get order 7").respond(
    HttpResponse(
        status_code=200,
        headers={"Content-Type": ["application/json"]},
        body={"type": "JSON", "json": {"id": 7, "status": "shipped"}},
    )
)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "get order 7",
  "httpRequest": { "method": "GET", "path": "/orders/7" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": { "type": "JSON", "json": { "id": 7, "status": "shipped" } }
  }
}'
```

<!-- /tabs -->

Run the web shop's tests against the server as usual. When they pass, export the contract, naming the consumer and
the provider:

<!-- tabs -->

**Java**

```java
String contract = mockServer.pactExport("web-shop", "orders-service");
```

**JavaScript**

```javascript
const contract = await mockServer.pactExport('web-shop', 'orders-service');
```

**Python**

```python
contract = mock_server.pact_export("web-shop", "orders-service")
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/pact?consumer=web-shop&provider=orders-service"
```

<!-- /tabs -->

```json
{
  "consumer" : {
    "name" : "web-shop"
  },
  "provider" : {
    "name" : "orders-service"
  },
  "interactions" : [ {
    "description" : "get order 7",
    "request" : {
      "method" : "GET",
      "path" : "/orders/7"
    },
    "response" : {
      "status" : 200,
      "headers" : {
        "Content-Type" : [ "application/json" ]
      },
      "body" : {
        "id" : 7,
        "status" : "shipped"
      }
    }
  } ],
  "metadata" : {
    "pactSpecification" : {
      "version" : "3.0.0"
    }
  }
}
```

Publish that JSON to your Pact Broker or PactFlow, and the orders team verifies their service against it. Without
`consumer` and `provider`, the names are `consumer` and `provider`. Expectations recorded through the server's proxy
([Record and replay](record-and-replay.md)) are expectations like any other, so a contract can start from real
traffic.

### What the export includes

The export holds one interaction per active expectation that answers with a response (`httpResponse`, or the first of
`httpResponses`) and matches on an HTTP request:

- **Left out:** expectations that forward, call back, render a template or return an error; those that match an
  OpenAPI operation; and those whose method or path is negated (`!DELETE`), which has no positive form in Pact.
- **Negated header or query values** are left out of their interaction; the rest of it is exported.
- **The description** is the expectation's `id`, unless that is a generated UUID; then it is the method and path,
  `GET /orders/[0-9]+`.
- **JSON bodies** are written as JSON, not as strings.
- **Values that are patterns.** Each value is written as given. One that holds a regular expression character (`.`,
  `*`, `[`, `\` and the like) also gets a `regex` rule in the interaction's `matchingRules`, and a JSON schema value a
  `type` rule (`integer`, `number` or `boolean` where the schema says so). A path matcher `/orders/[0-9]+` becomes:

  ```json
  { "request": { "path": { "matchers": [ { "match": "regex", "regex": "/orders/[0-9]+" } ] } } }
  ```

- **Provider states.** An expectation gated on the scenario `pact-provider-state` carries that state as its
  interaction's `providerStates` ([Provider states](#provider-states)).

## Check your mocks against a contract

Before the orders team publishes a change, they can ask whether the expectations the web shop's tests rely on still
honour their contract. Send the contract to `PUT /mockserver/pact/verify`:

<!-- tabs -->

**Java**

```java
String report = mockServer.pactVerify(contract);
```

**JavaScript**

```javascript
const report = await mockServer.pactVerify(contract);
console.log(report.verified);
```

**Python**

```python
import json

report = json.loads(mock_server.pact_verify(contract))
print(report["verified"])
```

**REST API**

```bash status=202
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{
  "consumer": { "name": "web-shop" },
  "provider": { "name": "orders-service" },
  "interactions": [ {
    "description": "get order 7",
    "request": { "method": "GET", "path": "/orders/7" },
    "response": { "status": 200, "body": { "status": "shipped", "id": 7 } }
  } ]
}'
```

<!-- /tabs -->

```json
{
  "verified" : true,
  "interactions" : [ {
    "description" : "get order 7",
    "verified" : true
  } ]
}
```

For each interaction the server builds the request it describes (method, path, query, headers, body), finds the
first active expectation that matches it, as for a real request, and compares that expectation's response with the
interaction's:

- the status must be equal;
- each header of the interaction must be in the response; others may be there too;
- bodies that both parse as JSON are compared as JSON, so key order and spacing do not matter; others as text.

The answer is `202 Accepted` when every interaction holds, and `406 Not Acceptable` with the reason for each one that
does not. A contract the mocks have drifted from:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "id": "list orders",
  "httpRequest": { "method": "GET", "path": "/orders" },
  "httpForward": { "host": "localhost", "port": 9 }
}'
-->

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{
  "interactions": [
    { "description": "get order 7 as pending",
      "request": { "method": "GET", "path": "/orders/7" },
      "response": { "status": 200, "body": { "id": 7, "status": "pending" } } },
    { "description": "get order 7 with caching",
      "request": { "method": "GET", "path": "/orders/7" },
      "response": { "status": 200, "headers": { "Cache-Control": "no-store" } } },
    { "description": "cancel order 7",
      "request": { "method": "DELETE", "path": "/orders/7" },
      "response": { "status": 204 } },
    { "description": "list orders",
      "request": { "method": "GET", "path": "/orders" },
      "response": { "status": 200 } }
  ]
}'
```

```json
{
  "verified" : false,
  "interactions" : [ {
    "description" : "get order 7 as pending",
    "verified" : false,
    "reason" : "body mismatch: JSON bodies are not equal"
  }, {
    "description" : "get order 7 with caching",
    "verified" : false,
    "reason" : "header mismatch: expected header 'Cache-Control' not found in response"
  }, {
    "description" : "cancel order 7",
    "verified" : false,
    "reason" : "no matching expectation found"
  }, {
    "description" : "list orders",
    "verified" : false,
    "reason" : "unverifiable (non-static action) — only response expectations can be verified against a Pact contract"
  } ]
}
```

A different status reads `status code mismatch: expected 201 but was 200`. Only expectations that answer with a
response can be verified; one with a response sequence is compared by its first response. A failed verification is an
answer, not an error: the clients return the report rather than throwing. A body that is not JSON, or a contract
with no interactions, is refused with `400`:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{ "id": "list orders" }'
-->

```bash status=400
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{ "interactions": [] }'
```

```text
{"error":"Pact contract must contain at least one interaction"}
```

## Stub a provider from its contract

Turned the other way, a contract the orders team published becomes a stub of their service: send it to
`PUT /mockserver/pact/import`, and the server creates one expectation per interaction and answers `201` with them.

<!-- tabs -->

**Java**

```java
String expectations = mockServer.pactImport(contractFromBroker);
```

**JavaScript**

```javascript
const expectations = await mockServer.pactImport(contractFromBroker);
```

**Python**

```python
expectations = mock_server.pact_import(contract_from_broker)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/pact/import -d '{
  "consumer": { "name": "web-shop" },
  "provider": { "name": "orders-service" },
  "interactions": [
    { "description": "get any order",
      "request": { "method": "GET", "path": "/orders/7" },
      "response": { "status": 200, "body": { "id": 7, "status": "shipped" } },
      "matchingRules": {
        "request": { "path": { "matchers": [ { "match": "regex", "regex": "/orders/[0-9]+" } ] } }
      } },
    { "description": "order 8 has no invoice yet",
      "providerStates": [ { "name": "order 8 is not invoiced" } ],
      "request": { "method": "GET", "path": "/orders/8/invoice" },
      "response": { "status": 404, "body": { "error": "no invoice yet" } } }
  ],
  "metadata": { "pactSpecification": { "version": "3.0.0" } }
}'
```

<!-- /tabs -->

The first interaction's rule makes its path a pattern, so any order number is answered:

```bash
curl -s http://localhost:1080/orders/123
```

```text
{"id":7,"status":"shipped"}
```

The same contract can be sent to `PUT /mockserver/import`, with `?format=pact` or without: a body with a top-level
`interactions` array is taken for a Pact contract ([Importing expectations](importing-expectations.md)).

### How interactions become expectations

Each interaction's `request` (method, path, query, headers, body) becomes the request matcher, and its `response`
(status, headers, body) the response. A JSON request body matches as JSON: key order and spacing do not matter. The
expectation's `id` is the interaction's `description`, or `pact-0`, `pact-1` and so on by position when it has none, so
importing a contract again updates its expectations in place.

The rules of the interaction's `matchingRules.request` replace its example values, for the path, a query parameter or
a header:

| Pact rule | The value becomes |
| --- | --- |
| `regex` | the rule's pattern |
| `include` | a pattern that contains the value: `include` of `ul` is `.*\Qul\E.*` |
| `type`, `number`, `integer`, `decimal`, `boolean` | `.+`, any value that is not empty |
| any other rule, or none | the example value itself |

### Provider states

An interaction's provider state (`providerStates` in Pact 3, `providerState` in Pact 2) is kept: its expectation
answers only while the scenario `pact-provider-state` is in that state. Until then, `GET /orders/8/invoice` matches
nothing:

```bash status=404
curl -s http://localhost:1080/orders/8/invoice
```

Put the provider in that state, as a provider test's set-up would, and the interaction answers:

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/pact-provider-state -d '{ "state": "order 8 is not invoiced" }'
```

```bash status=404
curl -s http://localhost:1080/orders/8/invoice
```

```text
{"error":"no invoice yet"}
```

Interactions without a provider state always answer. Only an interaction's first provider state counts, as a
scenario has one state at a time. Verification sets each interaction's state before matching it, so a contract with
provider states verifies end to end, and the export writes the states back ([Stateful scenarios](stateful-scenarios.md)
has more on scenarios).

### Secrets in a contract

The import hides what looks like a credential, as the HAR and Postman imports do: an `Authorization` header and body
fields such as `password` become `***REDACTED***`. The expectation then matches only that literal text, so for an
interaction whose matching depends on such a value, import with `?redactSensitiveData=false` on
`PUT /mockserver/import?format=pact`. [Importing expectations](importing-expectations.md) lists every option.

## Reference

| Endpoint | Body | Answers |
| --- | --- | --- |
| `PUT /mockserver/pact?consumer=&provider=` | none | `200` and the contract of the active expectations |
| `PUT /mockserver/pact/verify` | a Pact contract | `202` when every interaction holds, `406` when one does not, both with the report; `400` for a body that is not JSON or has no interactions |
| `PUT /mockserver/pact/import` | a Pact contract | `201` and the expectations it created |

Each client wraps these as `pactExport(consumer, provider)`, `pactVerify(contract)` and `pactImport(contract)`
(`pact_export`, `pact_verify`, `pact_import` in Python and Ruby; `PactExport` and the rest in Go and .NET), taking the
contract as a JSON string. What `pactVerify` returns differs by language: the report as a JSON string in Java, Python
and Ruby; the parsed report in Node; `(passed, report, err)` in Go; a `PactVerification` with `passed` and `report` in
Rust; a `bool` in .NET and PHP. [API reference](api.md) lists every endpoint.

## Where to go next

| To | Read |
| --- | --- |
| test against an OpenAPI contract instead | [Contract testing](contract-testing.md) |
| see when a real service stops matching your mocks | [Drift detection](drift-detection.md) |
| load expectations from HAR, Postman and other files | [Importing expectations](importing-expectations.md) |
