# Pact

<!-- languages:begin -->
[English](../../../guide/pact.md) · **Русский** · [中文](../../zh/guide/pact.md) · [Español](../../es/guide/pact.md)
<!-- languages:end -->
<!-- translation of docs/guide/pact.md: 9f1616836b41 -->

Контракты [Pact](https://docs.pact.io/) фиксируют, чего потребитель ждёт от провайдера, по одному взаимодействию на
запрос. mock-server пишет такой контракт из ожиданий, которые ваши тесты потребителя уже используют, проверяет свои
ожидания по контракту, написанному кем-то другим, и превращает контракт в ожидания, так что контракт провайдера может
заменить самого провайдера. Все три операции используют спецификацию Pact 3.0.0.

Примеры построены вокруг интернет-магазина (потребитель), который читает заказы из сервиса заказов (провайдер):

```mermaid
flowchart TD
    accTitle: Контракты Pact вокруг mock-server
    accDescr: Тесты потребителя идут против ожиданий, которые экспортируются как контракт и публикуются в брокере; на стороне провайдера контракт проверяется по ожиданиям или импортируется как заглушка.
    E["Ожидания для GET /orders/7"] --> T["Тесты интернет-магазина проходят на mock-server"]
    T --> X["PUT /mockserver/pact: экспорт контракта"]
    X --> B["Pact Broker"]
    B --> V["PUT /mockserver/pact/verify: соблюдают ли эти ожидания контракт?"]
    B --> I["PUT /mockserver/pact/import: заглушка сервиса заказов из контракта"]
```

## Экспорт контракта из ваших имитаций

Дайте каждому ожиданию `id`, который хорошо читается как название взаимодействия; экспорт использует его как
`description` взаимодействия:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/orders/7"))
    .withId("get order 7")
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody(json("{\"id\": 7, \"status\": \"shipped\"}"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  id: 'get order 7',
  httpRequest: { method: 'GET', path: '/orders/7' },
  httpResponse: {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: { type: 'JSON', json: { id: 7, status: 'shipped' } },
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/orders/7")
).with_id("get order 7").respond(
    HttpResponse(
        status_code=200,
        headers={"Content-Type": ["application/json"]},
        body={"type": "JSON", "json": {"id": 7, "status": "shipped"}},
    )
)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "get order 7",
  "httpRequest": { "method": "GET", "path": "/orders/7" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": { "type": "JSON", "json": { "id": 7, "status": "shipped" } }
  }
}'
```

<!-- /tabs -->

Запустите тесты интернет-магазина против сервера как обычно. Когда они пройдут, экспортируйте контракт, назвав
потребителя и провайдера:

<!-- tabs -->

**Java**

```java
String contract = mockServer.pactExport("web-shop", "orders-service");
```

**JavaScript**

```javascript
const contract = await mockServer.pactExport('web-shop', 'orders-service');
```

**Python**

```python
contract = mock_server.pact_export("web-shop", "orders-service")
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/pact?consumer=web-shop&provider=orders-service"
```

<!-- /tabs -->

```json
{
  "consumer" : {
    "name" : "web-shop"
  },
  "provider" : {
    "name" : "orders-service"
  },
  "interactions" : [ {
    "description" : "get order 7",
    "request" : {
      "method" : "GET",
      "path" : "/orders/7"
    },
    "response" : {
      "status" : 200,
      "headers" : {
        "Content-Type" : [ "application/json" ]
      },
      "body" : {
        "id" : 7,
        "status" : "shipped"
      }
    }
  } ],
  "metadata" : {
    "pactSpecification" : {
      "version" : "3.0.0"
    }
  }
}
```

Опубликуйте этот JSON в Pact Broker или PactFlow, и команда заказов проверит по нему свой сервис. Без `consumer` и
`provider` имена будут `consumer` и `provider`. Ожидания, записанные через прокси сервера
([Запись и воспроизведение](../../../guide/record-and-replay.md)), — такие же ожидания, как любые другие, так что контракт можно
начать с реального трафика.

### Что входит в экспорт

В экспорт входит одно взаимодействие на каждое активное ожидание, которое отвечает ответом (`httpResponse` или первым из
`httpResponses`) и сопоставляется по HTTP-запросу:

- **Не входят:** ожидания, которые пересылают, вызывают обратный вызов, рендерят шаблон или возвращают ошибку; те, что
  сопоставляются с операцией OpenAPI; и те, у которых метод или путь отрицаются (`!DELETE`), потому что в Pact нет
  положительной формы для этого.
- **Отрицаемые значения заголовков или параметров запроса** исключаются из своего взаимодействия; остальное
  экспортируется.
- **Описание** — это `id` ожидания, если только он не сгенерированный UUID; тогда это метод и путь,
  `GET /orders/[0-9]+`.
- **Тела JSON** записываются как JSON, а не как строки.
- **Значения-шаблоны.** Каждое значение записывается как задано. Если оно содержит символ регулярного выражения (`.`,
  `*`, `[`, `\` и подобные), то в `matchingRules` взаимодействия оно получает и правило `regex`, а значение схемы JSON —
  правило `type` (`integer`, `number` или `boolean`, где так сказано в схеме). Сопоставитель пути `/orders/[0-9]+`
  становится таким:

  ```json
  { "request": { "path": { "matchers": [ { "match": "regex", "regex": "/orders/[0-9]+" } ] } } }
  ```

- **Состояния провайдера.** Ожидание, привязанное к сценарию `pact-provider-state`, несёт это состояние как
  `providerStates` своего взаимодействия ([Состояния провайдера](#состояния-провайдера)).

## Проверка имитаций по контракту

Прежде чем команда заказов опубликует изменение, она может спросить, соблюдают ли ожидания, на которые опираются тесты
интернет-магазина, их контракт. Отправьте контракт в `PUT /mockserver/pact/verify`:

<!-- tabs -->

**Java**

```java
String report = mockServer.pactVerify(contract);
```

**JavaScript**

```javascript
const report = await mockServer.pactVerify(contract);
console.log(report.verified);
```

**Python**

```python
import json

report = json.loads(mock_server.pact_verify(contract))
print(report["verified"])
```

**REST API**

```bash status=202
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{
  "consumer": { "name": "web-shop" },
  "provider": { "name": "orders-service" },
  "interactions": [ {
    "description": "get order 7",
    "request": { "method": "GET", "path": "/orders/7" },
    "response": { "status": 200, "body": { "status": "shipped", "id": 7 } }
  } ]
}'
```

<!-- /tabs -->

```json
{
  "verified" : true,
  "interactions" : [ {
    "description" : "get order 7",
    "verified" : true
  } ]
}
```

Для каждого взаимодействия сервер строит описанный в нём запрос (метод, путь, параметры, заголовки, тело), находит первое
активное ожидание, которое ему соответствует, как для настоящего запроса, и сравнивает ответ этого ожидания с ответом
взаимодействия:

- статус должен совпадать;
- каждый заголовок взаимодействия должен быть в ответе; другие там тоже могут быть;
- тела, которые оба разбираются как JSON, сравниваются как JSON, поэтому порядок ключей и пробелы не важны; остальные —
  как текст.

Ответ — `202 Accepted`, когда выполнены все взаимодействия, и `406 Not Acceptable` с причиной для каждого невыполненного.
Контракт, от которого имитации разошлись:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "id": "list orders",
  "httpRequest": { "method": "GET", "path": "/orders" },
  "httpForward": { "host": "localhost", "port": 9 }
}'
-->

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{
  "interactions": [
    { "description": "get order 7 as pending",
      "request": { "method": "GET", "path": "/orders/7" },
      "response": { "status": 200, "body": { "id": 7, "status": "pending" } } },
    { "description": "get order 7 with caching",
      "request": { "method": "GET", "path": "/orders/7" },
      "response": { "status": 200, "headers": { "Cache-Control": "no-store" } } },
    { "description": "cancel order 7",
      "request": { "method": "DELETE", "path": "/orders/7" },
      "response": { "status": 204 } },
    { "description": "list orders",
      "request": { "method": "GET", "path": "/orders" },
      "response": { "status": 200 } }
  ]
}'
```

```json
{
  "verified" : false,
  "interactions" : [ {
    "description" : "get order 7 as pending",
    "verified" : false,
    "reason" : "body mismatch: JSON bodies are not equal"
  }, {
    "description" : "get order 7 with caching",
    "verified" : false,
    "reason" : "header mismatch: expected header 'Cache-Control' not found in response"
  }, {
    "description" : "cancel order 7",
    "verified" : false,
    "reason" : "no matching expectation found"
  }, {
    "description" : "list orders",
    "verified" : false,
    "reason" : "unverifiable (non-static action) — only response expectations can be verified against a Pact contract"
  } ]
}
```

Другой статус выглядит как `status code mismatch: expected 201 but was 200`. Проверять можно только ожидания, которые
отвечают ответом; ожидание с последовательностью ответов сравнивается по первому ответу. Неудачная проверка — это ответ,
а не ошибка: клиенты возвращают отчёт, а не бросают исключение. Тело, которое не является JSON, или контракт без
взаимодействий отклоняются с `400`:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{ "id": "list orders" }'
-->

```bash status=400
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{ "interactions": [] }'
```

```text
{"error":"Pact contract must contain at least one interaction"}
```

## Заглушка провайдера по его контракту

В обратную сторону контракт, опубликованный командой заказов, становится заглушкой их сервиса: отправьте его в
`PUT /mockserver/pact/import`, и сервер создаст по одному ожиданию на взаимодействие и ответит `201` с ними.

<!-- tabs -->

**Java**

```java
String expectations = mockServer.pactImport(contractFromBroker);
```

**JavaScript**

```javascript
const expectations = await mockServer.pactImport(contractFromBroker);
```

**Python**

```python
expectations = mock_server.pact_import(contract_from_broker)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/pact/import -d '{
  "consumer": { "name": "web-shop" },
  "provider": { "name": "orders-service" },
  "interactions": [
    { "description": "get any order",
      "request": { "method": "GET", "path": "/orders/7" },
      "response": { "status": 200, "body": { "id": 7, "status": "shipped" } },
      "matchingRules": {
        "request": { "path": { "matchers": [ { "match": "regex", "regex": "/orders/[0-9]+" } ] } }
      } },
    { "description": "order 8 has no invoice yet",
      "providerStates": [ { "name": "order 8 is not invoiced" } ],
      "request": { "method": "GET", "path": "/orders/8/invoice" },
      "response": { "status": 404, "body": { "error": "no invoice yet" } } }
  ],
  "metadata": { "pactSpecification": { "version": "3.0.0" } }
}'
```

<!-- /tabs -->

Правило первого взаимодействия делает его путь шаблоном, поэтому отвечают на любой номер заказа:

```bash
curl -s http://localhost:1080/orders/123
```

```text
{"id":7,"status":"shipped"}
```

Тот же контракт можно отправить в `PUT /mockserver/import` с `?format=pact` или без: тело с массивом `interactions` на
верхнем уровне принимается за контракт Pact ([Импорт ожиданий](importing-expectations.md)).

### Как взаимодействия становятся ожиданиями

`request` каждого взаимодействия (метод, путь, параметры, заголовки, тело) становится сопоставителем запроса, а его
`response` (статус, заголовки, тело) — ответом. Тело запроса JSON сопоставляется как JSON: порядок ключей и пробелы не
важны. `id` ожидания — это `description` взаимодействия или, если его нет, `pact-0`, `pact-1` и так далее по позиции,
поэтому повторный импорт контракта обновляет его ожидания на месте.

Правила `matchingRules.request` взаимодействия заменяют его примерные значения для пути, параметра запроса или заголовка:

| Правило Pact | Значение становится |
| --- | --- |
| `regex` | шаблоном правила |
| `include` | шаблоном, содержащим значение: `include` со значением `ul` даёт `.*\Qul\E.*` |
| `type`, `number`, `integer`, `decimal`, `boolean` | `.+`, любое непустое значение |
| любое другое правило или его отсутствие | самим примерным значением |

### Состояния провайдера

Состояние провайдера взаимодействия (`providerStates` в Pact 3, `providerState` в Pact 2) сохраняется: его ожидание
отвечает, только пока сценарий `pact-provider-state` находится в этом состоянии. До тех пор `GET /orders/8/invoice` ничему
не соответствует:

```bash status=404
curl -s http://localhost:1080/orders/8/invoice
```

Переведите провайдер в это состояние, как это сделала бы подготовка теста провайдера, и взаимодействие ответит:

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/pact-provider-state -d '{ "state": "order 8 is not invoiced" }'
```

```bash status=404
curl -s http://localhost:1080/orders/8/invoice
```

```text
{"error":"no invoice yet"}
```

Взаимодействия без состояния провайдера отвечают всегда. Учитывается только первое состояние провайдера взаимодействия,
так как у сценария в каждый момент одно состояние. Проверка устанавливает состояние каждого взаимодействия перед его
сопоставлением, поэтому контракт с состояниями провайдера проверяется целиком, а экспорт записывает состояния обратно
(о сценариях подробнее в [Сценариях с состоянием](../../../guide/stateful-scenarios.md)).

### Секреты в контракте

Импорт скрывает то, что похоже на учётные данные, как это делают импорт HAR и Postman: заголовок `Authorization` и поля
тела вроде `password` становятся `***REDACTED***`. Тогда ожидание сопоставляется только с этим буквальным текстом, поэтому
для взаимодействия, сопоставление которого зависит от такого значения, импортируйте с `?redactSensitiveData=false` через
`PUT /mockserver/import?format=pact`. Все параметры перечислены в [Импорте ожиданий](importing-expectations.md).

## Справочник

| Точка | Тело | Отвечает |
| --- | --- | --- |
| `PUT /mockserver/pact?consumer=&provider=` | нет | `200` и контракт активных ожиданий |
| `PUT /mockserver/pact/verify` | контракт Pact | `202`, когда выполнены все взаимодействия, `406`, когда одно не выполнено, оба с отчётом; `400` для тела, не являющегося JSON или без взаимодействий |
| `PUT /mockserver/pact/import` | контракт Pact | `201` и созданные ожидания |

Каждый клиент оборачивает их как `pactExport(consumer, provider)`, `pactVerify(contract)` и `pactImport(contract)`
(`pact_export`, `pact_verify`, `pact_import` в Python и Ruby; `PactExport` и остальные в Go и .NET), принимая контракт
строкой JSON. Что возвращает `pactVerify`, зависит от языка: отчёт строкой JSON в Java, Python и Ruby; разобранный отчёт
в Node; `(passed, report, err)` в Go; `PactVerification` с `passed` и `report` в Rust; `bool` в .NET и PHP. Все точки
перечислены в [справочнике API](api.md).

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| вместо этого тестировать по контракту OpenAPI | [Контрактное тестирование](contract-testing.md) |
| увидеть, когда настоящий сервис перестаёт соответствовать вашим имитациям | [Обнаружение дрейфа](../../../guide/drift-detection.md) |
| загрузить ожидания из HAR, Postman и других файлов | [Импорт ожиданий](importing-expectations.md) |
