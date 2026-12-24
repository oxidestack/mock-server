# Primeros pasos con el proxy

<!-- languages:begin -->
[English](../../../guide/proxy.md) · [Русский](../../ru/guide/proxy.md) · [中文](../../zh/guide/proxy.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/proxy.md: 62a84392988e -->

mock-server puede situarse como proxy entre tu código y los servicios reales a los que llama. Cada petición pasa al
servicio real, y el servidor graba la petición y la respuesta que volvió. Así puedes ver lo que tu código envía de verdad,
verificarlo en una prueba y convertir la grabación en expectativas que responden sin el servicio real. Esta página pone el
servidor en el camino una vez y recorre cada uno de esos usos.

```mermaid
sequenceDiagram
    accTitle: mock-server como proxy entre el código bajo prueba y el servicio de inventario
    accDescr: El código envía su petición a mock-server, que la reenvía al servicio de inventario real, graba la petición y la respuesta y devuelve la respuesta.
    participant C as Código bajo prueba
    participant M as mock-server
    participant I as Servicio de inventario
    C->>M: GET /inventory/42
    Note over M: ninguna expectativa coincide
    M->>I: GET /inventory/42
    I-->>M: 200 OK, el nivel de stock
    Note over M: graba la petición y la respuesta
    M-->>C: 200 OK, el nivel de stock
```

Los ejemplos de esta página, y de las demás páginas sobre proxy, siguen un único servicio de pedidos. Pregunta a un servicio
de inventario cuántas unidades de un artículo hay en stock (`GET /inventory/42`); aquí mock-server está entre los dos.

## Arrancar el servidor y un servicio al que hacer proxy

Arranca el servidor como en [Primeros pasos](getting-started.md):

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.4.1
```

Un solo puerto, `1080`, lo recibe todo: las peticiones que hay que simular, las que hay que pasar por el proxy y las del plano
de control bajo `/mockserver/`, por HTTP, HTTPS, HTTP/2 y SOCKS por igual, de modo que la dirección que tu código usa como
proxy es aquella a la que tus pruebas envían las expectativas.

Para seguir los ejemplos sin un servicio de inventario real, arranca un segundo servidor en el puerto `8081` que lo sustituya
y dale el artículo 42:

```sh
docker run -d --rm --name inventory -p 8081:1080 quay.io/oxidestack/mock-server:9.4.1
curl -s -X PUT http://localhost:8081/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

A partir de aquí, `localhost:8081` es «el servicio real». Con uno propio, usa su dirección.

## Enviar una petición a través del proxy

Indica a `curl` que use el servidor como proxy HTTP y pide al servicio de inventario el artículo 42. La petición llega al
servicio a través del proxy y la respuesta vuelve sin cambios (la comprobación de los ejemplos no tiene ningún servicio en el
puerto 8081, así que no ejecuta este bloque):

```bash nocheck
curl -i -x http://localhost:1080 http://localhost:8081/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 27

{"sku": "42", "inStock": 3}
```

Ninguna expectativa coincidió con la petición, así que el servidor la reenvió al host que nombra su URL. Es el comportamiento
por defecto: una petición a otro host con la que no coincide ninguna expectativa se envía allí por el proxy, y una dirigida al
propio servidor recibe `404 Not Found`. Un host inalcanzable recibe `502 Bad Gateway`.

Tu propio código se apunta al proxy del mismo modo, mediante su cliente HTTP, su JVM o el sistema operativo, sin cambiar a qué
llama. En un mismo puerto hay tres clases de proxy:

| Clase | Cómo llega el cliente a él | Cambio en el cliente |
| --- | --- | --- |
| **Proxy web** (HTTP, y HTTPS mediante `CONNECT`) | el ajuste de proxy del cliente, `HTTP_PROXY` y `HTTPS_PROXY` | su ajuste de proxy |
| **Proxy SOCKS** (SOCKS4 y SOCKS5) | el ajuste SOCKS del cliente, de la JVM o del sistema | su ajuste SOCKS |
| **Redirección de puertos** | el cliente llama al servidor como si fuera el servicio | su URL base, o una entrada en `/etc/hosts` |

[Configurar el sistema bajo prueba](configuring-sut.md) muestra cada una para los clientes HTTP habituales, la JVM y macOS.

## Ver lo que ha pasado

Cada petición que pasa por el proxy se graba con la respuesta que obtuvo. Recupéralas, cada petición con su respuesta:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/42" }'
```

El panel, en `http://localhost:1080/mockserver/dashboard`, muestra el mismo tráfico a medida que llega.
[Depuración del tráfico con proxy](debugging-proxied-traffic.md) trata ambos, y la exportación del tráfico como HAR o como
comandos `curl`; [Latencia de red](network-latency.md) muestra adónde fue el tiempo de cada petición.

## Verificar lo que envió tu código

Una prueba puede verificar las peticiones con proxy exactamente como verifica las simuladas. Esta comprueba que el servicio de
pedidos pidió el artículo 42 una vez, y que la petición llegó al servicio real y no a una expectativa:

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-42", "priority": 5, "httpRequest": {"path": "/inventory/42", "headers": {"X-Stand-In": ["true"]}}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-42", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"headers": {"Host": ["localhost:1080"], "X-Stand-In": ["true"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "stand-in-42"}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "forward-42"}'
-->

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.verify.Verification.verification;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.Disposition;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1))
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// at least once and at most once, forwarded or mocked
await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

