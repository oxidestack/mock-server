# Ответы

<!-- languages:begin -->
[English](../../../guide/response-actions.md) · **Русский** · [中文](../../zh/guide/response-actions.md) · [Español](../../es/guide/response-actions.md)
<!-- languages:end -->
<!-- translation of docs/guide/response-actions.md: 2dbe440b9568 -->

Действие-ответ, `httpResponse`, отвечает на подошедший запрос описанным вами ответом: его статусом, заголовками, cookie и
телом, временем, которое он занимает, и поведением соединения при отправке. Эта страница описывает каждое из них, а затем
действия, отвечающие как определённый вид сервиса: провайдер LLM, WebSocket-сервер, GraphQL-сервер и REST-ресурс.

В примерах мокируется сервис склада из [Начала работы](../../../guide/getting-started.md): `GET /inventory/42` возвращает остаток
товара 42.

## Описание ответа

Каждое поле необязательно: пустой `httpResponse` отвечает `200 OK` без тела.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Cache-Control", "max-age=60")
            .withCookie("warehouse", "LON")
            .withBody(json("{\"sku\": \"42\", \"inStock\": 3}"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ method: 'GET', path: '/inventory/42' })
  .respond({
    statusCode: 200,
    headers: { 'Cache-Control': ['max-age=60'] },
    cookies: { warehouse: 'LON' },
    body: { type: 'JSON', json: { sku: '42', inStock: 3 } },
  });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, Body

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(
        status_code=200,
        headers={"Cache-Control": ["max-age=60"]},
        cookies={"warehouse": "LON"},
        body=Body.json({"sku": "42", "inStock": 3}),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Cache-Control": ["max-age=60"] },
    "cookies": { "warehouse": "LON" },
    "body": { "type": "JSON", "json": { "sku": "42", "inStock": 3 } }
  }
}'
```

<!-- /tabs -->

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Cache-Control: max-age=60
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 35
set-cookie: warehouse=LON

{
  "sku" : "42",
  "inStock" : 3
}
```

Cookie становится заголовком `Set-Cookie`. Тело JSON получает `Content-Type` `application/json; charset=utf-8`, если вы не
задали свой; заданный вами заголовок всегда главнее. Сервер добавляет `content-length` и `connection`, если
[не указано иное](#настройка-соединения).

### Статус и reason phrase

`statusCode` — целое число от `100` до `999`; `reasonPhrase` заменяет стандартную фразу строки статуса (только HTTP/1.1,
в HTTP/2 её нет):

```json expectation
{
  "httpRequest": { "path": "/inventory/42/reserve" },
  "httpResponse": { "statusCode": 409, "reasonPhrase": "Already Reserved" }
}
```

### Тела

`body` — одно из:

| Тело | JSON | Отправляется как |
| --- | --- | --- |
| Текст | `"body": "3 in stock"` или `{ "type": "STRING", "string": "...", "contentType": "text/plain; charset=utf-8" }` | текст в кодировке из `contentType` |
| JSON | `{ "type": "JSON", "json": {...} }` или JSON-объект без `type` | JSON с типом содержимого JSON |
| XML | `{ "type": "XML", "xml": "<stock>3</stock>" }` | XML |
| Бинарное | `{ "type": "BINARY", "base64Bytes": "iVBORw0KGgo=" }` | декодированные байты |
| Файл | `{ "type": "FILE", "filePath": "/fixtures/item-42.json", "contentType": "application/json" }` | содержимое файла, читаемое при каждом запросе |

Текст в другой кодировке отправляется в ней, когда её называют заголовок `Content-Type` или `contentType` тела, так что
`"contentType": "text/plain; charset=utf-16"` отправляет UTF-16. Те же байты можно задать и как тело `BINARY`.

### Отдача файла

Тело `FILE` читает файл с диска сервера (абсолютный путь или относительный к рабочему каталогу сервера) при каждом ответе,
так что большие фикстуры остаются вне ожидания, а изменённый файл отдаётся сразу. Файл отправляется как есть, байт в байт;
если на теле задан шаблонизатор, он сначала обрабатывается как [шаблон ответа](../../../guide/response-templates.md), а сам путь тоже может
быть шаблоном, так что файл выбирает запрос. Файл, который нельзя прочитать, получает `500` и сообщение
`Error reading file for response body`. То же тело работает в ответе callback'а и в `responseOverride` пересланного ответа.

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": { "type": "FILE", "filePath": "/fixtures/item-42.json", "contentType": "application/json" }
  }
}
```

Сервер также держит файловое хранилище в памяти (`PUT /mockserver/files/store` и родственные вызовы), из которого тесты и
шаблоны читают по имени; тело `FILE` читает диск, а не это хранилище ([Файловое хранилище](../../../guide/file-storage.md)).

### Trailers

`trailers` — это заголовки, отправляемые после тела, записываемые как `headers`. По HTTP/2 и HTTP/3 это завершающий кадр
HEADERS; по HTTP/1.1 ответ отправляется частями (chunked) с заголовком `Trailer`, называющим их. Некоторые клиенты читают
trailers, только когда отправляют `TE: trailers`.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/export" },
  "httpResponse": { "body": "sku,inStock\n42,3\n", "trailers": { "X-Checksum": ["9f2c"] } }
}'
curl -i http://localhost:1080/inventory/export
```

