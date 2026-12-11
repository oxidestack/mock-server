# Verificar peticiones

<!-- languages:begin -->
[English](../../../guide/verification.md) · [Русский](../../ru/guide/verification.md) · [中文](../../zh/guide/verification.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/verification.md: 009f60cd51bc -->

Una prueba que simula un servicio suele necesitar saber qué le envió el código bajo prueba: que cobró la tarjeta una
vez, que nunca pidió un reembolso, que reservó el stock antes de cobrar el pago. El servidor registra cada petición que
recibe, y una **verificación** (verification) pregunta si las peticiones registradas incluyen las que esperas, tantas
veces como esperas y, cuando lo pides, en el orden que esperas.

```mermaid
flowchart TD
    accTitle: Cómo decide el servidor una verificación
    accDescr: El servidor cuenta las peticiones registradas que coinciden, compara la cuenta con los times esperados y responde 202 o 406; con un timeout espera más peticiones antes de fallar.
    V[PUT /mockserver/verify] --> C[Contar las peticiones registradas que coinciden]
    C --> Q{¿La cuenta está dentro de los times esperados?}
    Q -->|sí| A[202 Accepted]
    Q -->|no| W{¿Queda tiempo del timeout?}
    W -->|sí, llega una petición| C
    W -->|no| F[406 Not Acceptable, con lo que se registró]
```

Los ejemplos de esta página prueban un servicio de pago. Para tramitar el pedido `o-17`, reserva el artículo 42 en el
servicio de inventario y después cobra el pago en el servicio de pagos; mock-server hace de ambos. Configura los dos
servicios, dándole a la expectativa del pago un id que usarán los ejemplos posteriores:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
    "httpResponse": { "statusCode": 200, "body": "{\"reserved\": 1}" }
  },
  {
    "id": "capture-payment",
    "httpRequest": { "method": "POST", "path": "/payments" },
    "httpResponse": { "statusCode": 201, "body": "{\"paymentId\": \"p-1\", \"status\": \"CAPTURED\"}" }
  }
]'
```

Después haz el papel del servicio de pago, como lo haría el código bajo prueba al tramitar el pedido:

```bash
curl -s -X POST http://localhost:1080/inventory/42/reserve \
  -H 'Content-Type: application/json' -d '{"orderId": "o-17", "qty": 1}'
curl -s -X POST http://localhost:1080/payments \
  -H 'Content-Type: application/json' -d '{"orderId": "o-17", "amount": "19.90"}'
```

## Comprobar que se envió una petición

Da un matcher de petición y cuántas veces debería haber coincidido. Esto comprueba que el pago se cobró exactamente una
vez:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/payments"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// al menos una vez y como máximo una vez
await mockServer.verify({ method: 'POST', path: '/payments' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

mock_server.verify(
    HttpRequest(method="POST", path="/payments"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

Una verificación que se cumple responde `202 Accepted`. Una que no, responde `406 Not Acceptable` con un mensaje que dice
por qué ([Leer una verificación fallida](#leer-una-verificación-fallida)); el cliente Java lanza un `AssertionError` con
ese mensaje, el cliente Node rechaza con él y el cliente Python lanza `MockServerVerificationError`.

El matcher es cualquier matcher de petición: método, path, parámetros de consulta, cabeceras, cookies, cuerpo
([Crear expectativas](creating-expectations.md) los tiene todos). Este comprueba que el pago llevaba el id del pedido,
emparejando el cuerpo como un JSON que contiene este campo:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/payments",
    "body": { "type": "JSON", "json": { "orderId": "o-17" } }
  },
  "times": { "atLeast": 1 }
}'
```

Los **times** dicen cuántas peticiones coincidentes se permiten. En la REST API son `atLeast` y `atMost`; omite uno para
no poner límite por ese lado, y omite `times` para exactamente una vez:

| `VerificationTimes` de Java | `VerificationTimes` de Python | JavaScript | `times` de la REST API |
| --- | --- | --- | --- |
| `once()` | `once()` | `verify(m, 1, 1)` | `{ "atLeast": 1, "atMost": 1 }`, o sin `times` |
| `exactly(2)` | `exactly(2)` | `verify(m, 2, 2)` | `{ "atLeast": 2, "atMost": 2 }` |
| `atLeast(2)` | `at_least(2)` | `verify(m, 2)` | `{ "atLeast": 2 }` |
| `atMost(2)` | `at_most(2)` | `verify(m, 0, 2)` | `{ "atMost": 2 }` |
| `between(1, 3)` | `between(1, 3)` | `verify(m, 1, 3)` | `{ "atLeast": 1, "atMost": 3 }` |
| `never()` | `exactly(0)` | `verify(m, 0, 0)` | `{ "atMost": 0 }` |

