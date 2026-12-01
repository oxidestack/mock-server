# Mock LLM APIs (OpenAI, Anthropic, Gemini)

When you test an application that calls an LLM, you face two problems: the real API is slow, costs money, and returns
different results every run. mock-server solves both: tell it which provider your application targets and what the
completion should contain, and it returns a byte-for-byte correct response — including the full streaming SSE framing —
without touching the network.

**In practice:** point your application at mock-server instead of `api.openai.com` (or the equivalent endpoint for your
provider), create one expectation, and your test gets a deterministic, instant, free LLM response every time.

```bash nocheck
# Start the server
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

```bash
# Create an OpenAI-compatible completion mock
curl -s -X PUT http://localhost:1080/mockserver/expectation \
  -H "Content-Type: application/json" \
  -d '{
    "httpRequest":  { "method": "POST", "path": "/v1/chat/completions" },
    "httpLlmResponse": {
      "provider": "OPENAI",
      "model": "gpt-4o",
      "completion": {
        "text": "MockServer is a free, open-source HTTP mock server.",
        "stopReason": "stop",
        "usage": { "inputTokens": 12, "outputTokens": 9 }
      }
    }
  }'

# Your application can now call http://localhost:1080/v1/chat/completions
# and receive a correctly formatted OpenAI response.
```

mock-server can mock LLM API responses from any major provider using the `httpLlmResponse` action. You describe the
completion in a provider-neutral format and mock-server encodes it into the correct wire format for the target provider
— headers, JSON structure, streaming framing, and all. This lets you test AI-powered applications deterministically,
without calling a real LLM.

- [Basic completion mock](#basic-completion-mock)
- [Supported providers](#supported-providers)
- [Streaming responses](#streaming-responses)
- [Tool calls](#tool-calls)
- [Embeddings](#embeddings)
- [Rerank](#rerank)
- [Multimodal request recognition (images and audio)](#multimodal-request-recognition-images-and-audio)
- [Multi-turn conversations](#multi-turn-conversations)
- [Session isolation](#session-isolation)
- [Cost budget](#cost-budget)
- [Moderation, content filter & refusal](#moderation-content-filter--refusal)
- [Chaos / fault injection](#chaos--fault-injection)
- [Realtime voice APIs (OpenAI Realtime, Gemini Live)](#realtime-voice-apis-openai-realtime-gemini-live)
- [Streaming — client examples (all languages)](#streaming--client-examples)

## Basic completion mock

Create an expectation with an `httpLlmResponse` action. The `provider` tells mock-server which wire format to produce;
the `completion` describes what to return.

The Java client has a typed fluent API (`LlmMockBuilder` + `HttpLlmResponse`). All other clients send the expectation as
raw JSON using their generic expectation method (`mockAnyResponse` in JavaScript; a direct PUT to
`/mockserver/expectation` in other languages).

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.LlmMockBuilder.llmMock;
import static org.mockserver.model.Completion.completion;
import static org.mockserver.model.Provider.OPENAI;
import static org.mockserver.model.Usage.usage;

// OpenAI — POST /v1/chat/completions
llmMock("/v1/chat/completions")
    .withProvider(OPENAI)
    .withModel("gpt-4o")
    .respondingWith(
        completion()
            .withText("MockServer is an open-source HTTP mock server.")
            .withStopReason("stop")
            .withUsage(usage().withInputTokens(12).withOutputTokens(8))
    )
    .applyTo(mockServerClient);
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

// OpenAI — POST /v1/chat/completions
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "method": "POST",
        "path": "/v1/chat/completions"
    },
    "httpLlmResponse": {
        "provider": "OPENAI",
        "model": "gpt-4o",
        "completion": {
            "text": "MockServer is an open-source HTTP mock server.",
            "stopReason": "stop",
            "usage": { "inputTokens": 12, "outputTokens": 8 }
        }
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
import requests

# OpenAI — POST /v1/chat/completions
requests.put(
    "http://localhost:1080/mockserver/expectation",
    json={
        "httpRequest": {
            "method": "POST",
            "path": "/v1/chat/completions"
        },
        "httpLlmResponse": {
            "provider": "OPENAI",
            "model": "gpt-4o",
            "completion": {
                "text": "MockServer is an open-source HTTP mock server.",
                "stopReason": "stop",
                "usage": {"inputTokens": 12, "outputTokens": 8}
            }
        }
    }
)

# Anthropic — POST /v1/messages
requests.put(
    "http://localhost:1080/mockserver/expectation",
    json={
        "httpRequest": {
            "method": "POST",
            "path": "/v1/messages"
        },
        "httpLlmResponse": {
            "provider": "ANTHROPIC",
            "model": "claude-sonnet-4-20250514",
            "completion": {
                "text": "MockServer is an open-source HTTP mock server.",
                "stopReason": "end_turn",
                "usage": {"inputTokens": 12, "outputTokens": 8}
            }
        }
    }
)
```

**Ruby**

```ruby
require 'net/http'
require 'json'

# OpenAI — POST /v1/chat/completions
uri = URI('http://localhost:1080/mockserver/expectation')
http = Net::HTTP.new(uri.host, uri.port)
req = Net::HTTP::Put.new(uri.path, 'Content-Type' => 'application/json')
req.body = JSON.generate({
  'httpRequest' => { 'method' => 'POST', 'path' => '/v1/chat/completions' },
  'httpLlmResponse' => {
    'provider' => 'OPENAI',
    'model' => 'gpt-4o',
    'completion' => {
      'text' => 'MockServer is an open-source HTTP mock server.',
      'stopReason' => 'stop',
      'usage' => { 'inputTokens' => 12, 'outputTokens' => 8 }
    }
  }
})
http.request(req)

# Anthropic — POST /v1/messages
req = Net::HTTP::Put.new(uri.path, 'Content-Type' => 'application/json')
req.body = JSON.generate({
  'httpRequest' => { 'method' => 'POST', 'path' => '/v1/messages' },
  'httpLlmResponse' => {
    'provider' => 'ANTHROPIC',
    'model' => 'claude-sonnet-4-20250514',
    'completion' => {
      'text' => 'MockServer is an open-source HTTP mock server.',
      'stopReason' => 'end_turn',
      'usage' => { 'inputTokens' => 12, 'outputTokens' => 8 }
    }
  }
})
http.request(req)
```

**Go**

```go
package main

import (
    "bytes"
    "encoding/json"
    "net/http"
)

func createLlmExpectations() {
    // OpenAI — POST /v1/chat/completions
    putExpectation("/v1/chat/completions", "OPENAI", "gpt-4o", "stop")
    // Anthropic — POST /v1/messages
    putExpectation("/v1/messages", "ANTHROPIC", "claude-sonnet-4-20250514", "end_turn")
}

func putExpectation(path, provider, model, stopReason string) {
    body, _ := json.Marshal(map[string]interface{}{
        "httpRequest": map[string]interface{}{
            "method": "POST",
            "path":   path,
        },
        "httpLlmResponse": map[string]interface{}{
            "provider": provider,
            "model":    model,
            "completion": map[string]interface{}{
                "text":       "MockServer is an open-source HTTP mock server.",
                "stopReason": stopReason,
                "usage":      map[string]int{"inputTokens": 12, "outputTokens": 8},
            },
        },
    })
    req, _ := http.NewRequest(http.MethodPut,
        "http://localhost:1080/mockserver/expectation", bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;
using System.Text.Json;

using var client = new HttpClient();

// OpenAI — POST /v1/chat/completions
var openAi = new
{
    httpRequest = new { method = "POST", path = "/v1/chat/completions" },
    httpLlmResponse = new
    {
        provider = "OPENAI",
        model = "gpt-4o",
        completion = new
        {
            text = "MockServer is an open-source HTTP mock server.",
            stopReason = "stop",
            usage = new { inputTokens = 12, outputTokens = 8 }
        }
    }
};
await client.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(JsonSerializer.Serialize(openAi), Encoding.UTF8, "application/json"));

// Anthropic — POST /v1/messages
var anthropic = new
{
    httpRequest = new { method = "POST", path = "/v1/messages" },
    httpLlmResponse = new
    {
        provider = "ANTHROPIC",
        model = "claude-sonnet-4-20250514",
        completion = new
        {
            text = "MockServer is an open-source HTTP mock server.",
            stopReason = "end_turn",
            usage = new { inputTokens = 12, outputTokens = 8 }
        }
    }
};
await client.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(JsonSerializer.Serialize(anthropic), Encoding.UTF8, "application/json"));
```

**Rust**

```rust
use serde_json::json;

// OpenAI — POST /v1/chat/completions
let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/expectation")
    .json(&json!({
        "httpRequest": {
            "method": "POST",
            "path": "/v1/chat/completions"
        },
        "httpLlmResponse": {
            "provider": "OPENAI",
            "model": "gpt-4o",
            "completion": {
                "text": "MockServer is an open-source HTTP mock server.",
                "stopReason": "stop",
                "usage": { "inputTokens": 12, "outputTokens": 8 }
            }
        }
    }))
    .send()
    .unwrap();

// Anthropic — POST /v1/messages
client.put("http://localhost:1080/mockserver/expectation")
    .json(&json!({
        "httpRequest": {
            "method": "POST",
            "path": "/v1/messages"
        },
        "httpLlmResponse": {
            "provider": "ANTHROPIC",
            "model": "claude-sonnet-4-20250514",
            "completion": {
                "text": "MockServer is an open-source HTTP mock server.",
                "stopReason": "end_turn",
                "usage": { "inputTokens": 12, "outputTokens": 8 }
            }
        }
    }))
    .send()
    .unwrap();
```

**PHP**

