# Callbacks

<!-- languages:begin -->
[English](../../../guide/callbacks.md) · [Русский](../../ru/guide/callbacks.md) · [中文](../../zh/guide/callbacks.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/callbacks.md: 75e3b9cf7049 -->

Un callback entrega una petición coincidente a código, que decide la respuesta: una función de tu prueba o una clase de
un plugin de callbacks que el servidor carga. Úsalo cuando ninguna respuesta fija, [plantilla](../../../guide/response-templates.md) o
[escenario](../../../guide/stateful-scenarios.md) pueda expresar la respuesta, por ejemplo cuando necesita un estado que guarda tu
prueba.

Los ejemplos simulan el servicio de inventario de [Primeros pasos](../../../guide/getting-started.md): `POST /inventory/42/reserve`
saca una unidad del artículo 42 del stock, y la prueba guarda la cuenta del stock.

## Responder desde una función de tu prueba

Los clientes de Java, JavaScript y Python pueden registrar una función como acción. El cliente abre un WebSocket hacia el
servidor, y el servidor envía por él cada petición coincidente y espera la respuesta de la función:

```mermaid
sequenceDiagram
    accTitle: Un callback de cierre responde a través del WebSocket de la prueba
    participant T as Tu prueba (cliente)
    participant M as mock-server
    participant C as Código bajo prueba
    T->>M: abre el WebSocket del callback
    T->>M: PUT /mockserver/expectation (acción: este WebSocket)
    C->>M: POST /inventory/42/reserve
    M->>T: la petición, por el WebSocket
    T-->>M: 201, desde tu función
    M-->>C: 201 Created
```

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import java.util.concurrent.atomic.AtomicInteger;
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);
AtomicInteger stock = new AtomicInteger(3);

