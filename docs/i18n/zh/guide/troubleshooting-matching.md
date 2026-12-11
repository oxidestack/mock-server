# 排查匹配问题

<!-- languages:begin -->
[English](../../../guide/troubleshooting-matching.md) · [Русский](../../ru/guide/troubleshooting-matching.md) · **中文** · [Español](../../es/guide/troubleshooting-matching.md)
<!-- languages:end -->
<!-- translation of docs/guide/troubleshooting-matching.md: 8bf922dcbe87 -->

没有任何期望匹配的请求会得到 `404 Not Found`，被错误的期望匹配的请求则会得到错误的应答。无论哪种情况，服务器都能告诉你原因：哪个期望最接近、哪些字段不同，以及该改什么。本页展示去哪里询问，从最快的一瞥到完整的记录。

```mermaid
flowchart TD
    accTitle: 请求被错误应答时去哪里查看
    accDescr: 遇到 404，先读提示头，再询问 explainUnmatched；遇到错误的应答，按关联 ID 解释该请求；在这两者之前，先对期望做 lint 检查。
    Q{出了什么问题？} -->|404 Not Found| H[读取 404 上的 x-mockserver-closest-match-hint]
    H --> U[PUT /mockserver/explainUnmatched，附带建议的修复]
    Q -->|由另一个期望应答| E[PUT /mockserver/explain?correlationId=...]
    Q -->|不确定该期望是否可能匹配| L[PUT /mockserver/lint]
```

本页的示例围绕一个订单服务展开。测试期望被测代码为租户 `green` 创建订单：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "create-order",
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "headers": { "X-Tenant": ["green"] },
    "body": { "type": "JSON", "json": { "item": "42", "qty": 1 } }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-17\"}" }
}'
```

但被测代码发送的是下面这个请求，并得到了 `404`：

```bash status=404
curl -i -X POST http://localhost:1080/orders/ \
  -H 'X-Tenant: blue' -H 'Content-Type: application/json' \
  -d '{"item": "42", "qty": 1}'
```

## 先看 404 本身

`404` 本身已经在头 `x-mockserver-closest-match-hint` 中指出了最接近的期望及其第一处差异：

```text
HTTP/1.1 404 Not Found
x-mockserver-closest-match-hint: expectation create-order: path did not match (  string or regex match failed expected:     /orders    found:     /orders/ )
connection: keep-alive
content-length: 0
```

开启 `attachMismatchDiagnosticToResponse` 后，`404` 还会带上一个列出所有不同字段的 JSON 响应体，以及头 `x-mockserver-closest-match: fields differ: path`；该选项默认关闭，使 `404` 保持为空。提示本身可以用 `closestMatchHintEnabled=false` 关闭（[配置](configuration.md)）。

在深入之前，先做两个快速检查，排除最常见的原因：

- **期望还在吗？** 限定了 `times` 次数的期望用完就没了，带 `timeToLive` 的期望过期就没了，重置会把它们全部清除。列出仍然有效的期望：
  `curl -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"`。
- **请求到达服务器了吗？** 如果它不在已记录的请求中，说明它去了别处：被测代码里的端口或主机有误，或者中间有代理。列出请求：
  `curl -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS"`。

## 询问最近的请求为什么没有匹配

`explainUnmatched` 取最近得到 `404` 的那些请求，对每个请求列出最接近的期望，包括每一个不同的字段、针对每个字段的补救提示，以及（在你要求时）建议的修复：

<!-- tabs -->

**Java**

```java
// Java 客户端没有对应的调用：使用下面的 debugMismatch，或使用 REST API
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const explanation = await mockServer.explainUnmatched({ limit: 5, suggestFixes: true });
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

explanation = mock_server.explain_unmatched(limit=5, suggest_fixes=True)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{ "limit": 5, "suggestFixes": true }'
```

<!-- /tabs -->

对于这个订单，应答（此处有所缩短；`differences` 中是每一次比较的完整文本）指出路径和租户头不同，以及应如何修改期望使其匹配：

