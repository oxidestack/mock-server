# Respuestas

<!-- languages:begin -->
[English](../../../guide/response-actions.md) · [Русский](../../ru/guide/response-actions.md) · [中文](../../zh/guide/response-actions.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/response-actions.md: 2dbe440b9568 -->

Una acción de respuesta, `httpResponse`, responde a una petición que ha casado con una respuesta que tú describes: su estado,
cabeceras, cookies y cuerpo, cuánto tarda y cómo se comporta la conexión mientras se envía. Esta página trata cada uno de
esos aspectos y luego las acciones que responden como un tipo concreto de servicio: un proveedor de LLM, un servidor
WebSocket, un servidor GraphQL y un recurso REST.

Los ejemplos simulan el servicio de inventario de [Primeros pasos](../../../guide/getting-started.md): `GET /inventory/42` devuelve el nivel
de stock del artículo 42.

## Describir la respuesta

Todos los campos son opcionales: un `httpResponse` vacío responde `200 OK` sin cuerpo.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Cache-Control", "max-age=60")
            .withCookie("warehouse", "LON")
            .withBody(json("{\"sku\": \"42\", \"inStock\": 3}"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ method: 'GET', path: '/inventory/42' })
  .respond({
    statusCode: 200,
    headers: { 'Cache-Control': ['max-age=60'] },
    cookies: { warehouse: 'LON' },
    body: { type: 'JSON', json: { sku: '42', inStock: 3 } },
  });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, Body

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(
        status_code=200,
        headers={"Cache-Control": ["max-age=60"]},
        cookies={"warehouse": "LON"},
        body=Body.json({"sku": "42", "inStock": 3}),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Cache-Control": ["max-age=60"] },
    "cookies": { "warehouse": "LON" },
    "body": { "type": "JSON", "json": { "sku": "42", "inStock": 3 } }
  }
}'
```

<!-- /tabs -->

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Cache-Control: max-age=60
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 35
set-cookie: warehouse=LON

{
  "sku" : "42",
  "inStock" : 3
}
```

Una cookie se convierte en una cabecera `Set-Cookie`. Un cuerpo JSON recibe el `Content-Type`
`application/json; charset=utf-8` salvo que establezcas uno; una cabecera que establezcas siempre gana. El servidor añade
`content-length` y `connection` salvo que [se indique otra cosa](#dar-forma-a-la-conexión).

### Estado y frase de motivo

`statusCode` es un número entero de `100` a `999`; `reasonPhrase` sustituye la frase estándar de la línea de estado (solo
HTTP/1.1, pues HTTP/2 no la tiene):

```json expectation
{
  "httpRequest": { "path": "/inventory/42/reserve" },
  "httpResponse": { "statusCode": 409, "reasonPhrase": "Already Reserved" }
}
```

### Cuerpos

Un `body` es uno de estos:

| Cuerpo | JSON | Se envía como |
| --- | --- | --- |
| Texto | `"body": "3 in stock"`, o `{ "type": "STRING", "string": "...", "contentType": "text/plain; charset=utf-8" }` | el texto, en el juego de caracteres de `contentType` |
| JSON | `{ "type": "JSON", "json": {...} }`, o un objeto JSON sin `type` | el JSON, con un tipo de contenido JSON |
| XML | `{ "type": "XML", "xml": "<stock>3</stock>" }` | el XML |
| Binario | `{ "type": "BINARY", "base64Bytes": "iVBORw0KGgo=" }` | los bytes decodificados |
| Un archivo | `{ "type": "FILE", "filePath": "/fixtures/item-42.json", "contentType": "application/json" }` | el contenido del archivo, leído en cada petición |

El texto en otro juego de caracteres se envía en él cuando lo nombra la cabecera `Content-Type` o el `contentType` del
cuerpo, así que `"contentType": "text/plain; charset=utf-16"` envía UTF-16. Los mismos bytes pueden darse también como cuerpo
`BINARY`.

### Servir un archivo

Un cuerpo `FILE` lee el archivo del disco del servidor (una ruta absoluta, o relativa al directorio de trabajo del servidor)
cada vez que responde, de modo que los fixtures grandes quedan fuera de la expectativa y un archivo editado se sirve de
inmediato. El archivo se envía tal cual, byte a byte; si el cuerpo tiene un motor de plantillas, se procesa antes como
[plantilla de respuesta](../../../guide/response-templates.md), y la propia ruta puede ser una plantilla, de modo que la petición elige el
archivo. Un archivo que no puede leerse recibe `500` y el mensaje `Error reading file for response body`. El mismo cuerpo
funciona en la respuesta de un callback y en el `responseOverride` de una respuesta reenviada.

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": { "type": "FILE", "filePath": "/fixtures/item-42.json", "contentType": "application/json" }
  }
}
```

El servidor también mantiene un almacén de archivos en memoria (`PUT /mockserver/files/store` y sus hermanos), que las
pruebas y las plantillas leen por nombre; un cuerpo `FILE` lee el disco, no ese almacén
([Almacenamiento de archivos](../../../guide/file-storage.md)).

### Trailers

Los `trailers` son cabeceras que se envían después del cuerpo, escritas como `headers`. Por HTTP/2 y HTTP/3 son una trama
HEADERS final; por HTTP/1.1 la respuesta se envía en fragmentos (chunked), con una cabecera `Trailer` que los nombra. Algunos
clientes leen los trailers solo cuando envían `TE: trailers`.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/export" },
  "httpResponse": { "body": "sku,inStock\n42,3\n", "trailers": { "X-Checksum": ["9f2c"] } }
}'
curl -i http://localhost:1080/inventory/export
```

