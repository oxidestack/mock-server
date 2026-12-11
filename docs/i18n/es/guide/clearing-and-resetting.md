# Limpiar y reiniciar

<!-- languages:begin -->
[English](../../../guide/clearing-and-resetting.md) · [Русский](../../ru/guide/clearing-and-resetting.md) · [中文](../../zh/guide/clearing-and-resetting.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/clearing-and-resetting.md: 4304b4a11bb1 -->

Las expectativas y las peticiones registradas permanecen en el servidor hasta que las eliminas. Entre pruebas
normalmente quieres un servidor limpio, que es un **reinicio** (reset). A veces quieres menos: quitar las expectativas
de una prueba y conservar las compartidas, olvidar las peticiones enviadas durante la preparación para que no cuenten en
una verificación, o ordenar un servidor de larga duración sin molestar a nadie. Eso es una **limpieza** (clear),
acotada por lo que elimina y por las expectativas o peticiones a las que se aplica.

```mermaid
flowchart TD
    accTitle: Elegir entre un reinicio y una limpieza
    accDescr: Un reinicio vacía todo el servidor; una limpieza elimina expectativas, peticiones registradas o ambas, todas o solo las que selecciona un filtro.
    S[¿Qué debe desaparecer?] --> R{¿Todo, para la siguiente prueba?}
    R -->|sí| RESET[PUT /mockserver/reset]
    R -->|no| T{¿Expectativas, peticiones registradas o ambas?}
    T -->|expectativas| E["clear?type=expectations"]
    T -->|peticiones registradas| L["clear?type=log"]
    T -->|ambas| A["clear?type=all"]
    E --> F[acotada por un criterio de petición, un id, un espacio de nombres, metadatos o «nunca usada»]
    L --> F
    A --> F
```

Los ejemplos de esta página trabajan con la suite de pruebas de un catálogo que simula dos servicios: el servicio de
inventario, cuyas expectativas pertenecen a un equipo llamado `team-catalogue`, y el servicio de precios. Prepáralos:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "stock-42",
    "httpRequest": { "method": "GET", "path": "/inventory/42" },
    "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
    "metadata": { "owner": "team-catalogue", "tags": ["smoke"] }
  },
  {
    "id": "stock-7",
    "httpRequest": { "method": "GET", "path": "/inventory/7" },
    "httpResponse": { "body": "{\"sku\": \"7\", \"inStock\": 0}" },
    "metadata": { "owner": "team-catalogue" }
  },
  {
    "id": "price-42",
    "httpRequest": { "method": "GET", "path": "/prices/42" },
    "httpResponse": { "body": "{\"sku\": \"42\", \"price\": \"9.90\"}" }
  }
]'
```

y envía una petición a cada uno, como haría el código bajo prueba:

```bash
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/7
curl -s http://localhost:1080/prices/42
```

## Reiniciar entre pruebas

Un reinicio vacía el servidor: todas las expectativas, todas las peticiones registradas y entradas del registro, y todo
lo demás que una prueba puede preparar (la lista completa está en [Qué elimina un reinicio](#qué-elimina-un-reinicio)).
Hazlo antes de cada prueba, para que lo que una prepare o envíe no pueda cambiar el resultado de otra.

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.reset();
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.reset();
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.reset()
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '[{"id": "stock-42", "httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}, "metadata": {"owner": "team-catalogue", "tags": ["smoke"]}}, {"id": "stock-7", "httpRequest": {"method": "GET", "path": "/inventory/7"}, "httpResponse": {"body": "{\"sku\": \"7\", \"inStock\": 0}"}, "metadata": {"owner": "team-catalogue"}}, {"id": "price-42", "httpRequest": {"method": "GET", "path": "/prices/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"price\": \"9.90\"}"}}]'
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/7
curl -s http://localhost:1080/prices/42
-->

Un reinicio responde `200` y no admite cuerpo; si se envía uno, se ignora. En un servidor que comparten varias suites a
la vez, no reinicies: limpia tus propias expectativas ([Ejecutar pruebas en paralelo](../../../guide/running-tests-in-parallel.md)). Los
ejemplos siguientes parten de nuevo de las expectativas y peticiones del catálogo de arriba.

## Olvidar las peticiones, conservar las expectativas

`type=log` limpia lo que el servidor ha registrado y deja las expectativas en su sitio. Una prueba que primero calienta
el código bajo prueba puede olvidar las peticiones del calentamiento, para que solo cuenten en sus verificaciones las
peticiones de la prueba propiamente dicha:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.model.ClearType;

mockServer.clear(request(), ClearType.LOG);
```

