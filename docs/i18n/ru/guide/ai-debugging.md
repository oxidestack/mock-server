# Отладка с помощью ИИ

<!-- languages:begin -->
[English](../../../guide/ai-debugging.md) · **Русский** · [中文](../../zh/guide/ai-debugging.md) · [Español](../../es/guide/ai-debugging.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-debugging.md: 414dba08f8b7 -->

Тест упал: тестируемый код получил `404` вместо уровня запасов, проверка говорит, что запрос так и не пришёл, или
пересланный вызов вернул `502`. Когда ассистент подключён к серверу ([Настройка MCP](../../../guide/mcp-setup.md)), опишите сбой
своими словами; ассистент спросит сервер, который знает каждый полученный запрос и то, почему он ответил именно так,
и сообщит, какое поле отличается и какое изменение это исправит.

Эта страница разбирает сбои по очереди: что спросить, какими инструментами сервера пользуется ассистент и что сообщает
сервер. У каждого инструмента есть и конечная точка REST, она показана в примерах, чтобы тот же ответ можно было
увидеть через `curl`.

```mermaid
flowchart TD
    accTitle: Какой инструмент отвечает за какой сбой
    F{Что пошло не так?} -->|получен 404| U[explain_unmatched_requests]
    U --> S[suggest_expectation_fix]
    F -->|получен не тот ответ| E[explain_request]
    F -->|проверка не прошла| V[verify_request и retrieve_recorded_requests]
    F -->|пересылка дала 502| W[explain_forward_failure]
    F -->|настройка словно игнорируется| C[diagnose_config]
```

Примеры построены вокруг сервиса складских запасов, имитируемого так, как в разделе
[Начало работы](../../../guide/getting-started.md): сервер отвечает на `GET /inventory/42` уровнем запасов.

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}
```

## Почему мой запрос получил 404?

Тестируемый код запросил `/inventory/42/` с косой чертой на конце и получил `404`:

```bash status=404
curl -i http://localhost:1080/inventory/42/
```

Спросите:

> Мой тест получил 404 от mock-server. Почему?

Ассистент вызывает [`explain_unmatched_requests`](../../../guide/mcp-tools.md#explain_unmatched_requests). От вас ему ничего не нужно:
сервер перечисляет последние запросы, не совпавшие ни с одним ожиданием, начиная с новейшего, и для каждого указывает
ближайшие ожидания, отличающиеся поля и подсказку. Тот же отчёт через REST:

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

(Идентификаторы и временные метки здесь и ниже опущены.) Сам `404` несёт краткую версию в заголовке, на которую стоит
взглянуть, прежде чем что-либо спрашивать:

```text
x-mockserver-closest-match-hint: expectation 96ae2af6-…: path did not match (…expected: /inventory/42 found: /inventory/42/ )
```

Если вы знаете запрос, но он так и не дошёл до сервера, или хотите опробовать запрос, ассистент использует вместо
этого [`debug_request_mismatch`](../../../guide/mcp-tools.md#debug_request_mismatch): вы описываете запрос (метод, путь, заголовки,
тело), а сервер сравнивает его с каждым действующим ожиданием. Ресурс MCP `mockserver://unmatched` содержит тот же
отчёт, что и `explain_unmatched_requests`, для ассистента, который читает ресурсы.

## Исправление ожидания

Спросите:

> Исправь моё ожидание mock-server так, чтобы GET /inventory/42/ совпадал. Сначала покажи изменение.

