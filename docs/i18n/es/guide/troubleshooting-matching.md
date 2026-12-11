# Diagnóstico de coincidencias

<!-- languages:begin -->
[English](../../../guide/troubleshooting-matching.md) · [Русский](../../ru/guide/troubleshooting-matching.md) · [中文](../../zh/guide/troubleshooting-matching.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/troubleshooting-matching.md: 8bf922dcbe87 -->

Una petición con la que no coincide ninguna expectativa recibe `404 Not Found`, y una petición con la que coincide la
expectativa equivocada recibe la respuesta equivocada. En ambos casos el servidor puede decirte por qué: qué expectativa
quedó más cerca, qué campos difieren y qué cambiar. Esta página muestra dónde preguntar, desde la mirada más rápida
hasta el registro completo.

```mermaid
flowchart TD
    accTitle: Dónde mirar cuando se responde mal a una petición
    accDescr: Ante un 404, lee la cabecera de pista y luego pregunta a explainUnmatched; ante una respuesta equivocada, explica la petición por su id de correlación; antes de ambas, haz lint de las expectativas.
    Q{¿Qué salió mal?} -->|404 Not Found| H[Leer x-mockserver-closest-match-hint en el 404]
    H --> U[PUT /mockserver/explainUnmatched, con correcciones sugeridas]
    Q -->|respondió otra expectativa| E[PUT /mockserver/explain?correlationId=...]
    Q -->|no estás seguro de que la expectativa pueda coincidir alguna vez| L[PUT /mockserver/lint]
```

Los ejemplos de esta página siguen un servicio de pedidos. La prueba espera que el código bajo prueba cree un pedido para
el inquilino `green`:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "create-order",
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "headers": { "X-Tenant": ["green"] },
    "body": { "type": "JSON", "json": { "item": "42", "qty": 1 } }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-17\"}" }
}'
```

pero el código bajo prueba envía esto y recibe un `404`:

```bash status=404
curl -i -X POST http://localhost:1080/orders/ \
  -H 'X-Tenant: blue' -H 'Content-Type: application/json' \
  -d '{"item": "42", "qty": 1}'
```

## Empieza por el propio 404

El `404` ya nombra la expectativa más cercana y su primera diferencia, en la cabecera
`x-mockserver-closest-match-hint`:

```text
HTTP/1.1 404 Not Found
x-mockserver-closest-match-hint: expectation create-order: path did not match (  string or regex match failed expected:     /orders    found:     /orders/ )
connection: keep-alive
content-length: 0
```

Con `attachMismatchDiagnosticToResponse` activado, el `404` lleva además un cuerpo JSON con todos los campos que difieren y
una cabecera `x-mockserver-closest-match: fields differ: path`; está desactivado por defecto para que un `404` siga vacío.
La propia pista puede desactivarse con `closestMatchHintEnabled=false` ([Configuración](configuration.md)).

Antes de profundizar, dos comprobaciones rápidas descartan las causas más comunes:

- **¿Sigue ahí la expectativa?** Una con un número limitado de `times` desaparece cuando se agota, una con `timeToLive`
  cuando caduca, y un reinicio las quita todas. Lista las activas:
  `curl -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"`.
- **¿Llegó la petición al servidor?** Si no está entre las peticiones registradas, fue a otra parte: un puerto o un host
  equivocado en el código bajo prueba, o un proxy por el medio. Lístalas:
  `curl -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS"`.

## Pregunta por qué las peticiones recientes no coincidieron con nada

`explainUnmatched` toma las peticiones que han recibido un `404` más recientemente y, para cada una, lista las
expectativas más cercanas con todos los campos que difieren, una pista de corrección por campo y, cuando lo pides, una
corrección sugerida:

<!-- tabs -->

**Java**

```java
// el cliente Java no tiene una llamada para esto: usa debugMismatch más abajo, o la REST API
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const explanation = await mockServer.explainUnmatched({ limit: 5, suggestFixes: true });
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

explanation = mock_server.explain_unmatched(limit=5, suggest_fixes=True)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{ "limit": 5, "suggestFixes": true }'
```

<!-- /tabs -->

Para el pedido, la respuesta (abreviada aquí; `differences` contiene el texto completo de cada comparación) dice que el
path y la cabecera del inquilino difieren, y cómo cambiar la expectativa para que coincida:

