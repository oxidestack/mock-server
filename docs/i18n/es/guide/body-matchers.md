# Coincidencia con el cuerpo de la petición

<!-- languages:begin -->
[English](../../../guide/body-matchers.md) · [Русский](../../ru/guide/body-matchers.md) · [中文](../../zh/guide/body-matchers.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/body-matchers.md: 33632491d9ff -->

El `body` de un matcher de petición comprueba lo que lleva la petición: texto, JSON, XML, un formulario, una subida de
archivo, datos binarios o una consulta GraphQL. Esta página muestra cada tipo de matcher de cuerpo y después cómo lee el
servidor los cuerpos antes de compararlos. Los demás campos de un matcher están en
[Matchers de petición](../../../guide/request-matchers.md).

Los ejemplos simulan un servicio de pedidos: el código bajo prueba hace un pedido del artículo 42 con `POST /orders` y un
cuerpo JSON, `{"sku": "42", "qty": 2}`.

## Coincidir con un cuerpo JSON

Un matcher de cuerpo JSON compara el cuerpo de la petición como JSON, no como texto: los espacios y el orden de los
campos no importan. Por defecto es flexible (`ONLY_MATCHING_FIELDS`): la petición puede llevar campos que el matcher no
nombra.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/orders")
            .withBody(json("{\"sku\": \"42\", \"qty\": 2}"))
    )
    .respond(response().withStatusCode(201).withBody("{\"orderId\": \"o-1001\"}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({
    method: 'POST',
    path: '/orders',
    body: { type: 'JSON', json: { sku: '42', qty: 2 } },
  })
  .respond({ statusCode: 201, body: '{"orderId": "o-1001"}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, Body

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="POST", path="/orders", body=Body.json({"sku": "42", "qty": 2}))
).respond(
    HttpResponse(status_code=201, body='{"orderId": "o-1001"}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42", "qty": 2 } }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-1001\"}" }
}'
```

<!-- /tabs -->

Un pedido con un campo extra coincide; un pedido de otro artículo no:

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"qty": 2, "sku": "42", "note": "gift"}'
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "7", "qty": 2}'
```

> [!IMPORTANT]
> Envía JSON con un tipo de contenido JSON, o sin ninguno. `curl -d` etiqueta su cuerpo como
> `application/x-www-form-urlencoded`, y un cuerpo etiquetado como formulario se lee como formulario, de modo que un
> matcher JSON no coincide con él.

En la API REST, un `body` que es un objeto JSON sin `type` también es un matcher JSON flexible:
`"body": { "sku": "42" }`. Un `body` que es una cadena, `"body": "{\"sku\": \"42\"}"`, es un
[matcher de texto](#coincidir-con-texto): compara caracteres, y `{"sku": "42"}` no coincide con `{"sku":"42"}`. En Java,
`withBody("...")` es texto y `withBody(json("..."))` es JSON.

### Estricto o flexible: `matchType`

| `matchType` | Objetos | Arrays |
| --- | --- | --- |
| `ONLY_MATCHING_FIELDS` (por defecto) | la petición puede tener campos que el matcher no nombra | cada elemento del array del matcher debe coincidir con un elemento del de la petición, en cualquier orden; el array de la petición puede tener más |
| `STRICT` | los mismos campos, ninguno más | los mismos elementos, en el mismo orden |

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "JSON",
      "json": { "sku": "42", "qty": 2, "lines": [{ "sku": "42" }] },
      "matchType": "STRICT"
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

### Marcadores para valores que no conoces

Un valor del JSON del matcher puede ser un marcador en lugar de un literal:

| Marcador | Coincide con |
| --- | --- |
| `${json-unit.ignore-element}` | cualquier valor, o ningún campo |
| `${json-unit.any-string}` | cualquier cadena |
| `${json-unit.any-number}` | cualquier número |
| `${json-unit.any-boolean}` | `true` o `false` |
| `${json-unit.regex}[A-Z]{3}` | una cadena que la expresión regular que le sigue acepta |

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "JSON",
      "json": {
        "sku": "42",
        "qty": "${json-unit.any-number}",
        "customerId": "${json-unit.any-string}",
        "giftWrap": "${json-unit.ignore-element}",
        "currency": "${json-unit.regex}[A-Z]{3}"
      }
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Un marcador `${json-unit.matches:name}` nombra una clase de matcher personalizada, que este servidor no puede cargar:
nunca coincide. Usa en su lugar un marcador de expresión regular o un [JSON Schema](#coincidir-con-un-json-schema).

### Números escritos de otra forma

Por defecto `12` y `12.0` son valores distintos. Con `"matchNumbersAsStrings": true` los números se comparan por valor,
de modo que `12`, `12.0` y `12.00` son iguales, lo que ayuda cuando el código bajo prueba serializa los números a su
manera:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42", "price": 12 }, "matchNumbersAsStrings": true }
  },
  "httpResponse": { "statusCode": 201 }
}
```

## Coincidir con un JSON Schema

Un matcher `JSON_SCHEMA` coincide con un cuerpo que el esquema acepta: úsalo para aceptar todos los pedidos válidos en
lugar de un pedido concreto. El esquema es un objeto JSON o una cadena que lo contiene.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": {
      "type": "JSON_SCHEMA",
      "jsonSchema": {
        "type": "object",
        "required": ["sku", "qty"],
        "properties": {
          "sku": { "type": "string", "pattern": "^[0-9]+$" },
          "qty": { "type": "integer", "minimum": 1 }
        }
      }
    }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-1002\"}" }
}'
```

Un pedido de cero artículos incumple el esquema:

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "9", "qty": 5}'
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "9", "qty": 0}'
```

## Coincidir con parte de un cuerpo JSON: JsonPath

Un matcher `JSON_PATH` coincide cuando su expresión selecciona algo en el cuerpo. Este coincide con pedidos que tienen
una línea de más de diez unidades, sea lo que sea que contengan además:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON_PATH", "jsonPath": "$.lines[?(@.qty > 10)]" }
  },
  "httpResponse": { "statusCode": 202, "body": "{\"status\": \"needs approval\"}" }
}
```

