# Errores y conexiones rotas

<!-- languages:begin -->
[English](../../../guide/error-actions.md) · [Русский](../../ru/guide/error-actions.md) · [中文](../../zh/guide/error-actions.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/error-actions.md: a0a40df79246 -->

Una acción de error, `httpError`, responde a una petición coincidente con algo distinto de una respuesta válida: una
conexión cerrada, un reinicio TCP (reset), un flujo HTTP/2 o HTTP/3 reiniciado, o bytes que no son HTTP. Úsala para
comprobar que el código bajo prueba soporta una dependencia que falla por debajo del nivel de los códigos de estado:
sus reintentos, tiempos de espera y mensajes de error. Para estados de error (`500`, `503`) usa una
[respuesta](response-actions.md) normal; para fallos en todo un servicio, [Pruebas de caos](chaos-testing.md).

Los ejemplos rompen el servicio de inventario de [Primeros pasos](getting-started.md), `GET /inventory/42`.

## Cerrar la conexión

`dropConnection` cierra la conexión sin responder. El cliente ve que la conexión termina sin respuesta:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpError.error;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/42"))
    .error(error().withDropConnection(true));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ path: '/inventory/42' })
  .error({ dropConnection: true });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpError

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/42")
).error(
    HttpError(drop_connection=True)
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpError": { "dropConnection": true }
}'
```

<!-- /tabs -->

```bash
curl -sS http://localhost:1080/inventory/42 || echo "curl failed with exit code $?"
```

```text
curl: (52) Empty reply from server
```

Añade un `delay`, fijo o [extraído de una distribución](response-actions.md), para mantener primero la conexión abierta,
como haría un servicio que se cuelga y luego se rinde. Un cliente cuyo tiempo de espera es más corto se rinde antes del
cierre:

```json expectation
{
  "httpRequest": { "path": "/inventory/7" },
  "httpError": { "dropConnection": true, "delay": { "timeUnit": "SECONDS", "value": 5 } }
}
```

## Reiniciar la conexión

`resetConnection` responde con un reinicio TCP, como hace un servidor que se cae o un balanceador de carga que aborta.
El cliente ve «connection reset by peer» (`ECONNRESET`) en lugar del final del flujo:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/9" },
  "httpError": { "resetConnection": true }
}'
curl -sS http://localhost:1080/inventory/9 || echo "curl failed with exit code $?"
```

```text
curl: (56) Recv failure: Connection reset by peer
```

| Sobre | Qué ocurre |
| --- | --- |
| HTTP/1.1, con o sin TLS | la conexión se reinicia, sin mensaje de cierre de TLS previo |
| HTTP/2 | se reinicia toda la conexión TCP, así que fallan también las demás peticiones que van por ella; para hacer fallar una sola petición, usa [`streamError`](#reiniciar-un-solo-flujo-http2-o-http3) |
| HTTP/3 | QUIC funciona sobre UDP, que no tiene reinicio: la conexión QUIC se cierra de inmediato con `H3_INTERNAL_ERROR` |
| el proxy del servidor (un túnel HTTPS `CONNECT` o SOCKS) | se reinicia la propia conexión del cliente con el servidor |

`resetConnection` prevalece sobre `streamError` y `dropConnection`. Los `responseBytes` establecidos junto a él se
escriben primero, pero el reinicio descarta lo que el cliente aún no ha leído, así que puede que nunca lleguen. Un fallo
`CONNECTION_RESET_BY_PEER` de WireMock se [importa](importing-expectations.md) como `resetConnection`.

## Enviar bytes que no son una respuesta

Los `responseBytes`, en base64, se escriben en la conexión tal cual, en lugar de una respuesta: una respuesta truncada,
una línea de estado mal formada, bytes aleatorios. Esta promete 100 bytes de cuerpo y envía 4, y luego cierra la
conexión:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/export" },
  "httpError": {
    "responseBytes": "SFRUUC8xLjEgMjAwIE9LDQpDb250ZW50LUxlbmd0aDogMTAwDQoNCjQyLDM=",
    "dropConnection": true
  }
}'
curl -sS http://localhost:1080/inventory/export || echo "curl failed with exit code $?"
```

```text
42,3
curl: (18) transfer closed with 96 bytes remaining to read
```

Sin `dropConnection`, la conexión sigue abierta después de los bytes y se cierra más tarde como cualquier conexión
inactiva; una petición posterior por ella se responde como de costumbre. Un cliente que llega al servidor a través de su
proxy `CONNECT` o SOCKS recibe los mismos bytes. Los bytes en bruto solo van por HTTP/1.1: una petición por HTTP/2 no
recibe ninguno y su flujo se queda sin respuesta o, con `dropConnection`, solo ese flujo se reinicia.

## Reiniciar un solo flujo HTTP/2 o HTTP/3

`streamError` reinicia únicamente el flujo de la petición coincidente, con el código de error indicado: un `RST_STREAM`
de HTTP/2 o un `RESET_STREAM` de HTTP/3. Las demás peticiones de la misma conexión continúan. Sobre HTTP/1.1, que no
tiene flujos, se cierra la conexión, como con `dropConnection`. `streamError` prevalece sobre `dropConnection`.

```json expectation
{
  "httpRequest": { "path": "/inventory/42/history" },
  "httpError": { "streamError": 7 }
}
```

| Protocolo | Nombre | Código |
| --- | --- | --- |
| HTTP/2 | `NO_ERROR` | 0 |
| HTTP/2 | `PROTOCOL_ERROR` | 1 |
| HTTP/2 | `INTERNAL_ERROR` | 2 |
| HTTP/2 | `REFUSED_STREAM` | 7 |
| HTTP/2 | `CANCEL` | 8 |
| HTTP/2 | `ENHANCE_YOUR_CALM` | 11 |
| HTTP/2 | `HTTP_1_1_REQUIRED` | 13 |
| HTTP/3 | `H3_INTERNAL_ERROR` | 258 (`0x102`) |
| HTTP/3 | `H3_REQUEST_REJECTED` | 267 (`0x10b`) |
| HTTP/3 | `H3_REQUEST_CANCELLED` | 268 (`0x10c`) |

## Responder antes de que termine la subida

Para responder, y cerrar la conexión, mientras el cliente aún envía su cuerpo, como hace un servidor que rechaza una
subida grande, establece `respondBeforeBody` en el comparador de peticiones y responde con una respuesta o un error
([Comparadores de peticiones](request-matchers.md)).

## Referencia

| Campo de `httpError` | Qué hace |
| --- | --- |
| `dropConnection` | cierra la conexión (o, sobre HTTP/2 con `responseBytes`, reinicia el flujo) |
| `resetConnection` | reinicia la conexión TCP; prevalece sobre los demás |
| `responseBytes` | bytes en base64 escritos en lugar de una respuesta; solo HTTP/1.1 |
| `streamError` | reinicia el flujo HTTP/2 o HTTP/3 de la petición con este código; prevalece sobre `dropConnection` |
| `delay` | espera antes de hacer cualquiera de ello |

En Java: `error().withDropConnection(true)`, `.withResetConnection(true)`, `.withResponseBytes(bytes)`,
`.withStreamError(code)`, `.withDelay(...)`; en Python `HttpError(drop_connection=..., reset_connection=...,
response_bytes=..., stream_error=..., delay=...)`.
