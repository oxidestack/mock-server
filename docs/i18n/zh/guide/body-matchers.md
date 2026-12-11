# 匹配请求体

<!-- languages:begin -->
[English](../../../guide/body-matchers.md) · [Русский](../../ru/guide/body-matchers.md) · **中文** · [Español](../../es/guide/body-matchers.md)
<!-- languages:end -->
<!-- translation of docs/guide/body-matchers.md: 33632491d9ff -->

请求匹配器的 `body` 用来检验请求携带的内容：文本、JSON、XML、表单、文件上传、二进制数据或 GraphQL 查询。本页依次介绍每种请求体匹配器，然后说明服务器在匹配之前如何读取请求体。
匹配器的其他字段见[请求匹配器](../../../guide/request-matchers.md)。

示例模拟一个订单服务：被测代码用 `POST /orders` 和 JSON 请求体 `{"sku": "42", "qty": 2}` 为商品 42 下单。

## 匹配 JSON 请求体

JSON 请求体匹配器把请求体当作 JSON 而不是文本来比较：空白和字段顺序都无关紧要。默认情况下它是宽松的（`ONLY_MATCHING_FIELDS`）：请求可以带有匹配器没有列出的字段。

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

多一个字段的订单可以匹配；另一个商品的订单则不能：

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"qty": 2, "sku": "42", "note": "gift"}'
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "7", "qty": 2}'
```

> [!IMPORTANT]
> 发送 JSON 时请使用 JSON 内容类型，或者不指定内容类型。`curl -d` 会把请求体标记为 `application/x-www-form-urlencoded`，而被标记为表单的请求体会按表单读取，
> 因此 JSON 匹配器无法匹配它。

在 REST API 中，没有 `type` 的 JSON 对象形式的 `body` 同样是宽松的 JSON 匹配器：`"body": { "sku": "42" }`。字符串形式的 `body`，即
`"body": "{\"sku\": \"42\"}"`，是[文本匹配器](#匹配文本)：它逐字符比较，`{"sku": "42"}` 与 `{"sku":"42"}` 不匹配。在 Java 中，`withBody("...")` 是文本，
`withBody(json("..."))` 是 JSON。

### 严格还是宽松：`matchType`

| `matchType` | 对象 | 数组 |
| --- | --- | --- |
| `ONLY_MATCHING_FIELDS`（默认） | 请求可以带有匹配器未列出的字段 | 匹配器数组的每个元素都必须匹配请求数组中的某个元素，顺序不限；请求的数组可以有更多元素 |
| `STRICT` | 字段完全相同，不多不少 | 元素相同，顺序也相同 |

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

### 未知值的占位符

匹配器 JSON 中的值可以用占位符代替字面量：

| 占位符 | 匹配 |
| --- | --- |
| `${json-unit.ignore-element}` | 任意值，或根本没有该字段 |
| `${json-unit.any-string}` | 任意字符串 |
| `${json-unit.any-number}` | 任意数字 |
| `${json-unit.any-boolean}` | `true` 或 `false` |
| `${json-unit.regex}[A-Z]{3}` | 其后的正则表达式所匹配的字符串 |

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

`${json-unit.matches:name}` 占位符指定一个自定义匹配器类，本服务器无法加载它：它永远不会匹配。请改用正则表达式占位符或 [JSON Schema](#匹配-json-schema)。

### 写法不同的数字

默认情况下 `12` 和 `12.0` 是不同的值。设置 `"matchNumbersAsStrings": true` 后，数字按数值比较，`12`、`12.0` 和 `12.00` 相等，这在被测代码以自己的方式序列化数字时很有用：

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42", "price": 12 }, "matchNumbersAsStrings": true }
  },
  "httpResponse": { "statusCode": 201 }
}
```

## 匹配 JSON Schema

`JSON_SCHEMA` 匹配器匹配模式所接受的请求体：用它接受每一个有效订单，而不是某一个特定订单。模式是一个 JSON 对象，或是包含该对象的字符串。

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

不含任何商品的订单违反模式：

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "9", "qty": 5}'
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "9", "qty": 0}'
```

## 匹配 JSON 请求体的一部分：JsonPath

当表达式在请求体中选中了某些内容时，`JSON_PATH` 匹配器就匹配。下面这个匹配含有数量超过十件的订单行的订单，不管订单里还有什么：

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON_PATH", "jsonPath": "$.lines[?(@.qty > 10)]" }
  },
  "httpResponse": { "statusCode": 202, "body": "{\"status\": \"needs approval\"}" }
}
```

## 比较请求体中的日期

