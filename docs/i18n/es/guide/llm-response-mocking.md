# Simulación de respuestas de LLM

<!-- languages:begin -->
[English](../../../guide/llm-response-mocking.md) · [Русский](../../ru/guide/llm-response-mocking.md) · [中文](../../zh/guide/llm-response-mocking.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/llm-response-mocking.md: c99254a309d2 -->

Una aplicación que llama a un modelo de lenguaje grande es difícil de probar contra la API real: cada llamada es lenta,
cuesta dinero y responde distinto cada vez. mock-server responde en lugar del modelo. Describes la completion una sola
vez, en un formato único para todos los proveedores, y el servidor la envía en el formato de transmisión del proveedor
con el que habla tu código (OpenAI, Anthropic, Gemini, Bedrock, Ollama y otros), con cabeceras, forma del JSON y
entramado de streaming incluidos. El SDK de tu propio código la lee como una respuesta real.

```mermaid
sequenceDiagram
    accTitle: Una prueba de agente contra un LLM simulado
    participant T as Tu prueba
    participant M as mock-server
    participant A as Agente bajo prueba
    T->>M: PUT /mockserver/expectation (httpLlmResponse)
    T->>A: pregunta "Is item 42 in stock?"
    A->>M: POST /v1/chat/completions
    M-->>A: llamada a la herramienta check_stock(42)
    A->>M: POST /v1/chat/completions, con el resultado de la herramienta
    M-->>A: "Item 42 has 3 in stock."
```

Los ejemplos prueban un asistente de tienda: un agente que responde preguntas de existencias llamando a una herramienta
`check_stock`.

## Responder a una chat completion

Una expectativa con `httpLlmResponse` responde como un modelo. `provider` elige el formato de transmisión; `completion`
es lo que dice el modelo. Apunta el código bajo prueba a `http://localhost:1080` como URL base de la API:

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

La petición del agente recibe una respuesta de Chat Completions, con los campos `id`, `object` y `created` que espera un SDK:

```bash
curl -s http://localhost:1080/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model": "gpt-4o", "messages": [{"role": "user", "content": "Is item 42 in stock?"}]}'; echo
```

```text
{"id":"chatcmpl-626b0850dd5d490abedf6b4114cfe","object":"chat.completion","created":1796163628,"model":"gpt-4o","choices":[{"index":0,"message":{"role":"assistant","content":"Item 42 is in stock: 3 left."},"logprobs":null,"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":9,"total_tokens":21}}
```

La misma completion con `"provider": "ANTHROPIC"` en `POST /v1/messages` es una respuesta de la Messages API. Un
`stopReason` se traduce al valor propio de cada proveedor, así que una completion sirve para todos: `stop` es `end_turn`
para Anthropic, `length` es `max_tokens` para Anthropic y Bedrock InvokeModel, `MAX_TOKENS` para Gemini y
`done_reason: "length"` para Ollama.

## Elegir el proveedor

| `provider` | Ruta en la que suele llamarse | Formato |
| --- | --- | --- |
| `OPENAI` | `/v1/chat/completions` | Chat Completions |
| `OPENAI_RESPONSES` | `/v1/responses` | Responses API |
| `ANTHROPIC` | `/v1/messages` | Messages API |
| `GEMINI` | `/v1beta/models/{model}:generateContent` | Gemini |
| `BEDROCK` | `/model/{model}/converse`, `/converse-stream`, `/invoke`, `/invoke-with-response-stream` | Converse o InvokeModel, según la ruta ([más abajo](#aws-bedrock)) |
| `AZURE_OPENAI` | `/openai/deployments/{deployment}/chat/completions` | Chat Completions |
| `OLLAMA` | `/api/chat`, `/api/generate` | Ollama |
| `MISTRAL`, `XAI`, `DEEPSEEK`, `ORCAROUTER` | `/v1/chat/completions` | Chat Completions |
| `GROQ` | `/openai/v1/chat/completions` | Chat Completions |
| `OPENROUTER` | `/api/v1/chat/completions` | Chat Completions |
| `COHERE`, `VOYAGE` | `/v2/rerank`, `/v1/rerank` | solo rerank ([Reordenar documentos](#reordenar-documentos)) |

Los proveedores compatibles con OpenAI responden con el mismo cuerpo que `OPENAI`, más lo que añade cada uno (más abajo).
Comparten una ruta, así que lo que los distingue es el host al que se llama: elige el valor que nombra el servicio al que
sustituyes. Cuando el servidor hace de proxy del tráfico real, eso es también lo que clasifica el tráfico como tráfico de
LLM de ese proveedor, con sus precios.

Lo que añade cada proveedor:

- **Ollama.** `/api/generate` pone el texto en un campo `response` de nivel superior. Una petición sin prompt (o con una
  lista `messages` vacía) solo carga el modelo, y recibe la respuesta vacía de Ollama con `done_reason: "load"`, o
  `"unload"` con `keep_alive` a `0`. El mensaje final siempre tiene un `done_reason`, `stop` salvo que se defina un máximo
  de tokens; en streaming, las llamadas a herramientas llegan en un mensaje anterior, y el final solo contiene el motivo de
  parada y los recuentos de tokens.
- **OpenRouter.** Cada opción tiene `finish_reason`, uno de `stop`, `length`, `tool_calls` o `content_filter`, y
  `native_finish_reason`, el valor propio del modelo subyacente: define `stopReason` con ese valor (`STOP` para un modelo
  Gemini, `end_turn` para un modelo Claude). Sin `stopReason` ambos son iguales. En un stream, `native_finish_reason` es
  `null` hasta el fragmento con el `finish_reason`.
- **DeepSeek** añade `prompt_cache_hit_tokens`, `prompt_cache_miss_tokens`, siempre
  `prompt_tokens_details.cached_tokens`, y un `system_fingerprint` en la respuesta y en cada fragmento. **xAI** deja los
  tokens de razonamiento fuera de `completion_tokens` y los suma a `total_tokens`. **Groq** añade `queue_time`,
  `prompt_time`, `completion_time` y `total_time` (de la física del streaming cuando está definida, si no `0`) y un
  identificador de petición `x_groq`. **OpenRouter** añade `cost`, cuando el servidor conoce el precio del modelo, e
  `is_byok`. El `reasoningText` de una completion es `reasoning_content` para DeepSeek y xAI, `reasoning` para Groq y
  OpenRouter.

### AWS Bedrock

`BEDROCK` responde a ambas API de Bedrock, elegidas por el final de la ruta de la petición:

| La ruta termina en | Respuesta |
| --- | --- |
| `/converse` | Converse: `output.message.content[]`, `stopReason`, `usage` con `totalTokens`, `metrics.latencyMs`; igual para todos los modelos; llamadas a herramientas como bloques `toolUse` |
| `/converse-stream` | ConverseStream, como flujo de eventos de AWS (`application/vnd.amazon.eventstream`): `messageStart`, `contentBlockStart` (llamadas a herramientas), `contentBlockDelta`, `contentBlockStop`, `messageStop` y `metadata` con `usage` y `metrics` |
| `/invoke` | InvokeModel para Claude: el cuerpo de Anthropic Messages, con `"container": null` y sin `diagnostics` |
| `/invoke-with-response-stream` | un flujo de eventos cuyos eventos `chunk` envuelven eventos de stream de Anthropic como `{"bytes": "<base64>"}`; el último, `message_stop`, lleva `amazon-bedrock-invocationMetrics` (recuentos de tokens, recuentos de caché cuando están definidos, `invocationLatency` y `firstByteLatency`) |

En otra ruta, como la de una pasarela, decide el cuerpo: bloques de contenido como `{"text": "..."}`, o un campo
`inferenceConfig` o `toolConfig`, reciben Converse; cualquier otra cosa recibe InvokeModel.

- En Converse, `totalTokens` es `inputTokens + outputTokens` más los recuentos de caché, informados como
  `cacheReadInputTokens` y `cacheWriteInputTokens`; `metrics.latencyMs` es `0` (usa la física del streaming o un retraso
  para la latencia). Un `stopReason` pasa a uno que AWS acepta: `refusal` es `content_filtered`, un valor desconocido
  `end_turn`.
- Una respuesta InvokeModel sin streaming lleva `X-Amzn-Bedrock-Input-Token-Count` y, para una completion,
  `X-Amzn-Bedrock-Output-Token-Count`; con recuentos de caché en `usage`, también
  `X-Amzn-Bedrock-Cache-Read-Input-Token-Count` y `X-Amzn-Bedrock-Cache-Write-Input-Token-Count` (uno sin definir, como
  `0`). Converse y los streams no tienen ninguna.
- Los predicados de conversación leen peticiones Converse: el texto de `system` y los bloques de texto, imagen, `toolUse`
  y `toolResult` de `messages[].content[]`.
- El caos sigue a la API: un bloqueo por filtro de contenido es `stopReason: content_filtered` en Converse y una negativa
  de Anthropic en InvokeModel; los errores inyectados usan el cuerpo de error de AWS, como
  `{"__type": "ThrottlingException", ...}` para `429`.
- El [Panel](dashboard.md) muestra ambas API como Bedrock, con mensajes, respuesta y tokens; las llamadas InvokeModel a
  modelos distintos de Claude y Nova no muestran respuesta ni tokens.

## Respuesta en streaming

Define `"streaming": true` en la completion, y la respuesta llega como un stream con el entramado propio del proveedor:
SSE en la mayoría, NDJSON en Ollama, el flujo de eventos de AWS en Bedrock. Gemini sigue a la petición:
`streamGenerateContent` con `?alt=sse` recibe SSE, sin él un array JSON de fragmentos. El streaming se define en la
expectativa; una petición que pide un stream a una expectativa sin streaming recibe una única respuesta JSON. Esta
expectativa solo coincide con peticiones que piden un stream (su comparador de cuerpo), y su `priority` la pone antes que
la anterior:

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

`streamingPhysics` fija el ritmo, para probar indicadores de carga, tiempos de espera y contrapresión (back-pressure):

| Campo | Significado |
| --- | --- |
| `timeToFirstToken` | el retraso antes del primer fragmento |
| `tokensPerSecond` | la velocidad, de `1` a `10000` |
| `jitter` | cuánto puede variar cada intervalo respecto a la velocidad, de `0.0` a `1.0` |
| `seed` | hace que los intervalos se repitan de una ejecución a otra |
| `subwordStreaming` | `true` (por defecto): fragmentos pequeños, de subpalabras, como transmiten los modelos reales; `false`: un fragmento por palabra |

**Usage en un stream.** `OPENAI`, `AZURE_OPENAI`, `XAI` y `ORCAROUTER` envían `usage` en un stream solo cuando la
petición lo pide con `"stream_options": {"include_usage": true}`: entonces cada fragmento lleva `"usage": null`, y un
último fragmento antes de `[DONE]` tiene `choices` vacío y los recuentos. `MISTRAL` y `DEEPSEEK` ponen `usage` en el
fragmento con el `finish_reason` sin que se les pida (DeepSeek, cuando se le pide, añade `"usage": null` a los demás),
`GROQ` lo pone en `x_groq.usage` ahí, y `OPENROUTER` siempre termina con un fragmento de usage cuya única opción tiene un
`delta` vacío y repite el `finish_reason`. Una respuesta sin streaming siempre tiene `usage`.

En Java, `completion().streaming().withStreamingPhysics(timeToFirstToken(200, MILLISECONDS), tokensPerSecond(50),
jitter(0.1))`, con las factorías de `org.mockserver.client.Llm`; los otros clientes tienen `streaming()` (Python:
`streaming_on()`) y `withStreamingPhysics`.

## Llamar a una herramienta

`toolCalls` en la completion hace que el modelo llame a herramientas. El `id` de una llamada a herramienta es lo que el
agente devuelve con el resultado; si lo omites, el servidor crea uno con la forma del proveedor (Gemini y Ollama entonces
no envían ninguno):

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

| Proveedor | Dónde va el id |
| --- | --- |
| `OPENAI` y compatibles, `OLLAMA` | `tool_calls[].id` |
| `ANTHROPIC`, `BEDROCK` InvokeModel | el `id` del bloque `tool_use` |
| `BEDROCK` Converse | `toolUseId` |
| `GEMINI` | `functionCall.id` |
| `OPENAI_RESPONSES` | `call_id` |

- `toolChoice` (`auto`, `none`, `required` o el nombre de una herramienta) modela el `tool_choice` de la petición; con
  `required` y una llamada a herramienta, `finish_reason` es `tool_calls`, con o sin streaming.
- Con `OPENAI_RESPONSES`, una llamada a herramienta es un elemento `function_call` con un `id` de elemento (`fc_…`) y un
  `call_id` (`call_…`, o el `id` que definas). El resultado vuelve como `function_call_output` con ese `call_id`, también
  cuando la siguiente petición envía solo el resultado y `previous_response_id`. En streaming, los argumentos llegan en
  eventos `response.function_call_arguments.delta`, divididos y con ritmo como el texto, y `response.completed` lleva la
  respuesta completa; los demás proveedores envían los argumentos de una llamada a herramienta de una sola pieza.

## Escribir un guion de conversación

Un agente llama al modelo varias veces, y cada llamada debe recibir la respuesta siguiente. Dos cosas deciden qué
expectativa responde a una llamada: los **predicados de conversación**, que miran los mensajes de la petición, y un
[escenario](../../../guide/stateful-scenarios.md), que avanza tras cada turno. Empieza desde un servidor vacío, para que las
expectativas anteriores no respondan primero:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Aquí la primera llamada recibe la llamada a la herramienta, y la llamada que lleva el resultado de la herramienta recibe
la respuesta final:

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

Los constructores hacen lo que detalla la pestaña REST: una expectativa por turno, en un escenario propio (con un nombre
generado), y cada turno lo hace avanzar: `Started`, `turn_1`, `turn_2` … y `__done` tras el último. Reproduce las dos
llamadas que hace un agente:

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

### Predicados de conversación

Los `conversationPredicates` de una `httpLlmResponse` miran la conversación de la petición, decodificada en el formato
del proveedor; deben cumplirse todos los definidos:

| Predicado | Se cumple cuando |
| --- | --- |
| `turnIndex` | el número de turnos del asistente hasta ahora es igual a él (desde `0`) |
| `latestMessageContains` | el último mensaje contiene este texto |
| `latestMessageMatches` | el último mensaje coincide con esta expresión regular |
| `latestMessageRole` | el último mensaje tiene este rol, como `user` o `tool` |
| `containsToolResultFor` | la conversación tiene un resultado para esta herramienta |
| `semanticMatchAgainst` | un modelo juzga que el último mensaje significa esto; desactivado salvo que se defina `llmSemanticMatchingEnabled` y se configure un modelo, y nunca determinista: para explorar, no para CI |

Los prompts se ensamblan en tiempo de ejecución, así que el texto exacto es frágil. `normalization` transforma los
mensajes antes de compararlos: `{"collapseWhitespace": true, "lowercase": true, "sortJsonKeys": true}`.

Las peticiones con imágenes o audio se reconocen: una parte `image_url` o `input_audio` al estilo OpenAI cuenta como una
imagen o un clip de audio (con su tipo de medio o formato, cuando el proveedor lo da), de modo que un predicado puede
comprobar que un mensaje llevaba una. El medio en sí no se guarda, y no se genera ninguna imagen ni audio.

### Mantener las sesiones separadas

Cuando varios agentes o hilos de prueba comparten un servidor, cada conversación necesita su propio estado. Usa como clave
del escenario una cabecera, un parámetro de consulta o una cookie de la petición: cada valor avanza entonces por los
turnos por su cuenta. En los constructores, `isolateBy(Llm.header("x-session-id"))` (también `queryParameter`, `cookie`;
en Python, `isolate_by(header("x-session-id"))`) antes del primer `turn()`. En JSON, la clave forma parte del nombre del
escenario, `<name>__iso=<kind>:<name of the value>`, donde el tipo es `header`, `query_parameter` o `cookie`:

```json
{ "scenarioName": "stock-agent__iso=header:x-session-id" }
```

La lista de escenarios muestra cada sesión como `stock-agent__iso=header:x-session-id[a]`. Una petición sin el valor
comparte un único estado con las demás que no lo tienen. La herramienta MCP `create_llm_conversation` admite lo mismo como
`"isolateBy": {"source": "header", "name": "x-session-id"}`.

## Devolver embeddings

`embedding` en lugar de `completion` responde a una petición de embeddings con un vector por entrada, en el orden de
envío. Con `deterministicFromInput`, el mismo texto recibe el mismo vector de longitud unitaria siempre, en todos los
proveedores, para el mismo `seed` y tamaño; el vector sale de las palabras y los n-gramas de caracteres de la entrada, así
que los textos que comparten palabras obtienen una similitud del coseno mayor que los no relacionados, y el código de
recuperación puede ordenar documentos sin conexión.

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

| Proveedor, endpoint | Entrada | Respuesta | Tamaño por defecto |
| --- | --- | --- | --- |
| `OPENAI`, `AZURE_OPENAI`, compatibles | `input`: una cadena, cadenas o arrays de tokens | `{"object": "list", "data": [...], "model", "usage"}`; el `model` de la petición se devuelve tal cual; `"encoding_format": "base64"` (el valor por defecto de los SDK) da cadenas base64; una entrada vacía es un `400` `invalid_request_error` | 1536 |
| `GEMINI` `:embedContent` | `content.parts[].text` | `{"embedding": {"values"}, "usageMetadata"}` | 768 |
| `GEMINI` `:batchEmbedContents` | `requests[].content.parts[].text` | `{"embeddings": [...], "usageMetadata"}` | 768 |
| `OLLAMA` `/api/embed` | `input` | `{"model", "embeddings": [[...]], "prompt_eval_count", ...}` | 768 |
| `OLLAMA` `/api/embeddings` | `prompt` | `{"embedding": [...]}` | 768 |
| `BEDROCK` Titan Text V2 (`amazon.titan-embed-text-v2:0`, el predeterminado) | `inputText` | `{"embedding", "inputTextTokenCount", "embeddingsByType": {"float"}}`; `embeddingTypes` puede añadir `binary` | 1024 |
| `BEDROCK` Titan G1 (`amazon.titan-embed-text-v1`) | `inputText` | `{"embedding", "inputTextTokenCount"}` | 1536 |
| `BEDROCK` Titan Multimodal (`amazon.titan-embed-image-v1`) | `inputText` | `{"embedding", "inputTextTokenCount"}` | 1024 |
| `BEDROCK` Cohere Embed v3 (`cohere.embed-english-v3`, `-multilingual-v3`) | `texts`, o una imagen en `images` | `{"id", "embeddings", "response_type": "embeddings_floats", "texts"}`; para una imagen, `images` da su ancho, alto y formato a partir de la cabecera PNG o JPEG; `embedding_types` hace de `embeddings` un objeto por tipo | 1024 |
| `BEDROCK` Cohere Embed v4 (`cohere.embed-v4:0`) | `texts`, hasta 96 `images`, o `inputs` | como v3, sin `images` | 1536 |

- **Tamaño.** `dimensions` en la expectativa (al menos `1`), si no el tamaño que pide la petición (`dimensions`,
  `outputDimensionality`, `output_dimension`), si no el valor por defecto de la tabla.
- **Bedrock** toma el modelo de la ruta (`/model/{modelId}/invoke`, se aceptan prefijos de región como `us.`) y luego del
  `model` de la expectativa; sin un modelo de embeddings, `texts`, `inputs` o `images` reciben la forma de Cohere y
  cualquier otra cosa Titan V2. `texts` junto con `images` se rechaza. Una imagen debe ser un URI `data:image/png` o
  `data:image/jpeg` de como máximo 5 MiB, o la petición recibe un `400` `ValidationException`.
- **Límites.** Una petición recibe un `400`, en el formato de error del proveedor, cuando pide más de 8.192 dimensiones o
  un tamaño que no es un entero positivo; un tamaño que el modelo no ofrece (Titan V2: 256, 512, 1024; Titan Multimodal:
  256, 384, 1024; Cohere v4: 256, 512, 1024, 1536); más de 2.048 entradas, 100 `requests` de Gemini o 96 `texts` o
  `inputs` de Cohere; un array de tokens de OpenAI de más de 8.192 tokens, o arrays de tokens que sumen más de 300.000 (el
  texto cuenta como un token cada uno, así que las entradas de texto nunca se rechazan por longitud); un tipo de embedding
  desconocido; una respuesta de más de 262.144 valores (entradas × dimensiones × tipos; cuatro veces eso con base64); o,
  con `deterministicFromInput`, una entrada de más de 1.048.576 caracteres. Sube `llmEmbeddingMaxResponseValues` o
  `llmEmbeddingMaxInputCharacters` ([Configuración](configuration.md)), divide el lote o usa menos dimensiones.
- `ANTHROPIC` y `OPENAI_RESPONSES` no tienen embeddings, y responden con un error a una expectativa de embedding.

## Reordenar documentos

`rerank` con `COHERE` o `VOYAGE` puntúa los `documents` de la petición (cadenas, u objetos con `text`) y responde con el
`index` y el `relevance_score` de cada uno, los más relevantes primero. Devuelve tantos resultados como pida la petición
(`top_n`, `top_k`), salvo que se defina `topN`; `deterministicFromInput` da las mismas puntuaciones a los mismos
documentos.

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v2/rerank" },
  "httpLlmResponse": { "provider": "COHERE", "rerank": { "topN": 2, "deterministicFromInput": true, "seed": 42 } }
}
```

| Proveedor | Respuesta |
| --- | --- |
| `COHERE` | `{"results": [{"index", "relevance_score"}], "id", "meta": {"api_version": {"version"}, "billed_units": {"search_units": 1}}}`, versión `"2"` en `/v2/rerank`, si no `"1"`; en v1, `"return_documents": true` añade cada documento tal como se envió (una cadena como `{"text"}`); `rank_fields` se acepta y no tiene efecto |
| `VOYAGE` | `{"object": "list", "data": [...], "model", "usage": {"total_tokens"}}`, con el `model` de la petición y tokens estimados a cuatro caracteres cada uno; `"return_documents": true` añade cada documento; más de 1.000 documentos es un `400` con `{"detail"}` |

Las puntuaciones se generan, no se juzgan: no reflejan el significado.

## Hacer que el modelo se niegue o falle

**Moderación.** `moderation` responde al `/v1/moderations` de OpenAI; las categorías de `flaggedCategories` se marcan, y
una lista vacía es un veredicto limpio:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/moderations" },
  "httpLlmResponse": { "provider": "OPENAI", "moderation": { "flaggedCategories": ["violence"] } }
}
```

**Filtro de contenido de Azure.** `contentFilter` en una completion `AZURE_OPENAI` fija la severidad (`safe`, `low`,
`medium`, `high`) de `hate`, `sexual`, `violence` y `selfHarm`, y añade `content_filter_results` a cada opción y
`prompt_filter_results` a la respuesta; `filtered` es `true` desde `medium`.

**Negativa.** Una negativa de Anthropic es una completion con `"stopReason": "refusal"`, que lleva
`"stop_details": {"type": "refusal", "category": null, "explanation": null}` (en un stream, en el `message_delta`).
Los demás mensajes de Anthropic tienen `"stop_details": null`, y todos tienen `"container": null` y `"diagnostics": null`.

**Caos.** `chaos` en una `httpLlmResponse` inyecta fallos con la forma propia del proveedor:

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

Una llamada a `POST /v1/messages` recibe ahora un `529` con
`{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`.

| Campo | Efecto |
| --- | --- |
| `errorKind` | `OVERLOAD`, `RATE_LIMIT` o `SERVER_ERROR`: el estado y cuerpo de error propios del proveedor (sobrecarga: Anthropic `529`, OpenAI `503` `server_error`, Gemini `503` con envoltorio de estado, Ollama `503` `{"error"}`) |
| `errorStatus` | responder con este estado; con `errorKind`, sustituye el estado y conserva el cuerpo |
| `errorProbability` | la proporción de peticiones que fallan, de `0.0` a `1.0`; sin él, todas las peticiones |
| `retryAfter` | el valor de `Retry-After` de un error inyectado |
| `truncateMode`, `truncateAtFraction` | `MID_STREAM` corta un stream en esa fracción de sus eventos (por defecto `0.5`) |
| `malformedSse` | añade a un stream un fragmento de JSON roto |
| `quotaName`, `quotaLimit`, `quotaWindowMillis`, `quotaErrorStatus` | un límite de tasa de ventana fija, con respuesta `quotaErrorStatus` (por defecto `429`) |
| `contentFilterBlockProbability` | la proporción de peticiones bloqueadas por un filtro de contenido: OpenAI `400` `content_filter`, Azure `400` con un `innererror` filtrado, Anthropic una negativa con `200`, Gemini un candidato con `200` y `finishReason: SAFETY`; en streaming, los bloqueos de Anthropic, Bedrock y Gemini llegan como un stream normal con el motivo de parada filtrado; tiene prioridad sobre `errorStatus` |
| `seed` | hace que los fallos probabilísticos se repitan |

[Pruebas de caos](chaos-testing.md) trata el caos para todos los tipos de expectativa.

**Fallar y luego tener éxito.** Para probar con exactitud un bucle de reintentos, `Llm.llmFailover()` del cliente Java
registra fallos que se agotan en orden, y luego el éxito:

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

`failWith(status, count)` añade `count` fallos a la vez; los iguales se convierten en una expectativa con ese número de
`times`. Un fallo sin cuerpo recibe un `{"error": {"type", "message"}}` genérico elegido por su estado (429, 500, 502 y
503 tienen el suyo), no la forma del proveedor: pasa un cuerpo para eso. `build()` devuelve las expectativas sin
enviarlas, y falla sin una ruta, un proveedor, un fallo o el éxito. JavaScript y Python tienen el mismo constructor
(`llmFailover()`, `llm_failover()`).

## Informar de tokens en caché y de razonamiento

`usage` admite tres recuentos además de `inputTokens` y `outputTokens`:

| Campo | Significado | Dónde aparece |
| --- | --- | --- |
| `cachedInputTokens` | entrada leída de una caché de prompts; parte de `inputTokens` | OpenAI `prompt_tokens_details.cached_tokens`; Responses `input_tokens_details.cached_tokens`; Anthropic `cache_read_input_tokens`; Gemini `cachedContentTokenCount` |
| `cacheCreationTokens` | entrada escrita en una caché de prompts | Anthropic `cache_creation_input_tokens`; Responses `input_tokens_details.cache_write_tokens` |
| `reasoningTokens` | razonamiento oculto; parte de `outputTokens` | OpenAI `completion_tokens_details.reasoning_tokens`; Responses `output_tokens_details.reasoning_tokens`; Anthropic `output_tokens_details.thinking_tokens`; Gemini `thoughtsTokenCount`, con `candidatesTokenCount` el resto |

Un recuento que omites se omite de la respuesta, salvo que `OPENAI_RESPONSES` siempre tiene `input_tokens_details` y
`output_tokens_details`, y `ANTHROPIC` y Bedrock InvokeModel siempre tienen los recuentos de caché y el desglose
`cache_creation` (como `0`), `service_tier` y, para Anthropic, `inference_geo`. Una respuesta de Anthropic en streaming
repite los recuentos de entrada y de caché en su último `message_delta`. Cuando el servidor hace de proxy del tráfico
real, lee estos recuentos de las respuestas del proveedor, y su telemetría los informa como
`mockserver.gen_ai.usage.cached_input_tokens`, `mockserver.gen_ai.usage.cache_creation_tokens` y
`mockserver.gen_ai.usage.reasoning_tokens` ([Observabilidad](../../../guide/observability.md)).

## Simular una sesión de voz en tiempo real

La OpenAI Realtime API y Gemini Live son sesiones WebSocket de eventos JSON. El `RealtimeMockBuilder` del cliente Java
expande un turno hablado con guion en una expectativa `httpWebSocketResponse` que responde con los eventos del proveedor:
deltas de transcripción, deltas de audio (silencio breve) y un evento final de usage. Apunta el SDK a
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

La simulación de OpenAI envía `session.created` al conectar, confirma `session.update` y `conversation.item.create`, y
responde a cada `response.create` con la secuencia completa de eventos, que termina en `response.done` con usage. La
simulación de Gemini responde a `setup` con `setupComplete`, y a cada turno `clientContent` con fragmentos
`serverContent`, `generationComplete` y `turnComplete` con `usageMetadata`. `withModality(RealtimeModality.TEXT)` responde
solo en texto; `withTokensPerSecond` y `withTimeToFirstToken` fijan el ritmo. El mismo turno responde a todas las
peticiones de la conexión. Los eventos de actividad de voz, las llamadas a herramientas y la transcripción de entrada no
se simulan. Los demás clientes no tienen ese constructor: la expectativa es una `httpWebSocketResponse` corriente que
puedes escribir trama por trama.

## Limitar el coste de las llamadas reales

Cuando el servidor hace de proxy de un proveedor real, `llmCostBudgetUsd` fija un techo al coste estimado de todas las
llamadas a modelos reenviadas: una vez superado, los reenvíos de LLM posteriores se responden con `429`. Protege los
entornos de CI y de desarrollo frente a un agente desbocado. El valor por defecto, `-1.0`, es sin límite; un reinicio
vuelve a empezar la cuenta. La estimación sale de una tabla de precios incorporada: una salvaguarda, no una factura.

El presupuesto se comprueba antes de reenviar cada llamada, por todas las vías por las que se reenvía una llamada
(acciones de reenvío, proxy, rutas `proxyPassMappings`, contadas por el host al que se reenvía). Una respuesta en
streaming se cuenta cuando termina, a partir del usage que el proveedor informa en ella; una que no informa de ninguno no
se cuenta, y el servidor registra `no token usage in the streamed ... response` (como máximo una vez por minuto por
proveedor y modelo):

| Proveedor | Usage en un stream |
| --- | --- |
| OpenAI y Azure OpenAI Chat Completions | solo cuando la petición define `"stream_options": {"include_usage": true}`; si no, no se cuenta |
| OpenAI Responses | siempre, en `response.completed` |
| Anthropic | siempre; un stream cortado se cuenta hasta donde se detuvo |
| Gemini | siempre, en cada fragmento |
| Bedrock | siempre desde ConverseStream, con precio según el modelo de la ruta (perfiles entre regiones incluidos; solo Claude tiene precio, el resto cuenta tokens); InvokeModelWithResponseStream también para otras familias, a partir de los recuentos de su último fragmento; el endpoint compatible con OpenAI como OpenAI |
| Mistral, DeepSeek, OpenRouter, Groq | siempre |
| otros proveedores compatibles con OpenAI | como OpenAI, cuando lo siguen |
| Ollama | siempre; los modelos locales cuentan tokens, sin coste |
| Cohere | `/v2/chat`, en `message-end`; los streams de `/v1/chat` no se cuentan; sin precio, así que solo tokens |

Qué cuenta como llamada a un modelo:

- Las completions, y las respuestas completas de embeddings y rerank (sus spans de traza son `embeddings <model>` y
  `rerank <model>`). Cohere se cuenta por los tokens que factura (un rerank en unidades de búsqueda, así que sin
  tokens), Voyage por `total_tokens`, y las llamadas InvokeModel de Bedrock cuyo cuerpo no informa de usage por las
  cabeceras de recuento de tokens de Bedrock. Una llamada `/rerank` de Bedrock Agent Runtime lleva el nombre del modelo de
  su `modelArn`, sin tokens.
- En Vertex AI: los modelos de embeddings llamados con `:predict`; los modelos de Mistral, como Mistral; los endpoints
  compatibles con OpenAI (`endpoints/openapi/chat/completions`, `endpoints/openapi/responses`, para modelos de Model
  Garden y Gemini mediante bibliotecas de OpenAI, también en endpoints autodesplegados y en los hosts `aiplatform.us.rep`
  y `aiplatform.eu.rep`) y AI21 Jamba, a partir de su usage al estilo OpenAI. Se facturan a los precios de lista de
  Vertex AI para Gemini 2.5 y 2.0 (`google/gemini-2.5-flash`) y Llama 3.3 70B (`meta/llama-3.3-70b-instruct-maas`); los
  demás modelos allí cuentan tokens sin coste. Gemini en un host `aiplatform` se factura a los precios de Vertex AI, en
  `generativelanguage.googleapis.com` a los de la API de Gemini.
- Una respuesta `background: true` de OpenAI y una completion diferida de xAI se cuentan una vez, cuando se obtiene el
  resultado terminado. Listar modelos, obtener una respuesta almacenada, contar tokens y el `/api/pull` de Ollama se
  retransmiten, no se cuentan.
- Detrás de una pasarela o un endpoint privado que no es un host de proveedor conocido, define `llmProvider` para que se
  reconozcan las llamadas a Gemini y Bedrock a través de él.

El informe de optimización, la herramienta MCP `verify_cost_budget` y las estimaciones del panel asignan precio a las
llamadas capturadas del mismo modo, según el host al que se envió cada una. Una llamada a través de `proxyPassMappings` se
captura con el host propio del servidor, así que esos tres le asignan los precios de la API de Gemini; una llamada
reenviada por `httpForward` se captura con su host de destino, salvo que un punto de interrupción de petición lo cambiara
antes de enviarla. El panel muestra las llamadas compatibles con OpenAI de Vertex AI, Mistral y AI21 Jamba con sus
tokens, y costes para los modelos Gemini y Llama anteriores; no tiene precios de Mistral.

## Referencia

`httpLlmResponse`:

| Campo | Significado |
| --- | --- |
| `provider` | el formato de transmisión, de [la tabla anterior](#elegir-el-proveedor) |
| `model` | el modelo que nombra la respuesta |
| `completion` | `text`, `toolCalls`, `toolChoice`, `stopReason`, `usage`, `streaming`, `streamingPhysics`, `reasoningText`, `outputSchema` |
| `embedding` | `dimensions`, `deterministicFromInput`, `seed` |
| `rerank` | `topN`, `deterministicFromInput`, `seed` |
| `moderation` | `flaggedCategories` |
| `contentFilter` | severidades de Azure: `hate`, `sexual`, `violence`, `selfHarm` |
| `conversationPredicates` | los predicados anteriores, y `normalization` |
| `chaos` | los fallos anteriores |

Los clientes los construyen con `llmMock(path)` (una respuesta), `conversation()` (turnos) y `llmFailover()` (fallos y
luego éxito): en Java desde `org.mockserver.client.Llm` y `LlmMockBuilder`, en JavaScript desde `mockserver-client/llm`
con `mockWithLLM`, en Python desde `mockserver` con `apply_to`. En Java, una `httpLlmResponse` también se puede enviar de
la forma habitual: `.respond(llmResponse().withProvider(Provider.OPENAI).withCompletion(...))`. Para los asistentes de
IA, las herramientas MCP `mock_llm_completion` y `create_llm_conversation` hacen lo mismo ([Herramientas MCP](../../../guide/mcp-tools.md)).

## Siguientes pasos

| Para | Lee |
| --- | --- |
| hacer de proxy e inspeccionar el tráfico real de LLM de un agente | [Inspección del tráfico de agentes](ai-traffic-inspection.md) |
| obtener un informe de optimización a partir del tráfico de LLM capturado | [Optimización de agentes](ai-optimisation.md) |
| seguir los tokens y costes de LLM en métricas y trazas | [Observabilidad](../../../guide/observability.md) |
| mover escenarios desde tu prueba | [Escenarios con estado](../../../guide/stateful-scenarios.md) |
