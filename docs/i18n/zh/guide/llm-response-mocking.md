# 模拟 LLM 响应

<!-- languages:begin -->
[English](../../../guide/llm-response-mocking.md) · [Русский](../../ru/guide/llm-response-mocking.md) · **中文** · [Español](../../es/guide/llm-response-mocking.md)
<!-- languages:end -->
<!-- translation of docs/guide/llm-response-mocking.md: c99254a309d2 -->

调用大语言模型的应用很难针对真实 API 测试：每次调用都很慢、要花钱，而且每次的回答都不一样。mock-server 替模型作答。你用一种对所有提供方通用的格式描述一次
completion，服务器就以你的代码所对接提供方的传输格式把它发出去（OpenAI、Anthropic、Gemini、Bedrock、Ollama 等），
包括标头、JSON 结构和流式分帧。你的代码自带的 SDK 会把它当作真实应答来读取。

```mermaid
sequenceDiagram
    accTitle: 针对被模拟 LLM 的智能体测试
    participant T as 你的测试
    participant M as mock-server
    participant A as 被测智能体
    T->>M: PUT /mockserver/expectation (httpLlmResponse)
    T->>A: 提问 "Is item 42 in stock?"
    A->>M: POST /v1/chat/completions
    M-->>A: 工具调用 check_stock(42)
    A->>M: POST /v1/chat/completions，附带工具结果
    M-->>A: "Item 42 has 3 in stock."
```

示例测试一个商店助手：一个回答库存问题的智能体，它会调用 `check_stock` 工具。

## 回答 chat completion

带有 `httpLlmResponse` 的期望会像模型一样作答。`provider` 选择传输格式；`completion` 是模型所说的内容。
把被测代码的 API 基础 URL 指向 `http://localhost:1080`：

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.LlmMockBuilder.llmMock;
import static org.mockserver.model.Completion.completion;
import static org.mockserver.model.Provider.OPENAI;
import static org.mockserver.model.Usage.usage;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

llmMock("/v1/chat/completions")
    .withProvider(OPENAI)
    .withModel("gpt-4o")
    .respondingWith(
        completion()
            .withText("Item 42 is in stock: 3 left.")
            .withStopReason("stop")
            .withUsage(usage().withInputTokens(12).withOutputTokens(9))
    )
    .applyTo(mockServer);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');
const { llmMock, completion, usage, Provider } = require('mockserver-client/llm');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockWithLLM(
  llmMock('/v1/chat/completions')
    .withProvider(Provider.OPENAI)
    .withModel('gpt-4o')
    .respondingWith(
      completion()
        .withText('Item 42 is in stock: 3 left.')
        .withStopReason('stop')
        .withUsage(usage().withInputTokens(12).withOutputTokens(9))
    )
);
```

**Python**

```python
from mockserver import MockServerClient, Provider, completion, llm_mock, usage

mock_server = MockServerClient("localhost", 1080)