## Comprobar que una petición nunca se envió

Un pago que se completa con éxito no debe reembolsarse. Verifica el reembolso sin permitir ninguna petición:

<!-- tabs -->

**Java**

```java
mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/payments/p-1/refund"),
    VerificationTimes.never()
);
```

**JavaScript**

```javascript
await mockServer.verify({ method: 'POST', path: '/payments/p-1/refund' }, 0, 0);
```

**Python**

```python
mock_server.verify(
    HttpRequest(method="POST", path="/payments/p-1/refund"),
    VerificationTimes.exactly(0),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments/p-1/refund" },
  "times": { "atMost": 0 }
}'
```

<!-- /tabs -->

Para comprobar que el servidor **no recibió ninguna petición**, llama a `verifyZeroInteractions()` (Java y JavaScript) o
`verify_zero_interactions()` (Python). Con la REST API es un matcher de petición vacío, que coincide con todas las
peticiones, con `"atMost": 0`. Tras el pago falla, claro, ya que el servidor tiene dos peticiones:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {},
  "times": { "atMost": 0 }
}'
```

## Leer una verificación fallida

Pregunta si el pago se cobró dos veces, como haría un servicio de pago que reintenta con demasiado entusiasmo:

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "times": { "atLeast": 2 }
}'
```

El mensaje tiene tres partes. Empieza con lo que falló y el matcher, `Request not found at least 2 times,
expected:<{ "method" : "POST", "path" : "/payments" }>`; luego `but was:<[ … ]>` con cada petición registrada completa,
cabeceras y cuerpos incluidos; y termina con un resumen:

```text
verification summary:
  expected at least 2 times but matched 1 time among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. POST /inventory/42/reserve differs in: path
```

- Cuando **ninguna** petición coincidió, un `closest match diff:` precede al resumen y muestra, campo por campo, en qué
  se diferencia del matcher la petición registrada más cercana.
- Las **peticiones más cercanas** se listan cuando coincidieron muy pocas peticiones, ordenadas, entre las 500
  registradas más recientemente, por cuántos campos difieren. Nombran métodos, paths, códigos de estado y nombres de
  campo, nunca valores de cabeceras ni de cuerpos.
- Cuando se registraron más peticiones de las que el fallo puede listar (diez por defecto; define
  `maximumNumberOfRequestToReturnInVerificationFailure` en la verificación para cambiarlo), la parte central solo las
  cuenta: `but was found 1 time among 2 total requests`.
- Una verificación con **demasiadas** peticiones coincidentes lo dice: `Request found 3 times but should have been found
  at most 2 times`.
