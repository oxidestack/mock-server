# Reenviar peticiones

<!-- languages:begin -->
[English](../../../guide/forward-actions.md) · [Русский](../../ru/guide/forward-actions.md) · [中文](../../zh/guide/forward-actions.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/forward-actions.md: 2373b5509ce0 -->

Una acción de reenvío envía una petición coincidente a otro servicio y devuelve la respuesta de ese servicio. Úsala para
simular algunos endpoints de un servicio mientras el resto llega al real, para apuntar una petición a otro entorno o
para cambiar una petición o su respuesta por el camino. Esta página cubre el reenvío tal cual, con cambios, mediante una
plantilla y con una alternativa para cuando el servicio falla.

```mermaid
sequenceDiagram
    accTitle: Una acción de reenvío pasa una petición al servicio real
    participant C as Código bajo prueba
    participant M as mock-server
    participant R as inventory.svc:8080
    C->>M: GET /inventory/42
    Note over M: coincide una expectativa con una acción de reenvío
    M->>R: GET /inventory/42 (cambiada, si la acción lo indica)
    R-->>M: 200 OK
    M-->>C: 200 OK (cambiada, si la acción lo indica)
```

Los ejemplos envían las peticiones de inventario de [Primeros pasos](getting-started.md) al servicio de inventario real,
que funciona en `inventory.svc:8080`. El servidor registra las peticiones reenviadas con las respuestas que obtuvieron,
de modo que puedes [verificarlas](verification.md) y [recuperarlas](debugging.md) como cualquier otra.

## Reenviar una petición tal como llegó

Un `httpForward` nombra el `host`, el `port` y el `scheme` (`HTTP` o `HTTPS`, por defecto `HTTP`) al que enviar la
petición. La petición va sin cambios: mismo método, ruta, consulta, cabeceras y cuerpo.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.model.HttpForward;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/.*"))
    .forward(
        forward()
            .withHost("inventory.svc")
            .withPort(8080)
            .withScheme(HttpForward.Scheme.HTTP)
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ path: '/inventory/.*' })
  .forward({ host: 'inventory.svc', port: 8080, scheme: 'HTTP' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/.*")
).forward(
    HttpForward(host="inventory.svc", port=8080, scheme="HTTP")
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/.*" },
  "httpForward": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
}'
```

<!-- /tabs -->

Da una prioridad más alta a una expectativa que responde por sí misma a un artículo, y ese artículo queda simulado
mientras todos los demás van al servicio real ([Orden de coincidencia](creating-expectations.md)). Un reenvío cuyo destino
lleva de vuelta a este servidor, donde la petición vuelve a coincidir con el mismo reenvío, se detiene tras
`forwardLoopMaxHops` saltos (10) con una respuesta de error que lo indica ([Configuración](configuration.md)).

Una petición con la que no coincide ninguna expectativa, y cuya cabecera `Host` nombra un host distinto de este servidor,
se envía por proxy a ese host; un host que no se puede resolver recibe `502`. Ejecutar el servidor como proxy está en
[Primeros pasos con el proxy](proxy.md).

## Cambiar la petición o la respuesta

Un `httpOverrideForwardedRequest` reenvía una petición cambiada. Su `requestOverride` contiene los campos que se
sustituyen, con la forma de los campos de un comparador de peticiones, y `socketAddress` para indicar adónde enviarla; su
`responseOverride` contiene campos que se sustituyen en la respuesta. Este envía las peticiones de existencias a la nueva
ruta del servicio y marca la respuesta:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpOverrideForwardedRequest.forwardOverriddenRequest;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.model.SocketAddress;

mockServer
    .when(request().withPath("/inventory/42"))
    .forward(
        forwardOverriddenRequest(
            request()
                .withPath("/v2/stock/42")
                .withSocketAddress("inventory.svc", 8080, SocketAddress.Scheme.HTTP),
            response().withHeader("X-Served-By", "inventory-v2")
        )
    );
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .forward({
    requestOverride: {
      path: '/v2/stock/42',
      socketAddress: { host: 'inventory.svc', port: 8080, scheme: 'HTTP' },
    },
    responseOverride: { headers: { 'X-Served-By': ['inventory-v2'] } },
  });
```

**Python**

```python
from mockserver import HttpOverrideForwardedRequest, SocketAddress

mock_server.when(HttpRequest(path="/inventory/42")).forward(
    HttpOverrideForwardedRequest(
        request_override=HttpRequest(
            path="/v2/stock/42",
            socket_address=SocketAddress(host="inventory.svc", port=8080, scheme="HTTP"),
        ),
        response_override=HttpResponse(headers={"X-Served-By": ["inventory-v2"]}),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "path": "/v2/stock/42",
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "responseOverride": { "headers": { "X-Served-By": ["inventory-v2"] } }
  }
}'
```

<!-- /tabs -->

Los campos que la sustitución no nombra conservan los valores de la petición o de la respuesta; las cabeceras nombradas en
una sustitución reemplazan las del mismo nombre. Sin `socketAddress`, la petición va al host que nombra su cabecera
`Host`, así que una sustitución también puede cambiar solo esa cabecera: `"headers": { "Host": ["inventory.svc:8080"] }`.
En el JSON, `httpRequest` y `httpResponse` se aceptan como otros nombres de `requestOverride` y `responseOverride`.

### Añadir, reemplazar o eliminar partes

`requestModifier` y `responseModifier` editan la petición y la respuesta en lugar de sustituir campos: `add`, `replace` y
`remove` cabeceras y cookies (y, para la petición, parámetros de consulta), y reescriben la `path` de la petición con una
expresión regular y una sustitución. `replace` cambia solo lo que la petición o la respuesta ya tiene: un nombre que no
lleva no se añade.

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "requestModifier": {
      "path": { "regex": "^/inventory/(.+)$", "substitution": "/v2/stock/$1" },
      "headers": {
        "add": { "X-Caller": ["checkout-tests"] },
        "replace": { "Authorization": ["Bearer test-token"] },
        "remove": ["Cookie"]
      },
      "queryStringParameters": { "add": { "warehouse": ["LON"] } }
    },
    "responseModifier": {
      "headers": { "remove": ["Set-Cookie"] }
    }
  }
}
```

Primero se aplica la sustitución y después el modificador, así que un modificador puede editar lo que fijó la sustitución.

Una cabecera cuyo nombre o valor contenga un retorno de carro, un salto de línea o un byte NUL no se puede escribir en una petición, porque el valor iniciaría otra cabecera. El reenvío registra un ERROR `exception encoding request` y envía solo la línea de petición, sin cabeceras ni cuerpo, como hace MockServer.

### Construir la respuesta a partir de la real

Un `responseTemplate` en la sustitución genera la respuesta con una plantilla Velocity o Mustache que lee tanto la
`request` original como la `response` del servicio ([Plantillas de respuesta](response-templates.md)). Debe generar una
respuesta como JSON:

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "responseTemplate": {
      "templateType": "VELOCITY",
      "template": "{ \"statusCode\": $response.statusCode, \"headers\": { \"X-Requested-Path\": [ \"$!request.path\" ] }, \"body\": \"in stock: $!response.body\" }"
    }
  }
}
```