llm_mock("/v1/chat/completions").with_provider(Provider.OPENAI).with_model("gpt-4o").responding_with(
    completion(text="Item 42 is in stock: 3 left.", stop_reason="stop", usage=usage(12, 9))
).apply_to(mock_server)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "text": "Item 42 is in stock: 3 left.",
      "stopReason": "stop",
      "usage": { "inputTokens": 12, "outputTokens": 9 }
    }
  }
}'
```

<!-- /tabs -->

智能体的请求会得到一个 Chat Completions 应答，带有 SDK 期望的 `id`、`object` 和 `created` 字段：

```bash
curl -s http://localhost:1080/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model": "gpt-4o", "messages": [{"role": "user", "content": "Is item 42 in stock?"}]}'; echo
```

```text
{"id":"chatcmpl-626b0850dd5d490abedf6b4114cfe","object":"chat.completion","created":1796163628,"model":"gpt-4o","choices":[{"index":0,"message":{"role":"assistant","content":"Item 42 is in stock: 3 left."},"logprobs":null,"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":9,"total_tokens":21}}
```

同一个 completion 配上 `"provider": "ANTHROPIC"`，在 `POST /v1/messages` 上就是一个 Messages API 应答。`stopReason`
会被转换成各提供方自己的值，因此一个 completion 适用于所有提供方：`stop` 对 Anthropic 是 `end_turn`，`length` 对
Anthropic 和 Bedrock InvokeModel 是 `max_tokens`，对 Gemini 是 `MAX_TOKENS`，对 Ollama 是 `done_reason: "length"`。

## 选择提供方

| `provider` | 通常调用的路径 | 格式 |
| --- | --- | --- |
| `OPENAI` | `/v1/chat/completions` | Chat Completions |
| `OPENAI_RESPONSES` | `/v1/responses` | Responses API |
| `ANTHROPIC` | `/v1/messages` | Messages API |
| `GEMINI` | `/v1beta/models/{model}:generateContent` | Gemini |
| `BEDROCK` | `/model/{model}/converse`、`/converse-stream`、`/invoke`、`/invoke-with-response-stream` | Converse 或 InvokeModel，按路径而定（[见下](#aws-bedrock)） |
| `AZURE_OPENAI` | `/openai/deployments/{deployment}/chat/completions` | Chat Completions |
| `OLLAMA` | `/api/chat`、`/api/generate` | Ollama |
| `MISTRAL`、`XAI`、`DEEPSEEK`、`ORCAROUTER` | `/v1/chat/completions` | Chat Completions |
| `GROQ` | `/openai/v1/chat/completions` | Chat Completions |
| `OPENROUTER` | `/api/v1/chat/completions` | Chat Completions |
| `COHERE`、`VOYAGE` | `/v2/rerank`、`/v1/rerank` | 仅 rerank（[对文档重排序](#对文档重排序)） |

与 OpenAI 兼容的提供方使用与 `OPENAI` 相同的响应体，外加各自增加的内容（见下）。它们共用一个路径，因此区分它们的是被调用的主机：
选择与你所替代的服务同名的值。当服务器代理真实流量时，也正是它把该流量归为该提供方的 LLM 流量，并按其价格计费。

各提供方增加的内容：

- **Ollama。** `/api/generate` 把文本放在顶层的 `response` 字段中。没有提示词（或 `messages` 列表为空）的请求只加载模型，
  得到 Ollama 的空回复，其 `done_reason` 为 `"load"`，当 `keep_alive` 为 `0` 时为 `"unload"`。最后一条消息总有 `done_reason`，
  除非设置了最大 token 值，否则为 `stop`；流式时，工具调用出现在它之前的消息中，最后一条只含停止原因和 token 数。
- **OpenRouter。** 每个选项都有 `finish_reason`（`stop`、`length`、`tool_calls` 或 `content_filter` 之一）和
  `native_finish_reason`（底层模型自己的值）：把 `stopReason` 设为该值（Gemini 模型用 `STOP`，Claude 模型用 `end_turn`）。
  没有 `stopReason` 时两者相同。在流中，`native_finish_reason` 在带有 `finish_reason` 的那个数据块之前一直是 `null`。
- **DeepSeek** 增加 `prompt_cache_hit_tokens`、`prompt_cache_miss_tokens`、始终有的 `prompt_tokens_details.cached_tokens`，
  并在响应和每个数据块上增加 `system_fingerprint`。**xAI** 不把推理 token 计入 `completion_tokens`，而是加到 `total_tokens` 上。
  **Groq** 增加 `queue_time`、`prompt_time`、`completion_time` 和 `total_time`（设置了流式物理参数时由其得出，否则为 `0`）
  以及 `x_groq` 请求 id。**OpenRouter** 在服务器知道模型价格时增加 `cost`，并增加 `is_byok`。completion 的 `reasoningText`
  对 DeepSeek 和 xAI 是 `reasoning_content`，对 Groq 和 OpenRouter 是 `reasoning`。

### AWS Bedrock

`BEDROCK` 同时应答两种 Bedrock API，由请求路径的结尾决定：

| 路径结尾 | 应答 |
| --- | --- |
| `/converse` | Converse：`output.message.content[]`、`stopReason`、带 `totalTokens` 的 `usage`、`metrics.latencyMs`；对每个模型都相同；工具调用为 `toolUse` 块 |
| `/converse-stream` | ConverseStream，AWS 事件流（`application/vnd.amazon.eventstream`）：`messageStart`、`contentBlockStart`（工具调用）、`contentBlockDelta`、`contentBlockStop`、`messageStop`，以及带 `usage` 和 `metrics` 的 `metadata` |
| `/invoke` | 面向 Claude 的 InvokeModel：Anthropic Messages 响应体，带 `"container": null`，没有 `diagnostics` |
| `/invoke-with-response-stream` | 事件流，其 `chunk` 事件把 Anthropic 流事件包装为 `{"bytes": "<base64>"}`；最后一个 `message_stop` 带有 `amazon-bedrock-invocationMetrics`（token 数、设置了时的缓存数、`invocationLatency` 和 `firstByteLatency`） |

在其他路径上（例如网关的路径），由请求体决定：形如 `{"text": "..."}` 的内容块，或 `inferenceConfig` 或 `toolConfig` 字段，得到 Converse；其他一律得到 InvokeModel。

- 在 Converse 中，`totalTokens` 是 `inputTokens + outputTokens` 再加缓存数，缓存数以 `cacheReadInputTokens` 和
  `cacheWriteInputTokens` 报告；`metrics.latencyMs` 为 `0`（要模拟延迟，请使用流式物理参数或延迟）。`stopReason` 会变成 AWS
  接受的值：`refusal` 变为 `content_filtered`，未知值变为 `end_turn`。
- 非流式的 InvokeModel 应答带有 `X-Amzn-Bedrock-Input-Token-Count`，对 completion 还有 `X-Amzn-Bedrock-Output-Token-Count`；
  `usage` 中有缓存数时，还有 `X-Amzn-Bedrock-Cache-Read-Input-Token-Count` 和 `X-Amzn-Bedrock-Cache-Write-Input-Token-Count`
  （未设置的为 `0`）。Converse 和流式应答没有这些标头。
- 对话谓词读取 Converse 请求：`system` 文本，以及 `messages[].content[]` 中的文本、图像、`toolUse` 和 `toolResult` 块。
- 混沌遵循 API：内容过滤拦截在 Converse 上是 `stopReason: content_filtered`，在 InvokeModel 上是 Anthropic 拒答；注入的错误使用 AWS 错误响应体，
  例如 `429` 对应 `{"__type": "ThrottlingException", ...}`。
- [仪表板](dashboard.md)把两种 API 都显示为 Bedrock，带有消息、回复和 token；对 Claude 和 Nova 之外模型的 InvokeModel 调用不显示回复或 token。

## 流式应答

在 completion 上设置 `"streaming": true`，应答就会以提供方自己的分帧作为流发出：多数用 SSE，Ollama 用 NDJSON，Bedrock 用 AWS 事件流。
Gemini 跟随请求：带 `?alt=sse` 的 `streamGenerateContent` 得到 SSE，不带则得到数据块的 JSON 数组。流式在期望上设置；
向非流式期望请求流的请求会得到一个 JSON 应答。这个期望只匹配请求流的请求（通过它的请求体匹配器），其 `priority` 使它排在上面那个之前：

```bash status=201,200
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/v1/chat/completions", "body": { "type": "JSON", "json": { "stream": true } } },
  "priority": 1,
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "text": "Item 42 is in stock: 3 left.",
      "streaming": true,
      "streamingPhysics": {
        "timeToFirstToken": { "timeUnit": "MILLISECONDS", "value": 200 },
        "tokensPerSecond": 50,
        "jitter": 0.1,
        "seed": 42
      }
    }
  }
}'
curl -i http://localhost:1080/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model": "gpt-4o", "stream": true, "messages": [{"role": "user", "content": "Is item 42 in stock?"}]}'
```

`streamingPhysics` 设置节奏，用于测试加载指示器、超时和背压（back-pressure）：

| 字段 | 含义 |
| --- | --- |
| `timeToFirstToken` | 第一个数据块之前的延迟 |
| `tokensPerSecond` | 速率，`1` 到 `10000` |
| `jitter` | 每个间隔可偏离速率的幅度，`0.0` 到 `1.0` |
| `seed` | 使间隔在多次运行之间重复 |
| `subwordStreaming` | `true`（默认）：小的子词数据块，如真实模型的流式输出；`false`：每个词一个数据块 |

**流中的 usage。** `OPENAI`、`AZURE_OPENAI`、`XAI` 和 `ORCAROUTER` 只有在请求带 `"stream_options": {"include_usage": true}` 时才在流中发送 `usage`：
此时每个数据块都有 `"usage": null`，`[DONE]` 之前的最后一个数据块有空的 `choices` 和各项计数。`MISTRAL` 和 `DEEPSEEK` 不需请求就把 `usage`
放在带 `finish_reason` 的数据块上（DeepSeek 在被请求时，会在其他数据块上加 `"usage": null`），`GROQ` 把它放在那里的 `x_groq.usage` 中，
而 `OPENROUTER` 总是以一个 usage 数据块结尾，其唯一的选项带有空的 `delta` 并重复 `finish_reason`。非流式应答总是带有 `usage`。

在 Java 中，用 `completion().streaming().withStreamingPhysics(timeToFirstToken(200, MILLISECONDS), tokensPerSecond(50),
jitter(0.1))`，工厂方法来自 `org.mockserver.client.Llm`；其他客户端有 `streaming()`（Python：`streaming_on()`）和 `withStreamingPhysics`。

## 调用工具

completion 上的 `toolCalls` 使模型调用工具。工具调用的 `id` 是智能体连同结果一起发回的内容；省略它，服务器会按提供方的形式生成一个（此时 Gemini 和 Ollama 不发送 id）：

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "toolCalls": [ { "id": "call_1", "name": "check_stock", "arguments": "{\"sku\": \"42\"}" } ],
      "stopReason": "tool_use"
    }
  }
}
```

