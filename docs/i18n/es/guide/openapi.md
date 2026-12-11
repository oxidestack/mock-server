# OpenAPI

<!-- languages:begin -->
[English](../../../guide/openapi.md) · [Русский](../../ru/guide/openapi.md) · [中文](../../zh/guide/openapi.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/openapi.md: 2ffb516d804a -->

Cuando un servicio está descrito por una especificación OpenAPI, no necesita escribir sus expectativas: dé la
especificación al servidor y creará una expectativa por operación, que responde con los ejemplos de la especificación o
con valores generados a partir de sus esquemas. La misma especificación puede después comprobar lo que envía su código y
probar si un servicio real sigue cumpliéndola. El WSDL de un servicio SOAP da el mismo punto de partida para SOAP.

```mermaid
flowchart TD
    accTitle: Qué hace mock-server con una especificación OpenAPI
    S[orders.yaml] --> E[PUT /mockserver/openapi: una expectativa por operación]
    S --> V[Un matcher de peticiones: verificar, recuperar y borrar por operación]
    S --> C[PUT /mockserver/contractTest: probar un servicio en ejecución]
    E --> A[GET /orders/1001 responde el ejemplo]
```

Los ejemplos usan la especificación de un pequeño servicio de pedidos. Tiene dos operaciones: `getOrder`, con dos
ejemplos con nombre, y `createOrder`, sin ninguno.

## Simular un servicio a partir de su especificación

Guarde la especificación como `orders.yaml` y envíela a `PUT /mockserver/openapi` como `specUrlOrPayload`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.mock.OpenAPIExpectation.openAPIExpectation;

import java.nio.file.Files;
import java.nio.file.Path;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.upsert(openAPIExpectation(Files.readString(Path.of("orders.yaml"))));
```

**JavaScript**

```javascript
const fs = require('fs');
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.openAPIExpectation({ specUrlOrPayload: fs.readFileSync('orders.yaml', 'utf8') });
```

**Python**

```python
from pathlib import Path

from mockserver import MockServerClient, OpenAPIExpectation

mock_server = MockServerClient("localhost", 1080)

mock_server.open_api_expectation(OpenAPIExpectation(spec_url_or_payload=Path("orders.yaml").read_text()))
```

**REST API**

```bash status=201
cat > orders.yaml <<'EOF'
openapi: 3.0.3
info:
  title: Orders
  version: "1.0"
paths:
  /orders/{orderId}:
    get:
      operationId: getOrder
      parameters:
        - { name: orderId, in: path, required: true, schema: { type: string } }
      responses:
        "200":
          description: the order
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
              examples:
                pending: { value: { id: "1001", status: PENDING } }
                shipped: { value: { id: "1001", status: SHIPPED } }
        "404":
          description: no such order
  /orders:
    post:
      operationId: createOrder
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [customer]
              properties:
                customer: { type: string }
      responses:
        "201":
          description: the new order
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
components:
  schemas:
    Order:
      type: object
      required: [id, status]
      properties:
        id: { type: string }
        status: { type: string, enum: [PENDING, PAID, SHIPPED] }
EOF
jq -n --rawfile spec orders.yaml '{ specUrlOrPayload: $spec }' \
  | curl -i -X PUT http://localhost:1080/mockserver/openapi --data-binary @-
```

<!-- /tabs -->

El servidor responde `201 Created` con las dos expectativas que creó. Ahora cada pedido recibe el primer ejemplo:

```bash
curl -s http://localhost:1080/orders/1001; echo
```

```text
{
  "id" : "1001",
  "status" : "PENDING"
}
```

`createOrder` no tiene ejemplo, así que su cuerpo se genera a partir del esquema: un marcador para cada cadena, el primer
valor de un enum, `0` para un número:

```bash
curl -s -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"customer": "c-1001"}'; echo
```

```text
{
  "id" : "some_string_value",
  "status" : "PENDING"
}
```

Cada expectativa coincide con la propia operación, de modo que una petición que la especificación no permite no
coincide. Un pedido nuevo sin su `customer` obligatorio recibe `404`:

```bash status=404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"items": []}'
```

### De dónde viene la especificación

`specUrlOrPayload` acepta la especificación, en YAML o JSON, de cualquiera de estas formas:

| Forma | Ejemplo |
| --- | --- |
| el propio texto, YAML o JSON, como cadena | `"openapi: 3.0.3\ninfo: ..."` |
| un objeto JSON | `{"openapi": "3.0.3", "info": {...}}` |
| una URL `http` o `https`, con o sin sufijo `.yaml` o `.json` | `https://api.example.com/v3/api-docs` |
| una URL de archivo o ruta en la máquina del servidor | `file:/specs/orders.yaml`, `/specs/orders.yaml` |
| una ubicación del class path, en las raíces de `mockServer.classPath` | `specs/orders.yaml` |