- Una verificación que esperó ([Esperar peticiones enviadas en segundo plano](#esperar-peticiones-enviadas-en-segundo-plano))
  añade cuántas peticiones llegaron entretanto, `0 requests arrived after verification started`.

El resumen está activo mientras `detailedVerificationFailures` lo esté, como ocurre por defecto
([Configuración](configuration.md)). [Diagnóstico de coincidencias](troubleshooting-matching.md) desmenuza campo por campo
una petición que no coincidió.

## Comprobar por id de expectativa

El id de una expectativa representa su matcher de petición: verificar por id cuenta las peticiones que esa expectativa
respondió o reenvió. El pago se cobró a través de `capture-payment` una vez:

<!-- tabs -->

**Java**

```java
mockServer.verify("capture-payment", VerificationTimes.once());
```

**JavaScript**

```javascript
await mockServer.verifyById({ id: 'capture-payment' }, 1, 1);
```

**Python**

```python
# el cliente Python no tiene una llamada para verificar por id de expectativa: usa la REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "expectationId": { "id": "capture-payment" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

El id sigue funcionando después de que la expectativa haya desaparecido, se haya agotado o se haya borrado, hasta el
siguiente reinicio: el servidor recuerda los matchers de las expectativas eliminadas. Un id que el servidor nunca tuvo,
o el de una expectativa expulsada porque se alcanzó `maxExpectations`, responde `400` con
`No expectation found with id …`.

## Comprobar contra una operación OpenAPI

Cuando el servicio de pagos tiene una especificación OpenAPI, verifica por sus operaciones en lugar de escribir
matchers. Una petición coincide cuando es una petición válida para la operación nombrada por `operationId`; sin
`operationId`, cuando es válida para cualquier operación de la especificación. La especificación es una URL, un archivo
que el servidor pueda leer, o el propio documento, como aquí:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.OpenAPIDefinition.openAPI;

mockServer.verify(
    openAPI("payments-api.yaml", "capturePayment"),
    VerificationTimes.once()
);
```

**JavaScript**

```javascript
await mockServer.verify(
  { specUrlOrPayload: 'payments-api.yaml', operationId: 'capturePayment' },
  1, 1,
);
```

**Python**

```python
# el cliente Python solo verifica matchers de peticiones HTTP: usa la REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "specUrlOrPayload": {
      "openapi": "3.0.0",
      "info": { "title": "Payments", "version": "1" },
      "paths": {
        "/payments": { "post": { "operationId": "capturePayment", "responses": { "201": { "description": "captured" } } } },
        "/payments/{id}/refund": { "post": { "operationId": "refundPayment", "responses": { "200": { "description": "refunded" } } } }
      }
    },
    "operationId": "capturePayment"
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

Una URL de `servers` en la especificación antepone su path al de cada operación: con
`"servers": [{ "url": "https://payments.example.com/v1" }]`, `capturePayment` es `POST /v1/payments`.

## Comprobar las respuestas

Añade un **matcher de respuesta** y la verificación cuenta intercambios registrados, una petición con la respuesta que
le dio el servidor, en lugar de peticiones. Las respuestas son las de las expectativas y las de las peticiones
reenviadas; el `404` con el que el servidor responde cuando nada coincide no cuenta. Esto comprueba que la petición del
pago recibió un éxito con un pago cobrado:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

mockServer.verify(
    request().withPath("/payments"),
    response()
        .withStatusCodeRange("2XX")
        .withBodyMatching(json("{\"status\": \"CAPTURED\"}")),
    VerificationTimes.once()
);
```

**JavaScript**

```javascript
await mockServer.verifyRequestAndResponse(
  { path: '/payments' },
  { statusCodeRange: '2XX', body: { type: 'JSON', json: { status: 'CAPTURED' } } },
  1, 1,
);
```

**Python**

```python
mock_server.verify(
    HttpRequest(path="/payments"),
    VerificationTimes.once(),
    response=HttpResponse(status_code_range="2XX"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/payments" },
  "httpResponse": {
    "statusCodeRange": "2XX",
    "body": { "type": "JSON", "json": { "status": "CAPTURED" } }
  }
}'
```

<!-- /tabs -->

Con ambos matchers, la petición y la respuesta deben pertenecer al mismo intercambio. Deja fuera el matcher de petición
para contar respuestas sea cual sea la petición: por ejemplo, que ningún intercambio del pago obtuvo un error del
servidor (`verifyResponse` en JavaScript, `verify(response, times)` en Java):

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpResponse": { "statusCodeRange": ">= 500" },
  "times": { "atMost": 0 }
}'
```

Un matcher de respuesta comprueba:

- **el estado**: `statusCode` para un código, o `statusCodeRange` para una clase (`2XX`, `5xx`) o una comparación
  (`>= 400`, `> 200`, `< 300`, `<= 204`, `== 201`); un rango prevalece sobre un código;
- **la frase de motivo**, como texto o como expresión regular, con las mayúsculas significativas cuando `matchExactCase`
  está activado;
- **las cabeceras y las cookies**, como las comprueba un matcher de petición: las nombradas deben estar, otras pueden
  estar;
- **el cuerpo**, con cada matcher de cuerpo que tiene un matcher de petición (JSON, JSON Schema, JSONPath, XML, XPath,
  una expresión regular, una subcadena y el resto) y sus opciones. En Java, `withBodyMatching(…)` admite cualquiera de
  ellos; una respuesta construida así solo sirve para verificar, una expectativa no puede devolverla. Un matcher de
  cuerpo `optional` también coincide con una respuesta sin cuerpo.

Una verificación de respuesta fallida empieza por `Response not found …` (o `Response found 2 times but should have been
found at most once …`), lista las respuestas registradas, y su resumen nombra cada casi acierto por su petición y su
estado, como `1. GET /payments returned 500 differs in: response status`.

## Comprobar el orden de las peticiones

Una **secuencia de verificación** (verification sequence) comprueba que las peticiones llegaron en el orden dado: cada
matcher debe coincidir con una petición registrada después de aquella con la que coincidió el matcher anterior. Pueden
llegar otras peticiones entre ellas. El servicio de pago reserva el stock antes de cobrar el pago:

<!-- tabs -->

**Java**

```java
mockServer.verify(
    request().withPath("/inventory/42/reserve"),
    request().withPath("/payments")
);
```

**JavaScript**

```javascript
await mockServer.verifySequence(
  { path: '/inventory/42/reserve' },
  { path: '/payments' },
);
```

**Python**

```python
mock_server.verify_sequence(
    HttpRequest(path="/inventory/42/reserve"),
    HttpRequest(path="/payments"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory/42/reserve" },
    { "path": "/payments" }
  ]
}'
```

<!-- /tabs -->

El orden inverso falla, y el resumen dice qué paso no se encontró y que una petición coincidente llegó demasiado pronto:

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/payments" },
    { "path": "/inventory/42/reserve" }
  ]
}'
```

```text
verification summary:
  step 2 of 2 not found in the 0 recorded requests after step 1 matched recorded request 2 of 2
  1 recorded request matched step 2 but came before step 1's match
```

Una secuencia también puede comprobar las respuestas: `httpResponses` se empareja con `httpRequests` por posición, y un
paso coincide con un intercambio cuya petición y respuesta coinciden ambas. Un `null` en cualquiera de los dos lados
coincide con todo. En Java es `verify(verificationSequence().withRequests(…).withResponses(…))`, en JavaScript
`verifySequenceWithResponses([{ request, response }, …])`, en Python `verify_sequence(*requests, responses=[…])`:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory/42/reserve" },
    { "path": "/payments" }
  ],
  "httpResponses": [
    { "statusCode": 200 },
    { "statusCode": 201 }
  ]
}'
```

Los pasos también pueden ser ids de expectativa, `"expectationIds": [{ "id": "…" }, …]` (`verify(String...)` en Java,
`verifySequenceById` en JavaScript), y operaciones OpenAPI, como en [Comprobar contra una operación
OpenAPI](#comprobar-contra-una-operación-openapi).

## Esperar peticiones enviadas en segundo plano

Una petición que el código bajo prueba envía desde una tarea en segundo plano puede no haber llegado al servidor cuando
la prueba verifica. Da a la verificación un `timeout` en milisegundos, de 60 000 como máximo: el servidor vuelve a
comprobar cada vez que llega una petición, responde `202` en cuanto la verificación se cumple, y `406` cuando se acaba el
tiempo. El servicio de pago envía el correo de confirmación desde una cola:

<!-- example-setup
curl -s -X POST http://localhost:1080/notifications -d '{"orderId": "o-17", "template": "order-confirmed"}'
-->

<!-- tabs -->

**Java**

```java
import java.time.Duration;