| 提供方 | id 的位置 |
| --- | --- |
| `OPENAI` 及兼容者、`OLLAMA` | `tool_calls[].id` |
| `ANTHROPIC`、`BEDROCK` InvokeModel | `tool_use` 块的 `id` |
| `BEDROCK` Converse | `toolUseId` |
| `GEMINI` | `functionCall.id` |
| `OPENAI_RESPONSES` | `call_id` |

- `toolChoice`（`auto`、`none`、`required` 或工具名）模拟请求的 `tool_choice`；设为 `required` 且有工具调用时，无论是否流式，`finish_reason` 都是 `tool_calls`。
- 对 `OPENAI_RESPONSES`，工具调用是一个 `function_call` 项，带有项 `id`（`fc_…`）和 `call_id`（`call_…`，或你设置的 `id`）。
  结果以带该 `call_id` 的 `function_call_output` 返回，即使下一个请求只发送结果和 `previous_response_id` 也是如此。流式时，参数出现在
  `response.function_call_arguments.delta` 事件中，像文本一样被拆分并控制节奏，`response.completed` 带有完整的响应；
  其他提供方把工具调用的参数一次性发送。

## 编排一段对话

智能体会多次调用模型，每次调用都应得到下一个回答。有两样东西决定由哪个期望应答一次调用：**对话谓词**，它查看请求中的消息；以及[场景](../../../guide/stateful-scenarios.md)，
它在每一轮之后前进。从空的服务器开始，这样上面的期望就不会先作答：

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

这里第一次调用得到工具调用，携带工具结果的那次调用得到最终回答：

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.Llm.conversation;
import static org.mockserver.client.Llm.toolUse;