带有 `dateTime` 字段的 `JSON_PATH` 或 `XPATH` 匹配器，把表达式选中的内容当作日期时间来比较，支持 `before`、`after` 和 `equalToDateTime` 比较以及
[日期时间值](../../../guide/request-matchers.md)的可选字段。下面这个匹配 `deliverBy` 在未来的订单：

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON_PATH", "jsonPath": "$.deliverBy", "dateTime": { "after": "now" } }
  },
  "httpResponse": { "statusCode": 201 }
}
```

- **JsonPath**：只要有一个选中的值按给定方式比较成立就够了（`$.lines[*].deliverBy` 可能选中多个）。字符串按其原样读作日期时间，整数读作纪元秒或毫秒；其他任何值都不是日期时间。
- **XPath**：表达式必须选中节点，即元素（`/order/deliverBy`）或属性（`/order/@deliverBy`），且其中一个节点的文本必须按给定方式比较成立。返回字符串或数字的表达式，例如
  `string(/order/deliverBy)`，永远不会匹配。

没有所选值、或所选值不是日期时间的请求体不会匹配，即使在 `dateTime` 内部写了 `"not": true` 也一样。要匹配所有不满足该比较的请求体，包括没有该值的请求体，请把 `"not": true` 写在请求体匹配器本身上。

## 匹配文本

`STRING` 匹配器把请求体当作文本来比较：完全一致，或者在设置 `"subString": true` 时，比较请求体是否包含该文本。`REGEX` 匹配器匹配被整个正则表达式匹配的请求体。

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

`STRING` 匹配器上的 `contentType`，例如 `"text/plain; charset=utf-16"`，说明期望的文本以哪种字符集发送。请求体如何读取，则由请求自己的 `Content-Type` 字符集决定。

### 相似文本：`FUZZY`

`FUZZY` 匹配器匹配与期望文本足够相似的请求体，使用从 `0.0` 到 `1.0` 的归一化 Jaro-Winkler 相似度。`threshold`（默认 `0.8`）是匹配所需的最低相似度：`1.0` 要求文本相同，
`0.0` 匹配任何内容。`"ignoreCase": true` 会先对两段文本去除首尾空白并转为小写。结果只取决于这两段文本，所以每次运行都相同。

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/orders/o-1001/note",
    "body": { "type": "FUZZY", "fuzzy": "leave at the back door", "threshold": 0.8 }
  },
  "httpResponse": { "statusCode": 204 }
}'
```

打错字仍然匹配；另一条指示则不匹配：

```bash status=204,404
curl -i -X POST http://localhost:1080/orders/o-1001/note -d 'leave at the back dor'
curl -i -X POST http://localhost:1080/orders/o-1001/note -d 'hand to a neighbour'
```

## 匹配 XML 请求体

`XML` 匹配器把请求体当作 XML 来比较：元素之间的空白无关紧要。两个占位符代表未知值：`${xmlunit.ignore}` 代表任意内容，`${xmlunit.isNumber}` 代表数字。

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