```text
HTTP/1.1 200 OK
connection: keep-alive
transfer-encoding: chunked
trailer: X-Checksum

sku,inStock
42,3
X-Checksum: 9f2c
```

## Замедление

`delay` задерживает ответ. У фиксированной задержки есть `timeUnit` (от `NANOSECONDS` до `DAYS`) и `value`:

<!-- tabs -->

**Java**

```java
import java.util.concurrent.TimeUnit;

mockServer
    .when(request().withPath("/inventory/42"))
    .respond(
        response()
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
            .withDelay(TimeUnit.MILLISECONDS, 800)
    );
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .respond({
    body: '{"sku": "42", "inStock": 3}',
    delay: { timeUnit: 'MILLISECONDS', value: 800 },
  });
```

**Python**

```python
from mockserver import Delay

mock_server.when(HttpRequest(path="/inventory/42")).respond(
    HttpResponse(
        body='{"sku": "42", "inStock": 3}',
        delay=Delay(time_unit="MILLISECONDS", value=800),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "value": 800 }
  }
}'
```

<!-- /tabs -->

Используйте её, чтобы проверить тайм-ауты тестируемого кода: клиент, сдающийся через полсекунды, никогда не увидит этот
ответ.

```bash
time curl -s http://localhost:1080/inventory/42
```

### Случайные задержки

`distribution` вместо `value` выбирает новую задержку для каждого ответа, давая переменную задержку, как в настоящей сети.
Выборка никогда не меньше 0 и не больше 24 часов.

| `type` | Поля | Форма |
| --- | --- | --- |
| `UNIFORM` | `min`, `max` | любое значение между двумя, равновероятно |
| `LOG_NORMAL` | `median`, `p99` | большинство возле медианы с длинным хвостом медленных до примерно 99-го процентиля; ближе всего к реальной задержке API |
| `GAUSSIAN` | `mean`, `stdDev` | колоколообразная кривая вокруг среднего |

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "distribution": { "type": "LOG_NORMAL", "median": 120, "p99": 900 } }
  }
}
```

В Java: `Delay.uniform(unit, min, max)`, `Delay.logNormal(unit, median, p99)` и `Delay.gaussian(unit, mean,
stdDev)`. Распределение принимает каждое действие с задержкой: пересылки, ошибки, шаблоны и callback'и тоже.

### Задержка, зависящая от запроса

Задержка с `templateType` (`VELOCITY` или `MUSTACHE`) и `template` обрабатывает шаблон по запросу, как обрабатывается
[шаблон ответа](../../../guide/response-templates.md), и ждёт столько миллисекунд. Пустой результат или не целое число, а также сбой шаблона
возвращают к `value` и `timeUnit` задержки (ноль, если их нет), так что ответ никогда не теряется. Эта задержка ждёт по
10 мс на каждый символ тела запроса:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/import" },
  "httpResponse": {
    "statusCode": 202,
    "delay": { "templateType": "VELOCITY", "template": "#set($d = $request.body.length() * 10)$d" }
  }
}
```

## Несколько сбоев, затем восстановление

