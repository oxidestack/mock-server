# Verificación de peticiones con proxy

<!-- languages:begin -->
[English](../../../guide/proxy-verification.md) · [Русский](../../ru/guide/proxy-verification.md) · [中文](../../zh/guide/proxy-verification.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/proxy-verification.md: 19b751bf6023 -->

Cuando mock-server hace de proxy de las peticiones de tu código, graba ambos lados de cada intercambio: lo que envió tu
código y lo que respondió el servicio real. Por eso una prueba puede comprobar más que sus llamadas: que el servicio
respondió como debía, que una petición llegó de verdad al servicio y no a una expectativa, y que las llamadas se hicieron en
el orden correcto. Esta página verifica el servicio de pedidos de [Primeros pasos con el proxy](proxy.md) mientras funciona
con el servicio de inventario real.

```mermaid
sequenceDiagram
    accTitle: Una prueba verifica las peticiones y respuestas que mock-server grabó mientras actuaba de proxy
    participant T as Tu prueba
    participant C as Servicio de pedidos
    participant M as mock-server
    participant I as Servicio de inventario
    T->>C: hacer un pedido del artículo 42
    C->>M: GET /inventory/42
    M->>I: GET /inventory/42
    I-->>M: 200 OK
    M-->>C: 200 OK
    C->>M: POST /reservations
    M->>I: POST /reservations
    I-->>M: 201 Created
    M-->>C: 201 Created
    T->>M: PUT /mockserver/verify
    M-->>T: 202 Accepted, o 406 con lo que difiere
```

En los ejemplos, el servicio de pedidos ha comprobado el stock del artículo 42 y luego ha reservado uno,
`POST /reservations`, y el servicio de inventario ha respondido `200` y `201 Created`.

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-inventory", "httpRequest": {"method": "GET", "path": "/stand-in/inventory/42"}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-reservations", "httpRequest": {"method": "POST", "path": "/stand-in/reservations"}, "httpResponse": {"statusCode": 201, "reasonPhrase": "Created", "headers": {"Content-Type": ["application/json"]}, "body": "{\"reservation\": \"r-1001\", \"sku\": \"42\"}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-inventory", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-reservations", "httpRequest": {"path": "/reservations"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/reservations", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X POST http://localhost:1080/reservations -H 'Content-Type: application/json' -d '{"sku": "42", "quantity": 1}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"path": "/.*"}'
-->

## Verificar las peticiones que envió tu código

Una petición con proxy se verifica como cualquier otra: un matcher de petición y cuántas veces debió llegar. El servicio de
pedidos debió pedir el artículo 42 exactamente una vez:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    request().withMethod("GET").withPath("/inventory/42"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

`times` admite `atLeast`, `atMost` o ambos; `{ "atMost": 0 }` comprueba que una petición nunca llegó. El matcher puede ser
cualquier cosa por la que una expectativa case, incluidas una operación OpenAPI o el id de una expectativa:
[Verificación](../../../guide/verification.md) recoge todas las formas, y cómo verificar que el servidor no recibió ninguna petición.

## Comprobar que una petición llegó al servicio real

Cuando algunas peticiones están simuladas y el resto pasan por el proxy, una petición coincidente pudo ser respondida por
cualquiera de los dos. Una **disposición** (disposition) cuenta solo un tipo: `FORWARDED`, las peticiones que el servidor
envió a un servicio, o `MOCKED`, las que respondió una expectativa. Esto comprueba que la consulta de stock fue al servicio
de inventario real:

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.Verification.verification;

import org.mockserver.verify.Disposition;

mockServer.verify(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1))
);
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

Los clientes de Node y Python no tienen disposición; envía la petición REST. Sin ella, cuenta toda petición coincidente. Una
disposición se aplica a una verificación por matcher de petición; una verificación por id de expectativa la ignora, y una
con matcher de respuesta, o una que cuente consultas DNS o mensajes binarios, se rechaza con `400`. Cuando falla, el resumen
dice cuántas peticiones coincidentes fueron por el otro camino:

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  1 recorded request matched but was forwarded, not mocked
```

## Verificar lo que respondió el servicio

Añade un matcher de respuesta, `httpResponse`, y la verificación cuenta intercambios grabados en lugar de peticiones: aquellos
cuya respuesta coincide, y cuya petición también coincide cuando das un matcher de petición. Esto comprueba que la consulta de
stock obtuvo un `200` cuyo cuerpo tiene la forma en la que confía el servicio de pedidos, un objeto JSON con `sku` y un
`inStock` entero no negativo:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonSchemaBody.jsonSchema;

mockServer.verify(
    request().withMethod("GET").withPath("/inventory/42"),
    response()
        .withStatusCode(200)
        .withBodyMatching(jsonSchema(
            "{\"type\": \"object\", \"required\": [\"sku\", \"inStock\"],"
                + " \"properties\": {\"inStock\": {\"type\": \"integer\", \"minimum\": 0}}}"
        )),
    VerificationTimes.atLeast(1)
);
```

**JavaScript**

```javascript
await mockServer.verifyRequestAndResponse(
  { method: 'GET', path: '/inventory/42' },
  {
    statusCode: 200,
    body: {
      type: 'JSON_SCHEMA',
      jsonSchema: {
        type: 'object',
        required: ['sku', 'inStock'],
        properties: { inStock: { type: 'integer', minimum: 0 } },
      },
    },
  },
  1,
);
```

**Python**

```python
mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.at_least(1),
    response=HttpResponse(
        status_code=200,
        body={
            "type": "JSON_SCHEMA",
            "jsonSchema": {
                "type": "object",
                "required": ["sku", "inStock"],
                "properties": {"inStock": {"type": "integer", "minimum": 0}},
            },
        },
    ),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "type": "JSON_SCHEMA",
      "jsonSchema": {
        "type": "object",
        "required": ["sku", "inStock"],
        "properties": { "inStock": { "type": "integer", "minimum": 0 } }
      }
    }
  },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

Omite el matcher de petición para comprobar las respuestas sea cual sea la petición a la que respondieron. Un rango de
estados permite una comprobación de toda la ejecución, como que ningún servicio al que llamó el servicio de pedidos devolviera
un error de servidor:

<!-- tabs -->

**Java**

```java
mockServer.verify(
    response().withStatusCodeRange("5XX"),
    VerificationTimes.exactly(0)
);
```

**JavaScript**

```javascript
await mockServer.verifyResponse({ statusCodeRange: '5XX' }, 0, 0);
```

**Python**

```python
mock_server.verify(
    times=VerificationTimes.exactly(0),
    response=HttpResponse(status_code_range="5XX"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpResponse": { "statusCodeRange": "5XX" },
  "times": { "atMost": 0 }
}'
```

<!-- /tabs -->

Solo cuentan los intercambios con una respuesta real: las respuestas que dieron las expectativas y las que los servicios
devolvieron a través del proxy. El `404` que el servidor da a una petición que nada coincidió no es una de ellas. Una
verificación de respuesta fallida responde `406` con `Response not found ...` (o `Response found 2 times but should have been
found at most once ...`), enumera las respuestas grabadas y termina con las más cercanas:

```text
verification summary:
  expected at least once but matched 0 times among 1 recorded response
  closest non-matching responses (fewest differing fields first):
    1. POST /reservations returned 201 differs in: response status
```

### Qué puede comprobar un matcher de respuesta

| Campo | Cómo casa |
| --- | --- |
| `statusCode` | exactamente: `200` |
| `statusCodeRange` | una clase, `2XX` o `5xx` (en cualquier caso de mayúsculas), o una comparación: `>= 400`, `> 200`, `< 300`, `<= 204`, `== 201`; prevalece sobre `statusCode` |
| `reasonPhrase` | como texto o expresión regular; distingue mayúsculas cuando `matchExactCase` está activado |
| `headers` | como en una petición: las cabeceras indicadas deben estar, las demás pueden estar; varios valores, y `!` para negar uno |
| `cookies` | como en una petición: las cookies indicadas deben estar, las demás pueden estar; `!` para negar una |
| `body` | cualquier matcher de cuerpo de una petición: JSON, JSON Schema, JsonPath, XML, XML Schema, XPath, texto, expresión regular, formulario, multipart, binario, con `not`, `subString` y `matchType`; un cuerpo `optional` también casa con una respuesta sin cuerpo |

En Java, un matcher de cuerpo se pone en la respuesta con `withBodyMatching(...)`, por ejemplo
`response().withBodyMatching(regex("r-[0-9]+"))`; una respuesta construida así se verifica, y una expectativa no puede
devolverla. [Matchers de cuerpo](body-matchers.md) describe cada matcher.

## Verificar el orden de las llamadas

Una **secuencia de verificación** (verification sequence) comprueba que las peticiones llegaron en el orden dado, cada una al
menos una vez, cada una después de la anterior. Con `httpResponses` junto a `httpRequests`, cada paso comprueba una petición
y su respuesta en el mismo intercambio, emparejadas por posición: la primera petición con la primera respuesta. La petición o
la respuesta de un paso puede dejarse vacía para casar con cualquiera.

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.VerificationSequence.verificationSequence;

mockServer.verify(
    verificationSequence()
        .withRequests(
            request().withMethod("GET").withPath("/inventory/42"),
            request().withMethod("POST").withPath("/reservations")
        )
        .withResponses(
            response().withStatusCode(200),
            response().withStatusCode(201)
        )
);
```

**JavaScript**

```javascript
await mockServer.verifySequenceWithResponses([
  { request: { method: 'GET', path: '/inventory/42' }, response: { statusCode: 200 } },
  { request: { method: 'POST', path: '/reservations' }, response: { statusCode: 201 } },
]);
```

**Python**

```python
mock_server.verify_sequence(
    HttpRequest(method="GET", path="/inventory/42"),
    HttpRequest(method="POST", path="/reservations"),
    responses=[HttpResponse(status_code=200), HttpResponse(status_code=201)],
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "method": "GET", "path": "/inventory/42" },
    { "method": "POST", "path": "/reservations" }
  ],
  "httpResponses": [
    { "statusCode": 200 },
    { "statusCode": 201 }
  ]
}'
```

<!-- /tabs -->

Una secuencia que falla dice qué paso no pudo encontrar, y si una petición para ese paso llegó demasiado pronto, lo que
suele significar que las llamadas llegaron en otro orden. Pidiendo la reserva antes de la consulta de stock:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "method": "POST", "path": "/reservations" },
    { "method": "GET", "path": "/inventory/42" }
  ]
}'
```

```text
verification summary:
  step 2 of 2 not found in the 0 recorded requests after step 1 matched recorded request 2 of 2
  1 recorded request matched step 2 but came before step 1's match
