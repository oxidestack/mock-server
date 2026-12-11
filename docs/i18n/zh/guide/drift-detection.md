# 漂移检测

<!-- languages:begin -->
[English](../../../guide/drift-detection.md) · [Русский](../../ru/guide/drift-detection.md) · **中文** · [Español](../../es/guide/drift-detection.md)
<!-- languages:end -->
<!-- translation of docs/guide/drift-detection.md: 97d490bef07b -->

模拟（mock）是某人记下服务当时回答的一份副本。当服务发生变化——字段改了名，数字变成了字符串——而模拟没有跟着变，你的测试仍会针对服务早已不再给出的回答通过。每当 mock-server 把请求转发给真实服务，而你又恰好为该请求准备了模拟回答时，它就会发现这种**漂移**（drift）：把两者做比较，并记录每一处差异。第二种检查则离线比较两组期望，可用来让构建失败。

示例围绕一个订单服务展开。一个测试套件模拟了 `GET /orders/7`；同一台服务器也把该请求转发给真实服务：

```mermaid
sequenceDiagram
    accTitle: 漂移是如何被检测到的
    accDescr: 请求被转发给真实服务；mock-server 把它的回答与同一请求的模拟回答做比较，并记录差异。
    participant C as 客户端
    participant M as mock-server
    participant S as 真实订单服务
    C->>M: GET /orders/7
    M->>S: GET /orders/7（已转发）
    S-->>M: 200, {"id": "7", "carrier": "DHL"}
    M-->>C: 200，真实回答
    Note over M: 在后台与模拟回答 {"id": 7, "eta": ...} 比较
    C->>M: GET /mockserver/drift
    M-->>C: $.id integer 变成了 string，$.eta 被移除，$.carrier 被添加
```

## 查看真实服务与你的模拟有何不同

漂移检测无需任何配置。服务器需要为同一个请求准备两个期望：一个把请求转发给真实服务并作答，另一个用响应（response）作答，这就是被检查的模拟。转发期望需要更高的优先级，这样才由它来作答。

这里的模拟写于订单的 `id` 还是数字、订单还带有 `eta` 的时候；本页中的第三个期望充当真实服务，以服务如今的方式回答被转发的请求：

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "order-7-mock",
    "httpRequest": { "method": "GET", "path": "/orders/7" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"], "X-Api-Version": ["1"] },
      "body": { "type": "JSON", "json": { "id": 7, "status": "shipped", "eta": "2026-12-03" } }
    }
  },
  {
    "id": "orders-forward",
    "priority": 10,
    "httpRequest": { "method": "GET", "path": "/orders/7" },
    "httpOverrideForwardedRequest": { "requestOverride": { "path": "/live/orders/7" } }
  },
  {
    "id": "orders-live",
    "httpRequest": { "path": "/live/orders/7" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"], "X-Api-Version": ["2"] },
      "body": { "type": "JSON", "json": { "id": "7", "status": "shipped", "carrier": "DHL" } }
    }
  }
]'
```

发送请求。它被转发，客户端得到的是真实回答：

```bash
curl -s http://localhost:1080/orders/7
```

比较在后台运行，在回答发出之后进行，所以绝不会拖慢请求。然后询问它发现了什么：

<!-- tabs -->

**Java**

```java
String drift = mockServer.retrieveDrift();
```

**JavaScript**

```javascript
const { count, drifts } = await mockServer.retrieveDrift();
```

**Python**

```python
report = mock_server.retrieve_drift()
print(report["count"], report["drifts"])
```

**REST API**

```bash
sleep 1
curl -s http://localhost:1080/mockserver/drift
```

<!-- /tabs -->

```json
{
  "count" : 4,
  "drifts" : [ {
    "actualValue" : "string",
    "confidence" : 0.95,
    "driftType" : "SCHEMA_TYPE_CHANGED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "integer",
    "field" : "$.id"
  }, {
    "confidence" : 0.95,
    "driftType" : "SCHEMA_FIELD_REMOVED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "string",
    "field" : "$.eta"
  }, {
    "actualValue" : "string",
    "confidence" : 0.9,
    "driftType" : "SCHEMA_FIELD_ADDED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "field" : "$.carrier"
  }, {
    "actualValue" : "2",
    "confidence" : 0.85,
    "driftType" : "HEADER_CHANGED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "1",
    "field" : "header.x-api-version"
  } ]
}
```

每条记录都指明了模拟（`expectationId`）和字段。模拟 `order-7-mock` 需要把 `id` 改为字符串、去掉 `eta`，并且很可能要加上 `carrier`。被多个模拟匹配的请求会与每一个模拟分别比较。

### 读取记录

用 `expectationId` 把列表缩小到某一个模拟；这样会返回该模拟的全部记录，最早的在前。不带它时，列表是最近的记录在前，共 `limit` 条（默认 `50`，最多 `500`）：

```bash
curl -s "http://localhost:1080/mockserver/drift?expectationId=order-7-mock"
```

```bash
curl -s "http://localhost:1080/mockserver/drift?limit=10"
```

服务器最多保留 1,000 条记录，存放在内存中；超出后，最早的先被丢弃。

### 清除记录

<!-- tabs -->

**Java**

```java
mockServer.clearDrift();
```

**JavaScript**

```javascript
await mockServer.clearDrift();
```

**Python**

```python
mock_server.clear_drift()
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/drift/clear
```

<!-- /tabs -->

重置服务器（`PUT /mockserver/reset`）同样会清除它们。

## 什么算漂移

| `driftType` | 真实回答与模拟相比 | `confidence` |
| --- | --- | --- |
| `STATUS` | 状态码不同 | 1.0 |
| `SCHEMA_FIELD_ADDED` | 有模拟中没有的 JSON 字段 | 0.9 |
| `SCHEMA_FIELD_REMOVED` | 缺少模拟中有的 JSON 字段 | 0.95 |
| `SCHEMA_TYPE_CHANGED` | 有某个 JSON 字段，但类型不同 | 0.95 |
| `HEADER_ADDED` | 有模拟中没有的标头 | 0.9 |
| `HEADER_REMOVED` | 缺少模拟中有的标头 | 0.9 |
| `HEADER_CHANGED` | 某个标头的值不同 | 0.85 |
| `PERFORMANCE` | 比阈值慢（[见下文](#标记变慢的服务)） | 0.8 |

主体按形状而非数据比较：对三种 `SCHEMA_` 类型，`expectedValue` 和 `actualValue` 是 JSON 类型（`string`、`integer`、`number`、`boolean`、`object`、`array`），所以 `{"id": 7}` 对 `{"id": 8}` 不算漂移，而对 `{"id": "7"}` 则是 `SCHEMA_TYPE_CHANGED`。每次回答都不同的标头（`date`、`x-request-id`、`content-length`、`transfer-encoding`、`connection`、`keep-alive`、`server`）不参与比较。如果模拟没有指定 `Content-Type` 而服务发送了它，就会对 `header.content-type` 得到一条 `HEADER_ADDED`。

## 出现漂移时收到告警

与其主动询问，不如让服务器在发现每个漂移时就把它发送到某个 URL：CI 作业、聊天机器人、告警流水线。在服务器启动时设置：

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.driftAlertWebhookEnabled=true \
  -Dmockserver.driftAlertWebhookUrl=https://hooks.example.com/mock-drift \
  -Dmockserver.driftAlertSeverityThreshold=WARNING
```