`recoverAfter` заставляет ответ завершаться сбоем при первых `failTimes` совпадениях и отвечать нормально после этого, чтобы
проверить, что тестируемый код делает повторы. Сбойные ответы — `503 Service Unavailable`, если `failResponse` не описывает
другой. Сбои не расходуют `times` ожидания.

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "recoverAfter": { "failTimes": 2 }
  }
}'
```

```bash status=503,503,200
curl -i http://localhost:1080/inventory/42 [x3]
```

С `idempotencyHeader` каждое значение этого заголовка запроса получает собственные сбои: повторённое резервирование с тем же
`Idempotency-Key` сначала завершается сбоем, затем успехом, а следующее резервирование с новым ключом снова завершается
сбоем. Запрос без заголовка делит собственный счётчик ожидания.

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
  "httpResponse": {
    "statusCode": 201,
    "recoverAfter": {
      "failTimes": 1,
      "failResponse": { "statusCode": 429, "headers": { "Retry-After": ["1"] } },
      "idempotencyHeader": "Idempotency-Key"
    }
  }
}
```

`recoverAfter` относится к ответам. Пересылаемый сервис, который отказывает и восстанавливается, — это профиль хаоса на
пересылке ([Тестирование хаоса](chaos-testing.md)); фиксированная последовательность разных ответов — это `httpResponses`
([Сценарии с состоянием](../../../guide/stateful-scenarios.md)) или несколько ожиданий с `times`
([Создание ожиданий](creating-expectations.md)).

## Настройка соединения

`connectionOptions` меняет то, как ответ передаётся, чтобы проверить клиент на сервере, нарушающем правила:

| Поле | Эффект |
| --- | --- |
| `suppressContentLengthHeader` | без заголовка `Content-Length` |
| `contentLengthHeaderOverride` | этот `Content-Length`, независимо от длины тела |
| `suppressConnectionHeader` | без заголовка `Connection` |
| `keepAliveOverride` | `true` или `false`: заголовок `Connection` говорит `keep-alive` или `close` |
| `closeSocket` | закрыть соединение после ответа |
| `closeSocketDelay` | задержка перед этим закрытием |
| `chunkSize` | отправлять тело частями по столько байт (по капле) |
| `chunkDelay` | задержка между частями |

Этот ответ отправляет остаток по пять байт с интервалом в пятую долю секунды и закрывает соединение после этого:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/slow" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "connectionOptions": {
      "chunkSize": 5,
      "chunkDelay": { "timeUnit": "MILLISECONDS", "value": 200 },
      "closeSocket": true
    }
  }
}'
time curl -s http://localhost:1080/inventory/slow
```

`Content-Length` больше тела (`contentLengthHeaderOverride`) оставляет клиента ждать байты, которые так и не придут, пока
соединение не закроется. Чтобы отправить что-то, что вообще не является ответом, или сбросить соединение, используйте
[действие-ошибку](../../../guide/error-actions.md).

## Построение ответа из запроса

`httpResponseTemplate` вместо `httpResponse` строит ответ шаблоном Velocity или Mustache, читающим запрос: вернуть id из
пути, скопировать заголовок, вычислить тело.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/[0-9]+" },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ \"statusCode\": 200, \"body\": \"stock for {{ request.path }}\" }"
  }
}'
curl -s http://localhost:1080/inventory/7
```

```text
stock for /inventory/7
```

Языки шаблонов, модель запроса, которую они читают, и предлагаемые ими помощники описаны в
[Шаблонах ответов](../../../guide/response-templates.md). Ответ шаблона подчиняется тем же правилам, что и буквальный; шаблон, который
завершился сбоем или выдал статус вне `100`–`999`, отвечает `500` с причиной (`templateFailureAsServerError`, по умолчанию
`true`; при `false` запрос получает `404`, как если бы ничто не подошло). Шаблонам `JAVASCRIPT` нужен движок JavaScript,
которого у этого сервера нет: каждый запрос, под который подходит такое ожидание, получает `500`,
`JAVASCRIPT response template failed: JavaScript response templates require the GraalJS engine, which is not on the
classpath. …`.

## Ответ в роли провайдера LLM

