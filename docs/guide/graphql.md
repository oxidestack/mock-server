# Mocking GraphQL

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/graphql.md) · [中文](../i18n/zh/guide/graphql.md) · [Español](../i18n/es/guide/graphql.md)
<!-- languages:end -->

A GraphQL API is one endpoint, usually `POST /graphql`, that answers every operation with a JSON document. mock-server
mocks it in two ways that work together: give it the API's schema and it answers any query with data of the right
shape, then add expectations for the operations a test cares about, with the data that test needs. Subscriptions are
mocked over a WebSocket, and GraphQL-style errors can be injected into any answer.

```mermaid
flowchart TD
    accTitle: How mock-server answers a GraphQL request
    R[POST /graphql arrives] --> M{Does an expectation with a GRAPHQL body match it?}
    M -->|no| N[404 Not Found]
    M -->|yes| B{Does the expectation's response have a body?}
    B -->|yes| E[Answer with that body]
    B -->|no, but the body matcher has a schema| S[Answer with data built from the schema for this query]
```

The examples on this page mock the API of a small online shop: customers look up product 42, an espresso grinder,
browse the catalogue, place orders and follow an order's status as it changes.

## Mock an API from its schema

Send the schema, in the schema definition language (SDL), to `PUT /mockserver/graphql`:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/graphql --data-raw '
type Query {
  product(id: ID!): Product
  products(category: String): [Product!]!
}
type Mutation {
  placeOrder(productId: ID!, quantity: Int!): Order
}
type Subscription {
  orderStatusChanged(orderId: ID!): Order
}
type Product { id: ID! name: String! price: Float! inStock: Int! tags: [String] }
type Order { id: ID! status: OrderStatus! placedAt: DateTime }
enum OrderStatus { PENDING SHIPPED DELIVERED }
scalar DateTime
'
```

The server answers `201 Created` with the expectations it created: one for each root type the schema defines, here
`Query`, `Mutation` and `Subscription`. Each matches `POST /graphql` requests that carry an operation of its kind, and
answers with data built for the query it receives. Ask for product 42 as your code would:

```bash
curl -i http://localhost:1080/graphql -H 'Content-Type: application/json' -d '{
  "query": "query Product($id: ID!) { product(id: $id) { id name price tags __typename } }",
  "variables": { "id": "42" }
}'
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-type: application/json
content-length: 100

{"data":{"product":{"id":"1","name":"string","price":0.0,"tags":["string"],"__typename":"Product"}}}
```

The answer has exactly the fields the query selected, in its order, with a placeholder value of each field's type.
The values do not depend on the arguments or variables. That is enough for code that only needs a well-formed answer;
[Answer a query with your own data](#answer-a-query-with-your-own-data) shows how to return real-looking data where the
test checks it.

### Use another path

The expectations match `/graphql` unless you name another path with the `path` query parameter:

```bash status=201
curl -i -X PUT 'http://localhost:1080/mockserver/graphql?path=/api/graphql' --data-raw '
type Query { ping: String }
'
```

### Start from an introspection result

A schema you only have as the JSON result of an introspection query is accepted too: the server reads any body that
starts with `{` as one, with or without the `data` envelope. This one defines a single `ping` field:

```bash status=201
curl -i -X PUT 'http://localhost:1080/mockserver/graphql?path=/health/graphql' -d '{
  "data": {
    "__schema": {
      "queryType": { "name": "Query" },
      "types": [
        {
          "kind": "OBJECT",
          "name": "Query",
          "fields": [ { "name": "ping", "type": { "kind": "SCALAR", "name": "String" } } ]
        }
      ]
    }
  }
}'
```

The `Content-Type` of the upload does not matter: SDL and introspection JSON are told apart by their first character.

### When the schema is refused

A schema that does not parse, or that uses a type it does not define, is answered `400 Bad Request` with the reason
as plain text, and no expectation is created:

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/graphql --data-raw '
type Query { product(id: ID!): Product }
'
```

```text
Unable to parse GraphQL schema: errors=[The field type 'Product' is not present when resolving type 'Query' [@1:1]]
```

An empty body is refused the same way (`GraphQL schema definition was null or blank`), and so is a schema without a
`Query` type.

