# 智能体优化

<!-- languages:begin -->
[English](../../../guide/ai-optimisation.md) · [Русский](../../ru/guide/ai-optimisation.md) · **中文** · [Español](../../es/guide/ai-optimisation.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-optimisation.md: 2a92301e350a -->

一个能正常工作的智能体，仍可能一遍又一遍地为相同的 token 付费、向大模型询问一次查找就能回答的问题，或者重试已经做过的工作。一旦它对模型的调用经过服务器，服务器就会读取这些调用，并报告钱和可靠性花在了哪里：一个评级、它认为可挽回的开销，以及每项发现和消除该问题的修改。所有这些都由服务器根据已记录的流量、按固定规则计算得出；它自己从不调用模型。

```mermaid
sequenceDiagram
    accTitle: 从智能体已记录的调用到优化报告
    participant A as 你的智能体
    participant M as mock-server
    participant P as LLM 提供商
    participant Y as 你
    A->>M: POST /v1/chat/completions
    M->>P: 转发（或由模拟应答）
    P-->>M: 响应，连同 token 一起被记录
    M-->>A: 响应
    Y->>M: GET /mockserver/llm/optimisationReport
    M-->>Y: 评级、发现项和修复建议
```

示例围绕一个库存助手展开：一个智能体借助一个模型、一条系统提示词和两个工具，回答“商品 42 还有多少库存？”。

## 捕获智能体的调用

有两类流量会被计入，可以混合使用：

- **真实调用**，被转发或代理到提供商。按[检查智能体流量](ai-traffic-inspection.md)所示，让智能体经过服务器：作为 HTTPS 代理，或把智能体的基础 URL 指向服务器。
- **模拟调用**，由 LLM 期望应答（[LLM 响应模拟](../../../guide/llm-response-mocking.md)）。适合用来试用报告，或度量你编写好的一段对话。

服务器根据提供商的 API 路径识别对模型的调用，不论主机是什么。下面对模拟的 OpenAI 模型的三次调用，每次都发送相同的系统提示词和相同的两个工具，而智能体从未使用其中任何一个：

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/reset
-->

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": { "text": "Item 42 has 3 in stock.", "usage": { "inputTokens": 1200, "outputTokens": 20 } }
  }
}'
for i in 1 2 3; do
  curl -s -o /dev/null http://localhost:1080/v1/chat/completions -H 'Content-Type: application/json' -d '{
    "model": "gpt-4o",
    "messages": [
      { "role": "system", "content": "You are the stock assistant of a hardware shop. Answer in one sentence and name the warehouse you checked." },
      { "role": "user", "content": "How many of item 42 are in stock?" }
    ],
    "tools": [
      { "type": "function", "function": { "name": "check_stock", "description": "Stock level of an item",
        "parameters": { "type": "object", "properties": { "sku": { "type": "string" } } } } },
      { "type": "function", "function": { "name": "get_price", "description": "Current price of an item",
        "parameters": { "type": "object", "properties": { "sku": { "type": "string" } } } } }
    ]
  }'
done
```

若要度量真实的智能体，请用你自己的提供商密钥让它经过服务器运行。无界面运行 OpenCode 是获得真实会话的快捷办法；它会调用提供商、花钱，而且每次都不同：

```sh nocheck
docker run -d --rm --name mock-server -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1 --proxy-setup
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
HTTPS_PROXY=http://localhost:1080 NODE_EXTRA_CA_CERTS=$PWD/mock-server-ca.pem \
  ANTHROPIC_API_KEY=... opencode run "Which files in this repository define HTTP handlers?"
```

它无法在示例检查中运行：需要 Docker、密钥和网络。完整脚本、对 CA 的处理方式以及 `--proxy-setup` 的作用，见[检查智能体流量](ai-traffic-inspection.md)。

## 获取报告

**报告**（brief）是一份可粘贴到任何 LLM 中的 Markdown 文档：开头是一条指示，让模型扮演成本优化专家，随后是该模型提出修改建议所需的全部内容。

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=markdown" | sed -n '1,9p'
```

