# Имитация ответов LLM

<!-- languages:begin -->
[English](../../../guide/llm-response-mocking.md) · **Русский** · [中文](../../zh/guide/llm-response-mocking.md) · [Español](../../es/guide/llm-response-mocking.md)
<!-- languages:end -->
<!-- translation of docs/guide/llm-response-mocking.md: c99254a309d2 -->

Приложение, которое обращается к большой языковой модели, трудно тестировать с настоящим API: каждый вызов медленный,
стоит денег и каждый раз отвечает по-разному. mock-server отвечает вместо модели. Вы описываете ответ один раз, в
едином формате для всех провайдеров, а сервер отправляет его в формате провайдера, с которым работает ваш код (OpenAI,
Anthropic, Gemini, Bedrock, Ollama и другие), включая заголовки, форму JSON и потоковое оформление. SDK вашего кода
читает его как настоящий ответ.

```mermaid
sequenceDiagram
    accTitle: Тест агента с имитацией LLM
    participant T as Ваш тест
    participant M as mock-server
    participant A as Тестируемый агент
    T->>M: PUT /mockserver/expectation (httpLlmResponse)
    T->>A: вопрос "Is item 42 in stock?"
    A->>M: POST /v1/chat/completions
    M-->>A: вызов инструмента check_stock(42)
    A->>M: POST /v1/chat/completions, с результатом инструмента
    M-->>A: "Item 42 has 3 in stock."
```

Примеры тестируют помощника магазина: агента, который отвечает на вопросы о наличии товара, вызывая инструмент
`check_stock`.

## Ответ на chat completion

Ожидание с `httpLlmResponse` отвечает как модель. `provider` выбирает формат передачи; `completion` — то, что говорит
модель. Направьте тестируемый код на `http://localhost:1080` как на базовый URL API:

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

Запрос агента получает ответ Chat Completions с полями `id`, `object` и `created`, которых ждёт SDK:

```bash
curl -s http://localhost:1080/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model": "gpt-4o", "messages": [{"role": "user", "content": "Is item 42 in stock?"}]}'; echo
```

```text
{"id":"chatcmpl-626b0850dd5d490abedf6b4114cfe","object":"chat.completion","created":1796163628,"model":"gpt-4o","choices":[{"index":0,"message":{"role":"assistant","content":"Item 42 is in stock: 3 left."},"logprobs":null,"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":9,"total_tokens":21}}
```

Тот же ответ с `"provider": "ANTHROPIC"` на `POST /v1/messages` — это ответ Messages API. `stopReason`
переводится в собственное значение каждого провайдера, поэтому один completion подходит всем: `stop` — это `end_turn` для
Anthropic, `length` — `max_tokens` для Anthropic и Bedrock InvokeModel, `MAX_TOKENS` для Gemini и
`done_reason: "length"` для Ollama.

## Выбор провайдера

