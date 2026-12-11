# 用 AI 调试

<!-- languages:begin -->
[English](../../../guide/ai-debugging.md) · [Русский](../../ru/guide/ai-debugging.md) · **中文** · [Español](../../es/guide/ai-debugging.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-debugging.md: 414dba08f8b7 -->

测试失败了：被测代码本应得到库存数量，却得到了 `404`；验证说某个请求从未到达；或者一个转发的调用返回了 `502`。在助手已连接到服务器（[MCP 设置](../../../guide/mcp-setup.md)）的情况下，用你自己的话描述失败；助手会去询问服务器，服务器知道它收到的每个请求以及这样应答的原因，助手随后会报告哪个字段不同，以及怎样修改才能解决。

本页依次讲解这些失败：该问什么、助手会用服务器的哪些工具、服务器会报告什么。每个工具也有对应的 REST 端点，示例中会给出，这样你可以用 `curl` 看到同样的答案。

```mermaid
flowchart TD
    accTitle: 哪个工具对应哪种失败
    F{出了什么问题？} -->|得到 404| U[explain_unmatched_requests]
    U --> S[suggest_expectation_fix]
    F -->|得到了错误的响应| E[explain_request]
    F -->|验证失败| V[verify_request 和 retrieve_recorded_requests]
    F -->|转发得到 502| W[explain_forward_failure]
    F -->|某项设置似乎被忽略| C[diagnose_config]
```

示例围绕一个库存服务展开，其模拟方式与[快速开始](../../../guide/getting-started.md)中相同：服务器用库存数量响应 `GET /inventory/42`。

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}
```

## 我的请求为什么得到 404？

被测代码请求了带尾部斜杠的 `/inventory/42/`，得到了 `404`：

```bash status=404
curl -i http://localhost:1080/inventory/42/
```

你可以这样问：

> 我的测试从 mock-server 得到了 404。为什么？

助手会调用 [`explain_unmatched_requests`](../../../guide/mcp-tools.md#explain_unmatched_requests)。它不需要你提供任何东西：服务器按从新到旧的顺序列出最近未匹配任何期望的请求，并为每个请求给出最接近的期望、不同的字段和一条提示。通过 REST 获得的同一份报告：

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{"limit": 1}'
```

```json
{
  "unmatchedRequestCount": 1,
  "truncated": false,
  "unmatchedRequests": [
    {
      "method": "GET",
      "path": "/inventory/42/",
      "closestExpectations": [
        {
          "expectationPath": "/inventory/42",
          "expectationMethod": "GET",
          "matches": false,
          "matchedFieldCount": 18,
          "totalFieldCount": 19,
          "differingFieldCount": 1,
          "differences": {
            "path": ["  string or regex match failed expected:\n\n    /inventory/42\n\n   found:\n\n    /inventory/42/\n"]
          },
          "remediation": { "path": "check the request path" }
        }
      ],
      "totalExpectationsEvaluated": 1
    }
  ]
}
```

（此处及下文省略了 id 和时间戳。）`404` 本身在一个响应头中带有简短版本，在提问之前值得先看一眼：

```text
x-mockserver-closest-match-hint: expectation 96ae2af6-…: path did not match (…expected: /inventory/42 found: /inventory/42/ )
```

