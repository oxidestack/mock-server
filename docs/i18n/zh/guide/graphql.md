# 模拟 GraphQL

<!-- languages:begin -->
[English](../../../guide/graphql.md) · [Русский](../../ru/guide/graphql.md) · **中文** · [Español](../../es/guide/graphql.md)
<!-- languages:end -->
<!-- translation of docs/guide/graphql.md: 556990d26599 -->

GraphQL API 是一个端点，通常是 `POST /graphql`，它用一个 JSON 文档回答每个操作。mock-server 用两种相互配合的方式来模拟它：给它 API 的模式（schema），它就能用形状正确的数据回答任何查询；然后再为测试关心的操作添加期望，给出该测试所需的数据。订阅通过 WebSocket 模拟，并且可以向任何回答注入 GraphQL 风格的错误。

```mermaid
flowchart TD
    accTitle: mock-server 如何回答 GraphQL 请求
    R[POST /graphql 到达] --> M{是否有带 GRAPHQL 主体的期望与它匹配？}
    M -->|否| N[404 Not Found]
    M -->|是| B{该期望的响应是否有主体？}
    B -->|是| E[用该主体作答]
    B -->|否，但主体匹配器带有模式| S[用根据模式为此查询构建的数据作答]
```

本页的示例模拟一家小型网店的 API：顾客查询商品 42（一台意式咖啡磨豆机）、浏览目录、下订单，并跟踪订单状态的变化。

## 根据模式模拟 API

把模式以模式定义语言（SDL）发送到 `PUT /mockserver/graphql`：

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

服务器以 `201 Created` 作答，并给出它创建的期望：模式定义的每个根类型一个，这里是 `Query`、`Mutation` 和 `Subscription`。每个期望匹配携带其所属种类操作的 `POST /graphql` 请求，并用为所收到的查询构建的数据作答。像你的代码那样请求商品 42：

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