```php
<?php
$expectations = [
    // OpenAI — POST /v1/chat/completions
    [
        'httpRequest' => ['method' => 'POST', 'path' => '/v1/chat/completions'],
        'httpLlmResponse' => [
            'provider' => 'OPENAI',
            'model' => 'gpt-4o',
            'completion' => [
                'text' => 'MockServer is an open-source HTTP mock server.',
                'stopReason' => 'stop',
                'usage' => ['inputTokens' => 12, 'outputTokens' => 8],
            ],
        ],
    ],
    // Anthropic — POST /v1/messages
    [
        'httpRequest' => ['method' => 'POST', 'path' => '/v1/messages'],
        'httpLlmResponse' => [
            'provider' => 'ANTHROPIC',
            'model' => 'claude-sonnet-4-20250514',
            'completion' => [
                'text' => 'MockServer is an open-source HTTP mock server.',
                'stopReason' => 'end_turn',
                'usage' => ['inputTokens' => 12, 'outputTokens' => 8],
            ],
        ],
    ],
];
foreach ($expectations as $expectation) {
    $ch = curl_init('http://localhost:1080/mockserver/expectation');
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, 'PUT');
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($expectation));
    curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
    curl_exec($ch);
    curl_close($ch);
}
```

**REST API**

```bash
# OpenAI — POST /v1/chat/completions
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/chat/completions"
  },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "text": "MockServer is an open-source HTTP mock server.",
      "stopReason": "stop",
      "usage": { "inputTokens": 12, "outputTokens": 8 }
    }
  }
}'

# Anthropic — POST /v1/messages
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/messages"
  },
  "httpLlmResponse": {
    "provider": "ANTHROPIC",
    "model": "claude-sonnet-4-20250514",
    "completion": {
      "text": "MockServer is an open-source HTTP mock server.",
      "stopReason": "end_turn",
      "usage": { "inputTokens": 12, "outputTokens": 8 }
    }
  }
}'
```

<!-- /tabs -->

When a request matches `POST /v1/chat/completions`, mock-server returns an OpenAI-formatted JSON response with the
specified text, model, stop reason, and token usage — including the correct `id`, `created`, and `object` fields that
the OpenAI SDK expects.

A `stopReason` is converted to the value each provider uses, so you can share one expectation across providers. For
example, `length` becomes `max_tokens` for Anthropic and Bedrock InvokeModel, `MAX_TOKENS` for Gemini, and `done_reason:
"length"` for Ollama; `stop` becomes `end_turn` for Anthropic. Ollama's final message always has a `done_reason`: `stop`
unless you set a max-tokens value. When an Ollama reply is streamed, its tool calls arrive in a message before that
final one, as Ollama sends them, and the final message holds only the stop reason and token counts.

`OPENROUTER` reports two values on each choice, as OpenRouter does: `finish_reason`, normalised to `stop`, `length`,
`tool_calls` or `content_filter`, and `native_finish_reason`, the raw value of the model behind it. Set `stopReason` to
that model's own value to mock it: with `STOP` (a Gemini model) or `end_turn` (a Claude model) a choice has
`"finish_reason": "stop"` and that value as its `native_finish_reason`. Without a `stopReason` both fields have the same
value. In a stream, `native_finish_reason` is `null` until the chunk that carries the `finish_reason`.

## Supported providers

Each provider value produces the correct API response format for that provider's SDK:

| Provider | Typical API path | Notes |
| --- | --- | --- |
| `OPENAI` | `/v1/chat/completions` | Chat Completions API format |
| `OPENAI_RESPONSES` | `/v1/responses` | OpenAI Responses API format |
| `ANTHROPIC` | `/v1/messages` | Anthropic Messages API format |
| `GEMINI` | `/v1beta/models/{model}:generateContent` | Google Gemini format |
| `BEDROCK` | `/model/{model}/converse` `/model/{model}/converse-stream` `/model/{model}/invoke` `/model/{model}/invoke-with-response-stream` | AWS Bedrock. The request path picks the format: `converse` paths return the Converse API format, and `invoke` paths return the InvokeModel format for Anthropic Claude. See [AWS Bedrock: Converse and InvokeModel](#aws-bedrock-converse-and-invokemodel) . |
| `AZURE_OPENAI` | `/openai/deployments/{deployment}/chat/completions` | Azure-hosted OpenAI format (delegates to OpenAI codec) |
| `OLLAMA` | `/api/chat`, `/api/generate` | Ollama local model API format; a request to `/api/generate` gets the text in a top-level `response` field, as Ollama returns it. A request with no prompt (or an empty `messages` list) only loads the model, so it gets Ollama's empty reply with `done_reason: "load"`, or `"unload"` when `keep_alive` is `0`, instead of the expectation's text |
| `COHERE` | `/v2/rerank`, `/v1/rerank` | Cohere rerank API format (rerank only — see [Rerank](#rerank) ) |
| `VOYAGE` | `/v1/rerank` | Voyage AI rerank API format (rerank only — see [Rerank](#rerank) ) |
| `MISTRAL` | `/v1/chat/completions` | Mistral AI ( `api.mistral.ai`) — OpenAI-chat-compatible format |
| `XAI` | `/v1/chat/completions` | xAI / Grok ( `api.x.ai`) — OpenAI-chat-compatible format |
| `DEEPSEEK` | `/v1/chat/completions` | DeepSeek ( `api.deepseek.com`) — OpenAI-chat-compatible format |
| `GROQ` | `/openai/v1/chat/completions` | Groq ( `api.groq.com`, which serves the API under an `/openai` prefix) — OpenAI-chat-compatible format |
| `OPENROUTER` | `/api/v1/chat/completions` | OpenRouter ( `openrouter.ai`, which serves the API under an `/api` prefix) — OpenAI-chat-compatible format |
| `ORCAROUTER` | `/v1/chat/completions` | OrcaRouter ( `api.orcarouter.ai`) — OpenAI-chat-compatible format |

`MISTRAL`, `XAI`, `DEEPSEEK`, `GROQ`, `OPENROUTER` and `ORCAROUTER` serve the same Chat Completions wire format as
OpenAI, so they produce identical response bodies. They all match on a `/chat/completions` path, so it is the HOST that
tells them apart — pick the value that names the service you are standing in for. When mock-server is proxying, that is
what makes the captured traffic show up as LLM traffic with the right provider and pricing.

### AWS Bedrock: converse and InvokeModel

AWS Bedrock has two APIs that return different JSON, and `BEDROCK` supports both. mock-server picks the format from the
path of the incoming request, so the same expectation works with whichever API your code calls:

| Request path ends with | Response format |
| --- | --- |
| `/converse` | Converse API: `{"output":{"message":{"role":"assistant","content":[{"text":"..."}]}},"stopReason":"end_turn","usage":{"inputTokens":5,"outputTokens":5,"totalTokens":10},"metrics":{"latencyMs":0}}`. The same format for every model (Claude, Titan, Nova, Llama, …). Tool calls are `{"toolUse":{"toolUseId":"...","name":"...","input":{...}}}` content blocks. |
| `/converse-stream` | ConverseStream: binary AWS event-stream ( `application/vnd.amazon.eventstream`) carrying `messageStart`, `contentBlockStart` (tool calls only), `contentBlockDelta`, `contentBlockStop`, `messageStop` and a final `metadata` event with `usage` and `metrics`. Each event's JSON is sent as-is, the way AWS sends it. |
| `/invoke` | InvokeModel for Anthropic Claude: the Anthropic Messages body ( `content[]`, `stop_reason`, `usage.input_tokens` / `output_tokens`). It carries `"container": null` but, as on real Bedrock, no `diagnostics` field. |
| `/invoke-with-response-stream` | InvokeModelWithResponseStream: binary AWS event-stream where each `chunk` event wraps an Anthropic streaming event as `{"bytes":"<base64>"}`. As on Bedrock, the last event ( `message_stop`) also carries `amazon-bedrock-invocationMetrics`: the completion's `inputTokenCount` and `outputTokenCount`, cache read and write counts when its usage sets either, and `invocationLatency` and `firstByteLatency` in milliseconds, taken from the streaming physics. LangChain's `ChatBedrock` reads a streamed call's token usage from this object. |

If the path doesn't end with one of these (for example, a gateway path), mock-server looks at the request body instead.
A Converse-style body (content blocks such as `{"text":"..."}`, or an `inferenceConfig` or `toolConfig` field) gets the
Converse format. Anything else gets the InvokeModel format, which is what `BEDROCK` returned before Converse support was
added. For streaming, set `"streaming": true` on the completion, just as for other providers.

In the Converse format, `totalTokens` is `inputTokens + outputTokens`, plus `cachedInputTokens` and
`cacheCreationTokens` if you set them. Those two appear in the response as `cacheReadInputTokens` and
`cacheWriteInputTokens`. This follows AWS, where `inputTokens` counts only the input tokens that weren't read from or
written to the cache. `metrics.latencyMs` is always `0`; use [streaming physics](#streaming-responses) or a response
delay to simulate latency. Conversation matchers read Converse requests too: the `system` text blocks, the
`messages[].content[]` text, image, `toolUse` and `toolResult` blocks. Any `stopReason` you set is converted to one of
the values AWS accepts, so AWS SDKs can always read it. For example, `refusal` becomes `content_filtered`, and
unrecognised values become `end_turn`.

Chaos follows the API too. A `contentFilterBlockProbability` block on a Converse request returns a Converse response
with `stopReason` `content_filtered`; on InvokeModel it returns the Anthropic refusal (`stop_reason` `refusal` with a
`stop_details` object). Injected errors and structured-output enforcement errors use the AWS error body on both APIs, as
Bedrock does, for example `{"__type":"ThrottlingException","message":"..."}` for a 429.

The dashboard shows Bedrock Converse and InvokeModel traffic as Bedrock, with the messages, reply and token counts.
InvokeModel calls to models other than Claude and Nova (for example Llama or Titan) are labelled Bedrock but show no
reply or token counts.

## Streaming responses

Set `streaming` to `true` on the completion to return a stream instead of a single JSON response. mock-server splits the
text into token-sized chunks and sends them as streaming chunks in the provider's native streaming format (SSE for most
providers; NDJSON for Ollama; binary AWS event-stream for Bedrock). Gemini follows the request, as the real API does: a
`streamGenerateContent` request with `?alt=sse` gets SSE, and one without it gets a single JSON array of response chunks
(`application/json`), which is what Google's REST client libraries expect.

By default the text is split into fine, **subword-sized** chunks that closely match how a real provider streams tokens
(so a streamed response emits more, smaller deltas). Set `subwordStreaming` to `false` in `streamingPhysics` if you
prefer the coarser whole-word chunking (one chunk per word). The timing controls below behave identically in both modes
— subword chunking simply produces more deltas, which makes the overall stream take slightly longer at the same
`tokensPerSecond` rate.

Use `streamingPhysics` to control timing — useful for testing loading indicators, timeouts, and backpressure handling:

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/chat/completions"
  },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "text": "This response is streamed token by token.",
      "streaming": true,
      "streamingPhysics": {
        "timeToFirstToken": {
          "timeUnit": "MILLISECONDS",
          "value": 200
        },
        "tokensPerSecond": 50,
        "jitter": 0.1,
        "seed": 42
      },
      "usage": {
        "inputTokens": 10,
        "outputTokens": 8
      }
    }
  }
}
```

| Field | Description |
| --- | --- |
| `timeToFirstToken` | Delay before the first SSE event is sent |
| `tokensPerSecond` | Base token emission rate (1 – 10000) |
| `jitter` | Fractional uniform deviation from the base rate (0.0 – 1.0) |
| `seed` | PRNG seed for reproducible inter-token timing |
| `subwordStreaming` | Whether to stream fine subword-sized deltas ( `true`, the default) or coarser whole-word deltas ( `false`). Subword deltas are closer to a real provider's per-token stream |

**Token usage in an OpenAI stream.** For `OPENAI`, `AZURE_OPENAI`, `XAI` and `ORCAROUTER`, a stream carries the `usage`
above only when the request asks for it, as the real APIs do. Four providers send it without being asked, as their real
APIs do: `MISTRAL` puts `usage` on the chunk with the `finish_reason`, `DEEPSEEK` does too (and when asked, also sends
`"usage": null` on every other chunk, with no separate usage chunk), `GROQ` puts it in `x_groq.usage` on that chunk, and
`OPENROUTER` always ends the stream with the usage chunk shown below, though its usage chunk has one choice with an
empty `delta` that repeats the `finish_reason`, as OpenRouter's does, where OpenAI's has none. Some AI SDKs ask by
default (the Vercel AI SDK does); in LangChain set `stream_usage`, and with the OpenAI SDKs pass `stream_options`. The
request sets `stream_options`:

```json
{
  "model": "gpt-4o",
  "stream": true,
  "stream_options": { "include_usage": true },
  "messages": [{ "role": "user", "content": "Hello" }]
}
```

Every chunk then carries `"usage": null`, and one extra chunk with an empty `choices` array and the token counts comes
just before `[DONE]`:

```text
data: {"id":"chatcmpl-...","object":"chat.completion.chunk","created":1759478400,"model":"gpt-4o","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":null}

data: {"id":"chatcmpl-...","object":"chat.completion.chunk","created":1759478400,"model":"gpt-4o","choices":[],"usage":{"prompt_tokens":10,"completion_tokens":8,"total_tokens":18}}

data: [DONE]
```

Without `include_usage` no chunk has a `usage` field. A non-streaming response always includes `usage`.

## Tool calls

To mock an LLM response that invokes tools (function calling), add `toolCalls` to the completion:

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/chat/completions"
  },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "toolCalls": [
        {
          "id": "call_abc123",
          "name": "get_weather",
          "arguments": "{\"location\": \"London\"}"
        }
      ],
      "stopReason": "tool_use"
    }
  }
}
```

A tool call's `id` is returned as the tool-call id your client sends back with the tool result: `tool_calls[].id` for
OpenAI and the OpenAI-compatible providers, the `tool_use` block's `id` for Anthropic and Bedrock, `call_id` for the
OpenAI Responses API, `toolUseId` for the Bedrock Converse API, and `functionCall.id` for Gemini and `tool_calls[].id`
for Ollama. Leave it out and mock-server generates one in the provider's format (Gemini and Ollama then send none, as
their APIs allow).