```text
"closestExpectations" : [ {
  "expectationId" : "create-order",
  "matchedFieldCount" : 17,
  "totalFieldCount" : 19,
  "differingFieldCount" : 2,
  "differences" : { "path" : [ … ], "headers" : [ … ] },
  "remediation" : { "path" : "check the request path", … },
  "suggestedFix" : {
    "patch" : [
      { "op" : "test", "path" : "/httpRequest/path", "value" : "/orders" },
      { "op" : "replace", "path" : "/httpRequest/path", "value" : "/orders/" },
      { "op" : "test", "path" : "/httpRequest/headers/X-Tenant", "value" : [ "green" ] },
      { "op" : "replace", "path" : "/httpRequest/headers/X-Tenant", "value" : [ "blue" ] }
    ],
    "patchedFields" : [ "path", "headers" ],
    "unpatchedFields" : [ ],
    "matchesAfterPatch" : true
  }
} ]
```

`limit` 是要解释的最近未匹配请求的数量，默认为 10。每个请求都会列出它最接近的期望，当 `suggestFixes` 为 `true` 时，最接近的五个期望会带上 `suggestedFix`。

### 应用建议的修复

这里，修复告诉你的比它的补丁更有用：被测代码发送了末尾斜杠和错误的租户，所以问题多半出在代码里，而不是期望。当出错的确实是期望时：

- **在[仪表盘](dashboard.md)中**，打开 **Explain Unmatched Requests**，在某个期望旁选择 **Preview Fix**，核对匹配器修改前后的样子，再选择 **Apply Fix**。仪表盘会先重新读取该期望，如果修复所改动的内容在此期间被编辑过，就拒绝应用。
- **自己动手**：`patch` 是该期望的 [JSON Patch](https://www.rfc-editor.org/rfc/rfc6902)，以 `retrieve?type=ACTIVE_EXPECTATIONS` 返回的形式为准。把它应用到该期望上，再把结果发送到 `PUT /mockserver/expectation`，它会更新具有相同 `id` 的期望。每处修改都由对被替换值的 `test` 保护（对于新增，则是对被添加到的那个对象），所以如果那一部分在此期间被编辑，补丁就会失败；其他编辑则保留。

修复会改动什么：

- 只改动不同的字段。对于头、查询参数和 cookie，只修改请求与之矛盾的条目，请求没有发送的则删除。按所列字段匹配的 JSON 请求体（默认）只修改相互矛盾的字段，并删除请求中没有的字段，`${json-unit.any-string}` 之类的占位符会保留；`STRICT` 的 JSON 请求体或其他类型的请求体，则整体替换为请求的请求体。
- 不改动无法复制的内容：客户端证书或 JWT 匹配器、日志只保留了一部分的请求体（`maxLoggedBodyBytes`）、日志中被脱敏的值（`redactSecretsInLog`）。这些会连同原因列在 `unpatchedFields` 中，此时 `matchesAfterPatch` 为 `false`。

修复让期望匹配*这一个*请求，因此它可能把正则表达式或占位符变成字面值，使匹配范围比你本意更窄。应用之前请先读预览。

## 不发送请求就测试它

`debugMismatch` 把你描述的请求与每个有效期望做比较，既不让它经过服务器，也不记录它，并列出每个期望的所有差异：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

String report = mockServer.debugMismatch(
    request()
        .withMethod("POST")
        .withPath("/orders")
        .withHeader("X-Tenant", "blue")
);
```

**JavaScript**

```javascript
const report = await mockServer.debugMismatch({
  method: 'POST',
  path: '/orders',
  headers: { 'X-Tenant': ['blue'] },
});
```

**Python**

```python
from mockserver import HttpRequest

report = mock_server.debug_mismatch(
    HttpRequest(method="POST", path="/orders", headers={"X-Tenant": ["blue"]})
)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/debugMismatch -d '{
  "method": "POST",
  "path": "/orders",
  "headers": { "X-Tenant": ["blue"] }
}'
```

<!-- /tabs -->

路径改正后，只剩下租户的差异（`differences` 已缩短）：

```text
{
  "correlationId" : "…",
  "timestamp" : "…",
  "totalExpectations" : 1,
  "evaluatedExpectations" : 1,
  "closestMatch" : {
    "expectationId" : "create-order",
    "matchedFields" : 17,
    "totalFields" : 19
  },
  "results" : [ {
    "expectationId" : "create-order",
    "expectationPath" : "/orders",
    "expectationMethod" : "POST",
    "matches" : false,
    "matchedFieldCount" : 17,
    "totalFieldCount" : 19,
    "differences" : { "body" : [ … ], "headers" : [ … ] }
  } ]
}
```

请求体也不同，因为这里描述的请求没有请求体。

## 查明为什么由另一个期望应答

有时请求得到了应答，但来自错误的期望。为订单查询添加两个期望：租户 `gold` 享受折扣，优先级更高；其他任何租户得到普通订单：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "gold-tenant",
    "priority": 10,
    "httpRequest": { "method": "GET", "path": "/orders/o-17", "headers": { "X-Tenant": ["gold"] } },
    "httpResponse": { "body": "{\"orderId\": \"o-17\", \"discount\": 10}" }
  },
  {
    "id": "any-tenant",
    "httpRequest": { "method": "GET", "path": "/orders/o-17" },
    "httpResponse": { "body": "{\"orderId\": \"o-17\"}" }
  }
]'
```