La URL o la ruta las lee el servidor, no el cliente: en un contenedor, el archivo debe estar montado en él. Una ubicación
del class path se busca en la propiedad de arranque `mockServer.classPath` (`MOCK_SERVER_CLASS_PATH`), en orden por
directorios y jars, y luego en el sistema de archivos ([Configuración](configuration.md)).

Se leen OpenAPI 3.0 y 3.1, y el 3.1 con sus propias construcciones: hermanos de `$ref`, `type` como lista
(`type: [string, "null"]`) y `webhooks` de nivel superior.

## Elegir la respuesta de cada operación

`operationsAndResponses` indica qué operaciones simular y con qué respuesta. Sus claves son `operationId`; un valor es un
código de estado (`"200"`, `"404"`, `"default"`) o un objeto con `statusCode` y el `exampleName` con el que responder.
Las operaciones que no nombra se dejan fuera. Para responder a todos los pedidos con el ejemplo `shipped`:

```bash status=201
jq -n --rawfile spec orders.yaml \
  '{ specUrlOrPayload: $spec, operationsAndResponses: { getOrder: { statusCode: "200", exampleName: "shipped" } } }' \
  | curl -i -X PUT http://localhost:1080/mockserver/openapi --data-binary @-
```

```bash
curl -s http://localhost:1080/orders/1001; echo
```

```text
{
  "id" : "1001",
  "status" : "SHIPPED"
}
```