## Comparar una fecha del cuerpo

Un matcher `JSON_PATH` o `XPATH` con un campo `dateTime` compara lo que selecciona la expresión como fecha y hora, con
las comparaciones `before`, `after` y `equalToDateTime` y los campos opcionales de los
[valores de fecha y hora](../../../guide/request-matchers.md). Este coincide con pedidos cuyo `deliverBy` está en el futuro:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON_PATH", "jsonPath": "$.deliverBy", "dateTime": { "after": "now" } }
  },
  "httpResponse": { "statusCode": 201 }
}
```

- **JsonPath**: basta un valor seleccionado que se compare como se indica (`$.lines[*].deliverBy` puede seleccionar
  varios). Una cadena se lee como fecha y hora tal como está escrita, un número entero como segundos o milisegundos de
  época; cualquier otro valor no es una fecha y hora.
- **XPath**: la expresión debe seleccionar nodos, un elemento (`/order/deliverBy`) o un atributo
  (`/order/@deliverBy`), y el texto de uno de ellos debe compararse como se indica. Una expresión que devuelve una
  cadena o un número, como `string(/order/deliverBy)`, nunca coincide.

Un cuerpo sin el valor seleccionado, o cuyo valor no es una fecha y hora, no coincide, ni siquiera con `"not": true`
dentro de `dateTime`. Para que coincida todo cuerpo que no cumple la comparación, incluidos los cuerpos sin el valor,
pon `"not": true` en el propio matcher de cuerpo.

## Coincidir con texto

Un matcher `STRING` compara el cuerpo como texto, exactamente o, con `"subString": true`, como texto que el cuerpo
contiene. Un matcher `REGEX` coincide con un cuerpo al que coincide toda la expresión regular.

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "STRING", "string": "express", "subString": true }
  },
  "httpResponse": { "statusCode": 201 }
}
```

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "REGEX", "regex": "sku=4[0-9]&.*" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