来自租户 `silver` 的请求得不到折扣。每个请求都有一个**关联 ID**（correlation id），它的各条日志记录共用这个 ID；从该请求的日志记录中取出它，然后让服务器来解释：

```bash
curl -s -H 'X-Tenant: silver' http://localhost:1080/orders/o-17
ID=$(curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES" \
  -d '{ "path": "/orders/o-17" }' | jq -r 'map(select(.correlationId)) | .[0].correlationId')
curl -s -X PUT "http://localhost:1080/mockserver/explain?correlationId=$ID"
```

各客户端中对应的是 `explain(correlationId)`（Java、JavaScript、Python）。应答（已缩短）如下：

```text
"atArrival" : { "outcome" : "MATCHED", "expectationId" : "any-tenant", "expectationStillStored" : true },
"sameOutcomeAsAtArrival" : true,
"matchedExpectation" : { "expectationId" : "any-tenant", "position" : 2, "priority" : 0, … },
"skippedExpectations" : [ {
  "expectationId" : "gold-tenant",
  "position" : 1,
  "priority" : 10,
  "reason" : "FIELDS_DIFFER",
  "explanation" : "the request differs on: headers",
  "differences" : { "headers" : [ … ] },
  "remediation" : { "headers" : "check request headers" }
} ],
"shadowedExpectations" : [ ]
```

服务器按它提供服务的顺序，也就是先按最高优先级、再按最早创建，重新对照各个期望检查这条已记录的请求，并报告：

- `matchedExpectation`：现在会应答的那个期望，没有则为空，此时 `closestExpectationId` 指明最接近的那个；
- `skippedExpectations`：在它之前检查过的每一个，附带被跳过的原因 `reason`、通俗的 `explanation`，对于字段不同的情况还有与 `explainUnmatched` 相同的 `differences` 和 `remediation`；
- `shadowedExpectations`：排在后面、同样匹配但永远轮不到的那些；
- `atArrival`：请求到达时发生了什么，`MATCHED`（附带 ID）、`NO_MATCH`、`FORWARDED_WITHOUT_EXPECTATION`、`RESPONDED_WITHOUT_EXPECTATION` 或 `UNKNOWN`，以及现在结果是否仍然如此（`sameOutcomeAsAtArrival`）。以 `502` 失败的转发会增加 `forwardFailure`，即其原因；
- `expectationsChangedSince`：请求到达之后是否有期望发生过变化。

| `reason` | 期望为何被跳过 |
| --- | --- |
| `FIELDS_DIFFER` | 一个或多个字段不同：方法、路径、请求头、请求体，等等 |
| `NOT_OPERATOR` | 它的匹配器是取反的（`not`），而请求匹配其中的内容 |
| `NAMESPACE` | 它属于另一个[命名空间](running-tests-in-parallel.md) |
| `INACTIVE` | 它的 `times` 已用完，或其存活时间已过 |
| `SCENARIO_STATE` | 它的[场景](stateful-scenarios.md)处于另一个状态 |
| `PERCENTAGE` | 它匹配，但只应答一部分请求 |
| `CONVERSATION` | 请求匹配，但其 LLM 对话不匹配 |