```text
HTTP/1.1 200 OK
connection: keep-alive
transfer-encoding: chunked
trailer: X-Checksum

sku,inStock
42,3
X-Checksum: 9f2c
```

## Ralentizarla

Un `delay` retiene la respuesta. Un retardo fijo tiene un `timeUnit` (de `NANOSECONDS` a `DAYS`) y un `value`:

<!-- tabs -->

**Java**

```java
import java.util.concurrent.TimeUnit;

mockServer
    .when(request().withPath("/inventory/42"))
    .respond(
        response()
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
            .withDelay(TimeUnit.MILLISECONDS, 800)
    );
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .respond({
    body: '{"sku": "42", "inStock": 3}',
    delay: { timeUnit: 'MILLISECONDS', value: 800 },
  });
```

**Python**

```python
from mockserver import Delay

mock_server.when(HttpRequest(path="/inventory/42")).respond(
    HttpResponse(
        body='{"sku": "42", "inStock": 3}',
        delay=Delay(time_unit="MILLISECONDS", value=800),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "value": 800 }
  }
}'
```

<!-- /tabs -->

Úsalo para probar los tiempos de espera del código bajo prueba: un cliente que se rinde a los medio segundo nunca ve esta
respuesta.

```bash
time curl -s http://localhost:1080/inventory/42
```

### Retardos aleatorios

Una `distribution` en lugar de `value` saca un retardo nuevo para cada respuesta, para una latencia que varía como la de una
red real. La muestra nunca es inferior a 0 ni superior a 24 horas.

| `type` | Campos | Forma |
| --- | --- | --- |
| `UNIFORM` | `min`, `max` | cualquier valor entre los dos, con igual probabilidad |
| `LOG_NORMAL` | `median`, `p99` | la mayoría cerca de la mediana, con una larga cola de lentas hasta aproximadamente el percentil 99; lo más parecido a la latencia real de una API |
| `GAUSSIAN` | `mean`, `stdDev` | una campana alrededor de la media |

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "distribution": { "type": "LOG_NORMAL", "median": 120, "p99": 900 } }
  }
}
```

En Java, `Delay.uniform(unit, min, max)`, `Delay.logNormal(unit, median, p99)` y `Delay.gaussian(unit, mean,
stdDev)`. Toda acción con un retardo admite una distribución: también los reenvíos, los errores, las plantillas y los
callbacks.

### Un retardo que depende de la petición

Un retardo con `templateType` (`VELOCITY` o `MUSTACHE`) y `template` procesa la plantilla con la petición, como se procesa una
[plantilla de respuesta](../../../guide/response-templates.md), y espera ese número de milisegundos. Un resultado en blanco o que no es un
número entero, o una plantilla que falla, vuelve al `value` y `timeUnit` del retardo (cero si faltan), de modo que la
respuesta nunca se pierde. Este espera 10 ms por carácter del cuerpo de la petición:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/import" },
  "httpResponse": {
    "statusCode": 202,
    "delay": { "templateType": "VELOCITY", "template": "#set($d = $request.body.length() * 10)$d" }
  }
}
```

## Fallar unas veces y luego recuperarse