| `provider` | Путь, по которому его обычно вызывают | Формат |
| --- | --- | --- |
| `OPENAI` | `/v1/chat/completions` | Chat Completions |
| `OPENAI_RESPONSES` | `/v1/responses` | Responses API |
| `ANTHROPIC` | `/v1/messages` | Messages API |
| `GEMINI` | `/v1beta/models/{model}:generateContent` | Gemini |
| `BEDROCK` | `/model/{model}/converse`, `/converse-stream`, `/invoke`, `/invoke-with-response-stream` | Converse или InvokeModel, по пути ([ниже](#aws-bedrock)) |
| `AZURE_OPENAI` | `/openai/deployments/{deployment}/chat/completions` | Chat Completions |
| `OLLAMA` | `/api/chat`, `/api/generate` | Ollama |
| `MISTRAL`, `XAI`, `DEEPSEEK`, `ORCAROUTER` | `/v1/chat/completions` | Chat Completions |
| `GROQ` | `/openai/v1/chat/completions` | Chat Completions |
| `OPENROUTER` | `/api/v1/chat/completions` | Chat Completions |
| `COHERE`, `VOYAGE` | `/v2/rerank`, `/v1/rerank` | только rerank ([Переранжирование документов](#переранжирование-документов)) |

Провайдеры, совместимые с OpenAI, отвечают тем же телом, что и `OPENAI`, плюс то, что добавляет каждый из них (ниже). Они
используют один путь, поэтому их различает хост, на который идёт вызов: выберите значение с именем сервиса, который вы
подменяете. Когда сервер проксирует настоящий трафик, именно оно относит этот трафик к LLM-трафику данного провайдера, с
его ценами.

Что добавляет каждый провайдер:

- **Ollama.** `/api/generate` помещает текст в поле верхнего уровня `response`. Запрос без промпта (или с пустым списком
  `messages`) только загружает модель и получает пустой ответ Ollama с `done_reason: "load"` или `"unload"`, если
  `keep_alive` равен `0`. У финального сообщения всегда есть `done_reason`, `stop`, если не задано предельное число
  токенов; при потоковой передаче вызовы инструментов приходят в сообщении перед ним, а финальное содержит только причину
  остановки и числа токенов.
- **OpenRouter.** У каждого варианта есть `finish_reason`, один из `stop`, `length`, `tool_calls` или `content_filter`, и
  `native_finish_reason`, собственное значение базовой модели: задайте `stopReason` равным этому значению (`STOP` для
  модели Gemini, `end_turn` для модели Claude). Без `stopReason` оба совпадают. В потоке `native_finish_reason` равен
  `null` до фрагмента с `finish_reason`.
- **DeepSeek** добавляет `prompt_cache_hit_tokens`, `prompt_cache_miss_tokens`, всегда
  `prompt_tokens_details.cached_tokens` и `system_fingerprint` в ответе и в каждом фрагменте. **xAI** не включает токены
  рассуждений в `completion_tokens` и добавляет их к `total_tokens`. **Groq** добавляет `queue_time`, `prompt_time`,
  `completion_time` и `total_time` (из физики потока, когда она задана, иначе `0`) и идентификатор запроса `x_groq`.
  **OpenRouter** добавляет `cost`, когда сервер знает цену модели, и `is_byok`. `reasoningText` ответа — это
  `reasoning_content` для DeepSeek и xAI и `reasoning` для Groq и OpenRouter.

### AWS Bedrock

`BEDROCK` отвечает на оба API Bedrock, выбираемых по концу пути запроса:

| Путь заканчивается на | Ответ |
| --- | --- |
| `/converse` | Converse: `output.message.content[]`, `stopReason`, `usage` с `totalTokens`, `metrics.latencyMs`; одинаково для каждой модели; вызовы инструментов как блоки `toolUse` |
| `/converse-stream` | ConverseStream в виде потока событий AWS (`application/vnd.amazon.eventstream`): `messageStart`, `contentBlockStart` (вызовы инструментов), `contentBlockDelta`, `contentBlockStop`, `messageStop` и `metadata` с `usage` и `metrics` |
| `/invoke` | InvokeModel для Claude: тело Anthropic Messages с `"container": null` и без `diagnostics` |
| `/invoke-with-response-stream` | поток событий, в котором события `chunk` оборачивают события потока Anthropic как `{"bytes": "<base64>"}`; последнее, `message_stop`, несёт `amazon-bedrock-invocationMetrics` (числа токенов, числа кэша, когда заданы, `invocationLatency` и `firstByteLatency`) |

На другом пути, например шлюза, решает тело: блоки содержимого вроде `{"text": "..."}` или поле `inferenceConfig` либо
`toolConfig` дают Converse; всё остальное получает InvokeModel.

- В Converse `totalTokens` — это `inputTokens + outputTokens` плюс числа кэша, сообщаемые как
  `cacheReadInputTokens` и `cacheWriteInputTokens`; `metrics.latencyMs` равен `0` (для задержки используйте физику потока
  или паузу). `stopReason` превращается в значение, которое принимает AWS: `refusal` — это `content_filtered`,
  неизвестное значение — `end_turn`.
- Ответ InvokeModel без потока несёт `X-Amzn-Bedrock-Input-Token-Count` и, для completion,
  `X-Amzn-Bedrock-Output-Token-Count`; если в `usage` есть числа кэша, то также `X-Amzn-Bedrock-Cache-Read-Input-Token-Count`
  и `X-Amzn-Bedrock-Cache-Write-Input-Token-Count` (незаданное как `0`). У Converse и потоков их нет.
- Предикаты разговора читают запросы Converse: текст `system` и блоки текста, изображений, `toolUse` и `toolResult` из
  `messages[].content[]`.
- Хаос следует за API: блокировка фильтром содержимого — это `stopReason: content_filtered` в Converse и отказ Anthropic
  в InvokeModel; внедряемые ошибки используют тело ошибки AWS, например `{"__type": "ThrottlingException", ...}` для `429`.
- [Панель](dashboard.md) показывает оба API как Bedrock, с сообщениями, ответом и токенами; вызовы InvokeModel к моделям,
  кроме Claude и Nova, не показывают ни ответа, ни токенов.

## Потоковый ответ

Задайте `"streaming": true` в completion, и ответ придёт потоком в собственном оформлении провайдера: SSE для
большинства, NDJSON для Ollama, поток событий AWS для Bedrock. Gemini следует за запросом: `streamGenerateContent` с
`?alt=sse` получает SSE, без него — массив фрагментов JSON. Потоковая передача задаётся в ожидании; запрос, который
просит поток у ожидания без потоковой передачи, получает один ответ JSON. Это ожидание подходит только запросам,
просящим поток (его сопоставитель тела), а его `priority` ставит его перед предыдущим:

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

`streamingPhysics` задаёт темп, чтобы тестировать индикаторы загрузки, тайм-ауты и противодавление (back-pressure):

| Поле | Значение |
| --- | --- |
| `timeToFirstToken` | задержка перед первым фрагментом |
| `tokensPerSecond` | скорость, от `1` до `10000` |
| `jitter` | насколько каждый интервал может отклоняться от скорости, от `0.0` до `1.0` |
| `seed` | делает интервалы повторяющимися от запуска к запуску |
| `subwordStreaming` | `true` (по умолчанию): мелкие фрагменты по частям слов, как стримят настоящие модели; `false`: один фрагмент на слово |

**Usage в потоке.** `OPENAI`, `AZURE_OPENAI`, `XAI` и `ORCAROUTER` отправляют `usage` в потоке, только если запрос просит
об этом через `"stream_options": {"include_usage": true}`: тогда в каждом фрагменте `"usage": null`, а последний фрагмент
перед `[DONE]` имеет пустые `choices` и числа. `MISTRAL` и `DEEPSEEK` помещают `usage` в фрагмент с `finish_reason`
без просьбы (DeepSeek, когда просят, добавляет `"usage": null` в остальные), `GROQ` помещает его туда же в
`x_groq.usage`, а `OPENROUTER` всегда завершает потоком с фрагментом usage, в варианте которого пустой `delta`, и
повторяет `finish_reason`. Ответ без потока всегда содержит `usage`.

В Java: `completion().streaming().withStreamingPhysics(timeToFirstToken(200, MILLISECONDS), tokensPerSecond(50),
jitter(0.1))` с фабриками из `org.mockserver.client.Llm`; в других клиентах есть `streaming()` (Python:
`streaming_on()`) и `withStreamingPhysics`.

## Вызов инструмента

`toolCalls` в completion заставляет модель вызывать инструменты. `id` вызова инструмента — то, что агент отправляет
обратно с результатом; опустите его, и сервер создаст его в форме провайдера (Gemini и Ollama тогда его не отправляют):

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

| Провайдер | Где находится id |
| --- | --- |
| `OPENAI` и совместимые, `OLLAMA` | `tool_calls[].id` |
| `ANTHROPIC`, `BEDROCK` InvokeModel | `id` блока `tool_use` |
| `BEDROCK` Converse | `toolUseId` |
| `GEMINI` | `functionCall.id` |
| `OPENAI_RESPONSES` | `call_id` |

- `toolChoice` (`auto`, `none`, `required` или имя инструмента) моделирует `tool_choice` запроса; при `required` и
  вызове инструмента `finish_reason` равен `tool_calls`, с потоком или без.
- В `OPENAI_RESPONSES` вызов инструмента — это элемент `function_call` с `id` элемента (`fc_…`) и `call_id`
  (`call_…` или заданный вами `id`). Результат возвращается как `function_call_output` с этим `call_id`, в том числе когда
  следующий запрос отправляет только результат и `previous_response_id`. В потоке аргументы приходят в событиях
  `response.function_call_arguments.delta`, разбитые и распределённые по времени как текст, а `response.completed`
  несёт весь ответ; остальные провайдеры отправляют аргументы вызова инструмента одним куском.

## Сценарий диалога

Агент обращается к модели несколько раз, и каждый вызов должен получать следующий ответ. Две вещи решают, какое ожидание
отвечает на вызов: **предикаты разговора**, которые смотрят на сообщения в запросе, и [сценарий](../../../guide/stateful-scenarios.md),
который сдвигается после каждого хода. Начните с пустого сервера, чтобы ожидания выше не отвечали первыми:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Здесь первый вызов получает вызов инструмента, а вызов с результатом инструмента получает окончательный ответ:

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

Построители делают то, что расписывает вкладка REST: одно ожидание на ход, в собственном сценарии (с созданным именем),
где каждый ход сдвигает его дальше: `Started`, `turn_1`, `turn_2` … и `__done` после последнего. Проиграйте два вызова,
которые делает агент:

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

### Предикаты разговора

`conversationPredicates` в `httpLlmResponse` смотрят на разговор в запросе, декодированный в формате провайдера; должны
выполняться все заданные:

| Предикат | Выполняется, когда |
| --- | --- |
| `turnIndex` | число пройденных ходов ассистента равно ему (с `0`) |
| `latestMessageContains` | последнее сообщение содержит этот текст |
| `latestMessageMatches` | последнее сообщение соответствует этому регулярному выражению |
| `latestMessageRole` | у последнего сообщения такая роль, например `user` или `tool` |
| `containsToolResultFor` | в разговоре есть результат для этого инструмента |
| `semanticMatchAgainst` | модель решает, что последнее сообщение означает это; выключено, пока не задан `llmSemanticMatchingEnabled` и не настроена модель, и никогда не детерминировано: для исследования, не для CI |

Промпты собираются во время выполнения, поэтому точный текст хрупок. `normalization` преобразует сообщения перед
сравнением: `{"collapseWhitespace": true, "lowercase": true, "sortJsonKeys": true}`.

Запросы с изображениями или аудио распознаются: часть `image_url` или `input_audio` в стиле OpenAI считается
изображением или аудиоклипом (с типом носителя или форматом, если провайдер его даёт), поэтому предикат может проверить,
что сообщение содержало их. Сами данные не сохраняются, и никакие изображения или аудио не создаются.

### Разделение сессий

Когда несколько агентов или потоков тестов делят один сервер, каждому разговору нужно своё состояние. Привяжите
сценарий к заголовку, параметру запроса или cookie запроса: каждое значение тогда проходит ходы независимо. В
построителях это `isolateBy(Llm.header("x-session-id"))` (также `queryParameter`, `cookie`; в Python
`isolate_by(header("x-session-id"))`) перед первым `turn()`. В JSON ключ входит в имя сценария,
`<name>__iso=<kind>:<name of the value>`, где вид — `header`, `query_parameter` или `cookie`:

```json
{ "scenarioName": "stock-agent__iso=header:x-session-id" }
```

Список сценариев показывает каждую сессию как `stock-agent__iso=header:x-session-id[a]`. Запросы без значения делят одно
состояние с остальными такими же. Инструмент MCP `create_llm_conversation` принимает то же как
`"isolateBy": {"source": "header", "name": "x-session-id"}`.

## Возврат эмбеддингов

`embedding` вместо `completion` отвечает на запрос эмбеддингов одним вектором на каждый вход, в порядке отправки. С
`deterministicFromInput` один и тот же текст получает один и тот же вектор единичной длины каждый раз, у любого
провайдера, при том же `seed` и размере; вектор строится из слов входа и символьных n-грамм, поэтому тексты с общими
словами получают более высокое косинусное сходство, чем несвязанные, и код поиска может ранжировать документы офлайн.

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

| Провайдер, endpoint | Вход | Ответ | Размер по умолчанию |
| --- | --- | --- | --- |
| `OPENAI`, `AZURE_OPENAI`, совместимые | `input`: строка, строки или массивы токенов | `{"object": "list", "data": [...], "model", "usage"}`; `model` запроса возвращается как есть; `"encoding_format": "base64"` (значение по умолчанию в SDK) даёт строки base64; пустой вход — `400` `invalid_request_error` | 1536 |
| `GEMINI` `:embedContent` | `content.parts[].text` | `{"embedding": {"values"}, "usageMetadata"}` | 768 |
| `GEMINI` `:batchEmbedContents` | `requests[].content.parts[].text` | `{"embeddings": [...], "usageMetadata"}` | 768 |
| `OLLAMA` `/api/embed` | `input` | `{"model", "embeddings": [[...]], "prompt_eval_count", ...}` | 768 |
| `OLLAMA` `/api/embeddings` | `prompt` | `{"embedding": [...]}` | 768 |
| `BEDROCK` Titan Text V2 (`amazon.titan-embed-text-v2:0`, по умолчанию) | `inputText` | `{"embedding", "inputTextTokenCount", "embeddingsByType": {"float"}}`; `embeddingTypes` может добавить `binary` | 1024 |
| `BEDROCK` Titan G1 (`amazon.titan-embed-text-v1`) | `inputText` | `{"embedding", "inputTextTokenCount"}` | 1536 |
| `BEDROCK` Titan Multimodal (`amazon.titan-embed-image-v1`) | `inputText` | `{"embedding", "inputTextTokenCount"}` | 1024 |
| `BEDROCK` Cohere Embed v3 (`cohere.embed-english-v3`, `-multilingual-v3`) | `texts` или одно изображение в `images` | `{"id", "embeddings", "response_type": "embeddings_floats", "texts"}`; для изображения `images` даёт его ширину, высоту и формат из заголовка PNG или JPEG; `embedding_types` делает `embeddings` объектом по типам | 1024 |
| `BEDROCK` Cohere Embed v4 (`cohere.embed-v4:0`) | `texts`, до 96 `images` или `inputs` | как v3, без `images` | 1536 |

- **Размер.** `dimensions` в ожидании (не меньше `1`), иначе размер, который просит запрос (`dimensions`,
  `outputDimensionality`, `output_dimension`), иначе значение по умолчанию из таблицы.
- **Bedrock** берёт модель из пути (`/model/{modelId}/invoke`, префиксы регионов вроде `us.` допускаются), затем из
  `model` ожидания; без модели эмбеддингов `texts`, `inputs` или `images` получают форму Cohere, а всё остальное — Titan
  V2. `texts` вместе с `images` отклоняется. Изображение должно быть URI `data:image/png` или `data:image/jpeg` не более
  5 МиБ, иначе запрос получает `400` `ValidationException`.
- **Пределы.** Запрос получает ответ `400` в формате ошибки провайдера, когда он просит больше 8192 измерений или размер,
  не являющийся положительным целым; размер, которого модель не предлагает (Titan V2: 256, 512, 1024; Titan Multimodal:
  256, 384, 1024; Cohere v4: 256, 512, 1024, 1536); больше 2048 входов, 100 `requests` Gemini или 96 `texts` либо `inputs`
  Cohere; массив токенов OpenAI длиннее 8192 токенов или массивы токенов суммарно длиннее 300 000 (текст считается как
  один токен каждый, поэтому текстовые входы никогда не отклоняются по длине); неизвестный тип эмбеддинга; ответ более
  чем из 262 144 значений (входы × измерения × типы; в четыре раза больше для base64); или, при `deterministicFromInput`,
  вход длиннее 1 048 576 символов. Увеличьте `llmEmbeddingMaxResponseValues` или `llmEmbeddingMaxInputCharacters`
  ([Конфигурация](configuration.md)), разбейте пакет или используйте меньше измерений.
- У `ANTHROPIC` и `OPENAI_RESPONSES` эмбеддингов нет, и на ожидание эмбеддинга они отвечают ошибкой.

## Переранжирование документов

`rerank` с `COHERE` или `VOYAGE` оценивает `documents` запроса (строки или объекты с `text`) и отвечает `index` и
`relevance_score` каждого, самые релевантные первыми. Возвращается столько результатов, сколько просит запрос (`top_n`,
`top_k`), если не задан `topN`; `deterministicFromInput` даёт одинаковые оценки одним и тем же документам.

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v2/rerank" },
  "httpLlmResponse": { "provider": "COHERE", "rerank": { "topN": 2, "deterministicFromInput": true, "seed": 42 } }
}
```

| Провайдер | Ответ |
| --- | --- |
| `COHERE` | `{"results": [{"index", "relevance_score"}], "id", "meta": {"api_version": {"version"}, "billed_units": {"search_units": 1}}}`, версия `"2"` на `/v2/rerank`, иначе `"1"`; в v1 `"return_documents": true` добавляет каждый документ как отправлен (строку как `{"text"}`); `rank_fields` принимается и ни на что не влияет |
| `VOYAGE` | `{"object": "list", "data": [...], "model", "usage": {"total_tokens"}}` с `model` запроса и токенами, оцениваемыми по четыре символа на токен; `"return_documents": true` добавляет каждый документ; больше 1000 документов — это `400` с `{"detail"}` |

Оценки генерируются, а не выносятся по смыслу: они не отражают значение.

## Отказ и сбои модели

**Модерация.** `moderation` отвечает на `/v1/moderations` OpenAI; категории из `flaggedCategories` помечаются, а пустой
список — это чистый вердикт:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/moderations" },
  "httpLlmResponse": { "provider": "OPENAI", "moderation": { "flaggedCategories": ["violence"] } }
}
```

**Фильтр содержимого Azure.** `contentFilter` в completion `AZURE_OPENAI` задаёт степень (`safe`, `low`, `medium`,
`high`) для `hate`, `sexual`, `violence` и `selfHarm` и добавляет `content_filter_results` в каждый вариант и
`prompt_filter_results` в ответ; `filtered` равно `true` начиная с `medium`.

**Отказ.** Отказ Anthropic — это completion с `"stopReason": "refusal"`, который несёт
`"stop_details": {"type": "refusal", "category": null, "explanation": null}` (в потоке — в `message_delta`).
Остальные сообщения Anthropic имеют `"stop_details": null`, а у каждого есть `"container": null` и `"diagnostics": null`.

**Хаос.** `chaos` в `httpLlmResponse` внедряет сбои в собственной форме провайдера:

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

Вызов `POST /v1/messages` теперь получает `529` с
`{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`.

| Поле | Эффект |
| --- | --- |
| `errorKind` | `OVERLOAD`, `RATE_LIMIT` или `SERVER_ERROR`: собственный статус и тело ошибки провайдера (перегрузка: Anthropic `529`, OpenAI `503` `server_error`, Gemini `503` с конвертом статуса, Ollama `503` `{"error"}`) |
| `errorStatus` | ответить этим статусом; вместе с `errorKind` он переопределяет статус и сохраняет тело |
| `errorProbability` | доля запросов, которые завершаются ошибкой, от `0.0` до `1.0`; без него — каждый запрос |
| `retryAfter` | значение `Retry-After` внедрённой ошибки |
| `truncateMode`, `truncateAtFraction` | `MID_STREAM` обрывает поток на этой доле его событий (по умолчанию `0.5`) |
| `malformedSse` | добавляет в поток фрагмент с испорченным JSON |
| `quotaName`, `quotaLimit`, `quotaWindowMillis`, `quotaErrorStatus` | ограничение частоты с фиксированным окном, ответ с `quotaErrorStatus` (по умолчанию `429`) |
| `contentFilterBlockProbability` | доля запросов, блокируемых фильтром содержимого: OpenAI `400` `content_filter`, Azure `400` с отфильтрованным `innererror`, Anthropic `200` с отказом, Gemini `200` с кандидатом `finishReason: SAFETY`; в потоке блокировки Anthropic, Bedrock и Gemini приходят как обычный поток с отфильтрованной причиной остановки; имеет приоритет над `errorStatus` |
| `seed` | делает вероятностные сбои повторяющимися |

[Хаос-тестирование](chaos-testing.md) описывает хаос для каждого вида ожиданий.

**Сначала сбой, потом успех.** Чтобы точно проверить цикл повторов, `Llm.llmFailover()` в клиенте Java регистрирует сбои,
которые расходуются по порядку, а затем успех:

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

`failWith(status, count)` добавляет сразу `count` сбоев; одинаковые становятся одним ожиданием с таким числом `times`.
Сбой без тела получает типовое `{"error": {"type", "message"}}`, выбранное по его статусу (у 429, 500, 502 и 503 свои), а
не в форме провайдера: для неё передайте тело. `build()` возвращает ожидания, не отправляя их, и завершается ошибкой без
пути, провайдера, сбоя или успеха. В JavaScript и Python тот же построитель (`llmFailover()`, `llm_failover()`).

## Учёт кэшированных токенов и токенов рассуждений

`usage` принимает три числа помимо `inputTokens` и `outputTokens`:

| Поле | Значение | Где появляется |
| --- | --- | --- |
| `cachedInputTokens` | вход, прочитанный из кэша промпта; часть `inputTokens` | OpenAI `prompt_tokens_details.cached_tokens`; Responses `input_tokens_details.cached_tokens`; Anthropic `cache_read_input_tokens`; Gemini `cachedContentTokenCount` |
| `cacheCreationTokens` | вход, записанный в кэш промпта | Anthropic `cache_creation_input_tokens`; Responses `input_tokens_details.cache_write_tokens` |
| `reasoningTokens` | скрытые рассуждения; часть `outputTokens` | OpenAI `completion_tokens_details.reasoning_tokens`; Responses `output_tokens_details.reasoning_tokens`; Anthropic `output_tokens_details.thinking_tokens`; Gemini `thoughtsTokenCount`, а `candidatesTokenCount` — остальное |

Опущенное число опускается и в ответе, кроме того, что `OPENAI_RESPONSES` всегда содержит `input_tokens_details` и
`output_tokens_details`, а `ANTHROPIC` и Bedrock InvokeModel всегда содержат числа кэша и разбивку `cache_creation`
(как `0`), `service_tier` и, для Anthropic, `inference_geo`. Потоковый ответ Anthropic повторяет числа входа и кэша в своём
последнем `message_delta`. Когда сервер проксирует настоящий трафик, он читает эти числа из ответов провайдера, а его
телеметрия сообщает их как `mockserver.gen_ai.usage.cached_input_tokens`,
`mockserver.gen_ai.usage.cache_creation_tokens` и `mockserver.gen_ai.usage.reasoning_tokens`
([Наблюдаемость](../../../guide/observability.md)).

## Имитация голосовой сессии реального времени

OpenAI Realtime API и Gemini Live — это сессии WebSocket из событий JSON. `RealtimeMockBuilder` клиента Java
разворачивает один сценарный голосовой ход в ожидание `httpWebSocketResponse`, которое отвечает событиями провайдера:
дельтами транскрипта, дельтами аудио (короткая тишина) и итоговым событием usage. Направьте SDK на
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

Имитация OpenAI отправляет `session.created` при подключении, подтверждает `session.update` и
`conversation.item.create` и отвечает на каждый `response.create` всей последовательностью событий, заканчивающейся
`response.done` с usage. Имитация Gemini отвечает на `setup` событием `setupComplete`, а на каждый ход `clientContent`
фрагментами `serverContent`, `generationComplete` и `turnComplete` с `usageMetadata`. `withModality(RealtimeModality.TEXT)`
отвечает только текстом; `withTokensPerSecond` и `withTimeToFirstToken` задают темп. Один и тот же ход отвечает на каждый
запрос соединения. События голосовой активности, вызовы инструментов и транскрипция входа не имитируются. В других
клиентах такого построителя нет: ожидание — это обычный `httpWebSocketResponse`, который можно описать кадр за кадром.

## Ограничение стоимости настоящих вызовов

Когда сервер проксирует настоящего провайдера, `llmCostBudgetUsd` задаёт потолок оценочной стоимости всех пересылаемых
вызовов моделей: после его превышения дальнейшие пересылки LLM получают ответ `429`. Это защищает CI и среды разработки
от сбежавшего агента. Значение по умолчанию, `-1.0`, означает отсутствие ограничения; сброс начинает счёт заново. Оценка
берётся из встроенной таблицы цен: это защита, а не счёт.

Бюджет проверяется перед пересылкой каждого вызова, при любом способе пересылки (действия пересылки, проксирование,
маршруты `proxyPassMappings`, с подсчётом по хосту, на который идёт пересылка). Потоковый ответ учитывается, когда он
заканчивается, по usage, которое провайдер сообщает в нём; ответ без usage не учитывается, и сервер пишет в лог `no token
usage in the streamed ... response` (не чаще раза в минуту на провайдера и модель):

| Провайдер | Usage в потоке |
| --- | --- |
| OpenAI и Azure OpenAI Chat Completions | только когда запрос задаёт `"stream_options": {"include_usage": true}`; иначе не учитывается |
| OpenAI Responses | всегда, в `response.completed` |
| Anthropic | всегда; оборванный поток учитывается до места обрыва |
| Gemini | всегда, в каждом фрагменте |
| Bedrock | всегда из ConverseStream, цена по модели в пути (включая межрегиональные профили; цена есть только у Claude, у остальных считаются токены); InvokeModelWithResponseStream и для других семейств, по числам в последнем фрагменте; совместимый с OpenAI endpoint как OpenAI |
| Mistral, DeepSeek, OpenRouter, Groq | всегда |
| другие провайдеры, совместимые с OpenAI | как OpenAI, если они ему следуют |
| Ollama | всегда; локальные модели считают токены, бесплатно |
| Cohere | `/v2/chat`, в `message-end`; потоки `/v1/chat` не учитываются; цены нет, поэтому только токены |

Что считается вызовом модели:

- Completion, а также целые ответы эмбеддингов и rerank (их спаны трассировки называются `embeddings <model>` и
  `rerank <model>`). Cohere считается по токенам, которые он тарифицирует (rerank в поисковых единицах, то есть без
  токенов), Voyage — по `total_tokens`, а вызовы Bedrock InvokeModel, в теле которых нет usage, — по заголовкам
  Bedrock с числами токенов. Вызов `/rerank` Bedrock Agent Runtime называется по модели из его `modelArn`, без токенов.
- В Vertex AI: модели эмбеддингов, вызываемые через `:predict`; модели Mistral как Mistral; совместимые с OpenAI
  endpoints (`endpoints/openapi/chat/completions`, `endpoints/openapi/responses`, для моделей Model Garden и Gemini
  через библиотеки OpenAI, на собственных развёрнутых endpoints, а также на хостах `aiplatform.us.rep` и
  `aiplatform.eu.rep`) и AI21 Jamba, по их usage в стиле OpenAI. Цены берутся по прейскуранту Vertex AI для Gemini 2.5 и
  2.0 (`google/gemini-2.5-flash`) и Llama 3.3 70B (`meta/llama-3.3-70b-instruct-maas`); остальные модели там считают
  токены бесплатно. Gemini на хосте `aiplatform` оценивается по ценам Vertex AI, на `generativelanguage.googleapis.com`
  — по ценам Gemini API.
- Ответ OpenAI с `background: true` и отложенное завершение xAI учитываются один раз, когда забирается готовый результат.
  Список моделей, получение сохранённого ответа, подсчёт токенов и `/api/pull` Ollama ретранслируются, но не
  учитываются.
- За шлюзом или частным endpoint, не являющимся известным хостом провайдера, задайте `llmProvider`, чтобы вызовы Gemini и
  Bedrock через него распознавались.

Отчёт об оптимизации, инструмент MCP `verify_cost_budget` и оценки панели оценивают захваченные вызовы так же, по хосту,
на который каждый был отправлен. Вызов через `proxyPassMappings` захватывается с собственным хостом сервера, поэтому все
три оценивают его по ценам Gemini API; вызов, пересланный через `httpForward`, захватывается с хостом цели, если
точка останова запроса не изменила его до отправки. Панель показывает совместимые с OpenAI вызовы Vertex AI, Mistral и
AI21 Jamba с их токенами и стоимость для перечисленных выше моделей Gemini и Llama; цен Mistral в ней нет.

## Справочник

`httpLlmResponse`:

| Поле | Значение |
| --- | --- |
| `provider` | формат передачи, из [таблицы выше](#выбор-провайдера) |
| `model` | модель, которую называет ответ |
| `completion` | `text`, `toolCalls`, `toolChoice`, `stopReason`, `usage`, `streaming`, `streamingPhysics`, `reasoningText`, `outputSchema` |
| `embedding` | `dimensions`, `deterministicFromInput`, `seed` |
| `rerank` | `topN`, `deterministicFromInput`, `seed` |
| `moderation` | `flaggedCategories` |
| `contentFilter` | степени Azure: `hate`, `sexual`, `violence`, `selfHarm` |
| `conversationPredicates` | предикаты выше и `normalization` |
| `chaos` | сбои выше |

Клиенты строят их через `llmMock(path)` (один ответ), `conversation()` (ходы) и `llmFailover()` (сбои, затем успех): в
Java из `org.mockserver.client.Llm` и `LlmMockBuilder`, в JavaScript из `mockserver-client/llm` с `mockWithLLM`, в Python
из `mockserver` с `apply_to`. В Java `httpLlmResponse` можно отправить и обычным способом:
`.respond(llmResponse().withProvider(Provider.OPENAI).withCompletion(...))`. Для ИИ-ассистентов то же делают инструменты MCP
`mock_llm_completion` и `create_llm_conversation` ([Инструменты MCP](../../../guide/mcp-tools.md)).

## Что дальше

| Чтобы | Читайте |
| --- | --- |
| проксировать и изучать настоящий LLM-трафик агента | [Инспекция трафика агента](ai-traffic-inspection.md) |
| получить краткий отчёт об оптимизации по захваченному LLM-трафику | [Оптимизация агента](ai-optimisation.md) |
| следить за токенами и стоимостью LLM в метриках и трассировках | [Наблюдаемость](../../../guide/observability.md) |
| перенести сценарии из теста | [Сценарии с состоянием](../../../guide/stateful-scenarios.md) |