`httpLlmResponse` отвечает так, как отвечает API LLM, по описанию того, что говорит модель: её текст, вызовы инструментов,
использование и причина остановки. Сервер пишет собственный формат провайдера: `ANTHROPIC`, `OPENAI` (Chat Completions),
`OPENAI_RESPONSES`, `GEMINI`, `BEDROCK`, `AZURE_OPENAI` или `OLLAMA`. Неизвестный провайдер отклоняется с `400` и списком
провайдеров.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/v1/messages" },
  "httpLlmResponse": {
    "provider": "ANTHROPIC",
    "model": "claude-sonnet-4",
    "completion": {
      "text": "Item 42 has 3 in stock.",
      "stopReason": "end_turn",
      "usage": { "inputTokens": 42, "outputTokens": 9 }
    }
  }
}'
curl -s -X POST http://localhost:1080/v1/messages -H 'Content-Type: application/json' -d '{}'
```

То же действие отдаёт поток (`"streaming": true`, с `streamingPhysics` для времени до первого токена, токенов в секунду и
джиттера) как server-sent events, как NDJSON для Ollama и как кадры AWS event-stream для Bedrock — по выбору провайдера и,
для Bedrock, пути. Оно также отвечает эмбеддингами, зависящими только от входа
(`"embedding": { "dimensions": 1536, "deterministicFromInput": true }`), проверяет структурированный вывод по схеме
(`outputSchema`; с `enforceOutputSchema` ответ, нарушающий её, становится `502`) и внедряет ошибки провайдера и квоты
ограничения частоты (`chaos`). Все поля описаны в [Мокировании ответов LLM](llm-response-mocking.md), а многошаговые
диалоги — в разделе «Сценарий диалога» той же страницы.

## Открытие WebSocket

`httpWebSocketResponse` принимает обновление запроса до WebSocket и запускает на нём сессию:

- `messages`: отправляются клиенту сразу после обновления, каждое с `text` и необязательной `delay`;
- `matchers`: для каждого кадра, который отправляет клиент, первый элемент, у которого подходят `frameType` (`TEXT`,
  `BINARY`, `PING`, `PONG`, `ANY`) и `textMatcher` (текст, который кадр содержит или которому равен), отправляет свои
  `responses`. Кадры, под которые не подходит ни один элемент, игнорируются.

Если заданы оба, сначала идут messages, затем сервер отвечает на кадры. Эта лента остатков приветствует клиента, отвечает на
`ping` и отправляет два обновления, когда клиент подписывается:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/ws/stock" },
  "httpWebSocketResponse": {
    "messages": [{ "text": "{\"type\": \"connected\"}" }],
    "matchers": [
      { "frameType": "TEXT", "textMatcher": "ping", "responses": [{ "text": "{\"type\": \"pong\"}" }] },
      {
        "frameType": "TEXT",
        "textMatcher": "subscribe",
        "responses": [
          { "text": "{\"sku\": \"42\", \"inStock\": 3}" },
          { "text": "{\"sku\": \"42\", \"inStock\": 2}", "delay": { "timeUnit": "SECONDS", "value": 1 } }
        ]
      }
    ],
    "closeConnection": false
  }
}
```

Композитор дашборда строит то же действие (**WebSocket response** с панелью **Bidirectional frame matchers**).

### Подписки GraphQL

