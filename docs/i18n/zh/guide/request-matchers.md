# 请求 matcher

<!-- languages:begin -->
[English](../../../guide/request-matchers.md) · [Русский](../../ru/guide/request-matchers.md) · **中文** · [Español](../../es/guide/request-matchers.md)
<!-- languages:end -->
<!-- translation of docs/guide/request-matchers.md: 18be2cff7776 -->

请求 matcher，即期望的 `httpRequest`，决定期望回答哪些请求。本页涵盖除正文之外的所有内容：方法和路径、路径参数和查询参数、标头和 cookie、连接和调用方、组合
matcher 的方式，以及 OpenAPI 操作。正文有单独的一页，[匹配请求正文](body-matchers.md)。

matcher 的每个字段都必须匹配，请求才算匹配；省略的字段匹配任何内容。同一个 matcher 也用来选择要[验证](../../../guide/verification.md)、[获取](debugging.md)和[清除](clearing-and-resetting.md)的请求。

示例模拟的是[快速入门](../../../guide/getting-started.md)中的库存服务：`GET /inventory/{sku}` 返回某商品的库存水平，也可以限定为某一个仓库（`?warehouse=LON`）。

## 匹配带参数的路径

把路径中可变的部分写成 `{name}`，并在 `pathParameters` 下给出它可以取的值。下面的 matcher 回答伦敦仓库中任意数字商品编号的库存请求：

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

伦敦的数字商品匹配；字母代码或没有仓库则不匹配：

```bash status=200,404,404
curl -i "http://localhost:1080/inventory/42?warehouse=LON"
curl -i "http://localhost:1080/inventory/abc?warehouse=LON"
curl -i http://localhost:1080/inventory/42
```

只有 `pathParameters` 指明了某个 `{name}` 段，它才是参数。没有 `pathParameters` 时，`{` 和 `}` 是路径的一部分，按文本和正则表达式比较，
因此 `/inventory/{sku}` 此时只匹配字面路径 `/inventory/{sku}`，而 `/v{2}` 匹配 `/vv`。若要匹配包含多个值的单个段，例如 `/reports/2026-01-15`，
请给整个段一个带正则表达式的参数（`"date": ["[0-9]+-[0-9]+-[0-9]+"]`）。

## 值如何比较

凡是 matcher 中含有值的地方（方法、路径、参数、标头或 cookie，其名称或值），该值都可以写成以下形式：