mockServer
    .when(request().withMethod("POST").withPath("/inventory/42/reserve"))
    .respond(httpRequest ->
        stock.get() > 0
            ? response().withStatusCode(201).withBody("{\"inStock\": " + stock.decrementAndGet() + "}")
            : response().withStatusCode(409).withBody("{\"error\": \"sold out\"}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);
let stock = 3;

await mockServer.mockWithCallback(
  { method: 'POST', path: '/inventory/42/reserve' },
  (request) =>
    stock > 0
      ? { statusCode: 201, body: JSON.stringify({ inStock: --stock }) }
      : { statusCode: 409, body: '{"error": "sold out"}' }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)
stock = {"count": 3}

def reserve(request: HttpRequest) -> HttpResponse:
    if stock["count"] > 0:
        stock["count"] -= 1
        return HttpResponse(status_code=201, body=f'{{"inStock": {stock["count"]}}}')
    return HttpResponse(status_code=409, body='{"error": "sold out"}')

mock_server.when(
    HttpRequest(method="POST", path="/inventory/42/reserve")
).respond(reserve)
```

<!-- /tabs -->

La función recibe la petición como el modelo de petición del cliente y devuelve una respuesta; también puede crear más
expectativas, ya que se ejecuta en tu prueba con el cliente a mano. El callback vive mientras viva el WebSocket del
cliente: cuando termina el proceso de la prueba, la expectativa no tiene a quién preguntar. La acción que guarda el
cliente es un `httpResponseObjectCallback` que nombra su WebSocket; la API REST no puede crear una por sí sola.

El servidor mantiene como máximo `maxWebSocketExpectations` WebSockets de callback (por defecto `1500`); superado ese
límite se reemplazan los más antiguos ([Configuración](configuration.md)). En el cliente de Java cada expectativa con
callback tiene su propio cliente WebSocket, con pocos hilos; para una carga alta sobre un solo callback, aumenta
`webSocketClientEventLoopThreadCount` en la JVM de la prueba
(`ConfigurationProperties.webSocketClientEventLoopThreadCount(n)`). Es un ajuste del cliente, de modo que el servidor
lo ignora.

## Cambiar una petición reenviada

Una función también puede decidir cómo reenviar: recibe la petición y devuelve la petición que se enviará, y una segunda
función opcional recibe la petición enviada y la respuesta que volvió, y devuelve la respuesta que se dará.

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/.*"))
    .forward(
        httpRequest -> request()
            .withPath(httpRequest.getPath().getValue().replace("/inventory/", "/v2/stock/"))
            .withHeader("Host", "inventory.svc:8080"),
        (httpRequest, httpResponse) -> httpResponse.withHeader("X-Served-By", "inventory-v2")
    );
```

**JavaScript**

```javascript
await mockServer.mockWithForwardCallback(
  { path: '/inventory/.*' },
  (request) => ({
    ...request,
    path: request.path.replace('/inventory/', '/v2/stock/'),
    headers: { ...request.headers, Host: ['inventory.svc:8080'] },
  })
);
```

**Python**

```python
def to_v2(request: HttpRequest) -> HttpRequest:
    return HttpRequest(
        method=request.method,
        path=request.path.replace("/inventory/", "/v2/stock/"),
        headers={"Host": ["inventory.svc:8080"]},
    )

def mark(request: HttpRequest, response: HttpResponse) -> HttpResponse:
    return HttpResponse(
        status_code=response.status_code,
        headers={"X-Served-By": ["inventory-v2"]},
        body=response.body,
    )

mock_server.when(HttpRequest(path="/inventory/.*")).forward(to_v2, mark)
```

<!-- /tabs -->

El cliente de JavaScript acepta solo la función de petición. Para cambios que no necesitan código, una
[sobrescritura o un modificador](../../../guide/forward-actions.md) es más sencillo y no requiere una
conexión abierta.

## Responder desde un plugin de callbacks

Un callback de clase nombra una clase, y el servidor la ejecuta. Este servidor no ejecuta Java: las clases vienen de
**plugins de callbacks**, módulos nativos o WASM construidos con `mock-server-callback-sdk` que exportan clases por
nombre, de modo que el JSON de la expectativa nombra una clase como nombraría una de Java:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
  "httpResponseClassCallback": { "callbackClass": "com.example.inventory.ReserveCallback" }
}'
```

Arranca el servidor con los plugins listados en `mockserver.callbackPlugins` (`MOCKSERVER_CALLBACK_PLUGINS`), archivos o
directorios separados por `:`. La imagen ya lee `/libs` y `/extensions`, así que un plugin montado allí se carga (la
imagen estática carga plugins WASM, no nativos):

```bash nocheck
mock-server run -p 1080 -Dmockserver.callbackPlugins=inventory-callbacks.wasm
```

Los plugins se cargan al arrancar y cada uno se informa por stderr; uno que no se carga se informa y se omite. Un nombre
de clase que ningún plugin exporta no se encuentra, y las peticiones que la expectativa coincide reciben `404`, como
aquí, donde no hay ningún plugin cargado:

```bash status=404
curl -i -X POST http://localhost:1080/inventory/42/reserve
```

| Acción | La clase implementa | Recibe | Devuelve |
| --- | --- | --- | --- |
| `httpResponseClassCallback` | `ExpectationResponseCallback` | la petición | la respuesta |
| `httpForwardClassCallback` | `ExpectationForwardCallback` | la petición | la petición que se reenvía |
| `httpForwardClassCallback` | `ExpectationForwardAndResponseCallback` | la petición; luego la petición enviada y la respuesta | la petición que se reenvía; luego la respuesta que se da |

En Java, `.respond(callback("..."))` y `.forward(callback("..."))` (`HttpClassCallback.callback`) las crean; cualquier
cliente puede enviar el JSON. [Plugins de callbacks](../../../callback-plugins.md) muestra cómo escribir y construir
uno, y cómo se registra el error de un callback; el lanzador de Java para pruebas dentro de la JVM pasa sus plugins de la
misma manera ([Lanzador de Java](../../../java-launcher.md)).

## Referencia

| Acción | La crea | La responde |
| --- | --- | --- |
| `httpResponseObjectCallback` | un callback de función del cliente (`respond(fn)`, `mockWithCallback`) | tu función, por el WebSocket del cliente |
| `httpForwardObjectCallback` | un callback de reenvío del cliente (`forward(fn)`, `mockWithForwardCallback`) | tus funciones, por el WebSocket del cliente |
| `httpResponseClassCallback` | `{ "callbackClass": "..." }` | una clase de un plugin de callbacks |
| `httpForwardClassCallback` | `{ "callbackClass": "..." }` | una clase de un plugin de callbacks |

Toda acción de callback admite un `delay`, fijo o [obtenido de una distribución](../../../guide/response-actions.md).