`recoverAfter` hace que una respuesta falle en sus primeras `failTimes` coincidencias y responda con normalidad después, para
probar que el código bajo prueba reintenta. Las respuestas que fallan son `503 Service Unavailable` salvo que `failResponse`
describa otra. Los fallos no consumen el `times` de la expectativa.

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "recoverAfter": { "failTimes": 2 }
  }
}'
```

```bash status=503,503,200
curl -i http://localhost:1080/inventory/42 [x3]
```

Con `idempotencyHeader`, cada valor de esa cabecera de petición tiene sus propios fallos: una reserva reintentada con el mismo
`Idempotency-Key` falla y luego tiene éxito, y la siguiente reserva, con una clave nueva, vuelve a fallar. Una petición sin la
cabecera comparte el recuento propio de la expectativa.

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
  "httpResponse": {
    "statusCode": 201,
    "recoverAfter": {
      "failTimes": 1,
      "failResponse": { "statusCode": 429, "headers": { "Retry-After": ["1"] } },
      "idempotencyHeader": "Idempotency-Key"
    }
  }
}
```

`recoverAfter` pertenece a las respuestas. Un servicio reenviado que falla y se recupera es un perfil de caos sobre el reenvío
([Pruebas de caos](chaos-testing.md)); una secuencia fija de respuestas distintas es `httpResponses`
([Escenarios con estado](../../../guide/stateful-scenarios.md)), o varias expectativas con `times`
([Crear expectativas](creating-expectations.md)).

## Dar forma a la conexión

`connectionOptions` cambia cómo viaja la respuesta, para probar un cliente contra un servidor que rompe las reglas:

| Campo | Efecto |
| --- | --- |
| `suppressContentLengthHeader` | sin cabecera `Content-Length` |
| `contentLengthHeaderOverride` | este `Content-Length`, sea cual sea la longitud del cuerpo |
| `suppressConnectionHeader` | sin cabecera `Connection` |
| `keepAliveOverride` | `true` o `false`: la cabecera `Connection` dice `keep-alive` o `close` |
| `closeSocket` | cierra la conexión después de la respuesta |
| `closeSocketDelay` | un retardo antes de ese cierre |
| `chunkSize` | envía el cuerpo en fragmentos de esta cantidad de bytes (a goteo) |
| `chunkDelay` | un retardo entre fragmentos |

Esto envía el nivel de stock de cinco en cinco bytes, con una quinta parte de segundo entre ellos, y cierra la conexión
después:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/slow" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "connectionOptions": {
      "chunkSize": 5,
      "chunkDelay": { "timeUnit": "MILLISECONDS", "value": 200 },
      "closeSocket": true
    }
  }
}'
time curl -s http://localhost:1080/inventory/slow
```

Un `Content-Length` mayor que el cuerpo (`contentLengthHeaderOverride`) deja al cliente esperando bytes que nunca llegan,
hasta que la conexión se cierra. Para enviar algo que no es una respuesta en absoluto, o para restablecer la conexión, usa una
[acción de error](../../../guide/error-actions.md).

## Construir la respuesta a partir de la petición

Un `httpResponseTemplate` en lugar de `httpResponse` construye la respuesta con una plantilla Velocity o Mustache que lee la
petición: devolver un id de la ruta, copiar una cabecera, calcular un cuerpo.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/[0-9]+" },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ \"statusCode\": 200, \"body\": \"stock for {{ request.path }}\" }"
  }
}'
curl -s http://localhost:1080/inventory/7
```

```text
stock for /inventory/7
```

[Plantillas de respuesta](../../../guide/response-templates.md) trata los lenguajes de plantilla, el modelo de petición que leen y los
ayudantes que ofrecen. La respuesta de una plantilla obedece las mismas reglas que una literal; una plantilla que falla, o que
genera un estado fuera de `100` a `999`, responde `500` con el motivo (`templateFailureAsServerError`, por defecto `true`; con
`false`, la petición recibe `404` como si nada hubiera casado). Las plantillas `JAVASCRIPT` necesitan un motor de
JavaScript, que este servidor no tiene: toda petición con la que case una expectativa así recibe `500`,
`JAVASCRIPT response template failed: JavaScript response templates require the GraalJS engine, which is not on the
classpath. …`.

## Responder como un proveedor de LLM

