# Обнаружение расхождений

<!-- languages:begin -->
[English](../../../guide/drift-detection.md) · **Русский** · [中文](../../zh/guide/drift-detection.md) · [Español](../../es/guide/drift-detection.md)
<!-- languages:end -->
<!-- translation of docs/guide/drift-detection.md: 97d490bef07b -->

Мок — это копия того, что сервис ответил в тот момент, когда мок записали. Когда сервис меняется (поле переименовали, число
стало строкой), а мок остаётся прежним, ваши тесты продолжают проходить на ответе, которого сервис уже не даёт. mock-server
замечает такое **расхождение** (drift) всякий раз, когда пересылает запрос настоящему сервису, для которого у вас есть и
мок-ответ: он сравнивает оба ответа и записывает каждое различие. Вторая проверка сравнивает два набора ожиданий офлайн,
чтобы по её результату можно было провалить сборку.

Примеры строятся вокруг сервиса заказов. Набор тестов мокирует `GET /orders/7`; тот же сервер пересылает этот запрос и
живому сервису:

```mermaid
sequenceDiagram
    accTitle: Как обнаруживается расхождение
    accDescr: Запрос пересылается живому сервису; mock-server сравнивает его ответ с мок-ответом на тот же запрос и записывает различия.
    participant C as Клиент
    participant M as mock-server
    participant S as Живой сервис заказов
    C->>M: GET /orders/7
    M->>S: GET /orders/7 (переслан)
    S-->>M: 200, {"id": "7", "carrier": "DHL"}
    M-->>C: 200, живой ответ
    Note over M: сравнивает с мок-ответом {"id": 7, "eta": ...} в фоне
    C->>M: GET /mockserver/drift
    M-->>C: $.id integer стал string, $.eta удалено, $.carrier добавлено
```

## Посмотрите, чем живой сервис отличается от ваших моков

Обнаружение расхождений ничего не требует настраивать. Серверу нужны два ожидания для одного и того же запроса: одно
пересылает его живому сервису и отвечает, другое отвечает на него ответом (`httpResponse`) — это и есть проверяемый мок.
У пересылки должен быть более высокий приоритет, чтобы отвечала именно она.

