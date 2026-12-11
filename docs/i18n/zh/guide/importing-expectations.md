# 导入期望

<!-- languages:begin -->
[English](../../../guide/importing-expectations.md) · [Русский](../../ru/guide/importing-expectations.md) · **中文** · [Español](../../es/guide/importing-expectations.md)
<!-- languages:end -->
<!-- translation of docs/guide/importing-expectations.md: 5395cf181e79 -->

你可能已经有测试所需的响应，只是形式不同：浏览器录制成 HAR 文件的流量、带有已保存示例的 Postman 集合、Pact 契约，或另一个模拟服务器（WireMock、Mountebank、Mockoon）的桩。`PUT /mockserver/import` 一个请求就能把它们中的任何一种转换成期望（expectation），这样你可以从已有的内容出发再调整结果，而不必手写每一个期望。

```mermaid
flowchart TD
    accTitle: 导入如何变成期望
    F[HAR、Postman、Pact、WireMock、Mountebank 或 Mockoon 文档] --> I[PUT /mockserver/import]
    I --> D{哪种格式？}
    D -->|由 ?format= 指定，或根据结构识别| C[把每个条目转换为期望]
    C --> R[屏蔽机密]
    R --> E[201 Created，附带已存储的期望]
```

这些示例从每种格式导入[快速开始](../../../guide/getting-started.md)中的库存服务。每个示例都会写出它所导入的文件，因此可以原样粘贴。

## 导入录制为 HAR 的流量

浏览器的开发者工具把页面发出的请求保存为 HAR 文件（网络面板中的 **Save all as HAR**），许多代理也是如此。每个条目变成一个期望，以录制的响应回答录制的请求：

```bash status=201
cat > inventory.har <<'EOF'
{
  "log": {
    "version": "1.2",
    "creator": { "name": "browser", "version": "1" },
    "entries": [
      {
        "request": {
          "method": "GET",
          "url": "https://shop.example.com/inventory/42?warehouse=north",
          "headers": [
            { "name": "Accept", "value": "application/json" },
            { "name": "X-Tenant", "value": "acme" }
          ],
          "queryString": [ { "name": "warehouse", "value": "north" } ]
        },
        "response": {
          "status": 200,
          "headers": [ { "name": "Content-Type", "value": "application/json" } ],
          "content": { "mimeType": "application/json", "text": "{\"sku\": \"42\", \"inStock\": 3}" }
        }
      }
    ]
  }
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/import --data-binary @inventory.har
```

服务器返回 `201 Created`，并附上它存储的内容：一个针对方法、路径、查询参数以及能标识该请求的请求头（这里是 `X-Tenant`，而不是 `Accept`）的匹配器，以及录制的响应，其 JSON 请求体以紧凑形式写出：

```text
[ {
  "httpRequest" : {
    "method" : "GET",
    "path" : "/inventory/42",
    "queryStringParameters" : {
      "warehouse" : [ "north" ]
    },
    "headers" : {
      "X-Tenant" : [ "acme" ]
    }
  },
  "httpResponse" : {
    "statusCode" : 200,
    "headers" : {
      "Content-Type" : [ "application/json" ]
    },
    "body" : "{\"sku\":\"42\",\"inStock\":3}"
  },
  "id" : "har-f78611f95312",
  ...
} ]
```

客户端用一次调用导入 HAR：

<!-- tabs -->

**Java**

```java
import java.nio.file.Files;
import java.nio.file.Path;

mockServer.importHar(Files.readString(Path.of("inventory.har")));
```

**JavaScript**

```javascript
const fs = require('fs');

await mockServer.importHar(fs.readFileSync('inventory.har', 'utf8'));
```

**Python**

```python
from pathlib import Path

mock_server.import_har(Path("inventory.har").read_text())
```

**REST API**

```bash
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/import?format=har" --data-binary @inventory.har
```

<!-- /tabs -->

HAR 导入保留的内容：

- 能标识请求的**请求头**。在不同调用之间会变化或描述连接的请求头不会进入匹配器：`Host`、`Date`、`User-Agent`、`Accept`、`Accept-Encoding`、`Cookie`、`Authorization`、`Connection`、`Content-Length`、`Referer`、`Origin`、追踪头、逐跳（hop-by-hop）头和 `Proxy-*` 头等。
- **响应头**，但 `Date`、`Transfer-Encoding`、`Content-Length`、`Connection`、`Set-Cookie`、`Server`、`Vary` 和追踪头等除外。
- 匹配器中的**请求体**（`postData.text`），前提是它小于 4 KB；更大的会被省略，因此期望可匹配任何请求体。
- **base64 响应体**（`"encoding": "base64"`），会被解码。