Un `httpLlmResponse` responde como lo hace una API de LLM, a partir de una descripción de lo que dice el modelo: su texto,
llamadas a herramientas, uso y motivo de parada. El servidor escribe el formato propio del proveedor: `ANTHROPIC`, `OPENAI`
(Chat Completions), `OPENAI_RESPONSES`, `GEMINI`, `BEDROCK`, `AZURE_OPENAI` u `OLLAMA`. Un proveedor desconocido se rechaza
con `400` y la lista de proveedores.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/v1/messages" },
  "httpLlmResponse": {
    "provider": "ANTHROPIC",
    "model": "claude-sonnet-4",
    "completion": {
      "text": "Item 42 has 3 in stock.",
      "stopReason": "end_turn",
      "usage": { "inputTokens": 42, "outputTokens": 9 }
    }
  }
}'
curl -s -X POST http://localhost:1080/v1/messages -H 'Content-Type: application/json' -d '{}'
```

La misma acción transmite en streaming (`"streaming": true`, con `streamingPhysics` para el tiempo hasta el primer token, los
tokens por segundo y la variación), como server-sent events, como NDJSON para Ollama y como tramas AWS event-stream para
Bedrock, según el proveedor y, para Bedrock, la ruta. También responde embeddings que dependen solo de la entrada
(`"embedding": { "dimensions": 1536, "deterministicFromInput": true }`), comprueba la salida estructurada contra un esquema
(`outputSchema`; con `enforceOutputSchema`, una respuesta que lo incumple se convierte en un `502`) e inyecta errores del
proveedor y cuotas de límite de frecuencia (`chaos`). [Simulación de respuestas de LLM](llm-response-mocking.md) tiene todos
los campos, y la sección «Guionizar una conversación» de la misma página trata las conversaciones de varios turnos.

## Abrir un WebSocket

Un `httpWebSocketResponse` acepta la actualización de la petición a WebSocket y ejecuta una sesión sobre ella:

- `messages`: se envían al cliente en cuanto termina la actualización, cada uno con un `text` y un `delay` opcional;
- `matchers`: para cada trama que envía el cliente, la primera entrada cuyo `frameType` (`TEXT`, `BINARY`, `PING`, `PONG`,
  `ANY`) y `textMatcher` (texto que la trama contiene o al que es igual) casan envía sus propias `responses`. Las tramas con
  las que no casa ninguna entrada se ignoran.

Con ambos, los messages van primero y luego el servidor responde a las tramas. Este canal de stock saluda al cliente, responde
a `ping` y envía dos actualizaciones cuando el cliente se suscribe:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/ws/stock" },
  "httpWebSocketResponse": {
    "messages": [{ "text": "{\"type\": \"connected\"}" }],
    "matchers": [
      { "frameType": "TEXT", "textMatcher": "ping", "responses": [{ "text": "{\"type\": \"pong\"}" }] },
      {
        "frameType": "TEXT",
        "textMatcher": "subscribe",
        "responses": [
          { "text": "{\"sku\": \"42\", \"inStock\": 3}" },
          { "text": "{\"sku\": \"42\", \"inStock\": 2}", "delay": { "timeUnit": "SECONDS", "value": 1 } }
        ]
      }
    ],
    "closeConnection": false
  }
}
```

El compositor del panel construye la misma acción (**WebSocket response**, con su panel **Bidirectional frame matchers**).

### Suscripciones GraphQL