**JavaScript**

```javascript
await mockServer.clear({}, 'LOG');
```

**Python**

```python
mock_server.clear(None, "log")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=log"
```

<!-- /tabs -->

Las expectativas siguen respondiendo, pero ya no hay nada registrado:

```bash status=200,202
curl -s -i http://localhost:1080/inventory/42
curl -s -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

La verificación ve exactamente la petición enviada tras la limpieza. Las entradas limpiadas desaparecen a la vez de toda
recuperación, verificación y vista del panel. Mientras `logLevel` sea `INFO` o más detallado, siguen ocupando su lugar en
el registro, contadas frente a `maxLogEntries` y `maxEventLogSizeInBytes`, hasta que entradas más nuevas las desplazan
por ser las más antiguas; en `WARN` y superiores se eliminan en el acto. Un [reinicio](#reiniciar-entre-pruebas) elimina
todo de golpe, así que reiniciar es como un servidor de larga duración devuelve la memoria que ocupan sus peticiones
registradas.

## Eliminar algunas expectativas

Da un criterio de petición y la limpieza se aplica a lo que lo cumple. Con `type=expectations`, elimina las expectativas
cuyo criterio de petición coincide con el que das, y conserva las peticiones registradas. El artículo 7 ya no hace falta:

<!-- tabs -->

**Java**

```java
mockServer.clear(
    request().withPath("/inventory/7"),
    ClearType.EXPECTATIONS
);
```

**JavaScript**

```javascript
await mockServer.clear({ path: '/inventory/7' }, 'EXPECTATIONS');
```

**Python**

```python
from mockserver import HttpRequest

mock_server.clear(HttpRequest(path="/inventory/7"), "expectations")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{ "path": "/inventory/7" }'
```

<!-- /tabs -->

```bash status=404
curl -s -i http://localhost:1080/inventory/7
```

Un criterio con `type=log` limpia solo las peticiones registradas que cumple; con `type=all`, o sin `type`, ambas. Un
criterio vacío (`{}`, o `request()` en Java) no acota nada: limpia todo lo de ese tipo, incluidas las expectativas DNS,
binarias y negadas.

El criterio también puede ser una operación OpenAPI (`specUrlOrPayload` y `operationId`), que limpia las expectativas y
las peticiones registradas de esa operación; los clientes aquí solo admiten criterios de petición HTTP, así que envíala
con la REST API.

## Eliminar una expectativa por su id

Un id selecciona una expectativa y, salvo que `type` diga otra cosa, también sus peticiones registradas. El mock del
servicio de precios desaparece junto con la petición que se le envió:

<!-- tabs -->

**Java**

```java
mockServer.clear("price-42");
```

**JavaScript**

```javascript
await mockServer.clearById('price-42', 'ALL');
```

**Python**

```python
mock_server.clear_by_id("price-42")
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "id": "price-42" }'
```

<!-- /tabs -->

Un id que ninguna expectativa tiene responde `400` con `No expectation found with id …`:

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "id": "price-43" }'
```

## Limpiar por espacio de nombres (multiinquilino)

Una expectativa puede llevar un **espacio de nombres** (namespace), de modo que responda solo a las peticiones de una
prueba o de un equipo que comparte el servidor ([Ejecutar pruebas en paralelo](../../../guide/running-tests-in-parallel.md)).
`namespace=` en una limpieza elimina las expectativas de ese espacio de nombres y nada más:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"namespace": "team-checkout", "httpRequest": {"path": "/cart/17"}, "httpResponse": {"body": "{}"}}'
-->

