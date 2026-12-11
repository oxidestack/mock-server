# 响应

<!-- languages:begin -->
[English](../../../guide/response-actions.md) · [Русский](../../ru/guide/response-actions.md) · **中文** · [Español](../../es/guide/response-actions.md)
<!-- languages:end -->
<!-- translation of docs/guide/response-actions.md: 2dbe440b9568 -->

响应动作 `httpResponse` 用你所描述的响应来回答匹配的请求：它的状态、标头、cookie 和正文，它花多长时间，以及发送过程中连接的行为。本页逐一介绍这些，
然后介绍以特定类型服务的身份作答的动作：LLM 提供商、WebSocket 服务器、GraphQL 服务器和 REST 资源。

示例模拟的是[快速入门](../../../guide/getting-started.md)中的库存服务：`GET /inventory/42` 返回商品 42 的库存水平。

## 描述响应

每个字段都是可选的：空的 `httpResponse` 回答 `200 OK`，没有正文。

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Cache-Control", "max-age=60")
            .withCookie("warehouse", "LON")
            .withBody(json("{\"sku\": \"42\", \"inStock\": 3}"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ method: 'GET', path: '/inventory/42' })
  .respond({
    statusCode: 200,
    headers: { 'Cache-Control': ['max-age=60'] },
    cookies: { warehouse: 'LON' },
    body: { type: 'JSON', json: { sku: '42', inStock: 3 } },
  });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, Body

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(
        status_code=200,
        headers={"Cache-Control": ["max-age=60"]},
        cookies={"warehouse": "LON"},
        body=Body.json({"sku": "42", "inStock": 3}),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Cache-Control": ["max-age=60"] },
    "cookies": { "warehouse": "LON" },
    "body": { "type": "JSON", "json": { "sku": "42", "inStock": 3 } }
  }
}'
```

<!-- /tabs -->

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Cache-Control: max-age=60
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 35
set-cookie: warehouse=LON

{
  "sku" : "42",
  "inStock" : 3
}
```

cookie 会变成 `Set-Cookie` 标头。除非你自己设置，JSON 正文的 `Content-Type` 为 `application/json; charset=utf-8`；你设置的标头始终优先。
服务器会添加 `content-length` 和 `connection`，除非[另有指示](#调整连接行为)。

### 状态码和原因短语

`statusCode` 是 `100` 到 `999` 的整数；`reasonPhrase` 替换状态行的标准短语（仅 HTTP/1.1，HTTP/2 没有）：

```json expectation
{
  "httpRequest": { "path": "/inventory/42/reserve" },
  "httpResponse": { "statusCode": 409, "reasonPhrase": "Already Reserved" }
}
```

### 正文

`body` 是以下之一：

| 正文 | JSON | 发送为 |
| --- | --- | --- |
| 文本 | `"body": "3 in stock"`，或 `{ "type": "STRING", "string": "...", "contentType": "text/plain; charset=utf-8" }` | 文本，使用 `contentType` 的字符集 |
| JSON | `{ "type": "JSON", "json": {...} }`，或不带 `type` 的 JSON 对象 | JSON，带 JSON 内容类型 |
| XML | `{ "type": "XML", "xml": "<stock>3</stock>" }` | XML |
| 二进制 | `{ "type": "BINARY", "base64Bytes": "iVBORw0KGgo=" }` | 解码后的字节 |
| 文件 | `{ "type": "FILE", "filePath": "/fixtures/item-42.json", "contentType": "application/json" }` | 文件内容，每次请求时读取 |

当 `Content-Type` 标头或正文的 `contentType` 指明了其他字符集时，文本就以该字符集发送，因此 `"contentType": "text/plain; charset=utf-16"` 发送 UTF-16。
同样的字节也可以作为 `BINARY` 正文给出。

### 提供文件

`FILE` 正文在每次作答时读取服务器磁盘上的文件（绝对路径，或相对于服务器工作目录的路径），因此大的夹具不必放进期望，修改后的文件会立即生效。
文件按原样发送，字节不变；如果正文上设置了模板引擎，它会先作为[响应模板](../../../guide/response-templates.md)渲染，路径本身也可以是模板，由请求来选择文件。
无法读取的文件会得到 `500` 和消息 `Error reading file for response body`。同样的正文也适用于回调的响应以及转发响应的 `responseOverride`。

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": { "type": "FILE", "filePath": "/fixtures/item-42.json", "contentType": "application/json" }
  }
}
```

服务器还保留一个内存中的文件存储（`PUT /mockserver/files/store` 及其同类接口），测试和模板可以按名称读回；`FILE` 正文读取的是磁盘，而不是这个存储（[文件存储](../../../guide/file-storage.md)）。

### 尾部标头

`trailers` 是在正文之后发送的标头，写法与 `headers` 相同。在 HTTP/2 和 HTTP/3 上它们是尾随的 HEADERS 帧；在 HTTP/1.1 上，响应以分块方式发送，并带有指明它们的 `Trailer` 标头。
有些客户端只有在发送 `TE: trailers` 时才读取 trailers。

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/export" },
  "httpResponse": { "body": "sku,inStock\n42,3\n", "trailers": { "X-Checksum": ["9f2c"] } }
}'
curl -i http://localhost:1080/inventory/export
```