For OpenAI-compatible mocks you can also set `toolChoice` on the completion to model the request's `tool_choice`
directive. It accepts `auto`, `none`, `required`, or a named tool. When `toolChoice` is `required` and a tool call is
configured, the mocked response's `finish_reason` is forced to `tool_calls` (for both non-streaming and streaming
responses), matching how OpenAI behaves when a caller forces a tool call. Omitting `toolChoice` leaves the finish reason
behaviour unchanged.

```json
{
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "toolChoice": "required",
      "toolCalls": [
        { "name": "get_weather", "arguments": "{\"location\": \"London\"}" }
      ]
    }
  }
}
```

With the `OPENAI_RESPONSES` provider, each tool call is returned as a `function_call` output item with an item `id`
(`fc_…`) and a separate `call_id` (`call_…`), as the real Responses API does. If you set an `id` on the tool call, such
as `call_abc123` above, that becomes the `call_id`. Your agent sends the tool's result back as a `function_call_output`
carrying that `call_id`, and that is what `containsToolResultFor` matches on. This also works when the next request
sends only the result plus `previous_response_id`, whether or not the earlier turn was streamed. When streaming, the
arguments arrive as `response.function_call_arguments.delta` events, and the final `response.completed` event carries
the whole response, including its `output`. The OpenAI Agents SDK reads each turn from that event.