Здесь мок написан тогда, когда `id` заказа был числом и у заказа было поле `eta`; третье ожидание на этой странице
изображает живой сервис и отвечает на пересланный запрос так, как сервис отвечает сегодня:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "order-7-mock",
    "httpRequest": { "method": "GET", "path": "/orders/7" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"], "X-Api-Version": ["1"] },
      "body": { "type": "JSON", "json": { "id": 7, "status": "shipped", "eta": "2026-12-03" } }
    }
  },
  {
    "id": "orders-forward",
    "priority": 10,
    "httpRequest": { "method": "GET", "path": "/orders/7" },
    "httpOverrideForwardedRequest": { "requestOverride": { "path": "/live/orders/7" } }
  },
  {
    "id": "orders-live",
    "httpRequest": { "path": "/live/orders/7" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"], "X-Api-Version": ["2"] },
      "body": { "type": "JSON", "json": { "id": "7", "status": "shipped", "carrier": "DHL" } }
    }
  }
]'
```

Отправьте запрос. Он пересылается, и клиент получает живой ответ:

```bash
curl -s http://localhost:1080/orders/7
```

Сравнение выполняется в фоне, после того как ответ уже отправлен, поэтому запрос оно не замедляет. Затем спросите, что
оно нашло:

<!-- tabs -->

**Java**

```java
String drift = mockServer.retrieveDrift();
```

**JavaScript**

```javascript
const { count, drifts } = await mockServer.retrieveDrift();
```

**Python**

```python
report = mock_server.retrieve_drift()
print(report["count"], report["drifts"])
```

**REST API**

```bash
sleep 1
curl -s http://localhost:1080/mockserver/drift
```

<!-- /tabs -->

```json
{
  "count" : 4,
  "drifts" : [ {
    "actualValue" : "string",
    "confidence" : 0.95,
    "driftType" : "SCHEMA_TYPE_CHANGED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "integer",
    "field" : "$.id"
  }, {
    "confidence" : 0.95,
    "driftType" : "SCHEMA_FIELD_REMOVED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "string",
    "field" : "$.eta"
  }, {
    "actualValue" : "string",
    "confidence" : 0.9,
    "driftType" : "SCHEMA_FIELD_ADDED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "field" : "$.carrier"
  }, {
    "actualValue" : "2",
    "confidence" : 0.85,
    "driftType" : "HEADER_CHANGED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "1",
    "field" : "header.x-api-version"
  } ]
}
```

Каждая запись называет мок (`expectationId`) и поле. Мок `order-7-mock` должен принимать `id` как строку, не иметь `eta`
и, вероятно, иметь `carrier`. Запрос, которому соответствуют несколько моков, сравнивается с каждым из них.

### Чтение записей

Чтобы сузить список до одного мока, укажите `expectationId`: тогда вернутся все записи этого мока, старые первыми. Без него
список содержит самые свежие записи первыми, их `limit` штук (по умолчанию `50`, не больше `500`):

```bash
curl -s "http://localhost:1080/mockserver/drift?expectationId=order-7-mock"
```

```bash
curl -s "http://localhost:1080/mockserver/drift?limit=10"
```

Сервер хранит не больше 1000 записей, в памяти; сверх этого первыми уходят самые старые.

### Очистка записей

<!-- tabs -->

**Java**

```java
mockServer.clearDrift();
```

**JavaScript**

```javascript
await mockServer.clearDrift();
```

**Python**

```python
mock_server.clear_drift()
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/drift/clear
```

<!-- /tabs -->

Сброс сервера (`PUT /mockserver/reset`) тоже очищает их.

## Что считается расхождением

| `driftType` | Живой ответ в сравнении с моком | `confidence` |
| --- | --- | --- |
| `STATUS` | имеет другой статус | 1.0 |
| `SCHEMA_FIELD_ADDED` | имеет JSON-поле, которого нет в моке | 0.9 |
| `SCHEMA_FIELD_REMOVED` | не имеет JSON-поля, которое есть в моке | 0.95 |
| `SCHEMA_TYPE_CHANGED` | имеет JSON-поле другого типа | 0.95 |
| `HEADER_ADDED` | имеет заголовок, которого нет в моке | 0.9 |
| `HEADER_REMOVED` | не имеет заголовка, который есть в моке | 0.9 |
| `HEADER_CHANGED` | имеет другое значение заголовка | 0.85 |
| `PERFORMANCE` | медленнее порога ([ниже](#отметьте-замедление-сервиса)) | 0.8 |

Тела сравниваются по форме, а не по данным: для трёх типов `SCHEMA_` значения `expectedValue` и `actualValue` — это типы
JSON (`string`, `integer`, `number`, `boolean`, `object`, `array`), поэтому `{"id": 7}` против `{"id": 8}` расхождением не
является, а против `{"id": "7"}` — это `SCHEMA_TYPE_CHANGED`. Заголовки, которые различаются в каждом ответе (`date`,
`x-request-id`, `content-length`, `transfer-encoding`, `connection`, `keep-alive`, `server`), не сравниваются. Если в моке
не указан `Content-Type`, а сервис его присылает, будет `HEADER_ADDED` для `header.content-type`.

## Получайте оповещение, когда появляется расхождение

Вместо того чтобы спрашивать, пусть сервер сам отправляет каждое расхождение на URL, как только его находит: задание CI,
чат-бот, конвейер оповещений. Задайте это при запуске сервера:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.driftAlertWebhookEnabled=true \
  -Dmockserver.driftAlertWebhookUrl=https://hooks.example.com/mock-drift \
  -Dmockserver.driftAlertSeverityThreshold=WARNING
```

Каждое расхождение не ниже порога отправляется как `POST` с телом JSON:

```json
{
  "event" : "mockserver.drift.alert",
  "epochTimeMs" : 1796178540336,
  "severity" : "BREAKING",
  "drift" : {
    "actualValue" : "string",
    "confidence" : 0.95,
    "driftType" : "SCHEMA_TYPE_CHANGED",
    "epochTimeMs" : 1796178540335,
    "expectationId" : "order-7-mock",
    "expectedValue" : "integer",
    "field" : "$.id"
  }
}
```