mockServer.verify(
    request().withPath("/notifications"),
    VerificationTimes.once(),
    Duration.ofSeconds(5)
);
```

**JavaScript**

```javascript
// el cliente Node no tiene timeout: reintenta la verificación hasta que pase o se alcance tu límite
```

**Python**

```python
# el cliente Python no tiene timeout: reintenta la verificación hasta que pase o se alcance tu límite
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/notifications" },
  "times": { "atLeast": 1 },
  "timeout": 5000
}'
```

<!-- /tabs -->

Una secuencia admite un `timeout` del mismo modo. El `verify(request, times, Duration)` y el
`verify(Verification, Duration)` del cliente Java esperan en el lado del cliente, verificando de nuevo con una pausa
corta hasta que la verificación se cumple o se acaba el tiempo.

La pregunta contraria, que *no* llegue ninguna petición en un tiempo, es `verifyNever` en Java: falla en cuanto llega una
petición coincidente y retorna una vez que la ventana ha pasado sin ninguna. Aquí comprueba que no sale un segundo
correo en dos segundos:

```java
mockServer.verifyNever(
    request().withPath("/notifications").withBody(json("{\"template\": \"order-cancelled\"}")),
    Duration.ofSeconds(2)
);
```

`verifyNever(Verification, Duration)` admite una verificación completa. Sin timeout, una verificación mira las peticiones
registradas en ese momento, y todas las peticiones a las que el servidor ha respondido ya están entre ellas, de modo que
una petición que tu propia prueba envió y a la que obtuvo respuesta no necesita espera.

## Reenviada o simulada

Cuando el servidor [reenvía](proxy.md) algunas peticiones a servicios reales y responde él mismo a otras, una
verificación puede contar solo un tipo: `"disposition": "FORWARDED"` cuenta las peticiones que reenvió o pasó por el
proxy, `"MOCKED"` las que una expectativa respondió con una respuesta. Sin ella, cuentan ambas. Digamos que la
comprobación de fraude del pago, `GET /fraud/check`, va al servicio de fraude real a través de una expectativa de
reenvío:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"path": "/fraud/check", "headers": {"!x-forwarded": [".*"]}}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/fraud/service", "headers": {"x-forwarded": ["yes"]}}}}'
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"path": "/fraud/service"}, "httpResponse": {"body": "clean"}}'
curl -s http://localhost:1080/fraud/check
-->

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.Verification.verification;

import org.mockserver.verify.Disposition;

mockServer.verify(
    verification()
        .withRequest(request().withPath("/fraud/check"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.once())
);
```

