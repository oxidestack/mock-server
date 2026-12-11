# Мокирование GraphQL

<!-- languages:begin -->
[English](../../../guide/graphql.md) · **Русский** · [中文](../../zh/guide/graphql.md) · [Español](../../es/guide/graphql.md)
<!-- languages:end -->
<!-- translation of docs/guide/graphql.md: 556990d26599 -->

API GraphQL — это одна конечная точка, обычно `POST /graphql`, которая на каждую операцию отвечает документом JSON.
mock-server мокирует её двумя способами, работающими вместе: дайте ему схему API, и он ответит на любой запрос данными
правильной формы, а затем добавьте ожидания для операций, которые важны тесту, с теми данными, которые нужны этому тесту.
Подписки мокируются через WebSocket, а ошибки в стиле GraphQL можно внедрять в любой ответ.

```mermaid
flowchart TD
    accTitle: Как mock-server отвечает на запрос GraphQL
    R[Приходит POST /graphql] --> M{Подходит ли ему ожидание с телом GRAPHQL?}
    M -->|нет| N[404 Not Found]
    M -->|да| B{Есть ли у ответа ожидания тело?}
    B -->|да| E[Ответить этим телом]
    B -->|нет, но у сопоставителя тела есть схема| S[Ответить данными, построенными по схеме для этого запроса]
```

Примеры на этой странице мокируют API небольшого интернет-магазина: покупатели ищут товар 42, кофемолку для эспрессо,
просматривают каталог, оформляют заказы и следят за изменением статуса заказа.

## Мокирование API по схеме

Отправьте схему на языке определения схем (SDL) в `PUT /mockserver/graphql`:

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

Сервер отвечает `201 Created` и возвращает созданные ожидания: по одному для каждого корневого типа, определённого в схеме,
здесь `Query`, `Mutation` и `Subscription`. Каждое подходит под запросы `POST /graphql`, содержащие операцию своего вида, и
отвечает данными, построенными для полученного запроса. Запросите товар 42 так, как это сделал бы ваш код:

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