该解释是在你询问时才计算的，服务器提供服务期间不为此付出任何代价，并且它反映的是期望、场景状态和剩余 `times` 的当前情况：被这个请求本身用完的期望会显示为已消失（`atArrival.expectationStillStored` 为 `false`）。日志缩短过的请求体（`maxLoggedBodyBytes`）按缩短后的内容检查，`request.bodyTruncated` 会说明这一点。值的脱敏方式与日志相同。最多检查 500 个期望，达到上限时 `truncated` 会指出。日志中没有的关联 ID（从未见过、已清除，或在达到 `maxLogEntries` 后被丢弃）返回 `404`。在[仪表盘](dashboard.md)中，每个请求的那组日志消息上都有一个 **Explain** 按钮，给出同样的应答。

### 通俗易懂的摘要

如果配置了[运行时 LLM 后端](configuration.md)，并且服务器上 `llmExplainNarrationEnabled=true`，则给 `explain` 或 `explainUnmatched` 加上 `narrate=true`，应答中就会多出一个 `narration`，例如“期望 gold-tenant 要求 `X-Tenant: gold`，但请求发送的是 `silver`，所以由通配的那个应答了”：

```text
"narration" : {
  "available" : true,
  "aiGenerated" : true,
  "label" : "AI-generated by the configured LLM and can be wrong; the other fields of this response are the deterministic facts",
  "provider" : "OPENAI",
  "model" : "gpt-4o-mini",
  "text" : "…"
}
```

- 除非服务器运维者设置了 `llmExplainNarrationEnabled`，并且调用方用 `narrate=true` 提出要求，否则不会向 LLM 发送任何内容；仅为其他功能配置了后端是不够的。处理请求期间不会发送任何内容。
- 摘要可能有误；所有其他字段都是服务器自己的答案。
- 在发送任何内容之前，凭据都会被替换为 `***REDACTED***`，无论 `redactSecretsInLog` 如何设置：授权头、cookie、API 密钥、令牌、密码、JWT 以及 URL 中的密码。较长的值会被截短。
- 解释总会返回。没有摘要、没有后端，或 LLM 失败或耗时超过 `llmRequestTimeoutMillis` 加两秒时，`narration` 为 `"available": false` 并附带 `reason`。同时最多运行两个摘要；第三个会立即以该原因作答。

## 阅读日志

每个没有任何期望匹配的请求，都会在服务器的日志中（默认级别 `INFO`）留下一条轨迹：请求本身、每个被比较的期望各一条“didn't match”记录（不同的字段列在 `because:` 之下），以及一个最接近的期望。取回有关订单请求的日志记录：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{ "path": "/orders/" }'
```

“didn't match”记录的结尾如下：

```text
 because:

  method matched
  path didn't match:

    string or regex match failed expected:

      /orders

     found:

      /orders/

  HINT: trailing slash mismatch - expected path has no trailing '/' but received path ends with '/'