```text
> You are an LLM cost-optimisation expert. Below is a captured agent run that was proxied through MockServer. Identify concrete ways to reduce inference cost by (1) tightening or caching prompts, (2) moving deterministic logic out of the model into tools, and (3) moving logic into HTTP or MCP endpoints. For each opportunity, estimate the token and cost saving and show the change. Prioritise the highest-saving, lowest-risk changes first.

## Verdict

- Grade: F
- Grade F — an estimated 96% of spend ($0.01) is recoverable across 5 findings (3 medium, 2 low).
- Est. $0.0092 (96% of spend) / 2,400 tokens recoverable
- Cache hit rate: 0%
- One-shot rate: 33%
```

它的各个部分依次为：

1. 给模型的指示；
2. **结论**：评级、可挽回的开销和 token、缓存命中率、一次成功率；
3. **运行摘要**：提供商、模型、调用次数、输入、输出、缓存和推理 token、估算成本、延迟、工具调用；
4. **调用表**：模型、token、成本、延迟、工具、结束原因。转发调用的延迟是提供商耗费的时间，流式调用则是整个流的持续时间；对于模拟调用，或无法测得时间的情况，则为 `0`；
5. **发现的优化机会**，每项都带有受影响的调用、估算的节省、建议和修复方法；
6. **对话和工具定义**的附录，已做脱敏，作为具体修改的素材。