**JavaScript**

```javascript
// el cliente Node no tiene disposition: usa la REST API
```

**Python**

```python
# el cliente Python no tiene disposition: usa la REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/fraud/check" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

El pago se simuló, no se reenvió, así que la misma pregunta sobre él falla, y su resumen dice por qué:
`1 recorded request matched but was mocked, not forwarded`.

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/payments" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1 }
}'
```

Una disposition se aplica solo al recuento de peticiones; una verificación con un matcher de respuesta o con un id de
expectativa la ignora.

## Informar de todos los fallos a la vez

`verify` se detiene en la primera verificación que falla. El `verifyAll` del cliente Java ejecuta todas las
verificaciones que se le dan y lanza un único `AssertionError` que lista todos los fallos, de modo que una ejecución de
pruebas muestra todo lo que está mal:

```java
mockServer.verifyAll(
    verification().withRequest(request().withPath("/inventory/42/reserve")).withTimes(VerificationTimes.once()),
    verification().withRequest(request().withPath("/payments")).withTimes(VerificationTimes.once()),
    verification().withRequest(request().withPath("/notifications")).withTimes(VerificationTimes.once())
);
```

## Consultas DNS y mensajes binarios

El servidor también registra las consultas [DNS](dns.md) y los mensajes binarios que recibe, de modo que un matcher de
petición DNS o binario los verifica, solo o como paso de una secuencia: `verify(dnsRequest("payments.example.com."),
once())`, o `verify(binaryRequest(bytes), never())`. Verificar por el id de una expectativa DNS o binaria cuenta las
consultas y mensajes que respondió. Una verificación sin matcher de petición, o con uno HTTP vacío, cuenta solo
peticiones HTTP, y una verificación con un matcher de respuesta o una disposition no puede contar consultas DNS ni
mensajes binarios: se rechaza con `400` y el motivo.

Cuando se define `maxLoggedBodyBytes`, de un mensaje binario solo se registran los primeros bytes, así que empareja esos.
Con `redactSecretsInLog` activado, los mensajes binarios recuperados muestran `***REDACTED***`, pero la verificación
sigue emparejando los bytes reales y los valores reales de las cabeceras ocultadas. En Java,
`retrieveRecordedRequestDefinitions(dnsRequest(…))` recupera consultas DNS y mensajes binarios; `retrieveRecordedRequests`
devuelve solo peticiones HTTP.

## Cómo funciona

- **Qué se registra.** Toda petición que el servidor recibe en el plano de datos va a su registro de eventos, le haya
  pasado lo que le haya pasado: respondida por una expectativa, reenviada, respondida por un [recurso
  CRUD](crud-data-store.md) o respondida con `404`. Las peticiones al plano de control (`/mockserver/…`) no se registran.
  La petición se registra mientras se atiende, antes de que salga su respuesta.
