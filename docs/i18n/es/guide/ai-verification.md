# Verificación de contratos con IA

<!-- languages:begin -->
[English](../../../guide/ai-verification.md) · [Русский](../../ru/guide/ai-verification.md) · [中文](../../zh/guide/ai-verification.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/ai-verification.md: 9000a84bf471 -->

Usted tiene un contrato OpenAPI, un servicio y un asistente que escribe o modifica el servicio. Tres de las
herramientas MCP del servidor le dicen al asistente, con pruebas, si el servicio cumple el contrato: una comprueba el
tráfico que el servidor ya ha registrado, otra envía al servicio una solicitud correcta para cada operación y otra le
envía solicitudes rotas. El asistente puede ejecutarlas después de cada cambio, como usted ejecutaría pruebas.

```mermaid
flowchart TD
    accTitle: Tres comprobaciones de un servicio contra su contrato OpenAPI
    S[Contrato OpenAPI] --> P[verify_traffic_against_openapi]
    S --> C[run_contract_test]
    S --> R[run_resiliency_test]
    P -->|comprueba| T[el tráfico que registró el servidor]
    C -->|envía solicitudes válidas a| U[el servicio en ejecución]
    R -->|envía solicitudes no válidas a| U
```

| Comprobación | Herramienta | ¿Envía solicitudes? | Responde |
| --- | --- | --- | --- |
| Tráfico registrado | [`verify_traffic_against_openapi`](../../../guide/mcp-tools.md#verify_traffic_against_openapi) | no | ¿las solicitudes y respuestas que pasaron por el servidor cumplieron el contrato? |
| Prueba de contrato | [`run_contract_test`](../../../guide/mcp-tools.md#run_contract_test) | una solicitud válida por operación | ¿el servicio responde a una solicitud correcta como dice el contrato? |
| Prueba de resiliencia | [`run_resiliency_test`](../../../guide/mcp-tools.md#run_resiliency_test) | varias solicitudes no válidas por operación | ¿el servicio rechaza la entrada incorrecta con un 4xx? |

## El contrato

Los ejemplos comprueban un servicio de inventario contra este contrato: leer el nivel de existencias de un artículo y
reservar una cantidad de él, de entre 1 y 10.

```yaml
openapi: 3.0.3
info:
  title: Inventory
  version: 1.0.0
paths:
  /inventory/{sku}:
    get:
      operationId: getStock
      parameters:
        - { name: sku, in: path, required: true, schema: { type: string }, example: "42" }
      responses:
        "200":
          description: The stock level
          content:
            application/json:
              schema:
                type: object
                required: [sku, inStock]
                properties:
                  sku: { type: string }
                  inStock: { type: integer, minimum: 0 }
              example: { sku: "42", inStock: 3 }
        "404":
          description: Unknown item
  /inventory/{sku}/reservations:
    post:
      operationId: reserveStock
      parameters:
        - { name: sku, in: path, required: true, schema: { type: string }, example: "42" }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [quantity]
              properties:
                quantity: { type: integer, minimum: 1, maximum: 10 }
            example: { quantity: 2 }
      responses:
        "201":
          description: Reserved
          content:
            application/json:
              schema:
                type: object
                required: [reservationId]
                properties:
                  reservationId: { type: string }
              example: { reservationId: r-1 }
        "400":
          description: Invalid quantity
```

Cada herramienta recibe el contrato como `specUrlOrPayload`: una URL, la ruta a un archivo que el servidor pueda leer,
o el propio contrato como texto JSON o YAML. La ruta la lee el servidor, así que cuando se ejecuta en un contenedor el
archivo debe estar dentro del contenedor; el asistente siempre puede pasar el texto en su lugar. Los ejemplos
siguientes lo guardan como `/specs/inventory.yaml`.

## Comprobar el tráfico registrado

Cuando sus pruebas o su aplicación ya envían sus solicitudes a través del servidor, mediante una expectativa de
reenvío o el proxy, el servidor guarda cada solicitud con la respuesta que obtuvo. Pregunte:

> Comprueba que el tráfico que registró mock-server cumple el contrato de /specs/inventory.yaml.

El asistente llama a `verify_traffic_against_openapi`. Cada par registrado se asocia a una operación del contrato, y su
solicitud y su respuesta se validan contra esa operación:

```json
{
  "status": "non_conformant",
  "totalPairs": 3,
  "passed": 1,
  "failed": 2,
  "results": [
    {
      "method": "GET",
      "path": "/inventory/42",
      "matchedOperation": "GET /inventory/{sku}",
      "passed": true
    },
    {
      "method": "POST",
      "path": "/inventory/42/reservations",
      "matchedOperation": "POST /inventory/{sku}/reservations",
      "passed": false,
      "requestErrors": ["request body validation error: 1 error:\n - $.quantity: must have a maximum value of 10"],
      "responseErrors": ["response status code 404 not defined in OpenAPI spec for operation reserveStock - defined response status codes are 201, 400"]
    }
  ]
}
```

(Abreviado a dos de los tres resultados.) Un par fallido enumera lo que está mal en la solicitud (`requestErrors`) y en
la respuesta (`responseErrors`); el lado sin problemas se omite. Aquí el código bajo prueba pidió reservar 20, lo que
el contrato prohíbe, y recibió un estado que el contrato no define. `status` es `conformant` cuando todos los pares
pasan. `method` y `path` limitan la comprobación a una parte del tráfico:

```json
{ "specUrlOrPayload": "/specs/inventory.yaml", "method": "POST", "path": "/inventory/42/reservations" }
```

Esta comprobación detecta ambos lados: su código enviando solicitudes que el contrato no permite, y un servicio real
(cuando el servidor le reenvía) respondiendo de una forma que el contrato no permite.

## Probar un servicio en ejecución

Acaba de cambiar el servicio, que escucha en `localhost:8080`. Pregunte:

> Ejecuta una prueba de contrato de mi servicio en localhost:8080 contra /specs/inventory.yaml.

`run_contract_test` construye una solicitud por operación, a partir de los ejemplos del contrato, de sus valores por
defecto o de valores generados a partir de los esquemas: parámetros de ruta y de consulta, cabeceras obligatorias, el
cuerpo. Envía cada una al servicio y valida la respuesta contra la operación: estado, esquema del cuerpo y cabeceras
obligatorias.

```json
{
  "status": "failures_detected",
  "totalOperations": 2,
  "passed": 1,
  "failed": 1,
  "results": [
    {
      "operationId": "getStock",
      "method": "GET",
      "path": "/inventory/{sku}",
      "statusCode": 200,
      "passed": false,
      "validationErrors": ["response body validation error: 1 error:\n - $.inStock: is missing but it is required"]
    },
    {
      "operationId": "reserveStock",
      "method": "POST",
      "path": "/inventory/{sku}/reservations",
      "statusCode": 201,
      "passed": true
    }
  ]
}
```

El servicio respondió el nivel de existencias bajo un campo que el contrato no nombra. `status` es `all_passed` cuando
todas las operaciones pasan; `operationId` restringe la prueba a una operación. Cada solicitud tiene 10 segundos para
ser respondida.

Con el contrato escrito primero, esto sirve de barrera de seguridad para un asistente que lo implementa: ejecuta la
prueba de contrato tras cada cambio y va resolviendo las operaciones que aún fallan.

## Probar cómo maneja la entrada incorrecta

Pregunte:

> Ejecuta una prueba de resiliencia de reserveStock en localhost:8080 contra /specs/inventory.yaml.

`run_resiliency_test` parte de la misma solicitud válida y la rompe de cada manera que el contrato hace posible:

| Mutación | Qué se envía |
| --- | --- |
| `OMIT_REQUIRED_PATH_PARAM`, `OMIT_REQUIRED_QUERY_PARAM` | la solicitud sin un parámetro obligatorio |
| `OMIT_REQUIRED_BODY_FIELD` | el cuerpo sin un campo obligatorio |
| `TYPE_VIOLATION` | un campo de tipo incorrecto, como una cadena donde va un entero |
| `NUMERIC_BOUNDARY_VIOLATION` | uno por debajo de `minimum` y uno por encima de `maximum`, donde el esquema los define |
| `STRING_LENGTH_BOUNDARY_VIOLATION` | un carácter menos que `minLength` y uno más que `maxLength`, donde el esquema los define |
| `OVERSIZED_STRING_FIELD` | 10.000 caracteres en un campo de cadena sin `maxLength` |
| `MALFORMED_JSON_BODY` | un cuerpo que no es JSON |

Una respuesta en el rango 4xx es `HANDLED`: el servicio rechazó la entrada. Cualquier otra cosa, un 2xx, un 5xx, ninguna
respuesta en 5 segundos o una conexión rota, es `UNEXPECTED`. Este servicio acepta todas las reservas:

```json
{
  "status": "failures_detected",
  "totalMutations": 6,
  "handled": 1,
  "unexpected": 5,
  "operationSummaries": [
    { "operationId": "reserveStock", "method": "POST", "path": "/inventory/{sku}/reservations", "handled": 1, "unexpected": 5 }
  ],
  "results": [
    {
      "operationId": "reserveStock",
      "method": "POST",
      "path": "/inventory/{sku}/reservations",
      "mutationType": "NUMERIC_BOUNDARY_VIOLATION",
      "mutationDescription": "numeric boundary violation on field 'quantity' (maximum+1 = 11)",
      "statusCode": 201,
      "classification": "UNEXPECTED"
    }
  ]
}
```

(Abreviado a un resultado de seis.) Reservar 11 debería haberse rechazado con `400`, y se aceptó. `status` es
`all_handled` cuando se maneja cada mutación. No escribe ninguna prueba negativa a mano: el contrato dice qué no es
válido.

## Mantener seguro el endpoint

`run_contract_test` y `run_resiliency_test` envían solicitudes a la dirección que se les dé, y también lo hace
`run_mcp_contract_test`. Ese es su propósito, pero significa que cualquiera que pueda llamar al endpoint MCP puede
hacer que el servidor envíe solicitudes a cualquier host al que llegue. Donde el servidor sea accesible más allá de su
propia máquina:

- active la [autenticación del plano de control](../../../guide/control-plane-auth.md) (JWT, mTLS u OIDC), que el endpoint MCP exige
  igual que la API REST;
- mantenga el puerto del plano de control detrás de un cortafuegos o una política de red;
- configure [`forwardProxyBlockPrivateNetworks`](configuration.md) y estas herramientas no enviarán nada a una
  dirección de loopback, privada o de metadatos de la nube: la llamada devuelve un error que nombra la dirección
  bloqueada.

Cada ejecución se registra en `INFO` con su destino, de modo que el tráfico saliente inesperado aparece en el registro
del servidor:

```text
MCP run_contract_test sending requests to external target:http://localhost:8080
```

## Sin un asistente

Las mismas comprobaciones se ejecutan desde la API REST y desde CI: [Pruebas de contrato](../../../guide/contract-testing.md) tiene los
endpoints, y [OpenAPI y WSDL](../../../guide/openapi.md) trata de simular un servicio a partir de su contrato.