同样的报告可以通过助手使用工具 [`export_optimisation_report`](../../../guide/mcp-tools.md#export_optimisation_report) 得到，也可以从仪表盘的 **LLM Optimise** 页面得到，该页面显示结论、总计、发现项和调用，并能把报告或结论复制到剪贴板，或下载 JSON。

## 结论

评级回答一个问题：这些发现能节省多少开销？

| 评级 | 开销中可挽回的比例 |
| --- | --- |
| A | 低于 10% |
| B | 10% 到 25%，或低于 10% 但有高严重度的发现 |
| C | 25% 到 40% |
| D | 40% 到 55% |
| F | 高于 55% |

可挽回的开销对每次调用只计一次，取任何发现为其带来的最大节省，因此永远不会超过这次运行的花费。它是根据服务器的价格表做出的估算，该价格表可能落后于提供商的价格；请把它当作一个方向来看待。

报告开头有两个比率：

- **缓存命中率**：提供商从其缓存中提供的输入 token 所占的比例。在重复发送提示词的运行中低于 50%，通常意味着缓存没有开启。
- **一次成功率**：不属于重试的调用所占的比例。重复了前面三次调用中任意一次的调用算作重试。这里第二次和第三次调用重复了第一次，所以该比率是 33%。

## 发现项

服务器查找九种模式，并报告找到的那些，按紧急程度排序（严重度和受影响的调用数）。示例中找到了五项：

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq -r '.signals[] | "\(.severity) \(.id): \(.title)"'
```

```text
MEDIUM REPEATED_SYSTEM_PROMPT: Identical 27-token system prompt resent on all 3 calls
MEDIUM DUPLICATE_CONSECUTIVE_CALL: Duplicate consecutive calls detected (likely retries)
MEDIUM LOW_CACHE_HIT_RATE: Low cache hit rate (0%) on a repeated 54-token cacheable prefix
LOW MODEL_OVERSPEND: Over-powered model on 3 trivial calls (`gpt-4o` → `gpt-4.1-nano`)
LOW UNUSED_TOOL_SCHEMA: Unused tool schema re-sent on 3 calls (246 wasted tokens)
```

其中五项关乎 token 和金钱；四项关乎智能体的构建方式，更合理的设计自然会带来节省。

| 发现项 | 类别 | 严重度 | 触发条件 | 修复方法 |
| --- | --- | --- | --- | --- |
| `REPEATED_SYSTEM_PROMPT` | 成本 | 高，或中 | 同一条系统提示词在两次或更多调用中发出；当它有 1,000 个 token 或更多且发送三次或更多时为高 | 提示词缓存（对 Anthropic 会给出 `cache_control` 代码片段），或为静态部分使用检索工具 |
| `LARGE_STATIC_CONTEXT_RESENT` | 成本 | 高 | 一个 2,000 个 token 或更多的块在两次或更多调用中被重复发送 | 缓存它，或在需要时用工具获取 |
| `LOW_CACHE_HIT_RATE` | 成本 | 高，或中 | 前缀被重复，但命中缓存的输入 token 不足 50%；当有 2,000 个或更多未缓存 token 且命中率低于 20% 时为高 | Anthropic：在系统块上设置 `cache_control: {type: ephemeral}`；OpenAI 和 Gemini 在前缀保持逐字节相同且位于最前面时会自动缓存 |
| `OUTPUT_TOKEN_BLOAT` | 成本 | 低 | 某次调用的输出达到 1,500 个 token 或更多，或为本次运行中位数的三倍 | `max_tokens`，或更严格的 `response_format` 或 JSON 模式 |
| `MODEL_OVERSPEND` | 成本 | 低 | 两次或更多调用给出简短答案（少于 256 个 token），没有工具或推理，且所用模型比该提供商最便宜的模型至少贵 30% | 改用更便宜的模型，修复建议中会指明 |
| `DETERMINISTIC_TOOL_CALL` | 设计 | 中 | 同一个工具在两次或更多调用中以相同参数被调用，并给出相同结果 | 直接调用该端点，把结果交给模型；会给出一个用于桩替代它的期望 |
| `OVERSIZED_TOOL_RESULT` | 设计 | 中 | 工具返回 1,000 个 token 或更多，之后每一轮都会重复发送 | 只返回模型需要的字段 |
| `UNUSED_TOOL_SCHEMA` | 设计 | 中，或低 | 工具在两次或更多调用中被定义却从未被调用；当它们在整个运行中浪费 1,000 个 token 或更多时为中 | 删除它们，或只发给会用到它们的轮次 |
| `DUPLICATE_CONSECUTIVE_CALL` | 可靠性 | 中 | 路径、模型、消息数、系统提示词和输入大小都相同的连续调用 | 去重，并且只对瞬时错误重试，且带退避 |

JSON 中的每项发现都有 `id`、`severity`、`title`、`detail`、`affectedCalls`、`estimatedSavingUsd`、`estimatedWastedInputTokens`、`recommendation`、`urgency` 和 `fix`（`summary`、`action` 以及一个指向更多信息的链接）。

## 把确定性步骤移出模型

`DETERMINISTIC_TOOL_CALL` 和 `UNUSED_TOOL_SCHEMA` 在追问：某个步骤究竟是否属于模型。

- 一个总是以相同参数被调用、给出相同答案的工具，只是模型转述的一次查找：用户所指商品的库存、某个配置值、今天的营业时间。请在智能体的代码中调用该端点，并把结果交给模型。智能体省去了一次模型往返，连同其延迟、成本，以及做出不同选择的可能。要测试新的路径，可用修复建议给出的期望来桩替代该端点。
- 一个在每次调用中都被定义却从未使用的工具，每次都消耗 token，还给模型多了一个选错的机会。请删除它，或只发给可能需要它的轮次。

报告只能看到流量。在这次运行中是确定性的调用，不一定在每次运行中都是；报告既不读取智能体的代码，也不读取它的提示词文件：请把一项发现当作一个问题，用你对该智能体的了解来回答。

## 比较两次运行

修改之后，比较修改前后的两次运行。`PUT /mockserver/llm/diffRuns` 会重建每次运行的对话，规范化提示词（空白、JSON 键顺序、id 和时间戳），并报告新增、删除或更改的消息，新增或删除的工具调用，以及 token 和成本的变化：

```bash
curl -s -X PUT http://localhost:1080/mockserver/llm/diffRuns -d '{
  "before": { "session": "host:localhost" },
  "after": { "session": "host:localhost" }
}' | jq '{promptChanged, tokenDelta: .tokenDelta.inputTokensDelta}'
```

```json
{
  "promptChanged": false,
  "tokenDelta": 0
}
```

每次运行像报告一样，通过 `session`、`host` 和 `provider` 选择。上面的调用发往 `localhost`，所以两者都是会话 `host:localhost`，没有任何变化；被代理到 OpenAI 的运行是 `host:api.openai.com`。[`diff_agent_runs`](../../../guide/mcp-tools.md#diff_agent_runs) 展示了一个系统提示词发生了变化的运行。这里服务器同样不调用任何模型，并会对看起来像凭据的文本做脱敏。

## 导出数据

同一份报告还有其他格式，用 `format` 选择：

| `format` | 内容 | 类型 |
| --- | --- | --- |
| `json`（默认） | 报告：`session`、`totals`、`calls`、`signals`、`verdict`、`redaction` | `application/json` |
| `markdown` | 报告（brief） | `text/markdown` |
| `csv` | 每次调用一行（提供商、模型、四项 token 计数、成本、延迟、工具调用、结束原因），然后是总计和结论 | `text/csv` |
| `openai-evals` | JSONL 数据集：每次调用一条 `{"input": [...messages], "ideal": "...answer"}` | `application/x-ndjson` |
| `fine-tune` | JSONL 数据集：每次调用一条 `{"messages": [...]}` | `application/x-ndjson` |
| `promptfoo` | 一个 promptfoo 测试套件，`{"tests": [...]}` | `application/json` |

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq .verdict
```

