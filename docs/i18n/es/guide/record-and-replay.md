# Grabar y reproducir

<!-- languages:begin -->
[English](../../../guide/record-and-replay.md) · [Русский](../../ru/guide/record-and-replay.md) · [中文](../../zh/guide/record-and-replay.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/record-and-replay.md: 5f6446a93fcb -->

Graba una vez lo que responde un servicio real y deja que mock-server responda a las mismas peticiones a partir de la
grabación, con el servicio apagado. Una grabación reproducida es rápida, funciona sin conexión y da las mismas respuestas en
cada ejecución, pase lo que pase con el servicio o sus datos. Como la grabación es una lista de expectativas corrientes, en
JSON o como código para tu cliente, puedes leerla, editarla cuando cambie la API y guardarla en el control de versiones junto
a las pruebas.

```mermaid
flowchart LR
    accTitle: Grabar el tráfico una vez y reproducirlo como expectativas
    A[Pasar el tráfico por el proxy al servicio real] --> B[Peticiones y respuestas grabadas]
    B --> C[Promover a expectativas activas]
    B --> D[Recuperar como JSON o código de cliente]
    D --> E[Cargarlas en una prueba o al arrancar]
    C --> F[Reproducir con el servicio apagado]
    E --> F
```

Los ejemplos siguen el servicio de pedidos de [Primeros pasos con el proxy](proxy.md): pide el artículo 42 al servicio de
inventario, aquí un sustituto en `localhost:8081`.

<!-- example-env: MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY=/tmp -->

## Grabar un servicio en una sola llamada

Indica al servidor dónde está el servicio real y reenviará allí cada petición con la que no coincida ninguna expectativa y
grabará la petición y la respuesta. Lo hace una única llamada de recuperación con `forwardUnmatchedTo`:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&forwardUnmatchedTo=http://localhost:8081"
```

La llamada responde con lo grabado hasta ahora, una lista vacía. Ahora ejecuta el código bajo prueba, o tu suite de pruebas,
contra `http://localhost:1080` en lugar del servicio. Aquí lo sustituyen dos peticiones del artículo 42 (la comprobación de
los ejemplos no tiene ningún servicio en el puerto 8081, así que no ejecuta este bloque):

```bash nocheck
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/42
```

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{"proxyRemoteHost": ""}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "priority": 5, "httpRequest": {"path": "/inventory/.*", "headers": {"X-Stand-In": ["true"]}}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/.*"}, "httpOverrideForwardedRequest": {"httpRequest": {"headers": {"Host": ["localhost:1080"], "X-Stand-In": ["true"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "stand-in"}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "forward"}'
-->

Cada petición que pasó es ahora una **expectativa grabada**: la petición como matcher, la respuesta del servicio como su
respuesta. Pídelas:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS"
```

`forwardUnmatchedTo` admite un host (`localhost`), un host y puerto (`localhost:8081`) o una URL (`https://api.example.com`,
puerto 443; `http://...`, puerto 80). El servidor comprueba el host con la misma protección de redes privadas y metadatos de
la nube que cualquier reenvío ([Configuración](configuration.md)) antes de conectar: un host bloqueado responde `403`, un
valor mal formado `400`, y ninguno cambia nada. Con la autorización del plano de control activada, la llamada necesita un rol
que pueda cambiar expectativas.

La llamada establece las propiedades `proxyRemoteHost` y `proxyRemotePort`, así que el servidor sigue reenviando las
peticiones sin coincidencia hasta que lo desactives; un restablecimiento no lo hace. Desactívalo cuando hayas grabado lo
suficiente:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{ "proxyRemoteHost": "" }'
```

Cualquier manera de poner el servidor en el camino graba igual: el ajuste de proxy de un cliente, la redirección de puertos o
una acción de reenvío ([Configurar el sistema bajo prueba](configuring-sut.md)).

## Reproducir la grabación

### Promoverla a expectativas activas

Una llamada convierte la grabación en expectativas activas en el servidor en ejecución:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/recordings/promote
```