conversation()
    .withPath("/v1/chat/completions")
    .withProvider(OPENAI)
    .withModel("gpt-4o")
    .turn()
        .whenLatestMessageContains("stock")
        .respondingWith(
            completion()
                .withToolCall(toolUse("check_stock").withId("call_1").withArguments("{\"sku\": \"42\"}"))
                .withStopReason("tool_use")
        )
    .andThen()
    .turn()
        .whenContainsToolResultFor("check_stock")
        .respondingWith(completion().withText("Item 42 has 3 in stock."))
    .applyTo(mockServer);
```

**JavaScript**

```javascript
const { conversation, toolUse } = require('mockserver-client/llm');

await mockServer.mockWithLLM(
  conversation()
    .withPath('/v1/chat/completions')
    .withProvider(Provider.OPENAI)
    .withModel('gpt-4o')
    .turn()
      .whenLatestMessageContains('stock')
      .respondingWith(
        completion()
          .withToolCall(toolUse('check_stock').withId('call_1').withArguments('{"sku": "42"}'))
          .withStopReason('tool_use')
      )
    .andThen()
    .turn()
      .whenContainsToolResultFor('check_stock')
      .respondingWith(completion().withText('Item 42 has 3 in stock.'))
);
```

**Python**

```python
from mockserver import conversation, tool_use

(
    conversation()
    .with_path("/v1/chat/completions")
    .with_provider(Provider.OPENAI)
    .with_model("gpt-4o")
    .turn()
    .when_latest_message_contains("stock")
    .responding_with(
        completion(stop_reason="tool_use").with_tool_call(tool_use("check_stock", '{"sku": "42"}', "call_1"))
    )
    .and_then()
    .turn()
    .when_contains_tool_result_for("check_stock")
    .responding_with(completion(text="Item 42 has 3 in stock."))
    .apply_to(mock_server)
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
    "scenarioName": "stock-agent",
    "scenarioState": "Started",
    "newScenarioState": "turn_1",
    "httpLlmResponse": {
      "provider": "OPENAI",
      "model": "gpt-4o",
      "completion": {
        "toolCalls": [ { "id": "call_1", "name": "check_stock", "arguments": "{\"sku\": \"42\"}" } ],
        "stopReason": "tool_use"
      },
      "conversationPredicates": { "latestMessageContains": "stock" }
    }
  },
  {
    "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
    "scenarioName": "stock-agent",
    "scenarioState": "turn_1",
    "newScenarioState": "done",
    "httpLlmResponse": {
      "provider": "OPENAI",
      "model": "gpt-4o",
      "completion": { "text": "Item 42 has 3 in stock." },
      "conversationPredicates": { "containsToolResultFor": "check_stock" }
    }
  }
]'
```

<!-- /tabs -->

构建器所做的就是 REST 标签页所写明的：每一轮一个期望，处于它们自己的场景中（生成的名称），每一轮都使它前进：`Started`、`turn_1`、`turn_2` …… 最后一轮之后是 `__done`。
按智能体的两次调用依次发送：

```bash
curl -s http://localhost:1080/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model": "gpt-4o", "messages": [{"role": "user", "content": "Is item 42 in stock?"}]}' | jq -c '.choices[0].message.tool_calls'
curl -s http://localhost:1080/v1/chat/completions -H 'Content-Type: application/json' -d '{
  "model": "gpt-4o",
  "messages": [
    { "role": "user", "content": "Is item 42 in stock?" },
    { "role": "assistant", "tool_calls": [ { "id": "call_1", "type": "function", "function": { "name": "check_stock", "arguments": "{\"sku\": \"42\"}" } } ] },
    { "role": "tool", "tool_call_id": "call_1", "content": "{\"inStock\": 3}" }
  ]
}' | jq -r '.choices[0].message.content'
```

```text
[{"id":"call_1","type":"function","function":{"name":"check_stock","arguments":"{\"sku\": \"42\"}"}}]
Item 42 has 3 in stock.
```

### 对话谓词

`httpLlmResponse` 上的 `conversationPredicates` 查看请求中的对话，按提供方的格式解码；设置的所有谓词都必须成立：

| 谓词 | 成立条件 |
| --- | --- |
| `turnIndex` | 到目前为止助手的轮数等于它（从 `0` 起） |
| `latestMessageContains` | 最后一条消息包含此文本 |
| `latestMessageMatches` | 最后一条消息匹配此正则表达式 |
| `latestMessageRole` | 最后一条消息具有此角色，例如 `user` 或 `tool` |
| `containsToolResultFor` | 对话中有此工具的结果 |
| `semanticMatchAgainst` | 由模型判断最后一条消息是否表达这个意思；除非设置了 `llmSemanticMatchingEnabled` 并配置了模型，否则关闭，且永远不是确定性的：用于探索，不用于 CI |

提示词是在运行时组装的，因此精确文本很脆弱。`normalization` 在比较之前转换消息：`{"collapseWhitespace": true, "lowercase": true, "sortJsonKeys": true}`。

带图像或音频的请求会被识别：OpenAI 风格的 `image_url` 或 `input_audio` 部分算作图像或音频片段（提供方给出时附带其媒体类型或格式），
因此谓词可以测试某条消息是否带有它们。媒体本身不会保存，也不会生成任何图像或音频。

### 让会话相互隔离

当多个智能体或测试线程共用一个服务器时，每段对话都需要自己的状态。以请求的标头、查询参数或 cookie 作为场景的键：每个值于是各自经过自己的那些轮次。
在构建器中，在第一个 `turn()` 之前调用 `isolateBy(Llm.header("x-session-id"))`（还有 `queryParameter`、`cookie`；Python 中是
`isolate_by(header("x-session-id"))`）。在 JSON 中，键是场景名称的一部分，`<name>__iso=<kind>:<name of the value>`，其中 kind 为 `header`、`query_parameter` 或 `cookie`：

```json
{ "scenarioName": "stock-agent__iso=header:x-session-id" }
```

场景列表把每个会话显示为 `stock-agent__iso=header:x-session-id[a]`。没有该值的请求与其他没有该值的请求共用一个状态。
MCP 工具 `create_llm_conversation` 以 `"isolateBy": {"source": "header", "name": "x-session-id"}` 接受同样的设置。

## 返回嵌入向量

用 `embedding` 代替 `completion`，会以每个输入一个向量的形式（按发送顺序）应答嵌入请求。使用 `deterministicFromInput` 时，对于相同的 `seed` 和维度，
相同的文本每次、在每个提供方上都得到相同的单位长度向量；向量来自输入的词和字符 n-gram，因此共享词语的文本比无关文本的余弦相似度更高，检索代码可以离线对文档排序。

```bash status=201,200
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/v1/embeddings" },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "text-embedding-3-small",
    "embedding": { "dimensions": 4, "deterministicFromInput": true, "seed": 42 }
  }
}'
curl -i http://localhost:1080/v1/embeddings -H 'Content-Type: application/json' \
  -d '{"model": "text-embedding-3-small", "input": ["red running shoes", "blue running shoes"]}'