```

## Esperar peticiones que llegan más tarde

El código que llama a un servicio en segundo plano puede no haber enviado su petición cuando la prueba verifica. El cliente de
Java espera por ti, consultando de nuevo al servidor con una breve espera creciente hasta que la verificación se cumple o se
acaba el tiempo:

```java
import java.time.Duration;

// passes as soon as the request has arrived once; fails with the last answer after 5 seconds
mockServer.verify(
    request().withMethod("POST").withPath("/reservations"),
    VerificationTimes.once(),
    Duration.ofSeconds(5)
);

// fails as soon as a matching request arrives; passes when 2 seconds go by without one
mockServer.verifyNever(
    request().withMethod("DELETE").withPath("/reservations/.*"),
    Duration.ofSeconds(2)
);
```

Ambos aceptan también una `Verification` completa. Son el bucle propio del cliente sobre `PUT /mockserver/verify`; con otro
cliente, repite la verificación del mismo modo. Una petición que el servidor ha recibido es visible para la siguiente
verificación, así que un reintento espera a tu código, nunca al servidor.

## Recoger todos los fallos a la vez

`verify(...)` se detiene en la primera verificación que falla. `verifyAll(...)` del cliente de Java ejecuta todas las que
recibe y lanza un único `AssertionError` que enumera cada fallo, de modo que una ejecución de la prueba muestra todo lo que
salió mal:

```java
mockServer.verifyAll(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1)),
    verification()
        .withRequest(request().withMethod("POST").withPath("/reservations"))
        .withResponse(response().withStatusCode(201))
        .withTimes(VerificationTimes.exactly(1))
);
```

## Cómo funciona la verificación

El servidor guarda cada petición que recibe, y cada respuesta que da o transmite, en su registro de eventos, por orden de
llegada. Una verificación lee ese registro:

- **Por matcher de petición**, cuenta las peticiones recibidas que el matcher acepta (solo las `FORWARDED` o `MOCKED` si hay
  disposición) y compara el recuento con `times`.
- **Con un matcher de respuesta**, cuenta los intercambios cuya respuesta, y petición si se da, coinciden.
- **Por id de expectativa**, cuenta las peticiones que esa expectativa respondió. El id sigue siendo utilizable después de que
  la expectativa se agote o se borre: el servidor recuerda los matchers de las expectativas eliminadas hasta el siguiente
  restablecimiento, hasta `maxExpectations` de ellos y aproximadamente una dieciseisava parte de la memoria que puede usar,
  descartando primero los más antiguos; un id que ha caducado se rechaza con `No expectation found with id ...`.
- **Como secuencia**, recorre el registro en orden, encontrando cada paso después de la coincidencia del anterior.

Responde `202 Accepted` cuando la verificación se cumple, y `406 Not Acceptable` con un mensaje cuando no. El mensaje nombra lo
que se esperaba y enumera lo grabado (hasta `maximumNumberOfRequestToReturnInVerificationFailure` peticiones, `10` por
defecto), y luego un `closest match diff:` de la más cercana. Con `detailedVerificationFailures` activado, el valor por
defecto, lo termina un `verification summary:`: el recuento entre cuántas grabadas, hasta las peticiones o respuestas más
cercanas que no coinciden con los campos en que difieren (clasificadas entre las 500 más recientes), cuántas llegaron después
de que empezara la verificación o mientras esperaba y, como arriba, las notas de disposición y de secuencia. Nombra métodos,
rutas, estados y nombres de campo, nunca valores de cabeceras ni de cuerpos.

Las consultas DNS y los mensajes binarios también están en el registro, así que un matcher de petición DNS o binaria los
verifica, y un id de expectativa cuenta los que respondió su respuesta DNS o binaria. Un matcher de petición vacío cuenta solo
peticiones HTTP. Con `maxLoggedBodyBytes` establecido, de un mensaje binario solo se conservan los primeros bytes, así que
casa con esos; con `redactSecretsInLog` activado, los mensajes recuperados muestran `***REDACTED***`, mientras que la
verificación sigue casando con los bytes y valores de cabecera reales.

### Servidores compartidos y pruebas en paralelo

- El registro guarda como máximo `maxLogEntries` entradas (derivadas de la memoria disponible, como máximo 250.000) y descarta
  las más antiguas cuando se llena. Una ejecución larga con mucho tráfico puede expulsar una petición antes de que su prueba
  la verifique; sube el límite o restablece entre pruebas. `maxExpectations` (como máximo 15.000 por defecto) limita las
  expectativas del mismo modo ([Configuración](configuration.md)).
- Las pruebas que comparten un servidor ven las peticiones de las demás. Da a cada prueba sus propias rutas, una cabecera o un
  parámetro de consulta propios en sus matchers, o su propio servidor; evita matchers amplios como un simple `/inventory/.*`.
  Un `clear` o un `reset` afecta a todas las pruebas del servidor. [Ejecutar pruebas en paralelo](../../../guide/running-tests-in-parallel.md)
  explica las opciones.
- Para ver lo que grabó el servidor mientras depuras una verificación, recupera las peticiones
  ([Grabar y reproducir](record-and-replay.md#recuperar-las-peticiones-grabadas)).