Esta importación sustituyó a la primera, así que `createOrder` ya no se simula
([Importar de nuevo](#importar-de-nuevo-cuando-cambia-la-especificación)). Con `"getOrder": "404"`, todos los pedidos
serían desconocidos.

Sin `operationsAndResponses`, se simulan todas las operaciones, cada una con la primera respuesta de la especificación y
el primer ejemplo de esa respuesta. Las cabeceras de una respuesta también se generan a partir de sus esquemas.

En Java, `openAPIExpectation(spec, Map.of("getOrder", "404"))` o `.withOperationsAndResponses(map)`; en Python,
`OpenAPIExpectation(spec_url_or_payload=..., operations_and_responses={...})`; en JavaScript, el campo
`operationsAndResponses`.

`contextPathPrefix` (`withContextPathPrefix` en Java) sirve las operaciones bajo un prefijo: con `/api/v1`, `getOrder`
responde a `GET /api/v1/orders/1001`.

## Importar de nuevo cuando cambia la especificación

Importar una especificación ya importada antes, desde la misma URL o archivo, actualiza sus expectativas en lugar de
añadir copias, de modo que una compilación puede importarla en cada ejecución:

- las operaciones que siguen en la especificación se actualizan con la nueva respuesta;
- las operaciones nuevas se añaden;
- las operaciones que ya no están, o que `operationsAndResponses` ya no selecciona, se eliminan;
- las demás expectativas se dejan como están.

El id de cada expectativa generada es `openapi:<spec>:<operationId>`, donde `<spec>` es el título de la especificación en
minúsculas (los caracteres que no son letras ni dígitos pasan a `_`), `_`, y 16 dígitos hexadecimales del SHA-256 de la
especificación tal como se dio: su URL o ruta, o el texto enviado en línea. El `getOrder` de esta página es
`openapi:orders_6143d3e892dfd0f2:getOrder`. Por tanto, una especificación enviada en línea cuyo texto cambia es una
nueva, y sus expectativas se añaden junto a las antiguas; envíela desde una URL o un archivo para actualizar en el sitio.

## Cuando la especificación tiene problemas

Una especificación que no se puede leer (un error de sintaxis YAML o JSON, o una URL, archivo o ubicación del class path
que no existe) se rechaza con `400`, que dice dónde:

```text
Unable to load API spec, 1 problem found:

  syntax error (1):
    - line 3, column 1: while scanning for the next token
      found character '\t(TAB)' that cannot start any token. (Do not use \t(TAB) for indentation)
       in 'reader', line 3, column 1:
          	title: x
          ^
      hint: YAML does not allow tabs for indentation: replace each tab with spaces
```

Una especificación que se puede leer pero incumple las reglas de OpenAPI, con un `$ref` sin resolver, un valor de tipo
equivocado, un campo obligatorio ausente, un `operationId` repetido o una ruta sin su `/` inicial, se carga igualmente.
El servidor registra sus problemas como `WARN`, y el `201` lleva la cabecera `x-mockserver-openapi-load-problems` con su
número. Añada `includeLoadProblems=true` para obtenerlos: el cuerpo es entonces
`{"expectations": [...], "loadProblems": [...]}`.

```bash status=201
sed 's|#/components/schemas/Order|#/components/schemas/Ordr|' orders.yaml > broken.yaml
jq -n --rawfile spec broken.yaml '{ specUrlOrPayload: $spec }' \
  | curl -s -X PUT "http://localhost:1080/mockserver/openapi?includeLoadProblems=true" --data-binary @- \
  | jq '.loadProblems[0]'
```

```text
{
  "specIndex": 0,
  "kind": "REF",
  "kindLabel": "unresolved or mistyped $ref",
  "location": "#/paths/~1orders~1{orderId}/get/responses/200/content/application~1json/schema/$ref",
  "description": "$ref target #/components/schemas/Ordr does not exist",
  "hint": "check that the $ref target exists (names are case-sensitive) and that any referenced file can be read"
}
```

Una `location` es un puntero JSON a la especificación, donde `~1` representa `/` y `~0` representa `~`; nombra el objeto
más cercano que informa el analizador. `specIndex` cuenta las especificaciones de la petición desde `0`. No se comprueba
toda regla: un tipo mal escrito como `type: strin` no se informa. La importación OpenAPI del [Panel](dashboard.md) lista
los mismos problemas, y la herramienta MCP `create_expectation_from_openapi` devuelve como máximo 50 en `loadProblems`,
con `loadProblemsNotShown` contando el resto.

## Comprobar peticiones contra la especificación

Una operación de una especificación es un matcher de peticiones allí donde se acepta uno: en una expectativa, una
verificación, una recuperación o un borrado. Esto verifica que el código bajo prueba creó al menos un pedido, tal como lo
define la especificación:

```bash status=202
jq -n --rawfile spec orders.yaml \
  '{ httpRequest: { specUrlOrPayload: $spec, operationId: "createOrder" }, times: { atLeast: 1 } }' \
  | curl -i -X PUT http://localhost:1080/mockserver/verify --data-binary @-
```

Sin `operationId`, el matcher acepta una petición de cualquier operación. [Crear expectativas](../../../guide/request-matchers.md)
tiene el matcher en cada cliente, y [Verificación](../../../guide/verification.md) las verificaciones.

## Probar un servicio en ejecución contra la especificación

`PUT /mockserver/contractTest` convierte la especificación en pruebas de un servicio real: para cada operación construye
una petición a partir de los ejemplos de la especificación, la envía a `baseUrl` y comprueba la respuesta contra la
especificación. Aquí el servicio es el propio servidor, simulando a partir de la misma especificación, así que todas las
operaciones pasan:

```bash
jq -n --rawfile spec orders.yaml '{ spec: $spec, baseUrl: "http://localhost:1080" }' \
  | curl -s -X PUT http://localhost:1080/mockserver/contractTest --data-binary @-
```

```text
{
  "baseUrl" : "http://localhost:1080",
  "totalOperations" : 2,
  "passed" : 2,
  "failed" : 0,
  "allPassed" : true,
  "results" : [ {
    "operationId" : "getOrder",
    "method" : "GET",
    "path" : "/orders/{orderId}",
    "statusCodeReceived" : 200,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "createOrder",
    "method" : "POST",
    "path" : "/orders",
    "statusCodeReceived" : 201,
    "passed" : true,
    "validationErrors" : [ ]
  } ]
}
```

El cuerpo admite `spec` (o `specUrlOrPayload`), `baseUrl`, cuya ruta, si la tiene, antecede a la de cada operación, y
opcionalmente `operationId`, para probar una sola operación. Una operación fallida lista el porqué en
`validationErrors`, como `response body validation error: 1 error: - $: array found, object expected`. El destino está
sujeto a `forwardProxyBlockPrivateNetworks`, igual que los reenvíos ([Configuración](configuration.md)). En Java,
`mockServer.contractTest(spec, baseUrl)` devuelve el informe. [Pruebas de contrato](contract-testing.md) lo trata en
profundidad.

## Enviar los callbacks que define una especificación

Una operación con `callbacks` obtiene una acción posterior que envía cada petición de callback una vez emitida la
respuesta, con un cuerpo generado a partir del esquema del callback. La URL del callback es una expresión en tiempo de
ejecución que se resuelve contra la petición, como `{$request.body#/callbackUrl}`
([Acciones previas y posteriores](before-and-after-actions.md)):

```yaml
paths:
  /orders:
    post:
      operationId: createOrder
      # requestBody y responses como arriba, con una propiedad callbackUrl
      callbacks:
        orderShipped:
          "{$request.body#/callbackUrl}":
            post:
              requestBody:
                content:
                  application/json:
                    schema:
                      type: object
                      properties:
                        event: { type: string }
              responses:
                "200":
                  description: received
```

Un pedido nuevo enviado con `"callbackUrl": "http://localhost:8080/hooks/orders"` recibe `201`, y a continuación va
`POST /hooks/orders` con `{"event": "some_string_value"}`. Las expresiones sobre la respuesta
(`{$response.body#/...}`) no se resuelven: el callback se construye a partir de la petición. Los callbacks se crean se
cargue como se cargue la especificación, también al arrancar.

## Generar un cuerpo de respuesta a partir de un esquema

Para una sola respuesta con un cuerpo realista, una especificación completa es más de lo que necesita:
`generateFromSchema` en una respuesta toma un esquema JSON, como cadena, y el servidor genera un cuerpo que lo cumple en
cada petición:

```bash status=201,200
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/customers/c-1001" },
  "httpResponse": {
    "generateFromSchema": "{\"type\": \"object\", \"required\": [\"id\", \"tier\"], \"properties\": {\"id\": {\"type\": \"string\"}, \"tier\": {\"type\": \"string\", \"enum\": [\"GOLD\", \"SILVER\"]}, \"orders\": {\"type\": \"array\", \"items\": {\"type\": \"integer\"}}}}"
  }
}'
curl -i http://localhost:1080/customers/c-1001
```

```text
{"id":"some_string_value","tier":"GOLD","orders":[0]}
```

El generador respeta `type`, `required`, `enum`, `default`, arrays y objetos anidados, leídos con las reglas de OpenAPI
3.0: las palabras clave que 3.0 no tiene, como `const`, pueden ignorarse, con una línea de registro `DEBUG`. Un `body`
en la respuesta prevalece sobre el esquema; un esquema que no se puede leer deja el cuerpo vacío y se registra. En Java,
`withGenerateFromSchema(schema)`; en Python, `with_generate_from_schema`; en JavaScript, el campo.

## Simular un servicio SOAP a partir de su WSDL

`PUT /mockserver/wsdl` toma un documento WSDL 1.1 como XML y crea una expectativa por operación de cada puerto. Cada una
coincide con `POST` a la ruta del `soap:address` (o `soap12:address`) del puerto, y se distingue de las demás operaciones
por su cabecera `SOAPAction` (SOAP 1.1), el `action` de su `Content-Type` (SOAP 1.2) o, sin una acción declarada, por el
nombre del elemento de operación del cuerpo. Cada una responde `200` con un sobre que contiene un `<OperationResponse/>`
vacío en el espacio de nombres de destino:

```bash status=201,200
cat > stock.wsdl <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/stock" targetNamespace="http://example.com/stock" name="StockService">
  <message name="GetStockRequest"/>
  <message name="GetStockResponse"/>
  <portType name="StockPortType">
    <operation name="GetStock">
      <input message="tns:GetStockRequest"/>
      <output message="tns:GetStockResponse"/>
    </operation>
  </portType>
  <binding name="StockBinding" type="tns:StockPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetStock">
      <soap:operation soapAction="http://example.com/stock/GetStock"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="StockService">
    <port name="StockPort" binding="tns:StockBinding">
      <soap:address location="http://legacy.example.com/soap/stock"/>
    </port>
  </service>
</definitions>
EOF
curl -i -X PUT http://localhost:1080/mockserver/wsdl -H 'Content-Type: text/xml' --data-binary @stock.wsdl
curl -i -X POST http://localhost:1080/soap/stock -H 'Content-Type: text/xml' \
  -H 'SOAPAction: "http://example.com/stock/GetStock"' -d '<soapenv:Envelope/>'
```

```text
<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <GetStockResponse xmlns="http://example.com/stock"/>
  </soapenv:Body>
</soapenv:Envelope>
```

El id de la expectativa es `<service>.<operation>` (`StockService.GetStock`); sustituya su respuesta por la suya con
`PUT /mockserver/expectation` y ese id. El WSDL se analiza rechazando los DOCTYPE y las entidades externas. La llamada de
los clientes es `wsdlExpectation(wsdl)` en Java y JavaScript, `wsdl_expectation(wsdl)` en Python. Un WSDL no es un
matcher de peticiones, y no hay prueba de contrato para él.

## Referencia

| Petición | Cuerpo | Respuesta |
| --- | --- | --- |
| `PUT /mockserver/openapi` | `{"specUrlOrPayload", "operationsAndResponses"?, "contextPathPrefix"?}`, o una lista de ellos | `201` con las expectativas; con `includeLoadProblems=true`, `{"expectations", "loadProblems"}` |
| `PUT /mockserver/contractTest` | `{"spec", "baseUrl", "operationId"?}` | `200` con el informe |
| `PUT /mockserver/wsdl` | el WSDL, como XML | `201` con las expectativas |

| Campo | Significado |
| --- | --- |
| `specUrlOrPayload` | la especificación: texto, un objeto JSON, una URL, una ruta o una ubicación del class path |
| `operationsAndResponses` | `operationId` → código de estado, o `{"statusCode", "exampleName"}`; solo esas operaciones |
| `contextPathPrefix` | un prefijo de ruta para cada operación |
| `operationId` | en un matcher de peticiones: la única operación con la que coincidir |

Para cargar especificaciones al arrancar y recargarlas cuando cambian, vea
[Inicializar expectativas](initializing-expectations.md).

## Adónde ir después

| Para | Lea |
| --- | --- |
| coincidir peticiones por operación en cada cliente | [Crear expectativas](../../../guide/request-matchers.md) |
| verificar las peticiones que envió su código | [Verificación](../../../guide/verification.md) |
| validar tráfico por proxy contra una especificación | [Pruebas de contrato](contract-testing.md) |
| crear expectativas a partir de archivos HAR, Postman o Pact | [Importar expectativas](importing-expectations.md) |
