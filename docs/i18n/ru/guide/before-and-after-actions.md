# Действия до и после ответа

<!-- languages:begin -->
[English](../../../guide/before-and-after-actions.md) · **Русский** · [中文](../../zh/guide/before-and-after-actions.md) · [Español](../../es/guide/before-and-after-actions.md)
<!-- languages:end -->
<!-- translation of docs/guide/before-and-after-actions.md: 81efa9d452b3 -->

Ожидание отвечает на запрос, но может и само отправлять запросы. **Действие после ответа** (after-action) отправляет
запрос (**вебхук**) или вызывает обратный вызов, когда ответ уже ушёл: чтобы сообщить складу о новом заказе, скопировать
трафик во второй сервис, уведомить несколько систем. **Действие до ответа** (before-action) выполняется перед ответом и
может удерживать его, пока не ответит зависимость, или заменить его на `502`, если зависимость недоступна.

```mermaid
sequenceDiagram
    accTitle: Порядок действий до ответа, ответа и действий после ответа
    participant C as Тестируемый код
    participant M as mock-server
    participant F as Проверка на мошенничество
    participant W as Склад
    C->>M: POST /orders
    M->>F: действие до ответа (ответ ждёт)
    F-->>M: любой ответ
    M-->>C: 201 Created
    M->>W: действие после ответа (никто не ждёт)
```

Примеры построены на сервисе заказов магазина. Каждый вебхук отправляется на `localhost:1080`, то есть на сам сервер,
чтобы вы могли выполнить их без чего-либо ещё и проверить верификацией, что вебхук пришёл.

## Уведомление другого сервиса после ответа

`afterActions` перечисляет, что делать после отправки ответа. Здесь на новый заказ отвечают `201`, и об этом сообщают
складу. Заголовок `Host` вебхука определяет, куда он идёт:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.AfterAction.afterAction;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("POST").withPath("/orders"))
    .withAfterActions(
        afterAction().withHttpRequest(
            request()
                .withMethod("POST")
                .withPath("/warehouse/notifications")
                .withHeader("Host", "localhost:1080")
                .withBody("new order from {$request.body#/customer}")
        )
    )
    .respond(response().withStatusCode(201));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'POST', path: '/orders' },
  httpResponse: { statusCode: 201 },
  afterActions: [
    {
      httpRequest: {
        method: 'POST',
        path: '/warehouse/notifications',
        headers: { Host: ['localhost:1080'] },
        body: 'new order from {$request.body#/customer}',
      },
    },
  ],
});
```

**Python**

```python
from mockserver import MockServerClient, AfterAction, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/orders"),
        http_response=HttpResponse(status_code=201),
        after_actions=[
            AfterAction(
                http_request=HttpRequest(
                    method="POST",
                    path="/warehouse/notifications",
                    headers={"Host": ["localhost:1080"]},
                    body="new order from {$request.body#/customer}",
                )
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/orders" },
  "httpResponse": { "statusCode": 201 },
  "afterActions": [
    {
      "httpRequest": {
        "method": "POST",
        "path": "/warehouse/notifications",
        "headers": { "Host": ["localhost:1080"] },
        "body": "new order from {$request.body#/customer}"
      }
    }
  ]
}'
```

<!-- /tabs -->

Задайте и складу ожидание, чтобы он отвечал, а затем оформите заказ:

```bash status=201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/warehouse/notifications" },
  "httpResponse": { "statusCode": 202 }
}'
curl -i -X POST http://localhost:1080/orders -d '{"customer": "c-1001"}'
```

Заказ сразу получает `201`; уведомление уходит следом. Через мгновение склад его получает, причём клиент подставлен из
тела заказа:

```bash status=202
sleep 1
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/warehouse/notifications", "body": "new order from c-1001" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

Действие после ответа никогда не меняет и не задерживает ответ: что бы ни ответила цель вебхука и даже если до неё не
достучаться, у клиента ответ уже есть. Ответ цели отбрасывается, а сбой записывается в журнал. Несколько действий после
ответа выполняются независимо друг от друга.

## Значения из запроса в вебхуке

Поля вебхука могут содержать **выражения времени выполнения** (runtime expressions): перед отправкой сервер заменяет их
значениями запроса, который вебхук запустил:

| Выражение | Значение |
| --- | --- |
| `{$url}` | схема, `Host` и путь запроса, например `http://localhost:1080/orders` |
| `{$request.method}` | метод |
| `{$request.path.sku}` | параметр пути |
| `{$request.query.currency}` | параметр запроса |
| `{$request.header.X-Request-Id}` | заголовок |
| `{$request.body#/customer}` | поле JSON-тела по [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) |

Они разворачиваются в пути, значениях заголовков и теле вебхука. Отсутствующее значение становится пустым текстом. Путь,
который разворачивается в абсолютный URL, например `{$request.body#/callbackUrl}`, задаёт также хост и схему вебхука,
так что тестируемый код может сам указать, куда идёт его обратный вызов. Это выражения обратных вызовов OpenAPI
([OpenAPI](../../../guide/openapi.md)).

### Сборка вебхука из шаблона

Если нужно больше, чем подстановка значений, например JSON-тело, условие или сгенерированное значение, задайте вебхук
как `httpRequestTemplate`: [шаблон ответа](../../../guide/response-templates.md) Mustache или Velocity, результат которого — весь
запрос, включая заголовок `Host`. Шаблон видит запрос-инициатор как `request`, со всеми помощниками. Когда принимается
платёж, этот шаблон проводит его в журнале проводок:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "httpResponse": { "statusCode": 201 },
  "afterActions": [
    {
      "httpRequestTemplate": {
        "templateType": "VELOCITY",
        "template": "{ 'method': 'POST', 'path': '/ledger/entries', 'headers': { 'Host': [ 'localhost:1080' ] }, 'body': { 'amount': '$!esc.java($jsonPath.find(\"$.amount\"))', 'bookedAt': '$!now_iso_8601' } }"
      }
    }
  ]
}
EOF
```

Журнал проводок получает `{"amount": "19.99", "bookedAt": "..."}` для платежа `{"amount": "19.99"}`.

- Шаблон, который завершился ошибкой или выдал не запрос, записывается в журнал, и ничего не отправляется.
- К вебхуку из шаблона выражения времени выполнения не применяются; шаблон сам читает запрос. Он видит только запрос, а
  не ответ, который получил клиент. Собственные `delay`, `responseOverride` и `responseModifier` игнорируются:
  используйте `delay` действия.
- Шаблон `JAVASCRIPT` этот сервер не выполняет: он завершается ошибкой, и ничего не отправляется.

> [!WARNING]
> Результат шаблона разбирается как вебхук, поэтому значение запроса, вписанное в него без экранирования, может добавить
> поля, например `Host`, который отправит вебхук и все учётные данные из его заголовков на выбранный вызывающим сервер.
> В Velocity экранируйте значения внутри JSON-строк через `$esc.java(...)`, а в пути — через `$esc.url(...)`. `{{ }}` в
> Mustache экранирует HTML, что останавливает кавычку, но не замыкающую обратную косую черту: для значений из запроса
> предпочитайте Velocity. Никогда не собирайте хост, порт или URL из запроса, если не доверяете каждому вызывающему, и
> включайте `forwardProxyBlockPrivateNetworks` ([Конфигурация](configuration.md)) там, где адреса вебхуков могут
> приходить из запросов: он отклоняет частные адреса, loopback и link-local.

## Ожидание зависимости перед ответом

Действие до ответа, отправляющее вебхук, удерживает ответ, пока вебхук не получит ответ. При `"failurePolicy":
"FAIL_FAST"` вебхук, который не удалось отправить или на который нет ответа за `timeout`, заменяет ответ на
`502 Bad Gateway`. Здесь каждый запрос учётной записи сначала обращается к сервису проверки на мошенничество и сдаётся
через две секунды:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.AfterAction.beforeAction;

import org.mockserver.model.Delay;
import org.mockserver.model.FailurePolicy;

mockServer
    .when(request().withMethod("GET").withPath("/accounts/c-1001"))
    .withBeforeActions(
        beforeAction()
            .withHttpRequest(
                request()
                    .withMethod("GET")
                    .withPath("/fraud-check/c-1001")
                    .withHeader("Host", "localhost:1080")
            )
            .withTimeout(Delay.seconds(2))
            .withFailurePolicy(FailurePolicy.FAIL_FAST)
    )
    .respond(response().withBody("{\"customer\": \"c-1001\", \"status\": \"ACTIVE\"}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/accounts/c-1001' },
  httpResponse: { body: JSON.stringify({ customer: 'c-1001', status: 'ACTIVE' }) },
  beforeActions: [
    {
      httpRequest: { method: 'GET', path: '/fraud-check/c-1001', headers: { Host: ['localhost:1080'] } },
      timeout: { timeUnit: 'SECONDS', value: 2 },
      failurePolicy: 'FAIL_FAST',
    },
  ],
});
```

