# Puntos de interrupción interactivos

<!-- languages:begin -->
[English](../../../guide/interactive-breakpoints.md) · [Русский](../../ru/guide/interactive-breakpoints.md) · [中文](../../zh/guide/interactive-breakpoints.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/interactive-breakpoints.md: 8c349f59cc58 -->

Un punto de interrupción retiene un intercambio a medias: la petición antes de que se responda o se reenvíe, la respuesta antes de escribirla, o un solo marco de un stream. Tu código de prueba o el panel de control lo ve y luego lo deja seguir sin cambios, lo modifica o le pone fin. Úsalo para ver qué envía realmente una integración, para convertir una buena respuesta en un fallo en el momento que elijas, o para recorrer un stream marco a marco.

Los ejemplos siguen una tienda web cuyo código lee `GET /orders/7`, simulado o reenviado al servicio de pedidos:

```mermaid
sequenceDiagram
    accTitle: Un punto de interrupción pausa una respuesta hasta que tu código decide
    accDescr: Tu prueba registra un punto de interrupción por el WebSocket de callback; cuando la petición de la tienda web coincide, mock-server retiene la respuesta y la envía a tu prueba, que devuelve la respuesta que se escribirá.
    participant T as Tu prueba
    participant M as mock-server
    participant W as Tienda web
    T->>M: abrir el WebSocket de callback, obtener un clientId
    T->>M: PUT /mockserver/breakpoint/matcher, GET /orders/.*, RESPONSE
    W->>M: GET /orders/7
    Note over M: la respuesta queda retenida
    M->>T: la petición y la respuesta
    T-->>M: la respuesta que se escribirá, estado cambiado a 503
    M-->>W: 503
```

Los puntos de interrupción están desactivados hasta que se registra uno, y no cuestan nada mientras no haya ninguno.

## Pausar una respuesta y cambiarla

Un cliente registra un punto de interrupción con un comparador de petición y un manejador para cada fase que pausa. Abre el WebSocket de callback con su primer punto de interrupción y lo conserva para el resto; cada manejador se ejecuta cuando el servidor retiene un intercambio que coincide. Aquí cada respuesta de pedido se convierte en un `503`, para ver cómo se las arregla la tienda web:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

String breakpointId = mockServer.addBreakpoint(
    request().withMethod("GET").withPath("/orders/.*"),
    request -> request,                                               // REQUEST: go on unchanged
    (request, response) -> response.withStatusCode(503).withBody("")  // RESPONSE: write this instead
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const breakpointId = await mockServer.addRequestAndResponseBreakpoint(
  { method: 'GET', path: '/orders/.*' },
  (request) => request,
  (request, response) => ({ ...response, statusCode: 503, body: '' }),
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

mock_server = MockServerClient("localhost", 1080)

def fail(request, response):
    response.status_code = 503
    response.body = ""
    return response

breakpoint_id = mock_server.add_request_and_response_breakpoint(
    HttpRequest(method="GET", path="/orders/.*"),
    lambda request: request,
    fail,
)
```

**REST API**

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "method": "GET", "path": "/orders/.*" },
  "phases": ["REQUEST", "RESPONSE"],
  "clientId": "web-shop-debugger"
}'
```

<!-- /tabs -->

La llamada REST registra el punto de interrupción, y el servidor responde `201` con su `id`:

```json
{
  "id" : "393b38c0-64b5-450d-a79c-88658861d9fb",
  "phases" : [ "REQUEST", "RESPONSE" ],
  "clientId" : "web-shop-debugger"
}
```

Sin embargo, decidir sobre un intercambio retenido ocurre solo por el WebSocket de callback, así que `clientId` debe nombrar un cliente WebSocket conectado, un cliente de lenguaje o el panel de control; los clientes lo rellenan ellos mismos. Un punto de interrupción cuyo cliente no está conectado no pausa nada: la petición sigue de inmediato.

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "GET", "path": "/orders/7" },
  "httpResponse": { "body": "{\"id\": 7, \"status\": \"shipped\"}" }
}'
curl -s http://localhost:1080/orders/7
```

Lo que devuelve un manejador decide qué ocurre:

| Fase | Devuelve | Efecto |
| --- | --- | --- |
| `REQUEST` | la petición, tal cual | se responde o se reenvía sin cambios |
| `REQUEST` | una petición modificada | se responde o se reenvía la modificada: una cabecera añadida, un cuerpo reescrito |
| `REQUEST` | una respuesta | esa respuesta se escribe tal cual, y la petición no avanza más |
| `RESPONSE` | la respuesta, tal cual o modificada | esa respuesta se escribe |

La petición del manejador lleva el id del punto de interrupción que coincidió en la cabecera `X-MockServer-BreakpointId`, de modo que un cliente con varios puntos de interrupción pueda distinguirlos.

### Qué intercambios se detienen

El comparador acepta todos los campos del comparador de petición de una expectativa: método, ruta (una expresión regular), cabeceras, parámetros de consulta, cuerpo ([Crear expectativas](creating-expectations.md)). Las fases `REQUEST` y `RESPONSE` pausan los intercambios que se reenvían o pasan por el proxy, los que responde una expectativa coincidente (`httpResponse`, `httpResponseTemplate`, `httpResponseClassCallback`) y los que se responden con `404` porque nada coincidió. Un punto de interrupción `RESPONSE` retiene una respuesta escrita de una vez; una respuesta en stream se retiene en cambio marco a marco ([Avanzar paso a paso por un stream](#avanzar-paso-a-paso-por-un-stream)).

## Pausar solo el intercambio que quieres

Por defecto un punto de interrupción pausa cada intercambio con el que coincide. Dos clases de condición lo acotan, y se establecen en el comparador.

**Saltar los primeros aciertos.** `skipCount` deja pasar ese número de coincidencias antes de que el punto de interrupción empiece a pausar, para el tercer reintento o la décima llamada de un bucle. Cada punto de interrupción cuenta sus propios aciertos:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "method": "GET", "path": "/orders/.*" },
  "phases": ["REQUEST"],
  "clientId": "web-shop-debugger",
  "skipCount": 2
}'
```

**Solo ciertas respuestas.** En la fase `RESPONSE`, `responseStatusCodeMin` y `responseStatusCodeMax` (inclusivos, se puede omitir cualquiera de los dos) y `responseBodyContains` (una expresión regular) pausan solo las respuestas que cumplen todas las condiciones establecidas. No tienen efecto en otras fases, ya que allí todavía no existe una respuesta. Para detenerse solo ante errores del servidor:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/.*" },
  "phases": ["RESPONSE"],
  "clientId": "web-shop-debugger",
  "responseStatusCodeMin": 500
}'
```

Los clientes registran estas condiciones mediante la llamada REST o el panel de control. Un registro que el servidor no puede usar se rechaza con `400` y el motivo:

```bash status=400
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/.*" },
  "phases": ["RESPONSE"],
  "clientId": "web-shop-debugger",
  "responseStatusCodeMin": 500,
  "responseStatusCodeMax": 400
}'
```

```text
{"error":"'responseStatusCodeMin' must not be greater than 'responseStatusCodeMax'"}
```

Los otros rechazos son un `clientId` ausente, un `skipCount` negativo, un `responseBodyContains` que no es una expresión regular válida, y una fase que no existe (el mensaje enumera las cuatro que existen).

## Avanzar paso a paso por un stream

Dos fases más retienen los streams de marco en marco:

| Fase | Retiene |
| --- | --- |
| `RESPONSE_STREAM` | cada marco que envía el servidor: un evento SSE, un fragmento HTTP/1.1, un mensaje gRPC con streaming del servidor, un mensaje de WebSocket o de suscripción GraphQL |
| `INBOUND_STREAM` | cada marco que envía el cliente en una conexión bidireccional: WebSocket, suscripción GraphQL, gRPC bidireccional sobre HTTP/2 y HTTP/3 |

Cubren los streams reenviados y los streams que el servidor genera a partir de expectativas. Un manejador de stream devuelve una de cinco acciones para cada marco:

| Acción | Efecto |
| --- | --- |
| `CONTINUE` | el marco sigue sin cambios |
| `MODIFY` | el `body` dado va en lugar del marco |
| `DROP` | el marco se descarta; el otro lado nunca lo ve |
| `INJECT` | el marco sigue, seguido de un marco adicional con el `body` dado |
| `CLOSE` | el stream termina en este marco, y los marcos aún retenidos se descartan |

<!-- tabs -->

**Java**

```java
import java.util.EnumSet;
import org.mockserver.mock.breakpoint.BreakpointPhase;
import org.mockserver.serialization.model.StreamFrameDecisionDTO;