```

- 各字段按比较顺序列出，直到第一个不同的字段为止；设置 `matchersFailFast=false` 后会列出每个字段。`debugMismatch` 和 `explainUnmatched` 也会列出全部。
- **HINT** 跟在服务器识别为常见错误的差异之后（[常见原因](#常见原因)）。
- 最接近期望的记录会指明该期望以及它有多少字段匹配，`matched 8/10 fields for request: …`。
- 一个请求最多写入 `maxLoggedMatchFailures` 条“didn't match”记录，默认 50；每个期望仍然都会被比较，最接近期望的记录会说明省略了多少条
  （`12 further did-not-match entries were not logged (maxLoggedMatchFailures)`）。`-1` 表示全部记录。
- 存储的期望超过 1000 个时，未匹配的请求会与方法和路径相同的期望（以及方法或路径不是普通值的期望）比较，另外最多再与 1000 个其他期望比较，顺序即它们被服务的顺序。此时最接近期望的记录以 `only N of M expectations were checked, so a closer one may exist` 结尾。
- `detailedMatchFailures=false` 会省略期望值和实际值。

在[仪表盘](dashboard.md)中，“didn't match”记录是粉色的；用 **…** 打开一条，可以看到每个字段是绿色（匹配）还是红色（不匹配）。日志级别以及日志的去向见[日志与调试](debugging.md)。

## 按关联 ID 取回日志

关于同一个请求的所有日志记录共用它的关联 ID，所以有了这个 ID，就能在成千上万条记录中准确找到该请求的经过。仪表盘把它显示为每组日志记录上的一个标签（点击可复制）；在以 JSON 取回的日志记录中，它是字段 `correlationId`。取回单个请求的记录，可以是文本，也可以是结构化记录：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&correlationId=$(curl -s -X PUT \
  'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES' -d '{ "path": "/orders/" }' \
  | jq -r 'map(select(.correlationId)) | .[0].correlationId')"
```

`format=LOG_ENTRIES` 把每条记录作为一个 JSON 对象给出：它的类型、关联 ID、`epochTime`，以及完整的请求和响应，分别在 `httpRequest` 和 `httpResponse` 中。其 `message` 和 `arguments` 提到该请求或响应的地方，显示的是简短形式（`"POST /orders"`、`"201"`），因此大的请求体只写一次；被代理请求所记录的 `expectation` 不含请求体。要获得每条消息的完整文本，请取回纯文本日志。

| 想要 | Java | JavaScript | Python | REST API |
| --- | --- | --- | --- | --- |
| 文本形式的日志 | `retrieveLogMessages(request)` | `retrieveLogMessages(matcher)` | `retrieve_log_messages(request)` | `retrieve?type=LOGS` |
| 结构化记录 | `retrieveLogEntries(request)` | REST API | REST API | `retrieve?type=LOGS&format=LOG_ENTRIES` |
| 单个请求的记录 | `retrieveLogsByCorrelationId(id)`、`retrieveLogEntriesByCorrelationId(id)` | REST API | REST API | `&correlationId=<id>` |
| 某个时间窗口内的记录 | `retrieveLogEntries(request, fromEpochMillis, toEpochMillis)` | REST API，按 `epochTime` 过滤 | REST API，按 `epochTime` 过滤 | `format=LOG_ENTRIES`，按 `epochTime` 过滤 |

当控制平面返回 `400` 或更高的状态码时，Java 客户端的 `retrieveLogsByCorrelationId` 会抛出异常：`400` 抛 `IllegalArgumentException`，`401` 抛 `AuthenticationException`，其他情况抛 `ClientException`。

## 对期望做 lint 检查

有些期望无论请求怎么发送都永远不会匹配：更早被评估的某个期望拦下了这个期望本会匹配的每个请求、路径缺少开头的 `/`、`times` 根本不允许任何一次匹配。**Lint** 能在你调试 `404` 之前找出它们。它只是建议性的：从不拒绝或修改期望。不保存、直接对两个期望做 lint 检查：

```bash
curl -s -X PUT http://localhost:1080/mockserver/lint -d '[
  { "httpRequest": { "method": "GET", "path": "/orders/.*" }, "httpResponse": { "statusCode": 200 } },
  { "httpRequest": { "method": "GET", "path": "/orders/o-17" }, "httpResponse": { "statusCode": 404 } }
]'
```

第二个永远不会应答，因为第一个先于它被评估，并匹配每一个 `GET /orders/o-17`（字段已缩短）：

```text
"issues" : [ {
  "rule" : "SHADOWED",
  "severity" : "WARNING",
  "index" : 1,
  "summary" : "GET /orders/o-17",
  "message" : "never matches: GET /orders/.* is evaluated first (same priority, created earlier), matches every request this one matches, and never runs out (unlimited times, no time to live, scenario state or percentage); give this one a higher priority or make the other more specific",
  "relatedIndex" : 0,
  "relatedSummary" : "GET /orders/.*"
} ]
```