## Answer a query with your own data

When a test checks what your code does with the data, write an expectation whose request body is a **GraphQL body
matcher** (`"type": "GRAPHQL"`) holding the query your code sends, and whose response is the data the test needs.
This one answers the product lookup with the espresso grinder. Its `priority` puts it ahead of the expectations the
schema created, which also match this query and were created first:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.GraphQLBody.graphQL;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/graphql")
            .withBody(graphQL("query Product($id: ID!) { product(id: $id) { name price } }"))
    )
    .withPriority(10)
    .respond(
        response()
            .withHeader("Content-Type", "application/json")
            .withBody("{\"data\": {\"product\": {\"name\": \"Espresso grinder\", \"price\": 189.0}}}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'POST',
    path: '/graphql',
    body: {
      type: 'GRAPHQL',
      query: 'query Product($id: ID!) { product(id: $id) { name price } }',
    },
  },
  httpResponse: {
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ data: { product: { name: 'Espresso grinder', price: 189.0 } } }),
  },
  priority: 10,
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, GraphQLBody

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(
        method="POST",
        path="/graphql",
        body=GraphQLBody(query="query Product($id: ID!) { product(id: $id) { name price } }"),
    ),
    priority=10,
).respond(
    HttpResponse(
        headers={"Content-Type": ["application/json"]},
        body='{"data": {"product": {"name": "Espresso grinder", "price": 189.0}}}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": {
      "type": "GRAPHQL",
      "query": "query Product($id: ID!) { product(id: $id) { name price } }"
    }
  },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"data\": {\"product\": {\"name\": \"Espresso grinder\", \"price\": 189.0}}}"
  },
  "priority": 10
}'
```

<!-- /tabs -->

The same lookup now gets the grinder, however your code lays the query out:

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "query Product($id: ID!) {\n  product(id: $id) {\n    name,\n    price\n  }\n}",
  "variables": { "id": "42" }
}'
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 67

{"data": {"product": {"name": "Espresso grinder", "price": 189.0}}}
```

By default the query is compared as text, **normalised**: line breaks, runs of spaces, commas and `#` comments do not
count, while names, arguments and the order of the fields do. A query that asks for `price` before `name` is a
different query and does not match this expectation. The request must be a GraphQL-over-HTTP JSON body, an object
with a `query` member; a bare query sent as the body does not match in this mode.

## Match a query by the fields it asks for

Code often sends a query that changes from release to release while the test only cares that, say, the catalogue is
asked for. Set `selectionSetMatchType` to `AST_SUBSET` and the expectation matches any query whose top-level fields
include the ones in yours. This one answers every query that asks for `products`, and has an `id` of its own so that
a later section can change it:

<!-- tabs -->

**Java**

```java
import org.mockserver.model.SelectionSetMatchType;

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/graphql")
            .withBody(graphQL("{ products }").withSelectionSetMatchType(SelectionSetMatchType.AST_SUBSET))
    )
    .withId("catalogue")
    .withPriority(10)
    .respond(
        response()
            .withHeader("Content-Type", "application/json")
            .withBody("{\"data\": {\"products\": [{\"name\": \"Espresso grinder\", \"price\": 189.0},"
                + " {\"name\": \"Milk jug\", \"price\": 24.5}]}}")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  id: 'catalogue',
  httpRequest: {
    method: 'POST',
    path: '/graphql',
    body: { type: 'GRAPHQL', query: '{ products }', selectionSetMatchType: 'AST_SUBSET' },
  },
  httpResponse: {
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({
      data: {
        products: [
          { name: 'Espresso grinder', price: 189.0 },
          { name: 'Milk jug', price: 24.5 },
        ],
      },
    }),
  },
  priority: 10,
});
```

**Python**

```python
mock_server.when(
    HttpRequest(
        method="POST",
        path="/graphql",
        body=GraphQLBody(query="{ products }", selection_set_match_type="AST_SUBSET"),
    ),
    priority=10,
).with_id("catalogue").respond(
    HttpResponse(
        headers={"Content-Type": ["application/json"]},
        body='{"data": {"products": [{"name": "Espresso grinder", "price": 189.0},'
        ' {"name": "Milk jug", "price": 24.5}]}}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "catalogue",
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": { "type": "GRAPHQL", "query": "{ products }", "selectionSetMatchType": "AST_SUBSET" }
  },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"data\": {\"products\": [{\"name\": \"Espresso grinder\", \"price\": 189.0}, {\"name\": \"Milk jug\", \"price\": 24.5}]}}"
  },
  "priority": 10
}'
```