```

| 提供方，端点 | 输入 | 应答 | 默认维度 |
| --- | --- | --- | --- |
| `OPENAI`、`AZURE_OPENAI`、兼容者 | `input`：一个字符串、多个字符串或 token 数组 | `{"object": "list", "data": [...], "model", "usage"}`；原样回显请求的 `model`；`"encoding_format": "base64"`（各 SDK 的默认值）给出 base64 字符串；空输入是 `400` `invalid_request_error` | 1536 |
| `GEMINI` `:embedContent` | `content.parts[].text` | `{"embedding": {"values"}, "usageMetadata"}` | 768 |
| `GEMINI` `:batchEmbedContents` | `requests[].content.parts[].text` | `{"embeddings": [...], "usageMetadata"}` | 768 |
| `OLLAMA` `/api/embed` | `input` | `{"model", "embeddings": [[...]], "prompt_eval_count", ...}` | 768 |
| `OLLAMA` `/api/embeddings` | `prompt` | `{"embedding": [...]}` | 768 |
| `BEDROCK` Titan Text V2（`amazon.titan-embed-text-v2:0`，默认） | `inputText` | `{"embedding", "inputTextTokenCount", "embeddingsByType": {"float"}}`；`embeddingTypes` 可以添加 `binary` | 1024 |
| `BEDROCK` Titan G1（`amazon.titan-embed-text-v1`） | `inputText` | `{"embedding", "inputTextTokenCount"}` | 1536 |
| `BEDROCK` Titan Multimodal（`amazon.titan-embed-image-v1`） | `inputText` | `{"embedding", "inputTextTokenCount"}` | 1024 |
| `BEDROCK` Cohere Embed v3（`cohere.embed-english-v3`、`-multilingual-v3`） | `texts`，或 `images` 中的一幅图像 | `{"id", "embeddings", "response_type": "embeddings_floats", "texts"}`；对图像，`images` 给出由 PNG 或 JPEG 头得到的宽度、高度和格式；`embedding_types` 使 `embeddings` 成为按类型组织的对象 | 1024 |
| `BEDROCK` Cohere Embed v4（`cohere.embed-v4:0`） | `texts`、最多 96 个 `images`，或 `inputs` | 同 v3，没有 `images` | 1536 |

- **维度。** 期望上的 `dimensions`（至少为 `1`），否则取请求要求的维度（`dimensions`、`outputDimensionality`、`output_dimension`），否则取上表的默认值。
- **Bedrock** 从路径中取模型（`/model/{modelId}/invoke`，接受 `us.` 之类的区域前缀），然后取期望的 `model`；没有嵌入模型时，`texts`、`inputs` 或 `images`
  得到 Cohere 的形式，其他一律得到 Titan V2。`texts` 与 `images` 同时出现会被拒绝。图像必须是不超过 5 MiB 的 `data:image/png` 或
  `data:image/jpeg` URI，否则请求得到 `400` `ValidationException`。
- **限制。** 当请求要求超过 8,192 个维度或不是正整数的维度；模型不提供的维度（Titan V2：256、512、1024；Titan Multimodal：256、384、1024；
  Cohere v4：256、512、1024、1536）；超过 2,048 个输入、100 个 Gemini `requests` 或 96 个 Cohere `texts` 或 `inputs`；超过 8,192 个 token 的 OpenAI token 数组，
  或总计超过 300,000 个的 token 数组（文本按每个一个 token 计，因此文本输入绝不会因长度被拒绝）；未知的嵌入类型；
  超过 262,144 个值的应答（输入 × 维度 × 类型；base64 时为其四倍）；或者在使用 `deterministicFromInput` 时输入超过 1,048,576 个字符，
  请求会得到提供方错误格式的 `400` 应答。请调高 `llmEmbeddingMaxResponseValues` 或 `llmEmbeddingMaxInputCharacters`（[配置](configuration.md)），拆分批次，或使用更少的维度。
- `ANTHROPIC` 和 `OPENAI_RESPONSES` 没有嵌入，对嵌入期望会应答错误。

## 对文档重排序

使用 `COHERE` 或 `VOYAGE` 的 `rerank` 会给请求的 `documents`（字符串，或带 `text` 的对象）打分，并给出每个文档的 `index` 和 `relevance_score`，最相关的在前。
返回的结果数与请求要求的一样多（`top_n`、`top_k`），除非设置了 `topN`；`deterministicFromInput` 使相同的文档得到相同的分数。

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v2/rerank" },
  "httpLlmResponse": { "provider": "COHERE", "rerank": { "topN": 2, "deterministicFromInput": true, "seed": 42 } }
}
```