应答还会按严重程度统计问题数量，并说明遮蔽检查是否提前停止。`index` 是该条目在你所发送数组中的位置，从 0 开始。

Lint 在以下地方运行：

- **按需**：带空请求体的 `PUT /mockserver/lint` 检查有效的期望，包括遮蔽，并以 `expectationId` 及其在服务顺序中的 `position`（从 1 开始）标明每个期望。请求体中带有期望时，它检查这些期望而不保存它们。它只读取，所以拥有 `read` 角色的客户端也可以调用。
- **创建期望时**：这些期望照样会被保存，但如果对每个期望单独做的快速检查发现了问题，应答中就会带有 `x-mockserver-lint-warnings`，其值是问题数量，每个问题还会以 `WARN` 记入日志。这项检查不查找遮蔽。
- **加载初始化文件时**（`--init`），包括启动时以及使用 `--watch` 的每次重新加载：每个期望都会被加载，问题（包括文件内部的遮蔽以及其中重复的 `id`，后一条胜出）会作为一条 `WARN` 记入日志，其中写明文件名和前 20 个问题。问题相同的重新加载不会再次记录它们。
- **在[仪表盘](dashboard.md)中**：有效期望的 **Lint** 按钮会列出同样的发现，而当仪表盘创建的期望有问题时，会出现 **Lint Warnings** 徽章。
- **在命令行**：`mock-server lint expectations.json` 在没有运行服务器的情况下检查文件（[运行服务器](running.md)）。
- **通过 AI 助手**：MCP 工具 `lint_expectations`（[MCP 工具](mcp-tools.md)）；`explain_request`、`debug_request_mismatch` 和 `suggest_expectation_fix` 则为助手提供本页中的其他答案。

| 规则 | 它找出什么 |
| --- | --- |
| `SHADOWED` | 更早被评估的期望（优先级更高，或相同但创建更早）匹配这个期望匹配的每个请求，并且永不用尽：给这个期望更高的优先级，或把另一个收窄 |
| `TIMES_ZERO`、`TIME_TO_LIVE_ZERO`、`PERCENTAGE_ZERO` | `times`、`timeToLive` 或 `percentage` 为 0，所以它永远不会应答 |
| `UNREACHABLE_RESPONSES` | 列表中 `times` 永远到不了的响应：`times` 为 2 时，第三个永远不会发送 |
| `PATH_MISSING_LEADING_SLASH` | 写成了 `orders/o-17` 而不是 `/orders/o-17` |
| `PATH_INCLUDES_SCHEME_AND_HOST` | `https://shop.example.com/orders`：路径是不带协议和主机来匹配的 |
| `PATH_INCLUDES_QUERY_STRING` | `/search?q=mug`：请使用 `queryStringParameters` |
| `PATH_GLOB_WILDCARD` | `/orders/*`：路径是正则表达式，所以应写 `/orders/.*` |
| `PATH_TEMPLATE_WITHOUT_PATH_PARAMETERS` | `/orders/{id}` 却没有 `pathParameters`，这只会匹配文本 `{id}` |
| `METHOD_TYPO`、`HEADER_NAME_TYPO` | 与标准名称相近的名称：`GTE`、`Authorisation`、`content_type` |
| `STRICT_JSON_BODY_WITH_ARRAYS` | 仅供参考：`STRICT` JSON 匹配数组时要求顺序相同且没有多余的项 |
| `INVALID_EXPECTATION`、`DUPLICATE_ID` | 在你发送的期望或文件中：会被拒绝的条目，或使用了两次的 `id`（只保留最后一个） |

遮蔽检查只有在能证明较早的期望总是胜出时才会报告某个期望，所以它可能漏掉某些情况，但绝不会报告仍可能应答的期望。它不会获取 OpenAPI 规范：OpenAPI 条目会被跳过并计数（`openApiExpectationsSkipped`）。它最多比较 100,000 对（`maxPairComparisons`），并会中止运行时间过长的正则表达式；任一限制被触及时，`shadowCheckTruncated` 为 `true`。

## 常见原因

### 末尾斜杠