### 合并重复的请求

录制的流量常常多次调用同一个端点。使用 `consolidate=true` 时，形状相同的请求合并为一个期望：`parameterize=true` 会把变化的片段（例如 `/inventory/1`、`/inventory/2`）变成路径参数（`/inventory/{id}`），对同一请求的不同响应则成为一个序列（[有状态场景](../../../guide/stateful-scenarios.md)）。这就是[记录与重放](../../../guide/record-and-replay.md)所用的合并方式。

```bash status=201
curl -i -X PUT "http://localhost:1080/mockserver/import?format=har&consolidate=true&parameterize=true" --data-binary @inventory.har
```

## 导入 Postman 集合

Postman 集合（v2.0 或 v2.1）会为每个**已保存的示例**生成一个期望：没有示例的请求没有可给出的响应，会被跳过。文件夹会被遍历，URL 可以是字符串或 Postman 的对象形式。

```bash status=201,200
cat > inventory.postman_collection.json <<'EOF'
{
  "info": {
    "name": "Inventory",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "Stock",
      "item": [
        {
          "name": "Get item",
          "request": { "method": "GET", "url": "https://shop.example.com/inventory/7" },
          "response": [
            {
              "name": "out of stock",
              "code": 200,
              "header": [ { "key": "Content-Type", "value": "application/json" } ],
              "body": "{\"sku\": \"7\", \"inStock\": 0}"
            }
          ]
        }
      ]
    }
  ]
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/import --data-binary @inventory.postman_collection.json
curl -i http://localhost:1080/inventory/7
```

客户端的调用是 Java 和 JavaScript 中的 `importPostmanCollection(json)`，以及 Python 中的 `import_postman_collection(json)`。

## 用 Pact 契约扮演提供方

Pact v3 契约列出了消费方期望提供方做出的交互。导入它会让服务器成为该提供方：每个交互变成一个期望，其 ID 是该交互的 `description`（没有时为 `pact-<index>`）。JSON 请求体按 JSON 匹配，与键的顺序和空白无关。

```bash status=201,404,200,200
cat > shop-inventory.json <<'EOF'
{
  "consumer": { "name": "shop" },
  "provider": { "name": "inventory" },
  "interactions": [
    {
      "description": "item 42 when sold out",
      "providerStates": [ { "name": "item 42 is sold out" } ],
      "request": { "method": "GET", "path": "/inventory/42", "query": { "warehouse": ["north"] } },
      "matchingRules": {
        "request": { "query": { "warehouse": { "matchers": [ { "match": "regex", "regex": "north|south" } ] } } }
      },
      "response": { "status": 200, "body": { "sku": "42", "inStock": 0 } }
    }
  ],
  "metadata": { "pactSpecification": { "version": "3.0.0" } }
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/pact/import --data-binary @shop-inventory.json
curl -i "http://localhost:1080/inventory/42?warehouse=south"
curl -i -X PUT http://localhost:1080/mockserver/scenario/pact-provider-state -d '{ "state": "item 42 is sold out" }'
curl -i "http://localhost:1080/inventory/42?warehouse=south"
```

- **提供方状态。** 带有提供方状态的交互，只有在场景 `pact-provider-state` 处于该状态时才会应答，因此测试要像提供方的状态处理器那样设置该状态。上面的例子中，在设置状态之前请求得到 `404`，之后得到售罄的应答（[有状态场景](../../../guide/stateful-scenarios.md)）。
- 交互的 `matchingRules.request`（`path`、`query`、`header`）下的**匹配规则**会放宽取值：

| 规则 | 值匹配 |
| --- | --- |
| `regex` | 规则的正则表达式 |
| `include` | 任何包含规则值的值 |
| `type`、`number`、`integer`、`decimal`、`boolean` | 任何非空的值 |
| 其他任何规则，或没有规则 | 契约中的示例，须完全一致 |

`PUT /mockserver/pact/import` 只接受 Pact；`PUT /mockserver/import?format=pact` 效果相同。客户端的调用是 Java 和 JavaScript 中的 `pactImport(json)`，以及 Python 中的 `pact_import(json)`。反向的操作，即由期望生成契约，见 [Pact](../../../guide/pact.md)。

## 从 WireMock、Mountebank 或 Mockoon 迁移测试集

发送另一个模拟服务器的桩，服务器会转换它们。这三种格式有些功能在这里没有完全对应的东西，因此应答是一个对象，包含它存储的 `expectations` 和一个 `warnings` 列表：每个无法一对一转换的构造都会在其中点名，而不是悄悄丢掉。

