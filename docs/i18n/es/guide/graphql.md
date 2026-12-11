# Simular GraphQL

<!-- languages:begin -->
[English](../../../guide/graphql.md) · [Русский](../../ru/guide/graphql.md) · [中文](../../zh/guide/graphql.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/graphql.md: 556990d26599 -->

Una API GraphQL es un único endpoint, normalmente `POST /graphql`, que responde a cada operación con un documento JSON.
mock-server la simula de dos formas que funcionan juntas: dale el esquema de la API y responderá a cualquier consulta
con datos de la forma correcta; después añade expectativas para las operaciones que le importan a una prueba, con los
datos que esa prueba necesita. Las suscripciones se simulan sobre un WebSocket, y se pueden inyectar errores al estilo
GraphQL en cualquier respuesta.

```mermaid
flowchart TD
    accTitle: Cómo responde mock-server a una petición GraphQL
    R[Llega POST /graphql] --> M{¿Coincide con ella una expectativa con un cuerpo GRAPHQL?}
    M -->|no| N[404 Not Found]
    M -->|sí| B{¿Tiene cuerpo la respuesta de la expectativa?}
    B -->|sí| E[Responder con ese cuerpo]
    B -->|no, pero el comparador de cuerpo tiene un esquema| S[Responder con datos construidos a partir del esquema para esta consulta]
```

Los ejemplos de esta página simulan la API de una pequeña tienda en línea: los clientes buscan el producto 42, un molinillo
de espresso, exploran el catálogo, hacen pedidos y siguen el estado de un pedido a medida que cambia.

## Simular una API a partir de su esquema

Envía el esquema, en el lenguaje de definición de esquemas (SDL), a `PUT /mockserver/graphql`:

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

El servidor responde `201 Created` con las expectativas que creó: una por cada tipo raíz que define el esquema, aquí
`Query`, `Mutation` y `Subscription`. Cada una coincide con las peticiones `POST /graphql` que llevan una operación de su
clase y responde con datos construidos para la consulta que recibe. Pide el producto 42 como lo haría tu código:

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

La respuesta tiene exactamente los campos que seleccionó la consulta, en su orden, con un valor de relleno del tipo de cada
campo. Los valores no dependen de los argumentos ni de las variables. Eso basta para código que solo necesita una
respuesta bien formada; [Responder a una consulta con tus propios datos](#responder-a-una-consulta-con-tus-propios-datos)
muestra cómo devolver datos de apariencia real donde la prueba los comprueba.

### Usar otra ruta

Las expectativas coinciden con `/graphql` salvo que nombres otra ruta con el parámetro de consulta `path`:

```bash status=201
curl -i -X PUT 'http://localhost:1080/mockserver/graphql?path=/api/graphql' --data-raw '
type Query { ping: String }
'
```

### Partir de un resultado de introspección

También se acepta un esquema que solo tienes como resultado JSON de una consulta de introspección: el servidor lee como
tal cualquier cuerpo que empiece por `{`, con o sin la envoltura `data`. Este define un único campo `ping`:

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

El `Content-Type` de la subida no importa: el SDL y el JSON de introspección se distinguen por su primer carácter.

### Cuando se rechaza el esquema

Un esquema que no se puede analizar, o que usa un tipo que no define, recibe `400 Bad Request` con el motivo como texto
plano, y no se crea ninguna expectativa:

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/graphql --data-raw '
type Query { product(id: ID!): Product }
'
```

```text
Unable to parse GraphQL schema: errors=[The field type 'Product' is not present when resolving type 'Query' [@1:1]]
```

Un cuerpo vacío se rechaza del mismo modo (`GraphQL schema definition was null or blank`), y también un esquema sin tipo
`Query`.

## Responder a una consulta con tus propios datos

Cuando una prueba comprueba qué hace tu código con los datos, escribe una expectativa cuyo cuerpo de petición sea un
**comparador de cuerpo GraphQL** (`"type": "GRAPHQL"`) con la consulta que envía tu código, y cuya respuesta sean los datos
que la prueba necesita. Esta responde a la búsqueda del producto con el molinillo de espresso. Su `priority` la pone por
delante de las expectativas que creó el esquema, que también coinciden con esta consulta y se crearon antes:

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

La misma búsqueda recibe ahora el molinillo, se disponga la consulta como se disponga en tu código:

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

Por defecto la consulta se compara como texto **normalizado**: los saltos de línea, las series de espacios, las comas y los
comentarios `#` no cuentan, mientras que los nombres, los argumentos y el orden de los campos sí. Una consulta que pide
`price` antes que `name` es otra consulta y no coincide con esta expectativa. La petición debe ser un cuerpo JSON de
GraphQL sobre HTTP, un objeto con un miembro `query`; una consulta suelta enviada como cuerpo no coincide en este modo.

## Comparar una consulta por los campos que pide

El código suele enviar una consulta que cambia de una versión a otra mientras que a la prueba solo le importa que, por
ejemplo, se pida el catálogo. Establece `selectionSetMatchType` en `AST_SUBSET` y la expectativa coincide con cualquier
consulta cuyos campos de nivel superior incluyan los de la tuya. Esta responde a toda consulta que pida `products`, y tiene
un `id` propio para que una sección posterior pueda cambiarla:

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

Una página de catálogo que filtra por categoría y pide más campos sigue recibiendo los dos productos:

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "query Catalogue { products(category: \"coffee\") { id name price inStock } }"
}'
```

En los dos modos **AST** el servidor lee tres cosas de cada consulta: el tipo de operación (`query`, `mutation` o
`subscription`; una consulta que empieza por `{` es una `query`), el nombre de la operación y los nombres de los campos de
nivel superior. No se comparan los argumentos, las variables ni nada dentro de la selección propia de un campo. El tipo
de operación debe ser siempre el mismo; el nombre solo cuando tu consulta lo tiene. `AST_EXACT` pide los mismos campos de
nivel superior, ni más ni menos, en cualquier orden. Para un comparador con `query Basket { product products }`:

| Consulta de la petición | `AST_SUBSET` | `AST_EXACT` |
| --- | --- | --- |
| `query Basket { products { name } product(id: 42) { price } }` | coincide | coincide |
| `query Basket { product(id: 42) { name } products { id } tags }` | coincide | no: un campo más |
| `query Basket { product(id: 42) { name } }` | no: falta `products` | no |
| `query Checkout { product products }` | no: otro nombre | no |
| `mutation Basket { product products }` | no: otro tipo | no |

En estos modos el cuerpo de la petición puede ser el objeto JSON o el texto de la consulta suelto.

> [!NOTE]
> Enumera en la propia consulta los campos que se comparan. Un comparador de cuerpo que lleva una clave `fields` se lee
> como cuerpo de formulario multipart, sea cual sea su `type`, de modo que deja de comparar GraphQL por completo.

## Comparar una operación con nombre y sus variables

Una mutación es donde importan las variables: hacer un pedido debe enviar un producto y una cantidad de al menos uno. Dos
miembros más del comparador de cuerpo GraphQL las comprueban, además del texto de la consulta:

- `operationName` debe ser igual al `operationName` de la petición, o coincidir con él como expresión regular (`Place.*`).
  Una petición sin él no coincide.
- `variablesSchema` es un JSON Schema, como cadena, que las `variables` de la petición deben cumplir. Una petición sin
  `variables` no coincide.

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

Un pedido de dos molinillos recibe `order-7`:

```bash
curl -i http://localhost:1080/graphql -d '{
  "query": "mutation PlaceOrder($productId: ID!, $quantity: Int!) { placeOrder(productId: $productId, quantity: $quantity) { id status } }",
  "operationName": "PlaceOrder",
  "variables": { "productId": "42", "quantity": 2 }
}'
```

Un pedido de ninguno no coincide con ella. En este servidor la petición cae a la expectativa que el esquema creó para
las mutaciones, así que sigue recibiendo `200`, con datos de relleno en lugar de `order-7`; en un servidor sin el esquema
recibiría `404`:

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

El registro del servidor dice por qué no coincidió la expectativa (`PUT /mockserver/retrieve?type=LOGS`, o el
[panel](dashboard.md)); esta es la parte sobre el cuerpo:

```text
  body didn't match:

    graphql variables schema validation failed expected:

      {"type": "object", "required": ["productId", "quantity"], "properties": {"quantity": {"type": "integer", "minimum": 1}}}

     found:

      {"productId":"42","quantity":0}

     failed because:

      0 is less than the minimum of 1
```

[Resolver problemas de coincidencia](troubleshooting-matching.md) explica más sobre cómo leer estas entradas.
`operationName` y `variablesSchema` se comprueban solo en el modo por defecto, de texto normalizado; los modos AST toman el
nombre de la operación de la consulta y no miran las variables.

## Devolver errores de GraphQL

Un servidor GraphQL informa de la mayoría de los fallos con `200 OK` y un array `errors`, así que un código de estado por
sí solo no prueba cómo los maneja tu código. Añade a una expectativa un **perfil de caos** con `graphqlErrors`, y su
respuesta pasa a ser un documento de error. Enviar de nuevo la expectativa del catálogo con el mismo `id` la sustituye,
ahora con el perfil:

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

La consulta del catálogo recibe ahora el error:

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

- Sin `graphqlErrorMessage` el mensaje es `simulated GraphQL error`; sin `graphqlErrorCode` el error no tiene
  `extensions`.
- `"graphqlNullifyData": false` mantiene los datos junto al error, para un fallo parcial: el cuerpo de la respuesta,
  analizado como JSON, pasa a ser el valor de `data`. Escribe ese cuerpo como el contenido de `data`
  (`{"products": [...]}`), no como un documento completo, o la respuesta tendrá `data` dentro de `data`.
- `succeedFirst` y `failRequestCount` limitan los errores a una ventana de peticiones, para un fallo que se recupera.

El mismo perfil sobre un servicio reenviado, todos los demás campos de caos y el orden en que se aplican los fallos están
en [Pruebas de caos](chaos-testing.md#devolver-errores-de-graphql).

## Simular una suscripción

Los clientes GraphQL reciben los eventos de suscripción sobre un WebSocket, con el protocolo `graphql-transport-ws` o su
forma más antigua, `graphql-ws`. Una expectativa con una acción `httpWebSocketResponse` lleva al cliente por ese
protocolo:

```mermaid
sequenceDiagram
    accTitle: Una suscripción GraphQL servida por mock-server
    participant C as Cliente
    participant M as mock-server
    C->>M: GET /graphql, Upgrade: websocket, graphql-transport-ws
    M-->>C: 101 Switching Protocols
    C->>M: connection_init
    M-->>C: connection_ack
    C->>M: subscribe, id 1, subscription { orderStatusChanged ... }
    M-->>C: next, id 1, SHIPPED
    M-->>C: next, id 1, DELIVERED (tras 500 ms)
    M-->>C: complete, id 1
```

Esta expectativa transmite dos cambios de estado del pedido 7 a cualquier cliente que se suscriba a
`orderStatusChanged`:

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

Un cliente que se suscribe con
`subscription OrderUpdates($orderId: ID!) { orderStatusChanged(orderId: $orderId) { id status } }` ve estas tramas
(enviadas por el cliente y luego recibidas):

```text
> {"type": "connection_init"}
< {"type":"connection_ack"}
> {"id": "1", "type": "subscribe", "payload": {"query": "subscription OrderUpdates...", "variables": {"orderId": "order-7"}}}
< {"id":"1","type":"next","payload":{"data":{"orderStatusChanged":{"id":"order-7","status":"SHIPPED"}}}}
< {"id":"1","type":"next","payload":{"data":{"orderStatusChanged":{"id":"order-7","status":"DELIVERED"}}}}
< {"id":"1","type":"complete"}
```

Lo que hace el servidor en esa conexión:

- El `text` de cada mensaje se convierte en el `data` de un evento `next`, tras el `delay` del mensaje; después del último
  envía `complete`. Un `complete` del cliente para la suscripción detiene los eventos que faltan.
- El `graphqlSubscriptionFilter` compara la consulta del mensaje `subscribe` como `AST_SUBSET`, salvo que nombre otro
  `selectionSetMatchType`. Una suscripción con la que no coincide recibe un `error`:
  `{"id":"1","type":"error","payload":[{"message":"No matching subscription expectation found for query: …"}]}`.
- `ping` recibe `pong`. Un `subscribe` antes de `connection_init`, o con un `id` ya en uso, cierra la conexión.
- Con `"subprotocol": "graphql-ws"` el servidor habla el protocolo antiguo: un mensaje `start` suscribe, los eventos son
  mensajes `data` en lugar de `next`, y el `payload` de un error es un objeto en lugar de un array. El `subprotocol` nombra
  un protocolo, cualquiera de los dos.

Sin un `graphqlSubscriptionFilter`, la expectativa es un WebSocket guionizado sin más: el servidor envía los mensajes tal
cual y cierra. Eso, los comparadores de tramas, las tramas binarias y el resto de `httpWebSocketResponse` están en
[Acciones de respuesta](response-actions.md).

## Cómo se construyen los datos a partir de un esquema

Una respuesta se construye a partir de un esquema cuando la expectativa coincidente no tiene cuerpo de respuesta y su
comparador de cuerpo GraphQL tiene un `schema`, como las expectativas de
[Simular una API a partir de su esquema](#simular-una-api-a-partir-de-su-esquema). Puedes adjuntar un esquema a una
expectativa propia del mismo modo: establece `schema` con el SDL o el JSON de introspección y deja `httpResponse` sin
cuerpo.

El servidor lee la operación del cuerpo de la petición (su `query` y su `operationName` cuando el documento contiene varias
operaciones), elige el tipo raíz para la clase de la operación y recorre la selección:

| Tipo del campo seleccionado | Valor |
| --- | --- |
| `String` | `"string"` |
| `Int` | `0` |
| `Float` | `0.0` |
| `Boolean` | `true` |
| `ID` | `"1"` |
| Un enum | su primer valor |
| Una lista | un array de un elemento |
| Un objeto o interfaz | un objeto con los campos seleccionados dentro de él |
| Un tipo no nulo (`String!`) | el valor del tipo interior |
| Un escalar personalizado | por su nombre: `…DateTime…` o `…Timestamp…` `"2020-01-01T00:00:00Z"`, `…Date…` `"2020-01-01"`, `…Time…` `"00:00:00"`, `…Json…` `{}`, `…Long…`, `…BigInt…` o `…Int…` `0`, `…Decimal…`, `…Float…` o `…Double…` `0.0`, `…Bool…` `true`, y si no `"string"` |
| `__typename` | el nombre del tipo en el que se selecciona |
| Un campo que el tipo no define, o una unión | `null` |

Los alias dan nombre a las claves, y los fragmentos, en línea o con nombre, se fusionan en la selección en la que aparecen.
Las selecciones anidadas a más de 25 niveles se dejan vacías. La respuesta es `200` con `Content-Type: application/json`.

Cuando el cuerpo no es una consulta que el servidor pueda analizar, la expectativa sigue respondiendo `200`, con un cuerpo
vacío, y el servidor registra una advertencia que empieza por
`unable to synthesize GraphQL response from registered schema`.

## Referencia

### `PUT /mockserver/graphql`

| Parte | Significado |
| --- | --- |
| Cuerpo | El esquema: SDL o un resultado de introspección (un cuerpo que empieza por `{`, con o sin la envoltura `data`) |
| Parámetro de consulta `path` | La ruta con la que coinciden las expectativas creadas; `/graphql` cuando falta o está en blanco |
| `201 Created` | Un array JSON de las expectativas creadas |
| `400 Bad Request` | El esquema está vacío, no se analiza, se refiere a un tipo sin definir o no tiene tipo de consulta; el motivo como texto |

Cada expectativa creada coincide con `POST` en la ruta con un comparador de cuerpo GraphQL `{ "query": "<kind> { }",
"selectionSetMatchType": "AST_SUBSET", "schema": <the schema as sent> }`, una para `query` y una más para `mutation` y
`subscription` cuando el esquema las define, y tiene un `httpResponse` vacío. Son expectativas ordinarias: recupéralas,
bórralas y verifícalas como cualquier otra ([Borrado y restablecimiento](clearing-and-resetting.md)).

### Comparador de cuerpo GraphQL

| Miembro | Significado |
| --- | --- |
| `type` | `"GRAPHQL"` |
| `query` | La operación con la que comparar. Obligatorio: un comparador sin él no coincide con nada |
| `selectionSetMatchType` | `NORMALISED_STRING` (por defecto): el texto normalizado debe ser igual. `AST_SUBSET`: mismo tipo y nombre, y los campos de nivel superior de la petición incluyen estos. `AST_EXACT`: mismo tipo y nombre, los mismos campos de nivel superior |
| `operationName` | En el modo por defecto, el `operationName` de la petición debe ser igual a él o coincidir con él como expresión regular |
| `variablesSchema` | En el modo por defecto, un JSON Schema (como cadena) que las `variables` de la petición deben cumplir |
| `schema` | SDL o JSON de introspección con el que construir la respuesta cuando esta no tiene cuerpo |
| `not` | `true` invierte la comparación |

En el modo por defecto el cuerpo de la petición debe ser un objeto JSON con un miembro `query`; en los modos AST también
puede ser la consulta suelta.

### Campos de suscripción de `httpWebSocketResponse`

| Miembro | Significado |
| --- | --- |
| `subprotocol` | `graphql-transport-ws`, o `graphql-ws` para el protocolo antiguo |
| `graphqlSubscriptionFilter` | Las suscripciones que se sirven: un comparador de cuerpo GraphQL (`query`, `selectionSetMatchType`, por defecto `AST_SUBSET`, y `fields`, una lista de nombres de campos de nivel superior que se usan en lugar de los de la consulta) |
| `messages` | Los eventos, en orden: cada `text` (JSON) se convierte en el `data` de un evento `next`, tras su `delay` opcional |

### Campos de caos para GraphQL

| Campo | Por defecto | Significado |
| --- | --- | --- |
| `graphqlErrors` | `false` | Responder `200` con `{"data": null, "errors": [...]}` y `Content-Type: application/json` |
| `graphqlErrorMessage` | `simulated GraphQL error` | `errors[0].message` |
| `graphqlErrorCode` | ninguno | `errors[0].extensions.code`; sin él no hay `extensions` |
| `graphqlNullifyData` | `true` | `false` pone el cuerpo de la respuesta, analizado como JSON, en `data` (`null` si no se analiza) |

## Adónde ir después

| Para | Lee |
| --- | --- |
| comprobar que tu código envió una consulta, y cuántas veces | [Verificación](verification.md) |
| inyectar también latencia, errores o conexiones cortadas | [Pruebas de caos](chaos-testing.md) |
| simular los servicios REST o gRPC junto a la API GraphQL | [OpenAPI y WSDL](openapi.md), [gRPC](grpc.md) |
| simular brokers de mensajes a partir de un documento AsyncAPI | [AsyncAPI](asyncapi.md) |
| ver las expectativas que creó el esquema | [Panel](dashboard.md) |