<!-- tabs -->

**Java**

```java
mockServer.clearByNamespace("team-checkout");
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?namespace=team-checkout"
```

<!-- /tabs -->

Las peticiones registradas no tienen espacio de nombres, así que se conservan, incluso con `type=all`. El espacio de
nombres también puede llegar en la cabecera `X-MockServer-Namespace` de la petición de limpieza (la cabecera que nombra
[`matchNamespaceHeader`](configuration.md)); si están ambos, gana el parámetro de consulta. Los clientes de JavaScript y
Python no tienen una llamada para ello: envía la petición de arriba. Un `namespace=` vacío responde `400` y no limpia
nada.

## Limpiar por metadatos o por expectativas sin usar

Otros dos filtros seleccionan expectativas por lo que sabes de ellas y no por las peticiones que cumplen. Eliminan solo
expectativas y dejan las peticiones registradas, incluso con `type=all`; con `type=log` responden `400`.

### Limpiar por metadatos

Los metadatos son el objeto JSON que puede llevar una expectativa ([Crear expectativas](../../../guide/creating-expectations.md)). Esto
limpia todas las expectativas de las que es dueño `team-catalogue`:

<!-- tabs -->

**Java**

```java
mockServer.clearByMetadata("owner", "team-catalogue");
```

**JavaScript**

```javascript
await mockServer.clearByMetadata('owner', 'team-catalogue');
```

**Python**

```python
mock_server.clear_by_metadata("owner", "team-catalogue")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations&metadataKey=owner&metadataValue=team-catalogue"
```

<!-- /tabs -->

Un JSONPath sobre los metadatos selecciona por cualquier cosa que contengan, como una etiqueta. Deja que
`curl -G --data-urlencode` lo codifique:

```bash
curl -i -X PUT -G http://localhost:1080/mockserver/clear \
  --data-urlencode "type=expectations" \
  --data-urlencode "metadataJsonPath=\$.tags[?(@ == 'smoke')]"
```

### Limpiar las expectativas que nunca se usaron

`unmatched=true` selecciona las expectativas que no han cumplido ninguna petición desde que se crearon o se modificaron
por última vez: los mocks que una suite prepara y ya no necesita. `clearUnmatchedExpectations()` en Java y JavaScript,
`clear_unmatched_expectations()` en Python:

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations&unmatched=true"
```

### Los filtros

| Parámetro | Selecciona las expectativas cuyos |
| --- | --- |
| `metadataKey` | metadatos tienen esta clave, con cualquier valor (`clearByMetadataKey` en los clientes) |
| `metadataValue` | valor bajo `metadataKey` es igual a este, como texto o como JSON: `42` coincide con el número 42 y con el texto `"42"`, `%22team-a%22` con el texto `team-a` |
| `metadataJsonPath` | metadatos dan un resultado para este JSONPath |
| `unmatched` | `true`: nunca han cumplido una petición |

- **Combinados**, entre sí, con `namespace`, o con un criterio de petición o un id en el cuerpo, una expectativa se
  elimina solo si cumple todos a la vez.
- **Codifica los valores.** `%` es `%25`, `+` es `%2B` (un `+` sin codificar es un espacio), `&` es `%26`, `#` es `%23`
  (un cliente HTTP descarta todo desde un `#` sin codificar); `curl -G --data-urlencode` lo hace por ti.
- **Salvaguardas.** Un valor vacío (`metadataKey=` por una variable de script sin definir), `unmatched=false` solo, un
  parámetro dado dos veces, uno cuyo nombre empieza por `metadata` o `unmatched` pero no es ninguno de estos
  (`metadata_key`) y una cadena de consulta que no se puede decodificar (`metadataValue=100%`) responden `400`, y no se
  limpia nada. Los nombres no distinguen mayúsculas de minúsculas.