The streamed arguments are split into small pieces the same way text is, one `delta` event per piece, and each event is
paced by `tokensPerSecond` when you set [streaming physics](#streaming-responses). A streamed tool call with long
arguments therefore takes longer with `OPENAI_RESPONSES` than with the other providers, which send a tool call's
arguments in one piece.

## Embeddings

Mock an embeddings endpoint by setting `embedding` instead of `completion`. mock-server returns a provider-correct
embeddings response with a vector of the requested size. Set `deterministicFromInput` to `true` so the same input text
always produces the same (L2-normalised) vector — ideal for reproducible tests of retrieval / vector-search code.

When `deterministicFromInput` is `true`, the vector is also **semantically plausible**: it is derived from the words and
character n-grams in the input text, so texts that share vocabulary get a **higher cosine similarity** and unrelated
texts are near-orthogonal. This means your retrieval / RAG code can rank related documents above unrelated ones offline
— for example `"the cat sat on the mat"` scores far higher against `"a cat sits on a mat"` than against `"quarterly
financial report"` — with no real embedding model and deterministic results for the same input, seed, and dimensions.

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/embeddings"
  },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "text-embedding-3-small",
    "embedding": {
      "dimensions": 1536,
      "deterministicFromInput": true,
      "seed": 42
    }
  }
}
```

mock-server reads each provider's own input field and returns **one vector per input**, in the order sent, so a batch of
documents gets a batch of vectors. With `deterministicFromInput`, the same text gets the same vector in every request
and on every provider, as long as the seed and dimensions match.

| Provider and endpoint | Input read from the request | Response shape | Default dimensions |
| --- | --- | --- | --- |
| `OPENAI`, `AZURE_OPENAI` and the OpenAI-compatible providers (for example `MISTRAL`) | `input`: a string, an array of strings, or token arrays | `{"object":"list","data":[{"object":"embedding","index":0,"embedding":[...]}, ...],"model":...,"usage":{...}}`, one `data` entry per input. An empty `input` ( `""`, `[]`, or an empty entry in the array) is rejected with a 400 `invalid_request_error`, as the real API does. The request's `model` is echoed. With `"encoding_format":"base64"`, which the OpenAI SDKs send by default, each embedding is a base64 string | 1536 |
| `GEMINI` `:embedContent` | `content.parts[].text` | `{"embedding":{"values":[...]},"usageMetadata":{...}}` | 768 |
| `GEMINI` `:batchEmbedContents` | `requests[].content.parts[].text` | `{"embeddings":[{"values":[...]}, ...],"usageMetadata":{...}}`, one per request | 768 |
| `OLLAMA` `/api/embed` | `input`: a string or an array of strings | `{"model":...,"embeddings":[[...], ...],"prompt_eval_count":N,...}`, one per input | 768 |
| `OLLAMA` `/api/embeddings` (deprecated) | `prompt` | `{"embedding":[...]}` | 768 |
| `BEDROCK` Titan Text Embeddings V2 ( `amazon.titan-embed-text-v2:0`, also the default when no embedding model is named) | `inputText` | `{"embedding":[...],"inputTextTokenCount":N,"embeddingsByType":{"float":[...]}}`. `embeddingTypes` can add `binary` | 1024 |
| `BEDROCK` Titan Embeddings G1 ( `amazon.titan-embed-text-v1`) | `inputText` | `{"embedding":[...],"inputTextTokenCount":N}` | 1536 |
| `BEDROCK` Titan Multimodal Embeddings G1 ( `amazon.titan-embed-image-v1`) | `inputText` | `{"embedding":[...],"inputTextTokenCount":N}` | 1024 |
| `BEDROCK` Cohere Embed v3 ( `cohere.embed-english-v3`, `cohere.embed-multilingual-v3`) | `texts`, or one image in `images` | `{"id":...,"embeddings":[[...], ...],"response_type":"embeddings_floats","texts":[...]}`, one per text or image (for an image, `texts` is empty and `images` describes it as `{"width":...,"height":...,"format":"png","bit_depth":24}`, read from the PNG or JPEG header; a PNG or JPEG whose header cannot be read is described with zeros. As on AWS, an image that is not a `data:image/jpeg` or `data:image/png` data URI, such as a WebP or GIF, gets a `400` `ValidationException`). With `embedding_types`, `embeddings` is an object keyed by type ( `float`, `int8`, `uint8`, `binary`, `ubinary`) and `response_type` is `embeddings_by_type` | 1024 |
| `BEDROCK` Cohere Embed v4 ( `cohere.embed-v4:0`) | `texts`, up to 96 `images`, or the text and image parts of each `inputs` item | As Cohere Embed v3, without `images`. On both v3 and v4, as on AWS, an image larger than 5 MB gets a `400` `ValidationException`; the mock measures the decoded image and allows up to 5 MiB, so it never rejects an image AWS would accept | 1536 |

For `BEDROCK`, the model comes from the request path (`/model/{modelId}/invoke`), then from the expectation's `model`.
Region-prefixed IDs such as `us.cohere.embed-v4:0` work. If neither names an embedding model, a request with `texts`,
`inputs` or `images` gets the Cohere shape and any other request gets the Titan V2 shape. With `deterministicFromInput`,
the same image always gets the same vector. Sending both `texts` and `images` is rejected, as on Bedrock.

As on Bedrock, a non-streaming `BEDROCK` InvokeModel response also reports its token counts in the
`X-Amzn-Bedrock-Input-Token-Count` header and, for a completion, the `X-Amzn-Bedrock-Output-Token-Count` header. Clients
such as LangChain's `ChatBedrock` read usage from these headers. If the completion's `usage` sets `cachedInputTokens` or
`cacheCreationTokens`, the response also has the `X-Amzn-Bedrock-Cache-Read-Input-Token-Count` and
`X-Amzn-Bedrock-Cache-Write-Input-Token-Count` headers, as Bedrock sends for models that support prompt caching; a count
you leave unset is sent as 0. For a Titan embedding the input count is `inputTextTokenCount`; for a Cohere embedding it
is an estimate of about four characters per token of the texts, with images not counted. Converse and streaming
responses have no token-count headers, as on Bedrock.

`dimensions` on the expectation sets the vector length. If it is not set, the size the request asks for (`dimensions`,
`outputDimensionality` or `output_dimension`) is used, and then the default above. `seed` makes the deterministic vector
reproducible across runs. `dimensions` on the expectation must be at least 1.

mock-server rejects an embedding request that is over a limit with a `400` in the provider's own error format. Some of
the limits copy the real provider's: the Titan and Cohere sizes and embedding types, 96 Cohere texts or inputs, 100
Gemini `requests` in one batch, 2,048 OpenAI inputs, and OpenAI's 300,000 tokens per request and 8,192 tokens per input
(checked only for token arrays, see below). The rest are mock-server's own limits, which keep its responses small: 8,192
dimensions, 2,048 Ollama inputs, and the total number of vector values. A request is rejected when:

- the request asks for more than 8,192 dimensions, or for a size that is not a positive whole number;
- the request asks for a size the provider does not offer: Titan Text Embeddings V2 `dimensions` must be 256, 512 or
  1024, Titan Multimodal `embeddingConfig.outputEmbeddingLength` 256, 384 or 1024, and Cohere Embed v4
  `output_dimension` 256, 512, 1024 or 1536;
- the request has more than 2,048 inputs, more than 100 Gemini `requests`, or more than 96 Cohere `texts` or `inputs`;
- an `OPENAI` or `AZURE_OPENAI` request is certainly over 300,000 tokens, with OpenAI's `max_tokens_per_request` error.
  mock-server has no tokeniser, so it counts a token array as its length and each text as just one token: a request of
  token arrays over the limit is rejected, but text inputs are never rejected for their length, so a batch the real API
  would accept is never refused. The response's `usage.prompt_tokens` still estimates text at about four characters a
  token;
- an `OPENAI` or `AZURE_OPENAI` token array is longer than 8,192 tokens, the limit for one input to any OpenAI embedding
  model, with OpenAI's `invalid_request_error` ("This model's maximum context length is 8192 tokens, however you
  requested ..."). A text input is never rejected for its length, because only the model's tokeniser can count it;
- the request asks for a Cohere `embedding_types` or Titan `embeddingTypes` value the provider does not have;
- the response would hold more than 262,144 vector values in total (inputs × dimensions, and × the number of Cohere
  embedding types), for example 171 inputs at 1,536 dimensions. An OpenAI-style request with
  `"encoding_format":"base64"`, which the OpenAI SDKs send by default, may hold four times as many, 1,048,576 (682
  inputs at 1,536 dimensions), because a base64 value is about a quarter of the size;
- with `deterministicFromInput`, an input is longer than 1,048,576 characters (building a vector from text uses memory
  in proportion to its length; random vectors have no such limit). This is more than any real embedding provider accepts
  in one input, so it only stops oversized test data.

These limits keep the largest embedding response at about 5.6 MB, so a small request cannot make mock-server build a
very large one. If a test needs a bigger batch, raise the [configuration property](configuration.md)
`llmEmbeddingMaxResponseValues` (for example to `384000` for a LangChain batch of 1,000 inputs at 1,536 dimensions),
send the batch in several requests, or set a smaller `dimensions` on the expectation: 2,048 inputs fit at 128
dimensions. For longer inputs, raise `llmEmbeddingMaxInputCharacters`.

`ANTHROPIC` and `OPENAI_RESPONSES` have no embeddings endpoint and return an error if used for an embedding mock.

## Rerank

Mock a rerank endpoint by setting `rerank` with the `COHERE` or `VOYAGE` provider. mock-server reads the candidate
documents from the request body's `documents` array and returns one result per document — each with its original `index`
and a `relevance_score` — sorted from most to least relevant. Set `deterministicFromInput` to `true` so the same
documents always score the same way. mock-server returns as many results as the request asks for (Cohere `top_n`, Voyage
`top_k`); set `topN` on the expectation to override that.

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/rerank"
  },
  "httpLlmResponse": {
    "provider": "COHERE",
    "rerank": {
      "topN": 3,
      "deterministicFromInput": true,
      "seed": 42
    }
  }
}
```

Each provider returns its own response envelope around the same per-document scores (`{"index": N, "relevance_score":
F}`), sorted by descending relevance:

| Provider | Response shape |
| --- | --- |
| `COHERE` | `{"results": [{"index": 1, "relevance_score": 0.9123}, ...], "id": "...", "meta": {"api_version": {"version": "2"}, "billed_units": {"search_units": 1}}}`. The version is `"2"` for `/v2/rerank` and `"1"` otherwise. On v1, `"return_documents": true` adds each document as it was sent: a structured document keeps all its fields, and a string document becomes `"document": {"text": "..."}`. v1's `rank_fields` is accepted but, as relevance scores are generated, has no effect |
| `VOYAGE` | `{"object": "list", "data": [{"index": 1, "relevance_score": 0.9123}, ...], "model": "rerank-2.5", "usage": {"total_tokens": 63}}`, echoing the request's `model`. `total_tokens` follows the way Voyage documents a rerank request's token limit, the query's tokens times the number of documents plus every document's tokens, estimated at about four characters per token. `"return_documents": true` adds each `"document"` as a string |