```text
"closestExpectations" : [ {
  "expectationId" : "create-order",
  "matchedFieldCount" : 17,
  "totalFieldCount" : 19,
  "differingFieldCount" : 2,
  "differences" : { "path" : [ … ], "headers" : [ … ] },
  "remediation" : { "path" : "check the request path", … },
  "suggestedFix" : {
    "patch" : [
      { "op" : "test", "path" : "/httpRequest/path", "value" : "/orders" },
      { "op" : "replace", "path" : "/httpRequest/path", "value" : "/orders/" },
      { "op" : "test", "path" : "/httpRequest/headers/X-Tenant", "value" : [ "green" ] },
      { "op" : "replace", "path" : "/httpRequest/headers/X-Tenant", "value" : [ "blue" ] }
    ],
    "patchedFields" : [ "path", "headers" ],
    "unpatchedFields" : [ ],
    "matchesAfterPatch" : true
  }
} ]
```

`limit` es cuántas peticiones recientes sin coincidencia se explican, 10 por defecto. Cada petición lista sus
expectativas más cercanas, y las cinco más cercanas reciben un `suggestedFix` cuando `suggestFixes` es `true`.

### Aplicar una corrección sugerida

Aquí la corrección te dice algo más útil que su parche: el código bajo prueba envía una barra final y el inquilino
equivocado, así que el error está probablemente en el código y no en la expectativa. Cuando la equivocada es la
expectativa:

- **En el [panel](dashboard.md)**, abre **Explain Unmatched Requests**, elige **Preview Fix** junto a una expectativa,
  comprueba el matcher antes y después, y elige **Apply Fix**. El panel vuelve a leer primero la expectativa y rechaza la
  corrección si algo de lo que cambia se ha editado desde entonces.
- **Tú mismo**: `patch` es un [JSON Patch](https://www.rfc-editor.org/rfc/rfc6902) de la expectativa tal como la
  devuelve `retrieve?type=ACTIVE_EXPECTATIONS`. Aplícalo a esa y envía el resultado a `PUT /mockserver/expectation`, que
  actualiza la expectativa con el mismo `id`. Cada cambio está protegido por un `test` del valor que sustituye (en una
  adición, del objeto al que se añade), así que el parche falla si esa parte se editó entretanto; las demás ediciones se
  conservan.

Qué cambia una corrección:

- solo los campos que difieren. En cabeceras, parámetros de consulta y cookies, solo se cambian las entradas que la
  petición contradice, o se quitan cuando la petición no las envía. Un cuerpo JSON emparejado por los campos que
  enumera (lo predeterminado) solo tiene cambiados los campos contradichos y quitados los campos que la petición no
  tiene, conservando marcadores como `${json-unit.any-string}`; un cuerpo JSON `STRICT`, o un cuerpo de otro tipo, se
  sustituye por el de la petición.
- no lo que no puede copiar: un matcher de certificado de cliente o de JWT, un cuerpo del que el log guardó solo una
  parte (`maxLoggedBodyBytes`), un valor que el log oculta (`redactSecretsInLog`). Se listan en `unpatchedFields` con la
  razón, y `matchesAfterPatch` es entonces `false`.

Una corrección hace que la expectativa coincida con *esta* petición, así que puede convertir una expresión regular o un
marcador en un valor literal y coincidir con menos de lo que querías. Lee la vista previa antes de aplicarla.

## Probar una petición sin enviarla

`debugMismatch` compara una petición que describes con cada expectativa activa, sin enviarla por el servidor ni
registrarla, y lista todas las diferencias de cada una:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

String report = mockServer.debugMismatch(
    request()
        .withMethod("POST")
        .withPath("/orders")
        .withHeader("X-Tenant", "blue")
);
```

**JavaScript**

```javascript
const report = await mockServer.debugMismatch({
  method: 'POST',
  path: '/orders',
  headers: { 'X-Tenant': ['blue'] },
});
```

**Python**

```python
from mockserver import HttpRequest

report = mock_server.debug_mismatch(
    HttpRequest(method="POST", path="/orders", headers={"X-Tenant": ["blue"]})
)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/debugMismatch -d '{
  "method": "POST",
  "path": "/orders",
  "headers": { "X-Tenant": ["blue"] }
}'
```

<!-- /tabs -->

Con el path corregido, solo queda el inquilino (`differences` abreviado):

```text
{
  "correlationId" : "…",
  "timestamp" : "…",
  "totalExpectations" : 1,
  "evaluatedExpectations" : 1,
  "closestMatch" : {
    "expectationId" : "create-order",
    "matchedFields" : 17,
    "totalFields" : 19
  },
  "results" : [ {
    "expectationId" : "create-order",
    "expectationPath" : "/orders",
    "expectationMethod" : "POST",
    "matches" : false,
    "matchedFieldCount" : 17,
    "totalFieldCount" : 19,
    "differences" : { "body" : [ … ], "headers" : [ … ] }
  } ]
}
```

El cuerpo también difiere, ya que la petición descrita aquí no tiene ninguno.

## Averigua por qué respondió otra expectativa

A veces una petición recibe respuesta, pero de la expectativa equivocada. Añade dos para consultar un pedido: el
inquilino `gold` recibe un descuento, con mayor prioridad, y cualquier otro inquilino recibe el pedido sin más:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "gold-tenant",
    "priority": 10,
    "httpRequest": { "method": "GET", "path": "/orders/o-17", "headers": { "X-Tenant": ["gold"] } },
    "httpResponse": { "body": "{\"orderId\": \"o-17\", \"discount\": 10}" }
  },
  {
    "id": "any-tenant",
    "httpRequest": { "method": "GET", "path": "/orders/o-17" },
    "httpResponse": { "body": "{\"orderId\": \"o-17\"}" }
  }
]'
```