<!-- /tabs -->

A catalogue page that filters by category and asks for more fields still gets the two products:

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "query Catalogue { products(category: \"coffee\") { id name price inStock } }"
}'
```

In the two **AST** modes the server reads three things from each query: the operation type (`query`, `mutation` or
`subscription`; a query that starts with `{` is a `query`), the operation name, and the names of the top-level
fields. Arguments, variables and everything inside a field's own selection are not compared. The operation type must
always be the same; the name only when your query has one. `AST_EXACT` asks for the same top-level fields, no more
and no fewer, in any order. For a matcher holding `query Basket { product products }`:

| Request's query | `AST_SUBSET` | `AST_EXACT` |
| --- | --- | --- |
| `query Basket { products { name } product(id: 42) { price } }` | matches | matches |
| `query Basket { product(id: 42) { name } products { id } tags }` | matches | no: one field more |
| `query Basket { product(id: 42) { name } }` | no: `products` missing | no |
| `query Checkout { product products }` | no: another name | no |
| `mutation Basket { product products }` | no: another type | no |

In these modes the request body may be the JSON object or the bare query text.

> [!NOTE]
> List the fields to match in the query itself. A body matcher that carries a `fields` key is read as a multipart
> form body, whatever its `type`, so it no longer compares GraphQL at all.

## Match a named operation and its variables

A mutation is where the variables matter: placing an order must send a product and a quantity of at least one. Two
more members of the GraphQL body matcher check them, on top of the query text:

- `operationName` must equal the request's `operationName`, or match it as a regular expression (`Place.*`). A
  request without one does not match.
- `variablesSchema` is a JSON Schema, as a string, that the request's `variables` must satisfy. A request without
  `variables` does not match.

<!-- tabs -->

**Java**

```java
mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/graphql")
            .withBody(graphQL(
                "mutation PlaceOrder($productId: ID!, $quantity: Int!) "
                    + "{ placeOrder(productId: $productId, quantity: $quantity) { id status } }",
                "PlaceOrder",
                "{\"type\": \"object\", \"required\": [\"productId\", \"quantity\"],"
                    + " \"properties\": {\"quantity\": {\"type\": \"integer\", \"minimum\": 1}}}"
            ))
    )
    .withPriority(10)
    .respond(
        response()
            .withHeader("Content-Type", "application/json")
            .withBody("{\"data\": {\"placeOrder\": {\"id\": \"order-7\", \"status\": \"PENDING\"}}}")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'POST',
    path: '/graphql',
    body: {
      type: 'GRAPHQL',
      query:
        'mutation PlaceOrder($productId: ID!, $quantity: Int!) ' +
        '{ placeOrder(productId: $productId, quantity: $quantity) { id status } }',
      operationName: 'PlaceOrder',
      variablesSchema: JSON.stringify({
        type: 'object',
        required: ['productId', 'quantity'],
        properties: { quantity: { type: 'integer', minimum: 1 } },
      }),
    },
  },
  httpResponse: {
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ data: { placeOrder: { id: 'order-7', status: 'PENDING' } } }),
  },
  priority: 10,
});
```

**Python**

```python
import json