Documents may be plain strings or objects with a `text` field (Cohere's structured form) — both are read from the
request's `documents` array. A `VOYAGE` request with more than 1,000 documents gets a `400` with Voyage's `{"detail":
"..."}` error body, as the real API does. Voyage's limits on query tokens and on total tokens are not checked: a rerank
request sends only text, which mock-server cannot count exactly without Voyage's tokeniser.

## Multimodal request recognition (images and audio)

When matching against requests, mock-server recognises **image** and **audio** content parts in the decoded
conversation, so conversation predicates can assert that a message contained an image or an audio clip (and, where the
provider declares it, the media type or audio format). For the OpenAI-compatible format this covers `image_url` and
`input_audio` content parts. This is request-side recognition only — mock-server notes the presence (and how many) but
does not store the media bytes or generate image/audio responses.

## Multi-turn conversations

For agent testing, you often need to script a sequence of LLM responses that depend on what the agent sent. mock-server
supports this through **conversation predicates** combined with **scenario state** to create multi-turn conversation
flows.

Each turn uses `conversationPredicates` to match against the conversation history in the request body, and scenario
state to track which turn the conversation is on:

```json
[
  {
    "httpRequest": {
      "method": "POST",
      "path": "/v1/chat/completions"
    },
    "httpLlmResponse": {
      "provider": "OPENAI",
      "model": "gpt-4o",
      "completion": {
        "text": "I'll look up the weather for you.",
        "toolCalls": [
          {
            "id": "call_1",
            "name": "get_weather",
            "arguments": "{\"location\": \"London\"}"
          }
        ],
        "stopReason": "tool_use"
      },
      "conversationPredicates": {
        "turnIndex": 0,
        "latestMessageContains": "weather"
      }
    },
    "times": { "remainingTimes": 1 }
  },
  {
    "httpRequest": {
      "method": "POST",
      "path": "/v1/chat/completions"
    },
    "httpLlmResponse": {
      "provider": "OPENAI",
      "model": "gpt-4o",
      "completion": {
        "text": "The weather in London is 18C and sunny.",
        "stopReason": "stop"
      },
      "conversationPredicates": {
        "containsToolResultFor": "get_weather"
      }
    },
    "times": { "remainingTimes": 1 }
  }
]
```

### Conversation predicates

Predicates match against the parsed conversation in the request body (decoded using the provider's message format):

| Predicate | Description |
| --- | --- |
| `turnIndex` | Match when the assistant turn count equals this value (0-based) |
| `latestMessageContains` | Match when the last message contains this substring |
| `latestMessageMatches` | Match when the last message matches this regex pattern |
| `latestMessageRole` | Match when the last message has this role (e.g. `user`, `tool`) |
| `containsToolResultFor` | Match when the conversation contains a tool result for this tool name |
| `semanticMatchAgainst` | Opt-in, exploratory: the expected meaning the latest message should express, judged by a runtime LLM. Off by default — ignored unless `mockserver.llmSemanticMatchingEnabled` is set and a backend resolves. Non-deterministic; for exploration only, never for CI assertions. |

### Prompt normalisation

Agent prompts are dynamically assembled, so exact-byte matching can be brittle. Add a `normalization` object to the
predicates to apply deterministic transforms before matching:

```jsonc
"conversationPredicates": {
  "latestMessageContains": "search for weather",
  "normalization": {
    "collapseWhitespace": true,
    "lowercase": true,
    "sortJsonKeys": true
  }
}
```

### Java client API

The Java client's `Llm.conversation()` builder (`org.mockserver.client.LlmConversationBuilder`) produces the same turn
expectations without hand-writing the JSON above. Each `turn()` block sets its match predicates (`whenTurnIndex`,
`whenLatestMessageContains`, `whenLatestMessageMatches`, `whenLatestMessageRole`, `whenContainsToolResultFor`,
`whenSemanticMatch`) and its response, chained with `andThen()`; `applyTo(...)` registers every turn under a single
auto-generated scenario name so turns are matched in order:

```java
import static org.mockserver.client.Llm.conversation;
import static org.mockserver.client.Llm.completion;
import static org.mockserver.client.Llm.toolUse;
import static org.mockserver.model.Provider.OPENAI;

conversation()
    .withPath("/v1/chat/completions")
    .withProvider(OPENAI)
    .withModel("gpt-4o")
    .turn()
        .whenTurnIndex(0)
        .whenLatestMessageContains("weather")
        .respondingWith(
            completion()
                .withText("I'll look up the weather for you.")
                .withToolCall(toolUse("get_weather").withArguments("{\"location\": \"London\"}"))
                .withStopReason("tool_use")
        )
    .andThen()
    .turn()
        .whenContainsToolResultFor("get_weather")
        .respondingWith(completion().withText("The weather in London is 18C and sunny."))
    .applyTo(mockServerClient);
```

Add `.isolateBy(Llm.header("x-session-id"))` (or `Llm.queryParameter(...)` / `Llm.cookie(...)`) before the first
`turn()` to key conversation state per session — see [Session Isolation](#session-isolation) below.

## Session isolation

When multiple agents or test threads share a mock-server instance, each conversation needs its own independent state.
Use an **isolation source** to extract a session key from each request (a header, query parameter, or cookie) so
conversation state is tracked per session.

Session isolation is configured via the Java client’s conversation builder
(`isolateBy(IsolationSource.header("x-session-id"))`) or the `create_llm_conversation` (*MCP tools*) MCP tool’s
`isolateBy` parameter. The isolation source is encoded into the expectation’s scenario name — it is not a separate field
in the raw expectation JSON. Common isolation sources:

- **Header:** extract the session key from a request header (e.g. `x-session-id`)
- **Query parameter:** extract from a URL query parameter
- **Cookie:** extract from a cookie value

Example using the `create_llm_conversation` MCP tool:

```json
{
  "provider": "OPENAI",
  "path": "/v1/chat/completions",
  "isolateBy": {
    "source": "header",
    "name": "x-session-id"
  },
  "turns": [
    {
      "match": { "turnIndex": 0 },
      "response": { "text": "Hello!", "stopReason": "stop" }
    }
  ]
}
```

Each unique isolation key value creates an independent conversation state machine, so multiple agents can run
conversations in parallel without interfering with each other.

## Realtime voice APIs (OpenAI Realtime, Gemini Live)

The realtime *voice* APIs — the **OpenAI Realtime API** and the **Google Gemini Live API** — are not ordinary HTTP
calls: the client opens a **WebSocket** and exchanges a stream of JSON events. mock-server can mock both so you can test
an agent or app that uses them completely offline, with no real API, no cost, and no audio hardware. The mock replies to
the client’s control messages with the provider-correct event stream for one scripted spoken turn (transcript deltas,
audio-byte deltas, and a final usage/done event).

Point your realtime SDK at mock-server’s WebSocket URL (e.g. `ws://localhost:1080/v1/realtime`) instead of the real
provider. Audio bytes in the mocked stream are short silence placeholders — the aim is to reproduce the **event
protocol** faithfully (so your event-handling code is exercised), not to synthesise real speech. The same scripted turn
answers every request on the connection.

**Available in the Java client only.** Realtime voice mocking is a Java-client convenience (`RealtimeMockBuilder`):
there is no dedicated realtime JSON field. The builder expands the short script below into a full provider-correct
`httpWebSocketResponse` expectation (session events, streamed transcript/audio deltas, and a final usage event) using
the server-side realtime codecs. Reproducing that by hand in another client would mean writing out every WebSocket
frame, so the other client libraries do not offer this shortcut.

### OpenAI Realtime — Java code example

```java
import static org.mockserver.client.RealtimeMockBuilder.openAiRealtime;
import static org.mockserver.llm.realtime.RealtimeTurn.realtimeTurn;

// Mock a spoken response over ws://localhost:1080/v1/realtime
openAiRealtime()
    .withModel("gpt-realtime")
    .respondingWith(
        realtimeTurn("The capital of France is Paris.")
            .withInputTokens(20)
            .withOutputTokens(7)
    )
    .applyTo(mockServerClient);

// On connect the mock pushes session.created; it acknowledges session.update and
// conversation.item.create, and answers each response.create with the full event
// lifecycle ending in response.done (with usage).
```

### Gemini Live — Java code example

```java
import static org.mockserver.client.RealtimeMockBuilder.geminiLive;

// Mock a Gemini Live BidiGenerateContent session
geminiLive()
    .respondingWith("Bonjour le monde")
    .applyTo(mockServerClient);

// The mock answers the client's setup message with setupComplete, then answers each
// clientContent turn with a streamed serverContent chunk sequence, generationComplete,
// and a final turnComplete carrying usageMetadata.
```

Use `.withModality(RealtimeModality.TEXT)` for a text-only response, `.withTokensPerSecond(...)` /
`.withTimeToFirstToken(...)` to control streaming timing, and `.respondingWith(realtimeTurn(...))` to set an explicit
transcript, synthetic audio bytes, or token usage. Protocol corners that are intentionally not mocked yet (server
voice-activity-detection events, tool/function calls, input-audio transcription) are listed in the developer
documentation.

## Cost budget

When using mock-server as a proxy in front of a real LLM provider, the `llmCostBudgetUsd` property sets a cumulative
cost ceiling. Once the estimated cost of all forwarded LLM completions exceeds the budget, further LLM forwards are
blocked with a `429` response. This is a safety net for CI pipelines or development environments where runaway agents
could generate unexpected charges.

| Property | Env var | Default | Description |
| --- | --- | --- | --- |
| `mockserver.llmCostBudgetUsd` | `MOCKSERVER_LLM_COST_BUDGET_USD` | `-1.0` (disabled) | Cumulative cost budget in USD. Set to a positive value to enable; negative or unset means no limit. |

The budget is enforced on all forward paths (matched forward actions, proxy-pass, and reverse-proxy routes) and resets
on `PUT /mockserver/reset`. Cost estimation uses an internal pricing table and is approximate — treat it as a safety
guard, not an invoice.

**Streamed responses are counted too.** mock-server reads the token usage the provider reports in the stream and adds
the call's cost when the stream ends. The budget is checked before each call is forwarded, so a call that is already
streaming when the budget is reached still completes and the next one is blocked. mock-server never estimates usage: a
stream that reports none is not counted, and mock-server logs a warning naming the provider and model (`no token usage
in the streamed ... response`, at most once a minute for each provider and model), so check that your client asks for
usage where the provider needs it:

| Provider | Usage in a streamed response |
| --- | --- |
| OpenAI Chat Completions, Azure OpenAI Chat Completions | Only when the client asks for it. Set `"stream_options": {"include_usage": true}` in the request (most SDKs and agent frameworks have a setting for this). Without it the call is **not counted** towards the budget. |
| OpenAI Responses API | Always sent, in the final `response.completed` event. Nothing to set. |
| Anthropic | Always sent. If the stream is cut off part-way, the input tokens and the output tokens reported up to that point are counted. |
| Gemini | Always sent, on every chunk. Nothing to set. |
| AWS Bedrock | Always sent by ConverseStream, for every model. The price comes from the model named in the request path, including a cross-Region inference profile such as `us.anthropic.claude-...`; only Anthropic Claude models have a price, so other models are counted in tokens only. InvokeModelWithResponseStream is counted for other model families too (Llama, Mistral, DeepSeek, gpt-oss), from the token counts Bedrock adds to the stream's last chunk. A stream from the OpenAI-compatible `/openai/v1/chat/completions` endpoint is counted like OpenAI's: set `stream_options.include_usage` to `true`. |
| Mistral, DeepSeek, OpenRouter, Groq | Sent without being asked for. Nothing to set. |
| Other OpenAI-compatible providers | If the provider follows OpenAI, set `stream_options.include_usage` as above. |
| Ollama | Always sent. Local models have no cost, so they are counted in tokens only. |
| Cohere | Always sent by `/v2/chat`, in the final `message-end` event. A `/v1/chat` stream is **not counted** . Cohere has no price in the pricing table, so it is counted in tokens only. |

Calls through `proxyPassMappings` reverse-proxy routes are counted the same way, by the host the mapping forwards to.
Only calls to a model are counted: completions, and whole embeddings and rerank responses, whose trace spans are named
`embeddings <model>` and `rerank <model>` instead of `chat <model>`. Cohere calls are counted by the tokens Cohere bills
(a rerank is billed in search units, so it has a span but no token counts), Voyage calls by their `total_tokens`, and
AWS Bedrock InvokeModel calls whose body reports no usage, such as embedding and rerank models, by the token-count
headers Bedrock returns. A Bedrock Agent Runtime `/rerank` call is named by the model in its `modelArn`, and reports no
tokens. On Vertex AI, embedding models called with `:predict` are counted, and Mistral models are counted as Mistral.
Calls to Vertex AI's OpenAI-compatible endpoints (`endpoints/openapi/chat/completions` and
`endpoints/openapi/responses`, used for Llama, DeepSeek, Qwen, gpt-oss, Grok and other Model Garden models, for Gemini
through OpenAI libraries, and the same paths on a self-deployed endpoint) and to AI21 Jamba are counted from their
OpenAI-style usage, including on the multi-region `aiplatform.us.rep.googleapis.com` and
`aiplatform.eu.rep.googleapis.com` hosts. Their cost is estimated at Vertex AI's list prices for Gemini 2.5 and 2.0
models (`google/gemini-2.5-flash`) and Llama 3.3 70B (`meta/llama-3.3-70b-instruct-maas`); other models on these
endpoints, and AI21 Jamba, are counted in tokens but have no price, so they add nothing to `llmCostBudgetUsd`. Gemini
calls to Vertex AI (`:generateContent` and `:streamGenerateContent` on an `aiplatform` host) are costed at Vertex AI's
list prices, which for Gemini 2.0 Flash are higher than the Gemini API's; calls to `generativelanguage.googleapis.com`
keep the Gemini API's prices. The optimisation report, the `verify_cost_budget` MCP tool and the dashboard's cost
estimates price captured calls the same way, by the host the captured request was sent to. A call sent through a
`proxyPassMappings` mapping is captured with mock-server's own host, so those three price it at the Gemini API's prices.
A call sent by an `httpForward` expectation is captured with the host it was forwarded to, so it is priced like a call
through the proxy, unless a request breakpoint changed the request before it was forwarded: that call is captured with
the host mock-server received it on. The dashboard shows calls to Vertex AI's OpenAI-compatible endpoints, and to
Mistral and AI21 Jamba models on Vertex AI, with their token usage, and estimates the cost of the Gemini and Llama 3.3
70B models named above; it has no Mistral prices, so a Mistral call shows its tokens but no cost. An OpenAI response
created with `background: true` and an xAI deferred completion report their usage only when the finished result is
fetched, so that fetch is counted, once however many times it is polled. Other requests to an LLM host, such as listing
models, fetching an ordinary stored response, counting tokens or Ollama's `/api/pull` download progress, are relayed but
not treated as an LLM call. Behind a gateway or private endpoint that is not a known provider host, set `llmProvider` so
Gemini and Bedrock calls through it are recognised and counted.

## Moderation, content filter & refusal

Production agents must handle provider content-filter blocks and refusals. These opt-in fields let you trigger them
deterministically. All default to off / not-flagged, so existing mocks are unaffected.

**OpenAI Moderations endpoint** — set `moderation` (instead of `completion`) and a request returns OpenAI's
`/v1/moderations` shape. Categories listed in `flaggedCategories` are marked flagged; an empty list is a not-flagged
verdict.

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/moderations"
  },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "moderation": {
      "flaggedCategories": [ "hate", "violence" ]
    }
  }
}
```

**Azure content-filter annotations** — set `contentFilter` with per-category severities (`hate`, `sexual`, `violence`,
`selfHarm`: one of `safe`, `low`, `medium`, `high`) on an `AZURE_OPENAI` completion. mock-server adds the
`content_filter_results` (per choice) and `prompt_filter_results` (top-level) annotations agents read to detect
filtering (`filtered` is true at `medium`/`high`).

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/openai/deployments/gpt-4o/chat/completions"
  },
  "httpLlmResponse": {
    "provider": "AZURE_OPENAI",
    "model": "gpt-4o",
    "completion": { "text": "Filtered response" },
    "contentFilter": { "hate": "high", "violence": "safe" }
  }
}
```

