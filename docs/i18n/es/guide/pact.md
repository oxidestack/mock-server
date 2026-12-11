# Pact

<!-- languages:begin -->
[English](../../../guide/pact.md) · [Русский](../../ru/guide/pact.md) · [中文](../../zh/guide/pact.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/pact.md: 9f1616836b41 -->

Los contratos [Pact](https://docs.pact.io/) registran lo que un consumidor espera de un proveedor, una interacción por
petición. mock-server escribe un contrato así a partir de las expectativas que sus pruebas de consumidor ya usan,
comprueba sus expectativas contra un contrato que escribió otra persona y convierte un contrato en expectativas, de modo
que el contrato de un proveedor puede sustituir al propio proveedor. Las tres operaciones usan la especificación Pact
3.0.0.

Los ejemplos siguen a una tienda en línea (el consumidor) que lee pedidos de un servicio de pedidos (el proveedor):

```mermaid
flowchart TD
    accTitle: Contratos Pact alrededor de mock-server
    accDescr: Las pruebas del consumidor se ejecutan contra expectativas, que se exportan como contrato y se publican en un broker; del lado del proveedor el contrato se verifica contra expectativas o se importa como stub.
    E["Expectativas para GET /orders/7"] --> T["Las pruebas de la tienda pasan contra mock-server"]
    T --> X["PUT /mockserver/pact: exportar el contrato"]
    X --> B["Pact Broker"]
    B --> V["PUT /mockserver/pact/verify: ¿cumplen estas expectativas el contrato?"]
    B --> I["PUT /mockserver/pact/import: simular el servicio de pedidos a partir de él"]
```

## Exportar un contrato desde sus mocks

Dé a cada expectativa un `id` que se lea bien como nombre de una interacción; la exportación lo usa como `description`
de la interacción:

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

Ejecute las pruebas de la tienda contra el servidor como de costumbre. Cuando pasen, exporte el contrato, nombrando al
consumidor y al proveedor:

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

Publique ese JSON en su Pact Broker o PactFlow, y el equipo de pedidos verifica su servicio contra él. Sin `consumer` ni
`provider`, los nombres son `consumer` y `provider`. Las expectativas grabadas a través del proxy del servidor
([Grabar y reproducir](../../../guide/record-and-replay.md)) son expectativas como cualquier otra, así que un contrato puede partir de
tráfico real.

### Qué incluye la exportación

La exportación contiene una interacción por cada expectativa activa que responde con una respuesta (`httpResponse`, o la
primera de `httpResponses`) y coincide con una petición HTTP:

- **Se dejan fuera:** las expectativas que reenvían, hacen callback, renderizan una plantilla o devuelven un error; las
  que coinciden con una operación OpenAPI; y aquellas cuyo método o ruta está negado (`!DELETE`), que no tiene forma
  positiva en Pact.
- **Los valores negados de cabeceras o de query** se omiten de su interacción; el resto se exporta.
- **La descripción** es el `id` de la expectativa, salvo que sea un UUID generado; entonces es el método y la ruta,
  `GET /orders/[0-9]+`.
- **Los cuerpos JSON** se escriben como JSON, no como cadenas.
- **Valores que son patrones.** Cada valor se escribe tal como se dio. Uno que contiene un carácter de expresión regular
  (`.`, `*`, `[`, `\` y similares) recibe además una regla `regex` en los `matchingRules` de la interacción, y un valor
  de esquema JSON una regla `type` (`integer`, `number` o `boolean` donde el esquema lo diga). Un matcher de ruta
  `/orders/[0-9]+` queda así:

  ```json
  { "request": { "path": { "matchers": [ { "match": "regex", "regex": "/orders/[0-9]+" } ] } } }
  ```

- **Estados del proveedor.** Una expectativa condicionada al escenario `pact-provider-state` lleva ese estado como
  `providerStates` de su interacción ([Estados del proveedor](#estados-del-proveedor)).

## Comprobar sus mocks contra un contrato

Antes de que el equipo de pedidos publique un cambio, puede preguntar si las expectativas en las que se apoyan las
pruebas de la tienda siguen cumpliendo su contrato. Envíe el contrato a `PUT /mockserver/pact/verify`:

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

Para cada interacción, el servidor construye la petición que describe (método, ruta, query, cabeceras, cuerpo), busca la
primera expectativa activa que coincide con ella, como para una petición real, y compara la respuesta de esa expectativa
con la de la interacción:

- el estado debe ser igual;
- cada cabecera de la interacción debe estar en la respuesta; puede haber otras también;
- los cuerpos que ambos se interpretan como JSON se comparan como JSON, así que el orden de las claves y los espacios no
  importan; los demás como texto.

La respuesta es `202 Accepted` cuando se cumplen todas las interacciones, y `406 Not Acceptable` con el motivo de cada
una que no. Un contrato del que los mocks se han desviado:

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

Un estado distinto se lee `status code mismatch: expected 201 but was 200`. Solo se pueden verificar las expectativas
que responden con una respuesta; una con una secuencia de respuestas se compara por su primera respuesta. Una
verificación fallida es una respuesta, no un error: los clientes devuelven el informe en lugar de lanzar una excepción.
Un cuerpo que no es JSON, o un contrato sin interacciones, se rechaza con `400`:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{ "id": "list orders" }'
-->

```bash status=400
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{ "interactions": [] }'
```

```text
{"error":"Pact contract must contain at least one interaction"}
```

## Simular un proveedor a partir de su contrato

Al revés, un contrato que publicó el equipo de pedidos se convierte en un stub de su servicio: envíelo a
`PUT /mockserver/pact/import`, y el servidor crea una expectativa por interacción y responde `201` con ellas.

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

La regla de la primera interacción convierte su ruta en un patrón, así que se responde a cualquier número de pedido:

```bash
curl -s http://localhost:1080/orders/123
```

```text
{"id":7,"status":"shipped"}
```

El mismo contrato se puede enviar a `PUT /mockserver/import`, con `?format=pact` o sin él: un cuerpo con un array
`interactions` de nivel superior se toma por un contrato Pact ([Importar expectativas](importing-expectations.md)).

### Cómo se convierten las interacciones en expectativas

El `request` de cada interacción (método, ruta, query, cabeceras, cuerpo) pasa a ser el matcher de petición, y su
`response` (estado, cabeceras, cuerpo) la respuesta. Un cuerpo de petición JSON coincide como JSON: el orden de las
claves y los espacios no importan. El `id` de la expectativa es el `description` de la interacción, o `pact-0`, `pact-1`
y así sucesivamente por posición cuando no lo tiene, de modo que importar de nuevo un contrato actualiza sus expectativas
en el sitio.

Las reglas de `matchingRules.request` de la interacción sustituyen sus valores de ejemplo, para la ruta, un parámetro de
query o una cabecera:

| Regla de Pact | El valor pasa a ser |
| --- | --- |
| `regex` | el patrón de la regla |
| `include` | un patrón que contiene el valor: `include` de `ul` es `.*\Qul\E.*` |
| `type`, `number`, `integer`, `decimal`, `boolean` | `.+`, cualquier valor que no esté vacío |
| cualquier otra regla, o ninguna | el propio valor de ejemplo |

### Estados del proveedor

El estado del proveedor de una interacción (`providerStates` en Pact 3, `providerState` en Pact 2) se conserva: su
expectativa solo responde mientras el escenario `pact-provider-state` está en ese estado. Hasta entonces,
`GET /orders/8/invoice` no coincide con nada:

```bash status=404
curl -s http://localhost:1080/orders/8/invoice
```

Ponga el proveedor en ese estado, como haría la preparación de una prueba de proveedor, y la interacción responde:

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/pact-provider-state -d '{ "state": "order 8 is not invoiced" }'
```

```bash status=404
curl -s http://localhost:1080/orders/8/invoice
```

```text
{"error":"no invoice yet"}
```

Las interacciones sin estado del proveedor siempre responden. Solo cuenta el primer estado del proveedor de una
interacción, ya que un escenario tiene un estado cada vez. La verificación fija el estado de cada interacción antes de
hacerla coincidir, de modo que un contrato con estados del proveedor se verifica de extremo a extremo, y la exportación
vuelve a escribir los estados ([Escenarios con estado](../../../guide/stateful-scenarios.md) tiene más sobre escenarios).

### Secretos en un contrato

La importación oculta lo que parece una credencial, como hacen las importaciones de HAR y Postman: una cabecera
`Authorization` y campos del cuerpo como `password` pasan a ser `***REDACTED***`. La expectativa entonces solo coincide
con ese texto literal, así que para una interacción cuya coincidencia depende de un valor así, importe con
`?redactSensitiveData=false` en `PUT /mockserver/import?format=pact`. [Importar expectativas](importing-expectations.md)
lista todas las opciones.

## Referencia

| Endpoint | Cuerpo | Responde |
| --- | --- | --- |
| `PUT /mockserver/pact?consumer=&provider=` | ninguno | `200` y el contrato de las expectativas activas |
| `PUT /mockserver/pact/verify` | un contrato Pact | `202` cuando se cumplen todas las interacciones, `406` cuando una no, ambos con el informe; `400` para un cuerpo que no es JSON o no tiene interacciones |
| `PUT /mockserver/pact/import` | un contrato Pact | `201` y las expectativas que creó |

Cada cliente las envuelve como `pactExport(consumer, provider)`, `pactVerify(contract)` y `pactImport(contract)`
(`pact_export`, `pact_verify`, `pact_import` en Python y Ruby; `PactExport` y el resto en Go y .NET), tomando el contrato
como cadena JSON. Lo que devuelve `pactVerify` difiere según el lenguaje: el informe como cadena JSON en Java, Python y
Ruby; el informe ya analizado en Node; `(passed, report, err)` en Go; un `PactVerification` con `passed` y `report` en
Rust; un `bool` en .NET y PHP. La [referencia de la API](api.md) lista todos los endpoints.

## Adónde ir después

| Para | Lea |
| --- | --- |
| probar en su lugar contra un contrato OpenAPI | [Pruebas de contrato](contract-testing.md) |
| ver cuándo un servicio real deja de coincidir con sus mocks | [Detección de deriva](../../../guide/drift-detection.md) |
| cargar expectativas desde HAR, Postman y otros archivos | [Importar expectativas](importing-expectations.md) |