```text
HTTP/1.1 200 OK
connection: keep-alive
transfer-encoding: chunked
trailer: X-Checksum

sku,inStock
42,3
X-Checksum: 9f2c
```

## 让它变慢

`delay` 会推迟响应。固定延迟带有 `timeUnit`（`NANOSECONDS` 到 `DAYS`）和 `value`：

<!-- tabs -->

**Java**

```java
import java.util.concurrent.TimeUnit;

mockServer
    .when(request().withPath("/inventory/42"))
    .respond(
        response()
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
            .withDelay(TimeUnit.MILLISECONDS, 800)
    );
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .respond({
    body: '{"sku": "42", "inStock": 3}',
    delay: { timeUnit: 'MILLISECONDS', value: 800 },
  });
```

**Python**

```python
from mockserver import Delay

mock_server.when(HttpRequest(path="/inventory/42")).respond(
    HttpResponse(
        body='{"sku": "42", "inStock": 3}',
        delay=Delay(time_unit="MILLISECONDS", value=800),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "value": 800 }
  }
}'
```

<!-- /tabs -->

用它来测试被测代码的超时：半秒后就放弃的客户端永远看不到这个回答。

```bash
time curl -s http://localhost:1080/inventory/42
```

### 随机延迟

用 `distribution` 代替 `value`，会为每个响应抽取一个新的延迟，使延迟像真实网络那样变化。抽样值永远不会低于 0，也不会超过 24 小时。

| `type` | 字段 | 形态 |
| --- | --- | --- |
| `UNIFORM` | `min`、`max` | 两者之间的任何值，概率相等 |
| `LOG_NORMAL` | `median`、`p99` | 多数接近中位数，带有一条延伸到大约第 99 百分位的慢请求长尾；最接近真实的 API 延迟 |
| `GAUSSIAN` | `mean`、`stdDev` | 围绕均值的钟形曲线 |

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "distribution": { "type": "LOG_NORMAL", "median": 120, "p99": 900 } }
  }
}
```

在 Java 中，使用 `Delay.uniform(unit, min, max)`、`Delay.logNormal(unit, median, p99)` 和 `Delay.gaussian(unit, mean,
stdDev)`。每个带延迟的动作都接受分布：转发、错误、模板和回调也一样。

### 取决于请求的延迟

带有 `templateType`（`VELOCITY` 或 `MUSTACHE`）和 `template` 的延迟，会像渲染[响应模板](../../../guide/response-templates.md)那样根据请求渲染模板，并等待相应的毫秒数。
结果为空白或不是整数，或模板失败，则回退到延迟的 `value` 和 `timeUnit`（没有时为零），因此响应永远不会丢失。下面这个对请求正文的每个字符等待 10 毫秒：

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/import" },
  "httpResponse": {
    "statusCode": 202,
    "delay": { "templateType": "VELOCITY", "template": "#set($d = $request.body.length() * 10)$d" }
  }
}
```

## 失败几次后恢复

