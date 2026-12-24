# Plantillas de respuesta

<!-- languages:begin -->
[English](../../../guide/response-templates.md) · [Русский](../../ru/guide/response-templates.md) · [中文](../../zh/guide/response-templates.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/response-templates.md: d02a48986317 -->

Una respuesta fija contesta igual a cada petición que coincide. Una **plantilla de respuesta** (response template) construye la respuesta cuando
llega la petición, de modo que una expectativa puede devolver un id de la ruta, devolver el cliente nombrado en el cuerpo, estampar un número
de pedido nuevo o poner una cabecera `Expires` una hora más adelante. Esta página muestra cómo escribir una, cómo probarla antes de usarla
y todos los valores y helpers que una plantilla puede leer.

```mermaid
flowchart TD
    accTitle: Cómo responde mock-server con una plantilla de respuesta
    R[Llega GET /products/42] --> M[Coincide una expectativa con httpResponseTemplate]
    M --> T[Renderizar la plantilla con la petición y los helpers]
    T --> P{¿La salida es una respuesta válida?}
    P -->|sí| S[Enviarla]
    P -->|no, o la plantilla falló| E[Responder 500 con el motivo]
```

Los ejemplos simulan el servicio de productos y pedidos de una tienda.

## Devolver un valor de la petición

Una expectativa responde con una plantilla mediante `httpResponseTemplate`: un `templateType`, `MUSTACHE` o `VELOCITY`,
y la `template`, cuya salida es una respuesta escrita como JSON. Esta responde a `GET /products/{sku}` para cualquier número,
con ese número en el cuerpo. El segmento `{sku}` se declara en `pathParameters`, lo que hace que su valor esté
disponible para la plantilla:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpTemplate.template;

import org.mockserver.client.MockServerClient;
import org.mockserver.model.HttpTemplate;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/products/{sku}")
            .withPathParameter("sku", "[0-9]+")
    )
    .respond(template(HttpTemplate.TemplateType.MUSTACHE, """
        {
          'statusCode': 200,
          'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
        }"""));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'GET',
    path: '/products/{sku}',
    pathParameters: { sku: ['[0-9]+'] },
  },
  httpResponseTemplate: {
    templateType: 'MUSTACHE',
    template: `{
      'statusCode': 200,
      'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
    }`,
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpTemplate

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/products/{sku}", path_parameters={"sku": ["[0-9]+"]})
).respond(
    HttpTemplate(
        template_type="MUSTACHE",
        template="""{
          'statusCode': 200,
          'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
        }""",
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": {
    "method": "GET",
    "path": "/products/{sku}",
    "pathParameters": { "sku": ["[0-9]+"] }
  },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ 'statusCode': 200, 'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' } }"
  }
}
EOF
```

<!-- /tabs -->

Ahora cada número de producto recibe su propia respuesta:

```bash
curl -s http://localhost:1080/products/42
```

```text
{
  "sku" : "42",
  "name" : "Product 42"
}
```

La salida de la plantilla puede usar comillas simples, como aquí, o dobles. Un `body` escrito como objeto JSON se envía como
JSON, con `Content-Type: application/json`; un `body` escrito como cadena se envía como ese texto.

## Construir una respuesta a partir del cuerpo de la petición

Una plantilla puede leer el cuerpo, generar valores y poner cabeceras. Esta responde a `POST /orders` con `201`, un id de pedido
nuevo, una cabecera `Location` construida con la dirección que usó el cliente, y el cliente tomado del cuerpo JSON:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "POST", "path": "/orders" },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "#set($id = \"$uuid\"){ 'statusCode': 201, 'headers': { 'Location': [ '$request.baseUrl/orders/$id' ] }, 'body': { 'id': '$id', 'customer': '$jsonPath.find(\"$.customer\")', 'status': 'PENDING' } }"
  }
}
EOF
```

```bash
curl -i -X POST http://localhost:1080/orders -d '{"customer": "c-1001", "items": [{"sku": "42", "qty": 2}]}'
```

```text
HTTP/1.1 201 Created
Location: http://localhost:1080/orders/3da98b2a-77e8-496a-ba0e-0f958e0d186f
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 100

{
  "id" : "3da98b2a-77e8-496a-ba0e-0f958e0d186f",
  "customer" : "c-1001",
  "status" : "PENDING"
}
```