当表达式选中了某些内容时，`XPATH` 匹配器就匹配，这里是数量超过十的订单：

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "XPATH", "xpath": "/order[qty > 10]" }
  },
  "httpResponse": { "statusCode": 202 }
}
```

`XML_SCHEMA` 匹配器匹配 XML Schema 所接受的请求体：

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

Java 客户端可以从类路径资源读取模式（`xmlSchemaFromResource(...)`）并发送其文本；其他客户端需要自己发送文本。

## 匹配表单或文件上传

`PARAMETERS` 匹配器把 `application/x-www-form-urlencoded` 请求体读作字段，匹配方式与[查询参数](../../../guide/request-matchers.md)相同：允许出现它没有列出的字段，值的形式也相同。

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

`MULTIPART` 匹配器读取 `multipart/form-data` 请求体（浏览器就是这样发送上传的），并按各部分的字段值（`fields`）、文件名（`filenames`）和内容类型（`partContentTypes`）进行匹配；
每一项都是从字段名到值列表的映射，值可以是正则表达式，也可以带 `!`。允许出现它没有列出的部分。下面这个接受商品 42 的 PNG 照片，且说明文字以 `front` 开头：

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

## 匹配二进制数据或文件内容

`BINARY` 匹配器比较请求体的字节，字节以 base64 形式放在 `base64Bytes` 中：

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

匹配器中的 `FILE` 请求体，`{ "type": "FILE", "filePath": "/fixtures/order.json" }`，匹配请求体与服务器磁盘上该文件的内容完全一致的请求。

## 匹配 GraphQL 查询

`GRAPHQL` 匹配器读取 GraphQL-over-HTTP 请求体（带有 `query` 的 JSON 对象），并在规范化空白、换行和注释之后比较查询，因此 `{ item(sku: "42") { inStock } }` 可以匹配分成多行书写的同一个查询。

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

| 字段 | 作用 |
| --- | --- |
| `query` | 期望的查询；必填 |
| `operationName` | 操作名称，可以是文本或正则表达式（`Get.*`） |
| `variablesSchema` | 请求的 `variables` 必须满足的 JSON Schema |
| `selectionSetMatchType` | `NORMALISED_STRING`（默认）：整个查询，经过规范化。`AST_EXACT`：操作类型、名称和顶层字段集合相同，不论它们的参数和子字段如何。`AST_SUBSET`：匹配器的顶层字段包含在请求的顶层字段之中 |
| `fields` | `AST_` 模式使用的顶层字段名；缺省时从 `query` 读取 |
| `schema` | GraphQL 模式（SDL 或内省结果）：服务器据此构建响应（[响应](../../../guide/response-actions.md)） |

基于 WebSocket 的订阅见[响应](../../../guide/response-actions.md)；[GraphQL](../../../guide/graphql.md) 整体介绍 GraphQL 模拟。

## 组合与取反请求体匹配器

任何请求体匹配器上的 `"not": true` 会匹配它不匹配的请求体。下面这个响应没有优惠券的订单：

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "not": true, "type": "JSON_PATH", "jsonPath": "$.coupon" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

当 `bodyAllOf` 中的每个匹配器都匹配同一个请求体时，`ALL_OF` 匹配器就匹配，每个匹配器各有自己的 `not`：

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

若要在几种请求体中任意一种符合时匹配请求，请用 [`anyOf`](../../../guide/request-matchers.md) 组合整个请求匹配器。

## 服务器如何读取请求体

**字符集。** 带有指明 `charset` 的 `Content-Type` 的请求体，按该字符集读取。没有 `Content-Type` 的请求体按发送时的原样保存，因此会逐字节转发和代理。如果其字节是有效的 UTF-8，
就读作文本，所有文本匹配器都可以作用于它。否则它是二进制：`BINARY` 匹配器比较其字节，文本匹配器看到的是按 UTF-8 解码后的内容，而记录的请求、仪表盘、[响应模板](../../../guide/response-templates.md)、
回调和 WASM 规则则以 base64 显示它。若要让这样的请求体按另一种字符集读作文本，请发送带 `charset` 的 `Content-Type`，例如 `text/plain; charset=ISO-8859-1`。

**压缩。** 以 `Content-Encoding` 为 `gzip`、`x-gzip`、`deflate`、`x-deflate`、`snappy` 或 `zstd` 发送的请求体，会在匹配之前解压，适用于 HTTP/1.1、HTTP/2 和 HTTP/3，
也适用于通过服务器的 HTTPS（CONNECT）和 SOCKS 代理的请求，因此请求体匹配器看到的是压缩前的内容。`BINARY` 匹配器既可以匹配压缩后的字节，也可以匹配解压后的字节。`snappy` 同时接受原始块格式和带帧格式，
所以服务器可以充当 Prometheus remote-write 的接收端：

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

带有编码列表（`gzip, br`）的请求体，或带有服务器不解压的编码（如 `br`）的请求体，按发送时的原样匹配、记录和转发。压缩的请求被原样转发时，目标收到的是客户端发送的字节；
当覆盖、模板或回调修改了请求体时，服务器会用相同的 `Content-Encoding` 压缩新的请求体（有多个 `Content-Encoding` 头时，取第一个）。解压后的大小受 `maxRequestBodySize` 限制
（[配置](configuration.md)）：更大的请求体得到 `413`，但声明了更大尺寸的 `snappy` remote-write 请求体除外，它的连接或流会被直接关闭而不作应答。转发的请求带有客户端的
`Accept-Encoding`，但去掉了服务器无法解压的编码，因此总能读取响应。

## 参考

每个请求体匹配器都有 `type`，并且可以带 `"not": true`。

| `type` | 字段 | 匹配 |
| --- | --- | --- |
| `JSON` | `json`、`matchType`、`matchNumbersAsStrings` | 作为 JSON 的请求体（[见上](#匹配-json-请求体)） |
| `JSON_SCHEMA` | `jsonSchema` | 模式所接受的请求体 |
| `JSON_PATH` | `jsonPath`、`dateTime` | 表达式在其中选中了内容的请求体 |
| `STRING` | `string`、`subString`、`contentType` | 该文本，或其包含的文本 |
| `REGEX` | `regex` | 被正则表达式匹配的文本 |
| `FUZZY` | `fuzzy`、`threshold`、`ignoreCase` | 相似的文本 |
| `XML` | `xml` | 作为 XML 的请求体，支持占位符 |
| `XML_SCHEMA` | `xmlSchema` | 模式所接受的请求体 |
| `XPATH` | `xpath`、`namespacePrefixes`、`dateTime` | 表达式在其中选中了内容的请求体 |
| `PARAMETERS` | `parameters` | 表单字段 |
| `MULTIPART` | `fields`、`filenames`、`partContentTypes` | `multipart/form-data` 请求体的各部分 |
| `BINARY` | `base64Bytes` | 字节 |
| `FILE` | `filePath` | 服务器上某个文件的内容 |
| `GRAPHQL` | `query`、`operationName`、`variablesSchema`、`selectionSetMatchType`、`fields`、`schema` | GraphQL 查询 |
| `ALL_OF` | `bodyAllOf` | 所列的每个匹配器 |

在 Java 中它们是 `json(...)`、`jsonSchema(...)`、`jsonPath(...)`、`exact(...)` 和 `subString(...)`、`regex(...)`、`xml(...)`、`xmlSchema(...)`、`xpath(...)`、`params(...)`、`binary(...)`；
在 Python 中是 `Body.json`、`Body.json_schema`、`Body.json_path`、`Body.string`、`Body.regex`、`Body.xml`、`Body.xml_schema`、`Body.xpath`、`Body.parameters`、`Body.multipart`、
`Body.graphql`、`Body.all_of`。每个客户端都可以把其中任何一个以上面的 JSON 发送出去。