`recoverAfter` 使响应在前 `failTimes` 次匹配时失败，之后正常回答，用来测试被测代码会重试。失败的回答是 `503 Service Unavailable`，除非 `failResponse` 描述了其他响应。
失败不会消耗期望的 `times`。

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "recoverAfter": { "failTimes": 2 }
  }
}'
```

```bash status=503,503,200
curl -i http://localhost:1080/inventory/42 [x3]
```

使用 `idempotencyHeader` 时，该请求标头的每个值都有自己的失败次数：用同一个 `Idempotency-Key` 重试的预留会先失败再成功，而下一个使用新键的预留会再次失败。
没有该标头的请求共用期望自己的计数。

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
  "httpResponse": {
    "statusCode": 201,
    "recoverAfter": {
      "failTimes": 1,
      "failResponse": { "statusCode": 429, "headers": { "Retry-After": ["1"] } },
      "idempotencyHeader": "Idempotency-Key"
    }
  }
}
```

`recoverAfter` 属于响应。会失败并恢复的被转发服务，是转发上的混沌配置（[混沌测试](chaos-testing.md)）；固定的不同回答序列是 `httpResponses`
（[有状态场景](../../../guide/stateful-scenarios.md)），或者带 `times` 的多个期望（[创建期望](creating-expectations.md)）。

## 调整连接行为

`connectionOptions` 改变响应的传送方式，用来针对违反规则的服务器测试客户端：

| 字段 | 效果 |
| --- | --- |
| `suppressContentLengthHeader` | 没有 `Content-Length` 标头 |
| `contentLengthHeaderOverride` | 使用这个 `Content-Length`，不论正文长度 |
| `suppressConnectionHeader` | 没有 `Connection` 标头 |
| `keepAliveOverride` | `true` 或 `false`：`Connection` 标头为 `keep-alive` 或 `close` |
| `closeSocket` | 响应后关闭连接 |
| `closeSocketDelay` | 该关闭之前的延迟 |
| `chunkSize` | 以这么多字节为一块发送正文（涓滴式） |
| `chunkDelay` | 块之间的延迟 |

下面这个每次发送五个字节的库存水平，间隔五分之一秒，之后关闭连接：

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/slow" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "connectionOptions": {
      "chunkSize": 5,
      "chunkDelay": { "timeUnit": "MILLISECONDS", "value": 200 },
      "closeSocket": true
    }
  }
}'
time curl -s http://localhost:1080/inventory/slow
```

大于正文的 `Content-Length`（`contentLengthHeaderOverride`）会让客户端一直等待永远不会到来的字节，直到连接关闭。若要发送根本不是响应的内容，或重置连接，请使用[错误动作](../../../guide/error-actions.md)。

## 根据请求构建响应

用 `httpResponseTemplate` 代替 `httpResponse`，通过读取请求的 Velocity 或 Mustache 模板来构建响应：回显路径中的 id、复制标头、计算正文。

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/[0-9]+" },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ \"statusCode\": 200, \"body\": \"stock for {{ request.path }}\" }"
  }
}'
curl -s http://localhost:1080/inventory/7
```

```text
stock for /inventory/7
```

[响应模板](../../../guide/response-templates.md)介绍了模板语言、它们读取的请求模型以及提供的辅助函数。模板的响应遵守与字面响应相同的规则；失败的模板，或渲染出 `100` 到 `999` 之外状态码的模板，
以 `500` 和原因作答（`templateFailureAsServerError`，默认 `true`；设为 `false` 时，请求得到 `404`，就像没有任何匹配一样）。`JAVASCRIPT` 模板需要 JavaScript 引擎，而此服务器没有：
这种期望所匹配的每个请求都会得到 `500`，`JAVASCRIPT response template failed: JavaScript response templates require the GraalJS engine, which is not on the
classpath. …`。

## 以 LLM 提供商的身份应答

