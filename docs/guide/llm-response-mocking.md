# LLM response mocking

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/llm-response-mocking.md) · [中文](../i18n/zh/guide/llm-response-mocking.md) · [Español](../i18n/es/guide/llm-response-mocking.md)
<!-- languages:end -->

An application that calls a large language model is hard to test against the real API: each call is slow, costs
money and answers differently every time. mock-server answers in the model's place. You describe the completion once,
in one format for every provider, and the server sends it in the wire format of the provider your code talks to
(OpenAI, Anthropic, Gemini, Bedrock, Ollama and others), headers, JSON shape and streaming framing included. Your
code's own SDK reads it as a real answer.

```mermaid
sequenceDiagram
    accTitle: An agent test against a mocked LLM
    participant T as Your test
    participant M as mock-server
    participant A as Agent under test
    T->>M: PUT /mockserver/expectation (httpLlmResponse)
    T->>A: ask "Is item 42 in stock?"
    A->>M: POST /v1/chat/completions
    M-->>A: tool call check_stock(42)
    A->>M: POST /v1/chat/completions, with the tool result
    M-->>A: "Item 42 has 3 in stock."
```

The examples test a shop assistant: an agent that answers stock questions, calling a `check_stock` tool.

## Answer a chat completion

An expectation with an `httpLlmResponse` answers as a model. `provider` picks the wire format; `completion` is what
the model says. Point the code under test at `http://localhost:1080` as its API base URL:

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

The agent's request gets a Chat Completions response, with the `id`, `object` and `created` fields an SDK expects:

```bash
curl -s http://localhost:1080/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model": "gpt-4o", "messages": [{"role": "user", "content": "Is item 42 in stock?"}]}'; echo
```

```text
{"id":"chatcmpl-626b0850dd5d490abedf6b4114cfe","object":"chat.completion","created":1796163628,"model":"gpt-4o","choices":[{"index":0,"message":{"role":"assistant","content":"Item 42 is in stock: 3 left."},"logprobs":null,"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":9,"total_tokens":21}}
```

The same completion with `"provider": "ANTHROPIC"` on `POST /v1/messages` is a Messages API response. A `stopReason`
is translated to each provider's own value, so one completion serves them all: `stop` is `end_turn` for Anthropic,
`length` is `max_tokens` for Anthropic and Bedrock InvokeModel, `MAX_TOKENS` for Gemini and `done_reason: "length"`
for Ollama.

## Pick the provider

