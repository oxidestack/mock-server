# Ejemplos

<!-- languages:begin -->
[English](../../../guide/examples.md) · [Русский](../../ru/guide/examples.md) · [中文](../../zh/guide/examples.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/examples.md: dadf63d2cde6 -->

Recetas breves para lo que las pruebas necesitan con más frecuencia de un mock, cada una un conjunto de comandos `curl`
que puedes pegar contra un servidor en `localhost:1080` ([Primeros pasos](getting-started.md) arranca uno), seguidas de
dónde encontrar programas de ejemplo ejecutables para cada cliente.

Las recetas simulan los dos servicios a los que llama un pago: pregunta a un servicio de inventario si el artículo 42
tiene existencias y luego pide a un servicio de pedidos que lo reserve.

```mermaid
sequenceDiagram
    accTitle: El flujo de pago que simulan las recetas
    participant C as Pago (código bajo prueba)
    participant M as mock-server
    C->>M: GET /inventory?sku=42
    M-->>C: 200, inStock 3
    C->>M: POST /orders {"sku": "42", "quantity": 2}
    M-->>C: 201, orderId 1001
```

## Responder con JSON a una consulta

Una expectativa puede coincidir con parámetros de consulta y responder con un cuerpo JSON. Con el cuerpo dado como
`json`, el servidor lo envía con `Content-Type: application/json`:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory",
    "queryStringParameters": { "sku": ["42"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "json": { "sku": "42", "inStock": 3 } }
  }
}'
```

```bash
curl -i "http://localhost:1080/inventory?sku=42"
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 35

{
  "sku" : "42",
  "inStock" : 3
}
```

## Coincidir con los campos de un cuerpo de petición JSON

Un comparador de cuerpo `JSON` compara los campos que nombra e ignora los demás, así que esta expectativa coincide con un
pedido del artículo 42 sea cual sea su cantidad:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42" } }
  },
  "httpResponse": {
    "statusCode": 201,
    "body": { "json": { "orderId": "1001", "status": "reserved" } }
  }
}'
```

```bash status=201
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "42", "quantity": 2}'
```

Un pedido de otro artículo no coincide con nada y recibe `404`:

```bash status=404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "7", "quantity": 2}'
```

[Crear expectativas](creating-expectations.md) recoge todas las demás formas de comparar un cuerpo: JSON exacto, un
esquema JSON, JSONPath, XML, XPath, expresiones regulares.

## Responder despacio

Un `delay` retiene la respuesta, para probar los tiempos de espera del código bajo prueba. El artículo 99 responde tras
medio segundo:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/99" },
  "httpResponse": {
    "statusCode": 200,
    "body": { "json": { "sku": "99", "inStock": 0 } },
    "delay": { "timeUnit": "MILLISECONDS", "value": 500 }
  }
}'
```

```bash
time curl -i http://localhost:1080/inventory/99
```

Las conexiones cortadas, los estados de error para una parte de las peticiones y la degradación con el tiempo están en
[Pruebas de caos](chaos-testing.md).

## Comprobar el orden de las llamadas

Una verificación de secuencia pasa cuando las peticiones registradas incluyen las que enumera, en ese orden. El pago
pidió las existencias antes de hacer el pedido, así que esta responde `202 Accepted`:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory" },
    { "path": "/orders" }
  ]
}'
```

El orden inverso no ocurrió, y responde `406 Not Acceptable` con las peticiones que recibió el servidor:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/orders" },
    { "path": "/inventory" }
  ]
}'
```

[Verificación](verification.md) cubre los recuentos, las respuestas y la espera de peticiones que llegan más tarde.

## Convertir expectativas en código de prueba

Una expectativa configurada a mano, o grabada a partir de tráfico real, se puede recuperar como código Java para pegarlo
en una prueba:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=java" -d '{ "path": "/orders" }'
```

```text
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("POST")
                .withPath("/orders")
                .withBody(new JsonBody("{\n  \"sku\" : \"42\"\n}", JsonBodyMatchType.ONLY_MATCHING_FIELDS)),
        Times.unlimited(),
        TimeToLive.unlimited(),
        0
)
.withId("7029cd39-d534-4039-be9a-8e6786176c25")
.respond(
        response()
                .withStatusCode(201)
                .withBody("{\n  \"orderId\" : \"1001\",\n  \"status\" : \"reserved\"\n}")
);
```