每个达到或超过阈值的漂移都以 `POST` 发送，请求体为 JSON：

```json
{
  "event" : "mockserver.drift.alert",
  "epochTimeMs" : 1796178540336,
  "severity" : "BREAKING",
  "drift" : {
    "actualValue" : "string",
    "confidence" : 0.95,
    "driftType" : "SCHEMA_TYPE_CHANGED",
    "epochTimeMs" : 1796178540335,
    "expectationId" : "order-7-mock",
    "expectedValue" : "integer",
    "field" : "$.id"
  }
}
```

严重程度从高到低依次是 `BREAKING`、`WARNING` 和 `INFORMATIONAL`；默认阈值 `BREAKING` 发送得最少。在没有[语义分析](#让-llm-评判每个漂移)时，严重程度取决于类型：状态变化以及被移除或改变类型的字段是 `BREAKING`，被移除或改变的标头和变慢的服务是 `WARNING`，新增的字段或标头是 `INFORMATIONAL`。同一个漂移（同一模拟、类型和字段）在每个 `driftAlertCooldownMillis`（默认 60 秒）内最多发送一次，因此每个请求都重复出现的漂移不会淹没接收端点。发送是尽力而为的：失败或挂起的端点既不影响检测，也不影响任何响应。

## 让 LLM 评判每个漂移

配置了运行时 LLM 后端（[LLM 响应模拟](llm-response-mocking.md)）后，设置 `driftSemanticAnalysisEnabled=true`，每条漂移记录就会多出 `semanticSeverity`（`BREAKING`、`WARNING` 或 `INFORMATIONAL`）和一句话的 `semanticExplanation`，用的是 LLM 自己的措辞，例如：

```json
{
  "driftType" : "SCHEMA_FIELD_REMOVED",
  "field" : "$.eta",
  "expectedValue" : "string",
  "semanticSeverity" : "BREAKING",
  "semanticExplanation" : "Clients that show a delivery date read eta, which the service no longer returns."
}
```

服务器把漂移及两个主体发送给 LLM，其中的机密已被隐去，每个主体只保留前 200 个字符。当 LLM 不可用或失败时，记录会在没有这两个字段的情况下存储。此时告警使用 LLM 给出的严重程度。

## 标记变慢的服务

把 `driftResponseTimeThresholdMs` 设为一个毫秒数，服务器就会保留每个期望最近 100 次的响应时间，并在其第 95 百分位超过该值时记录一条 `PERFORMANCE` 漂移，字段为 `p95_response_time_ms`。默认值 `0` 表示关闭。

## 期望变化时让构建失败

以上检查都需要真实流量。`PUT /mockserver/baseline/compare` 则比较两组期望：你提交的 `baseline`，以及一组 `current`；若没有 `current`，则使用服务器的活动期望。它以 `200` 回答，列出新增、移除和变更的内容：

```bash
curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d '{
  "baseline": [
    { "httpRequest": { "method": "GET", "path": "/orders/7/" },
      "httpResponse": { "statusCode": 200, "body": { "type": "JSON", "json": { "id": 7, "status": "shipped" } } } },
    { "httpRequest": { "method": "DELETE", "path": "/orders/7" },
      "httpResponse": { "statusCode": 204 } }
  ],
  "current": [
    { "httpRequest": { "method": "GET", "path": "/orders/7" },
      "httpResponse": { "statusCode": 200, "body": { "type": "JSON", "json": { "id": "7", "status": "pending" } } } },
    { "httpRequest": { "method": "POST", "path": "/orders" },
      "httpResponse": { "statusCode": 201 } }
  ]
}'
```

```json
{
  "added" : [ { "key" : "POST /orders" } ],
  "changed" : [ {
    "key" : "GET /orders/7",
    "responseDiffs" : [ {
      "actualValue" : "string",
      "diffType" : "CHANGED",
      "expectedValue" : "number",
      "field" : "response.body.id"
    } ]
  } ],
  "hasDrift" : true,
  "removed" : [ { "key" : "DELETE /orders/7" } ]
}
```

- **配对。** 期望按方法和路径配对：方法用大写，去掉一个末尾斜杠（`/` 本身保留），所以 `GET /orders/7/` 与 `GET /orders/7` 是同一个。
- **什么算不同。** 新增或移除的 JSON 字段，或类型不同的字段；状态码不同；新增、移除或改变的标头；请求中的任何变化（方法、路径、标头、查询参数、主体）。同一 JSON 类型的另一个值不算漂移，这就是 `status` 从 `shipped` 变为 `pending` 没有被列出的原因。不是 JSON 的主体按文本比较。
- **回答。** 只要有任何不同，`hasDrift` 就为 `true`。`added` 和 `removed` 包含每个期望的 `key`；`changed` 还会加上 `requestDiffs` 和 `responseDiffs`，每处差异都有 `field`、`diffType`（`ADDED`、`REMOVED`、`CHANGED`）以及 `expectedValue` 和 `actualValue`。
- **错误。** 主体为空、不是 JSON 或没有 `baseline` 数组时，会以 `400` 拒绝：

  ```bash status=400
  curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d '{}'
  ```

在流水线中，把期望文件与测试一起提交，针对服务器运行测试套件，然后把已提交的文件与服务器当前持有的内容比较，出现漂移就失败：

```sh nocheck
jq '{ baseline: . }' baseline-expectations.json |
  curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d @- |
  jq -e '.hasDrift == false'
```

比较发现漂移时，`jq -e` 以非零状态退出。示例检查不会运行这个代码块，因为它读取的是你自己的文件。

## 已录制 LLM 对话的漂移

本页讲的是 HTTP 模拟。已录制的 LLM 对话（cassette）改由 MCP 工具 `detect_llm_drift` 对照真实提供方检查，它需要运行时 LLM 后端，适合定时流水线而不是每次提交（[MCP 工具](mcp-tools.md)）。

## 参考

| 属性 | 默认值 | 含义 |
| --- | --- | --- |
| `driftDetectionEnabled` | `true` | 把转发的回答与匹配的模拟比较。`false` 跳过比较及其每个请求的少量开销。 |
| `driftSampleRate` | `1.0` | 被比较的转发回答所占的比例，`0.0` 到 `1.0`。当回答到达的速度快于比较的速度时，多出的部分会被跳过，并计入指标 `mock_server_dropped_drift_analyses`。 |
| `driftResponseTimeThresholdMs` | `0` | 超过它就记录 `PERFORMANCE` 漂移的 p95 响应时间；`0` 表示关闭。 |
| `driftSemanticAnalysisEnabled` | `false` | 让 LLM 后端评判每个漂移。 |
| `driftAlertWebhookEnabled` | `false` | 把每个漂移发送到 `driftAlertWebhookUrl`。 |
| `driftAlertWebhookUrl` | 空 | 告警发往的地址；为空则不发送。 |
| `driftAlertSeverityThreshold` | `BREAKING` | 会被发送的最低严重程度的漂移。 |
| `driftAlertCooldownMillis` | `60000` | 同一个漂移再次发送前要等待多久。 |

每项都可以通过环境变量（`MOCKSERVER_DRIFT_SAMPLE_RATE` 等）、`-Dmockserver.<name>=` 选项或属性文件中的一行来设置（[配置](configuration.md)）。

| 端点 | 作用 |
| --- | --- |
| `GET /mockserver/drift` | 列出漂移记录；`?expectationId=`、`?limit=` |
| `PUT /mockserver/drift/clear` | 清除它们，回答 `{"status":"cleared"}` |
| `PUT /mockserver/baseline/compare` | 比较两组期望 |

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 对照 OpenAPI 规范检查服务 | [契约测试](contract-testing.md) |
| 录制真实服务并把它的回答变成模拟 | [录制与回放](record-and-replay.md) |
| 导出并验证 Pact 契约 | [Pact](pact.md) |