- **Qué ve una verificación.** Las peticiones registradas desde el último reinicio o borrado del log
  ([Limpiar y reiniciar](clearing-and-resetting.md)), de todas las pruebas que usaron el servidor. Las pruebas que
  comparten un servidor en paralelo mantienen separadas sus verificaciones por lo que llevan sus peticiones
  ([Ejecutar pruebas en paralelo](running-tests-in-parallel.md)).
- **Hasta dónde llega hacia atrás.** El log guarda como máximo `maxLogEntries` entradas, y se descartan primero las más
  antiguas ([Configuración](configuration.md)). Una vez descartadas entradas, una verificación con un límite superior
  (`never`, `atMost`, `exactly`) no puede demostrarse, ya que una petición descartada pudo haber coincidido, y falla
  diciéndolo; pon `failVerificationOnEvictedLog` en `false` para dejar que pase con lo que queda.
- **Ver las peticiones.** Para mirar lo que se registró en lugar de hacer una aserción sobre ello, recupéralo:
  `PUT /mockserver/retrieve?type=REQUESTS` con un matcher de petición como cuerpo, o `retrieveRecordedRequests` en los
  clientes ([Primeros pasos](../../../guide/getting-started.md), [Referencia de la API](api.md)).

## Referencia

### `PUT /mockserver/verify`

| Campo | Significado |
| --- | --- |
| `httpRequest` | el matcher de petición; también un matcher OpenAPI (`specUrlOrPayload`, `operationId`), DNS o binario |
| `httpResponse` | un matcher de respuesta; la verificación cuenta entonces intercambios |
| `expectationId` | `{ "id": … }`, en lugar de `httpRequest`: las peticiones que gestionó esa expectativa |
| `times` | `atLeast` y `atMost`; exactamente una vez cuando se omite |
| `disposition` | `FORWARDED` o `MOCKED`: contar solo las peticiones gestionadas así |
| `timeout` | milisegundos que esperar a que la verificación se cumpla, 60 000 como máximo; `0` por defecto |
| `maximumNumberOfRequestToReturnInVerificationFailure` | cuántas peticiones registradas lista completas un fallo; por defecto la propiedad de configuración del mismo nombre, `10` |

### `PUT /mockserver/verifySequence`

| Campo | Significado |
| --- | --- |
| `httpRequests` | los matchers de petición, en el orden en que deben haber llegado las peticiones |
| `httpResponses` | matchers de respuesta, emparejados con `httpRequests` por posición; `null` coincide con todo |
| `expectationIds` | `[{ "id": … }, …]`, en lugar de `httpRequests` |
| `timeout`, `maximumNumberOfRequestToReturnInVerificationFailure` | como en `verify` |

### Respuestas

| Estado | Significa |
| --- | --- |
| `202 Accepted` | la verificación se cumple; sin cuerpo |
| `406 Not Acceptable` | no se cumple; el cuerpo dice por qué, como texto |
| `400 Bad Request` | la verificación no es válida (un JSON que el servidor no puede leer, un id de expectativa desconocido) |

### Las llamadas en cada cliente

| Para | Java | JavaScript | Python |
| --- | --- | --- | --- |
| contar peticiones | `verify(request, times)` | `verify(matcher, atLeast, atMost)` | `verify(request, times)` |
| contar por id de expectativa | `verify(id, times)` | `verifyById({ id }, atLeast, atMost)` | REST API |
| contar intercambios | `verify(request, response, times)`, `verify(response, times)` | `verifyRequestAndResponse`, `verifyResponse` | `verify(request, times, response=…)` |
| ninguna petición | `verifyZeroInteractions()` | `verifyZeroInteractions()` | `verify_zero_interactions()` |
| comprobar el orden | `verify(request, request, …)`, `verify(VerificationSequence)` | `verifySequence`, `verifySequenceWithResponses` | `verify_sequence(*requests, responses=…)` |
| orden por ids de expectativa | `verify(id, id, …)` | `verifySequenceById` | REST API |
| esperar | `verify(request, times, Duration)`, `verify(Verification, Duration)` | `timeout` de la REST API | `timeout` de la REST API |
| ninguna en una ventana | `verifyNever(request, Duration)` | — | — |
| por disposition | `verify(verification().withDisposition(…))` | REST API | REST API |
| todos los fallos a la vez | `verifyAll(Verification...)` | — | — |
