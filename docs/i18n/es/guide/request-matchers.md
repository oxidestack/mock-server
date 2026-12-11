# Matchers de petición

<!-- languages:begin -->
[English](../../../guide/request-matchers.md) · [Русский](../../ru/guide/request-matchers.md) · [中文](../../zh/guide/request-matchers.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/request-matchers.md: 18be2cff7776 -->

Un matcher de petición, el `httpRequest` de una expectativa, decide a qué peticiones responde la expectativa. Esta página
cubre todo menos el cuerpo: el método y la ruta, los parámetros de ruta y de consulta, las cabeceras y las cookies, la
conexión y el llamante, las maneras de combinar matchers y las operaciones OpenAPI. El cuerpo tiene una página propia,
[Casar el cuerpo de la petición](body-matchers.md).

Todos los campos de un matcher deben casar para que la petición case; un campo que omites casa con cualquier cosa. El mismo
matcher selecciona las peticiones que se van a [verificar](../../../guide/verification.md), [recuperar](debugging.md) y
[borrar](clearing-and-resetting.md).

Los ejemplos simulan el servicio de inventario de [Primeros pasos](../../../guide/getting-started.md): `GET /inventory/{sku}` devuelve el
nivel de stock de un artículo, opcionalmente para un almacén (`?warehouse=LON`).

## Casar una ruta con un parámetro

Escribe la parte variable de una ruta como `{name}` y da los valores que puede tomar en `pathParameters`. Este matcher
responde a las peticiones de stock de cualquier número de artículo numérico en el almacén de Londres:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.Parameter.param;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/inventory/{sku}")
            .withPathParameters(param("sku", "[0-9]+"))
            .withQueryStringParameters(param("warehouse", "LON"))
    )
    .respond(response().withBody("{\"inStock\": 3}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({
    method: 'GET',
    path: '/inventory/{sku}',
    pathParameters: { sku: ['[0-9]+'] },
    queryStringParameters: { warehouse: ['LON'] },
  })
  .respond({ body: '{"inStock": 3}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(
        method="GET",
        path="/inventory/{sku}",
        path_parameters={"sku": ["[0-9]+"]},
        query_string_parameters={"warehouse": ["LON"]},
    )
).respond(
    HttpResponse(body='{"inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/{sku}",
    "pathParameters": { "sku": ["[0-9]+"] },
    "queryStringParameters": { "warehouse": ["LON"] }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}'
```

<!-- /tabs -->

Un artículo numérico en Londres casa; un código con letras, o ningún almacén, no:

```bash status=200,404,404
curl -i "http://localhost:1080/inventory/42?warehouse=LON"
curl -i "http://localhost:1080/inventory/abc?warehouse=LON"
curl -i http://localhost:1080/inventory/42
```

Un segmento `{name}` es un parámetro solo cuando `pathParameters` lo nombra. Sin `pathParameters`, `{` y `}` forman parte de
la ruta, comparada como texto y como expresión regular, así que `/inventory/{sku}` entonces casa solo con la ruta literal
`/inventory/{sku}`, y `/v{2}` casa con `/vv`. Para casar un segmento que contiene varios valores, como
`/reports/2026-01-15`, da al segmento completo un parámetro con una expresión regular
(`"date": ["[0-9]+-[0-9]+-[0-9]+"]`).

## Cómo se comparan los valores

Allí donde un matcher contiene un valor (el método, la ruta, un parámetro, una cabecera o una cookie, su nombre o su valor),
el valor puede escribirse con estas formas:

| Forma | Ejemplo | Casa con |
| --- | --- | --- |
| Texto | `"LON"` | exactamente ese texto |
| Expresión regular | `"[A-Z]{3}"` | texto con el que casa toda la expresión; también se prueba la forma de texto, así que el texto simple no necesita escape |
| Negada, `!` al principio | `"!LON"` | cualquier valor con el que el resto no casa |
| Nombre opcional, `?` al principio | `"?page"` | una clave que puede faltar, pero debe casar cuando está presente (parámetros de consulta, cabeceras, cookies) |
| JSON Schema | `{ "schema": { "type": "integer" } }` | un valor que el esquema acepta (solo valores, no nombres) |
| Fecha y hora | `{ "after": "now -1 hours" }` | un valor leído como fecha y hora que se compara como se indica ([más abajo](#comparar-fechas-y-horas)) |

El método y la ruta admiten las mismas formas. Este casa con todos los métodos salvo `GET` en cualquier ruta fuera de
`/inventory/`:

```json expectation
{
  "httpRequest": { "method": "!GET", "path": "!/inventory/.*" },
  "httpResponse": { "statusCode": 405 }
}
```

Una expresión regular en el método, `"P(UT|ATCH)"`, casa con `PUT` y `PATCH`. Para negar un matcher entero en lugar de un
campo, establece `"not": true` en el matcher: `{ "not": true, "path": "/inventory/.*" }` casa con toda petición fuera de
`/inventory/`.

## Casar parámetros de consulta

`queryStringParameters` asocia un nombre con los valores que pueden aparecer para él. Los nombres y los valores admiten
todas las formas anteriores:

```json expectation
{
  "httpRequest": {
    "path": "/inventory",
    "queryStringParameters": {
      "warehouse": ["[A-Z]{3}"],
      "?page": [{ "schema": { "type": "integer", "minimum": 1 } }]
    }
  },
  "httpResponse": { "body": "[{\"sku\": \"42\", \"inStock\": 3}]" }
}
```

Aquí `warehouse` debe ser tres letras mayúsculas, y `page`, cuando está presente, un número entero positivo. Los parámetros
que el matcher no nombra están permitidos: `?warehouse=LON&sort=sku` casa.

### Un valor o todos los valores: `keyMatchStyle`

Un parámetro puede aparecer más de una vez (`?warehouse=LON&warehouse=PAR`). Por defecto, `SUB_SET`, una clave casa cuando al
menos uno de sus valores casa. Con `"keyMatchStyle": "MATCHING_KEY"` debe casar cada valor de la clave:

```json expectation
{
  "httpRequest": {
    "path": "/inventory",
    "queryStringParameters": {
      "keyMatchStyle": "MATCHING_KEY",
      "warehouse": ["[A-Z]{3}"]
    }
  },
  "httpResponse": { "body": "[]" }
}
```

`?warehouse=LON&warehouse=PAR` casa con él; `?warehouse=LON&warehouse=42` no. `keyMatchStyle` afecta a los valores de las
claves que nombra el matcher, en cualquiera de los dos estilos: los parámetros que no nombra siguen permitidos. Funciona igual
en `headers` y `pathParameters`. En Java, envuelve los parámetros:
`new Parameters(param(...)).withKeyMatchStyle(KeyMatchStyle.MATCHING_KEY)`; en Python,
`query_string_parameters_key_match_style="MATCHING_KEY"`.

## Casar cabeceras

`headers` funciona como `queryStringParameters`, y los nombres de cabecera se comparan sin distinguir mayúsculas:

```json expectation
{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": {
      "Accept": ["application/json"],
      "X-Trace.*": [""]
    }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

Una expresión regular puede ocupar el lugar del nombre: `X-Trace.*` con un valor vacío casa con cualquier petición con una
cabecera cuyo nombre empiece por `X-Trace`. Algunas formas más que admite un matcher de cabecera:

| Matcher | Casa con una petición |
| --- | --- |
| `"!Authorization": [".*"]` | sin cabecera `Authorization`: un `401` por defecto para llamadas sin autenticar |
| `"X-Api-Version": ["!1"]` | con un `X-Api-Version` distinto de `1` (una petición sin la cabecera no casa) |
| `"X-Api-Key\|Authorization": [".*"]` | con cualquiera de las cabeceras, o con ambas |
| `"Accept": ["accept:application/json"]` | cuya cabecera `Accept` [acepta JSON](#negociación-de-contenido-accept) |

### Negociación de contenido: `Accept`

Un valor de cabecera escrito `accept:<media type>` casa cuando la cabecera `Accept` de la petición considera aceptable ese
tipo de medio, como haría un servicio real que negocia contenido: con pesos `q` (`q=0` rechaza un tipo) y los comodines
`type/*` y `*/*`.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": { "Accept": ["accept:application/json"] }
  },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"inStock\": 3}"
  }
}'
```

`Accept: */*` y `Accept: application/json;q=0.9, text/html` casan; `Accept: text/html` y
`Accept: application/json;q=0` no:

```bash status=200,404,404
curl -i -H 'Accept: */*' http://localhost:1080/inventory/42
curl -i -H 'Accept: text/html' http://localhost:1080/inventory/42
curl -i -H 'Accept: application/json;q=0' http://localhost:1080/inventory/42
```

Un valor sin el prefijo `accept:` se compara como cualquier otro valor de cabecera.

## Casar cookies

`cookies` asocia cada nombre de cookie con un valor, en cualquiera de las formas anteriores. Aquí la cesta necesita una cookie
de sesión de ocho dígitos hexadecimales; una cookie `ab` puede faltar, pero cuando se envía debe ser `blue`:

```json expectation
{
  "httpRequest": {
    "path": "/basket",
    "cookies": {
      "session": "[0-9a-f]{8}",
      "?ab": "blue"
    }
  },
  "httpResponse": { "body": "{\"items\": []}" }
}
```

## Comparar fechas y horas

El valor de un parámetro de ruta, un parámetro de consulta, una cabecera, una cookie o un campo de formulario puede compararse
como fecha y hora en lugar de como texto: da un objeto con uno de `before`, `after` o `equalToDateTime` en lugar del valor.
Esto casa con las peticiones cuyo `If-Modified-Since` está en el pasado y cuyo parámetro `from`, escrito `dd/MM/yyyy`, es
posterior al 1 de enero de 2026:

```json expectation
{
  "httpRequest": {
    "path": "/inventory/changes",
    "headers": { "If-Modified-Since": [{ "before": "now" }] },
    "queryStringParameters": {
      "from": [{ "after": "2026-01-01", "actualFormat": "dd/MM/yyyy" }]
    }
  },
  "httpResponse": { "body": "[]" }
}
```

El valor esperado es uno de estos:

- `now`, o `now` con un desplazamiento: `now -1 hours`, `now +3 days`, `now +1 months 2 days`, o un periodo ISO-8601 como
  `now PT30M`. `now` se lee en cada petición del reloj del servidor, así que sigue al [reloj](clock-control.md) cuando una
  prueba lo congela o lo adelanta;
- una fecha y hora en ISO-8601 (`2026-10-21T15:00:00Z`, `2026-10-21T16:00:00+01:00`, `2026-10-21`), RFC 1123
  (`Wed, 21 Oct 2026 15:00:00 GMT`), o segundos o milisegundos de época.

El valor de la petición puede estar escrito en cualquiera de esas formas, salvo que `actualFormat` indique cuál. Los campos
opcionales:

| Campo | Qué hace | Ejemplo |
| --- | --- | --- |
| `actualFormat` | Cómo escribe la petición el valor: un patrón como `dd/MM/yyyy`, o `iso`, `rfc1123`, `epochSeconds`, `epochMillis`. Las fechas imposibles (30 de febrero) nunca casan | `"dd/MM/yyyy"` |
| `truncateExpected` | Redondea hacia abajo el valor esperado: `startOfMinute`, `startOfHour`, `startOfDay`, `first day of month`, `last day of month`, `first day of next month`, `first day of year`, `last day of year`, `first day of next year` | `"startOfDay"` |
| `truncateActual` | Redondea hacia abajo el valor de la petición, con los mismos nombres | `"startOfDay"` |
| `applyTruncationLast` | `true` trunca `now` después de sumar el desplazamiento en lugar de antes | `true` |
| `zone` | La zona para valores sin desplazamiento, para el truncado y para los desplazamientos de días, meses y años | `"Europe/London"` (UTC por defecto) |
| `not` | `true` invierte la comparación | `true` |

Un valor de petición que no puede leerse como fecha y hora nunca casa, ni siquiera con `not`. Un valor esperado, formato,
truncado o zona que el servidor no puede leer se rechaza al crear la expectativa, con un mensaje que lo nombra. Un valor de
cadena simple nunca es un matcher de fecha y hora: `"before:2026-01-01"` es texto. Las fechas dentro de un cuerpo JSON o XML
se comparan con un [matcher de cuerpo JsonPath o XPath](body-matchers.md).

## La conexión y el llamante

### Protocolo y TLS

`protocol` casa con el protocolo por el que llegó la petición: `HTTP_1_1`, `HTTP_2` o `HTTP_3`. El servidor lo lee de la
conexión (ALPN para HTTP/2 y HTTP/3), no de una cabecera. `secure` es `true` para una petición que llegó por TLS y `false`
para una que no.

```json expectation
{
  "httpRequest": { "path": "/inventory/42", "protocol": "HTTP_2", "secure": true },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

### La dirección del cliente

`clientIp` casa con la dirección de la que vino la petición: una dirección (`127.0.0.1`) o un rango CIDR (`10.0.0.0/8`,
`2001:db8::/32`), IPv4 o IPv6, con `!` al principio para cualquier otra dirección. Un nombre de host, o un valor que no es una
dirección, se rechaza al crear la expectativa.

```json expectation
{
  "httpRequest": { "path": "/inventory/42", "clientIp": "10.0.0.0/8" },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

La dirección es la del par TCP de la conexión. Detrás de un proxy, un balanceador de carga o un ingress, es la dirección del
proxy: para casar con el cliente original ahí, casa en su lugar con su cabecera `X-Forwarded-For`. Una conexión que empieza
con una cabecera del protocolo PROXY, que el servidor lee cuando `transparentProxyEnabled` está activado
([Configuración](configuration.md)), tiene la dirección que nombra esa cabecera, y cualquier cliente puede enviar una, así
que trata `clientIp` como una forma de enrutar tráfico de prueba, no como control de acceso. Un cliente IPv4 en un socket IPv6
(`::ffff:10.1.2.3`) casa con rangos IPv4. Una petición cuya dirección se desconoce nunca casa, ni siquiera con un rango
negado; las peticiones HTTP/3 aún no llevan dirección. Un cliente en la misma máquina que se conecta a `localhost` puede
llegar como `::1` en lugar de `127.0.0.1`.

### El token del llamante: claims JWT

`jwt` casa con los claims de un JSON Web Token en una cabecera de la petición, por defecto la cabecera `Authorization`
después de `Bearer `. Cada claim es texto o una expresión regular; `issuer`, `audience` y `algorithm` casan con los claims
`iss` y `aud` y con el `alg` del token. `header` y `scheme` leen el token de otra cabecera o después de otro prefijo.

```json expectation
{
  "httpRequest": {
    "path": "/inventory/42",
    "jwt": {
      "claims": { "sub": "checkout-service", "scope": ".*inventory:read.*" },
      "issuer": "https://auth.example.com",
      "algorithm": "RS256"
    }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

> [!WARNING]
> La firma del token no se comprueba: esto enruta tráfico de prueba por sus claims, no es autenticación.

Una petición sin la cabecera, o con un token que no puede leerse, no casa y no causa ningún error. Un claim que el token no
lleva no casa, salvo uno negado (`"role": "!admin"`), que casa con un token sin ese claim.

### Responder antes de que llegue el cuerpo

`"respondBeforeBody": true` en un matcher envía la respuesta en cuanto las cabeceras de la petición han casado, antes de que
el servidor lea el cuerpo, como haría un servidor que rechaza una subida. El matcher no debe comprobar el cuerpo, y la acción
debe ser una respuesta o un error. El servidor cierra la conexión tras la respuesta (la respuesta lleva `Connection: close`
salvo que se establezca `keepAliveOverride` o `suppressConnectionHeader`,
[Respuestas](response-actions.md#dar-forma-a-la-conexión)), y lee y descarta lo que queda del cuerpo durante hasta 5
segundos, de modo que un cliente que envía el cuerpo completo antes de leer aun así recibe la respuesta. Esto se aplica a
HTTP/1.1; por HTTP/2 la petición se casa como de costumbre.

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/42/photo", "respondBeforeBody": true },
  "httpResponse": { "statusCode": 413, "body": "photo too large" }
}
```

## Combinar matchers

### Cualquiera de varios: `anyOf`

Un `httpRequest` que contiene `anyOf`, una lista de matchers, casa con una petición con la que case cualquiera de ellos. Se
prueban en orden, y cada uno puede ser cualquier matcher: campos, una operación OpenAPI, un `if` u otro `anyOf`. Con
`"not": true` a su lado, casa con las peticiones con las que no case ninguno. Esto responde a la ruta antigua y a la nueva del
endpoint de stock:

```json expectation
{
  "httpRequest": {
    "anyOf": [
      { "method": "GET", "path": "/inventory/42" },
      { "method": "GET", "path": "/v2/stock/42" }
    ]
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

Cuando una petición no casa con ninguna entrada, la explicación del servidor sobre la discrepancia nombra la entrada que más
se acercó (`anyOf.closestBranch`, contando desde 0) y sus diferencias
([Diagnóstico de coincidencias](../../../guide/troubleshooting-matching.md)).

### If, then, else

Un `httpRequest` que contiene `if`, `then` y un `else` opcional casa con una petición que casa con `if` y `then`, o que no
casa con `if` y casa con `else`. Sin `else`, una petición que no casa con `if` casa. Cada rama es cualquier matcher. Esto casa
con un `POST` a la ruta de reserva y con una petición de cualquier otro método a la ruta de stock:

```json expectation
{
  "httpRequest": {
    "if": { "method": "POST" },
    "then": { "path": "/inventory/42/reserve" },
    "else": { "path": "/inventory/42" }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

## Casar las operaciones de una especificación OpenAPI

Un matcher puede contener una especificación OpenAPI 3 en lugar de campos: `specUrlOrPayload` con la especificación y,
opcionalmente, `operationId` para casar una de sus operaciones (sin él, todas). Una petición casa cuando encaja con el método,
la ruta, los parámetros y el cuerpo de la operación tal como los describe la especificación. La especificación es cualquiera
de estas:

- una URL `http://` o `https://` que el servidor descarga;
- una URL `file:` de un archivo en el disco del servidor;
- una ruta que se busca en las raíces del class path del servidor (el ajuste `mockServer.classPath`, luego el sistema de
  archivos);
- la propia especificación, como objeto JSON o como cadena YAML o JSON.

Esta contiene en línea, como YAML, la especificación del servicio de inventario y casa con su operación `getStock` (el
restablecimiento elimina las expectativas anteriores de esta página):

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "specUrlOrPayload": "openapi: 3.0.0\ninfo: { title: Inventory, version: \"1\" }\npaths:\n  /inventory/{sku}:\n    get:\n      operationId: getStock\n      parameters:\n        - { name: sku, in: path, required: true, schema: { type: string, pattern: \"^[0-9]+$\" } }\n      responses:\n        \"200\": { description: the stock level }\n",
    "operationId": "getStock"
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}'
```

`GET /inventory/42` encaja con la operación; `GET /inventory/abc` rompe el patrón de `sku`, y `POST` es otra operación:

```bash status=200,404,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/abc
curl -i -X POST http://localhost:1080/inventory/42
```

El servidor convierte la operación en matchers de petición del tipo que describe esta página, así que verificar, recuperar y
borrar por un matcher así funciona como con cualquier otro, y el [panel](dashboard.md) los muestra. Para crear a la vez
expectativas con respuestas de ejemplo para cada operación de una especificación, consulta [OpenAPI y WSDL](openapi.md).

## Referencia

Los campos de un matcher de petición además del cuerpo:

| Campo | Casa con | Formas de valor |
| --- | --- | --- |
| `method` | el método | texto, regex, `!` |
| `path` | la ruta, sin la consulta | texto, regex, `!` |
| `pathParameters` | los segmentos `{name}` de `path` | nombre a lista de valores; `keyMatchStyle` |
| `queryStringParameters` | los parámetros de consulta | nombre a lista de valores; `?name`, `!name`; `keyMatchStyle` |
| `headers` | las cabeceras, nombres en cualquier caso | como los parámetros de consulta; valores `accept:` |
| `cookies` | las cookies | nombre a un valor; `?name`, `!name` |
| `body` | el cuerpo | [Casar el cuerpo de la petición](body-matchers.md) |
| `secure` | TLS o no | `true`, `false` |
| `protocol` | el protocolo | `HTTP_1_1`, `HTTP_2`, `HTTP_3` |
| `clientIp` | la dirección del cliente | dirección o rango CIDR, `!` |
| `jwt` | los claims de un token bearer | `claims`, `issuer`, `audience`, `algorithm`, `header`, `scheme` |
| `keepAlive` | si el cliente pidió mantener abierta la conexión | `true`, `false` |
| `respondBeforeBody` | (no es una comprobación) responder antes de leer el cuerpo | `true` |
| `not` | invierte todo el matcher | `true` |
| `anyOf`; `if`, `then`, `else` | combinaciones | listas y objetos de matchers |
| `specUrlOrPayload`, `operationId` | operaciones OpenAPI | una especificación y un id de operación |

Los valores de todos los campos salvo `secure`, `protocol`, `clientIp`, `keepAlive` y las combinaciones admiten las
[formas anteriores](#cómo-se-comparan-los-valores): texto, expresión regular, `!` y, para valores de parámetros, cabeceras y
cookies, objetos JSON Schema y de fecha y hora.