```json
{
  "costIsEstimated": false,
  "grade": "F",
  "highCount": 0,
  "lowCount": 2,
  "mediumCount": 3,
  "rationale": "Grade F — an estimated 96% of spend ($0.01) is recoverable across 5 findings (3 medium, 2 low).",
  "savingFractionOfSpend": 0.9583,
  "totalEstimatedSavingUsd": 0.0092,
  "totalWastedInputTokens": 2400
}
```

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=csv" | head -4
```

```text
index,provider,model,input_tokens,output_tokens,cached_input_tokens,reasoning_tokens,estimated_cost_usd,cost_is_estimated,latency_ms,tool_calls,finish_reason
0,OPENAI,gpt-4o,1200,20,0,0,0.003200,false,0,0,stop
1,OPENAI,gpt-4o,1200,20,0,0,0.003200,false,0,0,stop
2,OPENAI,gpt-4o,1200,20,0,0,0.003200,false,0,0,stop
```

这些数据集把已记录的会话变成评估和微调数据：提示词取自每个请求，期望的答案取自其响应。

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=openai-evals" | head -1 | jq -c '.ideal'
```

```text
"Item 42 has 3 in stock."
```

当提供商没有报告 token 用量、服务器根据文本本身统计 token 时，`costIsEstimated` 为 `true`。

## 哪些内容会被脱敏

每种格式都会略去 `Authorization`、`x-api-key`、`api-key`、`Cookie`、`Set-Cookie` 和 `Proxy-Authorization` 的值，以及 `fixtureBodyRedactFields` 中列出的 JSON 请求体字段的值。数据集还会对形似密钥的文本（`sk-…` 密钥、AWS 密钥、bearer 令牌）做脱敏。报告会说明它脱敏了什么：

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq -c .redaction
```

```json
{"applied":true,"redactedHeaders":["api-key","Authorization","Cookie","Proxy-Authorization","Set-Cookie","x-api-key"]}
```

提示词和工具结果中的其他文本保持原样。把报告粘贴到你所在组织之外的 LLM 之前，请先通读一遍。

## 参考

`GET /mockserver/llm/optimisationReport` 是控制面端点，CORS 已开放，因此其他主机或端口上的仪表盘可以调用它。如果没有记录任何 LLM 流量，它会返回 `200` 和一份空报告，或一份说明此情况的报告。

| 查询参数 | 含义 | 默认值 |
| --- | --- | --- |
| `format` | `json`、`markdown`、`csv`、`openai-evals`、`fine-tune` 或 `promptfoo` | `json` |
| `session` | 一个会话：`host:api.openai.com`，或直接用主机名；当对话期望按会话隔离时，则为它们的键 | 所有 LLM 流量 |
| `host` | 只包含发往此主机的调用 | 所有主机 |
| `provider` | 只包含此提供商，按路径所显示的为准：`OPENAI`、`OPENAI_RESPONSES`、`ANTHROPIC`、`GEMINI`、`BEDROCK`、`AZURE_OPENAI`、`OLLAMA` 及其他 | 所有提供商 |

`PUT /mockserver/llm/diffRuns` 接受 `before` 和 `after`（各为 `{ "session", "host", "provider" }`）以及可选的 `normalization`。

| 属性 | 默认值 | 含义 |
| --- | --- | --- |
| [`llmOptimisationMaxCalls`](configuration.md) | `200` | 报告读取的最近调用数；运行较长时调大，想让报告适配模型上下文时调小 |
| [`fixtureBodyRedactFields`](configuration.md) | 空 | 在此处和已记录的夹具中被脱敏的 JSON 请求体字段，以逗号分隔 |
