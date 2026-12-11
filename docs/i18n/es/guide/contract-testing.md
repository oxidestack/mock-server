# Pruebas de contrato

<!-- languages:begin -->
[English](../../../guide/contract-testing.md) · [Русский](../../ru/guide/contract-testing.md) · [中文](../../zh/guide/contract-testing.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/contract-testing.md: 225ba644fc90 -->

Un contrato solo sirve mientras ambas partes lo cumplen. mock-server lo comprueba de tres maneras: ejercita un servicio en
marcha con una petición por cada operación de su especificación OpenAPI y comprueba las respuestas, contrasta con una
especificación el tráfico que ya ha visto, y trabaja con contratos Pact escritos por los consumidores.

| Tienes | Quieres saber | Usa |
| --- | --- | --- |
| una especificación OpenAPI y un servicio en marcha | ¿responde el servicio como dice la especificación? | [Probar un servicio contra su especificación](#probar-un-servicio-contra-su-especificación) |
| una especificación OpenAPI y tráfico grabado | ¿las peticiones y respuestas que pasaron por el servidor la cumplieron? | [Comprobar el tráfico grabado](#comprobar-el-tráfico-grabado-contra-una-especificación) |
| un contrato Pact | ¿lo cumplen mis simulaciones, o puede sustituir al proveedor? | [Pact](../../../guide/pact.md) |

Los ejemplos usan un servicio de pedidos con dos operaciones, `GET /orders/{id}` y `POST /orders`.

## Probar un servicio contra su especificación

`PUT /mockserver/contractTest` recibe la especificación y la URL base del servicio. Para cada operación construye una
petición de ejemplo, la envía y comprueba la respuesta con las respuestas declaradas de la operación:

```mermaid
sequenceDiagram
    accTitle: Una ejecución de prueba de contrato
    accDescr: La prueba pide a mock-server que ejecute una prueba de contrato; mock-server envía al servicio una petición de ejemplo por operación y devuelve un informe.
    participant T as Tu prueba o pipeline
    participant M as mock-server
    participant S as Servicio de pedidos
    T->>M: PUT /mockserver/contractTest, spec y baseUrl
    M->>S: GET /orders/7
    S-->>M: 200, el pedido
    M->>S: POST /orders, {"sku": "42"}
    S-->>M: 404
    M-->>T: 200, el informe: getOrder pasó, createOrder falló
```

Aquí el servicio bajo prueba es el propio servidor, con una expectativa que hace las veces del `GET /orders/{id}` del
servicio de pedidos, y nada para `POST /orders`:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/orders/{id}", "pathParameters": { "id": ["[0-9]+"] } },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"id\": 7, \"status\": \"shipped\"}"
  }
}'
```

Guarda la especificación del servicio de pedidos como `orders.yaml` y ejecuta la prueba. La especificación viaja como una
cadena en el cuerpo de la petición, que aquí construye `jq`:

```bash
cat > orders.yaml <<'YAML'
openapi: 3.0.0
info: { title: Orders API, version: 1.0.0 }
paths:
  /orders/{id}:
    get:
      operationId: getOrder
      parameters:
        - { name: id, in: path, required: true, schema: { type: integer }, example: 7 }
      responses:
        "200":
          description: the order
          content:
            application/json:
              schema:
                type: object
                required: [id, status]
                properties: { id: { type: integer }, status: { type: string } }
  /orders:
    post:
      operationId: createOrder
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { sku: { type: string } }, example: { sku: "42" } }
      responses:
        "201": { description: created }
YAML
jq -n --rawfile spec orders.yaml '{ spec: $spec, baseUrl: "http://localhost:1080" }' |
  curl -s -X PUT http://localhost:1080/mockserver/contractTest -d @-
