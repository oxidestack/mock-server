# Registro y depuración

<!-- languages:begin -->
[English](../../../guide/debugging.md) · [Русский](../../ru/guide/debugging.md) · [中文](../../zh/guide/debugging.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/debugging.md: d37090a88949 -->

Cuando una prueba no obtiene la respuesta que espera, el servidor puede decirte qué contiene y qué vio: las
expectativas que tiene, las peticiones que recibió y qué respondió, su log, sus contadores y su configuración. Esta
página muestra cómo leer cada uno desde una prueba o con `curl`, y cómo fijar el nivel de log.

- Una petición que no coincide con ninguna expectativa: [Diagnóstico de coincidencias](../../../guide/troubleshooting-matching.md) lo
  recorre paso a paso.
- Cualquier otro síntoma (un `502`, un fallo de TLS, un panel vacío): [Solución de problemas](troubleshooting.md) indica
  el primer paso.
- Para mirar en lugar de llamar: el [Panel](dashboard.md) muestra en vivo el log, las expectativas y las peticiones.

## Los ejemplos de esta página

Los ejemplos siguen el servicio de inventario de [Primeros pasos](../../../guide/getting-started.md): una expectativa para el artículo
42 y dos peticiones, una que responde y otra que no.

```bash status=201,200,404
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "inventory-42",
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "httpResponse": {"statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}"},
  "metadata": {"owner": "team-inventory"}
}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null http://localhost:1080/inventory/41
```

Los ejemplos de cliente usan un cliente creado una sola vez:

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.log.model.LogEntry;
import org.mockserver.mock.Expectation;
import org.mockserver.mock.ExpectationFilter;
import org.mockserver.model.Format;
import org.mockserver.model.HttpRequest;
import org.mockserver.model.LogEventRequestAndResponse;
import static org.mockserver.model.HttpRequest.request;

MockServerClient client = new MockServerClient("localhost", 1080);
```

**JavaScript**

```javascript
const client = require('mockserver-client').mockServerClient("localhost", 1080);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/status
```

<!-- /tabs -->

## Qué puedes recuperar

Todo salvo las métricas y la configuración viene de `PUT /mockserver/retrieve` con un `type`; su cuerpo es un matcher de
peticiones opcional, y solo se devuelven las entradas de las peticiones que coinciden.

| Qué | Petición | Cliente Java | Devuelve |
| --- | --- | --- | --- |
| [Expectativas activas](#recuperar-expectativas-activas) | `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` | `retrieveActiveExpectations(...)` | expectativas, en orden de coincidencia |
| [Expectativas grabadas](#recuperar-expectativas-grabadas) | `PUT /mockserver/retrieve?type=RECORDED_EXPECTATIONS` | `retrieveRecordedExpectations(...)` | expectativas creadas a partir del tráfico con proxy |
| [Peticiones grabadas](#recuperar-peticiones-grabadas) | `PUT /mockserver/retrieve?type=REQUESTS` | `retrieveRecordedRequests(...)` | peticiones |
| [Peticiones y respuestas](#recuperar-peticiones-y-respuestas-grabadas) | `PUT /mockserver/retrieve?type=REQUEST_RESPONSES` | `retrieveRecordedRequestsAndResponses(...)` | pares de petición y respuesta, o HAR |
| [Log](#recuperar-el-log-grabado) | `PUT /mockserver/retrieve?type=LOGS` | `retrieveLogMessagesArray(...)` | mensajes de log |
| [Métricas](#recuperar-métricas) | `PUT /mockserver/retrieve?type=METRICS`, `GET /mockserver/metrics` | `retrieveMetrics()` | contadores como JSON; texto Prometheus |
| [Configuración](#recuperar-y-actualizar-la-configuración) | `GET /mockserver/configuration` | `retrieveConfiguration()` | JSON |

- **Por id de expectativa.** En lugar de un matcher de peticiones, el cuerpo `{"id": "inventory-42"}` (o un método
  `...ById` del cliente) acota la respuesta, igual que al [limpiar](clearing-and-resetting.md) o
  [verificar](../../../guide/verification.md): `ACTIVE_EXPECTATIONS` devuelve solo esa expectativa, y los demás tipos las entradas de
  las peticiones con las que coincide. Un id desconocido se responde con `400` y `No expectation found with id ...`.
- **Tamaño.** Una recuperación se construye entera en memoria y es mucho mayor que los cuerpos que contiene: un cuerpo
  aparece varias veces en una entrada de log, y cada byte que no es texto imprimible ocupa seis caracteres. Recupera
  menos con un matcher más estrecho, [limpia](clearing-and-resetting.md) el log, o conserva menos con
  [`maxLogEntries`](configuration.md), [`maxEventLogSizeInBytes`](configuration.md) o
  [`maxLoggedBodyBytes`](configuration.md). Una recuperación muy grande puede usar toda la memoria que permita el
  contenedor.
- **Formato.** `format=` elige la forma: `JSON` (por defecto), `LOG_ENTRIES` para las entradas estructuradas del log,
  `HAR` para peticiones y respuestas, o un lenguaje de programación para expectativas ([como código](#como-código)).

## Recuperar expectativas activas

Las expectativas con las que responde el servidor, en el orden en que las prueba: primero la de mayor prioridad, luego
la más antigua.

### Todas, o las de una petición

<!-- tabs -->

**Java**

```java
Expectation[] all = client.retrieveActiveExpectations(null);
Expectation[] forItem42 = client.retrieveActiveExpectations(request().withMethod("GET").withPath("/inventory/42"));
Expectation[] byId = client.retrieveActiveExpectationsById("inventory-42");
```

**JavaScript**

```javascript
client.retrieveActiveExpectations({}).then(console.log);
client.retrieveActiveExpectations({method: "GET", path: "/inventory/42"}).then(console.log);
client.retrieveActiveExpectationsById("inventory-42").then(console.log);
```

**Python**

```python
all_expectations = client.retrieve_active_expectations()
for_item_42 = client.retrieve_active_expectations(HttpRequest(method="GET", path="/inventory/42"))
by_id = client.retrieve_active_expectations_by_id("inventory-42")
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS' \
  -d '{"method": "GET", "path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS' -d '{"id": "inventory-42"}'
```

<!-- /tabs -->

Un matcher de peticiones devuelve toda expectativa cuyo matcher coincide con esa petición, a menudo más de una; un id
devuelve exactamente una.

### Por metadatos, sin usar, o una página cada vez

Los parámetros de consulta acotan más `ACTIVE_EXPECTATIONS`; una expectativa debe cumplir todos los indicados:

- `metadataKey`, con `metadataValue` o `metadataJsonPath`: expectativas cuyos
  [metadatos](creating-expectations.md) coinciden. Un valor de texto se compara como texto, cualquier otro como JSON.
- `unmatched=true`: expectativas con las que ninguna petición ha coincidido desde que se crearon o cambiaron por última
  vez, lo que permite encontrar simulaciones que tus pruebas ya no usan. Cada servidor lleva su propia cuenta.
- `offset` y `limit`: una página. El orden (prioridad y luego antigüedad) se mantiene mientras las expectativas no
  cambian. `RECORDED_EXPECTATIONS` también los acepta, en el orden de llegada de las peticiones.

<!-- tabs -->

**Java**

```java
Expectation[] owned = client.retrieveActiveExpectationsByMetadata("owner", "team-inventory");
Expectation[] unused = client.retrieveUnmatchedExpectations();
Expectation[] secondPage = client.retrieveActiveExpectations(null,
    ExpectationFilter.expectationFilter().withOffset(50).withLimit(50));
Expectation[] recordedPage = client.retrieveRecordedExpectations(null, 50, 50);
```

**JavaScript**

```javascript
client.retrieveActiveExpectationsByMetadata("owner", "team-inventory").then(console.log);
client.retrieveUnmatchedExpectations().then(console.log);
client.retrieveActiveExpectations({}, {offset: 50, limit: 50}).then(console.log);
client.retrieveRecordedExpectations({}, 50, 50).then(console.log);
```

**Python**

```python
from mockserver.models import ExpectationFilter

owned = client.retrieve_active_expectations_by_metadata("owner", "team-inventory")
unused = client.retrieve_unmatched_expectations()
second_page = client.retrieve_active_expectations(None, ExpectationFilter().with_offset(50).with_limit(50))
recorded_page = client.retrieve_recorded_expectations(None, offset=50, limit=50)
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&metadataKey=owner&metadataValue=team-inventory'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&unmatched=true'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&offset=50&limit=50'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&offset=50&limit=50'
```

<!-- /tabs -->

### Como código

`format=JAVA` convierte las expectativas en código que las crea de nuevo, listo para pegar en una prueba:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=JAVA' \
  -d '{"path": "/inventory/42"}'
```

```text
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("GET")
                .withPath("/inventory/42"),
        Times.unlimited(),
        TimeToLive.unlimited(),
        0
)
.withId("inventory-42")
.withMetadata("owner", "team-inventory")
.respond(
        response()
                .withStatusCode(200)
                .withBody("{\"sku\":\"42\",\"inStock\":7}")
);
```

Los demás lenguajes, tanto para expectativas activas como grabadas:

| `format=` | Código para | Cada expectativa se convierte en |
| --- | --- | --- |
| `JAVA` | el cliente Java | una cadena `when(...).respond(...)` |
| `JAVASCRIPT` | el cliente Node (`mockserver-client`) | una llamada `mockAnyResponse(...)` con su JSON |
| `PYTHON` | el cliente Python (`mockserver`) | una llamada `client.upsert(...)` |
| `GO` | el cliente Go (`mockserver-client-go`) | una llamada `client.Upsert(...)` |
| `CSHARP` | el cliente .NET (`MockServer.Client`) | una llamada `client.Upsert(...)` |
| `RUBY` | el cliente Ruby (`mockserver-client`) | una llamada `client.upsert(...)` |
| `RUST` | el crate Rust (`mockserver-client`) | una llamada `client.upsert(...)` |
| `PHP` | el cliente PHP (`mock-server/mockserver-client`) | una llamada `$client->upsertExpectation(...)` |
| `JSON` | cualquier cliente, o `PUT /mockserver/expectation` | la expectativa como JSON (por defecto) |

En los clientes: `retrieveActiveExpectations(matcher, Format.JAVA)` y `retrieveRecordedExpectations(matcher,
Format.PYTHON)` de Java devuelven el código como cadena; el cliente Node tiene `retrieveExpectationsAsCode("java",
matcher)` y `retrieveRecordedExpectationsAsCode(...)`; el cliente Python
`retrieve_expectations_as_code("java", request)` y `retrieve_recorded_expectations_as_code(...)`.

## Recuperar expectativas grabadas

Toda petición que el servidor reenvía, mediante una [acción de reenvío](../../../guide/forward-actions.md) o como proxy, se graba con
la respuesta que obtuvo, y puede leerse de nuevo como expectativas que responden igual: una forma rápida de construir
simulaciones de un sistema real ([Grabar y reproducir](../../../guide/record-and-replay.md)). Se devuelven en el orden en que se
grabaron.

<!-- tabs -->

**Java**

```java
Expectation[] recorded = client.retrieveRecordedExpectations(request().withPath("/inventory/42"));
String asJava = client.retrieveRecordedExpectations(request().withPath("/inventory/42"), Format.JAVA);
```

**JavaScript**

```javascript
client.retrieveRecordedExpectations({path: "/inventory/42"}).then(console.log);
client.retrieveRecordedExpectationsAsCode("javascript", {path: "/inventory/42"}).then(console.log);
```

**Python**

```python
recorded = client.retrieve_recorded_expectations(HttpRequest(path="/inventory/42"))
as_python = client.retrieve_recorded_expectations_as_code("python", HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=PYTHON' \
  -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

Lo que las expectativas grabadas ocultan, agrupan o extraen al recuperarse lo establecen
[`redactSecretsInRecordedExpectations`](configuration.md),
[`deduplicateRecordedExpectations`](configuration.md),
[`templatizeRecordedValues`](configuration.md) y
[`recordedBodyFilesDirectory`](configuration.md).

## Recuperar peticiones grabadas

Toda petición que recibe el servidor se graba, tanto si la respondió una expectativa, como si pasó por el proxy o no
coincidió nada. Se devuelven en el orden de llegada:

<!-- tabs -->

**Java**

```java
HttpRequest[] all = client.retrieveRecordedRequests(null);
HttpRequest[] forItem42 = client.retrieveRecordedRequests(request().withPath("/inventory/42"));
String asJava = client.retrieveRecordedRequests(request().withPath("/inventory/42"), Format.JAVA);
```

**JavaScript**

```javascript
client.retrieveRecordedRequests({}).then(console.log);
client.retrieveRecordedRequests({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
all_requests = client.retrieve_recorded_requests()
for_item_42 = client.retrieve_recorded_requests(HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUESTS' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

```text
[ {
  "headers" : {
    "content-length" : [ "0" ],
    "Accept" : [ "*/*" ],
    "User-Agent" : [ "curl/8.7.1" ],
    "Host" : [ "localhost:1080" ]
  },
  "keepAlive" : true,
  "method" : "GET",
  "path" : "/inventory/42",
  "protocol" : "HTTP_1_1",
  "secure" : false,
  ...
} ]
```

`format=JAVA` devuelve las peticiones como código Java que las construye, útil para una verificación.

## Recuperar peticiones y respuestas grabadas

Las mismas peticiones, cada una con la respuesta que envió el servidor, en el orden de llegada; `format=HAR` las
devuelve como un HTTP Archive que abren las herramientas de desarrollo de los navegadores y los visores HAR.

<!-- tabs -->

**Java**

```java
LogEventRequestAndResponse[] pairs = client.retrieveRecordedRequestsAndResponses(request().withPath("/inventory/42"));
String har = client.retrieveRecordedRequestsAndResponses(request().withPath("/inventory/42"), Format.HAR);
```

**JavaScript**

```javascript
client.retrieveRecordedRequestsAndResponses({path: "/inventory/42"}).then(console.log);
client.retrieveRecordedRequestsAndResponsesAsHar({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
import requests

pairs = client.retrieve_recorded_requests_and_responses(HttpRequest(path="/inventory/42"))
# the Python client has no HAR method: ask the REST API
har = requests.put("http://localhost:1080/mockserver/retrieve",
                   params={"type": "REQUEST_RESPONSES", "format": "HAR"},
                   json={"path": "/inventory/42"}).text
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

## Tiempos del reenvío de peticiones

Una respuesta reenviada o con proxy incluye un objeto `timing`, de modo que puedes ver en qué se va el tiempo de un
upstream:

| Campo | Mide |
| --- | --- |
| `connectionTimeInMillis` | abrir la conexión con el upstream, incluido su handshake TLS |
| `timeToFirstByteInMillis` | desde el envío de la petición hasta el primer byte de la respuesta: la conexión más el trabajo del upstream |
| `totalTimeInMillis` | desde el envío de la petición hasta tener la respuesta completa |
| `requestStartedMillis`, `connectionEstablishedMillis`, `responseReceivedMillis` | los instantes entre los que se miden los anteriores, en milisegundos desde la época Unix |

Está en las entradas `FORWARDED_REQUEST` del log (`PUT /mockserver/retrieve?type=LOGS&format=LOG_ENTRIES`), y la
exportación HAR lo convierte en los `timings` de cada entrada; los pares de petición y respuesta de
`REQUEST_RESPONSES` no lo incluyen. Una entrada abreviada:

```jsonc
{
  "type": "FORWARDED_REQUEST",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": "...",
    "timing": {
      "requestStartedMillis": 1796144352961,
      "connectionEstablishedMillis": 1796144352976,
      "responseReceivedMillis": 1796144353103,
      "connectionTimeInMillis": 15,
      "timeToFirstByteInMillis": 85,
      "totalTimeInMillis": 142
    }
  }
}
```

[Latencia de red](../../../guide/network-latency.md) usa estos campos, la marca de petición lenta y los histogramas de latencia para
encontrar upstreams lentos.

## Por qué falló un reenvío (502 bad gateway)

Cuando el servidor no recibe respuesta del upstream al que reenvía o hace de proxy, responde `502 Bad Gateway`, y el
cuerpo dice por qué y qué cambiar; la entrada de log de la petición y el [Panel](dashboard.md) muestran el mismo texto.
Si no se pudo establecer una conexión, el cuerpo nunca nombra el host ni la dirección del upstream.

| El cuerpo empieza | Qué ocurrió | Qué cambiar |
| --- | --- | --- |
| `upstream host name could not be resolved` | el nombre de host no se resuelve donde se ejecuta el servidor | la ortografía, y el DNS, el archivo hosts o la red de contenedores del servidor |
| `upstream refused the connection` | nada escucha en ese puerto | iniciar el upstream, o corregir el puerto |
| `connection to the upstream timed out` | ninguna conexión dentro de [`socketConnectionTimeout`](configuration.md) | un firewall, una ruta, una VPN o un proxy necesario; o subir el tiempo límite. Una petición con proxy solo porque su `Host` nombra otro servidor espera un segundo en su lugar |
| `upstream address could not be reached` | no hay ruta de red al upstream | la dirección, y la red, VPN o proxy necesarios |
| `upstream proxy set by forwardHttpProxy could not be reached` (o `forwardHttpsProxy`, `forwardSocksProxy`) | no se pudo alcanzar el proxy upstream; no se contactó con el upstream | iniciar el proxy, o corregir esa propiedad |
| `upstream closed the pooled keep-alive connection` | el upstream cerró una conexión reutilizada sin responder a una petición, como un `POST`, que el servidor no envía dos veces (un `GET` se envía de nuevo por una conexión nueva) | poner [`forwardConnectionPoolIdleTimeoutMillis`](configuration.md) por debajo del tiempo de keep-alive del upstream, o desactivar el [pooling](configuration.md); un upstream también puede cerrar para rechazar una petición, por ejemplo una con cabeceras demasiado grandes |
| `the forward's target is the address MockServer received the request on` (solo o tras otra causa) | puede que el reenvío apunte al propio servidor | apuntarlo al upstream real |
| `MockServer ran out of local ports or open files` | no se pudo abrir ninguna conexión, normalmente porque un reenvío apunta de vuelta al servidor | revisar el host y el puerto del reenvío; si no, menos reenvíos simultáneos o un límite mayor de archivos abiertos |
| `TLS with the upstream failed` | falló el handshake TLS | [HTTPS y TLS](../../../guide/tls.md) |

Un error HTTP/2 del upstream o una respuesta que no se puede decodificar se nombra del mismo modo. Un cuerpo vacío es un
fallo que el servidor no pudo clasificar: pon [`logLevel`](configuration.md) en `TRACE` para verlo. La herramienta MCP
`explain_forward_failure` da a un asistente de IA los mismos motivos ([Herramientas MCP](../../../guide/mcp-tools.md)).

## Recuperar el log grabado

El servidor registra cada paso que da: expectativas creadas, peticiones [con coincidencia](../../../guide/request-matchers.md) o sin
ella, acciones ejecutadas ([respuesta](../../../guide/response-actions.md), [reenvío](../../../guide/forward-actions.md), callback,
[error](../../../guide/error-actions.md)), respuestas devueltas, limpiezas y reinicios. Cuando hace de proxy, la entrada
`FORWARDED_REQUEST` contiene tanto la petición que envió como la respuesta que obtuvo.

<!-- tabs -->

**Java**

```java
String[] all = client.retrieveLogMessagesArray(null);
String[] forItem42 = client.retrieveLogMessagesArray(request().withPath("/inventory/42"));
LogEntry[] entries = client.retrieveLogEntries(request().withPath("/inventory/42"));
```

**JavaScript**

```javascript
client.retrieveLogMessages({}).then(console.log);
client.retrieveLogMessages({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
all_messages = client.retrieve_log_messages()
for_item_42 = client.retrieve_log_messages(HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

Los mensajes se devuelven en el orden en que se registraron, como texto separado por líneas `------------------------------------`,
o como entradas estructuradas con su `type` con `format=LOG_ENTRIES`. Sin matcher, o con `{}`, se devuelven todos los
mensajes, también los de las peticiones DNS y binarias; un matcher que fije cualquier campo devuelve los mensajes de
las peticiones que coinciden y los que no tratan de ninguna petición.

## Recuperar métricas

Con [`metricsEnabled`](configuration.md), el servidor cuenta peticiones, coincidencias, acciones y conexiones
WebSocket. `PUT /mockserver/retrieve?type=METRICS` devuelve los contadores como un único objeto JSON (`{}` mientras las
métricas están desactivadas), y `GET /mockserver/metrics` las series Prometheus completas
([Observabilidad](../../../guide/observability.md)).

<!-- tabs -->

**Java**

```java
String metrics = client.retrieveMetrics();
```

**JavaScript**

```javascript
client.retrieveMetrics().then(console.log);
```

**Python**

```python
metrics = client.retrieve_metrics()
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=METRICS'
```

<!-- /tabs -->

## Recuperar y actualizar la configuración

`GET /mockserver/configuration` devuelve la configuración en uso; un `PUT` con algunas propiedades cambia esas y deja
las demás como están ([Configuración](configuration.md)).

<!-- tabs -->

**Java**

```java
String configuration = client.retrieveConfiguration();
client.updateConfiguration("{\"logLevel\": \"DEBUG\", \"maxExpectations\": 5000}");
```

**JavaScript**

```javascript
client.retrieveConfiguration().then(console.log);
client.updateConfiguration({logLevel: "DEBUG", maxExpectations: 5000}).then(console.log);
```

**Python**

```python
configuration = client.retrieve_configuration()
client.update_configuration('{"logLevel": "DEBUG", "maxExpectations": 5000}')
```

**REST API**

```bash
curl -s -o /dev/null http://localhost:1080/mockserver/configuration
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevel": "DEBUG", "maxExpectations": 5000}'
```

<!-- /tabs -->

## Registro

Cada interacción con el servidor se registra, a menudo la forma más rápida de ver por qué falla una prueba. El
[nivel de log](configuration.md) decide cuánto:

| Nivel | Añade |
| --- | --- |
| `WARN` | errores y problemas |
| `INFO` | cada interacción: expectativas creadas, peticiones con coincidencia o sin ella, limpiezas, verificaciones |
| `DEBUG` | el resultado de cada matcher, por ejemplo qué cabecera no coincidió |
| `TRACE` | detalle de bajo nivel y fallos que normalmente no se cuentan como errores; prolijo, pero útil cuando un matcher complejo (un JSON Schema) no coincide |

`OFF` desactiva el log: `-Dmockserver.logLevel=OFF` o `MOCKSERVER_LOG_LEVEL=OFF`. El nivel puede cambiar mientras el
servidor se ejecuta ([más arriba](#recuperar-y-actualizar-la-configuración)). Todo lo que escribe el servidor lo
sigue: no hay loggers de otras bibliotecas que ajustar, y los archivos de configuración de logging (`logback.xml`,
propiedades de `java.util.logging`) no se leen. `RUST_LOG` filtra la consola por destino (target), y
[`logLevelOverrides`](configuration.md) fija niveles por categoría.

### En la línea de comandos y en un contenedor

```bash nocheck
mock-server run -p 1080 -l DEBUG
mock-server run -p 1080 -Dmockserver.logLevel=DEBUG
docker run -d --rm -p 1080:1080 -e MOCKSERVER_LOG_LEVEL=DEBUG quay.io/oxidestack/mock-server:9.2.1
```

`-logLevel DEBUG` con `-serverPort 1080` también funciona. Cada línea de la consola lleva una marca de tiempo UTC, el
nivel, un destino (target) y el puerto ([Operaciones](operations.md)).

### Desde pruebas Java

Con el [lanzador Java](../../../java-launcher.md), la [regla de JUnit 4](../../../guide/running.md), la [extensión de JUnit 5](../../../guide/running.md) y
[`ClientAndServer`](../../../guide/running.md) inician el servidor como un proceso. Su log es su consola, que el lanzador copia a la
salida estándar de la JVM de la prueba, o añade al archivo indicado por la propiedad del sistema `mockServer.log`; su
nivel es `mockserver.logLevel`, que se transmite como toda propiedad `mockserver.*`:

```text
-Dmockserver.logLevel=DEBUG -DmockServer.log=target/mock-server.log
```

Las clases de cliente que se ejecutan en la JVM de la prueba registran a través de SLF4J, así que las configura el
logging de tu proyecto:

- con un proveedor SLF4J en el proyecto (Logback, `log4j-slf4j2-impl` de Log4j 2, `slf4j-simple`), registran a través
  de él;
- sin uno, SLF4J imprime `No SLF4J providers were found` y no registran nada. Añade un proveedor, por ejemplo
  `org.slf4j:slf4j-jdk14:2.0.17`, y configúralo como de costumbre (`-Djava.util.logging.config.file=...` para ese).

Los artefactos `-no-dependencies` con dependencias empaquetadas (shaded) inician un servidor dentro de la JVM y no
funcionan con el lanzador.

### Tráfico de red sin procesar

[`logRawNetworkTraffic`](configuration.md) se acepta y no escribe nada: para ver exactamente lo que envió un cliente,
recupera las [peticiones grabadas](#recuperar-peticiones-grabadas) o las `LOG_ENTRIES` del log, o captura el tráfico
fuera del servidor con `tcpdump` o con un proxy delante de él.

### Otros lanzadores

El plugin de Maven y el módulo npm `mockserver-node` con su tarea de Grunt inician un servidor distinto, no este: inicia
este servidor como describe [Ejecutar el servidor](../../../guide/running.md), y fija su nivel con `MOCKSERVER_LOG_LEVEL` o `-l`.