Una petición del inquilino `silver` no recibe descuento. Cada petición tiene un **id de correlación** (correlation id)
que comparten sus entradas de log; toma el de esta petición de sus entradas de log y pide al servidor que la explique:

```bash
curl -s -H 'X-Tenant: silver' http://localhost:1080/orders/o-17
ID=$(curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES" \
  -d '{ "path": "/orders/o-17" }' | jq -r 'map(select(.correlationId)) | .[0].correlationId')
curl -s -X PUT "http://localhost:1080/mockserver/explain?correlationId=$ID"
```

Los clientes lo llaman `explain(correlationId)` (Java, JavaScript, Python). La respuesta, abreviada:

```text
"atArrival" : { "outcome" : "MATCHED", "expectationId" : "any-tenant", "expectationStillStored" : true },
"sameOutcomeAsAtArrival" : true,
"matchedExpectation" : { "expectationId" : "any-tenant", "position" : 2, "priority" : 0, … },
"skippedExpectations" : [ {
  "expectationId" : "gold-tenant",
  "position" : 1,
  "priority" : 10,
  "reason" : "FIELDS_DIFFER",
  "explanation" : "the request differs on: headers",
  "differences" : { "headers" : [ … ] },
  "remediation" : { "headers" : "check request headers" }
} ],
"shadowedExpectations" : [ ]
```

El servidor comprueba de nuevo la petición registrada con las expectativas en el orden en que las sirve, primero la de
mayor prioridad y después la más antigua, e informa de:

- `matchedExpectation`: la que respondería ahora, o ninguna, con `closestExpectationId` nombrando la más cercana;
- `skippedExpectations`: todas las comprobadas antes, con la `reason` por la que se pasaron por alto, una `explanation`
  en lenguaje llano y, para los campos que difieren, las `differences` y la `remediation` de `explainUnmatched`;
- `shadowedExpectations`: las situadas más abajo que también coinciden pero a las que nunca se llega;
- `atArrival`: qué ocurrió cuando llegó la petición, `MATCHED` (con el id), `NO_MATCH`,
  `FORWARDED_WITHOUT_EXPECTATION`, `RESPONDED_WITHOUT_EXPECTATION` o `UNKNOWN`, y si ese sigue siendo el resultado
  (`sameOutcomeAsAtArrival`). Un reenvío que falló con `502` añade `forwardFailure`, su motivo;
- `expectationsChangedSince`: si alguna expectativa cambió después de que llegara la petición.

| `reason` | Por qué se pasó por alto la expectativa |
| --- | --- |
| `FIELDS_DIFFER` | uno o más campos difieren: método, path, cabeceras, cuerpo, … |
| `NOT_OPERATOR` | su matcher está negado (`not`) y la petición coincide con lo que hay dentro |
| `NAMESPACE` | pertenece a otro [espacio de nombres](running-tests-in-parallel.md) |
| `INACTIVE` | sus `times` están agotados o su tiempo de vida ha terminado |
| `SCENARIO_STATE` | su [escenario](stateful-scenarios.md) está en otro estado |
| `PERCENTAGE` | coincide, pero responde solo a una parte de las peticiones |
| `CONVERSATION` | la petición coincide, pero su conversación con el LLM no |