# forwarded or mocked
mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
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

Como el servidor también grabó lo que respondió el servicio de inventario, una verificación puede comprobar también la
respuesta: que el servicio respondió `200`, o que su cuerpo casa con un esquema JSON. [Verificación de peticiones con
proxy](proxy-verification.md) lo explica, junto con el campo `disposition`.

## Reproducir sin el servicio real

Una grabación se convierte en expectativas: cada petición grabada es un matcher de petición y la respuesta que obtuvo es la
acción. Convierte en una sola llamada todo lo que grabó el proxy en expectativas activas:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/recordings/promote
```

Desde entonces el servidor responde a esas peticiones por sí mismo, y el servicio sustituto puede irse:

```sh
docker stop inventory
```

[Grabar y reproducir](record-and-replay.md) trata la grabación en una sola llamada, la fusión de una grabación en unas pocas
expectativas reutilizables y su exportación como JSON o como código para tu cliente.

## Simular algunas peticiones y pasar el resto por el proxy

Las expectativas tienen prioridad sobre el proxy. Añade una para la petición que quieras controlar, y todas las demás
siguen yendo al servicio real. Para ver cómo se comporta el servicio de pedidos cuando el artículo 42 está agotado, mientras
todos los demás artículos vienen del inventario real:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 0}"
  },
  "priority": 10
}
```

[Aislar un único servicio](isolating-single-service.md) va más allá: dirige un servicio a una copia que se ejecuta en tu
máquina y el resto a un entorno compartido, y alterna entre solo simular, pasar por el proxy las peticiones sin coincidencia
y capturar todo el tráfico (`SIMULATE`, `SPY`, `CAPTURE`).

## Cómo trata el servidor el tráfico con proxy

### HTTPS

Un cliente HTTPS envía `CONNECT inventory.example.com:443` y luego habla TLS a través del túnel. El servidor responde él mismo
al TLS, con un certificado para `inventory.example.com` que firma con su propia autoridad de certificación (CA), de modo que
puede leer y grabar el tráfico, y abre su propia conexión TLS con el servicio real. El cliente debe confiar en esa CA. El
servidor la entrega, con los ajustes de proxy para las herramientas habituales, en `/mockserver/proxyConfiguration`:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

Después apunta el cliente a ella, por ejemplo `curl --cacert mock-server-ca.pem -x http://localhost:1080 https://...`, o
`SSL_CERT_FILE`, `NODE_EXTRA_CA_CERTS` y `REQUESTS_CA_BUNDLE` para la mayoría de los entornos de ejecución. La clave privada
de la CA incorporada es pública; para cualquier uso compartido, arranca el servidor con `run --proxy-setup` para crear una CA
propia ([TLS](tls.md)).