`httpLlmResponse` 像 LLM API 那样作答，依据的是对模型所说内容的描述：它的文本、工具调用、用量和停止原因。服务器按提供商自己的格式输出：`ANTHROPIC`、`OPENAI`（Chat Completions）、
`OPENAI_RESPONSES`、`GEMINI`、`BEDROCK`、`AZURE_OPENAI` 或 `OLLAMA`。未知的提供商会被以 `400` 和提供商列表拒绝。

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/v1/messages" },
  "httpLlmResponse": {
    "provider": "ANTHROPIC",
    "model": "claude-sonnet-4",
    "completion": {
      "text": "Item 42 has 3 in stock.",
      "stopReason": "end_turn",
      "usage": { "inputTokens": 42, "outputTokens": 9 }
    }
  }
}'
curl -s -X POST http://localhost:1080/v1/messages -H 'Content-Type: application/json' -d '{}'
```

同一个动作也支持流式输出（`"streaming": true`，用 `streamingPhysics` 设置到第一个 token 的时间、每秒 token 数和抖动）：以 server-sent events、Ollama 的 NDJSON，
以及 Bedrock 的 AWS event-stream 帧的形式，由提供商（对 Bedrock 还有路径）决定。它还能回答仅取决于输入的 embedding
（`"embedding": { "dimensions": 1536, "deterministicFromInput": true }`），按 schema 检查结构化输出（`outputSchema`；设置 `enforceOutputSchema` 时，违反它的回复会变成 `502`），
并注入提供商错误和速率限制配额（`chaos`）。所有字段见 [LLM 响应模拟](llm-response-mocking.md)，多轮对话见同一页的“编排对话”一节。

## 打开 WebSocket

`httpWebSocketResponse` 接受请求升级到 WebSocket，并在其上运行一个会话：

- `messages`：升级完成后立即发送给客户端，每条带有 `text` 和可选的 `delay`；
- `matchers`：对客户端发送的每个帧，第一个其 `frameType`（`TEXT`、`BINARY`、`PING`、`PONG`、`ANY`）和 `textMatcher`（帧所包含或等于的文本）都匹配的条目，会发送它自己的 `responses`。
  没有任何条目匹配的帧会被忽略。

两者都有时，先发送 messages，然后服务器回答帧。下面这个库存推送会问候客户端，回答 `ping`，并在客户端订阅时发送两次更新：

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/ws/stock" },
  "httpWebSocketResponse": {
    "messages": [{ "text": "{\"type\": \"connected\"}" }],
    "matchers": [
      { "frameType": "TEXT", "textMatcher": "ping", "responses": [{ "text": "{\"type\": \"pong\"}" }] },
      {
        "frameType": "TEXT",
        "textMatcher": "subscribe",
        "responses": [
          { "text": "{\"sku\": \"42\", \"inStock\": 3}" },
          { "text": "{\"sku\": \"42\", \"inStock\": 2}", "delay": { "timeUnit": "SECONDS", "value": 1 } }
        ]
      }
    ],
    "closeConnection": false
  }
}
```

仪表盘的编辑器可以构建同样的动作（**WebSocket response**，带 **Bidirectional frame matchers** 面板）。

### GraphQL 订阅