В ответе ровно те поля, которые выбрал запрос, в его порядке, со значением-заполнителем типа каждого поля. Значения не
зависят от аргументов и переменных. Этого достаточно для кода, которому нужен лишь корректный ответ; как возвращать
правдоподобные данные там, где тест их проверяет, показывает раздел [Ответ на запрос вашими данными](#ответ-на-запрос-вашими-данными).

### Другой путь

Ожидания соответствуют пути `/graphql`, если только вы не назовёте другой путь параметром запроса `path`:

```bash status=201
curl -i -X PUT 'http://localhost:1080/mockserver/graphql?path=/api/graphql' --data-raw '
type Query { ping: String }
'
```

### Начать с результата интроспекции

Схему, которая у вас есть только как результат запроса интроспекции в виде JSON, тоже можно загрузить: сервер читает как
такой результат любое тело, начинающееся с `{`, с оболочкой `data` или без неё. Эта схема определяет единственное поле
`ping`:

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

`Content-Type` загрузки значения не имеет: SDL и JSON интроспекции различаются по первому символу.

### Когда схема отклоняется

Схема, которую не удаётся разобрать или которая использует не определённый в ней тип, получает ответ `400 Bad Request` с
причиной простым текстом, и ни одно ожидание не создаётся:

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/graphql --data-raw '
type Query { product(id: ID!): Product }
'
```

```text
Unable to parse GraphQL schema: errors=[The field type 'Product' is not present when resolving type 'Query' [@1:1]]
```

Пустое тело отклоняется так же (`GraphQL schema definition was null or blank`), как и схема без типа `Query`.

## Ответ на запрос вашими данными

Когда тест проверяет, что делает ваш код с данными, напишите ожидание, тело запроса которого — **сопоставитель тела
GraphQL** (`"type": "GRAPHQL"`) с запросом, который отправляет ваш код, а ответ — данные, нужные тесту. Это ожидание
отвечает на поиск товара кофемолкой. Его `priority` ставит его впереди ожиданий, созданных схемой, которые тоже подходят
под этот запрос и были созданы раньше:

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

Тот же поиск теперь получает кофемолку, как бы ваш код ни оформил запрос:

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

По умолчанию запрос сравнивается как текст, **нормализованный**: переводы строк, серии пробелов, запятые и комментарии `#`
не учитываются, а имена, аргументы и порядок полей учитываются. Запрос, который просит `price` раньше `name`, — другой запрос
и этому ожиданию не соответствует. Запрос должен быть телом JSON GraphQL поверх HTTP, то есть объектом с членом `query`;
голый запрос, отправленный как тело, в этом режиме не подходит.

## Сопоставление запроса по запрашиваемым полям

Код часто отправляет запрос, который меняется от выпуска к выпуску, тогда как тесту важно лишь то, что, скажем, запрошен
каталог. Задайте `selectionSetMatchType` равным `AST_SUBSET`, и ожидание подойдёт под любой запрос, в полях верхнего уровня
которого есть поля вашего. Это ожидание отвечает на каждый запрос, который просит `products`, и имеет собственный `id`,
чтобы один из следующих разделов мог его изменить:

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

Страница каталога, которая фильтрует по категории и просит больше полей, всё равно получает два товара:

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "query Catalogue { products(category: \"coffee\") { id name price inStock } }"
}'
```

В двух режимах **AST** сервер читает из каждого запроса три вещи: тип операции (`query`, `mutation` или `subscription`;
запрос, начинающийся с `{`, — это `query`), имя операции и имена полей верхнего уровня. Аргументы, переменные и всё внутри
собственной выборки поля не сравниваются. Тип операции всегда должен совпадать; имя — только если оно есть в вашем запросе.
`AST_EXACT` требует тех же полей верхнего уровня, не больше и не меньше, в любом порядке. Для сопоставителя с
`query Basket { product products }`:

| Запрос клиента | `AST_SUBSET` | `AST_EXACT` |
| --- | --- | --- |
| `query Basket { products { name } product(id: 42) { price } }` | подходит | подходит |
| `query Basket { product(id: 42) { name } products { id } tags }` | подходит | нет: на одно поле больше |
| `query Basket { product(id: 42) { name } }` | нет: нет `products` | нет |
| `query Checkout { product products }` | нет: другое имя | нет |
| `mutation Basket { product products }` | нет: другой тип | нет |

В этих режимах телом запроса может быть объект JSON или голый текст запроса.

> [!NOTE]
> Перечисляйте поля для сопоставления в самом запросе. Сопоставитель тела с ключом `fields` читается как тело формы
> multipart, каким бы ни был его `type`, и тогда он вообще не сравнивает GraphQL.

## Сопоставление именованной операции и её переменных

Для мутации важны переменные: оформление заказа должно отправлять товар и количество не меньше единицы. Два других члена
сопоставителя тела GraphQL проверяют их сверх текста запроса:

- `operationName` должен равняться `operationName` запроса или подходить к нему как регулярное выражение (`Place.*`).
  Запрос без него не подходит.
- `variablesSchema` — схема JSON Schema в виде строки, которой должны удовлетворять `variables` запроса. Запрос без
  `variables` не подходит.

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

Заказ двух кофемолок получает `order-7`:

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "mutation PlaceOrder($productId: ID!, $quantity: Int!) { placeOrder(productId: $productId, quantity: $quantity) { id status } }",
  "operationName": "PlaceOrder",
  "variables": { "productId": "42", "quantity": 2 }
}'
```

Заказ нуля не подходит. На этом сервере такой запрос проваливается к ожиданию, которое схема создала для мутаций, и
поэтому всё равно получает `200` с данными-заполнителями вместо `order-7`; на сервере без схемы он получил бы `404`:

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

Журнал сервера объясняет, почему ожидание не подошло (`PUT /mockserver/retrieve?type=LOGS` или [панель](dashboard.md));
вот часть про тело:

```text
  body didn't match:

    graphql variables schema validation failed expected:

      {"type": "object", "required": ["productId", "quantity"], "properties": {"quantity": {"type": "integer", "minimum": 1}}}

     found:

      {"productId":"42","quantity":0}

     failed because:

      0 is less than the minimum of 1
```

Чтение этих записей подробнее описано в разделе [Диагностика сопоставления](troubleshooting-matching.md). `operationName` и
`variablesSchema` проверяются только в режиме по умолчанию — нормализованного текста; режимы AST берут имя операции из
запроса и переменные не смотрят.

## Возврат ошибок GraphQL

Сервер GraphQL сообщает о большинстве сбоев ответом `200 OK` с массивом `errors`, поэтому один код состояния не проверяет,
как ваш код с ними справляется. Добавьте к ожиданию **профиль хаоса** с `graphqlErrors`, и его ответ станет документом
об ошибке. Повторная отправка ожидания каталога с тем же `id` заменяет его, теперь с профилем:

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

Теперь запрос каталога получает ошибку:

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

- Без `graphqlErrorMessage` сообщение — `simulated GraphQL error`; без `graphqlErrorCode` у ошибки нет `extensions`.
- `"graphqlNullifyData": false` оставляет данные рядом с ошибкой, для частичного сбоя: тело ответа, разобранное как JSON,
  становится значением `data`. Пишите это тело как содержимое `data` (`{"products": [...]}`), а не как целый документ, иначе
  в ответе будет `data` внутри `data`.
- `succeedFirst` и `failRequestCount` ограничивают ошибки окном запросов, для сбоя, который проходит.

Тот же профиль для пересылаемого сервиса, все остальные поля хаоса и порядок применения сбоев описаны в разделе
[Хаос-тестирование](chaos-testing.md#возвращать-ошибки-graphql).

## Мокирование подписки

Клиенты GraphQL получают события подписки через WebSocket по протоколу `graphql-transport-ws` или по его более старой
форме, `graphql-ws`. Ожидание с действием `httpWebSocketResponse` проводит клиента через этот протокол:

```mermaid
sequenceDiagram
    accTitle: Подписка GraphQL, обслуживаемая mock-server
    participant C as Клиент
    participant M as mock-server
    C->>M: GET /graphql, Upgrade: websocket, graphql-transport-ws
    M-->>C: 101 Switching Protocols
    C->>M: connection_init
    M-->>C: connection_ack
    C->>M: subscribe, id 1, subscription { orderStatusChanged ... }
    M-->>C: next, id 1, SHIPPED
    M-->>C: next, id 1, DELIVERED (через 500 мс)
    M-->>C: complete, id 1
```

Это ожидание передаёт два изменения статуса заказа 7 любому клиенту, который подписывается на `orderStatusChanged`:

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

Клиент, подписавшийся через
`subscription OrderUpdates($orderId: ID!) { orderStatusChanged(orderId: $orderId) { id status } }`, видит такие кадры
(сначала отправленные клиентом, затем полученные):

```text
> {"type": "connection_init"}
< {"type":"connection_ack"}
> {"id": "1", "type": "subscribe", "payload": {"query": "subscription OrderUpdates...", "variables": {"orderId": "order-7"}}}
< {"id":"1","type":"next","payload":{"data":{"orderStatusChanged":{"id":"order-7","status":"SHIPPED"}}}}
< {"id":"1","type":"next","payload":{"data":{"orderStatusChanged":{"id":"order-7","status":"DELIVERED"}}}}
< {"id":"1","type":"complete"}
```

Что сервер делает на этом соединении:

- `text` каждого сообщения становится `data` одного события `next` после `delay` сообщения; после последнего отправляется
  `complete`. `complete` клиента для подписки останавливает события, которые ещё не отправлены.
- `graphqlSubscriptionFilter` сопоставляет запрос из сообщения `subscribe` как `AST_SUBSET`, если в нём не назван другой
  `selectionSetMatchType`. Подписка, которая не подошла, получает `error`:
  `{"id":"1","type":"error","payload":[{"message":"No matching subscription expectation found for query: …"}]}`.
- `ping` получает `pong`. `subscribe` до `connection_init` или с уже занятым `id` закрывает соединение.
- С `"subprotocol": "graphql-ws"` сервер говорит на старом протоколе: подписку оформляет сообщение `start`, события — это сообщения
  `data` вместо `next`, а `payload` ошибки — один объект вместо массива. `subprotocol` называет один протокол, любой из двух.

Без `graphqlSubscriptionFilter` ожидание — обычный сценарный WebSocket: сервер отправляет сообщения как есть и закрывает
соединение. Это, сопоставители кадров, двоичные кадры и остальное в `httpWebSocketResponse` описаны в разделе
[Ответы](response-actions.md).

## Как данные строятся по схеме

Ответ строится по схеме, когда у подошедшего ожидания нет тела ответа, а у его сопоставителя тела GraphQL есть `schema`,
как у ожиданий из раздела [Мокирование API по схеме](#мокирование-api-по-схеме). Так же можно прикрепить схему к собственному
ожиданию: задайте `schema` как SDL или JSON интроспекции и оставьте `httpResponse` без тела.

Сервер читает операцию из тела запроса (его `query` и его `operationName`, когда в документе несколько операций), выбирает
корневой тип для вида операции и обходит выборку:

| Тип выбранного поля | Значение |
| --- | --- |
| `String` | `"string"` |
| `Int` | `0` |
| `Float` | `0.0` |
| `Boolean` | `true` |
| `ID` | `"1"` |
| Перечисление | его первое значение |
| Список | массив из одного элемента |
| Объект или интерфейс | объект с выбранными под ним полями |
| Тип non-null (`String!`) | значение типа внутри |
| Собственный скаляр | по имени: `…DateTime…` или `…Timestamp…` `"2020-01-01T00:00:00Z"`, `…Date…` `"2020-01-01"`, `…Time…` `"00:00:00"`, `…Json…` `{}`, `…Long…`, `…BigInt…` или `…Int…` `0`, `…Decimal…`, `…Float…` или `…Double…` `0.0`, `…Bool…` `true`, иначе `"string"` |
| `__typename` | имя типа, на котором оно выбрано |
| Поле, которого нет в типе, или union | `null` |

Псевдонимы (alias) задают ключи, а фрагменты, встроенные или именованные, сливаются с выборкой, в которой встречаются.
Выборки, вложенные глубже 25 уровней, остаются пустыми. Ответ — `200` с `Content-Type: application/json`.

Когда тело не является запросом, который сервер может разобрать, ожидание всё равно отвечает `200` с пустым телом, а
сервер пишет в журнал предупреждение, начинающееся с `unable to synthesize GraphQL response from registered schema`.

## Справочник

### `PUT /mockserver/graphql`

| Часть | Значение |
| --- | --- |
| Тело | Схема: SDL или результат интроспекции (тело, начинающееся с `{`, с оболочкой `data` или без неё) |
| Параметр запроса `path` | Путь, которому соответствуют созданные ожидания; `/graphql`, если параметра нет или он пуст |
| `201 Created` | Массив JSON из созданных ожиданий |
| `400 Bad Request` | Схема пуста, не разбирается, ссылается на неопределённый тип или не имеет типа запроса; причина текстом |

Каждое созданное ожидание подходит под `POST` на этот путь с сопоставителем тела GraphQL `{ "query": "<kind> { }",
"selectionSetMatchType": "AST_SUBSET", "schema": <the schema as sent> }` — одно для `query` и по одному для `mutation` и
`subscription`, если схема их определяет, — и имеет пустой `httpResponse`. Это обычные ожидания: получайте, очищайте и
проверяйте их как любые другие ([Очистка и сброс](clearing-and-resetting.md)).

### Сопоставитель тела GraphQL

| Член | Значение |
| --- | --- |
| `type` | `"GRAPHQL"` |
| `query` | Сопоставляемая операция. Обязателен: сопоставитель без него не подходит ни к чему |
| `selectionSetMatchType` | `NORMALISED_STRING` (по умолчанию): нормализованный текст должен совпасть. `AST_SUBSET`: те же тип и имя, среди полей верхнего уровня запроса есть эти. `AST_EXACT`: те же тип и имя, те же поля верхнего уровня |
| `operationName` | В режиме по умолчанию `operationName` запроса должен равняться ему или подходить к нему как регулярное выражение |
| `variablesSchema` | В режиме по умолчанию схема JSON Schema (строкой), которой должны удовлетворять `variables` запроса |
| `schema` | SDL или JSON интроспекции, по которым строится ответ, когда у ответа нет тела |
| `not` | `true` инвертирует сопоставление |

В режиме по умолчанию тело запроса должно быть объектом JSON с членом `query`; в режимах AST оно может быть и голым запросом.

### Поля подписки у `httpWebSocketResponse`

| Член | Значение |
| --- | --- |
| `subprotocol` | `graphql-transport-ws` или `graphql-ws` для более старого протокола |
| `graphqlSubscriptionFilter` | Обслуживаемые подписки: сопоставитель тела GraphQL (`query`, `selectionSetMatchType`, по умолчанию `AST_SUBSET`, и `fields` — список имён полей верхнего уровня вместо полей запроса) |
| `messages` | События по порядку: каждый `text` (JSON) становится `data` события `next` после необязательного `delay` |

### Поля хаоса для GraphQL

| Поле | По умолчанию | Значение |
| --- | --- | --- |
| `graphqlErrors` | `false` | Ответить `200` и `{"data": null, "errors": [...]}` с `Content-Type: application/json` |
| `graphqlErrorMessage` | `simulated GraphQL error` | `errors[0].message` |
| `graphqlErrorCode` | нет | `errors[0].extensions.code`; без него `extensions` нет |
| `graphqlNullifyData` | `true` | `false` помещает тело ответа, разобранное как JSON, в `data` (`null`, если не разбирается) |

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| проверить, что ваш код отправил запрос, и сколько раз | [Верификация](verification.md) |
| внедрить ещё и задержки, ошибки или оборванные соединения | [Хаос-тестирование](chaos-testing.md) |
| мокировать сервисы REST или gRPC рядом с API GraphQL | [OpenAPI и WSDL](openapi.md), [gRPC](grpc.md) |
| мокировать брокеры сообщений по документу AsyncAPI | [AsyncAPI](asyncapi.md) |
| увидеть ожидания, созданные схемой | [Панель](dashboard.md) |
