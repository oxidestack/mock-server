# Optimización de agentes

<!-- languages:begin -->
[English](../../../guide/ai-optimisation.md) · [Русский](../../ru/guide/ai-optimisation.md) · [中文](../../zh/guide/ai-optimisation.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/ai-optimisation.md: 2a92301e350a -->

Un agente que funciona puede aun así pagar los mismos tokens una y otra vez, preguntar a un modelo grande lo que
respondería una simple consulta, o reintentar trabajo que ya hizo. Cuando sus llamadas al modelo pasan por el servidor,
este las lee e informa de adónde van el dinero y la fiabilidad: una calificación, el gasto que considera recuperable y
cada hallazgo con el cambio que lo elimina. Lo calcula todo a partir del tráfico registrado, con reglas fijas; nunca
llama a un modelo por sí mismo.

```mermaid
sequenceDiagram
    accTitle: De las llamadas registradas de un agente a un informe de optimización
    participant A as Su agente
    participant M as mock-server
    participant P as Proveedor de LLM
    participant Y as Usted
    A->>M: POST /v1/chat/completions
    M->>P: reenviado (o respondido por un mock)
    P-->>M: la respuesta, registrada con sus tokens
    M-->>A: la respuesta
    Y->>M: GET /mockserver/llm/optimisationReport
    M-->>Y: calificación, hallazgos y correcciones
```

Los ejemplos siguen a un asistente de existencias: un agente que responde «¿cuántas unidades del artículo 42 hay en
existencias?» con la ayuda de un modelo, un prompt de sistema y dos herramientas.

## Capturar las llamadas del agente

Cuentan dos tipos de tráfico, y se pueden mezclar:

- **Llamadas reales**, reenviadas o enviadas por proxy al proveedor. Encamine el agente por el servidor como muestra
  [Inspección del tráfico de agentes](ai-traffic-inspection.md): como proxy HTTPS, o con la URL base del agente
  apuntando al servidor.
- **Llamadas simuladas**, respondidas por una expectativa de LLM ([Simulación de respuestas de LLM](../../../guide/llm-response-mocking.md)).
  Útiles para probar el informe o para medir una conversación que usted haya escrito.

El servidor reconoce una llamada a un modelo por la ruta de la API del proveedor, sea cual sea el host. Aquí tres
llamadas a un modelo de OpenAI simulado envían cada una el mismo prompt de sistema y las mismas dos herramientas, de las
cuales el agente nunca usa ninguna:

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

Para medir en cambio un agente real, ejecútelo a través del servidor con su propia clave de proveedor. Una ejecución sin
interfaz de OpenCode es una forma rápida de obtener una sesión real; llama al proveedor, cuesta dinero y es distinta
cada vez:

```sh nocheck
docker run -d --rm --name mock-server -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1 --proxy-setup
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
HTTPS_PROXY=http://localhost:1080 NODE_EXTRA_CA_CERTS=$PWD/mock-server-ca.pem \
  ANTHROPIC_API_KEY=... opencode run "Which files in this repository define HTTP handlers?"
```

No puede ejecutarse en la comprobación de ejemplos: necesita Docker, una clave y red. [Inspección del tráfico de agentes](ai-traffic-inspection.md)
tiene el script completo, el tratamiento de la CA y lo que hace `--proxy-setup`.

## Obtener el informe

El **informe** (brief) es un documento Markdown pensado para pegarse en cualquier LLM: empieza con una instrucción al
modelo para que actúe como experto en optimización de costes y después contiene todo lo que ese modelo necesita para
proponer cambios.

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

Sus secciones, en orden:

1. la instrucción al modelo;
2. el **veredicto**: calificación, gasto y tokens recuperables, tasa de aciertos de caché, tasa de éxito al primer
   intento;
3. el **resumen de la ejecución**: proveedores, modelos, llamadas, tokens de entrada, de salida, en caché y de
   razonamiento, coste estimado, latencia, llamadas a herramientas;
4. una **tabla de las llamadas**: modelo, tokens, coste, latencia, herramientas, motivo de finalización. La latencia de
   una llamada reenviada es el tiempo que tardó el proveedor y, en una en streaming, la duración total del flujo; es
   `0` para una llamada simulada o cuando no se pudo medir el tiempo;
5. las **oportunidades encontradas**, cada una con sus llamadas afectadas, el ahorro estimado, la recomendación y una
   corrección;
6. un apéndice con las **conversaciones y las definiciones de herramientas**, enmascaradas, como material para
   ediciones concretas.

El mismo informe lo obtiene su asistente mediante la herramienta
[`export_optimisation_report`](../../../guide/mcp-tools.md#export_optimisation_report), y la pantalla **LLM Optimise** del panel, que
muestra el veredicto, los totales, los hallazgos y las llamadas, y copia el informe o el veredicto al portapapeles o
descarga el JSON.

## El veredicto

La calificación responde a una pregunta: ¿cuánto del gasto podrían ahorrar los hallazgos?

| Calificación | Parte recuperable del gasto |
| --- | --- |
| A | menos del 10 % |
| B | del 10 % al 25 %, o menos del 10 % con un hallazgo de gravedad alta |
| C | del 25 % al 40 % |
| D | del 40 % al 55 % |
| F | más del 55 % |

El gasto recuperable cuenta cada llamada una sola vez, con el mayor ahorro que le da cualquier hallazgo, así que nunca
supera lo que costó la ejecución. Es una estimación a partir de la tabla de precios del servidor, que puede ir por
detrás de los precios de un proveedor; léala como una orientación.

Dos tasas encabezan el informe:

- **Tasa de aciertos de caché**: la parte de los tokens de entrada que el proveedor sirvió desde su caché. Por debajo
  del 50 % en una ejecución que reenvía un prompt suele significar que el almacenamiento en caché está desactivado.
- **Tasa de éxito al primer intento**: la parte de las llamadas que no son reintentos. Una llamada que repite una de las
  tres anteriores cuenta como reintento. Aquí la segunda y la tercera llamada repiten la primera, así que la tasa es
  del 33 %.

## Los hallazgos

El servidor busca nueve patrones e informa de los que encuentra, los más urgentes primero (gravedad y número de
llamadas afectadas). El ejemplo encuentra cinco:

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

Cinco tratan de tokens y dinero; cuatro tratan de cómo está construido el agente, donde el ahorro se sigue de un diseño
más sensato.

| Hallazgo | Tipo | Gravedad | Se detecta cuando | La corrección |
| --- | --- | --- | --- | --- |
| `REPEATED_SYSTEM_PROMPT` | coste | alta o media | el mismo prompt de sistema sale en dos o más llamadas; alta cuando tiene 1000 tokens o más y se envía tres veces o más | almacenamiento en caché del prompt (para Anthropic se da un fragmento de `cache_control`), o una herramienta de recuperación para la parte estática |
| `LARGE_STATIC_CONTEXT_RESENT` | coste | alta | un bloque de 2000 tokens o más se reenvía en dos o más llamadas | guardarlo en caché, o traerlo con una herramienta cuando haga falta |
| `LOW_CACHE_HIT_RATE` | coste | alta o media | un prefijo se repite, pero menos del 50 % de los tokens de entrada acierta en la caché; alta con 2000 tokens sin cachear o más y menos del 20 % de aciertos | Anthropic: `cache_control: {type: ephemeral}` en el bloque de sistema; OpenAI y Gemini guardan un prefijo en caché por sí mismos cuando se mantiene idéntico byte a byte y va primero |
| `OUTPUT_TOKEN_BLOAT` | coste | baja | la salida de una llamada es de 1500 tokens o más, o el triple de la mediana de la ejecución | `max_tokens`, o un `response_format` o esquema JSON más estricto |
| `MODEL_OVERSPEND` | coste | baja | dos o más llamadas dan respuestas cortas (menos de 256 tokens) sin herramientas ni razonamiento, en un modelo al menos un 30 % más caro que el más barato del proveedor | el modelo más barato, nombrado en la corrección |
| `DETERMINISTIC_TOOL_CALL` | diseño | media | la misma herramienta se llama con los mismos argumentos en dos o más llamadas y da el mismo resultado | llamar directamente al endpoint y darle el resultado al modelo; se da una expectativa para simularlo |
| `OVERSIZED_TOOL_RESULT` | diseño | media | una herramienta devuelve 1000 tokens o más, que cada turno posterior reenvía | devolver solo los campos que el modelo necesita |
| `UNUSED_TOOL_SCHEMA` | diseño | media o baja | hay herramientas definidas en dos o más llamadas y nunca se llaman; media cuando desperdician 1000 tokens o más a lo largo de la ejecución | quitarlas, o enviarlas solo a los turnos que las usan |
| `DUPLICATE_CONSECUTIVE_CALL` | fiabilidad | media | llamadas consecutivas con la misma ruta, modelo, número de mensajes, prompt de sistema y tamaño de entrada | eliminar duplicados y reintentar solo los errores transitorios, con espera progresiva |

Cada hallazgo en el JSON tiene su `id`, `severity`, `title`, `detail`, `affectedCalls`, `estimatedSavingUsd`,
`estimatedWastedInputTokens`, `recommendation`, `urgency` y un `fix` (`summary`, `action` y un enlace a más
información).

## Sacar los pasos deterministas del modelo

`DETERMINISTIC_TOOL_CALL` y `UNUSED_TOOL_SCHEMA` preguntan si un paso pertenece siquiera al modelo.

- Una herramienta que siempre se llama con los mismos argumentos y da la misma respuesta es una consulta que el modelo
  solo transmite: las existencias del artículo que nombró el usuario, un valor de configuración, el horario de hoy.
  Llame al endpoint desde el código del agente y deje que el modelo reciba el resultado. El agente se ahorra un viaje
  de ida y vuelta al modelo y, con él, la latencia, el coste y la posibilidad de una elección distinta. Para probar el
  nuevo camino, simule el endpoint con la expectativa que da la corrección.
- Una herramienta definida en cada llamada y nunca usada cuesta tokens cada vez y es una opción más que el modelo puede
  tomar por error. Quítela, o envíela solo a los turnos que puedan necesitarla.

El informe solo ve el tráfico. Una llamada que fue determinista en esta ejecución puede no serlo en todas, y el informe
no lee ni el código del agente ni sus archivos de prompts: trate un hallazgo como una pregunta que debe responder con lo
que sabe del agente.

## Comparar dos ejecuciones

Después de un cambio, compare la ejecución anterior con la posterior. `PUT /mockserver/llm/diffRuns` reconstruye la
conversación de cada ejecución, normaliza los prompts (espacios en blanco, orden de las claves JSON, ids y marcas de
tiempo) e informa de los mensajes añadidos, eliminados o modificados, de las llamadas a herramientas añadidas o
eliminadas y del cambio en tokens y coste:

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

Cada ejecución se selecciona como el informe, por `session`, `host` y `provider`. Las llamadas anteriores fueron a
`localhost`, así que ambas son la sesión `host:localhost` y nada cambió; una ejecución enviada por proxy a OpenAI es
`host:api.openai.com`. [`diff_agent_runs`](../../../guide/mcp-tools.md#diff_agent_runs) muestra una ejecución cuyo prompt de sistema
cambió. Aquí tampoco llama el servidor a ningún modelo, y enmascara el texto que parece una credencial.

## Exportar los datos

El mismo informe existe en otros formatos, que se eligen con `format`:

| `format` | Qué | Tipo |
| --- | --- | --- |
| `json` (el predeterminado) | el informe: `session`, `totals`, `calls`, `signals`, `verdict`, `redaction` | `application/json` |
| `markdown` | el informe (brief) | `text/markdown` |
| `csv` | una fila por llamada (proveedor, modelo, los cuatro recuentos de tokens, coste, latencia, llamadas a herramientas, motivo de finalización), después los totales y el veredicto | `text/csv` |
| `openai-evals` | un conjunto de datos JSONL: por llamada, `{"input": [...messages], "ideal": "...answer"}` | `application/x-ndjson` |
| `fine-tune` | un conjunto de datos JSONL: por llamada, `{"messages": [...]}` | `application/x-ndjson` |
| `promptfoo` | un conjunto de pruebas de promptfoo, `{"tests": [...]}` | `application/json` |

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

Los conjuntos de datos convierten las sesiones registradas en evaluaciones y datos de ajuste fino: el prompt de cada
solicitud, la respuesta esperada de su respuesta.

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=openai-evals" | head -1 | jq -c '.ideal'
```

```text
"Item 42 has 3 in stock."
```

`costIsEstimated` es `true` cuando el proveedor no informó del uso de tokens y el servidor contó los tokens a partir del
propio texto.

## Qué se enmascara

Todos los formatos omiten los valores de `Authorization`, `x-api-key`, `api-key`, `Cookie`, `Set-Cookie` y
`Proxy-Authorization`, y de los campos del cuerpo JSON nombrados en `fixtureBodyRedactFields`. Los conjuntos de datos
enmascaran además el texto con forma de secreto (claves `sk-…`, claves de AWS, tokens bearer). El informe dice qué
enmascaró:

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq -c .redaction
```

```json
{"applied":true,"redactedHeaders":["api-key","Authorization","Cookie","Proxy-Authorization","Set-Cookie","x-api-key"]}
```

El resto del texto de los prompts y de los resultados de las herramientas se deja tal cual. Lea el informe antes de
pegarlo en un LLM ajeno a su organización.

## Referencia

`GET /mockserver/llm/optimisationReport` es un endpoint del plano de control, con CORS abierto para que un panel en
otro host o puerto pueda llamarlo. Si no se ha registrado tráfico de LLM, responde `200` con un informe vacío, o con un
informe que lo dice.

| Parámetro de consulta | Significado | Valor predeterminado |
| --- | --- | --- |
| `format` | `json`, `markdown`, `csv`, `openai-evals`, `fine-tune` o `promptfoo` | `json` |
| `session` | una sesión: `host:api.openai.com`, o solo el host; con expectativas de conversación aisladas por sesión, su clave | todo el tráfico de LLM |
| `host` | solo las llamadas a este host | todos los hosts |
| `provider` | solo este proveedor, tal como lo revelan las rutas: `OPENAI`, `OPENAI_RESPONSES`, `ANTHROPIC`, `GEMINI`, `BEDROCK`, `AZURE_OPENAI`, `OLLAMA` y los demás | todos los proveedores |

`PUT /mockserver/llm/diffRuns` recibe `before` y `after`, cada uno `{ "session", "host", "provider" }`, y un
`normalization` opcional.

| Propiedad | Valor predeterminado | Significado |
| --- | --- | --- |
| [`llmOptimisationMaxCalls`](configuration.md) | `200` | las llamadas más recientes que lee un informe; súbala para ejecuciones largas, bájela para mantener el informe dentro del contexto de un modelo |
| [`fixtureBodyRedactFields`](configuration.md) | vacío | campos del cuerpo JSON enmascarados aquí y en los fixtures registrados, separados por comas |