`contentType` en un matcher `STRING`, como `"text/plain; charset=utf-16"`, indica en qué juego de caracteres se envía el
texto esperado. El juego de caracteres del propio `Content-Type` de la petición decide cómo se lee su cuerpo.

### Texto similar: `FUZZY`

Un matcher `FUZZY` coincide con un cuerpo suficientemente parecido al texto esperado, según una similitud de
Jaro-Winkler normalizada de `0.0` a `1.0`. `threshold` (por defecto `0.8`) es la similitud mínima que coincide: `1.0`
exige el mismo texto, `0.0` coincide con todo. `"ignoreCase": true` recorta y pasa a minúsculas ambos textos antes. El
resultado depende solo de los dos textos, así que es el mismo en cada ejecución.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/orders/o-1001/note",
    "body": { "type": "FUZZY", "fuzzy": "leave at the back door", "threshold": 0.8 }
  },
  "httpResponse": { "statusCode": 204 }
}'
```

Una errata sigue coincidiendo; otra instrucción no:

```bash status=204,404
curl -i -X POST http://localhost:1080/orders/o-1001/note -d 'leave at the back dor'
curl -i -X POST http://localhost:1080/orders/o-1001/note -d 'hand to a neighbour'
```

## Coincidir con un cuerpo XML

Un matcher `XML` compara el cuerpo como XML: el espacio en blanco entre elementos no importa. Dos marcadores representan
valores que no conoces: `${xmlunit.ignore}` para cualquier contenido y `${xmlunit.isNumber}` para un número.

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "XML",
      "xml": "<order><sku>42</sku><qty>${xmlunit.isNumber}</qty><note>${xmlunit.ignore}</note></order>"
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Un matcher `XPATH` coincide cuando su expresión selecciona algo, aquí un pedido de más de diez:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "XPATH", "xpath": "/order[qty > 10]" }
  },
  "httpResponse": { "statusCode": 202 }
}
```

Un matcher `XML_SCHEMA` coincide con un cuerpo que el XML Schema acepta:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "XML_SCHEMA",
      "xmlSchema": "<xs:schema xmlns:xs=\"http://www.w3.org/2001/XMLSchema\"><xs:element name=\"order\"><xs:complexType><xs:sequence><xs:element name=\"sku\" type=\"xs:string\"/><xs:element name=\"qty\" type=\"xs:positiveInteger\"/></xs:sequence></xs:complexType></xs:element></xs:schema>"
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

El cliente de Java puede leer el esquema de un recurso del classpath (`xmlSchemaFromResource(...)`) y envía su texto; los
demás clientes envían el texto ellos mismos.

## Coincidir con un formulario o una subida de archivo

Un matcher `PARAMETERS` lee un cuerpo `application/x-www-form-urlencoded` como campos y los compara igual que los
[parámetros de consulta](../../../guide/request-matchers.md): se permiten campos que no nombra, y los valores admiten las mismas
formas.

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "PARAMETERS", "parameters": { "sku": ["42"], "qty": ["[0-9]+"] } }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Un matcher `MULTIPART` lee un cuerpo `multipart/form-data`, como envían las subidas los navegadores, y compara las partes
por los valores de sus campos (`fields`), sus nombres de archivo (`filenames`) y sus tipos de contenido
(`partContentTypes`), cada uno un mapa del nombre del campo a una lista de valores, con expresiones regulares y `!`
incluidos. Se permiten partes que no nombra. Este acepta una foto PNG del artículo 42 con una leyenda que empieza por
`front`:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/inventory/42/photo",
    "body": {
      "type": "MULTIPART",
      "fields": { "caption": ["front.*"] },
      "filenames": { "photo": [".*\\.png"] },
      "partContentTypes": { "photo": ["image/png"] }
    }
  },
  "httpResponse": { "statusCode": 201 }
}'
```

```bash status=201,404
curl -i -X POST http://localhost:1080/inventory/42/photo -F 'caption=front view' -F 'photo=@/dev/null;filename=42.png;type=image/png'
curl -i -X POST http://localhost:1080/inventory/42/photo -F 'caption=front view' -F 'photo=@/dev/null;filename=42.jpg;type=image/jpeg'
```

## Coincidir con datos binarios o con el contenido de un archivo

Un matcher `BINARY` compara los bytes del cuerpo, dados en base64, con `base64Bytes`:

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/inventory/42/photo",
    "headers": { "Content-Type": ["image/png"] },
    "body": { "type": "BINARY", "base64Bytes": "iVBORw0KGgo=" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Un cuerpo `FILE` en un matcher, `{ "type": "FILE", "filePath": "/fixtures/order.json" }`, coincide con una petición cuyo
cuerpo es exactamente el contenido de ese archivo en el disco del servidor.

## Coincidir con una consulta GraphQL

Un matcher `GRAPHQL` lee un cuerpo GraphQL sobre HTTP (un objeto JSON con un `query`) y compara la consulta con los
espacios, los saltos de línea y los comentarios normalizados, de modo que `{ item(sku: "42") { inStock } }` coincide con
la misma consulta escrita en varias líneas.

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": {
      "type": "GRAPHQL",
      "query": "query Stock($sku: ID!) { item(sku: $sku) { inStock } }",
      "operationName": "Stock",
      "variablesSchema": "{\"type\": \"object\", \"required\": [\"sku\"]}"
    }
  },
  "httpResponse": { "body": "{\"data\": {\"item\": {\"inStock\": 3}}}" }
}
```