mock_server.when(
    HttpRequest(
        method="POST",
        path="/graphql",
        body=GraphQLBody(
            query="mutation PlaceOrder($productId: ID!, $quantity: Int!) "
            "{ placeOrder(productId: $productId, quantity: $quantity) { id status } }",
            operation_name="PlaceOrder",
            variables_schema=json.dumps({
                "type": "object",
                "required": ["productId", "quantity"],
                "properties": {"quantity": {"type": "integer", "minimum": 1}},
            }),
        ),
    ),
    priority=10,
).respond(
    HttpResponse(
        headers={"Content-Type": ["application/json"]},
        body='{"data": {"placeOrder": {"id": "order-7", "status": "PENDING"}}}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": {
      "type": "GRAPHQL",
      "query": "mutation PlaceOrder($productId: ID!, $quantity: Int!) { placeOrder(productId: $productId, quantity: $quantity) { id status } }",
      "operationName": "PlaceOrder",
      "variablesSchema": "{\"type\": \"object\", \"required\": [\"productId\", \"quantity\"], \"properties\": {\"quantity\": {\"type\": \"integer\", \"minimum\": 1}}}"
    }
  },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"data\": {\"placeOrder\": {\"id\": \"order-7\", \"status\": \"PENDING\"}}}"
  },
  "priority": 10
}'
```

<!-- /tabs -->

An order for two grinders gets `order-7`:

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "mutation PlaceOrder($productId: ID!, $quantity: Int!) { placeOrder(productId: $productId, quantity: $quantity) { id status } }",
  "operationName": "PlaceOrder",
  "variables": { "productId": "42", "quantity": 2 }
}'
```

An order for none does not match it. On this server the request falls through to the expectation the schema created
for mutations, so it still gets `200`, with placeholder data instead of `order-7`; on a server without the schema it
would get `404`:

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "mutation PlaceOrder($productId: ID!, $quantity: Int!) { placeOrder(productId: $productId, quantity: $quantity) { id status } }",
  "operationName": "PlaceOrder",
  "variables": { "productId": "42", "quantity": 0 }
}'
```

```text
{"data":{"placeOrder":{"id":"1","status":"PENDING"}}}
```

The server's log says why the expectation did not match (`PUT /mockserver/retrieve?type=LOGS`, or the
[dashboard](dashboard.md)); this is the part about the body:

```text
  body didn't match:

    graphql variables schema validation failed expected:

      {"type": "object", "required": ["productId", "quantity"], "properties": {"quantity": {"type": "integer", "minimum": 1}}}

     found:

      {"productId":"42","quantity":0}

     failed because:

      0 is less than the minimum of 1
```

[Troubleshooting matching](troubleshooting-matching.md) has more on reading these entries. `operationName` and
`variablesSchema` are checked in the default, normalised-text mode only; the AST modes take the operation name from
the query and do not look at the variables.

## Return GraphQL errors

A GraphQL server reports most failures with `200 OK` and an `errors` array, so a status code alone does not test how
your code handles them. Add a **chaos profile** with `graphqlErrors` to an expectation, and its answer becomes an
error document. Sending the catalogue expectation again with the same `id` replaces it, now with the profile:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpChaosProfile.httpChaosProfile;

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/graphql")
            .withBody(graphQL("{ products }").withSelectionSetMatchType(SelectionSetMatchType.AST_SUBSET))
    )
    .withId("catalogue")
    .withPriority(10)
    .withChaos(
        httpChaosProfile()
            .withGraphqlErrors(true)
            .withGraphqlErrorMessage("catalogue service unavailable")
            .withGraphqlErrorCode("SERVICE_UNAVAILABLE")
    )
    .respond(
        response()
            .withHeader("Content-Type", "application/json")
            .withBody("{\"data\": {\"products\": [{\"name\": \"Espresso grinder\", \"price\": 189.0},"
                + " {\"name\": \"Milk jug\", \"price\": 24.5}]}}")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  id: 'catalogue',
  httpRequest: {
    method: 'POST',
    path: '/graphql',
    body: { type: 'GRAPHQL', query: '{ products }', selectionSetMatchType: 'AST_SUBSET' },
  },
  httpResponse: {
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({
      data: {
        products: [
          { name: 'Espresso grinder', price: 189.0 },
          { name: 'Milk jug', price: 24.5 },
        ],
      },
    }),
  },
  priority: 10,
  chaos: {
    graphqlErrors: true,
    graphqlErrorMessage: 'catalogue service unavailable',
    graphqlErrorCode: 'SERVICE_UNAVAILABLE',
  },
});
```

**Python**