### HTTP/2

Un cliente puede hablar HTTP/2 con el servidor sobre TLS. Por defecto el servidor reenvía cada petición por HTTP/1.1; dos
[propiedades de configuración](configuration.md) lo cambian:

| Propiedad | Por defecto | Qué hace |
| --- | --- | --- |
| `forwardProxyHttp2Enabled` | `false` | una petición que llegó por HTTP/2 se reenvía por HTTP/2 |
| `forwardProxyHttp2Upgrade` | `false` | cada reenvío por TLS ofrece HTTP/2 al servicio, con vuelta a HTTP/1.1 |

HTTP/2 hacia el servicio se negocia solo sobre TLS; el HTTP en claro se reenvía siempre por HTTP/1.1. Activa
`forwardProxyHttp2Upgrade` para un servicio que retiene el principio de una respuesta en streaming por HTTP/1.1.

### WebSockets

Una actualización a WebSocket (`Upgrade: websocket`) con la que no coincide ninguna expectativa WebSocket se retransmite al
servicio real, por `ws` o `wss`. El cliente recibe la respuesta de handshake del servicio, con sus cabeceras `Set-Cookie` y
el subprotocolo acordado pero sin cabeceras de nivel de conexión como `Keep-Alive` y `Proxy-*`; las extensiones, como la
compresión, no se negocian a través de la retransmisión. Después las tramas fluyen en ambos sentidos hasta que una de las
partes cierra. El servidor graba la conexión y sus tramas (texto, binarias, ping, pong, close), hasta
`webSocketProxyMaxRecordedFrames` tramas por conexión (`1000`; `0` graba solo el handshake). Esto cubre las actualizaciones
HTTP/1.1 sobre conexiones en claro y TLS.

Un servicio cuyo handshake elige un subprotocolo que el cliente no ofreció se rechaza: el cliente recibe `502`. Una trama
con el bit de máscara equivocado (las del cliente van enmascaradas, las del servicio no) no se retransmite: su emisor se
cierra con `1002` (error de protocolo) y la otra parte con `1001` (salida).

### Respuestas comprimidas

El servidor pasa al servicio el `Accept-Encoding` del cliente, en su orden y con sus valores `q`, omitiendo las codificaciones
que él mismo no puede descomprimir: descomprime `gzip`, `deflate`, `snappy` y `zstd`, no `br`. A un cliente que no envía
`Accept-Encoding` no se le envía ninguno, y cuando no queda ninguna de sus codificaciones, se pide `identity` al servicio. Una
respuesta comprimida con una de esas codificaciones se graba legible y se pasa al cliente descomprimida, sin su cabecera
`Content-Encoding` y con la cabecera `Vary` del servicio.

### Peticiones de herramientas de IA

Los asistentes de programación y las bibliotecas de IA envían peticiones HTTPS a APIs de modelos y a servidores MCP;
[Inspección del tráfico de agentes de IA](ai-traffic-inspection.md) explica cómo hacer que cada uno pase por el proxy.

## Adónde ir después

| Para | Lee |
| --- | --- |
| apuntar un cliente HTTP, la JVM o macOS al proxy | [Configurar el sistema bajo prueba](configuring-sut.md) |
| convertir una grabación en expectativas o en código de cliente | [Grabar y reproducir](record-and-replay.md) |
| verificar las peticiones con proxy y las respuestas que obtuvieron | [Verificación de peticiones con proxy](proxy-verification.md) |
| inspeccionar, exportar y compartir el tráfico grabado | [Depuración del tráfico con proxy](debugging-proxied-traffic.md) |
| encontrar adónde fue el tiempo de una petición lenta | [Latencia de red](network-latency.md) |
| ejecutar un servicio en local y pasar el resto por el proxy | [Aislar un único servicio](isolating-single-service.md) |
| cambiar cómo reenvía el servidor: tiempos de espera, reintentos, proxies ascendentes | [Configuración](configuration.md) |