El servidor responde `201 Created` con las expectativas que añadió. Por el camino enmascara las credenciales (la cabecera
`Authorization` y otros secretos), fusiona las peticiones repetidas (`consolidate`) y generaliza los valores volátiles
(`parameterize`), como describe [Convertir una grabación en expectativas reutilizables](#convertir-una-grabación-en-expectativas-reutilizables);
cada una de las expectativas responde cualquier número de veces. Añade `?consolidate=false` o `?parameterize=false` para
omitir un paso, y envía un matcher de petición como cuerpo para promover solo una parte de la grabación:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/recordings/promote -d '{ "path": "/inventory/.*" }'
```

Un cuerpo de petición grabado como JSON se guarda como el texto compacto que vio el servidor (`{"a":1}`), y se compara como ese texto: una petición repetida con el mismo JSON y otros espacios (`{ "a": 1 }`) recibe 404.

Ahora el servicio puede irse. El artículo 42 viene de la grabación:

```bash
curl -i http://localhost:1080/inventory/42
```

### Guardarla con tus pruebas

Para reproducir en otra ejecución, guarda la grabación y cárgala allí. Recupérala como JSON:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON&consolidate=true" \
  -o inventory-recording.json
```

y luego carga el archivo en un servidor al arrancar con la propiedad `initializationJsonPath`
([Inicialización de expectativas](initializing-expectations.md)), o envíalo a `PUT /mockserver/expectation`, que admite una
lista. Sin `consolidate`, cada expectativa grabada responde una vez (`"times": { "remainingTimes": 1 }`), en el orden en que
se grabaron las peticiones, lo que reproduce una ejecución exactamente como ocurrió.

Para conservar la grabación en disco a medida que crece, activa `persistRecordedExpectations`: el servidor escribe cada
expectativa grabada en `persistedRecordedExpectationsPath` (`persistedRecordedExpectations.json` por defecto) cada vez que
reenvía una petición, de modo que un reinicio no pierde nada ([Configuración](configuration.md)). Carga el archivo del mismo
modo.

## Convertir una grabación en expectativas reutilizables

Tal como se graba, una grabación contiene una expectativa de un solo uso por petición: cincuenta peticiones del artículo 42
son cincuenta expectativas. La llamada de recuperación admite opciones que la convierten en un conjunto compacto; cada una
está desactivada salvo que la añadas, y cada una cambia solo lo que devuelve la llamada, no lo que está grabado.

| Opción | Qué hace |
| --- | --- |
| `consolidate=true` | Una expectativa por forma de petición, que responde cualquier número de veces. Las peticiones que solo difieren en un id de la ruta (`/inventory/42`, `/inventory/7`) pasan a ser una expectativa `/inventory/{id}`; las cabeceras de petición volátiles (`Authorization`, `User-Agent`, cabeceras de trazado) salen del matcher; una petición que recibió respuestas distintas con el tiempo las reproduce como una secuencia. |
| `parameterize=true` | Además convierte los valores volátiles de parámetros de consulta, cabeceras y cuerpos JSON (UUID, ids largos, marcas de tiempo, JWT, tokens largos) en matchers de expresión regular, de modo que la expectativa casa con la siguiente petición, no solo con la grabada. Las cadenas cortas, las palabras, los booleanos y los números pequeños se quedan como estaban. |
| `repeatsAsScenarios=true` | Una petición grabada varias veces con respuestas distintas (un pedido que pasa por `pending`, `packed`, `shipped`) pasa a ser una expectativa que reproduce las respuestas en el orden grabado y después sigue dando la última. Las peticiones son la misma solo cuando todo lo que contiene el matcher es igual, cabeceras incluidas; una petición que recibió siempre la misma respuesta se queda como está, y las cabeceras de respuesta que cambian en cada llamada, como `Date`, se ignoran. |
| `captureHeaders=X-Tenant,Accept` | Conserva en cada matcher solo las cabeceras de petición que nombres (en cualquier caso de mayúsculas); `captureHeaders=` no conserva ninguna. Con `repeatsAsScenarios`, solo estas cabeceras distinguen unas peticiones de otras, así que nómbralas cuando un cliente envíe una cabecera que cambia en cada llamada (`traceparent`, `x-request-id`). |
| `extractBodiesLargerThan=1024` | Escribe en un archivo cada cuerpo de respuesta mayor que ese número de bytes y responde con un cuerpo de archivo que lo nombra, de modo que una grabación con cargas grandes siga siendo legible. |

Combínalas según necesites. Una petición que `repeatsAsScenarios` convirtió en una secuencia sigue siendo esa secuencia con
`consolidate`. Esto recupera las peticiones de inventario grabadas como secuencias, casando solo con la cabecera `X-Tenant`,
con los cuerpos grandes en archivos:

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.RecordedExpectationsOptions.recordedExpectationsOptions;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

Expectation[] recorded = mockServer.retrieveRecordedExpectations(
    request().withPath("/inventory/.*"),
    recordedExpectationsOptions()
        .withRepeatsAsScenarios(true)
        .withCaptureHeaders("X-Tenant")
        .withExtractBodiesLargerThan(1024L)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const recorded = await mockServer.retrieveRecordedExpectations(
  { path: '/inventory/.*' },
  { repeatsAsScenarios: true, captureHeaders: ['X-Tenant'], extractBodiesLargerThan: 1024 },
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, RecordedExpectationsOptions

mock_server = MockServerClient("localhost", 1080)

recorded = mock_server.retrieve_recorded_expectations(
    HttpRequest(path="/inventory/.*"),
    options=RecordedExpectationsOptions()
    .with_repeats_as_scenarios()
    .with_capture_headers("X-Tenant")
    .with_extract_bodies_larger_than(1024),
)
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&repeatsAsScenarios=true&captureHeaders=X-Tenant&extractBodiesLargerThan=1024" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Cuerpos en archivos

`extractBodiesLargerThan` escribe solo en el directorio que nombra la propiedad `recordedBodyFilesDirectory`; la llamada no
puede elegir otro, y sin la propiedad responde `400`. Cada archivo se nombra con un hash de su contenido (como `3f2a…9c.json`),
así que un cuerpo se almacena una vez y un archivo con ese nombre se reutiliza o se reemplaza. Una llamada escribe como máximo
1000 archivos y 256 MB, y no empieza ningún archivo nuevo pasado `maxFutureTimeout` (90 segundos por defecto); los cuerpos
posteriores se quedan en las expectativas. Con la autorización del plano de control activada, la llamada necesita un rol que
pueda cambiar expectativas.

> [!WARNING]
> Los archivos de cuerpo contienen las respuestas exactamente como se grabaron, con tokens y datos personales incluidos:
> `redactSecretsInRecordedExpectations` enmascara cabeceras, cookies y parámetros de consulta, no cuerpos. Mantén el
> directorio privado y revisa sus archivos antes de compartirlos o confirmarlos. El servidor nunca los borra, ni siquiera al
> restablecer. Solo los puede leer el usuario con el que se ejecuta el servidor, así que un servidor que los reproduce con
> otro usuario (en otro contenedor, por ejemplo) necesita que antes se hagan legibles.

### Ajustes para cada recuperación

Dos propiedades aplican el mismo modelado a cada recuperación, sin parámetros de consulta: `deduplicateRecordedExpectations`
colapsa las peticiones que solo difieren en un segmento de ruta con un id en una expectativa `/inventory/{id}`, y
`templatizeRecordedValues`, junto con ella, generaliza los valores volátiles de consulta, cabeceras y cuerpo JSON como hace
`parameterize`. Ambas están desactivadas por defecto ([Configuración](configuration.md)).

### Cabeceras que una grabación omite

Una expectativa grabada nunca casa por las cabeceras que describen solo cómo se conectó el cliente que grababa:
`Content-Length`, `Connection` y las cabeceras que nombra, `Keep-Alive`, `TE`, `Trailer`, `Transfer-Encoding`, `Upgrade` y
toda cabecera `Proxy-*`, como la `Proxy-Connection` que envía `curl -x`. Se omiten en toda expectativa grabada, sea cual sea
el formato, promovida, escrita en un archivo o persistida, de modo que una grabación se reproduce para otro cliente. `Host` se
conserva, de modo que las grabaciones de dos servicios con las mismas rutas siguen separadas; promover lo elimina también, para
que el código que llama directamente a mock-server case con las expectativas promovidas. Las propias peticiones grabadas
conservan todas las cabeceras.

## Exportar una grabación como código

Una grabación, o las expectativas activas, pueden volver como código para tu cliente, listo para pegar en una prueba: una
llamada de cliente por expectativa, con las importaciones que necesita. Establece `format`:

| `format` | Código para |
| --- | --- |
| `java` | el DSL de builders del cliente de Java |
| `javascript` | el cliente de Node, `mockserver-client` (`mockAnyResponse`) |
| `python` | el cliente de Python, `mockserver` (`upsert`) |
| `go` | el cliente de Go (`Upsert`) |
| `csharp` | el cliente de .NET, `MockServer.Client` (`Upsert`) |
| `ruby` | el cliente de Ruby, la gema `mockserver-client` (`upsert`) |
| `rust` | el cliente de Rust, el crate `mockserver-client` (`upsert`) |
| `php` | el cliente de PHP, `mock-server/mockserver-client` (`upsertExpectation`) |
| `json` | el JSON que leen todos los clientes y el servidor |

Todos los lenguajes salvo Java incrustan el JSON de la expectativa en la llamada del cliente, así que el código funciona con el
cliente publicado y crea la misma expectativa. `type=ACTIVE_EXPECTATIONS` exporta las expectativas activas del mismo modo.

<!-- tabs -->

**Java**

```java
import org.mockserver.model.Format;

String code = mockServer.retrieveRecordedExpectations(
    request().withPath("/inventory/42"),
    Format.JAVA
);
```

**JavaScript**

```javascript
const code = await mockServer.retrieveRecordedExpectationsAsCode('javascript', { path: '/inventory/42' });
```

**Python**

```python
code = mock_server.retrieve_recorded_expectations_as_code("python", HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java" -d '{
  "path": "/inventory/42"
}'
```

<!-- /tabs -->

Para la grabación anterior, el formato Java da:

```java
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("GET")
                .withPath("/inventory/42")
                .withHeaders(
                        new Header("Host", "localhost:1080"),
                        new Header("User-Agent", "curl/8.7.1"),
                        new Header("Accept", "*/*")
                )
                .withSecure(false)
                .withKeepAlive(true)
                .withProtocol(Protocol.HTTP_1_1),
        Times.once(),
        TimeToLive.unlimited(),
        0
)
.respond(
        response()
                .withStatusCode(200)
                .withReasonPhrase("OK")
                .withHeaders(
                        new Header("Content-Type", "application/json"),
                        new Header("x-mockserver-response-time-ms", "13")
                )
                .withBody("{\"sku\": \"42\", \"inStock\": 3}")
);
```

En el [panel](dashboard.md), **Library → Export** ofrece los mismos formatos, cada uno con **Copy as code**, y genera código
de verificación a partir de las peticiones grabadas en Java, JavaScript, Python, Go, C#, Ruby y Rust.

## Recuperar lo grabado

El servidor graba cada petición que recibe, pasada por el proxy o casada con una expectativa, y cada respuesta que dio o
transmitió. Tres tipos de recuperación las leen, de más antigua a más reciente, filtradas por un matcher de petición enviado
como cuerpo:

| `type` | Qué devuelve | `format` |
| --- | --- | --- |
| `RECORDED_EXPECTATIONS` | cada petición con proxy o reenviada y su respuesta, como expectativa | `json` (por defecto), y los formatos de código anteriores |
| `REQUESTS` | cada petición recibida | `json` (por defecto), `log_entries`, `curl` |
| `REQUEST_RESPONSES` | cada petición recibida con su respuesta | `json` (por defecto), `log_entries`, `har`, `curl` |

Las opciones de [Convertir una grabación en expectativas reutilizables](#convertir-una-grabación-en-expectativas-reutilizables)
se aplican a `RECORDED_EXPECTATIONS`.

### Recuperar las expectativas grabadas

<!-- tabs -->

**Java**

```java
Expectation[] recorded = mockServer.retrieveRecordedExpectations(
    request().withMethod("GET").withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const recorded = await mockServer.retrieveRecordedExpectations({ method: 'GET', path: '/inventory/.*' });
```

**Python**

```python
recorded = mock_server.retrieve_recorded_expectations(HttpRequest(method="GET", path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{
  "method": "GET",
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Recuperar las peticiones grabadas

<!-- tabs -->

**Java**

```java
import org.mockserver.model.HttpRequest;

HttpRequest[] requests = mockServer.retrieveRecordedRequests(
    request().withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const requests = await mockServer.retrieveRecordedRequests({ path: '/inventory/.*' });
```

**Python**

```python
recorded_requests = mock_server.retrieve_recorded_requests(HttpRequest(path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Recuperar las peticiones con sus respuestas

<!-- tabs -->

**Java**

```java
import org.mockserver.model.LogEventRequestAndResponse;

LogEventRequestAndResponse[] exchanges = mockServer.retrieveRecordedRequestsAndResponses(
    request().withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const exchanges = await mockServer.retrieveRecordedRequestsAndResponses({ path: '/inventory/.*' });
```

**Python**

```python
exchanges = mock_server.retrieve_recorded_requests_and_responses(HttpRequest(path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Recuperarlas como HAR

Un archivo [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) se abre en las herramientas de desarrollo del navegador y
en otras herramientas HTTP:

<!-- tabs -->

**Java**

```java
String har = mockServer.retrieveRecordedRequestsAndResponses(
    request().withPath("/inventory/.*"),
    Format.HAR
);
```

**JavaScript**

```javascript
const har = await mockServer.retrieveRecordedRequestsAndResponsesAsHar({ path: '/inventory/.*' });
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -d '{
  "path": "/inventory/.*"
}' -o inventory.har
```

<!-- /tabs -->

[Depuración del tráfico con proxy](debugging-proxied-traffic.md) muestra qué hacer con esto: el panel, los comandos `curl`
para reproducir una sola petición y qué contiene cada formato.