```python
from mockserver import HttpChaosProfile

mock_server.when(
    HttpRequest(
        method="POST",
        path="/graphql",
        body=GraphQLBody(query="{ products }", selection_set_match_type="AST_SUBSET"),
    ),
    priority=10,
).with_id("catalogue").with_chaos(
    HttpChaosProfile(
        graphql_errors=True,
        graphql_error_message="catalogue service unavailable",
        graphql_error_code="SERVICE_UNAVAILABLE",
    )
).respond(
    HttpResponse(
        headers={"Content-Type": ["application/json"]},
        body='{"data": {"products": [{"name": "Espresso grinder", "price": 189.0},'
        ' {"name": "Milk jug", "price": 24.5}]}}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "catalogue",
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": { "type": "GRAPHQL", "query": "{ products }", "selectionSetMatchType": "AST_SUBSET" }
  },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"data\": {\"products\": [{\"name\": \"Espresso grinder\", \"price\": 189.0}, {\"name\": \"Milk jug\", \"price\": 24.5}]}}"
  },
  "priority": 10,
  "chaos": {
    "graphqlErrors": true,
    "graphqlErrorMessage": "catalogue service unavailable",
    "graphqlErrorCode": "SERVICE_UNAVAILABLE"
  }
}'
```

<!-- /tabs -->

The catalogue query now gets the error:

```bash
curl -i http://localhost:1080/graphql -d '{"query": "query Catalogue { products { name price } }"}'
```

```text
HTTP/1.1 200 OK
content-type: application/json
connection: keep-alive
content-length: 112

{"data":null,"errors":[{"message":"catalogue service unavailable","extensions":{"code":"SERVICE_UNAVAILABLE"}}]}
```

- Without `graphqlErrorMessage` the message is `simulated GraphQL error`; without `graphqlErrorCode` the error has no
  `extensions`.
- `"graphqlNullifyData": false` keeps data beside the error, for a partial failure: the response body, parsed as
  JSON, becomes the value of `data`. Write that body as the content of `data` (`{"products": [...]}`), not as a whole
  document, or the answer holds `data` inside `data`.
- `succeedFirst` and `failRequestCount` limit the errors to a window of requests, for a failure that recovers.

The same profile on a forwarded service, every other chaos field, and the order in which faults apply are on
[Chaos testing](chaos-testing.md#return-graphql-errors).

## Mock a subscription

GraphQL clients receive subscription events over a WebSocket, with the `graphql-transport-ws` protocol or its older
form, `graphql-ws`. An expectation with an `httpWebSocketResponse` action takes the client through that protocol:

```mermaid
sequenceDiagram
    accTitle: A GraphQL subscription served by mock-server
    participant C as Client
    participant M as mock-server
    C->>M: GET /graphql, Upgrade: websocket, graphql-transport-ws
    M-->>C: 101 Switching Protocols
    C->>M: connection_init
    M-->>C: connection_ack
    C->>M: subscribe, id 1, subscription { orderStatusChanged ... }
    M-->>C: next, id 1, SHIPPED
    M-->>C: next, id 1, DELIVERED (after 500 ms)
    M-->>C: complete, id 1
```

This expectation streams two status changes of order 7 to any client that subscribes to `orderStatusChanged`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpWebSocketResponse.webSocketResponse;
import static org.mockserver.model.WebSocketMessage.webSocketMessage;

import java.util.concurrent.TimeUnit;

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/graphql")
    )
    .respondWithWebSocket(
        webSocketResponse()
            .withSubprotocol("graphql-transport-ws")
            .withGraphqlSubscriptionFilter(graphQL("subscription { orderStatusChanged }"))
            .withMessage(webSocketMessage("{\"orderStatusChanged\": {\"id\": \"order-7\", \"status\": \"SHIPPED\"}}"))
            .withMessage(
                webSocketMessage("{\"orderStatusChanged\": {\"id\": \"order-7\", \"status\": \"DELIVERED\"}}")
                    .withDelay(TimeUnit.MILLISECONDS, 500)
            )
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/graphql' },
  httpWebSocketResponse: {
    subprotocol: 'graphql-transport-ws',
    graphqlSubscriptionFilter: { query: 'subscription { orderStatusChanged }' },
    messages: [
      { text: JSON.stringify({ orderStatusChanged: { id: 'order-7', status: 'SHIPPED' } }) },
      {
        text: JSON.stringify({ orderStatusChanged: { id: 'order-7', status: 'DELIVERED' } }),
        delay: { timeUnit: 'MILLISECONDS', value: 500 },
      },
    ],
  },
});
```

**Python**

```python
from mockserver import Delay, GraphQLSubscriptionFilter, HttpWebSocketResponse, WebSocketMessage