La explicación se calcula cuando la pides, lo que no le cuesta nada al servidor mientras sirve, y refleja las
expectativas, los estados de escenario y los `times` restantes tal como están ahora: una expectativa agotada por esta
misma petición aparece como desaparecida (`atArrival.expectationStillStored` es `false`). Un cuerpo que el log acortó
(`maxLoggedBodyBytes`) se comprueba acortado, y `request.bodyTruncated` lo indica. Los valores se ocultan como en el log.
Se comprueban como máximo 500 expectativas, y `truncated` indica cuándo se alcanzó el límite. Un id de correlación que el
log no tiene (nunca visto, borrado o descartado al alcanzar `maxLogEntries`) responde `404`. En el [panel](dashboard.md),
el grupo de mensajes de log de cada petición tiene un botón **Explain** con la misma respuesta.

### Un resumen en lenguaje llano

Con un [backend LLM de ejecución](configuration.md) configurado y `llmExplainNarrationEnabled=true` en el servidor,
añade `narrate=true` a `explain` o `explainUnmatched`, y la respuesta gana una `narration`, como «la expectativa
gold-tenant quiere `X-Tenant: gold` pero la petición envió `silver`, así que la atendió la general»:

```text
"narration" : {
  "available" : true,
  "aiGenerated" : true,
  "label" : "AI-generated by the configured LLM and can be wrong; the other fields of this response are the deterministic facts",
  "provider" : "OPENAI",
  "model" : "gpt-4o-mini",
  "text" : "…"
}
```

- No se envía nada a un LLM a menos que el operador del servidor defina `llmExplainNarrationEnabled` y quien llama pida
  `narrate=true`; un backend configurado para otras funciones no basta. No se envía nada mientras se sirve una petición.
- El resumen puede ser erróneo; todos los demás campos son la respuesta propia del servidor.
- Las credenciales se sustituyen por `***REDACTED***` antes de enviar nada, diga lo que diga `redactSecretsInLog`:
  cabeceras de autorización, cookies, claves de API, tokens, contraseñas, JWT y contraseñas en URL. Los valores largos se
  acortan.
- La explicación siempre vuelve. Sin resumen, sin backend, o cuando el LLM falla o tarda más de
  `llmRequestTimeoutMillis` más dos segundos, `narration` trae `"available": false` y un `reason`. Se ejecutan como
  máximo dos resúmenes a la vez; un tercero se responde de inmediato con ese motivo.

## Leer el log

Toda petición con la que no coincidió ninguna expectativa deja un rastro en el log del servidor, en el nivel por defecto
`INFO`: la petición, una entrada «didn't match» por cada expectativa comparada, con los campos que difieren bajo
`because:`, y una expectativa más cercana. Recupera las entradas de log sobre la petición del pedido:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{ "path": "/orders/" }'
```

La entrada «didn't match» termina así:

```text
 because:

  method matched
  path didn't match:

    string or regex match failed expected:

      /orders

     found:

      /orders/

  HINT: trailing slash mismatch - expected path has no trailing '/' but received path ends with '/'
