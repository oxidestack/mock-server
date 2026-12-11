# Importar expectativas

<!-- languages:begin -->
[English](../../../guide/importing-expectations.md) · [Русский](../../ru/guide/importing-expectations.md) · [中文](../../zh/guide/importing-expectations.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/importing-expectations.md: 5395cf181e79 -->

Puede que ya tengas las respuestas que necesitan tus pruebas, en otra forma: tráfico que un navegador grabó como archivo HAR, una colección de Postman con ejemplos guardados, un contrato Pact o los stubs de otro servidor simulado (WireMock, Mountebank, Mockoon). `PUT /mockserver/import` convierte cualquiera de ellos en expectativas (expectations) con una sola petición, de modo que puedes partir de lo que tienes y ajustar el resultado, en lugar de escribir cada expectativa a mano.

```mermaid
flowchart TD
    accTitle: Cómo una importación se convierte en expectativas
    F[Un documento HAR, Postman, Pact, WireMock, Mountebank o Mockoon] --> I[PUT /mockserver/import]
    I --> D{¿Qué formato?}
    D -->|indicado con ?format=, o reconocido por su estructura| C[Convertir cada entrada en una expectativa]
    C --> R[Enmascarar secretos]
    R --> E[201 Created, con las expectativas almacenadas]
```

Los ejemplos importan desde cada formato el servicio de inventario de [Primeros pasos](../../../guide/getting-started.md). Cada uno escribe el archivo que importa, así que puedes pegarlo tal cual.

## Importar tráfico grabado como HAR

Las herramientas de desarrollo de un navegador guardan las peticiones que hizo una página como un archivo HAR (**Save all as HAR** en el panel de red), y muchos proxies también. Cada entrada se convierte en una expectativa que responde a la petición grabada con la respuesta grabada:

```bash status=201
cat > inventory.har <<'EOF'
{
  "log": {
    "version": "1.2",
    "creator": { "name": "browser", "version": "1" },
    "entries": [
      {
        "request": {
          "method": "GET",
          "url": "https://shop.example.com/inventory/42?warehouse=north",
          "headers": [
            { "name": "Accept", "value": "application/json" },
            { "name": "X-Tenant", "value": "acme" }
          ],
          "queryString": [ { "name": "warehouse", "value": "north" } ]
        },
        "response": {
          "status": 200,
          "headers": [ { "name": "Content-Type", "value": "application/json" } ],
          "content": { "mimeType": "application/json", "text": "{\"sku\": \"42\", \"inStock\": 3}" }
        }
      }
    ]
  }
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/import --data-binary @inventory.har
```

El servidor responde `201 Created` con lo que almacenó: un comparador del método, la ruta, los parámetros de consulta y las cabeceras que identifican la petición (aquí `X-Tenant`, pero no `Accept`), y la respuesta grabada, con su cuerpo JSON escrito de forma compacta:

```text
[ {
  "httpRequest" : {
    "method" : "GET",
    "path" : "/inventory/42",
    "queryStringParameters" : {
      "warehouse" : [ "north" ]
    },
    "headers" : {
      "X-Tenant" : [ "acme" ]
    }
  },
  "httpResponse" : {
    "statusCode" : 200,
    "headers" : {
      "Content-Type" : [ "application/json" ]
    },
    "body" : "{\"sku\":\"42\",\"inStock\":3}"
  },
  "id" : "har-f78611f95312",
  ...
} ]
```

Los clientes importan un HAR en una sola llamada:

<!-- tabs -->

**Java**

```java
import java.nio.file.Files;
import java.nio.file.Path;

mockServer.importHar(Files.readString(Path.of("inventory.har")));
```

**JavaScript**

```javascript
const fs = require('fs');

await mockServer.importHar(fs.readFileSync('inventory.har', 'utf8'));
```

**Python**

```python
from pathlib import Path

mock_server.import_har(Path("inventory.har").read_text())
```

**REST API**

```bash
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/import?format=har" --data-binary @inventory.har
```

<!-- /tabs -->

Qué conserva una importación HAR:

- Las **cabeceras de petición** que identifican la petición. Las que varían entre llamadas o describen la conexión quedan fuera del comparador: `Host`, `Date`, `User-Agent`, `Accept`, `Accept-Encoding`, `Cookie`, `Authorization`, `Connection`, `Content-Length`, `Referer`, `Origin`, las cabeceras de traza, las cabeceras hop-by-hop y las cabeceras `Proxy-*`, entre otras.
- Las **cabeceras de respuesta**, excepto `Date`, `Transfer-Encoding`, `Content-Length`, `Connection`, `Set-Cookie`, `Server`, `Vary` y las cabeceras de traza, entre otras.
- **El cuerpo de la petición** (`postData.text`) en el comparador cuando ocupa menos de 4 KB; uno mayor se deja fuera, de modo que la expectativa coincide con cualquier cuerpo.
- **Un cuerpo de respuesta en base64** (`"encoding": "base64"`), decodificado.

### Fusionar peticiones repetidas

El tráfico grabado suele llamar muchas veces a un mismo endpoint. Con `consolidate=true`, las peticiones de la misma forma se convierten en una expectativa: `parameterize=true` convierte los segmentos que varían, como `/inventory/1`, `/inventory/2`, en un parámetro de ruta (`/inventory/{id}`), y las respuestas distintas a una misma petición se convierten en una secuencia ([Escenarios con estado](../../../guide/stateful-scenarios.md)). Esta es la consolidación que usa [Grabar y reproducir](../../../guide/record-and-replay.md).

```bash status=201
curl -i -X PUT "http://localhost:1080/mockserver/import?format=har&consolidate=true&parameterize=true" --data-binary @inventory.har
```

## Importar una colección de Postman

Una colección de Postman (v2.0 o v2.1) se convierte en una expectativa por cada **ejemplo guardado**: una petición sin él no tiene respuesta que dar y se omite. Las carpetas se recorren, y la URL puede ser una cadena o la forma de objeto de Postman.

```bash status=201,200
cat > inventory.postman_collection.json <<'EOF'
{
  "info": {
    "name": "Inventory",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "Stock",
      "item": [
        {
          "name": "Get item",
          "request": { "method": "GET", "url": "https://shop.example.com/inventory/7" },
          "response": [
            {
              "name": "out of stock",
              "code": 200,
              "header": [ { "key": "Content-Type", "value": "application/json" } ],
              "body": "{\"sku\": \"7\", \"inStock\": 0}"
            }
          ]
        }
      ]
    }
  ]
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/import --data-binary @inventory.postman_collection.json
curl -i http://localhost:1080/inventory/7
```

La llamada de los clientes es `importPostmanCollection(json)` en Java y JavaScript, `import_postman_collection(json)` en Python.

## Sustituir a un proveedor con su contrato Pact

Un contrato Pact v3 enumera las interacciones que un consumidor espera de un proveedor. Importarlo convierte al servidor en ese proveedor: cada interacción pasa a ser una expectativa, cuyo id es la `description` de la interacción (`pact-<index>` cuando no la tiene). Un cuerpo de petición JSON se compara como JSON, sin importar el orden de las claves ni los espacios.

```bash status=201,404,200,200
cat > shop-inventory.json <<'EOF'
{
  "consumer": { "name": "shop" },
  "provider": { "name": "inventory" },
  "interactions": [
    {
      "description": "item 42 when sold out",
      "providerStates": [ { "name": "item 42 is sold out" } ],
      "request": { "method": "GET", "path": "/inventory/42", "query": { "warehouse": ["north"] } },
      "matchingRules": {
        "request": { "query": { "warehouse": { "matchers": [ { "match": "regex", "regex": "north|south" } ] } } }
      },
      "response": { "status": 200, "body": { "sku": "42", "inStock": 0 } }
    }
  ],
  "metadata": { "pactSpecification": { "version": "3.0.0" } }
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/pact/import --data-binary @shop-inventory.json
curl -i "http://localhost:1080/inventory/42?warehouse=south"
curl -i -X PUT http://localhost:1080/mockserver/scenario/pact-provider-state -d '{ "state": "item 42 is sold out" }'
curl -i "http://localhost:1080/inventory/42?warehouse=south"
```

- **Estados del proveedor.** Una interacción con un estado del proveedor solo responde mientras el escenario `pact-provider-state` esté en ese estado, de modo que una prueba establece el estado como lo haría el manejador de estados de un proveedor. En el ejemplo anterior, la petición recibe `404` hasta que se establece el estado, y después la respuesta de agotado ([Escenarios con estado](../../../guide/stateful-scenarios.md)).
- Las **reglas de comparación** bajo `matchingRules.request` de la interacción (`path`, `query`, `header`) amplían un valor:

| Regla | El valor coincide |
| --- | --- |
| `regex` | con la expresión regular de la regla |
| `include` | cualquier valor que contenga el valor de la regla |
| `type`, `number`, `integer`, `decimal`, `boolean` | cualquier valor que no esté vacío |
| cualquier otra, o ninguna | con el ejemplo del contrato, exactamente |

`PUT /mockserver/pact/import` solo acepta Pact; `PUT /mockserver/import?format=pact` hace lo mismo. La llamada de los clientes es `pactImport(json)` en Java y JavaScript, `pact_import(json)` en Python. Lo inverso, un contrato hecho a partir de expectativas, está en [Pact](../../../guide/pact.md).

## Migrar una suite desde WireMock, Mountebank o Mockoon

Envía los stubs de otro servidor simulado y el servidor los convierte. Estos tres formatos tienen características sin un equivalente exacto aquí, así que la respuesta es un objeto con las `expectations` que almacenó y una lista `warnings`: cada construcción que no pudo convertir uno a uno se nombra allí, en lugar de descartarse sin decir nada.

```bash status=201
cat > wiremock-mappings.json <<'EOF'
{
  "mappings": [
    {
      "request": { "method": "GET", "urlPath": "/inventory/42" },
      "response": { "status": 200, "jsonBody": { "sku": "42", "inStock": 3 } }
    },
    {
      "request": { "method": "GET", "urlPathTemplate": "/inventory/{sku}" },
      "response": { "status": 200, "body": "item {{request.path.sku}} at {{now}}", "transformers": ["response-template"] }
    }
  ]
}
EOF
curl -s -X PUT http://localhost:1080/mockserver/import --data-binary @wiremock-mappings.json | jq '.warnings'
```

```text
[
  {
    "construct": "response.transformers.response-template",
    "detail": "the template uses [{{now}}], which has no MockServer Mustache equivalent; the response is served verbatim",
    "item": "stub[1]"
  }
]
```

Cada advertencia nombra el stub (`item`), la característica (`construct`) y lo ocurrido (`detail`). Léelas después de una migración y añade a mano lo que falte.

### WireMock

La importación admite un stub, una exportación `{"mappings": [...]}` (`GET /__admin/mappings`, o el contenido de un directorio `mappings/`) o un array simple.

| WireMock | Se convierte en |
| --- | --- |
| `method`, `url`, `urlPath`, `urlPathPattern`, `urlPattern` | método; ruta y parámetros de consulta; ruta exacta; ruta por expresión regular |
| `urlPathTemplate`, con `pathParameters` | un parámetro de ruta `/inventory/{sku}`; uno sin entrada en `pathParameters` coincide con cualquier segmento único |
| `queryParameters`, `headers` con `equalTo`, `matches`, `contains`, `doesNotMatch` | comparadores de parámetros de consulta y de cabeceras |
| `bodyPatterns`: `equalToJson`, `matchesJsonPath`, `equalTo`, `contains`, `matches`, `binaryEqualTo` | comparadores de cuerpo JSON, JsonPath, exacto, subcadena, expresión regular y binario |
| `bodyPatterns`: `equalToXml`; `matchesXPath` con `xPathNamespaces` y un `equalTo` o `contains` | un comparador XML que ignora espacios, comentarios y el orden de los elementos; un comparador XPath |
| `status`, `headers`, `body`, `base64Body`, `jsonBody` | la respuesta |
| `bodyFileName` | un cuerpo de archivo del `filesDirectory` indicado en la importación |
| `fixedDelayMilliseconds`, `delayDistribution` (`fixed`, `uniform`, `lognormal`) | un retardo, o una distribución de retardo; una lognormal conserva su mediana y su percentil 99 |
| `chunkedDribbleDelay` | una respuesta fragmentada con una pausa entre fragmentos |
| `transformers: ["response-template"]` | una plantilla Mustache, cuando solo usa referencias simples (abajo) |
| `fault`: `EMPTY_RESPONSE`; `MALFORMED_RESPONSE_CHUNK`, `RANDOM_DATA_THEN_CLOSE`; `CONNECTION_RESET_BY_PEER` | la conexión cerrada sin respuesta; los mismos bytes y luego cerrada (solo cerrada, sobre HTTP/2); un reinicio TCP ([Crear expectativas](../../../guide/error-actions.md)) |
| `proxyBaseUrl` | un reenvío a ese host |
| `postServeActions`, webhooks de `serveEventListeners` | [acciones posteriores](before-and-after-actions.md), con su retardo |
| `scenarioName`, `requiredScenarioState`, `newScenarioState` | un [escenario](../../../guide/stateful-scenarios.md), que empieza en `Started` |
| `priority` | `priority`, invertida: el `1` de WireMock es el más alto |

- **Plantillas.** Un stub con `response-template` se convierte en una plantilla Mustache cuando cada `{{...}}` de su cuerpo y sus cabeceras es uno de `request.method`, `request.path`, `request.body`, `request.query.<name>`, `request.headers.<name>` (con `.[n]` para un valor posterior), `request.cookies.<name>`, `request.path.<name>` para un stub con `urlPathTemplate`, o `request.pathSegments.[n]` para una ruta exacta. Los helpers como `{{now}}`, `{{jsonPath ...}}` o `{{#if}}`, y las llaves triples, no se convierten: el cuerpo se sirve tal como está escrito, con una advertencia que enumera lo que hay que reescribir. Un valor de petición que termina en una barra invertida rompe la respuesta renderizada, y la importación lo advierte para cada plantilla que renderiza valores de la petición. Sin el transformador, `{{...}}` se sirve tal como está escrito, como lo sirve WireMock.
- **Webhooks.** `{{originalRequest.method}}`, `{{originalRequest.headers.<name>}}`, `{{originalRequest.query.<name>}}` y `{{jsonPath originalRequest.body '$.a.b'}}` se convierten; cualquier otra referencia se envía tal como está escrita, con una advertencia.
- **Archivos de cuerpo.** Pasa el directorio `__files` de WireMock, tal como está en la máquina que ejecuta el servidor: `PUT /mockserver/import?format=wiremock&filesDirectory=/wiremock/__files`. Un archivo ausente, o un nombre o enlace que lleva fuera del directorio, da una advertencia; sin `filesDirectory`, cada `bodyFileName` da una y el stub no tiene cuerpo. La importación puede servir cualquier archivo que el servidor pueda leer en ese directorio, así que protege el plano de control ([Autenticación del plano de control](control-plane-auth.md)) donde lleguen llamantes no confiables. Para responder a las peticiones `GET` y `HEAD` no comparadas desde `__files` como lo hace WireMock, arranca el servidor con `staticFilesDirectory` apuntando a él ([Configuración](configuration.md)).
- **Advertido, no convertido:** los comparadores de cookie y `basicAuthCredentials`, `multipartPatterns`, el comparador de resultado de un objeto `matchesJsonPath`, los marcadores de `equalToXml`, el tope `maxValue` de la lognormal, los transformadores personalizados y `transformerParameters`, los listeners de eventos de servicio distintos de los webhooks, el `metadata` del stub y `persistent` (usa `persistExpectations`). Un transformador personalizado o un filtro de peticiones puede convertirse en una [extensión](../../../guide/extensions.md), que se aplica a todas las peticiones y no a stubs elegidos.

### Mountebank

La importación admite un imposter, una configuración `{"imposters": [...]}` o un array simple; solo se importan los imposters `http` y `https`, los demás se omiten con una advertencia.

- Los **predicados** `equals`, `deepEquals`, `contains`, `matches`, `exists`, `startsWith` y `endsWith` sobre `method`, `path`, `query`, `headers` y `body` se convierten en un solo comparador de petición. Aquí comparan distinguiendo mayúsculas de minúsculas, y la importación lo advierte.
- **Respuestas:** `is` se convierte en una respuesta, `proxy` en un reenvío, `fault` en una conexión rota (`CONNECTION_RESET_BY_PEER` un reinicio TCP, las demás un cierre). `_behaviors.wait` se convierte en un retardo, `_behaviors.repeat` en un número de repeticiones, y varias respuestas `is` en una expectativa que responde con cada una por turno.
- **Advertido, no convertido:** los predicados `and`, `or` y `not`, `inject`, y los comportamientos `decorate`, `copy`, `lookup` y `shellTransform`.

### Mockoon

La importación admite una exportación de entorno, con su `routes` de nivel superior.

- El `method` y el `endpoint` de una ruta se convierten en el comparador; un segmento `:param` coincide con cualquier segmento único.
- El `statusCode`, `headers`, `body` y `latency` de una respuesta se convierten en la respuesta. Sus `rules` (sobre la consulta, una cabecera o el cuerpo) se convierten en comparadores, con prioridades que conservan el orden de la ruta, de modo que la respuesta `default` recoge el resto. Los modos `SEQUENTIAL` y `RANDOM` se convierten en una lista de respuestas en ese modo.
- **Advertido, no convertido:** las rutas `crud`, las reglas sobre cookies o la ruta, los operadores `null` y `empty_array`, las reglas combinadas con `OR` (se conserva la primera), los cuerpos de archivo, los data buckets y las plantillas `{{...}}` (se sirven tal como están escritas).

Insomnia no es un formato que lea la importación: exporta desde Insomnia como HAR e importa eso.

## Recargar tráfico grabado

Con `persistRecordedRequestsToDisk` activado, el servidor añade cada intercambio que registra a un archivo NDJSON ([Inicializar expectativas](initializing-expectations.md)). `format=recording` vuelve a cargar ese archivo: los intercambios vuelven a ser peticiones registradas, que puedes recuperar y verificar, en lugar de expectativas. Envía el archivo en el cuerpo:

```bash status=201,200
printf '%s\n' '{"httpRequest":{"method":"GET","path":"/inventory/42"},"httpResponse":{"statusCode":200,"body":"{\"sku\": \"42\", \"inStock\": 3}"}}' > recorded.ndjson
curl -i -X PUT "http://localhost:1080/mockserver/import?format=recording" --data-binary @recorded.ndjson
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/42" }'
```

o, con `source=disk` y sin cuerpo, haz que el servidor lea su propio archivo en `persistedRecordedRequestsPath`; sin él responde `400`, nombrando la ruta que buscó.

- Una línea que no es un intercambio completo, como la última línea tras un fallo, se omite, y la cabecera `x-mockserver-recorded-requests-skipped` las cuenta. Un archivo vacío no carga nada.
- Los intercambios recargados no se vuelven a escribir en el archivo, así que recargar nunca lo hace crecer.
- Se registran como reenviados, de modo que una verificación por disposición cuenta un intercambio simulado como reenviado.
- El formato nunca se adivina: nómbralo.

## Mantener los secretos fuera de las expectativas importadas

El tráfico grabado lleva credenciales. La importación las enmascara antes de almacenar nada, con el valor `***REDACTED***`:

- Las **cabeceras** como `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, `X-Api-Key` y `X-Auth-Token` conservan su nombre, con el valor enmascarado.
- Los **campos JSON** como `password`, `secret`, `token`, `api_key`, `apiKey`, `access_token` y `refresh_token`, en los cuerpos de petición y de respuesta.
- **Comparadores de cuerpo:** los campos dentro de comparadores JSON, exactos, de subcadena y binarios se enmascaran; un comparador XML u otro que contenga el nombre de un campo enmascarado se sustituye por completo. Un comparador enmascarado solo coincide con una petición que lleve la máscara, y la importación lo advierte. Las expresiones XPath, JsonPath y regulares, y los comparadores exactos o de subcadena que empiezan con una cadena entre comillas o un número seguido de más texto (`"api_key":"abc"`), no se enmascaran; la importación advierte de cualquiera que nombre un campo enmascarado, para que lo revises.

| Parámetro de consulta | Efecto |
| --- | --- |
| `redactSensitiveData=false` | almacenar todo tal cual, para archivos que solo contienen credenciales de prueba |
| `additionalRedactedHeaders=X-Tenant,X-Internal-Key` | enmascarar también estas cabeceras |
| `additionalRedactedBodyFields=clientSecret,privateKey` | enmascarar también estos campos JSON |

El enmascarado se aplica a todos los formatos, incluidas las grabaciones.

## Cómo funciona

**El formato** es el parámetro de consulta `format` cuando das uno, y si no se reconoce a partir del documento:

| El documento tiene | Formato |
| --- | --- |
| `log.entries` | `har` |
| `info` e `item` | `postman` |
| un array `interactions` de nivel superior | `pact` |
| un array `mappings`, o un stub con `request.urlPath` o `urlPattern`, o `response.fault` o `jsonBody` | `wiremock` |
| un array `imposters`, o `protocol` y `stubs` | `mountebank` |
| un array `routes` de nivel superior | `mockoon` |
| — | `recording`, solo cuando se nombra |

**Ids.** El id de una expectativa de HAR o Postman sale del formato y de la petición que compara (`har-f78611f95312`, o `postman-get-item-da9ffcdb71e1` con el nombre de la petición de Postman). Importar de nuevo el mismo archivo actualiza sus expectativas en el sitio, también cuando solo cambiaron las respuestas; un archivo distinto añade las suyas y solo reemplaza una entrada para exactamente la misma petición. Una petición que aparece dos veces en un archivo recibe `-2`, `-3` y así sucesivamente. Los demás formatos numeran sus entradas (`wiremock-0`, `mountebank-0-0`, `mockoon-route-0-0`), salvo Pact, que usa la descripción.

**Vida útil.** Las expectativas importadas tienen `times` y `timeToLive` ilimitados. Cámbialas después con `PUT /mockserver/expectation` y su id.

**Errores.** La importación responde `400` con un mensaje ante un cuerpo vacío, un cuerpo que no es JSON, un formato que no reconoce (`unable to auto-detect import format — use ?format=har, ...`), un `format` que no conoce (`unsupported import format: insomnia (supported formats: ...)`) o un documento sin la estructura que necesita su formato.

## Referencia

| Petición | Respuesta |
| --- | --- |
| `PUT /mockserver/import` | `201` con las expectativas almacenadas; para WireMock, Mountebank y Mockoon, `{"expectations": [...], "warnings": [...]}`; para una grabación, los intercambios cargados |
| `PUT /mockserver/pact/import` | `201` con las expectativas almacenadas a partir de un contrato Pact |

| Parámetro de consulta | Valores |
| --- | --- |
| `format` | `har`, `postman`, `pact`, `wiremock`, `mountebank`, `mockoon`, `recording` |
| `consolidate`, `parameterize` | `true` para fusionar peticiones HAR repetidas y convertir los segmentos que varían en parámetros de ruta |
| `filesDirectory` | WireMock: el directorio `__files` en la máquina del servidor |
| `source` | `disk`: con `format=recording`, lee el archivo del propio servidor |
| `redactSensitiveData`, `additionalRedactedHeaders`, `additionalRedactedBodyFields` | enmascarado, arriba |

## Adónde ir después

| Para | Lee |
| --- | --- |
| cargar las expectativas importadas en cada arranque | [Inicializar expectativas](initializing-expectations.md), con la respuesta de `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` guardada en un archivo |
| grabar en su lugar el tráfico de un servicio real a través del servidor | [Grabar y reproducir](../../../guide/record-and-replay.md) |
| crear expectativas a partir de una especificación OpenAPI | [OpenAPI](../../../guide/openapi.md) |
| migrar una suite de pruebas, no solo sus stubs | [Migrar desde MockServer](migrating.md) |
