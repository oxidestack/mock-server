# Depuración con IA

<!-- languages:begin -->
[English](../../../guide/ai-debugging.md) · [Русский](../../ru/guide/ai-debugging.md) · [中文](../../zh/guide/ai-debugging.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/ai-debugging.md: 414dba08f8b7 -->

Una prueba falló: el código bajo prueba recibió un `404` donde esperaba un nivel de existencias, una verificación dice
que una solicitud nunca llegó, o una llamada reenviada devolvió `502`. Con su asistente conectado al servidor
([Configuración de MCP](../../../guide/mcp-setup.md)), describa el fallo con sus propias palabras; el asistente consulta al servidor,
que conoce cada solicitud que recibió y por qué respondió como lo hizo, e informa del campo que difiere y del cambio
que lo arregla.

Esta página recorre los fallos uno por uno: qué preguntar, qué herramientas del servidor usa el asistente y qué informa
el servidor. Cada herramienta tiene también un endpoint REST, y los ejemplos lo muestran, para que pueda ver la misma
respuesta con `curl`.

```mermaid
flowchart TD
    accTitle: Qué herramienta responde a qué fallo
    F{¿Qué salió mal?} -->|recibí 404| U[explain_unmatched_requests]
    U --> S[suggest_expectation_fix]
    F -->|recibí la respuesta equivocada| E[explain_request]
    F -->|falló la verificación| V[verify_request y retrieve_recorded_requests]
    F -->|el reenvío dio 502| W[explain_forward_failure]
    F -->|una opción parece ignorada| C[diagnose_config]
```

Los ejemplos siguen un servicio de inventario, simulado como en [Primeros pasos](../../../guide/getting-started.md): el servidor
responde a `GET /inventory/42` con el nivel de existencias.

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}
```

## ¿Por qué mi solicitud recibió un 404?

El código bajo prueba pidió `/inventory/42/`, con una barra final, y recibió `404`:

```bash status=404
curl -i http://localhost:1080/inventory/42/
```

Pregunte:

> Mi prueba recibió un 404 de mock-server. ¿Por qué?

El asistente llama a [`explain_unmatched_requests`](../../../guide/mcp-tools.md#explain_unmatched_requests). No necesita nada de
usted: el servidor enumera las solicitudes recientes que no coincidieron con ninguna expectativa, la más nueva primero,
cada una con las expectativas que más se acercaron, los campos que difieren y una pista. El mismo informe por REST:

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{"limit": 1}'
```

```json
{
  "unmatchedRequestCount": 1,
  "truncated": false,
  "unmatchedRequests": [
    {
      "method": "GET",
      "path": "/inventory/42/",
      "closestExpectations": [
        {
          "expectationPath": "/inventory/42",
          "expectationMethod": "GET",
          "matches": false,
          "matchedFieldCount": 18,
          "totalFieldCount": 19,
          "differingFieldCount": 1,
          "differences": {
            "path": ["  string or regex match failed expected:\n\n    /inventory/42\n\n   found:\n\n    /inventory/42/\n"]
          },
          "remediation": { "path": "check the request path" }
        }
      ],
      "totalExpectationsEvaluated": 1
    }
  ]
}
```

(Aquí y más abajo se omiten los ids y las marcas de tiempo.) El propio `404` lleva la versión corta en una cabecera,
que conviene mirar antes de preguntar nada:

```text
x-mockserver-closest-match-hint: expectation 96ae2af6-…: path did not match (…expected: /inventory/42 found: /inventory/42/ )
```

Cuando conoce la solicitud pero nunca llegó al servidor, o quiere probar una, el asistente usa en su lugar
[`debug_request_mismatch`](../../../guide/mcp-tools.md#debug_request_mismatch): usted describe la solicitud (método, ruta, cabeceras,
cuerpo) y el servidor la compara con cada expectativa activa. El recurso MCP `mockserver://unmatched` contiene el mismo
informe que `explain_unmatched_requests`, para un asistente que lee recursos.

## Arreglar la expectativa

Pregunte:

> Arregla mi expectativa de mock-server para que GET /inventory/42/ coincida. Muéstrame primero el cambio.