Una plantilla que genera algo que no es una respuesta responde `500`, con el motivo.

## Construir la petición reenviada con una plantilla

Un `httpForwardTemplate` genera la petición que se envía con una plantilla Velocity o Mustache que lee la petición
recibida. La petición generada va al host que nombra su cabecera `Host`, o a su `socketAddress`. Este quita el prefijo
`/legacy` de cada ruta:

```json expectation
{
  "httpRequest": { "path": "/legacy/.*" },
  "httpForwardTemplate": {
    "templateType": "VELOCITY",
    "template": "{ \"method\": \"$!request.method\", \"path\": \"$!request.path.substring(7)\", \"headers\": { \"Host\": [ \"inventory.svc:8080\" ] } }",
    "responseOverride": { "headers": { "X-Rewritten": ["true"] } }
  }
}
```

Una plantilla de reenvío también puede llevar `responseOverride` y `responseModifier`, aplicados a la respuesta como se
ha explicado, y un `delay`. Las plantillas `JAVASCRIPT` necesitan un motor de JavaScript, que este servidor no tiene: una
expectativa así responde `500`.

## Retrasar la respuesta reenviada

Cada acción de reenvío admite un `delay`, fijo o extraído de una distribución, como el [de una respuesta](response-actions.md),
para añadir latencia al servicio real:

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "delay": { "timeUnit": "MILLISECONDS", "distribution": { "type": "LOG_NORMAL", "median": 200, "p99": 800 } }
  }
}
```

## Responder con una alternativa cuando el servicio falla

Un `httpForwardWithFallback` reenvía como lo hace `httpForward` y responde con `fallbackResponse` cuando el servicio
responde uno de los `fallbackOnStatusCodes` (por defecto: de `500` a `599`) o, con `fallbackOnTimeout` (por defecto
`true`), cuando no se le puede alcanzar o no responde a tiempo. Úsalo para seguir trabajando contra un servicio que a
veces está caído, o para probar qué hace el código bajo prueba con una respuesta en caché. (El restablecimiento elimina
los reenvíos creados antes, que de otro modo coincidirían primero.)

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpForwardWithFallback": {
    "httpForward": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" },
    "fallbackResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3, \"cached\": true}" },
    "fallbackOnStatusCodes": [502, 503, 504],
    "fallbackOnTimeout": true
  }
}'
```

`inventory.svc` no se puede alcanzar desde aquí, así que responde la alternativa:

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku": "42", "inStock": 3, "cached": true}
```

## Dejar que decida el código

Un reenvío también puede decidirlo una función de tu prueba (un callback de cierre) o un plugin de callback cargado por
el servidor: [Callbacks](callbacks.md). Para inyectar fallos en el tráfico reenviado, consulta
[Pruebas de caos](chaos-testing.md); para enviar además copias de una petición a otros servicios, consulta
[Acciones antes y después](before-and-after-actions.md).

## Referencia

| Acción | Campos |
| --- | --- |
| `httpForward` | `host`, `port`, `scheme` (`HTTP`, `HTTPS`), `delay` |
| `httpOverrideForwardedRequest` | `requestOverride` (o `httpRequest`) con `socketAddress`, `requestModifier`, `responseOverride` (o `httpResponse`), `responseModifier`, `responseTemplate`, `delay` |
| `httpForwardTemplate` | `templateType` (`VELOCITY`, `MUSTACHE`), `template`, `responseOverride`, `responseModifier`, `delay` |
| `httpForwardWithFallback` | `httpForward`, `fallbackResponse`, `fallbackOnStatusCodes`, `fallbackOnTimeout`, `delay` |

Un modificador:

| Campo | Contiene |
| --- | --- |
| `path` | `regex` y `substitution` (`$1` para el primer grupo); solo petición |
| `headers`, `cookies`, `queryStringParameters` | `add` (nombre a valores), `replace` (nombre a valores), `remove` (lista de nombres); los parámetros de consulta solo para la petición |