| 提供方 | 应答 |
| --- | --- |
| `COHERE` | `{"results": [{"index", "relevance_score"}], "id", "meta": {"api_version": {"version"}, "billed_units": {"search_units": 1}}}`，`/v2/rerank` 上版本为 `"2"`，否则为 `"1"`；v1 上 `"return_documents": true` 会按原样附上每个文档（字符串作为 `{"text"}`）；`rank_fields` 被接受但无效果 |
| `VOYAGE` | `{"object": "list", "data": [...], "model", "usage": {"total_tokens"}}`，带请求的 `model`，token 按每四个字符一个估算；`"return_documents": true` 附上每个文档；超过 1,000 个文档是带 `{"detail"}` 的 `400` |

分数是生成的，不是评判出来的：它们不反映语义。

## 让模型拒答或失败

**内容审核。** `moderation` 应答 OpenAI 的 `/v1/moderations`；`flaggedCategories` 中的类别被标记，空列表表示干净的结论：

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/moderations" },
  "httpLlmResponse": { "provider": "OPENAI", "moderation": { "flaggedCategories": ["violence"] } }
}
```

**Azure 内容过滤。** `AZURE_OPENAI` completion 上的 `contentFilter` 为 `hate`、`sexual`、`violence` 和 `selfHarm` 设置严重程度（`safe`、`low`、`medium`、
`high`），并在每个选项中加入 `content_filter_results`，在应答中加入 `prompt_filter_results`；从 `medium` 起 `filtered` 为 `true`。

**拒答。** Anthropic 的拒答是带有 `"stopReason": "refusal"` 的 completion，它带有 `"stop_details": {"type": "refusal", "category": null, "explanation": null}`
（流式时位于 `message_delta` 上）。其他 Anthropic 消息的 `"stop_details": null`，且每条消息都有 `"container": null` 和 `"diagnostics": null`。

**混沌。** `httpLlmResponse` 上的 `chaos` 以提供方自己的形式注入故障：

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/messages" },
  "httpLlmResponse": {
    "provider": "ANTHROPIC",
    "model": "claude-sonnet-4-20250514",
    "completion": { "text": "Item 42 is in stock." },
    "chaos": { "errorKind": "OVERLOAD" }
  }
}
```

现在对 `POST /v1/messages` 的调用会得到 `529`，响应体为 `{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`。

| 字段 | 效果 |
| --- | --- |
| `errorKind` | `OVERLOAD`、`RATE_LIMIT` 或 `SERVER_ERROR`：提供方自己的状态和错误响应体（过载：Anthropic `529`，OpenAI `503` `server_error`，Gemini `503` 状态信封，Ollama `503` `{"error"}`） |
| `errorStatus` | 以此状态应答；与 `errorKind` 一起使用时，它覆盖状态并保留响应体 |
| `errorProbability` | 失败请求所占的比例，`0.0` 到 `1.0`；不设置则每个请求都失败 |
| `retryAfter` | 注入错误的 `Retry-After` 值 |
| `truncateMode`、`truncateAtFraction` | `MID_STREAM` 在其事件的该比例处截断流（默认 `0.5`） |
| `malformedSse` | 向流中加入一个损坏的 JSON 数据块 |
| `quotaName`、`quotaLimit`、`quotaWindowMillis`、`quotaErrorStatus` | 固定窗口的速率限制，以 `quotaErrorStatus`（默认 `429`）应答 |
| `contentFilterBlockProbability` | 被内容过滤器拦截的请求比例：OpenAI `400` `content_filter`，Azure `400` 带被过滤的 `innererror`，Anthropic `200` 拒答，Gemini `200` 带 `finishReason: SAFETY` 的候选；流式时，Anthropic、Bedrock 和 Gemini 的拦截以带过滤停止原因的正常流到达；它优先于 `errorStatus` |
| `seed` | 使概率性故障可重复 |

[混沌测试](chaos-testing.md)涵盖各类期望的混沌。

**先失败，再成功。** 要精确测试重试循环，Java 客户端的 `Llm.llmFailover()` 会注册一些按顺序用完的失败，然后是成功：

```java
import static org.mockserver.client.Llm.llmFailover;

llmFailover()
    .withPath("/v1/chat/completions")
    .withProvider(OPENAI)
    .withModel("gpt-4o")
    .failWith(503)
    .failWith(429, "{\"error\":{\"type\":\"rate_limit_error\"}}")
    .thenRespondWith(completion().withText("Item 42 is in stock: 3 left."))
    .applyTo(mockServer);
```