| 形式 | 示例 | 匹配 |
| --- | --- | --- |
| 文本 | `"LON"` | 恰好该文本 |
| 正则表达式 | `"[A-Z]{3}"` | 整个表达式所匹配的文本；文本形式也会尝试，所以普通文本无需转义 |
| 否定，以 `!` 开头 | `"!LON"` | 其余部分不匹配的任何值 |
| 可选名称，以 `?` 开头 | `"?page"` | 可以不存在、但存在时必须匹配的键（查询参数、标头、cookie） |
| JSON Schema | `{ "schema": { "type": "integer" } }` | schema 接受的值（仅限值，不含名称） |
| 日期时间 | `{ "after": "now -1 hours" }` | 被读作日期时间并按所给方式比较的值（[见下文](#比较日期和时间)） |

方法和路径接受相同的形式。下面的 matcher 匹配 `/inventory/` 之外任何路径上除 `GET` 以外的所有方法：

```json expectation
{
  "httpRequest": { "method": "!GET", "path": "!/inventory/.*" },
  "httpResponse": { "statusCode": 405 }
}
```

方法上的正则表达式 `"P(UT|ATCH)"` 匹配 `PUT` 和 `PATCH`。若要否定整个 matcher 而不是一个字段，请在 matcher 上设置 `"not": true`：
`{ "not": true, "path": "/inventory/.*" }` 匹配 `/inventory/` 之外的每个请求。

## 匹配查询参数

`queryStringParameters` 把名称映射到它可能出现的值。名称和值接受上面的所有形式：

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

这里 `warehouse` 必须是三个大写字母，而 `page` 若存在，必须是正整数。matcher 未提及的参数是允许的：`?warehouse=LON&sort=sku` 匹配。

### 一个值还是每个值：`keyMatchStyle`

同一个参数可以出现多次（`?warehouse=LON&warehouse=PAR`）。默认的 `SUB_SET` 下，只要键的至少一个值匹配，该键就匹配。
使用 `"keyMatchStyle": "MATCHING_KEY"` 时，键的每个值都必须匹配：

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

`?warehouse=LON&warehouse=PAR` 匹配它；`?warehouse=LON&warehouse=42` 不匹配。`keyMatchStyle` 针对的是 matcher 所指名的键的值，两种风格都是如此：
未指名的参数仍然允许。它在 `headers` 和 `pathParameters` 中的作用相同。在 Java 中，包装参数：
`new Parameters(param(...)).withKeyMatchStyle(KeyMatchStyle.MATCHING_KEY)`；在 Python 中，使用 `query_string_parameters_key_match_style="MATCHING_KEY"`。

## 匹配标头

`headers` 的工作方式与 `queryStringParameters` 相同，标头名称的比较不区分大小写：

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

名称可以用正则表达式表示：值为空的 `X-Trace.*` 匹配任何带有名称以 `X-Trace` 开头的标头的请求。标头 matcher 还可以采用的一些形态：

| matcher | 匹配的请求 |
| --- | --- |
| `"!Authorization": [".*"]` | 没有 `Authorization` 标头：对未认证调用的默认 `401` |
| `"X-Api-Version": ["!1"]` | 带有不是 `1` 的 `X-Api-Version`（没有该标头的请求不匹配） |
| `"X-Api-Key\|Authorization": [".*"]` | 带有其中任一标头，或两者都有 |
| `"Accept": ["accept:application/json"]` | 其 `Accept` 标头[接受 JSON](#内容协商accept) |

### 内容协商：`Accept`

写作 `accept:<media type>` 的标头值，在请求的 `Accept` 标头认为该媒体类型可接受时匹配，就像真实服务协商内容那样：带 `q` 权重（`q=0` 拒绝某类型），
以及 `type/*` 和 `*/*` 通配符。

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

`Accept: */*` 和 `Accept: application/json;q=0.9, text/html` 匹配；`Accept: text/html` 和 `Accept: application/json;q=0` 不匹配：

```bash status=200,404,404
curl -i -H 'Accept: */*' http://localhost:1080/inventory/42
curl -i -H 'Accept: text/html' http://localhost:1080/inventory/42
curl -i -H 'Accept: application/json;q=0' http://localhost:1080/inventory/42
```

没有 `accept:` 前缀的值与其他标头值一样比较。

## 匹配 cookie

`cookies` 把每个 cookie 名称映射到一个值，可以是上面任一形式。这里购物篮需要一个由八位十六进制数字组成的会话 cookie；`ab` cookie 可以不存在，但一旦发送就必须是 `blue`：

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

## 比较日期和时间

路径参数、查询参数、标头、cookie 或表单字段的值，可以按日期时间而不是文本来比较：用一个带有 `before`、`after` 或 `equalToDateTime` 之一的对象代替该值。
下面的 matcher 匹配 `If-Modified-Since` 在过去、且以 `dd/MM/yyyy` 书写的 `from` 参数晚于 2026 年 1 月 1 日的请求：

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

期望值可以是以下之一：

- `now`，或带偏移的 `now`：`now -1 hours`、`now +3 days`、`now +1 months 2 days`，或 ISO-8601 时间段，如 `now PT30M`。`now` 在每个请求时读取服务器的时钟，
  因此测试冻结或推进[时钟](clock-control.md)时它会随之变化；
- ISO-8601（`2026-10-21T15:00:00Z`、`2026-10-21T16:00:00+01:00`、`2026-10-21`）、RFC 1123（`Wed, 21 Oct 2026 15:00:00 GMT`）形式的日期时间，或纪元秒数或毫秒数。

除非 `actualFormat` 指明了形式，请求的值可以写成以上任何一种。可选字段：

| 字段 | 作用 | 示例 |
| --- | --- | --- |
| `actualFormat` | 请求如何书写该值：如 `dd/MM/yyyy` 的模式，或 `iso`、`rfc1123`、`epochSeconds`、`epochMillis`。不可能的日期（2 月 30 日）永不匹配 | `"dd/MM/yyyy"` |
| `truncateExpected` | 把期望值向下取整：`startOfMinute`、`startOfHour`、`startOfDay`、`first day of month`、`last day of month`、`first day of next month`、`first day of year`、`last day of year`、`first day of next year` | `"startOfDay"` |
| `truncateActual` | 把请求的值向下取整，名称相同 | `"startOfDay"` |
| `applyTruncationLast` | `true` 表示在加上偏移之后再对 `now` 取整，而不是之前 | `true` |
| `zone` | 用于不带偏移的值、取整，以及日、月、年偏移的时区 | `"Europe/London"`（默认 UTC） |
| `not` | `true` 反转比较 | `true` |

无法读作日期时间的请求值永不匹配，即使带有 `not` 也是如此。服务器无法读取的期望值、格式、取整或时区，会在创建期望时被拒绝，并给出指明它的消息。
普通字符串值绝不是日期时间 matcher：`"before:2026-01-01"` 就是文本。JSON 或 XML 正文中的日期用 [JsonPath 或 XPath 正文 matcher](body-matchers.md) 比较。

## 连接和调用方

### 协议和 TLS

`protocol` 匹配请求到达所用的协议：`HTTP_1_1`、`HTTP_2` 或 `HTTP_3`。服务器从连接中读取它（HTTP/2 和 HTTP/3 通过 ALPN），而不是从标头。
通过 TLS 到达的请求 `secure` 为 `true`，否则为 `false`。

```json expectation
{
  "httpRequest": { "path": "/inventory/42", "protocol": "HTTP_2", "secure": true },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

### 客户端地址

`clientIp` 匹配请求来自的地址：一个地址（`127.0.0.1`），或一个 CIDR 范围（`10.0.0.0/8`、`2001:db8::/32`），IPv4 或 IPv6 均可，开头加 `!` 表示任何其他地址。
主机名或不是地址的值会在创建期望时被拒绝。

```json expectation
{
  "httpRequest": { "path": "/inventory/42", "clientIp": "10.0.0.0/8" },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

该地址是连接的 TCP 对端。在代理、负载均衡器或 ingress 之后，它就是代理的地址：要匹配原始客户端，请改为匹配它的 `X-Forwarded-For` 标头。以 PROXY 协议头开头的连接
（在 `transparentProxyEnabled` 开启时服务器会读取它，[配置](configuration.md)）具有该头所指明的地址，而任何客户端都可以发送这样的头，
所以请把 `clientIp` 当作路由测试流量的手段，而不是访问控制。IPv6 套接字上的 IPv4 客户端（`::ffff:10.1.2.3`）匹配 IPv4 范围。地址未知的请求永不匹配，
即使是否定的范围也不匹配；HTTP/3 请求暂时不携带地址。连接 `localhost` 的同一台机器上的客户端，可能以 `::1` 而不是 `127.0.0.1` 到达。

### 调用方的令牌：JWT claim

`jwt` 匹配请求标头中 JSON Web Token 的 claim，默认是 `Authorization` 标头中 `Bearer ` 之后的部分。每个 claim 是文本或正则表达式；`issuer`、`audience` 和 `algorithm`
匹配 `iss` 和 `aud` claim 以及令牌的 `alg`。`header` 和 `scheme` 从另一个标头或另一个前缀之后读取令牌。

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
> 不检查令牌的签名：这是按 claim 路由测试流量，不是认证。

没有该标头，或令牌无法读取的请求不匹配，也不会产生错误。令牌不带的 claim 不匹配，除非是否定的 claim（`"role": "!admin"`），它会匹配不带该 claim 的令牌。

### 在正文到达之前应答

matcher 上的 `"respondBeforeBody": true` 会在请求标头一匹配上就发送响应，在服务器读取正文之前，就像拒绝上传的服务器那样。matcher 不得测试正文，且动作必须是响应或错误。
服务器在响应后关闭连接（响应带有 `Connection: close`，除非设置了 `keepAliveOverride` 或 `suppressConnectionHeader`，[响应](response-actions.md#调整连接行为)），
并读取并丢弃正文的剩余部分，最长 5 秒，所以在读取之前就发送完整正文的客户端仍能得到回答。这适用于 HTTP/1.1；在 HTTP/2 上，请求按常规匹配。

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/42/photo", "respondBeforeBody": true },
  "httpResponse": { "statusCode": 413, "body": "photo too large" }
}
```

## 组合 matcher

### 几个中的任意一个：`anyOf`

包含 `anyOf`（一个 matcher 列表）的 `httpRequest`，匹配其中任何一个所匹配的请求。它们按顺序尝试，每一个都可以是任何 matcher：字段、OpenAPI 操作、`if`，或另一个 `anyOf`。
旁边加上 `"not": true` 时，它匹配其中没有任何一个匹配的请求。下面的 matcher 回答库存端点的旧路径和新路径：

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

当请求不匹配任何条目时，服务器对不匹配的解释会指出最接近的条目（`anyOf.closestBranch`，从 0 计数）及其差异（[排查匹配问题](../../../guide/troubleshooting-matching.md)）。

### If、then、else

包含 `if`、`then` 和可选的 `else` 的 `httpRequest`，匹配同时匹配 `if` 和 `then` 的请求，或者不匹配 `if` 但匹配 `else` 的请求。没有 `else` 时，不匹配 `if` 的请求就算匹配。
每个分支都可以是任何 matcher。下面的 matcher 匹配发往预留路径的 `POST`，以及发往库存路径的任何其他方法的请求：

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

## 匹配 OpenAPI 规范的操作

matcher 可以包含 OpenAPI 3 规范而不是字段：`specUrlOrPayload` 给出规范，另可用 `operationId` 匹配其中一个操作（不给则匹配每个操作）。
当请求符合规范所描述的操作的方法、路径、参数和正文时，它就匹配。规范可以是以下任一种：

- 服务器获取的 `http://` 或 `https://` URL；
- 服务器磁盘上文件的 `file:` URL；
- 在服务器的类路径根目录中查找的路径（`mockServer.classPath` 设置，然后是文件系统）；
- 规范本身，作为 JSON 对象或 YAML 或 JSON 字符串。

下面这个以内联 YAML 包含库存服务的规范，并匹配它的 `getStock` 操作（重置会移除本页之前的期望）：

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

`GET /inventory/42` 符合该操作；`GET /inventory/abc` 违反了 `sku` 的模式，而 `POST` 是另一个操作：

```bash status=200,404,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/abc
curl -i -X POST http://localhost:1080/inventory/42
```

服务器把操作转换成本页所述那种请求 matcher，因此按这种 matcher 验证、获取和清除与其他情况相同，[仪表盘](dashboard.md)也会显示它们。
若要一次为规范的每个操作创建带示例响应的期望，请参阅 [OpenAPI 和 WSDL](openapi.md)。

## 参考

请求 matcher 除正文之外的字段：

| 字段 | 匹配 | 值的形式 |
| --- | --- | --- |
| `method` | 方法 | 文本、正则、`!` |
| `path` | 路径，不含查询 | 文本、正则、`!` |
| `pathParameters` | `path` 中的 `{name}` 段 | 名称到值列表；`keyMatchStyle` |
| `queryStringParameters` | 查询参数 | 名称到值列表；`?name`、`!name`；`keyMatchStyle` |
| `headers` | 标头，名称不区分大小写 | 同查询参数；`accept:` 值 |
| `cookies` | cookie | 名称到一个值；`?name`、`!name` |
| `body` | 正文 | [匹配请求正文](body-matchers.md) |
| `secure` | 是否 TLS | `true`、`false` |
| `protocol` | 协议 | `HTTP_1_1`、`HTTP_2`、`HTTP_3` |
| `clientIp` | 客户端地址 | 地址或 CIDR 范围、`!` |
| `jwt` | bearer 令牌的 claim | `claims`、`issuer`、`audience`、`algorithm`、`header`、`scheme` |
| `keepAlive` | 客户端是否要求保持连接打开 | `true`、`false` |
| `respondBeforeBody` | （不是测试）在读取正文之前应答 | `true` |
| `not` | 反转整个 matcher | `true` |
| `anyOf`；`if`、`then`、`else` | 组合 | matcher 的列表和对象 |
| `specUrlOrPayload`、`operationId` | OpenAPI 操作 | 一份规范和一个操作 id |

除 `secure`、`protocol`、`clientIp`、`keepAlive` 和各种组合之外，每个字段的值都接受[上面的形式](#值如何比较)：文本、正则表达式、`!`，
对于参数、标头和 cookie 的值，还有 JSON Schema 和日期时间对象。