| Campo | Qué hace |
| --- | --- |
| `query` | La consulta esperada; obligatorio |
| `operationName` | El nombre de la operación, como texto o expresión regular (`Get.*`) |
| `variablesSchema` | Un JSON Schema que deben cumplir las `variables` de la petición |
| `selectionSetMatchType` | `NORMALISED_STRING` (por defecto): toda la consulta, normalizada. `AST_EXACT`: el mismo tipo de operación, nombre y conjunto de campos de nivel superior, sean cuales sean sus argumentos y subcampos. `AST_SUBSET`: los campos de nivel superior del matcher están entre los de la petición |
| `fields` | Los nombres de los campos de nivel superior para los modos `AST_`; se leen de `query` si faltan |
| `schema` | Un esquema GraphQL (SDL o resultado de introspección): el servidor construye la respuesta a partir de él ([Respuestas](../../../guide/response-actions.md)) |

Las suscripciones por WebSocket están en [Respuestas](../../../guide/response-actions.md); [GraphQL](../../../guide/graphql.md) trata la simulación de
GraphQL en conjunto.

## Combinar y negar matchers de cuerpo

`"not": true` en cualquier matcher de cuerpo coincide con los cuerpos con los que él no coincide. Este responde a pedidos
sin cupón:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "not": true, "type": "JSON_PATH", "jsonPath": "$.coupon" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Un matcher `ALL_OF` coincide cuando todos los matchers de `bodyAllOf` coinciden con el mismo cuerpo, cada uno con su
propio `not`:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "ALL_OF",
      "bodyAllOf": [
        { "type": "JSON_SCHEMA", "jsonSchema": "{\"type\": \"object\", \"required\": [\"sku\"]}" },
        { "type": "JSON_PATH", "jsonPath": "$.shipping[?(@ == 'express')]" }
      ]
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Para que una petición coincida cuando encaje cualquiera de varios cuerpos, combina matchers de petición completos con
[`anyOf`](../../../guide/request-matchers.md).

## Cómo lee el servidor un cuerpo

**Juego de caracteres.** Un cuerpo con un `Content-Type` que nombra un `charset` se lee en ese juego de caracteres. Un
cuerpo sin `Content-Type` se guarda exactamente como se envió, de modo que se reenvía y se proxya byte a byte. Si sus
bytes son UTF-8 válido, se lee como texto y todos los matchers de texto funcionan con él. Si no, es binario: un matcher
`BINARY` compara sus bytes, los matchers de texto lo ven decodificado como UTF-8, y la petición registrada, el panel, las
[plantillas de respuesta](../../../guide/response-templates.md), los callbacks y las reglas WASM lo muestran en base64. Para que un
cuerpo así se lea como texto en otro juego de caracteres, envía un `Content-Type` con un `charset`, como
`text/plain; charset=ISO-8859-1`.