`failWith(status, count)` 一次添加 `count` 个失败；相同的失败合并成一个带相应 `times` 的期望。没有响应体的失败会得到按其状态选择的通用
`{"error": {"type", "message"}}`（429、500、502 和 503 各有自己的），而不是提供方的形式：要得到后者，请传入响应体。`build()` 返回期望而不发送它们，
在缺少路径、提供方、失败或成功时会失败。JavaScript 和 Python 有同样的构建器（`llmFailover()`、`llm_failover()`）。

## 报告缓存和推理 token

除 `inputTokens` 和 `outputTokens` 之外，`usage` 还接受三个计数：

| 字段 | 含义 | 出现位置 |
| --- | --- | --- |
| `cachedInputTokens` | 从提示词缓存读取的输入；属于 `inputTokens` 的一部分 | OpenAI `prompt_tokens_details.cached_tokens`；Responses `input_tokens_details.cached_tokens`；Anthropic `cache_read_input_tokens`；Gemini `cachedContentTokenCount` |
| `cacheCreationTokens` | 写入提示词缓存的输入 | Anthropic `cache_creation_input_tokens`；Responses `input_tokens_details.cache_write_tokens` |
| `reasoningTokens` | 隐藏的推理；属于 `outputTokens` 的一部分 | OpenAI `completion_tokens_details.reasoning_tokens`；Responses `output_tokens_details.reasoning_tokens`；Anthropic `output_tokens_details.thinking_tokens`；Gemini `thoughtsTokenCount`，`candidatesTokenCount` 为其余部分 |

省略的计数在应答中也被省略，但 `OPENAI_RESPONSES` 总是带有 `input_tokens_details` 和 `output_tokens_details`，`ANTHROPIC` 和 Bedrock InvokeModel
总是带有缓存计数和 `cache_creation` 明细（为 `0`）、`service_tier`，对 Anthropic 还有 `inference_geo`。流式的 Anthropic 应答会在其最后的
`message_delta` 中重复输入和缓存计数。当服务器代理真实流量时，它会从提供方的应答中读取这些计数，其遥测把它们报告为
`mockserver.gen_ai.usage.cached_input_tokens`、`mockserver.gen_ai.usage.cache_creation_tokens` 和 `mockserver.gen_ai.usage.reasoning_tokens`（[可观测性](../../../guide/observability.md)）。

## 模拟实时语音会话

OpenAI Realtime API 和 Gemini Live 是由 JSON 事件组成的 WebSocket 会话。Java 客户端的 `RealtimeMockBuilder` 把一个脚本化的口语轮次展开成一个
`httpWebSocketResponse` 期望，它以提供方的事件作答：转录增量、音频增量（短暂的静音）和最终的 usage 事件。把 SDK 指向 `ws://localhost:1080/v1/realtime`：

```java
import static org.mockserver.client.RealtimeMockBuilder.geminiLive;
import static org.mockserver.client.RealtimeMockBuilder.openAiRealtime;
import static org.mockserver.llm.realtime.RealtimeTurn.realtimeTurn;

openAiRealtime()
    .withModel("gpt-realtime")
    .respondingWith(realtimeTurn("Item 42 is in stock.").withInputTokens(20).withOutputTokens(7))
    .applyTo(mockServer);

geminiLive()
    .respondingWith("Item 42 is in stock.")
    .applyTo(mockServer);
```

OpenAI 模拟在连接时发送 `session.created`，确认 `session.update` 和 `conversation.item.create`，并以完整的事件序列应答每个 `response.create`，
以带 usage 的 `response.done` 结束。Gemini 模拟以 `setupComplete` 应答 `setup`，并以 `serverContent` 数据块、`generationComplete` 和带 `usageMetadata` 的
`turnComplete` 应答每个 `clientContent` 轮次。`withModality(RealtimeModality.TEXT)` 只以文本作答；`withTokensPerSecond` 和 `withTimeToFirstToken` 设置节奏。
同一个轮次应答该连接的每个请求。语音活动事件、工具调用和输入转录不被模拟。其他客户端没有这样的构建器：期望是普通的 `httpWebSocketResponse`，你可以逐帧写出。

## 限制真实调用的成本

当服务器代理真实的提供方时，`llmCostBudgetUsd` 为所有被转发的模型调用的估算成本设置上限：一旦超过，后续的 LLM 转发都会以 `429` 应答。
它保护 CI 和开发环境免受失控智能体的影响。默认值 `-1.0` 表示不限；重置会重新开始计数。估算来自内置价格表：这是一道护栏，不是账单。

预算在每次调用被转发之前检查，适用于调用被转发的每种方式（转发动作、代理、`proxyPassMappings` 路由，按转发到的主机计）。流式应答在结束时计入，
依据提供方在其中报告的 usage；没有报告 usage 的不计入，服务器会记录 `no token usage in the streamed ... response`（每个提供方和模型每分钟至多一次）：