`#set($id = "$uuid")` conserva un id generado, de modo que la cabecera y el cuerpo llevan el mismo; `#set($id = $uuid)`
conservaría el generador, y cada uso de `$id` daría un id nuevo. `$jsonPath.find` lee un valor de un cuerpo
JSON; para más, analiza el cuerpo con `$json.parse($!request.body)` y recórrelo
([Velocity](#velocity)).

## Elegir un motor

Los dos motores ven la misma petición y los mismos helpers. Se diferencian en cuánta lógica permiten:

| | Mustache | Velocity |
| --- | --- | --- |
| Un valor | `{{ request.path }}` | `$!request.path` |
| Un valor ausente | se renderiza como nada | se renderiza tal como está escrito (`$request.pth`), salvo que se escriba `$!request.pth` |
| Condiciones | una sección que se renderiza cuando un valor está definido o es verdadero | `#if`, `#elseif`, `#else` |
| Bucles | una sección sobre una lista | `#foreach`, rangos `[1..5]` |
| Variables, aritmética | ninguna | `#set($total = $qty * $price)` |
| Un helper con argumentos | el argumento es el contenido de la sección: `{{#strings.uppercase}}abc{{/strings.uppercase}}` | una llamada: `$strings.uppercase('abc')` |
| Escape | `{{ }}` escapa HTML (`<` pasa a ser `&lt;`); `{{{ }}}` no | ninguno |

Elige Mustache para plantillas que solo colocan valores, y Velocity cuando la plantilla decide o calcula.

Una plantilla de tipo `JAVASCRIPT` se acepta, pero este servidor no ejecuta JavaScript: una petición con la que coincide
recibe `500` con `JAVASCRIPT response template failed: JavaScript response templates require the GraalJS engine,
which is not on the classpath.` Escribe la plantilla en Mustache o Velocity.

Las plantillas JavaScript no están planificadas; si las necesitas, dilo en [Ideas](https://github.com/oxidestack/mock-server/discussions/categories/ideas) o abre
un [issue](https://github.com/oxidestack/mock-server/issues).

## Probar una plantilla antes de usarla

`PUT /mockserver/template/test` renderiza una plantilla contra una petición de ejemplo sin crear una expectativa, y
dice qué salió o dónde falló. Renderiza con los mismos motores y límites que al servir, no cambia ningún estado de
escenario y no deja rastro en el registro de eventos. Prueba una plantilla con una errata:

```bash
curl -s -X PUT http://localhost:1080/mockserver/template/test --data-binary @- <<'EOF'
{
  "templateType": "VELOCITY",
  "template": "{ 'statusCode': 200, 'body': 'stock for $!request.queryStringParameters.sku[0] in $request.heders.host[0]' }",
  "request": { "method": "GET", "path": "/stock", "queryStringParameters": { "sku": ["42"] } }
}
EOF
```

```text
{
  "templateType" : "VELOCITY",
  "actionType" : "RESPONSE_TEMPLATE",
  "durationMillis" : 0,
  "valid" : true,
  "renderedResponse" : {
    "statusCode" : 200,
    "body" : "stock for 42 in $request.heders.host[0]"
  },
  "warnings" : [ {
    "message" : "$request.heders.host[0] did not resolve, so it was rendered as written (write $!{...} where a missing value should render nothing)",
    "line" : 1,
    "column" : 83
  } ]
}
```

El cuerpo de la petición admite `templateType`, `template`, un `request` opcional (el `httpRequest` de una expectativa; sin
él, la plantilla ve `GET /`) y un `actionType` opcional: `RESPONSE_TEMPLATE` (el valor por defecto) o
`FORWARD_TEMPLATE`, para una plantilla que construye una petición que reenviar. Los parámetros de ruta provienen del
matcher de una expectativa, así que una prueba en seco no los tiene: da el valor como parámetro de consulta o como cabecera mientras pruebas.

| Campo de la respuesta | Qué dice |
| --- | --- |
| `valid` | `true` cuando la salida es una respuesta válida (o una petición, en una plantilla de reenvío) |
| `renderedResponse`, `renderedRequest` | lo que produjo la plantilla |
| `renderedOutput` | la salida en bruto, cuando no es válida; `error.validationErrors` dice entonces por qué |
| `error` | por qué falló la plantilla: el `message` del motor, y la `line` y la `column` donde el motor las da (Mustache da la línea) |
| `warnings` | errores probables que no hicieron fallar la plantilla: una referencia de Velocity renderizada tal como está escrita, una variable de Mustache que se resolvió a nada (como máximo 20), un `scenario.set` que una prueba en seco no aplica |
| `timedOut` | `true` cuando la plantilla superó su límite de tiempo |
| `...Truncated` | `true` cuando se cortó un texto: mensajes a 8 KB, avisos a 1 KB, salida a 64 KB |

Como máximo se ejecutan dos pruebas en seco a la vez; una tercera recibe `429`. Con la [autenticación del plano de control](control-plane-auth.md) activada,
una prueba en seco necesita el rol que puede cambiar expectativas, ya que ejecuta la plantilla que envías. El
[Panel](dashboard.md) ejecuta la misma prueba desde los pasos de plantilla de su editor de expectativas, contra una petición que
recibió el servidor, y la herramienta MCP `test_template` la ejecuta para un asistente de IA.

## Guardar una plantilla en un archivo

Una plantilla larga es más fácil de editar en su propio archivo. `templateFile` lo nombra en lugar de `template`; el archivo se
lee de las raíces del class path ([Configuración](configuration.md)) y luego del sistema de archivos, relativo al
directorio en el que se ejecuta el servidor. Cuando se definen ambos, se usa `template`.

```json
{
  "httpRequest": { "method": "GET", "path": "/orders/{id}", "pathParameters": { "id": ["[0-9]+"] } },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "templateFile": "templates/order.vm"
  }
}
```

En un archivo JSON que el servidor carga al arrancar ([Inicializar expectativas](initializing-expectations.md)), una plantilla
escrita en línea es una sola cadena JSON: un salto de línea en ella es `\n`. Un `templateFile` mantiene legibles estas plantillas.

### Aplicar plantilla a un archivo de cuerpo

Una respuesta cuyo cuerpo es un archivo (`"type": "FILE"`) puede renderizar ese archivo como plantilla: añade `templateType`
al cuerpo. El estado y las cabeceras se quedan como están escritos; solo se renderiza el contenido del archivo.

```json
{
  "httpRequest": { "method": "GET", "path": "/orders/1001/receipt" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "type": "FILE",
      "filePath": "responses/receipt.json",
      "templateType": "MUSTACHE",
      "contentType": "application/json"
    }
  }
}
```

Si `responses/receipt.json` contiene `{ "order": "{{ request.path }}" }`, la petición recibe
`{ "order": "/orders/1001/receipt" }`.

### Elegir el archivo según la petición

Con `"templatedFilePath": true` además, la ruta del archivo también es una plantilla, renderizada con el mismo motor, de modo que una
expectativa sirve un archivo distinto por petición. `GET /customers/alice` recibe `responses/alice.json`:

```json
{
  "httpRequest": {
    "method": "GET",
    "path": "/customers/{name}",
    "pathParameters": { "name": ["[a-z0-9_-]+"] }
  },
  "httpResponse": {
    "body": {
      "type": "FILE",
      "filePath": "responses/{{ request.pathParameters.name.0 }}.json",
      "templateType": "MUSTACHE",
      "templatedFilePath": true,
      "contentType": "application/json"
    }
  }
}
```

En Velocity, escribe la ruta como `responses/$!{request.pathParameters['name'][0]}.json`: las llaves terminan la expresión
antes de `.json`. En Java, `FileBody.file(path, MediaType.APPLICATION_JSON, TemplateType.MUSTACHE)
.withTemplatedFilePath(true)`; en Python, `Body.file(..., templated_file_path=True)`; en JavaScript, el campo
`templatedFilePath`.

Como parte de la ruta viene de la petición, el servidor la mantiene dentro de un directorio: la parte fija de
`filePath` anterior a la primera expresión de plantilla, hasta su última `/` (`responses/` arriba). Se rechaza una ruta que empieza con una
expresión, o que tiene delante solo `/`, `./` o una unidad como `C:/`. La parte que aporta la petición se
rechaza cuando:

- tiene un segmento `.` o `..`, empieza con `/` o tiene un segmento vacío (`//`);
- contiene `\`, `:` o `%` (rutas de Windows, letras de unidad, recorrido codificado);
- contiene un carácter de control o de separación de líneas;
- lleva, a través de un enlace simbólico, a un archivo fuera del directorio.

Una ruta rechazada, y una ruta renderizada cuyo archivo no existe, reciben `500`; la ruta se registra solo en el servidor.
Sin `templatedFilePath`, `filePath` se usa tal como está escrito, incluso con `{{` o `$` dentro. Una ruta con plantilla también
aplica plantilla al contenido del archivo, así que úsala para archivos de texto.

Los cuerpos de archivo los lee un pequeño pool de hilos propio, de modo que un disco lento retrasa solo esas respuestas. Cuando hay más
de 1000 lecturas en espera, una más recibe `503` con `Retry-After: 1` y se cuenta en la métrica
`mock_server_overload_rejections` con `reason="file_bodies"`.

## Reutilizar una plantilla con parámetros

Una plantilla puede llevar `parameters`, un objeto JSON que lee como `parameters`. El mismo texto de plantilla sirve entonces a
varias expectativas, cada una con sus propios valores. Un valor puede ser texto, un número, un booleano, una lista o un objeto.

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "GET", "path": "/promotions" },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ 'statusCode': 200, 'body': '{{ parameters.banner }}: {{#parameters.skus}}{{.}}{{^-last}}, {{/-last}}{{/parameters.skus}}' }",
    "parameters": { "banner": "Winter sale", "skus": ["42", "7"] }
  }
}
EOF
```

```bash
curl -s http://localhost:1080/promotions; echo
```

```text
Winter sale: 42, 7
```

Velocity los lee como `$parameters.banner` y `$parameters.skus[0]`. Una plantilla sin parámetros no tiene variable
`parameters`: escribe `$!parameters.banner` en Velocity donde un valor ausente deba renderizarse como nada. Una
plantilla no puede cambiar sus parámetros. Los parámetros funcionan en plantillas de respuesta, plantillas de reenvío, la plantilla
de respuesta de un reenvío sobrescrito y plantillas de webhook. En Java, defínelos con `.withParameter("banner", "Winter
sale")` o `.withParameters(map)`; en Python, `parameters` o `with_parameter`; en JavaScript, el campo
`parameters`.

## Qué debe producir una plantilla

La salida de una plantilla de respuesta es una respuesta como JSON: los campos del `httpResponse` de una expectativa, como
`statusCode`, `reasonPhrase`, `headers`, `cookies`, `body` y `delay`. Una plantilla de reenvío (`httpForwardTemplate`,
[Reenvío](creating-expectations.md)) produce una petición de la misma forma: `method`, `path`, `headers`, `body` y el
resto de un `httpRequest`.

Las plantillas también se renderizan cuando la respuesta es un flujo: un `httpSseResponse` o `httpWebSocketResponse` con un
`templateType` renderiza cada evento o mensaje contra la petición, y una respuesta de flujo gRPC renderiza cada mensaje
que define uno ([Crear expectativas](creating-expectations.md)). Los webhooks y las
[acciones previas y posteriores](before-and-after-actions.md) renderizan sus peticiones con los mismos motores.

## Cuando una plantilla falla

Una plantilla falla cuando no se analiza, lanza una excepción, supera su límite de tiempo o produce una salida que no es una respuesta
válida. La petición recibe entonces `500`, con la cabecera `x-mockserver-template-error: true` y un cuerpo de texto que
nombra el motor y dice qué fue mal:

```text
MUSTACHE response template rendered output that is not a valid response: 1 error:
 - $.statusCode: string found, integer expected
```

Un fallo de análisis o de ejecución da el mensaje del motor y, donde lo sabe, el lugar en tu plantilla: `at template
line 1, column 27`. El registro anota cada fallo.

El cuerpo puede citar partes de la plantilla. Si quienes llaman a tu mock no deben verla, arranca el servidor con
`templateFailureAsServerError=false` ([Configuración](configuration.md)): una plantilla de respuesta fallida se responde entonces con
`404`, como si ninguna expectativa hubiera coincidido; una plantilla de reenvío fallida, con `502`.

**Límites de tiempo.** Una plantilla de Velocity se detiene tras `velocityTemplateExecutionTimeout` milisegundos (por defecto
`5000`; `0` para ninguno), comprobado en cada iteración de `#foreach`, llamada a macro y bloque `#parse`, `#evaluate` y `#define`. Una
sola llamada larga dentro de una plantilla no se puede detener a medias, y Mustache, que no tiene bucles propios, no tiene
límite ([Configuración](configuration.md)).

## Referencia

### La petición

Toda plantilla ve la petición como `request`:

| Campo | Mustache | Velocity | Notas |
| --- | --- | --- | --- |
| método | `{{ request.method }}` | `$!request.method` | |
| ruta | `{{ request.path }}` | `$!request.path` | |
| parámetro de ruta | `{{ request.pathParameters.sku.0 }}` | `$!request.pathParameters.sku[0]` | declarado en `pathParameters` del matcher |
| grupo de regex de la ruta | `{{ request.pathGroups.1 }}` | `$!request.pathGroups[1]` | cuando el matcher de ruta es una expresión regular con grupos; `0` es la coincidencia completa |
| grupo de regex con nombre | `{{ request.namedPathGroups.sku }}` | `$!request.namedPathGroups.sku` | `(?<sku>[0-9]+)` en el matcher de ruta |
| parámetro de consulta | `{{ request.queryStringParameters.currency.0 }}` | `$!request.queryStringParameters.currency[0]` | |
| cabecera | `{{ request.headers.host.0 }}` | `$!request.headers.host[0]` | nombres de cabecera en cualquier caso; otros nombres, exactos |
| cookie | `{{ request.cookies.session }}` | `$!request.cookies.session` | un valor por nombre |
| cuerpo | `{{ request.body }}` | `$!request.body` | el cuerpo como texto; un cuerpo binario, en base64 |
| cuerpo en base64 | `{{ request.bodyAsBase64 }}` | `$!request.bodyAsBase64` | vacío sin cuerpo |
| campo de formulario | `{{ request.formData.name.0 }}` | `$!request.formData.name[0]` | un cuerpo `application/x-www-form-urlencoded` |
| parte multipart | `{{ request.parts.file.0.filename }}` | `$!request.parts.file[0].filename` | un cuerpo `multipart/form-data` |
| esquema | `{{ request.scheme }}` | `$!request.scheme` | `https` sobre TLS, si no `http` |
| host, puerto | `{{ request.host }}`, `{{ request.port }}` | `$!request.host`, `$!request.port` | de la cabecera `Host` (`:authority` en HTTP/2 y 3); si no, la dirección local |
| URL base | `{{ request.baseUrl }}` | `$!request.baseUrl` | esquema y authority, como `http://shop.example.com` |
| seguro | `{{ request.secure }}` | `$!request.secure` | `true` sobre TLS |
| keep-alive | `{{ request.keepAlive }}` | `$!request.keepAlive` | |
| dirección remota | `{{ request.remoteAddress }}` | `$!request.remoteAddress` | el par TCP |
| certificados de cliente | `{{ request.clientCertificateChain }}` | `$!request.clientCertificateChain` | con TLS mutuo; cada uno tiene `issuerDistinguishedName`, `subjectDistinguishedName`, `serialNumber`, `signatureAlgorithmName`, `certificate` |
| id de la petición | `{{ request.id }}` | `$!request.id` | el id con el que el servidor registra la petición |

- `host`, `port` y `baseUrl` provienen de la cabecera `Host`, que fija el cliente: son entrada del cliente.
  `X-Forwarded-Host` y `X-Forwarded-Proto` no se leen, así que detrás de un proxy que termina TLS el esquema es `http`.
- Una parte multipart tiene `name`, `filename`, `contentType`, `headers`, `body` y `bodyAsBase64`; un nombre puede repetirse.
  Un cuerpo de formulario o multipart de más de 10 MiB, más de 1000 campos de formulario o más de 100 partes dan un mapa vacío y un
  aviso registrado, que una prueba en seco informa; lo mismo ocurre con un cuerpo que no se puede decodificar.
- Un cuerpo enviado sin `Content-Type` que no es UTF-8 válido se entrega en base64; envía un `charset` para recibirlo como
  texto.
- El servidor calcula estos campos solo cuando una plantilla los lee.

Los mapas `headers`, `pathParameters`, `queryStringParameters` y `formData` guardan una lista de valores por nombre;
`cookies` guarda uno. Además de la búsqueda por nombre, cada mapa tiene `entrySet` (entradas con `key` y `value`), `values` y
`keySet`:

```text
{{#request.headers.entrySet}}{{ key }}={{ value.0 }} {{/request.headers.entrySet}}
#foreach($name in $request.headers.keySet())$name #end
```

### Valores generados

| Variable | Valor |
| --- | --- |
| `now_iso_8601` | la hora, como `2026-12-01T22:02:38.385516Z` |
| `now_epoch` | la hora, en segundos desde 1970 |
| `now_rfc_1123` | la hora, como `Tue, 1 Dec 2026 22:02:38 GMT` |
| `uuid` | un UUID aleatorio |
| `rand_int_10`, `rand_int_100` | un entero aleatorio de `0` a `9`, o a `99` |
| `rand_bytes_16`, `_32`, `_64`, `_128` | esa cantidad de bytes aleatorios, codificados en base64 |
| `hostname` | la variable de entorno `HOSTNAME`, si no el nombre de la máquina |

Cada uso da un valor nuevo. En Velocity, `#set($id = "$uuid")` conserva uno, para usarlo dos veces. Las horas provienen del reloj del
servidor, que una prueba puede congelar o mover ([Control del reloj](clock-control.md)). `hostname` es el nombre interno
del servidor, como el nombre de un pod: lo ve todo el que llame a la expectativa.

### Helpers

Los helpers son objetos con métodos, iguales en ambos motores. Velocity llama a un método con argumentos:
`$strings.uppercase('abc')`. Mustache llama por su nombre a un método sin argumentos, `{{ dates.rfc1123 }}`; cuando un helper
toma un valor, lo lee de una sección, como se indica más abajo.

#### `strings`

| Método | Resultado |
| --- | --- |
| `trim(s)`, `capitalize(s)`, `uppercase(s)`, `lowercase(s)` | `capitalize('hello')` → `Hello` |
| `urlEncode(s)`, `urlDecode(s)` | `urlEncode('a=b')` → `a%3Db` |
| `base64Encode(s)`, `base64Decode(s)` | `base64Encode('hello')` → `aGVsbG8=` |
| `substringBefore(s, sep)`, `substringAfter(s, sep)` | `substringAfter('a-b', '-')` → `b` |
| `length(s)`, `contains(s, part)` | `contains('hello', 'ell')` → `true` |
| `replace(s, target, replacement)` | `replace('hello', 'l', 'r')` → `herro` |

#### `jsonTransform`

Trabaja sobre texto JSON, como `$!request.body`.

| Método | Resultado |
| --- | --- |
| `merge(a, b)` | `merge('{"a":1}', '{"b":2}')` → `{"a":1,"b":2}`; los campos de `b` prevalecen |
| `field(json, name)` | `field('{"name":"test"}', 'name')` → `test` |
| `remove(json, name)` | `remove('{"a":1,"b":2}', 'a')` → `{"b":2}` |
| `arrayAdd(array, element)` | `arrayAdd('[1,2]', '3')` → `[1,2,3]` |
| `sort(array, field)` | `sort('[{"n":"b"},{"n":"a"}]', 'n')` → `[{"n":"a"},{"n":"b"}]` |
| `size(array)` | `size('[1,2,3]')` → `3` |
| `prettyPrint(json)` | el JSON, con sangría |

#### `dates`

La hora actual, según el reloj del servidor, o una fecha que pases. Sin fecha, un método trabaja sobre el momento actual, en UTC, y
devuelve texto:

| Método | Resultado |
| --- | --- |
| `format(pattern)` | ahora en un patrón (`yyyy-MM-dd`), o `iso`, `rfc1123`, `epochSeconds`, `epochMillis` |
| `plusSeconds(n)`, `plusMinutes(n)`, `plusHours(n)`, `plusDays(n)` y los métodos `minus` | ahora desplazado, en ISO-8601 |
| `epochSeconds()`, `epochMillis()`, `epochSecondsPlus(n)`, `epochSecondsMinus(n)` | ahora como números epoch |
| `rfc1123()` | ahora en el formato de fecha HTTP, para `Expires` o `Last-Modified` |

Estos toman una fecha y devuelven una fecha, que tiene sus propios métodos, así que las llamadas se encadenan:
`$dates.parse($!request.headers.date[0]).plusDays(1).startOfDay().rfc1123()`.

| Método | Ejemplo |
| --- | --- |
| `now()`, `now(zone)` | `$dates.now('Europe/London').format('HH:mm')` |
| `parse(date)`, `parse(text, pattern)`, `parse(text, pattern, zone)` | `parse('21/10/2026', 'dd/MM/yyyy')` → `2026-10-21T00:00:00Z` |
| `format(date, pattern)`, `format(date, pattern, zone)` | `format('2026-10-21T15:04:05Z', 'HH:mm', 'America/New_York')` → `11:04` |
| `offset(date, amount)` | `offset('2026-10-21T15:04:05Z', '-2 hours')` → `2026-10-21T13:04:05Z`; también periodos como `P1D` |
| `truncate(date, truncation)` | `truncate('2026-10-21T15:04:05Z', 'firstDayOfNextMonth')` → `2026-11-01T00:00:00Z` |
| `withZone(date, zone)` | `withZone('2026-10-21T15:04:05Z', 'Asia/Tokyo')` → `2026-10-22T00:04:05+09:00` |
| `rfc1123(date)` | `rfc1123('2026-10-01T09:00:00Z')` → `Thu, 01 Oct 2026 09:00:00 GMT` |
| `epochSeconds(date)`, `epochMillis(date)` | `epochSeconds('2026-10-21T15:04:05Z')` → `1792595045` |

Una fecha devuelta tiene `plusSeconds` … `plusYears` y los métodos `minus`, `offset`, los truncamientos
`startOfSecond`, `startOfMinute`, `startOfHour`, `startOfDay`, `firstDayOfMonth`, `lastDayOfMonth`,
`firstDayOfNextMonth`, `firstDayOfYear`, `lastDayOfYear`, `firstDayOfNextYear` y `truncate(name)`, y las salidas
`format`, `iso`, `rfc1123`, `epochSeconds`, `epochMillis`, `withZone`, `isBefore` e `isAfter`.

- Una fecha es texto ISO-8601 (`2026-10-21T15:04:05Z`, `2026-10-21`; se lee como UTC sin desfase), texto RFC 1123,
  segundos o milisegundos epoch (por debajo de 100 000 000 000 son segundos), o `now`. Otro texto necesita su
  [patrón](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/time/format/DateTimeFormatter.html#patterns),
  y debe ser una fecha real: `2026-02-30` falla.
- Una zona es una región (`Europe/London`), un desfase (`+01:00`) o `UTC`. Un desfase de meses que pasa del final de un mes da
  su último día: 31 de enero más un mes es 28 de febrero. Los nombres de meses y días están en inglés.
- Una fecha, patrón, zona, desfase o truncamiento vacío o inválido hace fallar la plantilla, con un mensaje que lista lo que se
  acepta.

Mustache encadena métodos sin argumentos, `{{ dates.now.startOfDay.rfc1123 }}`, y pasa una fecha con opciones en
la sección `dates.render`: primero la fecha, luego las opciones separadas por `|`, aplicadas en orden, con `format=` al final:

```text
{{#dates.render}}now|offset=1 hours|format=rfc1123{{/dates.render}}
{{#dates.render}}2026-10-21T15:04:05Z|truncate=firstDayOfMonth|offset=-1 days{{/dates.render}}
```

Las opciones son `pattern=` (cómo se escribe la fecha), `zone=`, `offset=`, `truncate=` y `format=`. La segunda línea
renderiza `2026-09-30T00:00:00Z`, el último día del mes anterior. Un valor renderizado en la sección que contenga `|`
hace fallar la plantilla.

#### `calc`

| Método | Resultado |
| --- | --- |
| `randomInt(min, max)` | un entero de `min` a `max`, ambos incluidos |
| `randomDouble()`, `randomDouble(min, max)` | un decimal de `0.0` a `1.0`, o en el rango |
| `abs(n)`, `min(a, b)`, `max(a, b)` | `max(3, 7)` → `7` |
| `round(n, places)`, `ceil(n)`, `floor(n)` | `round(3.14159, 2)` → `3.14`; `ceil(3.1)` → `4.0` |
| `format(n, pattern)` | `format(1234.5, '#,##0.00')` → `1,234.50` |

#### `faker`

Datos falsos realistas de [DataFaker](https://www.datafaker.net/documentation/providers/): nombres, direcciones,
internet, empresas, finanzas y muchos más.

| Velocity | Mustache |
| --- | --- |
| `$faker.name().fullName()` | `{{ faker.name.fullName }}` |
| `$faker.internet().emailAddress()` | `{{ faker.internet.emailAddress }}` |
| `$faker.address().city()` | `{{ faker.address.city }}` |
| `$faker.number().numberBetween(1, 100)` | — |
| `$faker.locale('de-DE').name().fullName()` | `{{ faker.locale.de-DE.name.fullName }}` |

Un locale es un idioma (`de`) o un idioma y un país (`de-DE`, `pt-BR`). Un país sin datos recurre a su idioma; un idioma sin
datos da inglés y un aviso registrado, así que un locale tomado de `Accept-Language` es seguro.
`templateFakerSeed` ([Configuración](configuration.md)) hace que los valores se repitan de una ejecución a otra.

#### `crypto`, `regex`, `html`

| Método | Resultado |
| --- | --- |
| `crypto.md5(s)`, `sha1(s)`, `sha256(s)`, `sha512(s)` | el resumen, en hexadecimal minúscula: `sha256('hello')` → `2cf24dba5f…9824` |
| `crypto.hmacSha256(key, data)` | la firma, en hexadecimal minúscula |
| `regex.matches(s, pattern)` | `true` cuando el patrón coincide en cualquier parte |
| `regex.replaceAll(s, pattern, replacement)` | `replaceAll('foo123bar', '[0-9]+', 'NUM')` → `fooNUMbar`; `$1` se refiere a un grupo |
| `regex.group(s, pattern, n)` | el grupo `n` de la primera coincidencia: `group('user-42', 'user-([0-9]+)', 1)` → `42`; vacío sin coincidencia |
| `html.escape(s)`, `html.unescape(s)` | `escape('<a> & <b>')` → `&lt;a&gt; &amp; &lt;b&gt;` |

Estos toman argumentos, así que son para Velocity.

#### `csv`, `xpath`, `yaml`

| Método | Resultado |
| --- | --- |
| `csv.parse(text)` | filas de campos: `parse('a,b\n1,2')` → `[[a, b], [1, 2]]` |
| `csv.row(list)` | una línea, entrecomillada donde haga falta: `row(['a', 'b,c'])` → `a,"b,c"` |
| `xpath.evaluate(xml, expression)` | `evaluate('<o><id>42</id></o>', '/o/id')` → `42`; vacío cuando alguno de los dos es inválido |
| `xpath.formatXml(xml)` | el XML con sangría de dos espacios |
| `yaml.toJson(yaml)` | `toJson('name: Bob')` → `{"name":"Bob"}` |
| `yaml.parse(yaml, field)` | un campo de nivel superior: `parse('name: Bob', 'name')` → `Bob`; un objeto o lista como JSON |

El analizador XML rechaza los DOCTYPE y las entidades externas. `formatXml` hace fallar la plantilla con un texto que no está
bien formado, con anidamiento de más de 256 niveles o con una salida de más de cuatro veces la entrada (y de más de 64 KiB). En Mustache,
`{{#xpath.formatXml}}{{{ request.body }}}{{/xpath.formatXml}}`, con triple llave para que el cuerpo no se escape antes.

#### `lists`

| Método | Resultado |
| --- | --- |
| `pickRandom(a, b, …)` o `pickRandom(list)` | un valor al azar |
| `array(a, b, …)` | los valores como lista |
| `arrayJoin(separator, a, b, …)` o `arrayJoin(separator, list)` | `arrayJoin(', ', $lists.array('a', 'b'))` → `a, b` |
| `range(from, to)` | `range(1, 3)` → `[1, 2, 3]`; `range(3, 1)` cuenta hacia atrás; un límite puede ser texto de la petición |

Una lista tiene como máximo 10 000 valores. En Mustache los valores son el contenido de la sección, separados por `|`:
`{{#lists.pickRandom}}red|green|blue{{/lists.pickRandom}}`, `{{#lists.arrayJoin}}, |a|b|c{{/lists.arrayJoin}}` (el
separador primero), y un rango en el nombre: `{{#lists.range.1.5}}{{.}}{{/lists.range.1.5}}`.

#### `jwt`

`$jwt.generate()` da un JWT firmado con RS256 por una clave que genera el servidor, con subject, issuer, audience y
tiempos de validez; `$jwt.generate({'sub': 'c-1001'})` fija claims propios. `$jwt.jwks()` da el conjunto de claves con el que verificarlo.
En Mustache, `{{ jwt }}` es un token y `{{{ jwt.jwks }}}` el conjunto de claves.

#### `systemValue`

Lee una variable de entorno, `systemValue.env('APP_REGION')`, o una propiedad del sistema,
`systemValue.property('app.version')`; en Mustache, `{{#systemValue.env}}APP_REGION{{/systemValue.env}}`. Solo se leen los
nombres de `templateSystemValueAllowList` ([Configuración](configuration.md)),
exactos o como prefijo terminado en `*`; la lista está vacía por defecto, y cualquier otro nombre da un valor vacío (y un aviso
registrado). Los ajustes del propio servidor (`mockserver.*`, `MOCKSERVER_*`) y las contraseñas de `javax.net.ssl` no se
leen nunca. Cualquiera que pueda crear una expectativa, llamarla o leer el registro ve los valores de la lista: no incluyas nunca un
secreto.

#### `scenario`

`$scenario.get('Order1001')` lee el estado de un escenario o un valor capturado, `$scenario.set('Order1001', 'Paid')` mueve un
escenario, y `$scenario.matches('Order1001', 'Paid')` lo comprueba; Mustache tiene `{{#scenario.get}}Order1001{{/scenario.get}}`
([Escenarios con estado](stateful-scenarios.md)).

#### `ext`

No disponible: los helpers bajo `ext` provienen de extensiones, que son clases Java, y este servidor no carga ninguna
([divergencias](../../../divergences.md)).

### Mustache

- `{{ name }}` renderiza un valor, con escape de HTML; `{{{ name }}}` lo renderiza tal cual. Un nombre que no se resuelve se renderiza
  como nada.
- `{{#name}} … {{/name}}` es una **sección**: para una lista, se renderiza una vez por elemento, con el elemento como contexto; para
  `false`, un valor vacío o un nombre ausente, no se renderiza; para cualquier otra cosa, una vez, con ello como contexto.
- `{{^name}} … {{/name}}` es una **sección invertida**: se renderiza cuando el nombre está ausente, es falso, está vacío o es una lista
  vacía.
- Dentro de una lista: `{{.}}` o `{{ this }}` es el elemento, `-first` y `-last` son verdaderos en el primer y el último elemento, y
  `-index` cuenta desde `1`.
- `{{#jsonPath}}$.items{{/jsonPath}}` evalúa un [JsonPath](https://github.com/json-path/JsonPath) sobre un cuerpo JSON;
  el siguiente `{{ jsonPathResult }}` renderiza un único resultado, y `{{#jsonPathResult}} … {{/jsonPathResult}}` recorre una
  lista.
- `{{#xPath}}/order/id{{/xPath}}` renderiza el texto de un XPath sobre un cuerpo XML.

Con el cuerpo `{"customer": "c-1001", "items": [{"sku": "42", "qty": 2}, {"sku": "7", "qty": 1}]}`, esta línea renderiza
`42x2, 7x1 for c-1001`:

```text
{{#jsonPath}}$.items{{/jsonPath}}{{#jsonPathResult}}{{sku}}x{{qty}}{{^-last}}, {{/-last}}{{/jsonPathResult}} for {{#jsonPath}}$.customer{{/jsonPath}}{{jsonPathResult}}
```

### Velocity

- `$name` renderiza un valor, y una referencia que no se resuelve, tal como está escrita; `$!name` la renderiza como nada.
  `${name}` y `$!{name}` terminan el nombre donde sigue texto directamente.
- `#set($total = $qty * $price)` define una variable; `+ - * / %` son aritmética.
- `#if(cond) … #elseif(cond) … #else … #end`, con `==`, `!=`, `<`, `>`, `&&`, `||` y `!`.
- `#foreach($item in $list) … #end`; dentro, `$foreach.hasNext`, `$foreach.count` (desde 1) y `$foreach.index`
  (desde 0). `[1..5]` es un rango.
- `$jsonPath.find('$.customer')` y `$xPath.find('/order/id')` leen un valor del cuerpo; vacío cuando la ruta o la
  expresión no coincide.
- Herramientas: `$json.parse(text)` y `$xml.parse(text)` (con `$xml.find(xpath)`) analizan un cuerpo para recorrerlo,
  `$math` (`$math.pow(2, 3)`, `$math.max(3, 10)`), `$number.format('#0.0', $n)`, `$esc.html(s)`,
  `$display.truncate(s, n)`, `$collection` y `$date`.

Esta plantilla responde a un pedido con una línea por artículo, o `400` cuando no tiene ninguno:

```text
#set($order = $json.parse($!request.body))
#if($order.items.size() > 0)
{ 'statusCode': 200, 'body': '#foreach($item in $order.items)$item.sku x $item.qty#if($foreach.hasNext), #end#end' }
#else
{ 'statusCode': 400, 'body': 'an order needs at least one item' }
#end
```

### Seguridad

Una plantilla es código que puede enviar cualquiera que pueda crear una expectativa. No puede alcanzar las interioridades del servidor:
`velocityDisallowClassLoading` es `true` por defecto, y con `false` el servidor avisa y mantiene las plantillas de Velocity
aisladas, ya que no hay clases Java que cargar. `velocityDisallowedText` y `mustacheDisallowedText` rechazan
plantillas que contienen un texto que indiques
([Configuración](configuration.md)).
Las variables de entorno y las propiedades del sistema quedan fuera de alcance salvo mediante [`systemValue`](#systemvalue). Para impedir
que quienes no son de confianza creen expectativas con plantilla, activa la
[autenticación del plano de control](control-plane-auth.md).

## Siguientes pasos

| Para | Lee |
| --- | --- |
| llevar un valor de una petición a una plantilla posterior | [Escenarios con estado](stateful-scenarios.md) |
| enviar una petición antes o después de responder, construida a partir de una plantilla | [Acciones previas y posteriores](before-and-after-actions.md) |
| congelar la hora que ven las plantillas | [Control del reloj](clock-control.md) |
| fijar los límites de tiempo y los ajustes de los helpers | [Configuración](configuration.md) |