Когда `subprotocol` равен `graphql-transport-ws` (устаревший `graphql-ws` тоже принимается, с теми же сообщениями), сессия
говорит по протоколу GraphQL поверх WebSocket. Клиент отправляет `connection_init` и получает `connection_ack`; он
отправляет `subscribe` с запросом, который сервер сравнивает с `graphqlSubscriptionFilter` ([matcher GraphQL](body-matchers.md),
включая `selectionSetMatchType`). Совпавший запрос получает каждое из `messages` как сообщение `next`, его `text` как
`data`, затем `complete`; несовпавший запрос получает `error`. Клиент может завершить подписку раньше через `complete`, а
`ping` получает `pong`.

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/graphql" },
  "httpWebSocketResponse": {
    "subprotocol": "graphql-transport-ws",
    "graphqlSubscriptionFilter": {
      "query": "subscription { stockChanged(sku: \"42\") { inStock } }",
      "selectionSetMatchType": "AST_SUBSET"
    },
    "messages": [
      { "text": "{\"stockChanged\": {\"inStock\": 3}}" },
      { "text": "{\"stockChanged\": {\"inStock\": 2}}", "delay": { "timeUnit": "MILLISECONDS", "value": 500 } }
    ]
  }
}
```

```text
→ {"type": "connection_init"}
← {"type": "connection_ack"}
→ {"id": "1", "type": "subscribe", "payload": {"query": "subscription { stockChanged(sku: \"42\") { inStock } }"}}
← {"id": "1", "type": "next", "payload": {"data": {"stockChanged": {"inStock": 3}}}}
← {"id": "1", "type": "next", "payload": {"data": {"stockChanged": {"inStock": 2}}}}
← {"id": "1", "type": "complete"}
```

## Построение ответа GraphQL по схеме

[Matcher тела GraphQL](body-matchers.md) со `schema` (текст SDL или результат интроспекции) и пустой `httpResponse`
позволяют серверу построить ответ: `{"data": ...}` ровно с теми полями, которые выбирает запрос, с типами по схеме. Скаляры
получают фиксированные заглушки (`ID` — число как текст, `Int` — `0`, `String` — `"string"`, а также значения для `Float`,
`Boolean`, `DateTime` и `JSON`), enum — своё первое значение, список — один элемент; псевдонимы, `__typename`,
встроенные фрагменты и спреды фрагментов учитываются.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": {
      "type": "GRAPHQL",
      "query": "{ item { sku inStock } }",
      "schema": "type Query { item: Item } type Item { sku: ID inStock: Int name: String }"
    }
  },
  "httpResponse": {}
}'
curl -s -X POST http://localhost:1080/graphql -H 'Content-Type: application/json' -d '{"query": "{ item { sku inStock } }"}'
```

```text
{"data":{"item":{"sku":"1","inStock":0}}}
```

## Отдача REST-ресурса: имитация CRUD

`PUT /mockserver/crud` настраивает сразу целый ресурс, хранящийся в памяти, вместо одного ожидания на метод. Получив
`basePath`, сервер отвечает на пять конечных точек:

| Запрос | Делает | Отвечает |
| --- | --- | --- |
| `GET /api/items` | перечисляет элементы | `200` |
| `POST /api/items` | добавляет элемент, присваивая ему id | `201` |
| `GET /api/items/{id}` | возвращает один элемент | `200` |
| `PUT /api/items/{id}` | заменяет один элемент | `200` |
| `DELETE /api/items/{id}` | удаляет один элемент | `204` |

`idField` называет поле id (по умолчанию `id`), `idStrategy` делает id `AUTO_INCREMENT` (1, 2, 3, по умолчанию) или `UUID`,
а `initialData` — список элементов для начала:

```bash status=201,201,200
curl -i -X PUT http://localhost:1080/mockserver/crud -d '{
  "basePath": "/api/items",
  "initialData": [{ "id": 1, "sku": "42", "inStock": 3 }]
}'
curl -i -X POST http://localhost:1080/api/items -H 'Content-Type: application/json' -d '{"sku": "7", "inStock": 0}'
curl -i http://localhost:1080/api/items/2
```

Несколько ресурсов могут работать рядом, каждый со своим `basePath`. Они отделены от ожиданий, и [сброс](clearing-and-resetting.md)
их удаляет. Полностью они описаны в [Хранилище данных CRUD](crud-data-store.md).

## Справочник

Поля `httpResponse`:

| Поле | Что содержит | По умолчанию |
| --- | --- | --- |
| `statusCode` | от `100` до `999` | `200` |
| `reasonPhrase` | фраза строки статуса | стандартная |
| `headers` | имя и список значений | нет |
| `cookies` | имя и значение, отправляются как `Set-Cookie` | нет |
| `body` | [тело](#тела) | нет |
| `trailers` | имя и список значений, отправляются после тела | нет |
| `delay` | `timeUnit` и `value`, `distribution` или `template` | нет |
| `connectionOptions` | [поведение соединения](#настройка-соединения) | нет |
| `recoverAfter` | `failTimes`, `failResponse`, `idempotencyHeader` | нет |

Остальные действия на этой странице: `httpResponseTemplate` ([Шаблоны ответов](../../../guide/response-templates.md)), `httpLlmResponse`
([Мокирование ответов LLM](llm-response-mocking.md)), `httpWebSocketResponse` (`messages`, `matchers`, `subprotocol`,
`graphqlSubscriptionFilter`, `closeConnection`) и CRUD-ресурс по `PUT /mockserver/crud`.