如果你知道请求内容但它从未到达服务器，或者想试一个请求，助手会改用 [`debug_request_mismatch`](../../../guide/mcp-tools.md#debug_request_mismatch)：你描述请求（方法、路径、请求头、请求体），服务器把它与每个生效的期望进行比较。MCP 资源 `mockserver://unmatched` 包含与 `explain_unmatched_requests` 相同的报告，供读取资源的助手使用。

## 修复期望

你可以这样问：

> 修复我的 mock-server 期望，让 GET /inventory/42/ 能够匹配。先给我看修改内容。

助手遵循服务器现成的提示词 `fix_my_expectation`：它调用 [`suggest_expectation_fix`](../../../guide/mcp-tools.md#suggest_expectation_fix)，为每个接近的期望提出一个能让它匹配的 JSON 补丁，把修改展示给你，仅在你同意后才用 [`raw_expectation`](../../../guide/mcp-tools.md#raw_expectation) 发送打过补丁的期望，并保留其 `id`，以便替换旧的期望。通过 REST 获得的建议：

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{"limit": 1, "suggestFixes": true}' \
  | jq '.unmatchedRequests[0].closestExpectations[0].suggestedFix'
```

```json
{
  "patch": [
    { "op": "test", "path": "/httpRequest/path", "value": "/inventory/42" },
    { "op": "replace", "path": "/httpRequest/path", "value": "/inventory/42/" }
  ],
  "patchedFields": ["path"],
  "unpatchedFields": [],
  "matchesAfterPatch": true
}
```

每处修改之前的 `test` 会让补丁在期望于此期间发生变化时失败。修复应该放在期望里还是被测代码里，由你来决定：在这里，多出的斜杠更可能是代码中的 bug。

## 为什么得到了错误的响应？

有两个期望回应库存查询：一个优先级较高的通用期望，和一个针对东部仓库的期望，后者应当表明该商品在那里缺货。

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/reset
-->

```bash status=201,200
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "GET", "path": "/inventory/.*" },
    "httpResponse": { "statusCode": 200, "body": "{\"inStock\": 3}" },
    "priority": 10
  },
  {
    "httpRequest": { "method": "GET", "path": "/inventory/42", "queryStringParameters": { "warehouse": ["east"] } },
    "httpResponse": { "statusCode": 200, "body": "{\"inStock\": 0}" }
  }
]'
curl -s "http://localhost:1080/inventory/42?warehouse=east"
```

得到的响应是 `{"inStock": 3}`。你可以这样问：

> 为什么 GET /inventory/42?warehouse=east 从 mock-server 得到了通用的库存响应？

助手用 [`retrieve_logs`](../../../guide/mcp-tools.md#retrieve_logs) 找到请求的**关联 id**（correlation id，即把服务器记录的关于同一个请求的所有内容串起来的 id），并把它传给 [`explain_request`](../../../guide/mcp-tools.md#explain_request)。服务器会说明哪个期望响应了该请求，排在它前面的每个期望为何落选（字段不同、命名空间不同、已用完、场景状态、百分比），以及它遮蔽了哪些期望。通过 REST：

```bash
ID=$(curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES" -d '{"path": "/inventory/42"}' \
  | jq -r 'map(select(.type == "RECEIVED_REQUEST")) | last | .correlationId')
curl -s -X PUT "http://localhost:1080/mockserver/explain?correlationId=$ID" | jq '.shadowedExpectations[0].explanation'
```

```text
"it also matches the request, but expectation 'e8c2bf52-…' is evaluated first because it has a higher priority (10 > 0)"
```

解决办法是给东部期望更高的优先级，或给通用期望更低的优先级。该解释是按期望当前的状态重新计算的，不会消耗任何 `times`，也不会推进任何场景；答案会说明自请求到达以来它们是否发生过变化，以及当时发生了什么（`atArrival`）。

## 我的验证为什么失败？

提问时说出验证所查找的请求：

> GET /inventory/7 的验证失败了。是我的代码发错了请求，还是验证本身有误？

提示词 `why_did_verify_fail` 会引导助手：它用 [`verify_request`](../../../guide/mcp-tools.md#verify_request) 重复该验证（若还匹配了请求头或请求体，则用 [`raw_verify`](../../../guide/mcp-tools.md#raw_verify)），用 [`retrieve_recorded_requests`](../../../guide/mcp-tools.md#retrieve_recorded_requests) 列出到达的请求，若完全没有请求到达，则用 [`get_status`](../../../guide/mcp-tools.md#get_status) 检查服务器是否在运行。失败消息的末尾是最接近的请求摘要：

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. GET /inventory/42/ differs in: path
    2. POST /inventory/42 differs in: method, path
```

验证是针对当前已记录的请求进行评估的，因此它也会计入在你的测试自身检查之后才到达的请求。[验证](../../../guide/verification.md)介绍验证本身。

## 我转发的请求为什么得到 502？

某个期望把 `/payments/...` 转发到一个没有运行的支付服务，因此调用得到 `502 Bad Gateway`。你可以这样问：

> 为什么我经由 mock-server 发往 /payments/7 的请求得到了 502？

助手调用 [`explain_forward_failure`](../../../guide/mcp-tools.md#explain_forward_failure)（提示词 `why_forward_failed` 把它与转发期望的目标串联起来）。服务器保留每次失败的转发及其查明的原因：

```json
{
  "forwardFailureCount": 1,
  "forwardFailures": [
    {
      "method": "GET",
      "path": "/payments/7",
      "statusCode": 502,
      "forwardLoopSuspected": false,
      "reason": "upstream refused the connection: check the upstream is running and listening on the port forwarded to",
      "causeNamed": true
    }
  ]
}
```

它能指出 TLS 失败、HTTP/2 错误、无法解析的名称、被拒绝和超时的连接、缺失的路由、本地端口或文件耗尽、无法到达的上游代理，以及回环到服务器自身的转发（`forwardLoopSuspected`）。失败的转发仅在日志级别为 `INFO` 或更详细时才会保留，这也是默认值。

## 我的设置生效了吗？

你可以这样问：

> 我的 mock-server 上设置了 maxExpectations 吗？它的值来自哪里？

[`diagnose_config`](../../../guide/mcp-tools.md#diagnose_config) 列出每个偏离默认值的属性，包括其值和来源（`system-property`、`properties-file`、`environment-variable`、`runtime-set`）；如果给出名称，则列出所有匹配的属性，包括默认值。拼错的 `MOCKSERVER_...` 变量会出现在 `unrecognised` 之下，并附上它可能想表示的属性。凭据始终会被屏蔽。所有属性的同一份数据：

```bash
curl -s http://localhost:1080/mockserver/config | jq '.[] | select(.name == "mockserver.maxExpectations")'
```

```json
{
  "name": "mockserver.maxExpectations",
  "value": "15000",
  "source": "default"
}
```

## 在测试运行前发现错误

有两个工具可以检查你即将依赖的内容：

- [`lint_expectations`](../../../guide/mcp-tools.md#lint_expectations) 找出永远无法匹配或永远不会应答的期望：被前面的期望遮蔽的、`times` 或存活时间为 0 的、路径缺少开头斜杠的、方法拼写错误的、id 重复的。它检查生效的期望，或你传给它的、无需存储的期望：

  ```bash
  curl -s -X PUT http://localhost:1080/mockserver/lint -d '[{
    "httpRequest": { "method": "GTE", "path": "inventory/42" },
    "httpResponse": { "statusCode": 200 }
  }]' | jq -c '.issues[] | {rule, message}'
  ```

  ```text
  {"rule":"PATH_MISSING_LEADING_SLASH","message":"never matches: request paths always start with /, so use \"/inventory/42\""}
  {"rule":"METHOD_TYPO","message":"\"GTE\" is not an HTTP method; did you mean GET?"}
  ```

- [`test_template`](../../../guide/mcp-tools.md#test_template) 针对一个示例请求渲染响应模板或转发模板，无需创建期望，并报告错误所在的行和列，或渲染为空的引用。

## 捕获真实流量

有时问题不在于服务器为何那样应答，而在于真实服务会怎样应答。让助手把服务器放在中间：

> 通过 mock-server，以 HTTPS 把 /prices/ 下的所有请求转发到 prices.example.com，并记录下来。

它会调用 [`create_forward_expectation`](../../../guide/mcp-tools.md#create_forward_expectation)；把被测代码指向服务器，运行场景，然后问：

> 给我看发往 /prices/42 的请求和响应。最后一个为什么失败了？

[`retrieve_request_responses`](../../../guide/mcp-tools.md#retrieve_request_responses) 向助手提供每个请求及真实服务发回的响应，包括状态、响应头和响应体。

LLM 客户端通过其基础 URL 指向服务器，这样每次模型调用都会被记录。以 LangChain 为例：

```python
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(model="gpt-4o", base_url="http://localhost:1080/v1", api_key="sk-...")
```

而期望把 `/v1/.*` 转发到 `api.openai.com`。LangGraph 智能体通过绑定在其节点上的模型对象发起调用，因此同样的设置也适用于它。无法更改基础 URL 的工具则改为把服务器当作 HTTPS 代理（[检查智能体流量](ai-traffic-inspection.md)）。

## 从已记录的流量到模拟

真实流量一旦被记录，就可以变成模拟，这样下次运行就不需要真实服务了：

> 把你从 /prices/ 记录到的内容变成模拟，添加之前先给我看一下。

助手以 `preview` 设为 `true` 调用 [`create_expectations_from_recorded_traffic`](../../../guide/mcp-tools.md#create_expectations_from_recorded_traffic)，把期望展示给你，然后不带 `preview` 再调用一次来添加它们。或者它使用 [`promote_recordings`](../../../guide/mcp-tools.md#promote_recordings)，后者还会屏蔽密钥，并把重复的交互合并成一个可复用的模拟。若要不先编写转发期望就进行记录，可用 [`set_operating_mode`](../../../guide/mcp-tools.md#set_operating_mode) 切换整个服务器：`SPY` 用模拟作答，并转发和记录其余请求，`CAPTURE` 转发并记录所有请求，`SIMULATE` 则回到仅使用模拟。

## 现成的提示词

服务器提供提示词（prompt），助手会把它们显示为命令（在 Claude Code 中是 `/mcp__mock-server__fix_my_expectation` 等）。每个提示词告诉助手按什么顺序调用哪些工具，并要求它分两部分作答：先是服务器报告的事实，每条都注明来自哪个工具；然后是它自己的解读，这样你就能区分两者。

| 提示词 | 参数 | 用于 |
| --- | --- | --- |
| `debug_unmatched_request` | `method`, `path` | 得到 404 的请求 |
| `fix_my_expectation` | `method`, `path` | 本应匹配某个请求却没有匹配的期望 |
| `why_did_verify_fail` | `method`, `path` | 失败的验证 |
| `why_forward_failed` | `method`, `path` | 得到 502 的转发或代理请求 |
| `create_mock_from_description` | `description` | 根据描述端点的一句话生成期望 |

[MCP 工具](../../../guide/mcp-tools.md)中有这些提示词的完整步骤。

## 怎样提问

- **说出方法和路径。** “为什么 POST /inventory/42/reservations 得到了 404？”能给助手一个筛选条件；“我的 API 坏了”则不能。
- **复现之前先重置。** “重置 mock-server，然后我再运行一次测试”能让日志里只留下你要问的那一次运行。
- **先要事实。** “在提出任何建议之前，先给我看 mock-server 返回了什么”可以避免猜测被当成服务器的回答。
- **验证修复。** 修改之后，让助手验证它所期望的请求：“验证 GET /inventory/42 恰好被收到一次。”

[匹配问题排查](../../../guide/troubleshooting-matching.md)介绍了不借助助手的同样诊断方法。