**Refusals & content-filter blocks** — an Anthropic refusal is just a completion with `"stopReason": "refusal"`. As the
real API does, every Anthropic refusal (whole or streamed, including one returned through Bedrock InvokeModel) carries a
`stop_details` object, `{"type": "refusal", "category": null, "explanation": null}`; a stream carries it in the
`message_delta` event's `delta`, so SDK code that reads `stop_details` works against the mock. Every other Anthropic
message sends `"stop_details": null`, also as the real API does. Like the real API, every Anthropic message also carries
`"container": null` (no container tool ran) and `"diagnostics": null` (the request did not ask for cache diagnostics).
To inject a block probabilistically across providers, use the `contentFilterBlockProbability` chaos field (see below),
which emits the provider-correct shape.

## Chaos / fault injection

Add a `chaos` object to the `httpLlmResponse` to test how your application handles LLM failures:

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/chat/completions"
  },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "text": "Normal response text",
      "streaming": true
    },
    "chaos": {
      "errorStatus": 503,
      "errorProbability": 0.3,
      "truncateMode": "MID_STREAM",
      "truncateAtFraction": 0.5,
      "malformedSse": true
    }
  }
}
```

| Field | Description |
| --- | --- |
| `errorStatus` | Return this HTTP status as a provider error (e.g. 503, 429). With no `errorProbability`, always fires. |
| `retryAfter` | Value for the `Retry-After` header on an injected error (e.g. `"30"`). Useful alongside `errorStatus: 429` to test retry-after handling. |
| `errorProbability` | Probability (0.0 – 1.0) that the error fires on each request |
| `truncateMode` | `NONE` (default) or `MID_STREAM`. Must be set to `MID_STREAM` for `truncateAtFraction` to take effect. |
| `truncateAtFraction` | For streaming responses, cut the stream short at this fraction of SSE events (0.0 – 1.0, default 0.5). Only applies when `truncateMode` is `MID_STREAM`. |
| `malformedSse` | Inject a deliberately broken-JSON SSE chunk |
| `quotaName` / `quotaLimit` / `quotaWindowMillis` | Deterministic fixed-window rate limit |
| `quotaErrorStatus` | HTTP status returned when the quota is exceeded (default `429`). Must be between 100 and 599. |
| `contentFilterBlockProbability` | Probability (0.0 – 1.0) of emitting a provider-correct content-filter block (see [Moderation, Content Filter & Refusal](#moderation-content-filter--refusal) ): OpenAI → 400 `content_filter`; Azure → 400 with a filtered `innererror`; Anthropic → 200 `refusal`; Gemini and Vertex AI → 200 with a blocked output: one candidate whose `finishReason` is `SAFETY` and whose `safetyRatings` mark hate speech as blocked, with no `promptFeedback` (the real API sets `promptFeedback.blockReason` only when it blocks the prompt itself and returns no candidates). On a streaming completion the Anthropic, Bedrock and Gemini blocks arrive as the provider's normal event stream ending with the filtered stop reason, so a streaming SDK sees a refusal rather than a parse error; the 400 errors stay JSON because those providers reject the prompt before streaming. Seeded-deterministic and takes priority over `errorStatus`. |
| `seed` | PRNG seed for reproducible probabilistic faults |

See Chaos Testing & Fault Injection ([Chaos testing](chaos-testing.md)) for more about chaos profiles.

### Provider-correct error bodies

LLM chaos error injection emits the body shape the real provider returns — not a generic error body. This lets your
client SDK's retry and backoff logic be tested against realistic error responses:

| Provider | HTTP Status (OVERLOAD) | Body shape |
| --- | --- | --- |
| Anthropic | 529 | `{"type":"error","error":{"type":"overloaded_error","message":"..."}}` |
| OpenAI | 503 | `{"error":{"message":"...","type":"server_error","code":"server_error"}}` |
| Gemini | 503 | Google API status envelope |
| Ollama | 503 | Plain `{"error":"..."}` message |

An optional `errorKind` field (`OVERLOAD`, `RATE_LIMIT`, or `SERVER_ERROR`) on the LLM chaos profile lets you declare
the error intent. mock-server emits the active provider's natural HTTP status *and* its provider-correct body without
you having to pick the status manually. An explicit `errorStatus` still overrides the code while keeping the
provider-correct body. A missing or unrecognised `errorKind` falls back to the generic body.

### Failover / retry scripting (Java client)

The `chaos` profile above injects *probabilistic* failures. To test a specific, deterministic retry sequence — "the
first N attempts fail, then it succeeds" — the Java client's `Llm.llmFailover()` builder
(`org.mockserver.client.LlmFailoverBuilder`) produces an ordered set of expectations that rely on mock-server's matching
order and `Times` exhaustion: the failure expectations are registered first with a limited `Times`, so they are matched
and consumed before the unlimited success expectation is reached. This lets you point a retry-capable client (an SDK's
own retry config, LiteLLM, an AI gateway) at mock-server and assert its failover/retry logic deterministically:

```java
import static org.mockserver.client.Llm.llmFailover;
import static org.mockserver.client.Llm.completion;
import static org.mockserver.model.Provider.OPENAI;

llmFailover()
    .withPath("/v1/chat/completions")
    .withProvider(OPENAI)
    .withModel("gpt-4o")
    .failWith(503)                                    // attempt 1 fails with 503 (generic default error body for this status, not provider-specific)
    .failWith(429, "{\"error\":{\"type\":\"rate_limit_error\"}}") // attempt 2 fails with 429 and a custom body
    .thenRespondWith(completion().withText("The answer is 42."))  // attempt 3+ succeeds
    .applyTo(mockServerClient);                        // or .build() to get the Expectation[] without registering it