| `provider` | Path it is usually called on | Format |
| --- | --- | --- |
| `OPENAI` | `/v1/chat/completions` | Chat Completions |
| `OPENAI_RESPONSES` | `/v1/responses` | Responses API |
| `ANTHROPIC` | `/v1/messages` | Messages API |
| `GEMINI` | `/v1beta/models/{model}:generateContent` | Gemini |
| `BEDROCK` | `/model/{model}/converse`, `/converse-stream`, `/invoke`, `/invoke-with-response-stream` | Converse or InvokeModel, by path ([below](#aws-bedrock)) |
| `AZURE_OPENAI` | `/openai/deployments/{deployment}/chat/completions` | Chat Completions |
| `OLLAMA` | `/api/chat`, `/api/generate` | Ollama |
| `MISTRAL`, `XAI`, `DEEPSEEK`, `ORCAROUTER` | `/v1/chat/completions` | Chat Completions |
| `GROQ` | `/openai/v1/chat/completions` | Chat Completions |
| `OPENROUTER` | `/api/v1/chat/completions` | Chat Completions |
| `COHERE`, `VOYAGE` | `/v2/rerank`, `/v1/rerank` | rerank only ([Rerank documents](#rerank-documents)) |

The OpenAI-compatible providers answer with the same body as `OPENAI`, plus what each adds (below). They share one
path, so it is the host they are called on that tells them apart: choose the value naming the service you stand in
for. When the server proxies real traffic, that is also what files the traffic as LLM traffic of that provider, with
its prices.

What each provider adds:

- **Ollama.** `/api/generate` puts the text in a top-level `response` field. A request without a prompt (or with an
  empty `messages` list) only loads the model, and gets Ollama's empty reply with `done_reason: "load"`, or
  `"unload"` with `keep_alive` at `0`. The final message always has a `done_reason`, `stop` unless a max-tokens value
  is set; when streamed, tool calls come in a message before it, and the final one holds only the stop reason and the
  token counts.
- **OpenRouter.** Each choice has `finish_reason`, one of `stop`, `length`, `tool_calls` or `content_filter`, and
  `native_finish_reason`, the underlying model's own value: set `stopReason` to that value (`STOP` for a Gemini model,
  `end_turn` for a Claude model). Without a `stopReason` both are the same. In a stream, `native_finish_reason` is
  `null` until the chunk with the `finish_reason`.
- **DeepSeek** adds `prompt_cache_hit_tokens`, `prompt_cache_miss_tokens`, always
  `prompt_tokens_details.cached_tokens`, and a `system_fingerprint` on the response and every chunk. **xAI** leaves
  reasoning tokens out of `completion_tokens` and adds them to `total_tokens`. **Groq** adds `queue_time`,
  `prompt_time`, `completion_time` and `total_time` (from the streaming physics when set, else `0`) and an `x_groq`
  request id. **OpenRouter** adds `cost`, when the server knows the model's price, and `is_byok`. A completion's
  `reasoningText` is `reasoning_content` for DeepSeek and xAI, `reasoning` for Groq and OpenRouter.

### AWS Bedrock

`BEDROCK` answers both Bedrock APIs, chosen by the end of the request's path:

| Path ends with | Answer |
| --- | --- |
| `/converse` | Converse: `output.message.content[]`, `stopReason`, `usage` with `totalTokens`, `metrics.latencyMs`; the same for every model; tool calls as `toolUse` blocks |
| `/converse-stream` | ConverseStream, as an AWS event stream (`application/vnd.amazon.eventstream`): `messageStart`, `contentBlockStart` (tool calls), `contentBlockDelta`, `contentBlockStop`, `messageStop`, and `metadata` with `usage` and `metrics` |
| `/invoke` | InvokeModel for Claude: the Anthropic Messages body, with `"container": null` and no `diagnostics` |
| `/invoke-with-response-stream` | an event stream whose `chunk` events wrap Anthropic stream events as `{"bytes": "<base64>"}`; the last, `message_stop`, carries `amazon-bedrock-invocationMetrics` (token counts, cache counts when set, `invocationLatency` and `firstByteLatency`) |

On another path, such as a gateway's, the body decides: content blocks such as `{"text": "..."}`, or an
`inferenceConfig` or `toolConfig` field, get Converse; anything else gets InvokeModel.

- In Converse, `totalTokens` is `inputTokens + outputTokens` plus the cache counts, reported as
  `cacheReadInputTokens` and `cacheWriteInputTokens`; `metrics.latencyMs` is `0` (use streaming physics or a delay
  for latency). A `stopReason` becomes one AWS accepts: `refusal` is `content_filtered`, an unknown value `end_turn`.
- A non-streaming InvokeModel answer carries `X-Amzn-Bedrock-Input-Token-Count` and, for a completion,
  `X-Amzn-Bedrock-Output-Token-Count`; with cache counts in `usage`, also `X-Amzn-Bedrock-Cache-Read-Input-Token-Count`
  and `X-Amzn-Bedrock-Cache-Write-Input-Token-Count` (an unset one as `0`). Converse and streams have none.
- Conversation predicates read Converse requests: `system` text, and the text, image, `toolUse` and `toolResult`
  blocks of `messages[].content[]`.
- Chaos follows the API: a content-filter block is `stopReason: content_filtered` on Converse and an Anthropic refusal
  on InvokeModel; injected errors use the AWS error body, such as `{"__type": "ThrottlingException", ...}` for `429`.
- The [Dashboard](dashboard.md) shows both APIs as Bedrock, with messages, reply and tokens; InvokeModel calls to
  models other than Claude and Nova show no reply or tokens.

## Stream the answer

Set `"streaming": true` on the completion, and the answer comes as a stream in the provider's own framing: SSE for
most, NDJSON for Ollama, the AWS event stream for Bedrock. Gemini follows the request: `streamGenerateContent` with
`?alt=sse` gets SSE, without it a JSON array of chunks. Streaming is set on the expectation; a request that asks for a
stream from a non-streaming expectation gets one JSON answer. This expectation matches only requests that ask for a
stream (its body matcher), and its `priority` puts it before the one above:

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

`streamingPhysics` sets the pace, to test loading indicators, timeouts and back-pressure:

| Field | Meaning |
| --- | --- |
| `timeToFirstToken` | the delay before the first chunk |
| `tokensPerSecond` | the rate, `1` to `10000` |
| `jitter` | how far each gap may vary from the rate, `0.0` to `1.0` |
| `seed` | makes the gaps repeat from run to run |
| `subwordStreaming` | `true` (the default): small, sub-word chunks, as real models stream; `false`: one chunk per word |

**Usage in a stream.** `OPENAI`, `AZURE_OPENAI`, `XAI` and `ORCAROUTER` send `usage` in a stream only when the
request asks with `"stream_options": {"include_usage": true}`: every chunk then has `"usage": null`, and a last chunk
before `[DONE]` has empty `choices` and the counts. `MISTRAL` and `DEEPSEEK` put `usage` on the chunk with the
`finish_reason` without being asked (DeepSeek, when asked, adds `"usage": null` to the others), `GROQ` puts it in
`x_groq.usage` there, and `OPENROUTER` always ends with a usage chunk whose one choice has an empty `delta` and repeats
the `finish_reason`. A non-streaming answer always has `usage`.

In Java, `completion().streaming().withStreamingPhysics(timeToFirstToken(200, MILLISECONDS), tokensPerSecond(50),
jitter(0.1))`, with the factories from `org.mockserver.client.Llm`; the other clients have `streaming()` (Python:
`streaming_on()`) and `withStreamingPhysics`.

## Call a tool

`toolCalls` on the completion makes the model call tools. A tool call's `id` is what the agent sends back with the
result; leave it out, and the server makes one in the provider's form (Gemini and Ollama then send none):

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

| Provider | Where the id goes |
| --- | --- |
| `OPENAI` and compatible, `OLLAMA` | `tool_calls[].id` |
| `ANTHROPIC`, `BEDROCK` InvokeModel | the `tool_use` block's `id` |
| `BEDROCK` Converse | `toolUseId` |
| `GEMINI` | `functionCall.id` |
| `OPENAI_RESPONSES` | `call_id` |

- `toolChoice` (`auto`, `none`, `required` or a tool's name) models the request's `tool_choice`; with `required` and a
  tool call, `finish_reason` is `tool_calls`, streamed or not.
- With `OPENAI_RESPONSES`, a tool call is a `function_call` item with an item `id` (`fc_…`) and a `call_id`
  (`call_…`, or the `id` you set). The result comes back as `function_call_output` with that `call_id`, also when the
  next request sends only the result and `previous_response_id`. Streamed, the arguments come in
  `response.function_call_arguments.delta` events, split and paced like text, and `response.completed` carries the
  whole response; the other providers send a tool call's arguments in one piece.

## Script a conversation

An agent calls the model several times, and each call should get the next answer. Two things decide which
expectation answers a call: **conversation predicates**, which look at the messages in the request, and a
[scenario](stateful-scenarios.md), which moves on after each turn. Start from an empty server, so that the
expectations above do not answer first:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Here the first call gets the tool call, and the call that carries the tool's result gets the final answer:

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

The builders do what the REST tab spells out: one expectation per turn, in a scenario of their own (a generated
name), each turn moving it on: `Started`, `turn_1`, `turn_2` … and `__done` after the last. Play the two calls an
agent makes:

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

### Conversation predicates

`conversationPredicates` on an `httpLlmResponse` look at the conversation in the request, decoded in the provider's
format; all that are set must hold:

| Predicate | Holds when |
| --- | --- |
| `turnIndex` | the number of assistant turns so far equals it (from `0`) |
| `latestMessageContains` | the last message contains this text |
| `latestMessageMatches` | the last message matches this regular expression |
| `latestMessageRole` | the last message has this role, such as `user` or `tool` |
| `containsToolResultFor` | the conversation has a result for this tool |
| `semanticMatchAgainst` | a model judges that the last message means this; off unless `llmSemanticMatchingEnabled` is set and a model is configured, and never deterministic: for exploring, not for CI |

Prompts are assembled at run time, so exact text is brittle. `normalization` transforms the messages before they are
compared: `{"collapseWhitespace": true, "lowercase": true, "sortJsonKeys": true}`.

Requests with images or audio are recognised: an OpenAI-style `image_url` or `input_audio` part counts as an image or
an audio clip (with its media type or format, where the provider gives one), so a predicate can test that a message
carried one. The media itself is not kept, and no image or audio is generated.

### Keep sessions apart

When several agents or test threads share one server, each conversation needs its own state. Key the scenario on a
header, a query parameter or a cookie of the request: each value then moves through the turns on its own. In the
builders, `isolateBy(Llm.header("x-session-id"))` (also `queryParameter`, `cookie`; in Python,
`isolate_by(header("x-session-id"))`) before the first `turn()`. In JSON, the key is part of the scenario name,
`<name>__iso=<kind>:<name of the value>`, where the kind is `header`, `query_parameter` or `cookie`:

```json
{ "scenarioName": "stock-agent__iso=header:x-session-id" }
```

The list of scenarios shows each session as `stock-agent__iso=header:x-session-id[a]`. A request without the value
shares one state with the others that lack it. The MCP tool `create_llm_conversation` takes the same as
`"isolateBy": {"source": "header", "name": "x-session-id"}`.

## Return embeddings

`embedding` instead of `completion` answers an embeddings request with one vector per input, in the order sent. With
`deterministicFromInput`, the same text gets the same unit-length vector every time, on every provider, for the same
`seed` and size; the vector comes from the input's words and character n-grams, so texts that share words score a
higher cosine similarity than unrelated ones, and retrieval code can rank documents offline.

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

| Provider, endpoint | Input | Answer | Default size |
| --- | --- | --- | --- |
| `OPENAI`, `AZURE_OPENAI`, compatible | `input`: a string, strings or token arrays | `{"object": "list", "data": [...], "model", "usage"}`; the request's `model` echoed; `"encoding_format": "base64"` (the SDKs' default) gives base64 strings; an empty input is a `400` `invalid_request_error` | 1536 |
| `GEMINI` `:embedContent` | `content.parts[].text` | `{"embedding": {"values"}, "usageMetadata"}` | 768 |
| `GEMINI` `:batchEmbedContents` | `requests[].content.parts[].text` | `{"embeddings": [...], "usageMetadata"}` | 768 |
| `OLLAMA` `/api/embed` | `input` | `{"model", "embeddings": [[...]], "prompt_eval_count", ...}` | 768 |
| `OLLAMA` `/api/embeddings` | `prompt` | `{"embedding": [...]}` | 768 |
| `BEDROCK` Titan Text V2 (`amazon.titan-embed-text-v2:0`, the default) | `inputText` | `{"embedding", "inputTextTokenCount", "embeddingsByType": {"float"}}`; `embeddingTypes` can add `binary` | 1024 |
| `BEDROCK` Titan G1 (`amazon.titan-embed-text-v1`) | `inputText` | `{"embedding", "inputTextTokenCount"}` | 1536 |
| `BEDROCK` Titan Multimodal (`amazon.titan-embed-image-v1`) | `inputText` | `{"embedding", "inputTextTokenCount"}` | 1024 |
| `BEDROCK` Cohere Embed v3 (`cohere.embed-english-v3`, `-multilingual-v3`) | `texts`, or one image in `images` | `{"id", "embeddings", "response_type": "embeddings_floats", "texts"}`; for an image, `images` gives its width, height and format from the PNG or JPEG header; `embedding_types` makes `embeddings` an object by type | 1024 |
| `BEDROCK` Cohere Embed v4 (`cohere.embed-v4:0`) | `texts`, up to 96 `images`, or `inputs` | as v3, without `images` | 1536 |

- **Size.** `dimensions` on the expectation (at least `1`), else the size the request asks for (`dimensions`,
  `outputDimensionality`, `output_dimension`), else the default above.
- **Bedrock** takes the model from the path (`/model/{modelId}/invoke`, region prefixes such as `us.` accepted), then
  from the expectation's `model`; without an embedding model, `texts`, `inputs` or `images` get the Cohere shape and
  anything else Titan V2. `texts` together with `images` is refused. An image must be a `data:image/png` or
  `data:image/jpeg` URI of at most 5 MiB, or the request gets a `400` `ValidationException`.
- **Limits.** A request is answered `400`, in the provider's error format, when it asks for more than 8,192 dimensions
  or a size that is not a positive whole number; for a size the model does not offer (Titan V2: 256, 512, 1024; Titan
  Multimodal: 256, 384, 1024; Cohere v4: 256, 512, 1024, 1536); for more than 2,048 inputs, 100 Gemini `requests` or 96
  Cohere `texts` or `inputs`; for an OpenAI token array over 8,192 tokens, or token arrays over 300,000 in all (text is
  counted as one token each, so text inputs are never refused for length); for an unknown embedding type; for an
  answer of more than 262,144 values (inputs × dimensions × types; four times that with base64); or, with
  `deterministicFromInput`, for an input over 1,048,576 characters. Raise `llmEmbeddingMaxResponseValues` or
  `llmEmbeddingMaxInputCharacters` ([Configuration](configuration.md)), split the batch, or use fewer dimensions.
- `ANTHROPIC` and `OPENAI_RESPONSES` have no embeddings, and answer an embedding expectation with an error.

## Rerank documents

`rerank` with `COHERE` or `VOYAGE` scores the request's `documents` (strings, or objects with `text`), and answers
with each one's `index` and `relevance_score`, most relevant first. As many results come back as the request asks
(`top_n`, `top_k`), unless `topN` is set; `deterministicFromInput` gives the same scores to the same documents.

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v2/rerank" },
  "httpLlmResponse": { "provider": "COHERE", "rerank": { "topN": 2, "deterministicFromInput": true, "seed": 42 } }
}
```

| Provider | Answer |
| --- | --- |
| `COHERE` | `{"results": [{"index", "relevance_score"}], "id", "meta": {"api_version": {"version"}, "billed_units": {"search_units": 1}}}`, version `"2"` on `/v2/rerank`, else `"1"`; on v1, `"return_documents": true` adds each document as sent (a string as `{"text"}`); `rank_fields` is accepted and has no effect |
| `VOYAGE` | `{"object": "list", "data": [...], "model", "usage": {"total_tokens"}}`, with the request's `model` and tokens estimated at four characters each; `"return_documents": true` adds each document; more than 1,000 documents is a `400` with `{"detail"}` |

The scores are generated, not judged: they do not reflect meaning.

## Make the model refuse or fail

**Moderation.** `moderation` answers OpenAI's `/v1/moderations`; the categories in `flaggedCategories` are flagged,
and an empty list is a clean verdict:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/moderations" },
  "httpLlmResponse": { "provider": "OPENAI", "moderation": { "flaggedCategories": ["violence"] } }
}
```

**Azure content filter.** `contentFilter` on an `AZURE_OPENAI` completion sets the severity (`safe`, `low`, `medium`,
`high`) of `hate`, `sexual`, `violence` and `selfHarm`, and adds `content_filter_results` to each choice and
`prompt_filter_results` to the answer; `filtered` is `true` from `medium`.

**Refusal.** An Anthropic refusal is a completion with `"stopReason": "refusal"`, which carries
`"stop_details": {"type": "refusal", "category": null, "explanation": null}` (in a stream, on the `message_delta`).
Other Anthropic messages have `"stop_details": null`, and every one has `"container": null` and `"diagnostics": null`.

**Chaos.** `chaos` on an `httpLlmResponse` injects failures in the provider's own shape:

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

A call to `POST /v1/messages` now gets `529` with
`{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`.

| Field | Effect |
| --- | --- |
| `errorKind` | `OVERLOAD`, `RATE_LIMIT` or `SERVER_ERROR`: the provider's own status and error body (overloaded: Anthropic `529`, OpenAI `503` `server_error`, Gemini `503` status envelope, Ollama `503` `{"error"}`) |
| `errorStatus` | answer with this status; with `errorKind`, it overrides the status and keeps the body |
| `errorProbability` | the share of requests that fail, `0.0` to `1.0`; without it, every request |
| `retryAfter` | the `Retry-After` value of an injected error |
| `truncateMode`, `truncateAtFraction` | `MID_STREAM` cuts a stream at that fraction of its events (default `0.5`) |
| `malformedSse` | adds a chunk of broken JSON to a stream |
| `quotaName`, `quotaLimit`, `quotaWindowMillis`, `quotaErrorStatus` | a fixed-window rate limit, answered with `quotaErrorStatus` (default `429`) |
| `contentFilterBlockProbability` | the share of requests blocked by a content filter: OpenAI `400` `content_filter`, Azure `400` with a filtered `innererror`, Anthropic a `200` refusal, Gemini a `200` candidate with `finishReason: SAFETY`; streamed, the Anthropic, Bedrock and Gemini blocks arrive as a normal stream with the filtered stop reason; it takes priority over `errorStatus` |
| `seed` | makes the probabilistic faults repeat |

[Chaos testing](chaos-testing.md) covers chaos for every kind of expectation.

**Fail, then succeed.** To test a retry loop exactly, the Java client's `Llm.llmFailover()` registers failures that
are used up in order, then the success:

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

`failWith(status, count)` adds `count` failures at once; equal ones become one expectation with that many `times`. A
failure without a body gets a generic `{"error": {"type", "message"}}` chosen by its status (429, 500, 502 and 503
each have their own), not the provider's shape: pass a body for that. `build()` returns the expectations without
sending them, and fails without a path, a provider, a failure or the success. JavaScript and Python have the same
builder (`llmFailover()`, `llm_failover()`).

## Report cached and reasoning tokens

`usage` takes three counts besides `inputTokens` and `outputTokens`:

| Field | Meaning | Where it appears |
| --- | --- | --- |
| `cachedInputTokens` | input read from a prompt cache; part of `inputTokens` | OpenAI `prompt_tokens_details.cached_tokens`; Responses `input_tokens_details.cached_tokens`; Anthropic `cache_read_input_tokens`; Gemini `cachedContentTokenCount` |
| `cacheCreationTokens` | input written to a prompt cache | Anthropic `cache_creation_input_tokens`; Responses `input_tokens_details.cache_write_tokens` |
| `reasoningTokens` | hidden reasoning; part of `outputTokens` | OpenAI `completion_tokens_details.reasoning_tokens`; Responses `output_tokens_details.reasoning_tokens`; Anthropic `output_tokens_details.thinking_tokens`; Gemini `thoughtsTokenCount`, with `candidatesTokenCount` the rest |

A count you leave out is left out of the answer, except that `OPENAI_RESPONSES` always has `input_tokens_details` and
`output_tokens_details`, and `ANTHROPIC` and Bedrock InvokeModel always have the cache counts and the `cache_creation`
breakdown (as `0`), `service_tier` and, for Anthropic, `inference_geo`. A streamed Anthropic answer repeats the input
and cache counts in its last `message_delta`. When the server proxies real traffic, it reads these counts from the
provider's answers, and its telemetry reports them as `mockserver.gen_ai.usage.cached_input_tokens`,
`mockserver.gen_ai.usage.cache_creation_tokens` and `mockserver.gen_ai.usage.reasoning_tokens`
([Observability](observability.md)).

## Mock a realtime voice session

The OpenAI Realtime API and Gemini Live are WebSocket sessions of JSON events. The Java client's
`RealtimeMockBuilder` expands one scripted spoken turn into an `httpWebSocketResponse` expectation that answers with
the provider's events: transcript deltas, audio deltas (short silence) and a final usage event. Point the SDK at
`ws://localhost:1080/v1/realtime`:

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

The OpenAI mock sends `session.created` on connect, acknowledges `session.update` and `conversation.item.create`,
and answers each `response.create` with the whole event sequence, ending in `response.done` with usage. The Gemini mock
answers `setup` with `setupComplete`, and each `clientContent` turn with `serverContent` chunks, `generationComplete`
and `turnComplete` with `usageMetadata`. `withModality(RealtimeModality.TEXT)` answers in text only;
`withTokensPerSecond` and `withTimeToFirstToken` set the pace. The same turn answers every request of the connection.
Voice-activity events, tool calls and input transcription are not mocked. Other clients have no such builder: the
expectation is an ordinary `httpWebSocketResponse` that you can write out frame by frame.

## Cap the cost of real calls

When the server proxies a real provider, `llmCostBudgetUsd` sets a ceiling on the estimated cost of all forwarded
model calls: once it is passed, further LLM forwards are answered `429`. It guards CI and development environments
against a runaway agent. The default, `-1.0`, is no limit; a reset starts the count again. The estimate comes from a
built-in price table: a guard, not an invoice.

The budget is checked before each call is forwarded, on every way a call is forwarded (forward actions, proxying,
`proxyPassMappings` routes, counted by the host forwarded to). A streamed answer is counted when it ends, from the
usage the provider reports in it; one that reports none is not counted, and the server logs `no token usage in the
streamed ... response` (at most once a minute per provider and model):

| Provider | Usage in a stream |
| --- | --- |
| OpenAI and Azure OpenAI Chat Completions | only when the request sets `"stream_options": {"include_usage": true}`; otherwise not counted |
| OpenAI Responses | always, in `response.completed` |
| Anthropic | always; a stream cut short is counted up to where it stopped |
| Gemini | always, on every chunk |
| Bedrock | always from ConverseStream, priced by the model in the path (cross-region profiles included; only Claude has a price, the rest count tokens); InvokeModelWithResponseStream for other families too, from the counts in its last chunk; the OpenAI-compatible endpoint as OpenAI |
| Mistral, DeepSeek, OpenRouter, Groq | always |
| other OpenAI-compatible providers | as OpenAI, when they follow it |
| Ollama | always; local models count tokens, at no cost |
| Cohere | `/v2/chat`, in `message-end`; `/v1/chat` streams are not counted; no price, so tokens only |

What counts as a model call:

- Completions, and whole embedding and rerank answers (their trace spans are `embeddings <model>` and
  `rerank <model>`). Cohere is counted by the tokens it bills (a rerank in search units, so no tokens), Voyage by
  `total_tokens`, and Bedrock InvokeModel calls whose body reports no usage by Bedrock's token-count headers. A
  Bedrock Agent Runtime `/rerank` call is named after the model in its `modelArn`, with no tokens.
- On Vertex AI: embedding models called with `:predict`; Mistral models, as Mistral; the OpenAI-compatible endpoints
  (`endpoints/openapi/chat/completions`, `endpoints/openapi/responses`, for Model Garden models and Gemini through
  OpenAI libraries, on self-deployed endpoints and the `aiplatform.us.rep` and `aiplatform.eu.rep` hosts too) and AI21
  Jamba, from their OpenAI-style usage. These are priced at Vertex AI's list prices for Gemini 2.5 and 2.0
  (`google/gemini-2.5-flash`) and Llama 3.3 70B (`meta/llama-3.3-70b-instruct-maas`); other models there count tokens
  at no cost. Gemini on an `aiplatform` host is priced at Vertex AI's prices, on `generativelanguage.googleapis.com`
  at the Gemini API's.
- An OpenAI `background: true` response and an xAI deferred completion are counted once, when the finished result is
  fetched. Listing models, fetching a stored response, counting tokens and Ollama's `/api/pull` are relayed, not
  counted.
- Behind a gateway or private endpoint that is not a known provider host, set `llmProvider` so that Gemini and Bedrock
  calls through it are recognised.

The optimisation report, the MCP tool `verify_cost_budget` and the dashboard's estimates price captured calls the
same way, by the host each was sent to. A call through `proxyPassMappings` is captured with the server's own host, so
those three price it at the Gemini API's prices; a call forwarded by `httpForward` is captured with its target host,
unless a request breakpoint changed it before it was sent. The dashboard shows Vertex AI's OpenAI-compatible calls,
Mistral and AI21 Jamba with their tokens, and costs for the Gemini and Llama models above; it has no Mistral prices.

## Reference

`httpLlmResponse`:

| Field | Meaning |
| --- | --- |
| `provider` | the wire format, from [the table above](#pick-the-provider) |
| `model` | the model the answer names |
| `completion` | `text`, `toolCalls`, `toolChoice`, `stopReason`, `usage`, `streaming`, `streamingPhysics`, `reasoningText`, `outputSchema` |
| `embedding` | `dimensions`, `deterministicFromInput`, `seed` |
| `rerank` | `topN`, `deterministicFromInput`, `seed` |
| `moderation` | `flaggedCategories` |
| `contentFilter` | Azure severities: `hate`, `sexual`, `violence`, `selfHarm` |
| `conversationPredicates` | the predicates above, and `normalization` |
| `chaos` | the faults above |

The clients build these with `llmMock(path)` (one answer), `conversation()` (turns) and `llmFailover()` (failures
then success): in Java from `org.mockserver.client.Llm` and `LlmMockBuilder`, in JavaScript from
`mockserver-client/llm` with `mockWithLLM`, in Python from `mockserver` with `apply_to`. In Java, an `httpLlmResponse`
can also be sent the usual way: `.respond(llmResponse().withProvider(Provider.OPENAI).withCompletion(...))`. For AI
assistants, the MCP tools `mock_llm_completion` and `create_llm_conversation` do the same ([MCP tools](mcp-tools.md)).

## Where to go next

| To | Read |
| --- | --- |
| proxy and inspect an agent's real LLM traffic | [Inspecting agent traffic](ai-traffic-inspection.md) |
| get an optimisation brief from captured LLM traffic | [Agent optimisation](ai-optimisation.md) |
| follow LLM tokens and costs in metrics and traces | [Observability](observability.md) |
| move scenarios from your test | [Stateful scenarios](stateful-scenarios.md) |