回答恰好包含查询所选的字段，顺序与查询一致，每个字段的值是其类型的占位值。这些值与参数或变量无关。对于只需要格式良好的回答的代码，这就够了；[用你自己的数据回答查询](#用你自己的数据回答查询)展示了如何在测试要检查的地方返回看起来真实的数据。

### 使用另一个路径

期望匹配 `/graphql`，除非你用查询参数 `path` 指定另一个路径：

```bash status=201
curl -i -X PUT 'http://localhost:1080/mockserver/graphql?path=/api/graphql' --data-raw '
type Query { ping: String }
'
```

### 从内省结果开始

只有以内省查询的 JSON 结果形式存在的模式也可以接受：服务器把任何以 `{` 开头的主体当作这种结果来读取，无论有没有 `data` 外层。下面这个只定义了一个 `ping` 字段：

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

上传的 `Content-Type` 无关紧要：SDL 和内省 JSON 靠第一个字符来区分。

### 模式被拒绝时

无法解析的模式，或使用了未定义类型的模式，会得到 `400 Bad Request`，原因以纯文本给出，并且不会创建任何期望：

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/graphql --data-raw '
type Query { product(id: ID!): Product }
'
```

```text
Unable to parse GraphQL schema: errors=[The field type 'Product' is not present when resolving type 'Query' [@1:1]]
```

空主体同样被拒绝（`GraphQL schema definition was null or blank`），没有 `Query` 类型的模式也一样。

## 用你自己的数据回答查询

当测试要检查你的代码如何处理数据时，请编写这样一个期望：它的请求主体是一个 **GraphQL 主体匹配器**（`"type": "GRAPHQL"`），其中包含你的代码所发送的查询，而它的响应就是测试所需的数据。下面这个用咖啡磨豆机回答商品查询。它的 `priority` 使它排在模式所创建的期望之前，后者同样匹配这个查询，而且创建得更早：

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

无论你的代码如何排版查询，同样的查询现在得到的是磨豆机：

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

默认情况下，查询按文本比较，并经过**规范化**：换行、连续空格、逗号和 `#` 注释不计入，而名称、参数和字段的顺序则计入。先要 `price` 后要 `name` 的查询是另一个查询，不匹配这个期望。请求必须是 GraphQL-over-HTTP 的 JSON 主体，即带有 `query` 成员的对象；在此模式下，直接作为主体发送的裸查询不会匹配。

## 按查询所请求的字段匹配

代码经常发送一个每个版本都在变化的查询，而测试只关心比如目录是否被请求。把 `selectionSetMatchType` 设为 `AST_SUBSET`，期望就会匹配其顶层字段包含你所列字段的任何查询。下面这个期望回答每个请求 `products` 的查询，并带有自己的 `id`，以便后面的一节修改它：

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

按类别过滤并请求更多字段的目录页面，仍然得到这两个商品：

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "query Catalogue { products(category: \"coffee\") { id name price inStock } }"
}'
```

在两种 **AST** 模式下，服务器从每个查询中读取三样东西：操作类型（`query`、`mutation` 或 `subscription`；以 `{` 开头的查询是 `query`）、操作名称，以及顶层字段的名称。参数、变量以及字段自身选择集内部的一切都不比较。操作类型必须始终相同；名称只在你的查询带有名称时才要求相同。`AST_EXACT` 要求顶层字段相同，不多也不少，顺序不限。对于持有 `query Basket { product products }` 的匹配器：

| 请求的查询 | `AST_SUBSET` | `AST_EXACT` |
| --- | --- | --- |
| `query Basket { products { name } product(id: 42) { price } }` | 匹配 | 匹配 |
| `query Basket { product(id: 42) { name } products { id } tags }` | 匹配 | 否：多一个字段 |
| `query Basket { product(id: 42) { name } }` | 否：缺少 `products` | 否 |
| `query Checkout { product products }` | 否：名称不同 | 否 |
| `mutation Basket { product products }` | 否：类型不同 | 否 |

在这些模式下，请求主体可以是 JSON 对象，也可以是裸查询文本。

> [!NOTE]
> 请把要匹配的字段列在查询本身里。带有 `fields` 键的主体匹配器会被当作 multipart 表单主体来读取，无论它的 `type` 是什么，这样它就完全不再比较 GraphQL 了。

## 匹配具名操作及其变量

变更（mutation）是变量起作用的地方：下订单必须发送一个商品和不小于一的数量。GraphQL 主体匹配器的另外两个成员在查询文本之外检查它们：

- `operationName` 必须等于请求的 `operationName`，或者以正则表达式匹配它（`Place.*`）。没有它的请求不匹配。
- `variablesSchema` 是一个以字符串给出的 JSON Schema，请求的 `variables` 必须满足它。没有 `variables` 的请求不匹配。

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

订购两台磨豆机的订单得到 `order-7`：

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "mutation PlaceOrder($productId: ID!, $quantity: Int!) { placeOrder(productId: $productId, quantity: $quantity) { id status } }",
  "operationName": "PlaceOrder",
  "variables": { "productId": "42", "quantity": 2 }
}'
```

订购零台的订单不匹配它。在本服务器上，该请求会落到模式为变更创建的期望上，所以仍然得到 `200`，只是数据是占位值而不是 `order-7`；在没有这个模式的服务器上，它会得到 `404`：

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

服务器的日志说明了期望为何没有匹配（`PUT /mockserver/retrieve?type=LOGS`，或[仪表板](dashboard.md)）；下面是关于主体的那一部分：

```text
  body didn't match:

    graphql variables schema validation failed expected:

      {"type": "object", "required": ["productId", "quantity"], "properties": {"quantity": {"type": "integer", "minimum": 1}}}

     found:

      {"productId":"42","quantity":0}

     failed because:

      0 is less than the minimum of 1
```

[匹配问题排查](troubleshooting-matching.md)对如何阅读这些条目有更多说明。`operationName` 和 `variablesSchema` 只在默认的规范化文本模式下检查；AST 模式从查询中取操作名称，并且不看变量。

## 返回 GraphQL 错误

GraphQL 服务器通常用 `200 OK` 和一个 `errors` 数组来报告大多数失败，所以只看状态码无法测试你的代码如何处理它们。给期望添加带有 `graphqlErrors` 的**混沌配置**（chaos profile），它的回答就变成一个错误文档。用同一个 `id` 再次发送目录期望会替换它，此时带有该配置：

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

现在目录查询得到的是错误：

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

- 没有 `graphqlErrorMessage` 时，消息是 `simulated GraphQL error`；没有 `graphqlErrorCode` 时，错误没有 `extensions`。
- `"graphqlNullifyData": false` 让数据与错误并存，用于部分失败：响应主体按 JSON 解析后成为 `data` 的值。请把该主体写成 `data` 的内容（`{"products": [...]}`），而不是完整文档，否则回答里会出现 `data` 套着 `data`。
- `succeedFirst` 和 `failRequestCount` 把错误限制在一个请求窗口内，用于会恢复的故障。

同一配置用于被转发的服务、其他所有混沌字段，以及故障生效的顺序，见[混沌测试](chaos-testing.md#返回-graphql-错误)。

## 模拟订阅

GraphQL 客户端通过 WebSocket 接收订阅事件，使用 `graphql-transport-ws` 协议或其较旧的形式 `graphql-ws`。带有 `httpWebSocketResponse` 动作的期望会带着客户端走完该协议：

```mermaid
sequenceDiagram
    accTitle: 由 mock-server 提供的 GraphQL 订阅
    participant C as 客户端
    participant M as mock-server
    C->>M: GET /graphql, Upgrade: websocket, graphql-transport-ws
    M-->>C: 101 Switching Protocols
    C->>M: connection_init
    M-->>C: connection_ack
    C->>M: subscribe, id 1, subscription { orderStatusChanged ... }
    M-->>C: next, id 1, SHIPPED
    M-->>C: next, id 1, DELIVERED（500 毫秒后）
    M-->>C: complete, id 1
```

这个期望把订单 7 的两次状态变化推送给任何订阅 `orderStatusChanged` 的客户端：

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

使用 `subscription OrderUpdates($orderId: ID!) { orderStatusChanged(orderId: $orderId) { id status } }` 订阅的客户端会看到这些帧（先是客户端发送的，然后是收到的）：

```text
> {"type": "connection_init"}
< {"type":"connection_ack"}
> {"id": "1", "type": "subscribe", "payload": {"query": "subscription OrderUpdates...", "variables": {"orderId": "order-7"}}}
< {"id":"1","type":"next","payload":{"data":{"orderStatusChanged":{"id":"order-7","status":"SHIPPED"}}}}
< {"id":"1","type":"next","payload":{"data":{"orderStatusChanged":{"id":"order-7","status":"DELIVERED"}}}}
< {"id":"1","type":"complete"}
```

服务器在该连接上所做的事：

- 每条消息的 `text` 在该消息的 `delay` 之后成为一个 `next` 事件的 `data`；最后一条之后发送 `complete`。客户端针对该订阅发出的 `complete` 会停止尚未发出的事件。
- `graphqlSubscriptionFilter` 把 `subscribe` 消息的查询按 `AST_SUBSET` 匹配，除非它指明了另一个 `selectionSetMatchType`。不匹配的订阅会收到一个 `error`：`{"id":"1","type":"error","payload":[{"message":"No matching subscription expectation found for query: …"}]}`。
- `ping` 得到 `pong`。在 `connection_init` 之前的 `subscribe`，或使用了已被占用的 `id` 的 `subscribe`，会关闭连接。
- 带有 `"subprotocol": "graphql-ws"` 时，服务器使用较旧的协议：由 `start` 消息发起订阅，事件是 `data` 消息而不是 `next`，错误的 `payload` 是一个对象而不是数组。`subprotocol` 指明一种协议，两者任选其一。

没有 `graphqlSubscriptionFilter` 时，期望就是一个普通的脚本化 WebSocket：服务器原样发送这些消息然后关闭。这一点、帧匹配器、二进制帧以及 `httpWebSocketResponse` 的其余内容，见[响应动作](response-actions.md)。

## 数据如何根据模式构建

当匹配的期望没有响应主体，而它的 GraphQL 主体匹配器带有 `schema` 时，响应就根据模式构建，[根据模式模拟 API](#根据模式模拟-api)中的期望就是这样。你也可以用同样的方式给自己的期望附上模式：把 `schema` 设为 SDL 或内省 JSON，并让 `httpResponse` 没有主体。

服务器从请求主体中读取操作（它的 `query`，以及文档包含多个操作时的 `operationName`），为该操作的种类选取根类型，然后遍历选择集：

| 所选字段的类型 | 值 |
| --- | --- |
| `String` | `"string"` |
| `Int` | `0` |
| `Float` | `0.0` |
| `Boolean` | `true` |
| `ID` | `"1"` |
| 枚举 | 它的第一个值 |
| 列表 | 含一个元素的数组 |
| 对象或接口 | 带有其下所选字段的对象 |
| 非空类型（`String!`） | 内部类型的值 |
| 自定义标量 | 按名称：`…DateTime…` 或 `…Timestamp…` 为 `"2020-01-01T00:00:00Z"`，`…Date…` 为 `"2020-01-01"`，`…Time…` 为 `"00:00:00"`，`…Json…` 为 `{}`，`…Long…`、`…BigInt…` 或 `…Int…` 为 `0`，`…Decimal…`、`…Float…` 或 `…Double…` 为 `0.0`，`…Bool…` 为 `true`，其余为 `"string"` |
| `__typename` | 它所在类型的名称 |
| 该类型未定义的字段，或联合类型（union） | `null` |

别名决定键名，片段（内联的或具名的）会合并到它们所在的选择集中。嵌套超过 25 层的选择集保持为空。回答是 `200`，带有 `Content-Type: application/json`。

当主体不是服务器能解析的查询时，期望仍然回答 `200`，主体为空，并且服务器记录一条以 `unable to synthesize GraphQL response from registered schema` 开头的警告。

## 参考

### `PUT /mockserver/graphql`

| 部分 | 含义 |
| --- | --- |
| 主体 | 模式：SDL，或内省结果（以 `{` 开头的主体，带或不带 `data` 外层） |
| 查询参数 `path` | 所创建的期望匹配的路径；缺省或为空时是 `/graphql` |
| `201 Created` | 所创建期望的 JSON 数组 |
| `400 Bad Request` | 模式为空、无法解析、引用了未定义的类型或没有查询类型；原因以文本给出 |

每个创建的期望都匹配该路径上的 `POST`，带有 GraphQL 主体匹配器 `{ "query": "<kind> { }",
"selectionSetMatchType": "AST_SUBSET", "schema": <the schema as sent> }`，`query` 一个，模式定义了 `mutation` 和 `subscription` 时各再一个，并且带有空的 `httpResponse`。它们是普通期望：可以像其他期望一样检索、清除和验证（[清除与重置](clearing-and-resetting.md)）。

### GraphQL 主体匹配器

| 成员 | 含义 |
| --- | --- |
| `type` | `"GRAPHQL"` |
| `query` | 要匹配的操作。必填：没有它的匹配器什么也匹配不到 |
| `selectionSetMatchType` | `NORMALISED_STRING`（默认）：规范化后的文本必须相等。`AST_SUBSET`：类型和名称相同，请求的顶层字段包含这些字段。`AST_EXACT`：类型和名称相同，顶层字段相同 |
| `operationName` | 在默认模式下，请求的 `operationName` 必须等于它，或以正则表达式匹配它 |
| `variablesSchema` | 在默认模式下，请求的 `variables` 必须满足的 JSON Schema（字符串） |
| `schema` | 响应没有主体时用来构建响应的 SDL 或内省 JSON |
| `not` | `true` 表示取反匹配 |

在默认模式下，请求主体必须是带有 `query` 成员的 JSON 对象；在 AST 模式下也可以是裸查询。

### `httpWebSocketResponse` 的订阅字段

| 成员 | 含义 |
| --- | --- |
| `subprotocol` | `graphql-transport-ws`，或表示较旧协议的 `graphql-ws` |
| `graphqlSubscriptionFilter` | 要提供的订阅：一个 GraphQL 主体匹配器（`query`、`selectionSetMatchType`（默认 `AST_SUBSET`），以及 `fields`，即用来取代查询所含字段的顶层字段名列表） |
| `messages` | 按顺序的事件：每个 `text`（JSON）在其可选的 `delay` 之后成为一个 `next` 事件的 `data` |

### GraphQL 的混沌字段

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `graphqlErrors` | `false` | 以 `200` 和 `{"data": null, "errors": [...]}` 作答，带有 `Content-Type: application/json` |
| `graphqlErrorMessage` | `simulated GraphQL error` | `errors[0].message` |
| `graphqlErrorCode` | 无 | `errors[0].extensions.code`；没有它就没有 `extensions` |
| `graphqlNullifyData` | `true` | `false` 会把响应主体按 JSON 解析后放入 `data`（无法解析则为 `null`） |

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 检查你的代码是否发送了某个查询以及发送了多少次 | [验证](verification.md) |
| 同时注入延迟、错误或断开的连接 | [混沌测试](chaos-testing.md) |
| 在 GraphQL API 旁边模拟 REST 或 gRPC 服务 | [OpenAPI 与 WSDL](openapi.md)、[gRPC](grpc.md) |
| 根据 AsyncAPI 文档模拟消息代理 | [AsyncAPI](asyncapi.md) |
| 查看模式所创建的期望 | [仪表板](dashboard.md) |