当 `subprotocol` 设为 `graphql-transport-ws`（旧的 `graphql-ws` 也接受，消息相同）时，会话使用 GraphQL-over-WebSocket 协议。客户端发送 `connection_init` 并得到 `connection_ack`；
它发送带查询的 `subscribe`，服务器将其与 `graphqlSubscriptionFilter`（一个 [GraphQL matcher](body-matchers.md)，包括 `selectionSetMatchType`）比较。
匹配时，`messages` 中的每一条作为 `next` 消息发送，其 `text` 作为 `data`，然后是 `complete`；不匹配的查询得到 `error`。客户端可以提前 `complete` 一个订阅，而 `ping` 得到 `pong`。

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/graphql" },
  "httpWebSocketResponse": {
    "subprotocol": "graphql-transport-ws",
    "graphqlSubscriptionFilter": {
      "query": "subscription { stockChanged(sku: \"42\") { inStock } }",
      "selectionSetMatchType": "AST_SUBSET"
    },
    "messages": [
      { "text": "{\"stockChanged\": {\"inStock\": 3}}" },
      { "text": "{\"stockChanged\": {\"inStock\": 2}}", "delay": { "timeUnit": "MILLISECONDS", "value": 500 } }
    ]
  }
}
```

```text
→ {"type": "connection_init"}
← {"type": "connection_ack"}
→ {"id": "1", "type": "subscribe", "payload": {"query": "subscription { stockChanged(sku: \"42\") { inStock } }"}}
← {"id": "1", "type": "next", "payload": {"data": {"stockChanged": {"inStock": 3}}}}
← {"id": "1", "type": "next", "payload": {"data": {"stockChanged": {"inStock": 2}}}}
← {"id": "1", "type": "complete"}
```

## 根据 schema 构建 GraphQL 响应

带有 `schema`（SDL 文本或内省结果）的 [GraphQL 正文 matcher](body-matchers.md)加上空的 `httpResponse`，可以让服务器构建回答：一个 `{"data": ...}`，
恰好包含查询所选择的字段，类型按 schema 所述。标量得到固定的占位值（`ID` 为文本形式的数字，`Int` 为 `0`，`String` 为 `"string"`，以及 `Float`、`Boolean`、`DateTime` 和 `JSON` 的值），
枚举取它的第一个值，列表取一个元素；别名、`__typename`、内联片段和片段展开都会被遵守。

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": {
      "type": "GRAPHQL",
      "query": "{ item { sku inStock } }",
      "schema": "type Query { item: Item } type Item { sku: ID inStock: Int name: String }"
    }
  },
  "httpResponse": {}
}'
curl -s -X POST http://localhost:1080/graphql -H 'Content-Type: application/json' -d '{"query": "{ item { sku inStock } }"}'
```

```text
{"data":{"item":{"sku":"1","inStock":0}}}
```

## 提供 REST 资源：CRUD 模拟

`PUT /mockserver/crud` 一次设置一整个保存在内存中的资源，而不是每个方法一个期望。给定 `basePath`，服务器回答五个端点：

| 请求 | 作用 | 回答 |
| --- | --- | --- |
| `GET /api/items` | 列出条目 | `200` |
| `POST /api/items` | 添加一个条目，并为其分配 id | `201` |
| `GET /api/items/{id}` | 返回一个条目 | `200` |
| `PUT /api/items/{id}` | 替换一个条目 | `200` |
| `DELETE /api/items/{id}` | 删除一个条目 | `204` |

`idField` 指定 id 字段（默认 `id`），`idStrategy` 让 id 为 `AUTO_INCREMENT`（1、2、3，默认）或 `UUID`，`initialData` 是起始条目列表：

```bash status=201,201,200
curl -i -X PUT http://localhost:1080/mockserver/crud -d '{
  "basePath": "/api/items",
  "initialData": [{ "id": 1, "sku": "42", "inStock": 3 }]
}'
curl -i -X POST http://localhost:1080/api/items -H 'Content-Type: application/json' -d '{"sku": "7", "inStock": 0}'
curl -i http://localhost:1080/api/items/2
```

多个资源可以并行运行，各有自己的 `basePath`。它们与期望相互独立，[重置](clearing-and-resetting.md)会把它们移除。完整介绍见 [CRUD 数据存储](crud-data-store.md)。

## 参考

`httpResponse` 的字段：

| 字段 | 内容 | 默认值 |
| --- | --- | --- |
| `statusCode` | `100` 到 `999` | `200` |
| `reasonPhrase` | 状态行的短语 | 标准短语 |
| `headers` | 名称到值列表 | 无 |
| `cookies` | 名称到值，以 `Set-Cookie` 发送 | 无 |
| `body` | [正文](#正文) | 无 |
| `trailers` | 名称到值列表，在正文之后发送 | 无 |
| `delay` | `timeUnit` 和 `value`、一个 `distribution`，或一个 `template` | 无 |
| `connectionOptions` | [连接的行为](#调整连接行为) | 无 |
| `recoverAfter` | `failTimes`、`failResponse`、`idempotencyHeader` | 无 |

本页的其他动作：`httpResponseTemplate`（[响应模板](../../../guide/response-templates.md)）、`httpLlmResponse`（[LLM 响应模拟](llm-response-mocking.md)）、`httpWebSocketResponse`
（`messages`、`matchers`、`subprotocol`、`graphqlSubscriptionFilter`、`closeConnection`），以及位于 `PUT /mockserver/crud` 的 CRUD 资源。