```bash status=201
cat > wiremock-mappings.json <<'EOF'
{
  "mappings": [
    {
      "request": { "method": "GET", "urlPath": "/inventory/42" },
      "response": { "status": 200, "jsonBody": { "sku": "42", "inStock": 3 } }
    },
    {
      "request": { "method": "GET", "urlPathTemplate": "/inventory/{sku}" },
      "response": { "status": 200, "body": "item {{request.path.sku}} at {{now}}", "transformers": ["response-template"] }
    }
  ]
}
EOF
curl -s -X PUT http://localhost:1080/mockserver/import --data-binary @wiremock-mappings.json | jq '.warnings'
```

```text
[
  {
    "construct": "response.transformers.response-template",
    "detail": "the template uses [{{now}}], which has no MockServer Mustache equivalent; the response is served verbatim",
    "item": "stub[1]"
  }
]
```

每条警告都会指出桩（`item`）、功能（`construct`）以及发生了什么（`detail`）。迁移之后请阅读它们，并手动补上缺失的内容。

### WireMock

导入接受单个桩、`{"mappings": [...]}` 导出（`GET /__admin/mappings`，或 `mappings/` 目录的内容）或一个裸数组。

| WireMock | 转换为 |
| --- | --- |
| `method`, `url`, `urlPath`, `urlPathPattern`, `urlPattern` | 方法；路径和查询参数；精确路径；正则路径 |
| `urlPathTemplate`，带 `pathParameters` | 路径参数 `/inventory/{sku}`；没有 `pathParameters` 条目的参数匹配任意单个路径段 |
| `queryParameters`、带有 `equalTo`、`matches`、`contains`、`doesNotMatch` 的 `headers` | 查询参数和请求头匹配器 |
| `bodyPatterns`：`equalToJson`、`matchesJsonPath`、`equalTo`、`contains`、`matches`、`binaryEqualTo` | JSON、JsonPath、精确、子串、正则和二进制请求体匹配器 |
| `bodyPatterns`：`equalToXml`；带 `xPathNamespaces` 以及 `equalTo` 或 `contains` 的 `matchesXPath` | 忽略空白、注释和元素顺序的 XML 匹配器；XPath 匹配器 |
| `status`, `headers`, `body`, `base64Body`, `jsonBody` | 响应 |
| `bodyFileName` | 来自导入时给出的 `filesDirectory` 的文件请求体 |
| `fixedDelayMilliseconds`、`delayDistribution`（`fixed`、`uniform`、`lognormal`） | 延迟，或延迟分布；对数正态分布会保留其中位数和第 99 百分位数 |
| `chunkedDribbleDelay` | 分块之间有停顿的分块响应 |
| `transformers: ["response-template"]` | Mustache 模板，前提是它只使用简单引用（见下） |
| `fault`：`EMPTY_RESPONSE`；`MALFORMED_RESPONSE_CHUNK`、`RANDOM_DATA_THEN_CLOSE`；`CONNECTION_RESET_BY_PEER` | 不作答直接关闭连接；同样的字节，然后关闭（在 HTTP/2 上只关闭）；TCP 重置（[创建期望](../../../guide/error-actions.md)） |
| `proxyBaseUrl` | 到该主机的转发 |
| `postServeActions`、`serveEventListeners` 的 webhook | 带延迟的[后置动作](before-and-after-actions.md) |
| `scenarioName`, `requiredScenarioState`, `newScenarioState` | [场景](../../../guide/stateful-scenarios.md)，从 `Started` 开始 |
| `priority` | `priority`，顺序相反：WireMock 的 `1` 最高 |