mock_server.when(
    HttpRequest(method="GET", path="/graphql")
).respond_with_websocket(
    HttpWebSocketResponse(
        subprotocol="graphql-transport-ws",
        graphql_subscription_filter=GraphQLSubscriptionFilter(query="subscription { orderStatusChanged }"),
        messages=[
            WebSocketMessage(text='{"orderStatusChanged": {"id": "order-7", "status": "SHIPPED"}}'),
            WebSocketMessage(
                text='{"orderStatusChanged": {"id": "order-7", "status": "DELIVERED"}}',
                delay=Delay(time_unit="MILLISECONDS", value=500),
            ),
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/graphql" },
  "httpWebSocketResponse": {
    "subprotocol": "graphql-transport-ws",
    "graphqlSubscriptionFilter": { "query": "subscription { orderStatusChanged }" },
    "messages": [
      { "text": "{\"orderStatusChanged\": {\"id\": \"order-7\", \"status\": \"SHIPPED\"}}" },
      {
        "text": "{\"orderStatusChanged\": {\"id\": \"order-7\", \"status\": \"DELIVERED\"}}",
        "delay": { "timeUnit": "MILLISECONDS", "value": 500 }
      }
    ]
  }
}'
```

<!-- /tabs -->

A client that subscribes with
`subscription OrderUpdates($orderId: ID!) { orderStatusChanged(orderId: $orderId) { id status } }` sees these frames
(sent by the client, then received):

```text
> {"type": "connection_init"}
< {"type":"connection_ack"}
> {"id": "1", "type": "subscribe", "payload": {"query": "subscription OrderUpdates...", "variables": {"orderId": "order-7"}}}
< {"id":"1","type":"next","payload":{"data":{"orderStatusChanged":{"id":"order-7","status":"SHIPPED"}}}}
< {"id":"1","type":"next","payload":{"data":{"orderStatusChanged":{"id":"order-7","status":"DELIVERED"}}}}
< {"id":"1","type":"complete"}
```

What the server does on that connection:

- Each message's `text` becomes the `data` of one `next` event, after the message's `delay`; after the last one it
  sends `complete`. A client's `complete` for the subscription stops the events still to come.
- The `graphqlSubscriptionFilter` matches the `subscribe` message's query as `AST_SUBSET` unless it names another
  `selectionSetMatchType`. A subscription it does not match gets an `error`:
  `{"id":"1","type":"error","payload":[{"message":"No matching subscription expectation found for query: …"}]}`.
- `ping` gets `pong`. A `subscribe` before `connection_init`, or with an `id` already in use, closes the connection.
- With `"subprotocol": "graphql-ws"` the server speaks the older protocol: a `start` message subscribes, events are
  `data` messages instead of `next`, and an error's `payload` is one object instead of an array. The `subprotocol`
  names one protocol, either of the two.

Without a `graphqlSubscriptionFilter` the expectation is a plain scripted WebSocket: the server sends the messages as
they are and closes. That, frame matchers, binary frames and the rest of `httpWebSocketResponse` are on
[Creating expectations](response-actions.md#graphql-subscriptions).

## How the data is built from a schema

A response is built from a schema when the matched expectation has no response body and its GraphQL body matcher has
a `schema`, as the expectations from [Mock an API from its schema](#mock-an-api-from-its-schema) do. You can attach a
schema to an expectation of your own the same way: set `schema` to the SDL or the introspection JSON, and leave
`httpResponse` without a body.

The server reads the operation from the request body (its `query`, and its `operationName` when the document holds
several operations), picks the root type for the operation's kind, and walks the selection:

| Selected field's type | Value |
| --- | --- |
| `String` | `"string"` |
| `Int` | `0` |
| `Float` | `0.0` |
| `Boolean` | `true` |
| `ID` | `"1"` |
| An enum | its first value |
| A list | an array of one element |
| An object or interface | an object with the fields selected under it |
| A non-null type (`String!`) | the value of the type inside |
| A custom scalar | by its name: `…DateTime…` or `…Timestamp…` `"2020-01-01T00:00:00Z"`, `…Date…` `"2020-01-01"`, `…Time…` `"00:00:00"`, `…Json…` `{}`, `…Long…`, `…BigInt…` or `…Int…` `0`, `…Decimal…`, `…Float…` or `…Double…` `0.0`, `…Bool…` `true`, else `"string"` |
| `__typename` | the name of the type it is selected on |
| A field the type does not define, or a union | `null` |

Aliases name the keys, and fragments, inline or named, are merged into the selection they appear in. Selections
nested deeper than 25 levels are left empty. The answer is `200` with `Content-Type: application/json`.

When the body is not a query the server can parse, the expectation still answers `200`, with an empty body, and the
server logs a warning that begins `unable to synthesize GraphQL response from registered schema`.

## Reference

### `PUT /mockserver/graphql`

| Part | Meaning |
| --- | --- |
| Body | The schema: SDL, or an introspection result (a body starting with `{`, with or without the `data` envelope) |
| `path` query parameter | The path the created expectations match; `/graphql` when absent or blank |
| `201 Created` | A JSON array of the created expectations |
| `400 Bad Request` | The schema is empty, does not parse, refers to an undefined type or has no query type; the reason as text |

Each created expectation matches `POST` on the path with a GraphQL body matcher `{ "query": "<kind> { }",
"selectionSetMatchType": "AST_SUBSET", "schema": <the schema as sent> }`, one for `query`, and one each for
`mutation` and `subscription` when the schema defines them, and has an empty `httpResponse`. They are ordinary
expectations: retrieve, clear and verify them as any other ([Clearing and resetting](clearing-and-resetting.md)).

### GraphQL body matcher

| Member | Meaning |
| --- | --- |
| `type` | `"GRAPHQL"` |
| `query` | The operation to match. Required: a matcher without one matches nothing |
| `selectionSetMatchType` | `NORMALISED_STRING` (the default): the normalised text must be equal. `AST_SUBSET`: same type and name, the request's top-level fields include these. `AST_EXACT`: same type and name, the same top-level fields |
| `operationName` | In the default mode, the request's `operationName` must equal it or match it as a regular expression |
| `variablesSchema` | In the default mode, a JSON Schema (as a string) the request's `variables` must satisfy |
| `schema` | SDL or introspection JSON to build the response from when the response has no body |
| `not` | `true` inverts the match |

In the default mode the request body must be a JSON object with a `query` member; in the AST modes it may also be
the bare query.

### Subscription fields of `httpWebSocketResponse`

| Member | Meaning |
| --- | --- |
| `subprotocol` | `graphql-transport-ws`, or `graphql-ws` for the older protocol |
| `graphqlSubscriptionFilter` | The subscriptions to serve: a GraphQL body matcher (`query`, `selectionSetMatchType`, default `AST_SUBSET`, and `fields`, a list of top-level field names to use instead of the query's) |
| `messages` | The events, in order: each `text` (JSON) becomes a `next` event's `data`, after its optional `delay` |

### Chaos fields for GraphQL

| Field | Default | Meaning |
| --- | --- | --- |
| `graphqlErrors` | `false` | Answer `200` with `{"data": null, "errors": [...]}` and `Content-Type: application/json` |
| `graphqlErrorMessage` | `simulated GraphQL error` | `errors[0].message` |
| `graphqlErrorCode` | none | `errors[0].extensions.code`; without it there is no `extensions` |
| `graphqlNullifyData` | `true` | `false` puts the response body, parsed as JSON, in `data` (`null` if it does not parse) |

## Where to go next

| To | Read |
| --- | --- |
| check that your code sent a query, and how often | [Verification](verification.md) |
| inject latency, errors or dropped connections as well | [Chaos testing](chaos-testing.md) |
| mock the REST or gRPC services next to the GraphQL API | [OpenAPI and WSDL](openapi.md), [gRPC](grpc.md) |
| mock message brokers from an AsyncAPI document | [AsyncAPI](asyncapi.md) |
| see the expectations the schema created | [Dashboard](dashboard.md) |