```

- Los campos se listan en el orden en que se comparan, hasta el primero que difiere; con `matchersFailFast=false` se
  listan todos. `debugMismatch` y `explainUnmatched` también los listan todos.
- Un **HINT** sigue a una diferencia que el servidor reconoce como un error común ([Causas comunes](#causas-comunes)).
- La entrada de la expectativa más cercana nombra la expectativa y cuántos de sus campos coincidieron,
  `matched 8/10 fields for request: …`.
- Una petición escribe como máximo `maxLoggedMatchFailures` entradas «didn't match», 50 por defecto; cada expectativa se
  compara igualmente, y la entrada de la expectativa más cercana dice cuántas entradas se omitieron
  (`12 further did-not-match entries were not logged (maxLoggedMatchFailures)`). `-1` las registra todas.
- Con más de 1000 expectativas almacenadas, una petición sin coincidencia se compara con las que comparten su método y
  su path (y con aquellas cuyo método o path no es un valor simple), y con un máximo de 1000 más, en el orden en que se
  servirían. La entrada de la expectativa más cercana termina entonces con `only N of M expectations were checked, so a
  closer one may exist`.
- `detailedMatchFailures=false` omite los valores esperados y encontrados.

En el [panel](dashboard.md), las entradas «didn't match» son las rosas; abre una con **…** para ver cada campo en verde
(coincidió) o en rojo (no coincidió). [Registro y depuración](debugging.md) trata de los niveles de log y de adónde va.

## Recuperar logs por id de correlación

Todas las entradas de log sobre una petición comparten su id de correlación, así que con el id obtienes exactamente la
historia de esa petición entre miles. El panel lo muestra como una etiqueta en cada grupo de entradas de log (haz clic
para copiarlo); en las entradas de log recuperadas como JSON es el campo `correlationId`. Recupera las entradas de una
petición, como texto o como entradas estructuradas:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&correlationId=$(curl -s -X PUT \
  'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES' -d '{ "path": "/orders/" }' \
  | jq -r 'map(select(.correlationId)) | .[0].correlationId')"
```

`format=LOG_ENTRIES` da cada entrada como un objeto JSON: su tipo, el id de correlación, `epochTime`, y la petición y la
respuesta completas en `httpRequest` y `httpResponse`. Donde su `message` y sus `arguments` mencionan esa petición o
respuesta, muestran la forma corta (`"POST /orders"`, `"201"`), de modo que un cuerpo grande se escribe una sola vez; la
`expectation` registrada de una petición con proxy se escribe sin cuerpos. Para el texto completo de cada mensaje,
recupera el log en texto plano.

| Para | Java | JavaScript | Python | REST API |
| --- | --- | --- | --- | --- |
| el log como texto | `retrieveLogMessages(request)` | `retrieveLogMessages(matcher)` | `retrieve_log_messages(request)` | `retrieve?type=LOGS` |
| entradas estructuradas | `retrieveLogEntries(request)` | REST API | REST API | `retrieve?type=LOGS&format=LOG_ENTRIES` |
| las entradas de una petición | `retrieveLogsByCorrelationId(id)`, `retrieveLogEntriesByCorrelationId(id)` | REST API | REST API | `&correlationId=<id>` |
| entradas en una ventana de tiempo | `retrieveLogEntries(request, fromEpochMillis, toEpochMillis)` | REST API, filtrando por `epochTime` | REST API, filtrando por `epochTime` | `format=LOG_ENTRIES`, filtrando por `epochTime` |

El `retrieveLogsByCorrelationId` del cliente Java lanza una excepción cuando el plano de control responde `400` o más:
`IllegalArgumentException` para `400`, `AuthenticationException` para `401`, `ClientException` para cualquier otro.

## Hacer lint de las expectativas

Algunas expectativas no pueden coincidir nunca, se envíe la petición como se envíe: una evaluada antes captura todas las
peticiones con las que coincidiría esta, a un path le falta su `/` inicial, `times` no permite ninguna coincidencia.
**Lint** las encuentra antes de que depures un `404`. Es solo orientativo: nunca rechaza ni cambia una expectativa. Haz
lint de dos expectativas sin almacenarlas:

```bash
curl -s -X PUT http://localhost:1080/mockserver/lint -d '[
  { "httpRequest": { "method": "GET", "path": "/orders/.*" }, "httpResponse": { "statusCode": 200 } },
  { "httpRequest": { "method": "GET", "path": "/orders/o-17" }, "httpResponse": { "statusCode": 404 } }
]'
```

La segunda no puede responder nunca, porque la primera se evalúa antes y coincide con todo `GET /orders/o-17` (campos
abreviados):

```text
"issues" : [ {
  "rule" : "SHADOWED",
  "severity" : "WARNING",
  "index" : 1,
  "summary" : "GET /orders/o-17",
  "message" : "never matches: GET /orders/.* is evaluated first (same priority, created earlier), matches every request this one matches, and never runs out (unlimited times, no time to live, scenario state or percentage); give this one a higher priority or make the other more specific",
  "relatedIndex" : 0,
  "relatedSummary" : "GET /orders/.*"
} ]
```

La respuesta también cuenta los problemas por gravedad e indica si la comprobación de sombreado se detuvo antes de
tiempo. `index` es el lugar de la entrada en el array que enviaste, desde 0.