- **模板。** 当 `response-template` 桩的请求体和请求头中的每个 `{{...}}` 都是以下之一时，它会变成 Mustache 模板：`request.method`、`request.path`、`request.body`、`request.query.<name>`、`request.headers.<name>`（用 `.[n]` 取后面的值）、`request.cookies.<name>`、`urlPathTemplate` 桩的 `request.path.<name>`，或精确路径的 `request.pathSegments.[n]`。`{{now}}`、`{{jsonPath ...}}` 或 `{{#if}}` 这类辅助函数以及三重花括号不会被转换：请求体按原样提供，并附带一条列出需要改写内容的警告。以反斜杠结尾的请求值会破坏渲染出的响应，对每个会渲染请求值的模板，导入都会就此发出警告。没有该转换器时，`{{...}}` 按原样提供，WireMock 也是这样提供它的。
- **Webhook。** `{{originalRequest.method}}`、`{{originalRequest.headers.<name>}}`、`{{originalRequest.query.<name>}}` 和 `{{jsonPath originalRequest.body '$.a.b'}}` 会被转换；任何其他引用按原样发送，并附带警告。
- **请求体文件。** 传入 WireMock 的 `__files` 目录，路径按运行服务器的机器上的实际位置：`PUT /mockserver/import?format=wiremock&filesDirectory=/wiremock/__files`。文件缺失，或名称或链接指向目录之外，会产生警告；没有 `filesDirectory` 时，每个 `bodyFileName` 产生一条警告，桩也没有请求体。导入可以提供服务器在该目录中能读取的任何文件，因此在不受信任的调用方能到达的地方，请保护控制面（[控制面认证](control-plane-auth.md)）。要像 WireMock 那样用 `__files` 响应未匹配的 `GET` 和 `HEAD` 请求，请启动服务器并把 `staticFilesDirectory` 设为它（[配置](configuration.md)）。
- **只警告、不转换：** cookie 和 `basicAuthCredentials` 匹配器、`multipartPatterns`、`matchesJsonPath` 对象的结果匹配器、`equalToXml` 占位符、对数正态分布的 `maxValue` 上限、自定义转换器和 `transformerParameters`、除 webhook 之外的服务事件监听器、桩的 `metadata`，以及 `persistent`（请使用 `persistExpectations`）。自定义转换器或请求过滤器可以变成[扩展](../../../guide/extensions.md)，它应用于每个请求，而不是选定的桩。

### Mountebank

导入接受单个 imposter、`{"imposters": [...]}` 配置或一个裸数组；只导入 `http` 和 `https` 的 imposter，其他的会被跳过并给出警告。

- 作用于 `method`、`path`、`query`、`headers` 和 `body` 的**谓词** `equals`、`deepEquals`、`contains`、`matches`、`exists`、`startsWith` 和 `endsWith` 合成一个请求匹配器。它们在这里区分大小写匹配，导入会就此发出警告。
- **响应：** `is` 变成响应，`proxy` 变成转发，`fault` 变成断开的连接（`CONNECTION_RESET_BY_PEER` 是 TCP 重置，其他是关闭）。`_behaviors.wait` 变成延迟，`_behaviors.repeat` 变成重复次数，多个 `is` 响应变成一个依次应答每个响应的期望。
- **只警告、不转换：** `and`、`or` 和 `not` 谓词、`inject`，以及行为 `decorate`、`copy`、`lookup` 和 `shellTransform`。

### Mockoon

导入接受环境导出，其顶层是 `routes`。

- 路由的 `method` 和 `endpoint` 变成匹配器；`:param` 片段匹配任意单个路径段。
- 响应的 `statusCode`、`headers`、`body` 和 `latency` 变成响应。它的 `rules`（针对查询、请求头或请求体）变成匹配器，其优先级保持路由的顺序，因此 `default` 响应兜底处理其余请求。`SEQUENTIAL` 和 `RANDOM` 模式变成该模式下的响应列表。
- **只警告、不转换：** `crud` 路由、针对 cookie 或路径的规则、`null` 和 `empty_array` 运算符、以 `OR` 组合的规则（保留第一条）、文件请求体、数据桶（data buckets），以及 `{{...}}` 模板（按原样提供）。

Insomnia 不是导入能读取的格式：从 Insomnia 导出为 HAR，再导入它。

## 重新加载录制的流量

开启 `persistRecordedRequestsToDisk` 后，服务器会把它记录的每次交互追加到一个 NDJSON 归档（[初始化期望](initializing-expectations.md)）。`format=recording` 把这样的归档重新加载进来：这些交互重新成为已记录的请求，可供检索和验证，而不是期望。把归档放在请求体中发送：

```bash status=201,200
printf '%s\n' '{"httpRequest":{"method":"GET","path":"/inventory/42"},"httpResponse":{"statusCode":200,"body":"{\"sku\": \"42\", \"inStock\": 3}"}}' > recorded.ndjson
curl -i -X PUT "http://localhost:1080/mockserver/import?format=recording" --data-binary @recorded.ndjson
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/42" }'
```

或者使用 `source=disk` 且不带请求体，让服务器读取它自己位于 `persistedRecordedRequestsPath` 的归档；没有该路径时它返回 `400`，并指明它查找的路径。

- 不是完整交互的行，例如崩溃后的最后一行，会被跳过，`x-mockserver-recorded-requests-skipped` 头会统计这些行数。空归档不加载任何内容。
- 重新加载的交互不会写回归档，因此重新加载绝不会让它变大。
- 它们被记录为已转发，因此按处置方式的验证会把被模拟的交互算作已转发。
- 格式从不猜测：请指明它。