**Python**

```python
from mockserver import Delay

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="GET", path="/accounts/c-1001"),
        http_response=HttpResponse(body='{"customer": "c-1001", "status": "ACTIVE"}'),
        before_actions=[
            AfterAction(
                http_request=HttpRequest(
                    method="GET", path="/fraud-check/c-1001", headers={"Host": ["localhost:1080"]}
                ),
                timeout=Delay(time_unit="SECONDS", value=2),
                failure_policy="FAIL_FAST",
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/accounts/c-1001" },
  "httpResponse": { "body": "{\"customer\": \"c-1001\", \"status\": \"ACTIVE\"}" },
  "beforeActions": [
    {
      "httpRequest": {
        "method": "GET",
        "path": "/fraud-check/c-1001",
        "headers": { "Host": ["localhost:1080"] }
      },
      "timeout": { "timeUnit": "SECONDS", "value": 2 },
      "failurePolicy": "FAIL_FAST"
    }
  ]
}'
```

<!-- /tabs -->

На проверку на мошенничество отвечает сам сервер, поэтому запрос учётной записи успешен. Действие до ответа смотрит на
то, достучался ли вебхук до зависимости, а не на её статус: даже `404`, который получает проверка на мошенничество здесь,
где для неё нет ожидания, пропускает ответ.

```bash
curl -s http://localhost:1080/accounts/c-1001; echo
```

```text
{"customer": "c-1001", "status": "ACTIVE"}
```

Когда сервис проверки на мошенничество недоступен, клиент получает `502` и тело с причиной. Направьте проверку второй
учётной записи на порт, где никто не слушает:

```bash status=201,502
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/accounts/c-2002" },
  "httpResponse": { "body": "{\"customer\": \"c-2002\", \"status\": \"ACTIVE\"}" },
  "beforeActions": [
    {
      "httpRequest": { "method": "GET", "path": "/fraud-check/c-2002", "headers": { "Host": ["localhost:1"] } },
      "failurePolicy": "FAIL_FAST"
    }
  ]
}'
curl -i http://localhost:1080/accounts/c-2002
```

`502` несёт причину в теле:

```text
before-action failed: Unable to connect to socket localhost/127.0.0.1:1
```

Вебхук, не получивший ответа за свой `timeout`, сдаётся в этот момент, но в его причине назван `maxSocketTimeout`
сервера, а не истёкший `timeout`. При значении по умолчанию проверка на мошенничество, которая отвечает дольше двух
секунд выше, даёт:

```text
before-action failed: Response was not received from MockServer after 20000 milliseconds, to wait longer please use "mockserver.maxSocketTimeout" system property or ConfigurationProperties.maxSocketTimeout(long milliseconds)
```

Политика по умолчанию, `BEST_EFFORT`, записывает сбой в журнал и отвечает как обычно. Действие до ответа с
`"blocking": false` стартует перед ответом, и его не ждут, что делает его уведомлением, отправляемым раньше ответа.

## Несколько шагов по порядку

`steps` описывает весь конвейер одним упорядоченным списком вместо `beforeActions`, действия и `afterActions`. Ровно один
шаг — `responder`, его действие и есть ответ; шаги до него выполняются как действия до ответа, шаги после — как действия
после ответа. Возврат ниже сначала проводится в журнале проводок (клиент получает `502`, если журнал недоступен), затем
принимается, затем об этом сообщается складу:

```bash status=201,201,202
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/ledger/entries" },
  "httpResponse": { "statusCode": 201 }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/refunds" },
  "steps": [
    {
      "httpRequest": { "method": "POST", "path": "/ledger/entries", "headers": { "Host": ["localhost:1080"] } },
      "failurePolicy": "FAIL_FAST"
    },
    { "httpResponse": { "statusCode": 202, "body": "refund accepted" }, "responder": true },
    {
      "httpRequest": { "method": "POST", "path": "/warehouse/notifications", "headers": { "Host": ["localhost:1080"] } }
    }
  ]
}'
curl -i -X POST http://localhost:1080/refunds -d '{"order": "1001"}'
```

Сервер отклоняет список шагов, который не может выполнить, отвечая `400` с причиной, например `invalid expectation steps:
steps must contain exactly one step with responder=true, but none found`. Правила:

- ровно один шаг имеет `"responder": true`, и у каждого шага ровно одна цель;
- вебхук (`httpRequest`) не может быть responder;
- `httpError` должен быть единственным шагом;
- `steps` нельзя сочетать с `beforeActions` и с действием-ответом на верхнем уровне ожидания; `afterActions` можно, и они
  выполняются после всего списка.

В клиенте Java задайте список через `withSteps(ExpectationStep...)` и отправьте его `upsert()`, а не `respond()`, который
добавил бы действие верхнего уровня; в Python — `with_steps([...])`.

## Справочник

### Действие

`beforeActions` и `afterActions` принимают по одному действию или списку. У действия одна цель и, по желанию, `delay`
перед запуском.

| Цель | Что делает |
| --- | --- |
| `httpRequest` | отправляет вебхук, разворачивая выражения времени выполнения |
| `httpRequestTemplate` | отправляет вебхук, который строит шаблон Mustache или Velocity |
| `httpClassCallback` | вызывает класс, который экспортирует плагин обратных вызовов ([Обратные вызовы](callbacks.md)) |
| `httpObjectCallback` | вызывает клиента, подключённого по WebSocket |

Действие до ответа принимает также:

| Поле | По умолчанию | Значение |
| --- | --- | --- |
| `blocking` | `true` | ждёт ли ответ вебхук |
| `timeout` | `maxSocketTimeout` сервера | сколько может длиться блокирующий вебхук, в виде `{"timeUnit": "SECONDS", "value": 2}` |
| `failurePolicy` | `BEST_EFFORT` | `FAIL_FAST` отвечает `502`, когда вебхук не удался; `BEST_EFFORT` записывает это в журнал и отвечает как обычно |

Блокирует только вебхук: обратный вызов в действии до ответа всегда выполняется, не задерживая ответ, даже если помечен
блокирующим. Вебхук считается неудавшимся, если его не удалось отправить, соединение оборвалось или ответа не пришло
вовремя; любой пришедший статус — это ответ. `FAIL_FAST`-вебхук, отклонённый из-за того, что его адрес назначения
частный (при включённом `forwardProxyBlockPrivateNetworks`), тоже считается неудавшимся.

### Шаг

У шага одна цель и поля `responder`, `delay`, `blocking`, `timeout` и `failurePolicy` (последние три — для шагов до
responder).

| Цель | Responder? |
| --- | --- |
| `httpResponse` | да |
| `httpForward`, `httpOverrideForwardedRequest` | да; как побочный шаг ответ пересылаемого запроса отбрасывается |
| `httpClassCallback`, `httpObjectCallback` | да |
| `httpError` | да, как единственный шаг |
| `httpRequest` | нет; единственная цель, которая может блокировать |

### Порядок событий

1. Действия до ответа (или шаги до responder) по порядку. Неудавшийся `FAIL_FAST`-вебхук отвечает `502`, и действие не
   выполняется.
2. Действие, которое записывает ответ.
3. Действия после ответа (или шаги после responder), когда ответ записан. После `502` из шага 1 действия после ответа
   всё равно выполняются; шаги после responder — нет.

## Что дальше

| Чтобы | Читайте |
| --- | --- |
| построить вебхук или ответ из запроса | [Шаблоны ответов](../../../guide/response-templates.md) |
| проверить, что вебхуки дошли до цели | [Верификация](../../../guide/verification.md) |
| отвечать на обратные вызовы из спецификаций OpenAPI | [OpenAPI](../../../guide/openapi.md) |
| переслать запрос настоящему сервису вместо ответа | [Создание ожиданий](../../../guide/creating-expectations.md) |