Lint se ejecuta en estos lugares:

- **A demanda**: `PUT /mockserver/lint` con un cuerpo vacío comprueba las expectativas activas, sombreado incluido, y
  nombra cada una por su `expectationId` y su `position` en el orden de servicio (desde 1). Con expectativas en el
  cuerpo, comprueba esas sin almacenarlas. Solo lee, así que un cliente con el rol `read` puede llamarlo.
- **Al crear expectativas**: se almacenan igualmente, pero cuando una comprobación rápida de cada una por separado
  encuentra un problema, la respuesta lleva `x-mockserver-lint-warnings` con el número de problemas, y cada uno se
  registra como `WARN`. Esta comprobación no busca sombreado.
- **Al cargar un archivo de inicialización** (`--init`), al arrancar y en cada recarga con `--watch`: se carga cada
  expectativa, y los problemas, incluidos el sombreado dentro del archivo y un `id` repetido en él (gana la última
  entrada), se registran como un único `WARN` que nombra el archivo y los primeros 20. Una recarga con los mismos
  problemas no los vuelve a registrar.
- **En el [panel](dashboard.md)**: el botón **Lint** de las expectativas activas lista los mismos hallazgos, y aparece
  una insignia **Lint Warnings** cuando una expectativa que crea el panel los tiene.
- **En la línea de comandos**: `mock-server lint expectations.json` comprueba archivos sin ningún servidor en marcha
  ([Ejecutar el servidor](running.md)).
- **Desde un asistente de IA**: la herramienta MCP `lint_expectations` ([Herramientas MCP](mcp-tools.md)); `explain_request`,
  `debug_request_mismatch` y `suggest_expectation_fix` dan a los asistentes las demás respuestas de esta página.

| Regla | Qué encuentra |
| --- | --- |
| `SHADOWED` | una expectativa evaluada antes (mayor prioridad, o la misma y creada antes) coincide con todas las peticiones con las que coincide esta y nunca se agota: da a esta una prioridad mayor, o haz más estrecha la otra |
| `TIMES_ZERO`, `TIME_TO_LIVE_ZERO`, `PERCENTAGE_ZERO` | `times`, `timeToLive` o `percentage` es 0, así que nunca responde |
| `UNREACHABLE_RESPONSES` | respuestas de una lista a las que `times` nunca llega: con `times` 2, la tercera nunca se envía |
| `PATH_MISSING_LEADING_SLASH` | `orders/o-17` en lugar de `/orders/o-17` |
| `PATH_INCLUDES_SCHEME_AND_HOST` | `https://shop.example.com/orders`: el path se empareja sin esquema ni host |
| `PATH_INCLUDES_QUERY_STRING` | `/search?q=mug`: usa `queryStringParameters` |
| `PATH_GLOB_WILDCARD` | `/orders/*`: los paths son expresiones regulares, así que `/orders/.*` |
| `PATH_TEMPLATE_WITHOUT_PATH_PARAMETERS` | `/orders/{id}` sin `pathParameters`, que solo coincide con el texto `{id}` |
| `METHOD_TYPO`, `HEADER_NAME_TYPO` | un nombre cercano a uno estándar: `GTE`, `Authorisation`, `content_type` |
| `STRICT_JSON_BODY_WITH_ARRAYS` | solo informativa: el emparejamiento JSON `STRICT` de arrays exige el mismo orden y ningún elemento extra |
| `INVALID_EXPECTATION`, `DUPLICATE_ID` | en expectativas que envías o en archivos: una entrada que se rechazaría, o un `id` usado dos veces, de los cuales solo se conserva el último |

La comprobación de sombreado solo informa de una expectativa cuando puede demostrar que la anterior gana siempre, así
que puede pasar por alto un caso pero nunca informa de una que aún pueda responder. No descarga especificaciones
OpenAPI: las entradas OpenAPI se omiten y se cuentan (`openApiExpectationsSkipped`). Compara como máximo 100 000 pares
(`maxPairComparisons`) y detiene una expresión regular que tarda demasiado; `shadowCheckTruncated` es `true` cuando se
alcanzó cualquiera de los dos límites.

## Causas comunes

### Una barra final