**Compresión.** Un cuerpo enviado con `Content-Encoding` `gzip`, `x-gzip`, `deflate`, `x-deflate`, `snappy` o `zstd` se
descomprime antes de compararlo, sobre HTTP/1.1, HTTP/2 y HTTP/3, y a través del proxy HTTPS (CONNECT) y SOCKS del
servidor, de modo que los matchers de cuerpo ven lo que se comprimió. Un matcher `BINARY` coincide con los bytes
comprimidos o con los descomprimidos. `snappy` admite tanto el formato de bloque en bruto como el formato con tramas, de
modo que el servidor puede sustituir a un receptor remote-write de Prometheus:

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/api/v1/write",
    "headers": { "Content-Encoding": ["snappy"] }
  },
  "httpResponse": { "statusCode": 204 }
}
```

Un cuerpo con una lista de codificaciones (`gzip, br`), o con una codificación que el servidor no descomprime, como
`br`, se compara, se registra y se reenvía tal como se envió. Cuando una petición comprimida se reenvía sin cambios, el
destino recibe los bytes que envió el cliente; cuando una sobrescritura, una plantilla o un callback cambian el cuerpo,
el servidor comprime el cuerpo nuevo con el mismo `Content-Encoding` (con varias cabeceras `Content-Encoding`, la
primera). El tamaño descomprimido está limitado por `maxRequestBodySize` ([Configuración](configuration.md)): un cuerpo
mayor recibe `413`, salvo un cuerpo remote-write `snappy` que declara un tamaño mayor, cuya conexión o flujo se cierra
sin respuesta. Una petición reenviada lleva el `Accept-Encoding` del cliente, menos las codificaciones que el servidor no
puede descomprimir, de modo que siempre puede leer la respuesta.

## Referencia

Todo matcher de cuerpo tiene un `type` y puede llevar `"not": true`.

| `type` | Campos | Coincide con |
| --- | --- | --- |
| `JSON` | `json`, `matchType`, `matchNumbersAsStrings` | el cuerpo como JSON ([arriba](#coincidir-con-un-cuerpo-json)) |
| `JSON_SCHEMA` | `jsonSchema` | un cuerpo que el esquema acepta |
| `JSON_PATH` | `jsonPath`, `dateTime` | un cuerpo en el que la expresión selecciona algo |
| `STRING` | `string`, `subString`, `contentType` | el texto, o un texto que contiene |
| `REGEX` | `regex` | un texto al que coincide la expresión regular |
| `FUZZY` | `fuzzy`, `threshold`, `ignoreCase` | un texto similar |
| `XML` | `xml` | el cuerpo como XML, con marcadores |
| `XML_SCHEMA` | `xmlSchema` | un cuerpo que el esquema acepta |
| `XPATH` | `xpath`, `namespacePrefixes`, `dateTime` | un cuerpo en el que la expresión selecciona algo |
| `PARAMETERS` | `parameters` | campos de formulario |
| `MULTIPART` | `fields`, `filenames`, `partContentTypes` | partes de un cuerpo `multipart/form-data` |
| `BINARY` | `base64Bytes` | los bytes |
| `FILE` | `filePath` | el contenido de un archivo del servidor |
| `GRAPHQL` | `query`, `operationName`, `variablesSchema`, `selectionSetMatchType`, `fields`, `schema` | una consulta GraphQL |
| `ALL_OF` | `bodyAllOf` | todos los matchers listados |

En Java son `json(...)`, `jsonSchema(...)`, `jsonPath(...)`, `exact(...)` y `subString(...)`, `regex(...)`, `xml(...)`,
`xmlSchema(...)`, `xpath(...)`, `params(...)`, `binary(...)`; en Python `Body.json`, `Body.json_schema`,
`Body.json_path`, `Body.string`, `Body.regex`, `Body.xml`, `Body.xml_schema`, `Body.xpath`, `Body.parameters`,
`Body.multipart`, `Body.graphql`, `Body.all_of`. Todos los clientes pueden enviar cualquiera de ellos como el JSON de
arriba.
