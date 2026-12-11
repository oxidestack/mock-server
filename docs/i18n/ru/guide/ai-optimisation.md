# Оптимизация агента

<!-- languages:begin -->
[English](../../../guide/ai-optimisation.md) · **Русский** · [中文](../../zh/guide/ai-optimisation.md) · [Español](../../es/guide/ai-optimisation.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-optimisation.md: 2a92301e350a -->

Агент, который работает, всё равно может снова и снова платить за одни и те же токены, спрашивать у большой модели то,
что ответил бы обычный поиск, или повторять уже сделанную работу. Когда его вызовы модели идут через сервер, сервер их
читает и сообщает, куда уходят деньги и надёжность: оценку, сумму, которую он считает возвращаемой, и каждую находку с
изменением, которое её устраняет. Всё это он вычисляет по записанному трафику по фиксированным правилам; сам модель он
не вызывает никогда.

```mermaid
sequenceDiagram
    accTitle: От записанных вызовов агента к отчёту по оптимизации
    participant A as Ваш агент
    participant M as mock-server
    participant P as Провайдер LLM
    participant Y as Вы
    A->>M: POST /v1/chat/completions
    M->>P: переслано (или отвечает мок)
    P-->>M: ответ, записанный вместе с токенами
    M-->>A: ответ
    Y->>M: GET /mockserver/llm/optimisationReport
    M-->>Y: оценка, находки и исправления
```

Примеры построены вокруг складского ассистента: агента, который отвечает на вопрос «сколько единиц товара 42 на
складе?» с помощью модели, системного промпта и двух инструментов.

## Запись вызовов агента

Учитываются два вида трафика, и их можно смешивать:

- **Настоящие вызовы**, пересылаемые или проксируемые провайдеру. Направьте агента через сервер, как показано в
  разделе [Инспекция трафика агента](ai-traffic-inspection.md): как HTTPS-прокси или указав агенту сервер в качестве
  базового URL.
- **Подставные вызовы**, на которые отвечает ожидание LLM ([Имитация ответов LLM](../../../guide/llm-response-mocking.md)). Это
  удобно, чтобы попробовать отчёт или измерить разговор, написанный вами по сценарию.

Сервер распознаёт вызов модели по пути API провайдера, каким бы ни был хост. Здесь три вызова подставной модели OpenAI
отправляют один и тот же системный промпт и одни и те же два инструмента, ни один из которых агент не использует:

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

Чтобы измерить настоящего агента, запустите его через сервер со своим ключом провайдера. Запуск OpenCode без
интерфейса — быстрый способ получить настоящую сессию; он обращается к провайдеру, стоит денег и каждый раз
отличается:

```sh nocheck
docker run -d --rm --name mock-server -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1 --proxy-setup
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
HTTPS_PROXY=http://localhost:1080 NODE_EXTRA_CA_CERTS=$PWD/mock-server-ca.pem \
  ANTHROPIC_API_KEY=... opencode run "Which files in this repository define HTTP handlers?"
```

В проверке примеров он запускаться не может: ему нужны Docker, ключ и сеть. Полный сценарий, обращение с CA и то, что
делает `--proxy-setup`, описаны в разделе [Инспекция трафика агента](ai-traffic-inspection.md).

## Получение отчёта

**Отчёт** (brief) — документ в формате Markdown, рассчитанный на то, чтобы вставить его в любую LLM: он открывается
указанием модели выступить экспертом по оптимизации затрат, а затем содержит всё, что модели нужно для предложения
изменений.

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

Его разделы по порядку:

1. указание модели;
2. **вердикт**: оценка, возвращаемые деньги и токены, доля попаданий в кэш, доля вызовов с первой попытки;
3. **сводка запуска**: провайдеры, модели, вызовы, входные, выходные, кэшированные и рассуждающие токены, оценочная
   стоимость, задержка, вызовы инструментов;
4. **таблица вызовов**: модель, токены, стоимость, задержка, инструменты, причина завершения. Задержка пересланного
   вызова — это время, которое потратил провайдер, а для потокового — вся длительность потока; для подставного вызова
   или когда время измерить не удалось, она равна `0`;
5. **найденные возможности**, каждая с затронутыми вызовами, оценкой экономии, рекомендацией и исправлением;
6. приложение с **разговорами и описаниями инструментов**, замаскированными, как материал для конкретных правок.

Тот же отчёт даёт ваш ассистент через инструмент [`export_optimisation_report`](../../../guide/mcp-tools.md#export_optimisation_report)
и экран **LLM Optimise** дашборда, который показывает вердикт, итоги, находки и вызовы, копирует отчёт или вердикт в
буфер обмена и скачивает JSON.

## Вердикт

Оценка отвечает на один вопрос: сколько расходов могли бы сэкономить находки?

| Оценка | Возвращаемая доля расходов |
| --- | --- |
| A | менее 10% |
| B | от 10% до 25% или менее 10% при находке высокой серьёзности |
| C | от 25% до 40% |
| D | от 40% до 55% |
| F | более 55% |

Возвращаемые расходы считают каждый вызов один раз, по наибольшей экономии, которую даёт ему любая находка, поэтому они
никогда не превышают стоимость запуска. Это оценка по таблице цен сервера, которая может отставать от цен провайдера;
воспринимайте её как направление.

Отчёт открывают два показателя:

- **Доля попаданий в кэш**: доля входных токенов, которые провайдер отдал из своего кэша. Значение ниже 50% на запуске,
  повторно отправляющем промпт, обычно означает, что кэширование выключено.
- **Доля вызовов с первой попытки**: доля вызовов, не являющихся повторами. Вызов, повторяющий один из трёх
  предыдущих, считается повтором. Здесь второй и третий вызовы повторяют первый, поэтому доля равна 33%.

## Находки

Сервер ищет девять шаблонов и сообщает о найденных, самые срочные первыми (по серьёзности и числу затронутых вызовов).
В примере найдено пять:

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

Пять относятся к токенам и деньгам; четыре — к устройству агента, где экономия следует из более здравого дизайна.

| Находка | Вид | Серьёзность | Когда обнаруживается | Исправление |
| --- | --- | --- | --- | --- |
| `REPEATED_SYSTEM_PROMPT` | затраты | высокая или средняя | один и тот же системный промпт отправляется в двух и более вызовах; высокая, когда он занимает 1000 токенов и более и отправлен три раза и более | кэширование промпта (для Anthropic дан фрагмент `cache_control`) или инструмент извлечения для статической части |
| `LARGE_STATIC_CONTEXT_RESENT` | затраты | высокая | блок в 2000 токенов и более повторно отправляется в двух и более вызовах | закэшировать его или получать инструментом, когда нужно |
| `LOW_CACHE_HIT_RATE` | затраты | высокая или средняя | префикс повторяется, но в кэш попадает менее 50% входных токенов; высокая при 2000 некэшированных токенов и более и менее 20% попаданий | Anthropic: `cache_control: {type: ephemeral}` на системном блоке; OpenAI и Gemini кэшируют префикс сами, если он остаётся побайтово одинаковым и стоит первым |
| `OUTPUT_TOKEN_BLOAT` | затраты | низкая | выход вызова составляет 1500 токенов и более или втрое больше медианы запуска | `max_tokens` или более строгий `response_format` либо схема JSON |
| `MODEL_OVERSPEND` | затраты | низкая | два и более вызова дают короткие ответы (менее 256 токенов) без инструментов и рассуждений на модели, как минимум на 30% дороже самой дешёвой у провайдера | более дешёвая модель, названная в исправлении |
| `DETERMINISTIC_TOOL_CALL` | дизайн | средняя | один и тот же инструмент вызывается с одними и теми же аргументами в двух и более вызовах и даёт один и тот же результат | вызвать конечную точку напрямую и отдать модели результат; дано ожидание, которое её подменяет |
| `OVERSIZED_TOOL_RESULT` | дизайн | средняя | инструмент возвращает 1000 токенов и более, которые затем повторно отправляет каждый последующий ход | возвращать только поля, нужные модели |
| `UNUSED_TOOL_SCHEMA` | дизайн | средняя или низкая | инструменты описаны в двух и более вызовах и ни разу не вызваны; средняя, когда за запуск впустую тратится 1000 токенов и более | удалить их или отправлять только на ходы, которые их используют |
| `DUPLICATE_CONSECUTIVE_CALL` | надёжность | средняя | подряд идущие вызовы с одинаковыми путём, моделью, числом сообщений, системным промптом и размером входа | убрать дубликаты и повторять только при временных ошибках, с отсрочкой |

У каждой находки в JSON есть `id`, `severity`, `title`, `detail`, `affectedCalls`, `estimatedSavingUsd`,
`estimatedWastedInputTokens`, `recommendation`, `urgency` и `fix` (`summary`, `action` и ссылка на подробности).

## Вынос детерминированных шагов из модели

`DETERMINISTIC_TOOL_CALL` и `UNUSED_TOOL_SCHEMA` задают вопрос, принадлежит ли шаг модели вообще.

- Инструмент, который всегда вызывают с одними и теми же аргументами и который даёт один и тот же ответ, — это
  поиск, который модель лишь передаёт дальше: запасы товара, названного пользователем, значение конфигурации,
  сегодняшние часы работы. Вызовите конечную точку из кода агента и отдайте модели результат. Агент теряет один
  обмен с моделью, а с ним задержку, стоимость и шанс другого выбора. Чтобы проверить новый путь, подмените конечную
  точку ожиданием, которое даёт исправление.
- Инструмент, описанный в каждом вызове и ни разу не использованный, каждый раз стоит токенов и даёт модели ещё одну
  возможность ошибиться. Удалите его или отправляйте только на ходы, которым он может понадобиться.

Отчёт видит только трафик. Вызов, который в этом запуске был детерминированным, может не быть таким в каждом запуске,
а код агента и файлы его промптов отчёт не читает: воспринимайте находку как вопрос, на который вы отвечаете тем, что
знаете об агенте.

## Сравнение двух запусков

После изменения сравните запуск до и после. `PUT /mockserver/llm/diffRuns` перестраивает разговор каждого запуска,
нормализует промпты (пробелы, порядок ключей JSON, идентификаторы и временные метки) и сообщает добавленные, удалённые
или изменённые сообщения, добавленные или удалённые вызовы инструментов и изменение токенов и стоимости:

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

Каждый запуск выбирается так же, как для отчёта: по `session`, `host` и `provider`. Вызовы выше шли на `localhost`,
поэтому обе стороны — сессия `host:localhost`, и ничего не изменилось; запуск, проксированный в OpenAI, — это
`host:api.openai.com`. [`diff_agent_runs`](../../../guide/mcp-tools.md#diff_agent_runs) показывает запуск, у которого изменился
системный промпт. Сервер и здесь не вызывает никакую модель и маскирует текст, похожий на учётные данные.

## Экспорт данных

Тот же отчёт доступен и в других форматах, которые выбираются параметром `format`:

| `format` | Что | Тип |
| --- | --- | --- |
| `json` (по умолчанию) | отчёт: `session`, `totals`, `calls`, `signals`, `verdict`, `redaction` | `application/json` |
| `markdown` | отчёт-brief | `text/markdown` |
| `csv` | строка на вызов (провайдер, модель, четыре счётчика токенов, стоимость, задержка, вызовы инструментов, причина завершения), затем итоги и вердикт | `text/csv` |
| `openai-evals` | набор данных JSONL: на каждый вызов `{"input": [...messages], "ideal": "...answer"}` | `application/x-ndjson` |
| `fine-tune` | набор данных JSONL: на каждый вызов `{"messages": [...]}` | `application/x-ndjson` |
| `promptfoo` | набор тестов promptfoo, `{"tests": [...]}` | `application/json` |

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

Наборы данных превращают записанные сессии в данные для оценки и дообучения: промпт берётся из каждого запроса,
ожидаемый ответ — из его ответа.

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=openai-evals" | head -1 | jq -c '.ideal'
```

```text
"Item 42 has 3 in stock."
```

`costIsEstimated` равно `true`, когда провайдер не сообщил расход токенов и сервер подсчитал токены по самому тексту.

## Что маскируется

Каждый формат опускает значения `Authorization`, `x-api-key`, `api-key`, `Cookie`, `Set-Cookie` и
`Proxy-Authorization`, а также полей тела JSON, названных в `fixtureBodyRedactFields`. Наборы данных, кроме того,
маскируют текст, похожий на секрет (ключи `sk-…`, ключи AWS, bearer-токены). Отчёт сообщает, что он замаскировал:

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq -c .redaction
```

```json
{"applied":true,"redactedHeaders":["api-key","Authorization","Cookie","Proxy-Authorization","Set-Cookie","x-api-key"]}
```

Остальной текст в промптах и результатах инструментов остаётся как есть. Прочитайте отчёт, прежде чем вставлять его в
LLM за пределами вашей организации.

## Справка

`GET /mockserver/llm/optimisationReport` — конечная точка control plane с открытым CORS, чтобы её мог вызывать дашборд
на другом хосте или порту. Если трафик LLM не записан, она отвечает `200` с пустым отчётом или отчётом, который об этом
сообщает.

| Параметр запроса | Значение | По умолчанию |
| --- | --- | --- |
| `format` | `json`, `markdown`, `csv`, `openai-evals`, `fine-tune` или `promptfoo` | `json` |
| `session` | одна сессия: `host:api.openai.com` или просто хост; если ожидания разговоров изолированы по сессиям, их ключ | весь трафик LLM |
| `host` | только вызовы на этот хост | все хосты |
| `provider` | только этот провайдер, как его определяют пути: `OPENAI`, `OPENAI_RESPONSES`, `ANTHROPIC`, `GEMINI`, `BEDROCK`, `AZURE_OPENAI`, `OLLAMA` и другие | все провайдеры |

`PUT /mockserver/llm/diffRuns` принимает `before` и `after`, каждый вида `{ "session", "host", "provider" }`, и
необязательный `normalization`.

| Свойство | По умолчанию | Значение |
| --- | --- | --- |
| [`llmOptimisationMaxCalls`](configuration.md) | `200` | сколько последних вызовов читает отчёт; увеличьте для длинных запусков, уменьшите, чтобы отчёт умещался в контекст модели |
| [`fixtureBodyRedactFields`](configuration.md) | пусто | поля тела JSON, маскируемые здесь и в записанных фикстурах, через запятую |