`/orders` no coincide con `/orders/`, como en el ejemplo del pedido. Haz que los paths sean iguales, o empareja ambos con
una expresión regular, `/orders/?`. El log añade un **HINT** cuando los paths solo difieren por una barra final.

### Un charset en Content-Type

Muchos clientes envían `Content-Type: application/json; charset=utf-8`; una expectativa que exige `application/json` no
coincide con él. Deja la cabecera fuera del matcher (una cabecera que el matcher no nombra puede ser cualquiera), da el
valor completo, o empareja con una expresión regular (`application/json.*`). El log añade un **HINT**:

```text
HINT: Content-Type base type 'application/json' matches but received value includes charset: 'application/json; charset=utf-8' - consider using a substring matcher or including the charset in the expectation
```

### Un punto u otro carácter de expresión regular en el path

Un path es una expresión regular, así que `.`, `*`, `+`, `?`, `(`, `)`, `[` y `{` significan algo. `/api/v1.0/orders`
también coincide con `/api/v1X0/orders`, ya que `.` coincide con cualquier carácter; escribe `/api/v1\\.0/orders` en JSON
para un punto literal. El log añade un **HINT** cuando un path con un `.` sin escapar no coincide.

### Un cuerpo JSON que es una cadena

Un cuerpo dado como cadena se compara como cadena: `"body": "{\"item\": \"42\"}"` no coincide con `{"item":"42"}`, que
difiere en un espacio. Empareja JSON como JSON, `"body": { "type": "JSON", "json": { "item": "42" } }`, o `json(…)` en
Java.

### Cómo coincide un cuerpo JSON

Un matcher de cuerpo JSON, por defecto (`ONLY_MATCHING_FIELDS`), exige los campos que enumera e ignora los demás que
tenga la petición. Los arrays coinciden en cualquier orden, y se permiten elementos extra en el array de la petición. Un
campo que el matcher enumera y que la petición no tiene hace fallar la coincidencia. Para una comparación exacta, define
`"matchType": "STRICT"`.

### Mayúsculas y minúsculas

Los nombres de cabecera, y los valores de cabeceras, cookies y parámetros de consulta, coinciden sin distinguir
mayúsculas de minúsculas. El método y el path coinciden también sin distinguirlas, salvo que `matchExactCase` esté
activado, lo que los hace exactos. Un cuerpo de texto se compara exactamente: `Hello` no coincide con `hello`.

### Parámetros de consulta codificados

Los parámetros de consulta se decodifican antes de compararlos: `?q=blue%20mug` y `?q=blue+mug` coinciden ambos con el
valor `blue mug`.

## Referencia

### Puntos finales

| Llamada | Qué responde |
| --- | --- |
| `PUT /mockserver/explainUnmatched` | las expectativas más cercanas para las últimas peticiones sin coincidencia; cuerpo `limit` (10), `suggestFixes`; `narrate=true` |
| `PUT /mockserver/debugMismatch` | cada expectativa activa comparada con la petición del cuerpo |
| `PUT /mockserver/explain?correlationId=<id>` | por qué esa petición registrada recibió la respuesta que recibió; `narrate=true`; `404` para un id desconocido |
| `PUT /mockserver/lint` | los problemas de las expectativas activas, o de las del cuerpo |
| `PUT /mockserver/retrieve?type=LOGS` | el log; `format=LOG_ENTRIES`, `correlationId=<id>`, y un matcher de petición como cuerpo |

### Propiedades

| Propiedad | Valor por defecto | Qué hace |
| --- | --- | --- |
| `closestMatchHintEnabled` | `true` | añadir `x-mockserver-closest-match-hint` a un `404` |
| `attachMismatchDiagnosticToResponse` | `false` | dar a un `404` un cuerpo JSON con las diferencias de la expectativa más cercana |
| `detailedMatchFailures` | `true` | incluir valores esperados y encontrados en las entradas «didn't match» |
| `maxLoggedMatchFailures` | `50` | entradas «didn't match» registradas por petición; `-1` para todas |
| `matchExactCase` | `false` | emparejar el método y el path distinguiendo mayúsculas |
| `llmExplainNarrationEnabled` | `false` | permitir `narrate=true` |
| `logLevel` | `INFO` | en `INFO` se registra cada resultado de emparejamiento; `TRACE` añade el detalle propio de los matchers |

[Configuración](configuration.md) explica cómo definirlas, al arrancar o en un servidor en marcha.