`/orders` 不匹配 `/orders/`，就像订单示例中那样。让两个路径一致，或用正则表达式 `/orders/?` 同时匹配两者。当路径只相差一个末尾斜杠时，日志会加上一条 **HINT**。

### Content-Type 中的字符集

许多客户端发送 `Content-Type: application/json; charset=utf-8`；要求 `application/json` 的期望不会匹配它。可以不在匹配器中写这个头（匹配器没有提到的头可以是任何值），也可以给出完整的值，或用正则表达式（`application/json.*`）匹配。日志会加上一条 **HINT**：

```text
HINT: Content-Type base type 'application/json' matches but received value includes charset: 'application/json; charset=utf-8' - consider using a substring matcher or including the charset in the expectation
```

### 路径中的点号或其他正则表达式字符

路径是正则表达式，所以 `.`、`*`、`+`、`?`、`(`、`)`、`[` 和 `{` 都有特殊含义。`/api/v1.0/orders` 也会匹配 `/api/v1X0/orders`，因为 `.` 匹配任意字符；要表示字面的点，在 JSON 中写 `/api/v1\\.0/orders`。当带有未转义 `.` 的路径没有匹配时，日志会加上一条 **HINT**。

### 作为字符串的 JSON 请求体

以字符串给出的请求体按字符串比较：`"body": "{\"item\": \"42\"}"` 不匹配 `{"item":"42"}`，两者相差一个空格。请把 JSON 作为 JSON 来匹配，`"body": { "type": "JSON", "json": { "item": "42" } }`，在 Java 中用 `json(…)`。

### JSON 请求体如何匹配

JSON 请求体匹配器默认（`ONLY_MATCHING_FIELDS`）要求出现它所列出的字段，并忽略请求中的其他字段。数组可以按任意顺序匹配，请求的数组中允许有多余的项。匹配器列出而请求中没有的字段会导致匹配失败。若要精确比较，请设置 `"matchType": "STRICT"`。

### 大小写

请求头名称，以及请求头、cookie 和查询参数的值，匹配时不区分大小写。方法和路径同样不区分大小写，除非开启 `matchExactCase`，这会让它们变为精确匹配。字符串请求体是精确比较的：`Hello` 不匹配 `hello`。

### 编码的查询参数

查询参数在比较之前先被解码：`?q=blue%20mug` 和 `?q=blue+mug` 都匹配值 `blue mug`。

## 参考

### 端点

| 调用 | 它返回什么 |
| --- | --- |
| `PUT /mockserver/explainUnmatched` | 最近未匹配请求的最接近期望；请求体 `limit`（10）、`suggestFixes`；`narrate=true` |
| `PUT /mockserver/debugMismatch` | 每个有效期望与请求体中的请求的比较结果 |
| `PUT /mockserver/explain?correlationId=<id>` | 那个已记录的请求为什么得到这样的应答；`narrate=true`；未知 ID 返回 `404` |
| `PUT /mockserver/lint` | 有效期望或请求体中期望的问题 |
| `PUT /mockserver/retrieve?type=LOGS` | 日志；`format=LOG_ENTRIES`、`correlationId=<id>`，以及作为请求体的请求匹配器 |

### 属性

| 属性 | 默认值 | 作用 |
| --- | --- | --- |
| `closestMatchHintEnabled` | `true` | 给 `404` 添加 `x-mockserver-closest-match-hint` |
| `attachMismatchDiagnosticToResponse` | `false` | 给 `404` 一个包含最接近期望之差异的 JSON 响应体 |
| `detailedMatchFailures` | `true` | 在“didn't match”记录中包含期望值和实际值 |
| `maxLoggedMatchFailures` | `50` | 每个请求记录的“didn't match”记录条数；`-1` 表示全部 |
| `matchExactCase` | `false` | 匹配方法和路径时区分大小写 |
| `llmExplainNarrationEnabled` | `false` | 允许 `narrate=true` |
| `logLevel` | `INFO` | 在 `INFO` 级别记录每一个匹配结果；`TRACE` 还会加上各匹配器自己的细节 |

[配置](configuration.md)说明了如何设置它们，既可以在启动时，也可以在运行中的服务器上。