```

La respuesta es `200` siempre que la ejecución terminó; `allPassed` indica si el servicio cumplió el contrato:

```json
{
  "baseUrl" : "http://localhost:1080",
  "totalOperations" : 2,
  "passed" : 1,
  "failed" : 1,
  "allPassed" : false,
  "results" : [ {
    "operationId" : "getOrder",
    "method" : "GET",
    "path" : "/orders/{id}",
    "statusCodeReceived" : 200,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "createOrder",
    "method" : "POST",
    "path" : "/orders",
    "statusCodeReceived" : 404,
    "passed" : false,
    "validationErrors" : [ "response status code 404 not defined in OpenAPI spec for operation createOrder - defined response status codes are 201" ]
  } ]
}
```

Añade `"operationId": "getOrder"` al cuerpo para ejecutar una sola operación.

### Desde el código de las pruebas

El cliente Java tiene `contractTest(spec, baseUrl)` y `contractTest(spec, baseUrl, operationId)`, que devuelven un
`ContractReport` (`total()`, `passed()`, `failed()`, `allPassed()`, `results()`). Cada `ContractResult` separa los errores en
`requestErrors()` y `responseErrors()`, mientras que el informe REST tiene una sola lista `validationErrors`. Los demás
clientes no tienen ayudante: envía la petición como JSON.

<!-- tabs -->

**Java**

```java
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

MockServerClient.ContractReport report =
    mockServer.contractTest("https://orders.example.com/openapi.yaml", "https://orders.example.com");

for (MockServerClient.ContractResult result : report.results()) {
    System.out.println(result.method() + " " + result.path() + (result.passed() ? " passed" : " failed"));
    result.responseErrors().forEach(error -> System.out.println("  " + error));
}
assertTrue(report.allPassed());
```

**JavaScript**

```javascript
const response = await fetch('http://localhost:1080/mockserver/contractTest', {
  method: 'PUT',
  body: JSON.stringify({
    spec: 'https://orders.example.com/openapi.yaml',
    baseUrl: 'https://orders.example.com',
  }),
});
const report = await response.json();
for (const result of report.results) {
  console.log(result.method, result.path, result.passed ? 'passed' : 'failed', result.validationErrors);
}
```

**Python**

```python
import json
import urllib.request

request = urllib.request.Request(
    "http://localhost:1080/mockserver/contractTest",
    data=json.dumps({
        "spec": "https://orders.example.com/openapi.yaml",
        "baseUrl": "https://orders.example.com",
    }).encode(),
    method="PUT",
)
with urllib.request.urlopen(request) as response:
    report = json.load(response)
assert report["allPassed"], report["results"]
```

**REST API**

```sh nocheck
curl -s -X PUT http://localhost:1080/mockserver/contractTest -d '{
  "spec": "https://orders.example.com/openapi.yaml",
  "baseUrl": "https://orders.example.com"
}'
```

<!-- /tabs -->

Estos nombran un servicio al que la comprobación de los ejemplos no puede llegar, por eso no los ejecuta.

### Cómo se construyen las peticiones

Para cada operación, los parámetros de ruta, los parámetros de consulta, las cabeceras obligatorias y el cuerpo salen de los
valores `example` y `examples` de la especificación y de los valores por defecto del esquema; sin ellos, se genera un valor a
partir del tipo del esquema. Un parámetro de ruta sin ninguno de los dos se convierte en el texto `example`. Una operación
pasa cuando el estado de la respuesta es uno de los que declara y el cuerpo coincide con el esquema de esa respuesta; los
mensajes del validador se copian al informe tal cual.

### Petición y respuestas

| Campo | Obligatorio | Significado |
| --- | --- | --- |
| `spec` | sí | La especificación: una URL, una ruta en el sistema de archivos del servidor (no en el del llamante) o el propio texto, JSON o YAML, como cadena. También se acepta como `specUrlOrPayload`. Un objeto JSON en su lugar no se lee. |
| `baseUrl` | sí | Dónde escucha el servicio bajo prueba: `http://localhost:8080`. |
| `operationId` | no | Ejecutar solo esta operación. |

| Estado | Significado |
| --- | --- |
| `200` | La ejecución terminó; lee `allPassed`. |
| `400` | Falta `spec` o `baseUrl`, o una especificación que no se puede analizar. El cuerpo dice cuál: `{"error":"request body must contain a \"baseUrl\" — the base URL of the service under test"}`. |
| `403` | El host de `baseUrl` está bloqueado por la política de reenvío del servidor (`forwardProxyBlockPrivateNetworks`, `forwardProxyDeniedHosts`, `forwardProxyAllowedHosts`), como en un reenvío. |
| `503` | El servidor se está deteniendo y no inició la ejecución. |