`format=json` da las mismas expectativas como JSON, listas para cargar al arrancar ([Inicializar
expectativas](initializing-expectations.md)).

## Programas de ejemplo para cada cliente

Las bibliotecas cliente proceden del repositorio `mock-server/mockserver-monorepo`, cuyo directorio
[`examples/`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples) contiene programas ejecutables,
una carpeta por cliente o interfaz, cada una con un `README.md` que dice qué muestra, qué necesita y la salida esperada.
Hablan con un servidor en `localhost:1080`: arranca este primero ahí.

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Los scripts de `curl/`, `json/` y `chaos/` leen la dirección del servidor de `MOCKSERVER_URL`; establécela en
`http://localhost:1080`.

| Carpeta | Qué contiene |
| --- | --- |
| `curl/`, `json/` | scripts de shell y el JSON que envían, una subcarpeta por función de la API REST: crear expectativas, todos los comparadores, respuestas, reenvíos, plantillas, errores, verificación, recuperación, borrado, OpenAPI, pruebas de contrato, Pact, escenarios con estado, GraphQL, flujos gRPC, WebSocket, eventos enviados por el servidor, cuerpos binarios, DNS, LLM, MCP y A2A |
| `java/`, `node/`, `python/`, `ruby/`, `go/`, `dotnet/`, `rust/`, `php/` | cada cliente en uso: expectativas, verificación, proxy y, en algunos clientes, puntos de interrupción interactivos, mocks de LLM y MCP; una carpeta `scenario/` cada uno para escenarios con estado |
| `postman/`, `bruno/` | colecciones de la API REST ([colecciones de API](api-collections.md)) |
| `docker-compose/` | configuraciones de Compose: mocks a partir de OpenAPI, un proxy de grabación, un proxy validador, un proxy de caos, TLS mutuo, expectativas persistidas, un inicializador y las formas de establecer el puerto; indica en cada una la imagen de este servidor ([Ejecutar el servidor](running.md)) |
| `kubernetes/` | un clúster k3d local con Prometheus, un OpenTelemetry Collector y Grafana que grafica las métricas de un escenario de carga ([Inyección de carga](load-injection.md)); indica la imagen de este servidor en sus manifiestos |
| `chaos/` | inyección de fallos en las capas HTTP, TCP, gRPC y LLM: distribuciones de latencia, errores con `Retry-After`, cortes de conexión con semilla, rampas, ventanas de caída en el reloj controlable, límites de frecuencia, reinicios y limitación de TCP, estados gRPC, flujos cortados ([Pruebas de caos](chaos-testing.md)) |
| `wasm/` | reglas de coincidencia compiladas a WASM, en Rust y Go ([reglas WASM](wasm-rules.md)) |

Algunos necesitan lo que este servidor hace de otra manera:

- **Las plantillas JavaScript** (en `template_response/` y `template_forward/`) necesitan un motor de JavaScript, que
  este servidor no tiene; sus versiones en Velocity funcionan. Escribe una plantilla así en Velocity o Mustache
  ([Plantillas de respuesta](response-templates.md)).
- **Los callbacks de clase** (`callback/`, `forward_class_callback/`) nombran una clase Java. Este servidor no carga
  clases Java: un callback es un [plugin de callback](../../../callback-plugins.md), nativo o WASM.
- **Un servidor dentro de la prueba** (los ejemplos de Java con `ClientAndServer`, la regla o extensión de JUnit) solo
  arranca este servidor con el [lanzador de Java](running.md) en lugar de `mockserver-netty`. Un ejemplo de Node que
  arranca su servidor mediante `mockserver-node` arranca un servidor Java: arranca este tú mismo.
- **El panel de Grafana** de `kubernetes/` tiene paneles para el heap de la JVM, la recolección de basura y los hilos,
  que quedan vacíos: este servidor no tiene JVM y exporta en su lugar las series estándar `process_*`
  ([Observabilidad](observability.md)).