Уровни серьёзности, от самого серьёзного к наименее серьёзному, — `BREAKING`, `WARNING` и `INFORMATIONAL`; порог по
умолчанию, `BREAKING`, отправляет меньше всего. Без [семантического анализа](#поручите-llm-оценить-каждое-расхождение)
серьёзность определяется типом: смена статуса и удалённое либо изменившее тип поле — `BREAKING`, удалённый или изменённый
заголовок и более медленный сервис — `WARNING`, добавленное поле или заголовок — `INFORMATIONAL`. Одно и то же расхождение
(тот же мок, тип и поле) отправляется не чаще одного раза за `driftAlertCooldownMillis` (по умолчанию 60 секунд), так что
расхождение, повторяющееся в каждом запросе, не завалит конечную точку. Отправка выполняется по возможности: конечная
точка, которая падает или зависает, не влияет ни на обнаружение, ни на какой-либо ответ.

## Поручите LLM оценить каждое расхождение

Если настроен LLM-бэкенд времени выполнения ([мокирование ответов через LLM](llm-response-mocking.md)), задайте
`driftSemanticAnalysisEnabled=true`, и каждая запись о расхождении получит `semanticSeverity` (`BREAKING`, `WARNING` или
`INFORMATIONAL`) и однофразовое `semanticExplanation` словами LLM, например:

```json
{
  "driftType" : "SCHEMA_FIELD_REMOVED",
  "field" : "$.eta",
  "expectedValue" : "string",
  "semanticSeverity" : "BREAKING",
  "semanticExplanation" : "Clients that show a delivery date read eta, which the service no longer returns."
}
```

Сервер отправляет LLM расхождение и оба тела, со скрытыми секретами и с каждым телом, обрезанным до первых 200 символов.
Если LLM недоступна или даёт сбой, запись сохраняется без этих двух полей. Оповещения тогда используют серьёзность от LLM.

## Отметьте замедление сервиса

Задайте `driftResponseTimeThresholdMs` в миллисекундах, и сервер будет хранить последние 100 времён ответа каждого ожидания
и записывать расхождение `PERFORMANCE` с полем `p95_response_time_ms`, когда их 95-й процентиль превысит порог. Значение
`0`, по умолчанию, это отключает.

## Проваливайте сборку при изменении ожиданий

Проверкам выше нужен живой трафик. `PUT /mockserver/baseline/compare` вместо этого сравнивает два набора ожиданий:
`baseline`, который вы закоммитили, и набор `current` или, если его нет, активные ожидания сервера. Он отвечает `200` и
перечисляет, что добавлено, удалено и изменено:

```bash
curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d '{
  "baseline": [
    { "httpRequest": { "method": "GET", "path": "/orders/7/" },
      "httpResponse": { "statusCode": 200, "body": { "type": "JSON", "json": { "id": 7, "status": "shipped" } } } },
    { "httpRequest": { "method": "DELETE", "path": "/orders/7" },
      "httpResponse": { "statusCode": 204 } }
  ],
  "current": [
    { "httpRequest": { "method": "GET", "path": "/orders/7" },
      "httpResponse": { "statusCode": 200, "body": { "type": "JSON", "json": { "id": "7", "status": "pending" } } } },
    { "httpRequest": { "method": "POST", "path": "/orders" },
      "httpResponse": { "statusCode": 201 } }
  ]
}'
```

```json
{
  "added" : [ { "key" : "POST /orders" } ],
  "changed" : [ {
    "key" : "GET /orders/7",
    "responseDiffs" : [ {
      "actualValue" : "string",
      "diffType" : "CHANGED",
      "expectedValue" : "number",
      "field" : "response.body.id"
    } ]
  } ],
  "hasDrift" : true,
  "removed" : [ { "key" : "DELETE /orders/7" } ]
}
```

- **Сопоставление.** Ожидания сопоставляются по методу и пути: метод заглавными буквами, один завершающий слэш отбрасывается
  (сам `/` остаётся), поэтому `GET /orders/7/` и `GET /orders/7` — одно и то же.
- **Что различается.** Добавленное, удалённое или другого типа JSON-поле; другой статус; добавленный, удалённый или
  изменённый заголовок; любое изменение в запросе (метод, путь, заголовки, параметры запроса, тело). Другое значение того
  же типа JSON расхождением не считается, поэтому смена `status` с `shipped` на `pending` в списке не значится. Тело, не
  являющееся JSON, сравнивается как текст.
- **Ответ.** `hasDrift` равно `true`, когда что-либо различается. `added` и `removed` содержат `key` каждого ожидания;
  `changed` добавляет `requestDiffs` и `responseDiffs`, где у каждого различия есть `field`, `diffType` (`ADDED`,
  `REMOVED`, `CHANGED`), а также `expectedValue` и `actualValue`.
- **Ошибки.** Тело, которое пусто, не является JSON или не содержит массива `baseline`, отклоняется с `400`:

  ```bash status=400
  curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d '{}'
  ```

В конвейере закоммитьте файл ожиданий рядом с тестами, прогоните набор тестов на сервере, затем сравните закоммиченный файл
с тем, что хранит сервер, и проваливайте сборку при расхождении:

```sh nocheck
jq '{ baseline: . }' baseline-expectations.json |
  curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d @- |
  jq -e '.hasDrift == false'
```

`jq -e` завершается с ненулевым кодом, когда сравнение нашло расхождение. Проверка примеров этот блок не выполняет, потому что
он читает ваш файл.

## Расхождение записанного LLM-диалога

Эта страница посвящена HTTP-мокам. Записанный LLM-диалог (кассета) вместо этого сверяется с живым провайдером инструментом
MCP `detect_llm_drift`, которому нужен LLM-бэкенд времени выполнения и который подходит для конвейера по расписанию, а не
для каждого коммита ([инструменты MCP](mcp-tools.md)).

## Справочник

| Свойство | По умолчанию | Значение |
| --- | --- | --- |
| `driftDetectionEnabled` | `true` | Сравнивать пересланные ответы с подходящими моками. `false` пропускает сравнение и его небольшую стоимость на запрос. |
| `driftSampleRate` | `1.0` | Доля сравниваемых пересланных ответов, от `0.0` до `1.0`. Если ответы приходят быстрее, чем их успевают сравнивать, излишек пропускается и учитывается метрикой `mock_server_dropped_drift_analyses`. |
| `driftResponseTimeThresholdMs` | `0` | Время ответа p95, выше которого записывается расхождение `PERFORMANCE`; `0` — выключено. |
| `driftSemanticAnalysisEnabled` | `false` | Поручить LLM-бэкенду оценивать каждое расхождение. |
| `driftAlertWebhookEnabled` | `false` | Отправлять каждое расхождение на `driftAlertWebhookUrl`. |
| `driftAlertWebhookUrl` | пусто | Куда уходят оповещения; пустое значение не отправляет ничего. |
| `driftAlertSeverityThreshold` | `BREAKING` | Наименее серьёзное расхождение, которое отправляется. |
| `driftAlertCooldownMillis` | `60000` | Сколько то же расхождение ждёт, прежде чем отправиться снова. |

Каждое свойство задаётся переменной окружения (`MOCKSERVER_DRIFT_SAMPLE_RATE` и так далее), параметром `-Dmockserver.<name>=`
или строкой файла свойств ([Конфигурация](configuration.md)).

| Конечная точка | Действие |
| --- | --- |
| `GET /mockserver/drift` | перечисляет записи о расхождениях; `?expectationId=`, `?limit=` |
| `PUT /mockserver/drift/clear` | очищает их, отвечая `{"status":"cleared"}` |
| `PUT /mockserver/baseline/compare` | сравнивает два набора ожиданий |

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| проверить сервис по его спецификации OpenAPI | [Контрактное тестирование](contract-testing.md) |
| записать живой сервис и превратить его ответы в моки | [Запись и воспроизведение](record-and-replay.md) |
| экспортировать и проверять контракты Pact | [Pact](pact.md) |