```

`failWith(statusCode)` and `failWith(statusCode, errorBody)` add one failed attempt; `failWith(statusCode, count)` adds
`count` consecutive failures with the same status. The no-`errorBody` form's default error body is chosen by
`statusCode` alone (429/500/502/503 each get their own error type and message in the same generic
`{"error":{"type","message"}}` shape, anything else a generic fallback) — it is **not** provider-specific, unlike the
LLM chaos profile's `errorKind` field described above. Pass an explicit `errorBody` if you need a provider-correct error
shape. Consecutive failures with the same status and body are coalesced into a single expectation with
`Times.exactly(count)`. `statusCode` must be between 100 and 599. `build()` throws `IllegalStateException` if the path,
provider, at least one failure, or the success completion (`thenRespondWith(...)`) is not set.

## Cached and reasoning token usage

`org.mockserver.model.Usage` has three optional fields in addition to the baseline `inputTokens` / `outputTokens` pair.
These are **back-compatible and optional**: omitting them leaves the response without the matching provider fields.
There are two exceptions. `OPENAI_RESPONSES` always returns `usage.input_tokens_details` and
`usage.output_tokens_details`, as the real Responses API does, with `0` for each count you do not set. `ANTHROPIC` and
`BEDROCK` (InvokeModel) always return `cache_creation_input_tokens`, `cache_read_input_tokens` and the `cache_creation`
breakdown, with `0` for a count you do not set, plus `service_tier` and, for `ANTHROPIC` only, `inference_geo`, as the
real APIs do. Streamed Anthropic responses repeat the input and cache counts in the final `message_delta` usage.

| Field (Java / JSON) | Description | Provider mapping |
| --- | --- | --- |
| `cachedInputTokens` | Input tokens served from a prompt cache at a reduced rate. A **subset** of `inputTokens` (not additive). | OpenAI: `usage.prompt_tokens_details.cached_tokens` OpenAI Responses: `usage.input_tokens_details.cached_tokens` Anthropic: `usage.cache_read_input_tokens` Gemini: `usageMetadata.cachedContentTokenCount` |
| `cacheCreationTokens` | Input tokens written to a prompt cache at a premium rate. | Anthropic: `usage.cache_creation_input_tokens` OpenAI Responses: `usage.input_tokens_details.cache_write_tokens` |
| `reasoningTokens` | Reasoning/thinking tokens billed as output but not part of the visible completion. A **subset** of `outputTokens` (not additive). | OpenAI: `usage.completion_tokens_details.reasoning_tokens` OpenAI Responses: `usage.output_tokens_details.reasoning_tokens` Anthropic: `usage.output_tokens_details.thinking_tokens` (on the streamed `message_delta` usage when streaming) Gemini: `usageMetadata.thoughtsTokenCount`. Gemini counts thoughts separately from the answer, so `candidatesTokenCount` is `outputTokens` minus `reasoningTokens`, and `totalTokenCount` includes both. |

The OpenAI-compatible providers report these counts the way their real APIs do. `DEEPSEEK` also returns
`prompt_cache_hit_tokens` and `prompt_cache_miss_tokens`, always returns `prompt_tokens_details.cached_tokens` (0 when
`cachedInputTokens` is not set), and sends a `system_fingerprint` on the response and on every streamed chunk, as
DeepSeek's API does. `XAI` leaves reasoning tokens out of `completion_tokens` and adds them to `total_tokens`, so
`outputTokens: 103` with `reasoningTokens: 94` is returned as `completion_tokens: 9`. `GROQ` adds its timing fields
(`queue_time`, `prompt_time`, `completion_time`, `total_time`, in seconds, taken from the completion's
`streamingPhysics` when set, else 0) and an `x_groq` request id. `OPENROUTER` adds `cost` (when mock-server knows the
model's price) and `is_byok`. A completion's `reasoningText` is returned as `reasoning_content` by `DEEPSEEK` and `XAI`,
and as `reasoning` by `GROQ` and `OPENROUTER`, streamed or not.

Set these fields on the `usage` object in your expectation JSON to simulate provider responses from models that use
prompt caching or chain-of-thought reasoning:

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.LlmMockBuilder.llmMock;
import static org.mockserver.model.Completion.completion;
import static org.mockserver.model.Provider.ANTHROPIC;
import static org.mockserver.model.Usage.usage;

llmMock("/v1/messages")
    .withProvider(ANTHROPIC)
    .withModel("claude-sonnet-4-20250514")
    .respondingWith(
        completion()
            .withText("Paris is the capital of France.")
            .withStopReason("end_turn")
            .withUsage(
                usage()
                    .withInputTokens(150)
                    .withOutputTokens(10)
                    .withCachedInputTokens(120)  // subset of inputTokens
                    .withCacheCreationTokens(0)
                    .withReasoningTokens(0)
            )
    )
    .applyTo(mockServerClient);
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "method": "POST",
        "path": "/v1/messages"
    },
    "httpLlmResponse": {
        "provider": "ANTHROPIC",
        "model": "claude-sonnet-4-20250514",
        "completion": {
            "text": "Paris is the capital of France.",
            "stopReason": "end_turn",
            "usage": {
                "inputTokens": 150,
                "outputTokens": 10,
                "cachedInputTokens": 120,
                "cacheCreationTokens": 0,
                "reasoningTokens": 0
            }
        }
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
import requests

requests.put(
    "http://localhost:1080/mockserver/expectation",
    json={
        "httpRequest": {
            "method": "POST",
            "path": "/v1/messages"
        },
        "httpLlmResponse": {
            "provider": "ANTHROPIC",
            "model": "claude-sonnet-4-20250514",
            "completion": {
                "text": "Paris is the capital of France.",
                "stopReason": "end_turn",
                "usage": {
                    "inputTokens": 150,
                    "outputTokens": 10,
                    "cachedInputTokens": 120,
                    "cacheCreationTokens": 0,
                    "reasoningTokens": 0
                }
            }
        }
    }
)
```

**Ruby**

```ruby
require 'net/http'
require 'json'

uri = URI('http://localhost:1080/mockserver/expectation')
http = Net::HTTP.new(uri.host, uri.port)
req = Net::HTTP::Put.new(uri.path, 'Content-Type' => 'application/json')
req.body = JSON.generate({
  'httpRequest' => { 'method' => 'POST', 'path' => '/v1/messages' },
  'httpLlmResponse' => {
    'provider' => 'ANTHROPIC',
    'model' => 'claude-sonnet-4-20250514',
    'completion' => {
      'text' => 'Paris is the capital of France.',
      'stopReason' => 'end_turn',
      'usage' => {
        'inputTokens' => 150,
        'outputTokens' => 10,
        'cachedInputTokens' => 120,
        'cacheCreationTokens' => 0,
        'reasoningTokens' => 0
      }
    }
  }
})
http.request(req)
```

**Go**

```go
package main

import (
    "bytes"
    "encoding/json"
    "net/http"
)

func createCachedUsageExpectation() {
    body, _ := json.Marshal(map[string]interface{}{
        "httpRequest": map[string]interface{}{
            "method": "POST",
            "path":   "/v1/messages",
        },
        "httpLlmResponse": map[string]interface{}{
            "provider": "ANTHROPIC",
            "model":    "claude-sonnet-4-20250514",
            "completion": map[string]interface{}{
                "text":       "Paris is the capital of France.",
                "stopReason": "end_turn",
                "usage": map[string]int{
                    "inputTokens":         150,
                    "outputTokens":        10,
                    "cachedInputTokens":   120,
                    "cacheCreationTokens": 0,
                    "reasoningTokens":     0,
                },
            },
        },
    })
    req, _ := http.NewRequest(http.MethodPut,
        "http://localhost:1080/mockserver/expectation", bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;
using System.Text.Json;

var expectation = new
{
    httpRequest = new { method = "POST", path = "/v1/messages" },
    httpLlmResponse = new
    {
        provider = "ANTHROPIC",
        model = "claude-sonnet-4-20250514",
        completion = new
        {
            text = "Paris is the capital of France.",
            stopReason = "end_turn",
            usage = new
            {
                inputTokens = 150,
                outputTokens = 10,
                cachedInputTokens = 120,
                cacheCreationTokens = 0,
                reasoningTokens = 0
            }
        }
    }
};
using var client = new HttpClient();
var json = JsonSerializer.Serialize(expectation);
await client.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json"));
```

**Rust**

```rust
use serde_json::json;

let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/expectation")
    .json(&json!({
        "httpRequest": {
            "method": "POST",
            "path": "/v1/messages"
        },
        "httpLlmResponse": {
            "provider": "ANTHROPIC",
            "model": "claude-sonnet-4-20250514",
            "completion": {
                "text": "Paris is the capital of France.",
                "stopReason": "end_turn",
                "usage": {
                    "inputTokens": 150,
                    "outputTokens": 10,
                    "cachedInputTokens": 120,
                    "cacheCreationTokens": 0,
                    "reasoningTokens": 0
                }
            }
        }
    }))
    .send()
    .unwrap();
```

**PHP**

```php
<?php
$expectation = [
    'httpRequest' => ['method' => 'POST', 'path' => '/v1/messages'],
    'httpLlmResponse' => [
        'provider' => 'ANTHROPIC',
        'model' => 'claude-sonnet-4-20250514',
        'completion' => [
            'text' => 'Paris is the capital of France.',
            'stopReason' => 'end_turn',
            'usage' => [
                'inputTokens' => 150,
                'outputTokens' => 10,
                'cachedInputTokens' => 120,
                'cacheCreationTokens' => 0,
                'reasoningTokens' => 0,
            ],
        ],
    ],
];
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt($ch, CURLOPT_CUSTOMREQUEST, 'PUT');
curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($expectation));
curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/messages"
  },
  "httpLlmResponse": {
    "provider": "ANTHROPIC",
    "model": "claude-sonnet-4-20250514",
    "completion": {
      "text": "Paris is the capital of France.",
      "stopReason": "end_turn",
      "usage": {
        "inputTokens": 150,
        "outputTokens": 10,
        "cachedInputTokens": 120,
        "cacheCreationTokens": 0,
        "reasoningTokens": 0
      }
    }
  }
}'
```

<!-- /tabs -->

When mock-server proxies traffic to a real LLM provider, these fields are decoded from the provider's usage shape and
stored. The GenAI telemetry spans report them as `mockserver.gen_ai.usage.cached_input_tokens`,
`mockserver.gen_ai.usage.cache_creation_tokens`, and `mockserver.gen_ai.usage.reasoning_tokens`.

## Streaming — client examples

These examples show how to create a streaming LLM expectation with realistic timing physics. The Java client uses the
typed fluent API; all other clients send the expectation as raw JSON.

<!-- tabs -->

**Java**

