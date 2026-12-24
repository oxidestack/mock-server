# Simular gRPC

<!-- languages:begin -->
[English](../../../guide/grpc.md) · [Русский](../../ru/guide/grpc.md) · [中文](../../zh/guide/grpc.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/grpc.md: 0a9aeb56f9fb -->

mock-server responde a llamadas gRPC en su puerto habitual, a partir de expectativas (expectations) escritas en JSON. Dale los descriptores proto de tu
servicio y convertirá el mensaje protobuf de cada llamada en JSON, lo comparará como cualquier petición HTTP y volverá a codificar en protobuf el JSON con el
que respondas. Funcionan las llamadas unarias, el streaming del servidor, el del cliente y el bidireccional, además de la comprobación de estado (health check),
la reflexión del servidor y gRPC-Web que ofrecen los servidores gRPC reales.

```mermaid
sequenceDiagram
    accTitle: Cómo responde mock-server a una llamada gRPC
    accDescr: El cliente envía un mensaje protobuf; mock-server lo decodifica a JSON con el descriptor cargado, encuentra una expectativa y vuelve a codificar la respuesta JSON en protobuf.
    participant C as Cliente gRPC
    participant M as mock-server
    participant E as Expectativas
    C->>M: POST /inventory.v1.InventoryService/GetStock, protobuf
    M->>M: decodificar con el descriptor: {"sku": "42"}
    M->>E: comparar ruta, cabeceras, cuerpo JSON
    E-->>M: {"sku": "42", "inStock": 3}
    M-->>C: mensaje protobuf, luego trailer grpc-status 0
```

Los ejemplos de esta página simulan un servicio de inventario. El código bajo prueba llama a `GetStock` para leer el stock de un artículo y a `WatchStock` para seguirlo:

```proto
syntax = "proto3";
package inventory.v1;

service InventoryService {
  rpc GetStock (StockRequest) returns (StockLevel);
  rpc WatchStock (StockRequest) returns (stream StockLevel);
  rpc RecordCounts (stream Count) returns (CountSummary);
  rpc Reconcile (stream Count) returns (stream StockLevel);
}

message StockRequest { string sku = 1; }
message StockLevel { string sku = 1; int32 in_stock = 2; }
message Count { string sku = 1; int32 counted = 2; }
message CountSummary { int32 skus = 1; }
```

## Carga los descriptores de tu servicio

El servidor necesita los descriptores compilados de los servicios que simula. Compila el archivo proto en un conjunto de descriptores con `protoc`; `--include_imports` incluye en el mismo conjunto los archivos que importa:

```sh
protoc --include_imports --descriptor_set_out=inventory.dsc inventory.proto
```

<!-- example-setup
printf '%s' 'Cv0DCg9pbnZlbnRvcnkucHJvdG8SDGludmVudG9yeS52MSIgCgxTdG9ja1JlcXVlc3QSEAoDc2t1GAEgASgJUgNza3UiOQoKU3RvY2tMZXZlbBIQCgNza3UYASABKAlSA3NrdRIZCghpbl9zdG9jaxgCIAEoBVIHaW5TdG9jayIzCgVDb3VudBIQCgNza3UYASABKAlSA3NrdRIYCgdjb3VudGVkGAIgASgFUgdjb3VudGVkIiIKDENvdW50U3VtbWFyeRISCgRza3VzGAEgASgFUgRza3VzMp0CChBJbnZlbnRvcnlTZXJ2aWNlEkAKCEdldFN0b2NrEhouaW52ZW50b3J5LnYxLlN0b2NrUmVxdWVzdBoYLmludmVudG9yeS52MS5TdG9ja0xldmVsEkQKCldhdGNoU3RvY2sSGi5pbnZlbnRvcnkudjEuU3RvY2tSZXF1ZXN0GhguaW52ZW50b3J5LnYxLlN0b2NrTGV2ZWwwARJBCgxSZWNvcmRDb3VudHMSEy5pbnZlbnRvcnkudjEuQ291bnQaGi5pbnZlbnRvcnkudjEuQ291bnRTdW1tYXJ5KAESPgoJUmVjb25jaWxlEhMuaW52ZW50b3J5LnYxLkNvdW50GhguaW52ZW50b3J5LnYxLlN0b2NrTGV2ZWwoATABYgZwcm90bzM=' | base64 -d > inventory.dsc
-->

Después entrega el conjunto de descriptores al servidor de una de tres maneras. La primera es **subirlo** al servidor en ejecución, lo que conviene a las pruebas que arrancan un solo servidor para toda la suite:

<!-- tabs -->

**Java**

```java
import java.nio.file.Files;
import java.nio.file.Path;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.uploadGrpcDescriptor(Files.readAllBytes(Path.of("inventory.dsc")));
```

**JavaScript**

```javascript
const fs = require('fs');
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.uploadGrpcDescriptor(fs.readFileSync('inventory.dsc'));
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

with open("inventory.dsc", "rb") as f:
    mock_server.upload_grpc_descriptor(f.read())
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/grpc/descriptors --data-binary @inventory.dsc
```

<!-- /tabs -->

El servidor responde `201` con `{"status":"loaded"}`, o `400` si el cuerpo está vacío. Las otras dos maneras cargan descriptores cuando el servidor arranca:

- **Cargar un directorio al arrancar**: `grpcDescriptorDirectory` nombra un directorio cuyos archivos `.dsc` y `.desc` lee el servidor al arrancar. Con la imagen, monta el directorio:

  ```sh
  docker run --rm -p 1080:1080 \
    -v "$(pwd)/descriptors:/descriptors" \
    -e MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY=/descriptors \
    quay.io/oxidestack/mock-server:9.4.1
  ```

- **Compilar archivos proto al arrancar**: `grpcProtoDirectory` nombra un directorio de archivos `.proto` que el servidor compila con `protoc` al arrancar. `protoc` debe estar en el `PATH` o indicarse con
  `grpcProtocPath`. La imagen no incluye `protoc`: con ella, carga conjuntos de descriptores compilados, o monta un `protoc` enlazado estáticamente y nómbralo con `MOCKSERVER_GRPC_PROTOC_PATH`.

Pregunta al servidor qué servicios conoce. Cada método aparece con sus tipos de mensaje y si hace streaming:

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpc/services
```

```text
[ {
  "name" : "inventory.v1.InventoryService",
  "methods" : [ {
    "name" : "GetStock",
    "inputType" : "inventory.v1.StockRequest",
    "outputType" : "inventory.v1.StockLevel",
    "clientStreaming" : false,
    "serverStreaming" : false
  }, {
    "name" : "WatchStock",
    "inputType" : "inventory.v1.StockRequest",
    "outputType" : "inventory.v1.StockLevel",
    "clientStreaming" : false,
    "serverStreaming" : true
  }, ...
```

`PUT /mockserver/grpc/clear` elimina todos los descriptores cargados, de la manera en que se hayan cargado. Los clientes tienen las mismas llamadas: `retrieveGrpcServices()` y `clearGrpcDescriptors()` en Java y JavaScript,
`retrieve_grpc_services()` y `clear_grpc_descriptors()` en Python.

## Responder a una llamada unaria

Una llamada gRPC llega como un `POST` a `/<package>.<Service>/<Method>`, y su mensaje se convierte en un cuerpo JSON, con los nombres de campo de la correspondencia JSON de proto (`in_stock` pasa a ser `inStock`). Compara por la ruta y el cuerpo, y responde con el JSON del mensaje de respuesta:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/GetStock")
            .withBody(json("{\"sku\": \"42\"}"))
    )
    .respond(
        response()
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    path: '/inventory.v1.InventoryService/GetStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
  },
  httpResponse: {
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});
```

**Python**

```python
from mockserver import Body, HttpRequest, HttpResponse

mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/GetStock",
        body=Body.json({"sku": "42"}),
    )
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

<!-- /tabs -->

Con `grpcurl`, que no necesita archivo proto porque pregunta al servidor mediante la [reflexión](#reflexión-del-servidor), la llamada es:

```sh nocheck
grpcurl -plaintext -d '{"sku": "42"}' localhost:1080 inventory.v1.InventoryService/GetStock
```

El estado de la respuesta es `OK` por defecto: el servidor envía `grpc-status: 0` como trailer, después del mensaje; las cabeceras de la respuesta son `content-type: application/grpc` y `grpc-accept-encoding`.
Un comparador de cuerpo JSON compara como en HTTP: un mensaje de petición con más campos que el comparador sigue coincidiendo ([Crear expectativas](creating-expectations.md)).

El servidor también añade cabeceras a la petición que compara, de modo que puedes comparar por ellas en lugar de por la ruta:

| Cabecera | Valor |
| --- | --- |
| `x-grpc-service` | el nombre completo del servicio, `inventory.v1.InventoryService` |
| `x-grpc-method` | el método, `GetStock` |
| `x-grpc-original-content-type` | el tipo de contenido de la llamada, `application/grpc` |
| `x-grpc-client-streaming` | `true`, en una llamada con streaming del cliente |

Los metadatos que envía el cliente, como `x-tenant-id`, son una cabecera de petición corriente: compara por ellos como por cualquier cabecera.

### Dejar que el servidor invente el mensaje

Una expectativa coincidente que responde `OK` sin cuerpo recibe un mensaje construido a partir del tipo de respuesta del descriptor: las cadenas son `"string"`, los números `0`, los booleanos `true`, un enum su primer valor, un campo repetido un elemento, un mensaje anidado se construye igual, y los tipos conocidos como `google.protobuf.Timestamp` reciben un valor válido. Úsalo cuando la prueba necesite una respuesta bien formada y no le importe su contenido; un cuerpo que des tú siempre se envía tal cual.

Un cuerpo de respuesta que es un arreglo JSON se envía como un mensaje por elemento, y `[]` como ningún mensaje: la llamada termina con su estado y un cuerpo vacío. Vale también para un método unario, de modo que un mock puede responder a una llamada de streaming de servidor con cero, uno o muchos mensajes. Una respuesta cuyo tipo es `google.protobuf.Value` o `google.protobuf.ListValue` se escribe ella misma como un arreglo JSON, así que su cuerpo es siempre un solo mensaje.

## Devolver un error

Establece el estado gRPC como cabecera de la respuesta: `grpc-status` con el número, o `grpc-status-name` con el nombre, y opcionalmente `grpc-message`. El servidor mueve ambas al trailer. Este ejemplo responde `NOT_FOUND` para un artículo que el almacén no tiene:

<!-- tabs -->

**Java**

```java
mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/GetStock")
            .withBody(json("{\"sku\": \"999\"}"))
    )
    .respond(
        response()
            .withHeader("grpc-status-name", "NOT_FOUND")
            .withHeader("grpc-message", "no item 999")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    path: '/inventory.v1.InventoryService/GetStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '999' }) },
  },
  httpResponse: {
    headers: { 'grpc-status-name': ['NOT_FOUND'], 'grpc-message': ['no item 999'] },
  },
});
```

**Python**

```python
mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/GetStock",
        body=Body.json({"sku": "999"}),
    )
).respond(
    HttpResponse(headers={"grpc-status-name": ["NOT_FOUND"], "grpc-message": ["no item 999"]})
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"999\"}" }
  },
  "httpResponse": {
    "headers": {
      "grpc-status-name": ["NOT_FOUND"],
      "grpc-message": ["no item 999"]
    }
  }
}'
```

<!-- /tabs -->

Escribe `grpc-message` como texto plano: el servidor lo codifica con porcentaje en la transmisión, de modo que acentos, otras escrituras, saltos de línea y `%` llegan al cliente tal como los escribiste.

Una respuesta con un estado HTTP fuera de `2xx` y sin `grpc-status` propio se envía como un error gRPC, y su cuerpo se descarta, ya que no es un mensaje del tipo del método:

| Estado HTTP | Estado gRPC |
| --- | --- |
| `400` | `INTERNAL` (13) |
| `401` | `UNAUTHENTICATED` (16) |
| `403` | `PERMISSION_DENIED` (7) |
| `404` | `UNIMPLEMENTED` (12) |
| `429`, `502`, `503`, `504` | `UNAVAILABLE` (14) |
| cualquier otro | `UNKNOWN` (2) |

El `grpc-message` nombra el estado HTTP, por ejemplo `MockServer returned HTTP 503`. Un `grpc-status` que establezcas siempre prevalece sobre el estado HTTP.

Una llamada que ninguna expectativa compara recibe el `404` del servidor, así que falla con `UNIMPLEMENTED` y el mensaje `MockServer returned HTTP 404 Not Found`: un método mal escrito o un descriptor que no encaja con tus expectativas se ve como un error en el cliente, nunca como una respuesta inventada.

Los códigos de estado gRPC, como referencia: `OK` 0, `CANCELLED` 1, `UNKNOWN` 2, `INVALID_ARGUMENT` 3, `DEADLINE_EXCEEDED` 4,
`NOT_FOUND` 5, `ALREADY_EXISTS` 6, `PERMISSION_DENIED` 7, `RESOURCE_EXHAUSTED` 8, `FAILED_PRECONDITION` 9, `ABORTED`
10, `OUT_OF_RANGE` 11, `UNIMPLEMENTED` 12, `INTERNAL` 13, `UNAVAILABLE` 14, `DATA_LOSS` 15, `UNAUTHENTICATED` 16.

### Plazos y límites

- **Plazos.** El plazo de un cliente llega como la cabecera `grpc-timeout`. Cuando vence antes de que el servidor haya escrito la respuesta, por ejemplo porque la expectativa tiene un `delay` mayor, la llamada termina con
  `DEADLINE_EXCEEDED` y el mensaje `deadline exceeded after 300ms`, y la respuesta tardía se descarta. En un stream, el servidor se detiene en el plazo y no envía más mensajes. `grpc-timeout` también es una cabecera por la que puedes comparar.
- **Tamaño del mensaje.** Un mensaje de petición mayor que `maxGrpcMessageSize`, 4 MiB por defecto, falla con `RESOURCE_EXHAUSTED` y un mensaje como `gRPC message size 6 exceeds maximum allowed 4`.
- **Compresión.** El servidor lee `identity` y `gzip`. Un mensaje comprimido con cualquier otra cosa falla con `UNIMPLEMENTED`, y la respuesta lleva `grpc-accept-encoding: identity, gzip`.

## Respuestas en stream

Para un método con streaming del servidor, responde con una `grpcStreamResponse`: los mensajes en orden, cada uno con un retardo opcional, y el estado con el que terminar. Este envía el stock del artículo 42 ahora y otra vez 200 milisegundos después:

<!-- tabs -->

**Java**

```java
import static java.util.concurrent.TimeUnit.MILLISECONDS;
import static org.mockserver.model.Delay.delay;
import static org.mockserver.model.GrpcStreamResponse.grpcStreamResponse;

mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/WatchStock")
            .withBody(json("{\"sku\": \"42\"}"))
    )
    .respondWithGrpcStream(
        grpcStreamResponse()
            .withStatusName("OK")
            .withMessage("{\"sku\": \"42\", \"inStock\": 3}")
            .withMessage("{\"sku\": \"42\", \"inStock\": 2}", delay(MILLISECONDS, 200))
    );
```

**JavaScript**

```javascript
await mockServer.respondWithGrpcStream(
  {
    path: '/inventory.v1.InventoryService/WatchStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
  },
  {
    statusName: 'OK',
    messages: [
      { json: JSON.stringify({ sku: '42', inStock: 3 }) },
      { json: JSON.stringify({ sku: '42', inStock: 2 }), delay: { timeUnit: 'MILLISECONDS', value: 200 } },
    ],
  },
  { unlimited: true },
);
```

**Python**

```python
from mockserver import Delay, GrpcStreamMessage, GrpcStreamResponse

mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/WatchStock",
        body=Body.json({"sku": "42"}),
    )
).respond_with_grpc_stream(
    GrpcStreamResponse(
        status_name="OK",
        messages=[
            GrpcStreamMessage(json='{"sku": "42", "inStock": 3}'),
            GrpcStreamMessage(json='{"sku": "42", "inStock": 2}', delay=Delay(value=200)),
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/WatchStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "grpcStreamResponse": {
    "statusName": "OK",
    "messages": [
      { "json": "{\"sku\": \"42\", \"inStock\": 3}" },
      { "json": "{\"sku\": \"42\", \"inStock\": 2}",
        "delay": { "timeUnit": "MILLISECONDS", "value": 200 } }
    ]
  }
}'
```

<!-- /tabs -->

Los métodos `respondWith…` del cliente Node responden una sola vez salvo que se les dé un `times`, de ahí el `{ unlimited: true }`.

Para terminar un stream con un error tras algunos mensajes, establece `statusName` con el nombre del código y `statusMessage` con el texto: `"statusName": "UNAVAILABLE", "statusMessage": "warehouse offline"` envía los mensajes y luego ese estado. Un mensaje puede ser una [plantilla de respuesta](response-templates.md): con `"templateType": "VELOCITY"` o `"MUSTACHE"`, su `json` se renderiza primero contra la petición, así que `"$!jsonPath.find('$.sku')"` devuelve el artículo solicitado. Una `grpcStreamResponse` también admite `headers` de respuesta, un `delay` antes del primer mensaje y `closeConnection`.

## Recibir un stream del cliente

Una llamada con streaming del cliente se compara cuando el cliente ha enviado todos sus mensajes. El cuerpo de la petición es entonces un array JSON de ellos, y la petición lleva `x-grpc-client-streaming: true`. `RecordCounts` envía un recuento por artículo; este ejemplo responde a cualquier llamada así con un resumen:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/RecordCounts"
  },
  "httpResponse": {
    "body": "{\"skus\": 2}"
  }
}'
```

La petición registrada de una llamada que contó dos artículos tiene este cuerpo, que un comparador de cuerpo o una verificación pueden probar:

```text
[{
  "sku": "42",
  "counted": 3
},{
  "sku": "7",
  "counted": 5
}]
```

## Hablar en ambos sentidos (streaming bidireccional)

El streaming bidireccional está desactivado hasta que `grpcBidiStreamingEnabled` sea `true`. Sin él, una expectativa `grpcBidiResponse` responde HTTP `501`, que el cliente ve como `UNKNOWN`.

Una `grpcBidiResponse` responde a medida que llegan los mensajes, sin esperar a que el cliente termine:

- los `messages` se envían en cuanto se abre la llamada;
- las `rules` se prueban en orden con cada mensaje del cliente, y la primera cuyo `matchJson` lo acepta envía sus `responses`. `matchJson` acepta un mensaje igual a él, o uno con el que coincide por completo como expresión regular, a través de varias líneas; un `!` inicial lo invierte. El mensaje es el JSON del mensaje decodificado, con el formato de las peticiones registradas (`"sku": "42"`, un espacio tras los dos puntos);
- cuando el cliente cierra su lado, el servidor termina la llamada con `statusName`.

`Reconcile` recibe recuentos y responde a cada recuento del artículo 42 con el stock que ahora registra, tomado del recuento mediante una plantilla:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.GrpcBidiResponse.grpcBidiResponse;
import static org.mockserver.model.GrpcBidiRule.grpcBidiRule;
import static org.mockserver.model.GrpcStreamMessage.grpcStreamMessage;
import static org.mockserver.model.HttpTemplate.TemplateType.VELOCITY;

mockServer
    .when(
        request().withPath("/inventory.v1.InventoryService/Reconcile")
    )
    .respondWithGrpcBidi(
        grpcBidiResponse()
            .withStatusName("OK")
            .withRule(
                grpcBidiRule(".*\"sku\": \"42\".*")
                    .withResponse(
                        grpcStreamMessage("{\"sku\": \"42\", \"inStock\": $!jsonPath.find('$.counted')}")
                            .withTemplateType(VELOCITY)
                    )
            )
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory.v1.InventoryService/Reconcile' },
  grpcBidiResponse: {
    statusName: 'OK',
    rules: [{
      matchJson: '.*"sku": "42".*',
      responses: [{
        json: '{"sku": "42", "inStock": $!jsonPath.find(\'$.counted\')}',
        templateType: 'VELOCITY',
      }],
    }],
  },
});
```

**Python**

```python
from mockserver import GrpcBidiResponse, GrpcBidiRule

mock_server.when(
    HttpRequest(path="/inventory.v1.InventoryService/Reconcile")
).respond_with_grpc_bidi(
    GrpcBidiResponse(
        status_name="OK",
        rules=[
            GrpcBidiRule(
                match_json='.*"sku": "42".*',
                responses=[
                    GrpcStreamMessage(
                        json="""{"sku": "42", "inStock": $!jsonPath.find('$.counted')}""",
                        template_type="VELOCITY",
                    )
                ],
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory.v1.InventoryService/Reconcile" },
  "grpcBidiResponse": {
    "statusName": "OK",
    "rules": [ {
      "matchJson": ".*\"sku\": \"42\".*",
      "responses": [ {
        "json": "{\"sku\": \"42\", \"inStock\": $!jsonPath.find('\''$.counted'\'')}",
        "templateType": "VELOCITY"
      } ]
    } ]
  }
}'
```

<!-- /tabs -->

Aquí una plantilla se renderiza contra el mensaje del cliente, así que también puede avanzar un [escenario](stateful-scenarios.md) con `$scenario.set(...)`. Las plantillas son opcionales, y `VELOCITY` y `MUSTACHE` son los motores que admite un stream bidireccional.

Cada mensaje y la respuesta de cada regla pueden tener su propio `delay`; se envían en orden, cada uno tras su retardo. Un `delay` en la propia `grpcBidiResponse` retiene las cabeceras de la respuesta. La llamada se registra, y puede verificarse, como cualquier otra; `times` limita a cuántas llamadas responde la expectativa. Un cliente que se va sin cerrar su lado libera la expectativa.

## Comprobar lo que envió el código

Las llamadas gRPC se registran como las peticiones JSON con las que se compararon, así que las verificaciones y las recuperaciones funcionan sin cambios. Este ejemplo verifica que el código bajo prueba pidió el artículo 42:

<!-- example-setup
curl -s -X POST http://localhost:1080/inventory.v1.InventoryService/GetStock -H 'content-type: application/grpc-web-text' -d 'AAAAAAQKAjQy'
-->

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withPath("/inventory.v1.InventoryService/GetStock")
        .withBody(json("{\"sku\": \"42\"}")),
    VerificationTimes.atLeast(1)
);
```

**JavaScript**

```javascript
await mockServer.verify({
  path: '/inventory.v1.InventoryService/GetStock',
  body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
}, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    HttpRequest(path="/inventory.v1.InventoryService/GetStock", body=Body.json({"sku": "42"})),
    VerificationTimes.at_least(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

## Metadatos binarios

Los metadatos cuyo nombre termina en `-bin` llevan bytes, codificados en base64 en la transmisión. El servidor pasa esos valores tal cual: escríbelos codificados en base64, tanto en un comparador como en una cabecera de respuesta. Los bytes `01 02 03 04` son `AQIDBA==`. En los nombres `-bin`, el relleno `=` se ignora al comparar, así que `AQIDBA==` y `AQIDBA`, que es lo que envían los clientes, son el mismo valor. Por lo demás, un valor `-bin` se compara como cualquier valor de cabecera: sin distinguir mayúsculas de minúsculas, de modo que dos valores que solo difieren en eso coinciden, aunque se decodifiquen en bytes distintos.

## Llamar desde un navegador (gRPC-Web)

Las llamadas hechas con gRPC-Web, la variante que usan los navegadores, llegan a las mismas expectativas sin configurar nada. El servidor acepta `application/grpc-web` y `application/grpc-web+proto`, con el mismo enmarcado que gRPC, y `application/grpc-web-text` y `application/grpc-web-text+proto`, cuyo cuerpo es base64, sobre HTTP/1.1 y HTTP/2. La respuesta pone el estado en un marco de trailer al final del cuerpo, ya que un navegador no puede leer los trailers de HTTP/2. Un `grpcStreamResponse` se responde igual: cada mensaje es un marco (en base64 por separado para los tipos `-text`) y el último fragmento es el marco de trailer.

Eso hace fácil enviar una llamada unaria con `curl`. `AAAAAAQKAjQy` es el `StockRequest` enmarcado para el artículo 42, en base64:

```bash
curl -s -X POST http://localhost:1080/inventory.v1.InventoryService/GetStock \
  -H 'content-type: application/grpc-web-text' -d 'AAAAAAQKAjQy'
```

```text
AAAAAAYKAjQyEAOAAAAAEGdycGMtc3RhdHVzOiAwDQo=
```

Decodificado, es el mensaje `StockLevel`, con `sku` `42` e `inStock` `3`, y luego el marco de trailer `grpc-status: 0`. La comprobación de estado, la reflexión y el [caos](chaos-testing.md) de gRPC funcionan también sobre gRPC-Web. Una respuesta con streaming del servidor es la excepción: se escribe como un stream gRPC normal (`content-type: application/grpc`, los marcos de mensaje tal cual, el estado en trailers HTTP), sin marco de trailer y sin base64 para los tipos de contenido `-text`, sea cual sea el tipo gRPC-Web de la petición. Un navegador no puede leerla, así que prueba los streams sobre gRPC.

El protocolo Connect (`application/connect+proto`, usado por connectrpc) tiene un enmarcado distinto, y el servidor no lo atiende.

## Reenviar llamadas a un servidor real y registrarlas

Una expectativa que reenvía envía una llamada gRPC a un servidor real y devuelve su respuesta; también lo hace un servidor que actúa como [proxy](proxy.md) para las llamadas que ninguna expectativa compara. El servidor vuelve a enmarcar la petición, la envía por HTTP/2 y decodifica la respuesta:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;

mockServer
    .when(
        request().withPath("/inventory.v1.InventoryService/GetStock")
    )
    .forward(
        forward()
            .withHost("inventory.example.com")
            .withPort(50051)
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory.v1.InventoryService/GetStock' },
  httpForward: { host: 'inventory.example.com', port: 50051 },
});
```

**Python**

```python
from mockserver import HttpForward

mock_server.when(
    HttpRequest(path="/inventory.v1.InventoryService/GetStock")
).forward(
    HttpForward(host="inventory.example.com", port=50051)
)
```

**REST API**

```sh nocheck
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory.v1.InventoryService/GetStock" },
  "httpForward": { "host": "inventory.example.com", "port": 50051 }
}'
```

<!-- /tabs -->

El ejemplo REST no lo ejecuta la comprobación de la página: sustituiría el `GetStock` simulado por un reenvío a un host que no existe.

Con el descriptor cargado, cada intercambio reenviado se registra con su ruta, estado y mensajes como JSON. Recupera el registro como expectativas y cárgalas más tarde para responder sin el servidor real ([Grabar y reproducir](record-and-replay.md)):

```sh nocheck
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON" \
  -d '{ "path": "/inventory.v1.InventoryService/GetStock" }' > recorded.json
curl -i -X PUT http://localhost:1080/mockserver/expectation -d @recorded.json
```

Qué cubre el reenvío:

- peticiones unarias y con streaming del cliente, respuestas unarias y con streaming del servidor; los streams bidireccionales no se reenvían;
- sin un descriptor, la llamada se reenvía igualmente, pero se registra como binaria;
- una llamada gRPC llega a un servidor real por TLS como HTTP/2 con `te: trailers`, con o sin descriptor, así que el `grpc-status` del servidor llega al cliente en los trailers; un upstream en texto plano recibe la llamada por HTTP/1.1, que la mayoría de los servidores gRPC rechazan, y el servidor registra una advertencia.
- una respuesta `OK` sin mensajes se registra con el cuerpo `[]`, y se retransmite y se reproduce como un flujo sin mensajes y con el `grpc-status` real; un estado de error sin mensajes se registra sin cuerpo. Si un servidor real envía varios mensajes para un método cuyo tipo es `google.protobuf.Value` o `google.protobuf.ListValue`, un arreglo JSON no puede conservar la cuenta: la llamada se registra como un solo mensaje y el servidor registra una advertencia;
- los metadatos finales del servidor real (`x-cost`, una clave `-bin`) llegan al cliente como trailers, y se registran y reproducen bajo `trailers` de la respuesta, no como cabeceras de la respuesta; `grpc-status` y `grpc-message` se quedan con las cabeceras de la respuesta de una grabación. `redactSecretsInLog` y `redactSecretsInRecordedExpectations` enmascaran un trailer sensible como `x-api-key` igual que una cabecera;
- las cabeceras de petición `grpc-timeout` y `grpc-previous-rpc-attempts` no se registran, así que una llamada reproducida con otro plazo u otro número de reintentos sigue coincidiendo.

## Comprobaciones de estado

El servidor responde por sí mismo a la comprobación de estado de gRPC, `grpc.health.v1.Health/Check`: no necesita descriptor ni expectativa, y no se puede desactivar, de modo que las sondas de Kubernetes y las comprobaciones de estado de los clientes funcionan desde el principio.

La comprobación con nombre de servicio vacío es el estado general del servidor, `SERVING` salvo que lo cambies. Una comprobación de un servicio con nombre falla con `NOT_FOUND` hasta que registres ese servicio, de modo que un nombre mal escrito nunca parece sano. Registra el servicio de inventario, aquí como fuera de servicio, para probar cómo reacciona el código bajo prueba:

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpc/health -d '{
  "service": "inventory.v1.InventoryService",
  "status": "NOT_SERVING"
}'
```

```text
{
  "status" : "registered",
  "service" : "inventory.v1.InventoryService",
  "servingStatus" : "NOT_SERVING"
}
```

`status` es uno de `SERVING`, `NOT_SERVING`, `UNKNOWN` y `SERVICE_UNKNOWN`. El servicio `""` establece el estado general, que se aplica solo al nombre vacío; los servicios con nombre no lo heredan. `GET` lista lo establecido, con el estado general como `_default`:

```bash
curl -s http://localhost:1080/mockserver/grpc/health
```

```text
{
  "_default" : "SERVING",
  "inventory.v1.InventoryService" : "NOT_SERVING"
}
```

Un reinicio borra todos los registros. Los fallos de un servicio, como `UNAVAILABLE` para una parte de sus llamadas, la latencia o una cuota de peticiones, son un perfil de [caos](chaos-testing.md), aparte del estado de salud.

## Reflexión del servidor

El servidor responde al protocolo de reflexión, `grpc.reflection.v1.ServerReflection` y `v1alpha`, a partir de los descriptores cargados, de modo que `grpcurl`, `grpcui` y los plugins de IDE descubren los servicios sin archivo proto:

```sh nocheck
grpcurl -plaintext localhost:1080 list
grpcurl -plaintext localhost:1080 describe inventory.v1.InventoryService
grpcurl -plaintext localhost:1080 describe inventory.v1.StockLevel
```

La reflexión muestra los servicios cargados a cualquiera que pueda llamarla. Con `dataPlaneAuthenticationRequired` activado ([Autenticación del plano de control](control-plane-auth.md)), necesita las mismas credenciales que los métodos simulados (`grpcurl -H 'authorization: Bearer <token>'`) y responde `UNAUTHENTICATED` sin ellas; la comprobación de estado sigue abierta.

## gRPC sobre HTTP/3

Con el listener de [HTTP/3](http3.md) activado, las llamadas unarias, con streaming del servidor y con streaming bidireccional funcionan también sobre QUIC, con el estado en las cabeceras finales, y comparan las mismas expectativas. El streaming bidireccional necesita allí también `grpcBidiStreamingEnabled`.

## Referencia

| Propiedad | Por defecto | Qué establece |
| --- | --- | --- |
| `grpcEnabled` | `true` | si las llamadas gRPC se decodifican y comparan; solo lo hacen una vez cargado un descriptor. La comprobación de estado responde en ambos casos |
| `grpcDescriptorDirectory` | ninguno | un directorio de conjuntos de descriptores (`.dsc`, `.desc`) leído al arrancar |
| `grpcProtoDirectory` | ninguno | un directorio de archivos `.proto` compilados al arrancar |
| `grpcProtocPath` | `protoc` | el compilador que usa `grpcProtoDirectory`; solo se establece al arrancar, `PUT /mockserver/configuration` lo ignora con una advertencia |
| `grpcBidiStreamingEnabled` | `false` | streaming bidireccional |
| `maxGrpcMessageSize` | `4194304` | el mayor mensaje de petición, en bytes |

Cada una es también una variable de entorno (`MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY` y así sucesivamente), una propiedad del sistema y una línea del archivo de propiedades ([Configuración](configuration.md)).

| Endpoint | Hace |
| --- | --- |
| `PUT /mockserver/grpc/descriptors` | carga el conjunto de descriptores del cuerpo; `201` |
| `PUT /mockserver/grpc/services` | lista los servicios cargados y sus métodos |
| `PUT /mockserver/grpc/clear` | elimina todos los descriptores cargados; `200` |
| `PUT /mockserver/grpc/health` | establece el estado de salud de un servicio |
| `GET /mockserver/grpc/health` | lista los estados de salud establecidos |

Son endpoints del plano de control, así que se les aplica la [autenticación del plano de control](control-plane-auth.md).

| Acción | Para | Campos |
| --- | --- | --- |
| `httpResponse` | métodos unarios y con streaming del cliente | `body` (el mensaje como JSON), `headers` (`grpc-status`, `grpc-status-name`, `grpc-message`, metadatos), `delay` |
| `grpcStreamResponse` | métodos con streaming del servidor | `messages` (`json`, `delay`, `templateType`), `statusName`, `statusMessage`, `headers`, `delay`, `closeConnection` |
| `grpcBidiResponse` | métodos bidireccionales | `messages`, `rules` (`matchJson`, `responses`), `statusName`, `statusMessage`, `headers`, `delay`, `closeConnection` |