| 提供方 | 流中的 usage |
| --- | --- |
| OpenAI 和 Azure OpenAI Chat Completions | 仅当请求设置 `"stream_options": {"include_usage": true}` 时；否则不计入 |
| OpenAI Responses | 总是，在 `response.completed` 中 |
| Anthropic | 总是；被中途截断的流计到它停止的位置 |
| Gemini | 总是，在每个数据块上 |
| Bedrock | ConverseStream 总是有，按路径中的模型定价（包括跨区域配置文件；只有 Claude 有价格，其余只计 token）；InvokeModelWithResponseStream 对其他系列也有，依据其最后一个数据块中的计数；与 OpenAI 兼容的端点按 OpenAI 处理 |
| Mistral、DeepSeek、OpenRouter、Groq | 总是 |
| 其他与 OpenAI 兼容的提供方 | 遵循 OpenAI 时按 OpenAI 处理 |
| Ollama | 总是；本地模型只计 token，不计费 |
| Cohere | `/v2/chat`，在 `message-end` 中；`/v1/chat` 的流不计入；没有价格，因此只计 token |

什么算模型调用：

- completion，以及完整的嵌入和 rerank 应答（它们的追踪 span 为 `embeddings <model>` 和 `rerank <model>`）。Cohere 按其计费的单位计数（rerank 按搜索单元，因此没有 token），
  Voyage 按 `total_tokens`，响应体未报告 usage 的 Bedrock InvokeModel 调用按 Bedrock 的 token 计数标头。Bedrock Agent Runtime 的 `/rerank`
  调用以其 `modelArn` 中的模型命名，没有 token。
- 在 Vertex AI 上：用 `:predict` 调用的嵌入模型；Mistral 模型，按 Mistral 处理；与 OpenAI 兼容的端点（`endpoints/openapi/chat/completions`、
  `endpoints/openapi/responses`，用于通过 OpenAI 库使用的 Model Garden 模型和 Gemini，也包括自部署端点以及 `aiplatform.us.rep` 和 `aiplatform.eu.rep` 主机）
  和 AI21 Jamba，按其 OpenAI 风格的 usage。它们按 Vertex AI 对 Gemini 2.5 和 2.0（`google/gemini-2.5-flash`）以及 Llama 3.3 70B
  （`meta/llama-3.3-70b-instruct-maas`）的标价计费；那里的其他模型只计 token，不计费。`aiplatform` 主机上的 Gemini 按 Vertex AI 的价格计费，
  `generativelanguage.googleapis.com` 上的按 Gemini API 的价格计费。
- OpenAI 的 `background: true` 响应和 xAI 的延迟 completion 在获取已完成的结果时计入一次。列出模型、获取已存储的响应、统计 token 和 Ollama 的 `/api/pull` 只被中继，不计入。
- 在不是已知提供方主机的网关或私有端点之后，请设置 `llmProvider`，以便识别经由它的 Gemini 和 Bedrock 调用。

优化报告、MCP 工具 `verify_cost_budget` 和仪表板的估算以同样的方式给被捕获的调用定价，依据每个调用所发往的主机。经 `proxyPassMappings` 的调用以服务器自己的主机被捕获，
因此这三者按 Gemini API 的价格给它定价；由 `httpForward` 转发的调用以其目标主机被捕获，除非请求断点在发送前改变了它。仪表板显示 Vertex AI 上与 OpenAI 兼容的调用、
Mistral 和 AI21 Jamba 及其 token，以及上述 Gemini 和 Llama 模型的成本；它没有 Mistral 的价格。

## 参考

`httpLlmResponse`：

| 字段 | 含义 |
| --- | --- |
| `provider` | 传输格式，见[上表](#选择提供方) |
| `model` | 应答中所写的模型 |
| `completion` | `text`、`toolCalls`、`toolChoice`、`stopReason`、`usage`、`streaming`、`streamingPhysics`、`reasoningText`、`outputSchema` |
| `embedding` | `dimensions`、`deterministicFromInput`、`seed` |
| `rerank` | `topN`、`deterministicFromInput`、`seed` |
| `moderation` | `flaggedCategories` |
| `contentFilter` | Azure 严重程度：`hate`、`sexual`、`violence`、`selfHarm` |
| `conversationPredicates` | 上述谓词，以及 `normalization` |
| `chaos` | 上述故障 |

客户端用 `llmMock(path)`（一个应答）、`conversation()`（多轮）和 `llmFailover()`（先失败后成功）来构建它们：Java 中来自 `org.mockserver.client.Llm` 和 `LlmMockBuilder`，
JavaScript 中来自 `mockserver-client/llm` 的 `mockWithLLM`，Python 中来自 `mockserver` 的 `apply_to`。在 Java 中，`httpLlmResponse` 也可以按常规方式发送：
`.respond(llmResponse().withProvider(Provider.OPENAI).withCompletion(...))`。对 AI 助手，MCP 工具 `mock_llm_completion` 和 `create_llm_conversation` 做同样的事（[MCP 工具](../../../guide/mcp-tools.md)）。

## 下一步

| 想要 | 阅读 |
| --- | --- |
| 代理并检查智能体的真实 LLM 流量 | [检查智能体流量](ai-traffic-inspection.md) |
| 根据捕获的 LLM 流量获得优化简报 | [智能体优化](ai-optimisation.md) |
| 在指标和追踪中跟踪 LLM 的 token 和成本 | [可观测性](../../../guide/observability.md) |
| 把场景从你的测试中迁出 | [有状态场景](../../../guide/stateful-scenarios.md) |