> [!WARNING]
> Cualquier otro parámetro desconocido se ignora. Un filtro mal escrito, `metaKey=owner`, deja la limpieza sin filtro, y
> elimina todas las expectativas de su tipo.

Los valores se toman tal cual: un valor que empieza por `!` o `?` no es un criterio negado ni opcional.

## Qué elimina un reinicio

Un reinicio, `PUT /mockserver/reset`, elimina:

- todas las expectativas, los estados de escenario y los temporizadores de los [escenarios con estado](../../../guide/stateful-scenarios.md),
  y los criterios recordados que permiten [verificar por el id](../../../guide/verification.md) de una expectativa eliminada;
- todas las peticiones, respuestas y entradas de registro;
- los [recursos CRUD](../../../guide/crud-data-store.md) y el [almacén de archivos](../../../guide/file-storage.md);
- lo que el plano de control configuró para otros protocolos y herramientas: los proveedores de identidad simulados
  ([OIDC](../../../guide/oidc-provider.md), [SAML](../../../guide/saml.md), [SCIM](../../../guide/scim.md)), las [reglas WebAssembly](../../../guide/wasm-rules.md), los
  experimentos de [caos](chaos-testing.md) y las ejecuciones de [inyección de carga](../../../guide/load-injection.md), los
  [puntos de interrupción](../../../guide/interactive-breakpoints.md), los informes de [deriva](../../../guide/drift-detection.md), los contadores de
  límite de frecuencia y las métricas.

Deja la configuración y el [reloj](../../../guide/clock-control.md): un reloj congelado sigue congelado. Con las
[expectativas persistidas](../../../guide/persisting-expectations.md) activadas, el archivo se reescribe sin ellas.

Una limpieza nunca toca nada que no sean expectativas y peticiones registradas.

## Referencia

### `PUT /mockserver/clear`

| Parte | Significado |
| --- | --- |
| parámetro de consulta `type` | `all` (por defecto), `expectations` o `log`, en cualquier caso; cualquier otro valor responde `400` |
| cuerpo | un criterio de petición (HTTP, OpenAPI, DNS o binario), o `{ "id": … }`; ninguno selecciona todo |
| parámetro de consulta o cabecera `namespace` | solo las expectativas de ese espacio de nombres |
| `metadataKey`, `metadataValue`, `metadataJsonPath`, `unmatched` | solo las expectativas seleccionadas como se ha descrito |

La respuesta es `200` sin cuerpo, o `400` con el motivo como texto.

| | Expectativas | Peticiones registradas y registro |
| --- | --- | --- |
| `clear?type=expectations` | eliminadas | conservadas |
| `clear?type=log` | conservadas | eliminadas |
| `clear?type=all`, o sin `type` | eliminadas | eliminadas |
| un filtro de espacio de nombres, metadatos o `unmatched` | eliminadas | conservadas |
| `reset` | eliminadas | eliminadas, junto con todo lo de [Qué elimina un reinicio](#qué-elimina-un-reinicio) |

### Las llamadas en cada cliente

| Para | Java | JavaScript | Python |
| --- | --- | --- | --- |
| reiniciar | `reset()` | `reset()` | `reset()` |
| limpiar por criterio | `clear(request)`, `clear(request, ClearType)` | `clear(matcher, type)` | `clear(request, clear_type)` |
| limpiar por id | `clear(id)`, `clear(id, ClearType)` | `clearById(id, type)` | `clear_by_id(id)` |
| limpiar un espacio de nombres | `clearByNamespace(namespace)` | REST API | REST API |
| limpiar por metadatos | `clearByMetadata(key, value)`, `clearByMetadataKey(key)`, `clear(request, ExpectationFilter)` | `clearByMetadata`, `clearByMetadataKey`, `clearWithFilter` | `clear_by_metadata`, `clear_by_metadata_key`, `clear(…, expectation_filter=…)` |
| limpiar lo no usado | `clearUnmatchedExpectations()` | `clearUnmatchedExpectations()` | `clear_unmatched_expectations()` |