Ассистент следует готовой подсказке сервера `fix_my_expectation`: вызывает
[`suggest_expectation_fix`](../../../guide/mcp-tools.md#suggest_expectation_fix), который для каждого близкого ожидания предлагает
JSON-патч, после которого оно совпало бы, показывает вам изменение и только с вашего согласия отправляет исправленное
ожидание через [`raw_expectation`](../../../guide/mcp-tools.md#raw_expectation), сохраняя его `id`, чтобы оно заменило старое.
Предложение через REST:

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

Операция `test` перед каждым изменением заставляет патч не примениться, если ожидание тем временем изменилось. Где
должно быть исправление, в ожидании или в тестируемом коде, решаете вы: здесь косая черта скорее всего ошибка кода.

## Почему пришёл не тот ответ?

Запросы о запасах обслуживают два ожидания: общее с более высоким приоритетом и ожидание для восточного склада,
которое должно сообщать, что товара там нет.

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

Ответ — `{"inStock": 3}`. Спросите:

> Почему GET /inventory/42?warehouse=east получил от mock-server общий ответ о запасах?

Ассистент находит **идентификатор корреляции** запроса, то есть идентификатор, связывающий всё, что сервер записал об
одном запросе, с помощью [`retrieve_logs`](../../../guide/mcp-tools.md#retrieve_logs) и передаёт его в
[`explain_request`](../../../guide/mcp-tools.md#explain_request). Сервер сообщает, какое ожидание отвечает на запрос, почему проиграло
каждое ожидание перед ним (отличающиеся поля, другое пространство имён, исчерпано, состояние сценария, процент) и
какие ожидания оно перекрывает. Через REST:

```bash
ID=$(curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES" -d '{"path": "/inventory/42"}' \
  | jq -r 'map(select(.type == "RECEIVED_REQUEST")) | last | .correlationId')
curl -s -X PUT "http://localhost:1080/mockserver/explain?correlationId=$ID" | jq '.shadowedExpectations[0].explanation'
```

```text
"it also matches the request, but expectation 'e8c2bf52-…' is evaluated first because it has a higher priority (10 > 0)"
```

Решение: более высокий приоритет у восточного ожидания или более низкий у общего. Объяснение пересчитывается по
ожиданиям в их нынешнем виде, не расходуя ни одного `times` и не сдвигая ни одного сценария; в ответе сказано,
менялись ли они с момента прихода запроса и что происходило тогда (`atArrival`).

## Почему не прошла моя проверка?

Спросите, назвав запрос, который искала проверка:

> Проверка GET /inventory/7 не прошла. Мой код отправил не тот запрос или сама проверка неверна?

Ассистенту помогает подсказка `why_did_verify_fail`: он повторяет проверку через
[`verify_request`](../../../guide/mcp-tools.md#verify_request) (или [`raw_verify`](../../../guide/mcp-tools.md#raw_verify), если сопоставлялись ещё
и заголовки или тело), перечисляет пришедшие запросы через
[`retrieve_recorded_requests`](../../../guide/mcp-tools.md#retrieve_recorded_requests) и проверяет, что сервер работает, через
[`get_status`](../../../guide/mcp-tools.md#get_status), если не пришло вообще ничего. Сообщение о сбое заканчивается сводкой самых
близких запросов:

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. GET /inventory/42/ differs in: path
    2. POST /inventory/42 differs in: method, path
```

Проверка выполняется по запросам, записанным сейчас, поэтому учитывает и те, что пришли после проверки в самом тесте.
О самих проверках рассказывает страница [Проверка запросов](../../../guide/verification.md).

## Почему пересланный запрос получил 502?

Ожидание пересылает `/payments/...` на платёжный сервис, который не запущен, поэтому вызов получает
`502 Bad Gateway`. Спросите:

> Почему мой запрос к /payments/7 через mock-server получил 502?

Ассистент вызывает [`explain_forward_failure`](../../../guide/mcp-tools.md#explain_forward_failure) (подсказка `why_forward_failed`
связывает его с целью пересылающего ожидания). Сервер хранит каждую неудачную пересылку с найденной причиной:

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

Он называет сбои TLS, ошибки HTTP/2, имена, которые не разрешаются, отказы и тайм-ауты соединений, отсутствующие
маршруты, исчерпанные локальные порты или файлы, недоступный вышестоящий прокси и пересылку, которая замыкается на сам
сервер (`forwardLoopSuspected`). Неудачные пересылки хранятся только при уровне журнала `INFO` и подробнее; это
значение по умолчанию.

## Подействовала ли моя настройка?

Спросите:

> Задан ли maxExpectations на моём mock-server и откуда взято его значение?

[`diagnose_config`](../../../guide/mcp-tools.md#diagnose_config) перечисляет каждое свойство, заданное не по умолчанию, с его
значением и источником (`system-property`, `properties-file`, `environment-variable`, `runtime-set`) или, если указать
имя, каждое подходящее свойство, включая значения по умолчанию. Неверно написанная переменная `MOCKSERVER_...`
попадёт в `unrecognised` вместе со свойством, которое, вероятно, имелось в виду. Учётные данные всегда маскируются.
Те же данные по каждому свойству:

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

## Поймать ошибки до запуска теста

Два инструмента проверяют то, на что вы собираетесь полагаться:

- [`lint_expectations`](../../../guide/mcp-tools.md#lint_expectations) находит ожидания, которые никогда не совпадут или никогда не
  ответят: перекрытое более ранним, с `times` или временем жизни 0, путь без начальной косой черты, неверно
  написанный метод, повторяющийся идентификатор. Он проверяет действующие ожидания или переданные вами, не сохраняя
  их:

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

- [`test_template`](../../../guide/mcp-tools.md#test_template) отображает шаблон ответа или пересылки на примере запроса, не создавая
  ожидания, и сообщает строку и столбец ошибки или ссылку, которая отобразилась пустой.

## Запись настоящего трафика

Иногда вопрос не в том, почему сервер ответил так, а в том, что отвечает настоящий сервис. Попросите ассистента
поставить сервер посередине:

> Перенаправляй всё под /prices/ на prices.example.com по HTTPS через mock-server и записывай.

Он вызывает [`create_forward_expectation`](../../../guide/mcp-tools.md#create_forward_expectation); направьте тестируемый код на
сервер, выполните сценарий и спросите:

> Покажи запросы и ответы к /prices/42. Почему последний не удался?

[`retrieve_request_responses`](../../../guide/mcp-tools.md#retrieve_request_responses) отдаёт ассистенту каждый запрос вместе с
ответом настоящего сервиса, включая статус, заголовки и тело.

LLM-клиент направляют на сервер через базовый URL, чтобы записывался каждый вызов модели. С LangChain:

```python
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(model="gpt-4o", base_url="http://localhost:1080/v1", api_key="sk-...")
```

а ожидание пересылает `/v1/.*` на `api.openai.com`. Агент LangGraph делает вызовы через объекты моделей, привязанные
к его узлам, так что та же настройка охватывает и его. Инструмент, который не может сменить базовый URL, проходит
через сервер как через HTTPS-прокси ([Инспекция трафика агента](ai-traffic-inspection.md)).

## От записанного трафика к мокам

Когда настоящий трафик записан, он может стать моками, и следующему запуску настоящий сервис не понадобится:

> Преврати то, что ты записал с /prices/, в моки и покажи их, прежде чем добавлять.

Ассистент вызывает [`create_expectations_from_recorded_traffic`](../../../guide/mcp-tools.md#create_expectations_from_recorded_traffic)
с `preview`, равным `true`, показывает вам ожидания и вызывает его снова без `preview`, чтобы добавить их. Либо
использует [`promote_recordings`](../../../guide/mcp-tools.md#promote_recordings), который заодно маскирует секреты и сливает
повторяющиеся обмены в один переиспользуемый мок. Чтобы записывать, не создавая заранее ожиданий пересылки, весь
сервер переключает [`set_operating_mode`](../../../guide/mcp-tools.md#set_operating_mode): `SPY` отвечает из моков, а остальное
пересылает и записывает, `CAPTURE` пересылает и записывает всё, `SIMULATE` возвращает режим только моков.

## Готовые подсказки

Сервер предлагает подсказки (prompts), которые ассистент показывает как команды (в Claude Code это
`/mcp__mock-server__fix_my_expectation` и так далее). Каждая говорит ассистенту, какие инструменты вызывать и в каком
порядке, и просит ответить из двух частей: сначала факты, сообщённые сервером, каждый с указанием инструмента, откуда
он взят, а затем собственная интерпретация, чтобы вы могли отличить одно от другого.

| Подсказка | Аргументы | Для |
| --- | --- | --- |
| `debug_unmatched_request` | `method`, `path` | запрос, получивший 404 |
| `fix_my_expectation` | `method`, `path` | ожидание, которое должно совпадать с запросом и не совпадает |
| `why_did_verify_fail` | `method`, `path` | неудавшаяся проверка |
| `why_forward_failed` | `method`, `path` | пересылаемый или проксируемый запрос, получивший 502 |
| `create_mock_from_description` | `description` | ожидание по фразе, описывающей конечную точку |

Полные шаги подсказок приведены в разделе [Инструменты MCP](../../../guide/mcp-tools.md).

## Как спрашивать

- **Назовите метод и путь.** «Почему POST /inventory/42/reservations получил 404?» даёт ассистенту фильтр; «мой API
  сломался» не даёт.
- **Сбросьте состояние перед воспроизведением.** «Сбрось mock-server, потом я снова запущу тест» оставляет в журнале
  только тот запуск, о котором вы спрашиваете.
- **Сначала просите факты.** «Покажи, что вернул mock-server, прежде чем что-либо предлагать» не даёт догадке сойти за
  ответ сервера.
- **Проверьте исправление.** После изменения попросите ассистента проверить ожидаемый запрос: «Проверь, что GET
  /inventory/42 получен ровно один раз».

[Диагностика сопоставления](../../../guide/troubleshooting-matching.md) описывает ту же диагностику без ассистента.
