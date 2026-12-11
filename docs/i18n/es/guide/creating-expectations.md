# Crear expectativas

<!-- languages:begin -->
[English](../../../guide/creating-expectations.md) · [Русский](../../ru/guide/creating-expectations.md) · [中文](../../zh/guide/creating-expectations.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/creating-expectations.md: 1175383a18f1 -->

Una expectativa es una regla que sigue el servidor: cuando llega una petición como esta, haz aquello. Esta página muestra
cómo crear, limitar, ordenar, etiquetar y sustituir expectativas; las páginas a las que enlaza tienen en detalle todos
los matchers de petición y todas las acciones. Lee primero [Primeros pasos](../../../guide/getting-started.md) si todavía no has
ejecutado el servidor.

```mermaid
flowchart TD
    accTitle: Las partes de una expectativa
    accDescr: Una expectativa contiene un matcher de petición, una acción y los ajustes que deciden cuándo está activa y en qué orden se prueba.
    E[Expectativa] --> M[Matcher de petición: qué peticiones]
    E --> A[Acción: qué hacer con ellas]
    E --> L[times y timeToLive: cuánto tiempo sigue activa]
    E --> P[priority y percentage: cuándo gana]
    E --> I[id, namespace, metadata: cómo volver a encontrarla]
```

Los ejemplos de esta página simulan el servicio de inventario de [Primeros pasos](../../../guide/getting-started.md): el código bajo
prueba pregunta con `GET /inventory/42` cuántas unidades del artículo 42 hay en existencias.

## Crear una expectativa

Envía la expectativa desde el código de tu prueba, o como JSON a `PUT /mockserver/expectation` (la pestaña **REST API**).
Esta responde a cada `GET /inventory/42` con el nivel de existencias:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(response().withStatusCode(200).withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ method: 'GET', path: '/inventory/42' })
  .respond({ statusCode: 200, body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

El servidor responde `201 Created` con las expectativas que almacenó, como un array JSON, cada una con el `id` que se le
dio y los valores por defecto que rellenó. Para crear varias a la vez, envía un array JSON de expectativas en una sola
petición. Una expectativa sin acción se rechaza con `400 Bad Request` y un mensaje que enumera lo que falta.

El JSON es el mismo lo envíe el cliente que lo envíe, así que cada ejemplo de estas páginas se puede enviar con `curl`;
la [referencia de la API](api.md) tiene el endpoint, y [Clientes](../../../guide/clients.md) dice dónde conseguir el cliente de tu
lenguaje. Los clientes sin un setter tipado para un campo toman la expectativa como JSON: `mockAnyResponse({...})` en
JavaScript, `upsert(Expectation.from_dict({...}))` en Python.

## Elegir a qué peticiones se aplica

La parte `httpRequest` es el **matcher de petición**. Todos los campos que des deben coincidir; un campo que omitas
coincide con cualquier cosa, así que `{}` coincide con todas las peticiones. Un matcher de petición puede comprobar:

| Para coincidir con | Ver |
| --- | --- |
| método, ruta, parámetros de ruta, parámetros de consulta, cabeceras, cookies | [Matchers de petición](../../../guide/request-matchers.md) |
| el protocolo, TLS, la dirección del cliente, las claims de un JWT | [Matchers de petición](../../../guide/request-matchers.md) |
| el cuerpo: texto, JSON, XML, un esquema, un formulario, una subida de archivo, GraphQL | [Coincidencia con el cuerpo de la petición](body-matchers.md) |
| uno de varios matchers, o un if/then/else | [Matchers de petición](../../../guide/request-matchers.md) |
| una operación de una especificación OpenAPI | [Matchers de petición](../../../guide/request-matchers.md) |

El mismo JSON de matcher de petición selecciona peticiones en todos los sitios donde el servidor admite uno: en una
expectativa, en una [verificación](../../../guide/verification.md), al [recuperar peticiones registradas](../../../guide/debugging.md) y al
[limpiar](clearing-and-resetting.md).

## Elegir qué hace

El resto de la expectativa es su **acción**, exactamente uno de estos campos:

| Acción | Campo | Página |
| --- | --- | --- |
| Responder con una respuesta que describes | `httpResponse` | [Respuestas](../../../guide/response-actions.md) |
| Responder con una respuesta que una plantilla construye a partir de la petición | `httpResponseTemplate` | [Plantillas de respuesta](../../../guide/response-templates.md) |
| Enviar la petición a un servicio real | `httpForward`, `httpOverrideForwardedRequest`, `httpForwardTemplate` | [Reenvío de peticiones](../../../guide/forward-actions.md) |
| Reenviar y responder con una alternativa cuando el servicio falla | `httpForwardWithFallback` | [Reenvío de peticiones](../../../guide/forward-actions.md) |
| Dejar que decida el código de tu prueba o un plugin | `httpResponseObjectCallback`, `httpResponseClassCallback` y sus formas de reenvío | [Callbacks](callbacks.md) |
| Cortar la conexión o enviar bytes que no son HTTP | `httpError` | [Errores y conexiones cortadas](../../../guide/error-actions.md) |
| Responder como lo haría un proveedor de LLM | `httpLlmResponse` | [Respuestas](../../../guide/response-actions.md) |
| Aceptar un WebSocket e intercambiar mensajes | `httpWebSocketResponse` | [Respuestas](../../../guide/response-actions.md) |
| Responder por turnos desde una lista de respuestas | `httpResponses` | [Escenarios con estado](../../../guide/stateful-scenarios.md) |

## Limitar cuántas veces y durante cuánto tiempo responde

Por defecto una expectativa responde a cada petición que coincide mientras el servidor esté en marcha. `times` limita el
número de peticiones a las que responde; `timeToLive` limita el tiempo que sigue activa, contado desde que se creó.
Cuando se agota cualquiera de los dos, la expectativa deja de coincidir y responde la siguiente en el
[orden de coincidencia](#orden-de-coincidencia), o `404` si no hay ninguna.

Esta expectativa responde a las dos primeras peticiones del artículo 42 dentro del próximo minuto:

<!-- tabs -->

**Java**

```java
import java.util.concurrent.TimeUnit;
import org.mockserver.matchers.TimeToLive;
import org.mockserver.matchers.Times;

mockServer
    .when(
        request().withPath("/inventory/42"),
        Times.exactly(2),
        TimeToLive.exactly(TimeUnit.SECONDS, 60L)
    )
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withTimes(2)
  .withTimeToLive({ timeUnit: 'SECONDS', timeToLive: 60, unlimited: false })
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import Times, TimeToLive

mock_server.when(
    HttpRequest(path="/inventory/42"),
    times=Times.exactly(2),
    time_to_live=TimeToLive.exactly(60, "SECONDS"),
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=200,201
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "times": { "remainingTimes": 2 },
  "timeToLive": { "timeUnit": "SECONDS", "timeToLive": 60 }
}'
```

<!-- /tabs -->

La tercera petición no encuentra ninguna expectativa activa:

```bash status=200,200,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

## Orden de coincidencia

Cuando más de una expectativa activa coincide con una petición, el servidor toma la de mayor `priority`; entre
prioridades iguales, la creada primero. Solo esa responde, y solo ella cuenta un uso contra su `times`.

```mermaid
flowchart TD
    accTitle: Cómo elige el servidor la expectativa que responde a una petición
    R[Llega una petición] --> C[Tomar las expectativas activas de su namespace y las globales]
    C --> O[Ordenarlas: primero la mayor priority, luego la más antigua]
    O --> N{¿Coincide la siguiente con la petición?}
    N -->|no| N2{¿Queda alguna?}
    N2 -->|sí| N
    N2 -->|no| X[404 Not Found, o proxear la petición]
    N -->|sí| PC{¿Le permite su percentage responder esta vez?}
    PC -->|no| N2
    PC -->|sí| A[Ejecutar su acción y contar un uso]
```

Dos expectativas con el mismo matcher, la primera respondiendo tres veces y la segunda dos, responden cinco peticiones en
ese orden: primera, primera, primera, segunda, segunda.

### Una respuesta por defecto

Una prioridad negativa pone una expectativa detrás de todas las demás. Con un matcher que coincide con todo, responde a
lo que no responda nada más, aquí con `503` en lugar de `404`:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {},
  "httpResponse": { "statusCode": 503, "body": "inventory is down" },
  "priority": -10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

El artículo 42 recibe su nivel de existencias; cualquier otra petición recibe la respuesta por defecto:

```bash status=200,503
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/7
```

### Responder solo a algunas de las peticiones: `percentage`

`percentage` (`0` a `100`) hace que una expectativa responda solo a esa proporción de las peticiones con las que
coincide, elegidas al azar para cada petición. Las peticiones que deja pasar caen a la siguiente expectativa en el orden
de coincidencia. Omítelo, o pon `100`, para responder a todas las peticiones; `0` no responde nunca. Úsalo para una
dependencia que falla algunas veces: con las expectativas de abajo, aproximadamente una petición de cada cinco del
artículo 42 recibe `503` y el resto recibe el nivel de existencias.

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withPercentage(20)
    .withPriority(10)
    .respond(response().withStatusCode(503));

mockServer
    .when(request().withPath("/inventory/42"))
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { statusCode: 503 },
  percentage: 20,
  priority: 10,
});
await mockServer
  .when({ path: '/inventory/42' })
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import Expectation

mock_server.upsert(Expectation(
    http_request=HttpRequest(path="/inventory/42"),
    http_response=HttpResponse(status_code=503),
    percentage=20,
    priority=10,
))
mock_server.when(HttpRequest(path="/inventory/42")).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "statusCode": 503 },
  "percentage": 20,
  "priority": 10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

Un fallo que debe ocurrir un número fijo de veces y luego parar es un límite `times` (como en
[Primeros pasos](../../../guide/getting-started.md)) o una respuesta que
[se recupera tras algunos fallos](../../../guide/response-actions.md). Los fallos inyectados en todo un servicio están en
[Pruebas de caos](chaos-testing.md).

## Cambiar una expectativa: actualizarla por id

Una expectativa creada con un `id` que una expectativa activa ya tiene sustituye a esa expectativa, en su lugar del orden
de coincidencia; una expectativa creada sin él recibe un UUID aleatorio nuevo. Da a las expectativas tus propios ids
cuando una prueba necesite cambiar una, por ejemplo cuando el artículo 42 se agota:

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withId("stock-42")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

// más adelante en la prueba: el mismo id la sustituye
mockServer
    .when(request().withPath("/inventory/42"))
    .withId("stock-42")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 0}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withId('stock-42')
  .respond({ body: '{"sku": "42", "inStock": 3}' });

// más adelante en la prueba: el mismo id la sustituye
await mockServer
  .when({ path: '/inventory/42' })
  .withId('stock-42')
  .respond({ body: '{"sku": "42", "inStock": 0}' });
```

**Python**

```python
mock_server.when(HttpRequest(path="/inventory/42")).with_id("stock-42").respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)

# más adelante en la prueba: el mismo id la sustituye
mock_server.when(HttpRequest(path="/inventory/42")).with_id("stock-42").respond(
    HttpResponse(body='{"sku": "42", "inStock": 0}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 0}" }
}'
```

<!-- /tabs -->

El servidor tiene ahora una expectativa, y el artículo 42 está agotado:

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku": "42", "inStock": 0}
```

El id también quita una expectativa ([Limpiar y reiniciar](clearing-and-resetting.md)) y la encuentra en el
[panel](../../../guide/dashboard.md) y en los registros.

## Compartir un servidor entre equipos: namespaces

Una expectativa con un `namespace` responde solo a las peticiones que nombran el mismo namespace en la cabecera
`X-MockServer-Namespace` (el nombre de la cabecera es el ajuste `matchNamespaceHeader`,
[Configuración](configuration.md)). Una expectativa sin él es **global**: responde a peticiones con cualquier namespace o
con ninguno. Una petición sin la cabecera la responden solo las expectativas globales. Un namespace vacío o solo de
espacios equivale a ninguno.

Esto permite que varias suites de pruebas compartan un servidor sin responderse las peticiones unas a otras: cada suite
envía su propia cabecera y crea sus expectativas en su propio namespace.

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withNamespace("checkout-tests")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { body: '{"sku": "42", "inStock": 3}' },
  namespace: 'checkout-tests',
});
```

**Python**

```python
mock_server.upsert(Expectation(
    http_request=HttpRequest(path="/inventory/42"),
    http_response=HttpResponse(body='{"sku": "42", "inStock": 3}'),
    namespace="checkout-tests",
))
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "namespace": "checkout-tests"
}'
```

<!-- /tabs -->

Solo una petición en ese namespace recibe el nivel de existencias:

```bash status=200,404,404
curl -i -H 'X-MockServer-Namespace: checkout-tests' http://localhost:1080/inventory/42
curl -i -H 'X-MockServer-Namespace: search-tests' http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

Cada suite puede entonces quitar solo sus propias expectativas y peticiones
([Limpiar y reiniciar](clearing-and-resetting.md)); mira también
[Ejecutar pruebas en paralelo](../../../guide/running-tests-in-parallel.md).

## Etiquetar expectativas: metadata

`metadata` es un objeto JSON de etiquetas que adjuntas a una expectativa: un responsable, el nombre de una prueba, una
lista de tags. El servidor lo almacena con la expectativa y lo devuelve cuando recuperas expectativas, lo muestra en el
panel y lo escribe en los archivos de expectativas persistidas; nunca cambia con qué peticiones coincide la expectativa.
Las claves son cadenas; los valores son cualquier JSON. Cambiar solo la metadata de una expectativa, por su id, la
actualiza en su sitio.

<!-- tabs -->

**Java**

```java
import java.util.List;

mockServer
    .when(request().withPath("/inventory/42"))
    .withMetadata("owner", "checkout-team")
    .withMetadata("tags", List.of("smoke", "inventory"))
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withMetadata('owner', 'checkout-team')
  .withMetadata('tags', ['smoke', 'inventory'])
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
mock_server.when(HttpRequest(path="/inventory/42")).with_metadata(
    {"owner": "checkout-team", "tags": ["smoke", "inventory"]}
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "metadata": { "owner": "checkout-team", "tags": ["smoke", "inventory"] }
}'
```

<!-- /tabs -->

Recupera o limpia expectativas por su metadata con los parámetros de consulta `metadataKey`, `metadataValue` y
`metadataJsonPath` ([Limpiar y reiniciar](clearing-and-resetting.md),
[Registro y depuración](../../../guide/debugging.md)). La metadata cuenta para la memoria que el servidor permite para expectativas:
mantenla pequeña y nunca pongas secretos en ella. Los demás clientes también la admiten: Go
`.WithMetadataEntry(key, value)`, .NET `.WithMetadata(key, value)`, Ruby `.with_metadata(...)`, Rust
`.metadata_entry(key, value)`, PHP `->withMetadata([...])`.

## Respuestas que cambian con el tiempo

Una expectativa también puede responder con una respuesta distinta a cada petición (`httpResponses`), o participar en un
escenario con nombre cuyo estado hacen avanzar las peticiones (`scenarioName`, `scenarioState`, `newScenarioState`).
Ambos están en [Escenarios con estado](../../../guide/stateful-scenarios.md). Las llamadas adicionales antes o después de la respuesta,
como un webhook, son [Acciones antes y después](before-and-after-actions.md).

## Referencia

Los campos de una expectativa, como JSON:

| Campo | Qué contiene | Por defecto |
| --- | --- | --- |
| `httpRequest` | El matcher de petición ([Matchers de petición](../../../guide/request-matchers.md)) | coincide con todas las peticiones |
| un campo de acción | Qué hacer ([Elegir qué hace](#elegir-qué-hace)) | obligatorio |
| `times` | `{ "remainingTimes": n }`, o `{ "unlimited": true }` | ilimitado |
| `timeToLive` | `{ "timeUnit": "SECONDS", "timeToLive": n }`; unidades de `NANOSECONDS` a `DAYS`, o `{ "unlimited": true }` | ilimitado |
| `priority` | Un entero; el mayor se prueba primero, el negativo va detrás del `0` por defecto | `0` |
| `percentage` | `0` a `100`: la proporción de peticiones coincidentes a las que responde | `100` |
| `id` | Su identidad; una expectativa nueva con un id existente sustituye a esa | un UUID aleatorio |
| `namespace` | El valor de `X-MockServer-Namespace` que debe llevar una petición | ninguno: global |
| `metadata` | Un objeto JSON de etiquetas | ninguna |
| `httpResponses`, `responseMode`, `scenarioName`, `scenarioState`, `newScenarioState` | Respuestas cambiantes ([Escenarios con estado](../../../guide/stateful-scenarios.md)) | ninguno |
| `beforeActions`, `afterActions` | Llamadas adicionales alrededor de la acción ([Acciones antes y después](before-and-after-actions.md)) | ninguno |

Los métodos de cliente que los fijan:

| Campo | Java | JavaScript | Python |
| --- | --- | --- | --- |
| `times`, `timeToLive`, `priority` | `when(request, Times, TimeToLive, priority)` | `.withTimes(n)`, `.withTimeToLive({...})`, `.withPriority(n)` | `when(request, times=, time_to_live=, priority=)` |
| `id` | `.withId(id)` | `.withId(id)` | `.with_id(id)` |
| `percentage` | `.withPercentage(n)` | el JSON, `mockAnyResponse` | `Expectation(percentage=n)` |
| `namespace` | `.withNamespace(name)` | el JSON, `mockAnyResponse` | `Expectation(namespace=name)` |
| `metadata` | `.withMetadata(key, value)`, `.withMetadata(map)` | `.withMetadata(key, value)`, `.withMetadata(object)` | `.with_metadata(key, value)`, `.with_metadata(dict)` |

## Adónde ir después

| Para | Lee |
| --- | --- |
| coincidir con algo más que una ruta | [Matchers de petición](../../../guide/request-matchers.md), [Coincidencia con el cuerpo de la petición](body-matchers.md) |
| dar forma a la respuesta, ralentizarla o cortarla | [Respuestas](../../../guide/response-actions.md), [Errores y conexiones cortadas](../../../guide/error-actions.md) |
| pasar peticiones a un servicio real | [Reenvío de peticiones](../../../guide/forward-actions.md) |
| averiguar por qué una petición no coincidió | [Solución de problemas de coincidencia](../../../guide/troubleshooting-matching.md) |
| comprobar qué envió tu código | [Verificación](../../../guide/verification.md) |
| cargar expectativas desde archivos o desde una especificación OpenAPI | [Inicializar expectativas](../../../guide/initializing-expectations.md), [OpenAPI y WSDL](../../../guide/openapi.md) |
