# Aislar un solo servicio

<!-- languages:begin -->
[English](../../../guide/isolating-single-service.md) · [Русский](../../ru/guide/isolating-single-service.md) · [中文](../../zh/guide/isolating-single-service.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/isolating-single-service.md: 5c8e034a191e -->

A veces quieres ejecutar un servicio en tu máquina, en un depurador, mientras todo aquello con lo que habla y todo lo que habla con él permanece en un entorno compartido. mock-server puede situarse delante de ese entorno y enrutar según la petición: las peticiones de tu servicio van a la copia de tu máquina y todas las demás peticiones siguen hacia el entorno. Esta página lo configura y después trata los modos de funcionamiento, que deciden qué pasa con las peticiones que ninguna regla compara.

## La configuración

El ejemplo es una tienda web de una sola página. El navegador carga la página y sus scripts desde un servidor web, y desde ellos llama a dos servicios: el servicio de inventario bajo `/api/inventory/` y el servicio de pedidos bajo `/api/orders/`. Los tres se ejecutan en un entorno de pruebas compartido tras `shop-qa.example.com`. Quieres depurar el servicio de inventario: ejecutarlo en tu máquina en el puerto `8080` y dejar el resto donde está.

```mermaid
flowchart LR
    accTitle: mock-server enruta un servicio a una copia local y el resto al entorno de pruebas
    B[Navegador] --> M[mock-server en localhost:1080]
    M -->|/api/inventory/...| L[Servicio de inventario en tu depurador, localhost:8080]
    M -->|todo lo demás| Q[shop-qa.example.com:443]
    Q --> W[Servidor web: página y scripts]
    Q --> O[Servicio de pedidos]
```

Apunta el navegador a `http://localhost:1080` en lugar de al entorno, y da al servidor dos reglas de reenvío.

## Enrutar un servicio a tu máquina

Una **acción de reenvío** envía una petición coincidente a otro host y puerto, y devuelve la respuesta. Dos expectativas (expectations) crean las rutas: una reenvía `/api/inventory/` a tu máquina por HTTP, y otra, con menor prioridad, reenvía todo lo demás al entorno por HTTPS. Se prueba primero la de mayor prioridad, así que tu servicio recibe sus peticiones y la regla general recibe el resto.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.matchers.TimeToLive;
import org.mockserver.matchers.Times;
import org.mockserver.model.HttpForward;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

// the inventory service: to the copy in your debugger
mockServer
    .when(request().withPath("/api/inventory/.*"), Times.unlimited(), TimeToLive.unlimited(), 10)
    .forward(forward().withHost("127.0.0.1").withPort(8080).withScheme(HttpForward.Scheme.HTTP));

// everything else: to the test environment
mockServer
    .when(request().withPath("/.*"))
    .forward(forward().withHost("shop-qa.example.com").withPort(443).withScheme(HttpForward.Scheme.HTTPS));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// the inventory service: to the copy in your debugger
await mockServer.mockAnyResponse({
  httpRequest: { path: '/api/inventory/.*' },
  httpForward: { host: '127.0.0.1', port: 8080, scheme: 'HTTP' },
  priority: 10,
});

// everything else: to the test environment
await mockServer.mockAnyResponse({
  httpRequest: { path: '/.*' },
  httpForward: { host: 'shop-qa.example.com', port: 443, scheme: 'HTTPS' },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward

mock_server = MockServerClient("localhost", 1080)

# the inventory service: to the copy in your debugger
mock_server.when(HttpRequest(path="/api/inventory/.*"), priority=10).forward(
    HttpForward(host="127.0.0.1", port=8080, scheme="HTTP")
)

# everything else: to the test environment
mock_server.when(HttpRequest(path="/.*")).forward(
    HttpForward(host="shop-qa.example.com", port=443, scheme="HTTPS")
)
```

**REST API**

```bash status=201
# the inventory service: to the copy in your debugger
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/api/inventory/.*" },
  "httpForward": { "host": "127.0.0.1", "port": 8080, "scheme": "HTTP" },
  "priority": 10
}'

# everything else: to the test environment
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/.*" },
  "httpForward": { "host": "shop-qa.example.com", "port": 443, "scheme": "HTTPS" }
}'
```

<!-- /tabs -->

Ambas responden cualquier número de veces mientras el servidor se ejecute. Cada petición se registra por el camino, de modo que el panel de control (`/mockserver/dashboard`) muestra qué envió el navegador a qué servicio, y una prueba puede verificarlo ([Verificar peticiones por proxy](../../../guide/proxy-verification.md)). El plano de control permanece en `/mockserver/` y nunca se reenvía.

Arranca el servidor con su imagen o binario, como en [Primeros pasos](../../../guide/getting-started.md), antes de crear las reglas: no existe un lanzador que lo arranque desde un script de Node.js. Para enrutar más servicios, añade una regla por prefijo de ruta; para cambiar el servicio depurado, borra su regla ([Borrar y reiniciar](clearing-and-resetting.md)) y añade otra.

### Rutas en la configuración

Las mismas rutas pueden fijarse al arrancar, sin expectativa, como [asignaciones proxyPass](configuration.md): cada una reenvía un prefijo de ruta a una URL de destino, gana el primer prefijo coincidente, y las expectativas se prueban primero, de modo que una prueba aún puede simular una sola llamada.

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_PROXY_PASS='[{"pathPrefix": "/api/inventory/", "targetUri": "http://host.docker.internal:8080/api/inventory/"}, {"pathPrefix": "/", "targetUri": "https://shop-qa.example.com/"}]' \
  quay.io/oxidestack/mock-server:9.2.1
```

## Simular algunas llamadas y dejar pasar el resto

Una expectativa de reenvío por ruta dice exactamente adónde va cada petición. Cuando la mayoría de las peticiones deban llegar sin más al servicio real, escribe expectativas solo para las llamadas que quieras cambiar y deja que el servidor haga de proxy de toda petición que ninguna expectativa compare. Que lo haga o no lo decide el **modo de funcionamiento**:

| Modo | Una petición que una expectativa compara | Una petición que nada compara | Para |
| --- | --- | --- | --- |
| `SIMULATE` | recibe la acción de la expectativa | `404 Not Found` | una prueba solo contra expectativas |
| `SPY` | recibe la acción de la expectativa | se envía por proxy al host que nombra y se registra | simular unas pocas llamadas y dejar pasar el resto |
| `CAPTURE` | recibe la acción de la expectativa | se envía por proxy al host que nombra y se registra | grabar todo el tráfico, normalmente sin expectativas, para reproducirlo más tarde |

`SPY` y `CAPTURE` se comportan igual; el nombre indica lo que pretendes hacer. Los tres establecen una sola propiedad, `attemptToProxyIfNoMatchingExpectation`, que está activada por defecto, así que un servidor nuevo está en modo `SPY`. Una petición llega al servidor como petición de proxy (mediante el ajuste de proxy de un cliente, un túnel `CONNECT` o SOCKS) cuando nombra otro host; una dirigida al propio servidor no tiene adónde ir y recibe `404` en todos los modos. El reenvío de puertos (`proxyRemoteHost`) y las asignaciones proxyPass reenvían en todos los modos, `SIMULATE` incluido.

Cambia el modo en cualquier momento, sin reiniciar:

<!-- tabs -->

**Java**

```java
import org.mockserver.mock.MockMode;

mockServer.setMode(MockMode.SIMULATE);
```

**JavaScript**

```javascript
await mockServer.setMode('SIMULATE');
```

**Python**

```python
from mockserver import MockMode

mock_server.set_mode(MockMode.SIMULATE)
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/mode?mode=SIMULATE"
```

<!-- /tabs -->

El servidor responde con el modo en el que está ahora; un modo desconocido recibe `400`. Consulta el actual en cualquier momento:

```bash
curl -s http://localhost:1080/mockserver/mode
```

```json
{"mode":"SIMULATE","proxyUnmatchedRequests":false}
```

`proxyUnmatchedRequests` indica si las peticiones sin coincidencia pasan por el proxy: `true` en `SPY` y `CAPTURE`. `GET` informa del último modo establecido, mientras la propiedad siga concordando con él; un `PUT /mockserver/configuration` también puede cambiar la propiedad. Lo que `CAPTURE` grabó vuelve como expectativas, listas para reproducirse ([Grabar y reproducir](../../../guide/record-and-replay.md)).