El asistente sigue el prompt ya preparado del servidor, `fix_my_expectation`: llama a
[`suggest_expectation_fix`](../../../guide/mcp-tools.md#suggest_expectation_fix), que propone, para cada expectativa cercana, un parche
JSON que haría que coincidiera, le muestra el cambio y solo cuando usted está de acuerdo envía la expectativa
parcheada con [`raw_expectation`](../../../guide/mcp-tools.md#raw_expectation), conservando su `id` para que sustituya a la anterior.
La sugerencia por REST:

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{"limit": 1, "suggestFixes": true}' \
  | jq '.unmatchedRequests[0].closestExpectations[0].suggestedFix'
```

```json
{
  "patch": [
    { "op": "test", "path": "/httpRequest/path", "value": "/inventory/42" },
    { "op": "replace", "path": "/httpRequest/path", "value": "/inventory/42/" }
  ],
  "patchedFields": ["path"],
  "unpatchedFields": [],
  "matchesAfterPatch": true
}
```

El `test` anterior a cada cambio hace que el parche falle si la expectativa cambió entretanto. Que el arreglo
corresponda a la expectativa o al código bajo prueba es decisión suya: aquí la barra es más probablemente un error del
código.

## ¿Por qué recibió la respuesta equivocada?

Dos expectativas responden a las consultas de existencias: una general con mayor prioridad y otra para el almacén del
este, que debería decir que el artículo está agotado allí.

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/reset
-->

```bash status=201,200
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "GET", "path": "/inventory/.*" },
    "httpResponse": { "statusCode": 200, "body": "{\"inStock\": 3}" },
    "priority": 10
  },
  {
    "httpRequest": { "method": "GET", "path": "/inventory/42", "queryStringParameters": { "warehouse": ["east"] } },
    "httpResponse": { "statusCode": 200, "body": "{\"inStock\": 0}" }
  }
]'
curl -s "http://localhost:1080/inventory/42?warehouse=east"
```

La respuesta es `{"inStock": 3}`. Pregunte:

> ¿Por qué GET /inventory/42?warehouse=east recibió de mock-server la respuesta general de existencias?

El asistente encuentra el **id de correlación** de la solicitud, el id que une todo lo que el servidor registró sobre
una solicitud, con [`retrieve_logs`](../../../guide/mcp-tools.md#retrieve_logs), y se lo pasa a
[`explain_request`](../../../guide/mcp-tools.md#explain_request). El servidor dice qué expectativa responde a la solicitud, por qué
perdió cada expectativa que iba por delante (campos que difieren, otro espacio de nombres, agotada, un estado de
escenario, un porcentaje) y cuáles oculta. Por REST:

```bash
ID=$(curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES" -d '{"path": "/inventory/42"}' \
  | jq -r 'map(select(.type == "RECEIVED_REQUEST")) | last | .correlationId')
curl -s -X PUT "http://localhost:1080/mockserver/explain?correlationId=$ID" | jq '.shadowedExpectations[0].explanation'
```

```text
"it also matches the request, but expectation 'e8c2bf52-…' is evaluated first because it has a higher priority (10 > 0)"
```

El arreglo es una prioridad más alta para la expectativa del este, o una más baja para la general. La explicación se
recalcula con las expectativas tal como están ahora, sin gastar ningún `times` ni mover ningún escenario; la respuesta
dice si han cambiado desde que llegó la solicitud y qué ocurrió en aquel momento (`atArrival`).

## ¿Por qué falló mi verificación?

Pregunte, nombrando la solicitud que buscaba la verificación:

> La verificación de GET /inventory/7 falló. ¿Mi código envió la solicitud equivocada o la verificación es incorrecta?

El prompt `why_did_verify_fail` guía al asistente: repite la verificación con
[`verify_request`](../../../guide/mcp-tools.md#verify_request) (o [`raw_verify`](../../../guide/mcp-tools.md#raw_verify) cuando también coincidían
cabeceras o un cuerpo), enumera lo que llegó con
[`retrieve_recorded_requests`](../../../guide/mcp-tools.md#retrieve_recorded_requests) y comprueba que el servidor está activo con
[`get_status`](../../../guide/mcp-tools.md#get_status) cuando no llegó nada en absoluto. El mensaje de fallo termina con un resumen de
las solicitudes más cercanas:

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. GET /inventory/42/ differs in: path
    2. POST /inventory/42 differs in: method, path
```

La verificación se evalúa contra las solicitudes registradas ahora, así que cuenta también las que llegaron después de
la propia comprobación de su prueba. [Verificación](../../../guide/verification.md) trata de las verificaciones en sí.

## ¿Por qué mi solicitud reenviada recibió un 502?

Una expectativa reenvía `/payments/...` a un servicio de pagos que no está en marcha, así que la llamada recibe
`502 Bad Gateway`. Pregunte:

> ¿Por qué mi solicitud a /payments/7 a través de mock-server recibió un 502?

El asistente llama a [`explain_forward_failure`](../../../guide/mcp-tools.md#explain_forward_failure) (el prompt `why_forward_failed`
lo encadena con el destino de la expectativa de reenvío). El servidor guarda cada reenvío fallido con la causa que
encontró:

```json
{
  "forwardFailureCount": 1,
  "forwardFailures": [
    {
      "method": "GET",
      "path": "/payments/7",
      "statusCode": 502,
      "forwardLoopSuspected": false,
      "reason": "upstream refused the connection: check the upstream is running and listening on the port forwarded to",
      "causeNamed": true
    }
  ]
}
```

Nombra fallos de TLS, errores de HTTP/2, nombres que no se resuelven, conexiones rechazadas y agotadas por tiempo,
rutas inexistentes, puertos locales o archivos agotados, un proxy ascendente inaccesible y un reenvío que vuelve al
propio servidor (`forwardLoopSuspected`). Los reenvíos fallidos solo se guardan con el nivel de registro `INFO` o más
detallado, que es el predeterminado.

## ¿Surtió efecto mi configuración?

Pregunte:

> ¿Está definido maxExpectations en mi mock-server y de dónde viene su valor?

[`diagnose_config`](../../../guide/mcp-tools.md#diagnose_config) enumera cada propiedad que no tiene su valor predeterminado, con su
valor y su origen (`system-property`, `properties-file`, `environment-variable`, `runtime-set`) o, si se le da un
nombre, cada propiedad que lo cumpla, incluidas las predeterminadas. Una variable `MOCKSERVER_...` mal escrita aparece
en `unrecognised`, con la propiedad que probablemente se quería escribir. Las credenciales siempre se enmascaran. Los
mismos datos de cada propiedad:

```bash
curl -s http://localhost:1080/mockserver/config | jq '.[] | select(.name == "mockserver.maxExpectations")'
```

```json
{
  "name": "mockserver.maxExpectations",
  "value": "15000",
  "source": "default"
}
```

## Detectar errores antes de ejecutar una prueba

Dos herramientas comprueban aquello en lo que está a punto de confiar:

- [`lint_expectations`](../../../guide/mcp-tools.md#lint_expectations) encuentra expectativas que nunca pueden coincidir o nunca
  responden: una oculta por otra anterior, `times` o un tiempo de vida de 0, una ruta sin la barra inicial, un método
  mal escrito, un id duplicado. Comprueba las expectativas activas, o las que usted le pase sin almacenarlas:

  ```bash
  curl -s -X PUT http://localhost:1080/mockserver/lint -d '[{
    "httpRequest": { "method": "GTE", "path": "inventory/42" },
    "httpResponse": { "statusCode": 200 }
  }]' | jq -c '.issues[] | {rule, message}'
  ```

  ```text
  {"rule":"PATH_MISSING_LEADING_SLASH","message":"never matches: request paths always start with /, so use \"/inventory/42\""}
  {"rule":"METHOD_TYPO","message":"\"GTE\" is not an HTTP method; did you mean GET?"}
  ```

- [`test_template`](../../../guide/mcp-tools.md#test_template) renderiza una plantilla de respuesta o de reenvío contra una solicitud
  de ejemplo sin crear una expectativa, e informa de la línea y la columna de un error, o de una referencia que se
  renderizó vacía.

## Capturar el tráfico real

A veces la pregunta no es por qué el servidor respondió así, sino qué responde el servicio real. Pida al asistente que
ponga el servidor en medio:

> Reenvía todo lo que haya bajo /prices/ a prices.example.com por HTTPS a través de mock-server, y regístralo.

Llama a [`create_forward_expectation`](../../../guide/mcp-tools.md#create_forward_expectation); apunte el código bajo prueba al
servidor, ejecute el escenario y pregunte:

> Muéstrame las solicitudes y respuestas a /prices/42. ¿Por qué falló la última?

[`retrieve_request_responses`](../../../guide/mcp-tools.md#retrieve_request_responses) le da al asistente cada solicitud con la
respuesta que envió el servicio real, con su estado, cabeceras y cuerpo.

A un cliente de LLM se le apunta al servidor mediante su URL base, de modo que se registre cada llamada al modelo. Con
LangChain:

```python
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(model="gpt-4o", base_url="http://localhost:1080/v1", api_key="sk-...")
```

y la expectativa reenvía `/v1/.*` a `api.openai.com`. Un agente de LangGraph hace sus llamadas mediante los objetos de
modelo ligados a sus nodos, así que la misma opción lo cubre. Una herramienta que no puede cambiar su URL base pasa por
el servidor como proxy HTTPS ([Inspección del tráfico de agentes](ai-traffic-inspection.md)).

## Del tráfico registrado a los mocks

Una vez registrado el tráfico real, puede convertirse en los mocks, de modo que la siguiente ejecución no necesite el
servicio real:

> Convierte en mocks lo que registraste de /prices/ y muéstramelos antes de añadirlos.

El asistente llama a
[`create_expectations_from_recorded_traffic`](../../../guide/mcp-tools.md#create_expectations_from_recorded_traffic) con `preview`
en `true`, le muestra las expectativas y vuelve a llamarla sin `preview` para añadirlas. O usa
[`promote_recordings`](../../../guide/mcp-tools.md#promote_recordings), que además enmascara los secretos y fusiona los intercambios
repetidos en un solo mock reutilizable. Para registrar sin escribir antes expectativas de reenvío,
[`set_operating_mode`](../../../guide/mcp-tools.md#set_operating_mode) cambia todo el servidor: `SPY` responde desde los mocks y
reenvía y registra el resto, `CAPTURE` reenvía y registra todo, `SIMULATE` vuelve a solo mocks.

## Los prompts ya preparados

El servidor ofrece prompts, que un asistente muestra como comandos (en Claude Code, `/mcp__mock-server__fix_my_expectation`
y así sucesivamente). Cada uno le dice al asistente qué herramientas llamar y en qué orden, y le pide que responda en
dos partes: los hechos que informó el servidor, cada uno con la herramienta de la que procede, y después su propia
interpretación, para que usted pueda distinguir una de otra.

| Prompt | Argumentos | Para |
| --- | --- | --- |
| `debug_unmatched_request` | `method`, `path` | una solicitud que recibió un 404 |
| `fix_my_expectation` | `method`, `path` | una expectativa que debería coincidir con una solicitud y no lo hace |
| `why_did_verify_fail` | `method`, `path` | una verificación fallida |
| `why_forward_failed` | `method`, `path` | una solicitud reenviada o por proxy que recibió un 502 |
| `create_mock_from_description` | `description` | una expectativa a partir de una frase que describe el endpoint |

[Herramientas MCP](../../../guide/mcp-tools.md) tiene sus pasos completos.

## Cómo preguntar bien

- **Nombre el método y la ruta.** «¿Por qué POST /inventory/42/reservations recibió un 404?» le da un filtro al
  asistente; «mi API está rota» no.
- **Restablezca antes de reproducir.** «Restablece mock-server, luego volveré a ejecutar la prueba» deja en el registro
  solo la ejecución sobre la que pregunta.
- **Pida primero los hechos.** «Muéstrame lo que devolvió mock-server antes de sugerir nada» evita que una conjetura
  pase por respuesta del servidor.
- **Verifique el arreglo.** Tras un cambio, pida al asistente que verifique la solicitud que espera: «Verifica que GET
  /inventory/42 se recibió exactamente una vez».

[Resolución de problemas de coincidencia](../../../guide/troubleshooting-matching.md) trata los mismos diagnósticos sin un asistente.