Con `subprotocol` establecido en `graphql-transport-ws` (también se acepta el heredado `graphql-ws`, con los mismos mensajes),
la sesión habla el protocolo GraphQL sobre WebSocket. El cliente envía `connection_init` y recibe `connection_ack`; envía
`subscribe` con una consulta, que el servidor compara con `graphqlSubscriptionFilter` (un
[matcher GraphQL](body-matchers.md), `selectionSetMatchType` incluido). Una coincidencia recibe cada uno de los `messages`
como un mensaje `next`, su `text` como `data`, y luego `complete`; una consulta que no casa recibe `error`. El cliente puede
hacer `complete` de una suscripción antes de tiempo, y `ping` recibe `pong`.

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/graphql" },
  "httpWebSocketResponse": {
    "subprotocol": "graphql-transport-ws",
    "graphqlSubscriptionFilter": {
      "query": "subscription { stockChanged(sku: \"42\") { inStock } }",
      "selectionSetMatchType": "AST_SUBSET"
    },
    "messages": [
      { "text": "{\"stockChanged\": {\"inStock\": 3}}" },
      { "text": "{\"stockChanged\": {\"inStock\": 2}}", "delay": { "timeUnit": "MILLISECONDS", "value": 500 } }
    ]
  }
}
```

```text
→ {"type": "connection_init"}
← {"type": "connection_ack"}
→ {"id": "1", "type": "subscribe", "payload": {"query": "subscription { stockChanged(sku: \"42\") { inStock } }"}}
← {"id": "1", "type": "next", "payload": {"data": {"stockChanged": {"inStock": 3}}}}
← {"id": "1", "type": "next", "payload": {"data": {"stockChanged": {"inStock": 2}}}}
← {"id": "1", "type": "complete"}
```

## Construir una respuesta GraphQL a partir de un esquema

Un [matcher de cuerpo GraphQL](body-matchers.md) con un `schema` (texto SDL o un resultado de introspección) y un
`httpResponse` vacío permiten que el servidor construya la respuesta: un `{"data": ...}` con exactamente los campos que
selecciona la consulta, tipados como dice el esquema. Los escalares reciben marcadores fijos (`ID` un número como texto, `Int`
`0`, `String` `"string"`, y valores para `Float`, `Boolean`, `DateTime` y `JSON`), un enum su primer valor, una lista un
elemento; se respetan los alias, `__typename`, los fragmentos en línea y las expansiones de fragmentos.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": {
      "type": "GRAPHQL",
      "query": "{ item { sku inStock } }",
      "schema": "type Query { item: Item } type Item { sku: ID inStock: Int name: String }"
    }
  },
  "httpResponse": {}
}'
curl -s -X POST http://localhost:1080/graphql -H 'Content-Type: application/json' -d '{"query": "{ item { sku inStock } }"}'
```

```text
{"data":{"item":{"sku":"1","inStock":0}}}
```

## Servir un recurso REST: simulación CRUD

`PUT /mockserver/crud` configura de una vez un recurso entero, guardado en memoria, en lugar de una expectativa por método.
Dado un `basePath`, el servidor responde en cinco endpoints:

| Petición | Hace | Responde |
| --- | --- | --- |
| `GET /api/items` | lista los elementos | `200` |
| `POST /api/items` | añade un elemento y le da un id | `201` |
| `GET /api/items/{id}` | devuelve un elemento | `200` |
| `PUT /api/items/{id}` | sustituye un elemento | `200` |
| `DELETE /api/items/{id}` | elimina un elemento | `204` |

`idField` nombra el campo id (por defecto `id`), `idStrategy` hace que los ids sean `AUTO_INCREMENT` (1, 2, 3, el valor por
defecto) o `UUID`, e `initialData` es una lista de elementos con los que empezar:

```bash status=201,201,200
curl -i -X PUT http://localhost:1080/mockserver/crud -d '{
  "basePath": "/api/items",
  "initialData": [{ "id": 1, "sku": "42", "inStock": 3 }]
}'
curl -i -X POST http://localhost:1080/api/items -H 'Content-Type: application/json' -d '{"sku": "7", "inStock": 0}'
curl -i http://localhost:1080/api/items/2
```

Varios recursos pueden funcionar a la vez, cada uno con su propio `basePath`. Son independientes de las expectativas, y un
[restablecimiento](clearing-and-resetting.md) los elimina. [Almacén de datos CRUD](crud-data-store.md) los trata por
completo.

## Referencia

Los campos de `httpResponse`:

| Campo | Qué contiene | Por defecto |
| --- | --- | --- |
| `statusCode` | `100` a `999` | `200` |
| `reasonPhrase` | la frase de la línea de estado | la estándar |
| `headers` | nombre a lista de valores | ninguno |
| `cookies` | nombre a valor, enviado como `Set-Cookie` | ninguna |
| `body` | [un cuerpo](#cuerpos) | ninguno |
| `trailers` | nombre a lista de valores, enviados después del cuerpo | ninguno |
| `delay` | `timeUnit` y `value`, una `distribution` o una `template` | ninguno |
| `connectionOptions` | [cómo se comporta la conexión](#dar-forma-a-la-conexión) | ninguna |
| `recoverAfter` | `failTimes`, `failResponse`, `idempotencyHeader` | ninguno |

Las demás acciones de esta página: `httpResponseTemplate` ([Plantillas de respuesta](../../../guide/response-templates.md)),
`httpLlmResponse` ([Simulación de respuestas de LLM](llm-response-mocking.md)), `httpWebSocketResponse` (`messages`,
`matchers`, `subprotocol`, `graphqlSubscriptionFilter`, `closeConnection`) y el recurso CRUD en `PUT /mockserver/crud`.