## 不让机密进入导入的期望

录制的流量携带凭据。导入在存储任何内容之前先屏蔽它们，值为 `***REDACTED***`：

- `Authorization`、`Proxy-Authorization`、`Cookie`、`Set-Cookie`、`X-Api-Key` 和 `X-Auth-Token` 等**请求头**保留名称，值被屏蔽。
- 请求体和响应体中的 `password`、`secret`、`token`、`api_key`、`apiKey`、`access_token` 和 `refresh_token` 等 **JSON 字段**。
- **请求体匹配器：** JSON、精确、子串和二进制匹配器内部的字段会被屏蔽；包含被屏蔽字段名的 XML 或其他匹配器会被整体替换。被屏蔽的匹配器只匹配带有该掩码的请求，导入会就此发出警告。XPath、JsonPath 和正则表达式，以及以带引号的字符串或数字开头、后面还有更多文本的精确或子串匹配器（`"api_key":"abc"`），不会被屏蔽；对任何点出被屏蔽字段名的此类匹配器，导入都会发出警告，以便你检查。

| 查询参数 | 效果 |
| --- | --- |
| `redactSensitiveData=false` | 原样存储一切，适用于只含测试凭据的文件 |
| `additionalRedactedHeaders=X-Tenant,X-Internal-Key` | 同时屏蔽这些请求头 |
| `additionalRedactedBodyFields=clientSecret,privateKey` | 同时屏蔽这些 JSON 字段 |

屏蔽适用于每一种格式，包括录制。

## 工作原理

**格式**是你给出的 `format` 查询参数，否则根据文档识别：

| 文档中有 | 格式 |
| --- | --- |
| `log.entries` | `har` |
| `info` 和 `item` | `postman` |
| 顶层的 `interactions` 数组 | `pact` |
| `mappings` 数组，或带 `request.urlPath` 或 `urlPattern`、`response.fault` 或 `jsonBody` 的桩 | `wiremock` |
| `imposters` 数组，或 `protocol` 和 `stubs` | `mountebank` |
| 顶层的 `routes` 数组 | `mockoon` |
| — | `recording`，仅在指定时 |

**ID。** HAR 或 Postman 期望的 ID 由格式和它所匹配的请求得出（`har-f78611f95312`，或带 Postman 请求名称的 `postman-get-item-da9ffcdb71e1`）。再次导入同一文件会就地更新它的期望，即使只有响应变了；不同的文件添加它自己的期望，并且只替换针对完全相同请求的条目。同一文件中出现两次的请求会得到 `-2`、`-3` 等后缀。其他格式对条目编号（`wiremock-0`、`mountebank-0-0`、`mockoon-route-0-0`），Pact 除外，它使用 description。

**生命周期。** 导入的期望具有不限的 `times` 和 `timeToLive`。之后可用 `PUT /mockserver/expectation` 及其 ID 修改。

**错误。** 对于空请求体、不是 JSON 的请求体、无法识别的格式（`unable to auto-detect import format — use ?format=har, ...`）、它不认识的 `format`（`unsupported import format: insomnia (supported formats: ...)`），或缺少其格式所需结构的文档，导入返回 `400` 和一条消息。

## 参考

| 请求 | 应答 |
| --- | --- |
| `PUT /mockserver/import` | `201`，附带已存储的期望；对于 WireMock、Mountebank 和 Mockoon，是 `{"expectations": [...], "warnings": [...]}`；对于录制，是已加载的交互 |
| `PUT /mockserver/pact/import` | `201`，附带从 Pact 契约存储的期望 |

| 查询参数 | 取值 |
| --- | --- |
| `format` | `har`, `postman`, `pact`, `wiremock`, `mountebank`, `mockoon`, `recording` |
| `consolidate`, `parameterize` | `true` 表示合并重复的 HAR 请求，并把变化的片段变成路径参数 |
| `filesDirectory` | WireMock：服务器所在机器上的 `__files` 目录 |
| `source` | `disk`：配合 `format=recording`，读取服务器自己的归档 |
| `redactSensitiveData`, `additionalRedactedHeaders`, `additionalRedactedBodyFields` | 屏蔽，见上文 |

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 在每次启动时加载导入的期望 | [初始化期望](initializing-expectations.md)，把 `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` 的应答保存到文件 |
| 改为通过服务器记录真实服务的流量 | [记录与重放](../../../guide/record-and-replay.md) |
| 从 OpenAPI 规范创建期望 | [OpenAPI](../../../guide/openapi.md) |
| 迁移整个测试集，而不仅是它的桩 | [从 MockServer 迁移](migrating.md) |