```java
import static java.util.concurrent.TimeUnit.MILLISECONDS;
import static org.mockserver.client.Llm.jitter;
import static org.mockserver.client.Llm.timeToFirstToken;
import static org.mockserver.client.Llm.tokensPerSecond;
import static org.mockserver.client.LlmMockBuilder.llmMock;
import static org.mockserver.model.Completion.completion;
import static org.mockserver.model.Provider.OPENAI;

llmMock("/v1/chat/completions")
    .withProvider(OPENAI)
    .withModel("gpt-4o")
    .respondingWith(
        completion()
            .withText("This response is streamed token by token.")
            .streaming()
            .withStreamingPhysics(
                timeToFirstToken(200, MILLISECONDS),
                tokensPerSecond(50),
                jitter(0.1))
    )
    .applyTo(mockServerClient);
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "method": "POST",
        "path": "/v1/chat/completions"
    },
    "httpLlmResponse": {
        "provider": "OPENAI",
        "model": "gpt-4o",
        "completion": {
            "text": "This response is streamed token by token.",
            "streaming": true,
            "streamingPhysics": {
                "timeToFirstToken": { "timeUnit": "MILLISECONDS", "value": 200 },
                "tokensPerSecond": 50,
                "jitter": 0.1,
                "seed": 42
            }
        }
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
import requests

requests.put(
    "http://localhost:1080/mockserver/expectation",
    json={
        "httpRequest": {
            "method": "POST",
            "path": "/v1/chat/completions"
        },
        "httpLlmResponse": {
            "provider": "OPENAI",
            "model": "gpt-4o",
            "completion": {
                "text": "This response is streamed token by token.",
                "streaming": True,
                "streamingPhysics": {
                    "timeToFirstToken": {"timeUnit": "MILLISECONDS", "value": 200},
                    "tokensPerSecond": 50,
                    "jitter": 0.1,
                    "seed": 42
                }
            }
        }
    }
)
```

**Ruby**

```ruby
require 'net/http'
require 'json'

uri = URI('http://localhost:1080/mockserver/expectation')
http = Net::HTTP.new(uri.host, uri.port)
req = Net::HTTP::Put.new(uri.path, 'Content-Type' => 'application/json')
req.body = JSON.generate({
  'httpRequest' => { 'method' => 'POST', 'path' => '/v1/chat/completions' },
  'httpLlmResponse' => {
    'provider' => 'OPENAI',
    'model' => 'gpt-4o',
    'completion' => {
      'text' => 'This response is streamed token by token.',
      'streaming' => true,
      'streamingPhysics' => {
        'timeToFirstToken' => { 'timeUnit' => 'MILLISECONDS', 'value' => 200 },
        'tokensPerSecond' => 50,
        'jitter' => 0.1,
        'seed' => 42
      }
    }
  }
})
http.request(req)
```

**Go**

```go
package main

import (
    "bytes"
    "encoding/json"
    "net/http"
)

func createStreamingLlmExpectation() {
    body, _ := json.Marshal(map[string]interface{}{
        "httpRequest": map[string]interface{}{
            "method": "POST",
            "path":   "/v1/chat/completions",
        },
        "httpLlmResponse": map[string]interface{}{
            "provider": "OPENAI",
            "model":    "gpt-4o",
            "completion": map[string]interface{}{
                "text":      "This response is streamed token by token.",
                "streaming": true,
                "streamingPhysics": map[string]interface{}{
                    "timeToFirstToken": map[string]interface{}{
                        "timeUnit": "MILLISECONDS", "value": 200,
                    },
                    "tokensPerSecond": 50,
                    "jitter":          0.1,
                    "seed":            42,
                },
            },
        },
    })
    req, _ := http.NewRequest(http.MethodPut,
        "http://localhost:1080/mockserver/expectation", bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;
using System.Text.Json;

var expectation = new
{
    httpRequest = new { method = "POST", path = "/v1/chat/completions" },
    httpLlmResponse = new
    {
        provider = "OPENAI",
        model = "gpt-4o",
        completion = new
        {
            text = "This response is streamed token by token.",
            streaming = true,
            streamingPhysics = new
            {
                timeToFirstToken = new { timeUnit = "MILLISECONDS", value = 200 },
                tokensPerSecond = 50,
                jitter = 0.1,
                seed = 42
            }
        }
    }
};
using var client = new HttpClient();
var json = JsonSerializer.Serialize(expectation);
await client.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json"));
```

**Rust**

```rust
use serde_json::json;

let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/expectation")
    .json(&json!({
        "httpRequest": {
            "method": "POST",
            "path": "/v1/chat/completions"
        },
        "httpLlmResponse": {
            "provider": "OPENAI",
            "model": "gpt-4o",
            "completion": {
                "text": "This response is streamed token by token.",
                "streaming": true,
                "streamingPhysics": {
                    "timeToFirstToken": { "timeUnit": "MILLISECONDS", "value": 200 },
                    "tokensPerSecond": 50,
                    "jitter": 0.1,
                    "seed": 42
                }
            }
        }
    }))
    .send()
    .unwrap();
```

**PHP**

```php
<?php
$expectation = [
    'httpRequest' => ['method' => 'POST', 'path' => '/v1/chat/completions'],
    'httpLlmResponse' => [
        'provider' => 'OPENAI',
        'model' => 'gpt-4o',
        'completion' => [
            'text' => 'This response is streamed token by token.',
            'streaming' => true,
            'streamingPhysics' => [
                'timeToFirstToken' => ['timeUnit' => 'MILLISECONDS', 'value' => 200],
                'tokensPerSecond' => 50,
                'jitter' => 0.1,
                'seed' => 42,
            ],
        ],
    ],
];
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt($ch, CURLOPT_CUSTOMREQUEST, 'PUT');
curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($expectation));
curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/chat/completions"
  },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "text": "This response is streamed token by token.",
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
```

<!-- /tabs -->

## Java client API (simple completion)

The simplest LLM expectation returns a single completion for a request. The Java client uses the typed
`when(...).respond(llmResponse()...)` fluent API; all other clients send the same expectation as raw JSON:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpLlmResponse.llmResponse;
import static org.mockserver.model.Completion.completion;
import org.mockserver.model.Provider;

mockServerClient
    .when(
        request()
            .withMethod("POST")
            .withPath("/v1/chat/completions")
    )
    .respond(
        llmResponse()
            .withProvider(Provider.OPENAI)
            .withModel("gpt-4o")
            .withCompletion(
                completion()
                    .withText("Hello from MockServer!")
                    .withStopReason("stop")
            )
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "method": "POST",
        "path": "/v1/chat/completions"
    },
    "httpLlmResponse": {
        "provider": "OPENAI",
        "model": "gpt-4o",
        "completion": {
            "text": "Hello from MockServer!",
            "stopReason": "stop"
        }
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
import requests

requests.put(
    "http://localhost:1080/mockserver/expectation",
    json={
        "httpRequest": {
            "method": "POST",
            "path": "/v1/chat/completions"
        },
        "httpLlmResponse": {
            "provider": "OPENAI",
            "model": "gpt-4o",
            "completion": {
                "text": "Hello from MockServer!",
                "stopReason": "stop"
            }
        }
    }
)
```

**Ruby**

```ruby
require 'net/http'
require 'json'

uri = URI('http://localhost:1080/mockserver/expectation')
http = Net::HTTP.new(uri.host, uri.port)
req = Net::HTTP::Put.new(uri.path, 'Content-Type' => 'application/json')
req.body = JSON.generate({
  'httpRequest' => { 'method' => 'POST', 'path' => '/v1/chat/completions' },
  'httpLlmResponse' => {
    'provider' => 'OPENAI',
    'model' => 'gpt-4o',
    'completion' => {
      'text' => 'Hello from MockServer!',
      'stopReason' => 'stop'
    }
  }
})
http.request(req)
```

**Go**

```go
package main

import (
    "bytes"
    "encoding/json"
    "net/http"
)

func createLlmExpectation() {
    body, _ := json.Marshal(map[string]interface{}{
        "httpRequest": map[string]interface{}{
            "method": "POST",
            "path":   "/v1/chat/completions",
        },
        "httpLlmResponse": map[string]interface{}{
            "provider": "OPENAI",
            "model":    "gpt-4o",
            "completion": map[string]interface{}{
                "text":       "Hello from MockServer!",
                "stopReason": "stop",
            },
        },
    })
    req, _ := http.NewRequest(http.MethodPut,
        "http://localhost:1080/mockserver/expectation", bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;
using System.Text.Json;

var expectation = new
{
    httpRequest = new { method = "POST", path = "/v1/chat/completions" },
    httpLlmResponse = new
    {
        provider = "OPENAI",
        model = "gpt-4o",
        completion = new
        {
            text = "Hello from MockServer!",
            stopReason = "stop"
        }
    }
};
using var client = new HttpClient();
var json = JsonSerializer.Serialize(expectation);
await client.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json"));
```

**Rust**

```rust
use serde_json::json;

let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/expectation")
    .json(&json!({
        "httpRequest": {
            "method": "POST",
            "path": "/v1/chat/completions"
        },
        "httpLlmResponse": {
            "provider": "OPENAI",
            "model": "gpt-4o",
            "completion": {
                "text": "Hello from MockServer!",
                "stopReason": "stop"
            }
        }
    }))
    .send()
    .unwrap();
```

**PHP**

```php
<?php
$expectation = [
    'httpRequest' => ['method' => 'POST', 'path' => '/v1/chat/completions'],
    'httpLlmResponse' => [
        'provider' => 'OPENAI',
        'model' => 'gpt-4o',
        'completion' => [
            'text' => 'Hello from MockServer!',
            'stopReason' => 'stop',
        ],
    ],
];
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt($ch, CURLOPT_CUSTOMREQUEST, 'PUT');
curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($expectation));
curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/v1/chat/completions"
  },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {
      "text": "Hello from MockServer!",
      "stopReason": "stop"
    }
  }
}'
```

<!-- /tabs -->

## Related pages

- [Creating Expectations](creating-expectations.md) — full request matcher and action reference
- Chaos Testing & Fault Injection ([Chaos testing](chaos-testing.md)) — HTTP and LLM chaos profiles
- MCP Tools Reference (*MCP tools*) — `mock_llm_completion` and `create_llm_conversation` tools for AI agents
- Inspect AI Agent Traffic (*Inspecting agent traffic*) — proxy and inspect real LLM API traffic
- [Observability](observability.md) — LLM token/cost Prometheus metrics and OpenTelemetry GenAI spans
- AI Agent Optimisation (*Agent optimisation*) — export a structured optimisation brief from captured LLM traffic
  covering spend reduction and agent design

---

*Derived from MockServer's documentation, [Mock LLM APIs (OpenAI, Anthropic, Gemini)](https://www.mock-server.com/mock_server/llm_response_mocking.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