String streamBreakpointId = mockServer.addBreakpoint(
    request().withPath("/orders/7/events"),
    EnumSet.of(BreakpointPhase.RESPONSE_STREAM),
    frame -> new StreamFrameDecisionDTO()
        .setCorrelationId(frame.getCorrelationId())
        .setAction("DROP")
);
```

**JavaScript**

```javascript
const streamBreakpointId = await mockServer.addBreakpoint(
  { path: '/orders/7/events' },
  ['RESPONSE_STREAM'],
  null,
  null,
  (frame) => ({ action: 'DROP' }),
);
```

**Python**

```python
stream_breakpoint_id = mock_server.add_breakpoint(
    HttpRequest(path="/orders/7/events"),
    ["RESPONSE_STREAM"],
    stream_frame_handler=lambda frame: {"action": "DROP"},
)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/7/events" },
  "phases": ["RESPONSE_STREAM"],
  "clientId": "web-shop-debugger"
}'
```

<!-- /tabs -->

Los marcos llegan y salen en el orden del stream: una decisión sobre un marco surte efecto cuando se ha decidido el marco anterior. Cuando un stream SSE o fragmentado termina mientras hay un marco retenido, el final espera la decisión sobre ese marco, de modo que el cliente aún lo recibe. Cuando un stream falla, o su cliente se va, los marcos aún retenidos se descartan. Para gRPC, los bytes de un `MODIFY` o `INJECT` deben ser un marco gRPC completo (un indicador de compresión de 1 byte, una longitud de 4 bytes en big-endian, el mensaje): el servidor los pasa tal cual.

## Desde el panel de control

El panel **Breakpoints** del panel de control hace todo esto sin código ([Panel de control](dashboard.md)). Es un cliente del WebSocket de callback como los demás, con su propio `clientId`, y muestra si está conectado (verde), reconectando (amarillo) o desconectado (rojo); se reconecta solo, esperando más tras cada fallo.

- **Matchers** registra un punto de interrupción a partir de un método, un patrón de ruta, las fases, un **Skip count** y un rango **Min status** y **Max status**, y lista, elimina y borra puntos de interrupción. Su cuadro de ámbito acepta los operadores de la búsqueda de Traffic (`method:POST path:/orders/* status:>=500`); **Apply scope** rellena el formulario a partir de él, y un operador `status:` establece la fase solo de respuesta, ya que un estado existe únicamente cuando hay una respuesta.
- **Live Exchanges** muestra cada petición o respuesta retenida a medida que llega, con **Continue**, **Modify** (edítala como JSON) y, en una petición, **Abort**, que responde `503` a la tienda web sin avanzar más.
- **Live Streams** muestra cada marco retenido con su dirección, stream, número de secuencia y una vista previa decodificada, con **Continue**, **Modify**, **Drop**, **Inject** y **Close**.

## Cómo viajan las decisiones

Cada cliente, y el panel de control, se conecta una vez al WebSocket de callback `/_mockserver_callback_websocket`, el mismo que usan los callbacks de objeto, y recibe un `clientId`. Un punto de interrupción pertenece al cliente que lo registró, y sus intercambios retenidos van solo a ese cliente, de modo que varios clientes pueden depurar en paralelo. Una petición o respuesta retenida se envía al cliente como la petición (con la respuesta, en la fase `RESPONSE`), y el cliente responde con una petición o una respuesta, como en la tabla de [arriba](#pausar-una-respuesta-y-cambiarla).

Un marco retenido se envía como un `PausedStreamFrameDTO`:

| Campo | Significado |
| --- | --- |
| `correlationId` | único de este marco; la respuesta lo repite |
| `streamId` | el mismo para todos los marcos de un stream o conexión |
| `sequenceNumber` | el lugar del marco en su stream, desde `0` |
| `direction` | `OUTBOUND` (hacia el cliente) o `INBOUND` (desde él) |
| `phase` | `RESPONSE_STREAM` o `INBOUND_STREAM` |
| `body` | los bytes del marco en Base64 (RFC 4648, sin saltos de línea): marcos gRPC con prefijo de longitud, texto o binario de WebSocket, texto UTF-8 de SSE |
| `requestMethod`, `requestPath` | la petición que abrió el stream, cuando se conoce |
| `breakpointId` | el punto de interrupción que coincidió |

El cliente responde con un `StreamFrameDecisionDTO`: el mismo `correlationId`, una `action` de las cinco anteriores y un `body` en Base64 para `MODIFY` e `INJECT`.

### Cuándo el servidor libera un elemento retenido

Un cliente puede pedir que se le avise cuando el servidor pone fin a una retención sin su decisión: nombra la capacidad `breakpointReleased` al abrir el WebSocket, en una cabecera `X-MockServer-Capabilities` o en un parámetro de consulta `capabilities` (`/_mockserver_callback_websocket?capabilities=breakpointReleased`), entre otros nombres separados por comas. El servidor le envía entonces un `BreakpointReleasedDTO` por cada elemento así:

| Campo | Significado |
| --- | --- |
| `correlationId` | la petición, respuesta o marco retenido al que se refiere |
| `reason` | `TIMEOUT`: no llegó ninguna decisión dentro de `breakpointTimeoutMillis`, y el elemento siguió sin cambios; `STREAM_ENDED`: terminó el stream al que pertenecía un marco retenido, y el marco se descartó |
| `message` | lo mismo en palabras, como `The paused request was not resolved within the breakpoint timeout (1000 ms), so MockServer continued it unchanged.` |

Una decisión que el cliente envíe después para ese `correlationId` se ignora. A un cliente que no nombró la capacidad no se le envía nada, y el elemento sigue ofrecido allí.

## Límites

- **Tiempo.** Un intercambio o marco sobre el que nadie decide dentro de `breakpointTimeoutMillis` (30 segundos por defecto) sigue sin cambios, y una decisión enviada más tarde se ignora. Un cliente que lo pidió es avisado ([Cuándo el servidor libera un elemento retenido](#cuándo-el-servidor-libera-un-elemento-retenido)).
- **Cuántos.** Se retienen a la vez como máximo `breakpointMaxHeld` (`50` por defecto) intercambios y marcos, entre todas las fases; pasado eso, las nuevas coincidencias siguen sin pausar.
- **Desconexiones.** Cuando se cierra el WebSocket de un cliente, el servidor elimina sus puntos de interrupción y deja seguir todo lo retenido para él.
- **Hilos.** Retener un intercambio no bloquea ningún hilo del servidor; el resto del tráfico se atiende como siempre.
- **Vida útil.** Un punto de interrupción dura hasta que se elimina, su cliente se desconecta o el servidor se reinicia.
- **PHP.** El cliente PHP no tiene puntos de interrupción: no tiene un WebSocket en el que recibir los intercambios retenidos.

## Referencia

| Endpoint | Cuerpo | Responde |
| --- | --- | --- |
| `PUT /mockserver/breakpoint/matcher` | `httpRequest`, `phases`, `clientId`, y opcionalmente `skipCount`, `responseStatusCodeMin`, `responseStatusCodeMax`, `responseBodyContains` | `201` con el punto de interrupción y su `id`; `400` con el motivo |
| `GET` o `PUT /mockserver/breakpoint/matchers` | ninguno | `200`, `{"matchers": [...]}`, cada uno con los campos con los que se registró |
| `PUT /mockserver/breakpoint/matcher/remove` | `{"id": "..."}` | `200`, `{"status": "removed", "id": "..."}`; `404` para un id desconocido |
| `PUT /mockserver/breakpoint/matcher/clear` | ninguno | `200`, `{"status": "cleared", "count": 4}`, el número eliminado |

Lista y borra los puntos de interrupción registrados en esta página:

```bash
curl -s http://localhost:1080/mockserver/breakpoint/matchers
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher/clear
```

Los clientes tienen `listBreakpointMatchers()`, `removeBreakpointMatcher(id)` y `clearBreakpointMatchers()` (`list_breakpoint_matchers` y así sucesivamente en Python y Ruby).

| Propiedad | Variable de entorno | Por defecto | Significado |
| --- | --- | --- | --- |
| `breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | `30000` | Cuánto espera un intercambio o marco una decisión antes de seguir sin cambios. |
| `breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | `50` | Cuántos intercambios y marcos pueden retenerse a la vez. |

## Adónde ir después

| Para | Lee |
| --- | --- |
| ver cada petición y respuesta a medida que pasa | [Panel de control](dashboard.md) |
| responder a las peticiones desde tu propio código siempre, no solo al depurar | [Crear expectativas](creating-expectations.md) |
| hacer que los fallos ocurran al azar o por regla | [Pruebas de caos](chaos-testing.md) |