## Comprobar el tráfico grabado contra una especificación

`PUT /mockserver/trafficValidate` no envía nada. Toma las peticiones que el servidor ha grabado y las respuestas que dio,
tanto simuladas como con proxy, busca la operación de cada petición en la especificación y comprueba la petición con los
parámetros y el esquema del cuerpo de la operación, y la respuesta con sus respuestas declaradas. Ejecútalo después de un
conjunto de pruebas, o tras una sesión de proxy de tráfico real, para saber si lo que pasó por el cable siguió el contrato.

Con las peticiones grabadas del servidor borradas, envía dos peticiones, una que la especificación declara y otra que no:

```bash
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=log"
curl -s -o /dev/null http://localhost:1080/orders/7
```

```bash status=404
curl -s -o /dev/null http://localhost:1080/orders/7/invoice
```

Después compruébalas con el `orders.yaml` de [más arriba](#probar-un-servicio-contra-su-especificación):

```bash
jq -n --rawfile spec orders.yaml '{ spec: $spec }' |
  curl -s -X PUT http://localhost:1080/mockserver/trafficValidate -d @-
```

```json
{
  "totalRequests" : 2,
  "passed" : 1,
  "failed" : 1,
  "allPassed" : false,
  "results" : [ {
    "method" : "GET",
    "path" : "/orders/7",
    "matchedOperation" : "GET /orders/{id}",
    "passed" : true,
    "requestErrors" : [ ],
    "responseErrors" : [ ]
  }, {
    "method" : "GET",
    "path" : "/orders/7/invoice",
    "matchedOperation" : null,
    "passed" : false,
    "requestErrors" : [ "no matching operation found for GET /orders/7/invoice" ],
    "responseErrors" : [ ]
  } ]
}
```

El cuerpo recibe solo `spec`, que se lee como en una prueba de contrato; una especificación obtenida por URL está sujeta a la
misma política de reenvío. En Java, `mockServer.trafficValidate(spec)` devuelve el mismo `ContractReport`.

## Comprobar cada petición según llega

Los dos endpoints anteriores se ejecutan por lotes. Para comprobar cada petición en el momento en que llega, y responder con
un error a la que incumple la especificación, haz coincidir las peticiones con la especificación mediante un matcher de
peticiones OpenAPI, o valida el tráfico con proxy con `--validate-openapi` ([OpenAPI y WSDL](../../../guide/openapi.md)).

## Contratos de los consumidores: Pact

Cuando el contrato lo escribe el consumidor, como archivo Pact, el servidor trabaja a partir de él:

| Endpoint | Hace |
| --- | --- |
| `PUT /mockserver/pact` | escribe un contrato a partir de tus expectativas (`200`) |
| `PUT /mockserver/pact/verify` | comprueba tus expectativas contra un contrato (`202` cuando lo cumplen, `406` con los motivos cuando no, `400` para un cuerpo que no es un contrato) |
| `PUT /mockserver/pact/import` | convierte un contrato en expectativas (`201` con ellas, `400` para un cuerpo que no puede leer, con el mensaje como texto) |

Un equipo consumidor exporta el contrato después de que sus pruebas pasan y lo publica en un Pact Broker; el equipo
proveedor verifica su servicio, o sus propias simulaciones, contra él; y un equipo que recibe el contrato de un proveedor lo
importa para simular a ese proveedor. [Pact](../../../guide/pact.md) recorre cada paso, con las reglas de coincidencia, los estados del
proveedor y lo que se exporta.

## Adónde ir después

| Para | Lee |
| --- | --- |
| exportar, verificar e importar contratos Pact | [Pact](../../../guide/pact.md) |
| encontrar dónde un servicio real se ha desviado de tus simulaciones | [Detección de desviaciones](../../../guide/drift-detection.md) |
| simular un servicio a partir de su especificación OpenAPI | [OpenAPI y WSDL](../../../guide/openapi.md) |
| todos los endpoints del servidor | [Referencia de la API](api.md) |
