# Сценарии с состоянием

<!-- languages:begin -->
[English](../../../guide/stateful-scenarios.md) · **Русский** · [中文](../../zh/guide/stateful-scenarios.md) · [Español](../../es/guide/stateful-scenarios.md)
<!-- languages:end -->
<!-- translation of docs/guide/stateful-scenarios.md: cc61d7b39eae -->

Некоторые сервисы отвечают на один и тот же запрос по-разному с течением времени: заказ в ожидании, пока его не
оплатят; платёжный провайдер дважды отказывает, а потом срабатывает; задача завершается через несколько секунд после
запуска. Эта страница показывает, как заставить mock-server делать то же, чтобы проверять код, который опрашивает,
повторяет запросы или проходит многошаговый процесс.

Инструментов два, и они сочетаются:

- **сценарий** — именованное состояние, которое ожидания читают и меняют: ожидание может применяться только в одном
  состоянии и переводить сценарий в другое, когда отвечает;
- ожидание с **несколькими ответами** отвечает на каждый подходящий запрос следующим из них, без всякого сценария.

В примерах прослеживается один заказ, `1001`, в сервисе заказов магазина. Он в ожидании, пока тестируемый код не оплатит
его, затем оплачен, затем отправлен:

```mermaid
stateDiagram-v2
    accTitle: Состояния сценария Order1001
    accDescr: Сценарий начинается в Started, переходит в Paid, когда отправлен платёж, и в Shipped, когда срабатывает таймер или сдвигает его тест.
    [*] --> Started
    Started --> Paid: POST /orders/1001/payment
    Paid --> Shipped: таймер или тест
```

## Ответить по-разному после запроса

Дайте ожиданиям одного процесса одинаковое `scenarioName`. `scenarioState` говорит, в каком состоянии ожидание
применяется; `newScenarioState` — в какое состояние сценарий переходит, когда ожидание отвечает. Каждый сценарий
начинается в состоянии `Started`.

Эти три ожидания заставляют `GET /orders/1001` отвечать `PENDING`, пока тестируемый код не отправит платёж, и `PAID`
после него:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/orders/1001"))
    .withScenarioName("Order1001")
    .withScenarioState("Started")
    .respond(response().withBody("{\"id\": \"1001\", \"status\": \"PENDING\"}"));

mockServer
    .when(request().withMethod("POST").withPath("/orders/1001/payment"))
    .withScenarioName("Order1001")
    .withScenarioState("Started")
    .withNewScenarioState("Paid")
    .respond(response().withStatusCode(202));

mockServer
    .when(request().withMethod("GET").withPath("/orders/1001"))
    .withScenarioName("Order1001")
    .withScenarioState("Paid")
    .respond(response().withBody("{\"id\": \"1001\", \"status\": \"PAID\"}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse([
  {
    httpRequest: { method: 'GET', path: '/orders/1001' },
    httpResponse: { body: JSON.stringify({ id: '1001', status: 'PENDING' }) },
    scenarioName: 'Order1001',
    scenarioState: 'Started',
  },
  {
    httpRequest: { method: 'POST', path: '/orders/1001/payment' },
    httpResponse: { statusCode: 202 },
    scenarioName: 'Order1001',
    scenarioState: 'Started',
    newScenarioState: 'Paid',
  },
  {
    httpRequest: { method: 'GET', path: '/orders/1001' },
    httpResponse: { body: JSON.stringify({ id: '1001', status: 'PAID' }) },
    scenarioName: 'Order1001',
    scenarioState: 'Paid',
  },
]);
```

**Python**

```python
from mockserver import MockServerClient, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="GET", path="/orders/1001"),
        http_response=HttpResponse(body='{"id": "1001", "status": "PENDING"}'),
        scenario_name="Order1001",
        scenario_state="Started",
    ),
    Expectation(
        http_request=HttpRequest(method="POST", path="/orders/1001/payment"),
        http_response=HttpResponse(status_code=202),
        scenario_name="Order1001",
        scenario_state="Started",
        new_scenario_state="Paid",
    ),
    Expectation(
        http_request=HttpRequest(method="GET", path="/orders/1001"),
        http_response=HttpResponse(body='{"id": "1001", "status": "PAID"}'),
        scenario_name="Order1001",
        scenario_state="Paid",
    ),
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "GET", "path": "/orders/1001" },
    "httpResponse": { "body": "{\"id\": \"1001\", \"status\": \"PENDING\"}" },
    "scenarioName": "Order1001",
    "scenarioState": "Started"
  },
  {
    "httpRequest": { "method": "POST", "path": "/orders/1001/payment" },
    "httpResponse": { "statusCode": 202 },
    "scenarioName": "Order1001",
    "scenarioState": "Started",
    "newScenarioState": "Paid"
  },
  {
    "httpRequest": { "method": "GET", "path": "/orders/1001" },
    "httpResponse": { "body": "{\"id\": \"1001\", \"status\": \"PAID\"}" },
    "scenarioName": "Order1001",
    "scenarioState": "Paid"
  }
]'
```

<!-- /tabs -->

Опросите заказ, оплатите его (сервер отвечает `202`) и опросите снова:

```bash
curl -s http://localhost:1080/orders/1001; echo
curl -s -o /dev/null -X POST http://localhost:1080/orders/1001/payment
curl -s http://localhost:1080/orders/1001; echo
```

```text
{"id": "1001", "status": "PENDING"}
{"id": "1001", "status": "PAID"}
```

Ожидание платежа применяется только в `Started`, поэтому второй платёж не находит ожидания и получает `404`, так же как
повторная оплата провалилась бы на настоящем сервисе:

```bash status=404
curl -i -X POST http://localhost:1080/orders/1001/payment
```

В любой момент спросите у сервера, в каком состоянии сценарий:

```bash
curl -s http://localhost:1080/mockserver/scenario/Order1001
```

```text
{
  "scenarioName" : "Order1001",
  "currentState" : "Paid"
}
```

## Отвечать на каждый вызов следующим ответом

Ожидание с `httpResponses`, списком, вместо `httpResponse` отвечает на первый подходящий запрос первым ответом, на второй
— вторым и так далее. Сценарий для этого не нужен. Платёжный провайдер ниже дважды отказывает с `503`, а затем принимает
платёж — именно это нужно для проверки цикла повторных попыток:

<!-- tabs -->

**Java**

```java
import java.util.List;

import org.mockserver.mock.ResponseMode;

mockServer
    .when(request().withMethod("POST").withPath("/payments"))
    .withResponseMode(ResponseMode.SWITCH)
    .withSwitchAfter(2)
    .respond(List.of(
        response().withStatusCode(503),
        response().withStatusCode(201).withBody("{\"paymentId\": \"p-77\"}")
    ));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { method: 'POST', path: '/payments' },
  httpResponses: [
    { statusCode: 503 },
    { statusCode: 201, body: JSON.stringify({ paymentId: 'p-77' }) },
  ],
  responseMode: 'SWITCH',
  switchAfter: 2,
});
```

**Python**

```python
from mockserver import ResponseMode

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/payments"),
        http_responses=[
            HttpResponse(status_code=503),
            HttpResponse(status_code=201, body='{"paymentId": "p-77"}'),
        ],
        response_mode=ResponseMode.SWITCH,
        switch_after=2,
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "httpResponses": [
    { "statusCode": 503 },
    { "statusCode": 201, "body": "{\"paymentId\": \"p-77\"}" }
  ],
  "responseMode": "SWITCH",
  "switchAfter": 2
}'
```

<!-- /tabs -->

Первые два платежа не проходят, а каждый следующий успешен:

```bash status=503,503,201,201
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
```

`responseMode` определяет, какой ответ получает запрос:

| `responseMode` | Запрос *n* получает | Для чего |
| --- | --- | --- |
| `SEQUENTIAL` (по умолчанию) | ответы по порядку, затем снова первый: при трёх запросы 1, 4, 7 получают первый | значение, которое чередуется, страница, которая повторяется |
| `SWITCH` | каждый ответ на `switchAfter` запросов (по умолчанию `1`), затем следующий; последний — с этого момента всегда | сбои перед успехом, сервис, который деградирует |
| `RANDOM` | любой ответ, каждый с равной вероятностью | шум в долгом тесте |
| `WEIGHTED` | любой ответ, пропорционально его значению в `responseWeights` | доля сбоев, например один запрос из пяти |

При `SWITCH` и трёх ответах `"switchAfter": 2` отдаёт первый ответ запросам 1 и 2, второй — запросам 3 и 4, а третий —
каждому запросу после этого. Без `responseMode` те же два ответа чередовались бы: `503`, `201`, `503`, `201`.

Чтобы задать долю сбоев, назначьте ответам веса. Веса относительны: `[4, 1]` и `[80, 20]` оба дают сбой примерно в одном
запросе из пяти. Отсутствующий вес или вес меньше `1` считается равным `1`.

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/exchange-rates/EUR" },
  "httpResponses": [
    { "statusCode": 200, "body": "{\"currency\": \"EUR\", \"rate\": 1.08}" },
    { "statusCode": 504 }
  ],
  "responseMode": "WEIGHTED",
  "responseWeights": [4, 1]
}
```

Каждый запрос, на который отвечает список, расходует одно из `times` ожидания, какой бы ответ он ни получил: ожидание с
`"times": { "remainingTimes": 3 }` отвечает всего на три запроса, а не на три прохода по списку.

### Запросить один ответ из списка

Запрос с заголовком `x-mockserver-response-index` получает ответ с этим индексом из списка, считая с `0`, независимо от
режима. Тест может напрямую проверить обработку сбоя:

```bash status=504
curl -i -H 'x-mockserver-response-index: 1' http://localhost:1080/exchange-rates/EUR
```

Такой запрос не продвигает список: следующий запрос без заголовка получает тот ответ, который получил бы и так.
Отрицательный индекс, индекс за концом списка или не число игнорируется, и запрос обрабатывается как любой другой.
Ожидание с единственным `httpResponse` заголовок игнорирует.

## Перенести значение в последующий ответ

Процесс часто передаёт значение от одного вызова к другому: тестируемый код создаёт корзину с идентификатором клиента, а
позже читает корзину обратно, ожидая тот же идентификатор. Правило `capture` в первом ожидании копирует значение из
подошедшего запроса; шаблон ответа в более позднем ожидании читает его через `scenario.get`.

Корзина создаётся запросом `POST /carts`; правило забирает идентификатор клиента из тела JSON под именем `customer`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.CaptureRule.capture;
import static org.mockserver.model.HttpTemplate.template;

import org.mockserver.model.CaptureRule;
import org.mockserver.model.HttpTemplate;

mockServer
    .when(request().withMethod("POST").withPath("/carts"))
    .withCapture(capture(CaptureRule.Source.jsonPath, "$.customer", "customer"))
    .respond(response().withStatusCode(201));

mockServer
    .when(request().withMethod("GET").withPath("/carts/current"))
    .respond(template(
        HttpTemplate.TemplateType.VELOCITY,
        "{ \"statusCode\": 200, \"body\": { \"customer\": \"$!scenario.get('customer')\", \"items\": [] } }"
    ));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse([
  {
    httpRequest: { method: 'POST', path: '/carts' },
    capture: [{ source: 'jsonPath', expression: '$.customer', into: 'customer' }],
    httpResponse: { statusCode: 201 },
  },
  {
    httpRequest: { method: 'GET', path: '/carts/current' },
    httpResponseTemplate: {
      templateType: 'VELOCITY',
      template: '{ "statusCode": 200, "body": { "customer": "$!scenario.get(\'customer\')", "items": [] } }',
    },
  },
]);
```

**Python**

```python
from mockserver import CaptureRule, CaptureSource, HttpTemplate

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/carts"),
        capture=[CaptureRule(source=CaptureSource.JSON_PATH, expression="$.customer", into="customer")],
        http_response=HttpResponse(status_code=201),
    ),
    Expectation(
        http_request=HttpRequest(method="GET", path="/carts/current"),
        http_response_template=HttpTemplate(
            template_type="VELOCITY",
            template='{ "statusCode": 200, "body": { "customer": "$!scenario.get(\'customer\')", "items": [] } }',
        ),
    ),
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/carts" },
    "capture": [ { "source": "jsonPath", "expression": "$.customer", "into": "customer" } ],
    "httpResponse": { "statusCode": 201 }
  },
  {
    "httpRequest": { "method": "GET", "path": "/carts/current" },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{ \"statusCode\": 200, \"body\": { \"customer\": \"$!scenario.get('\''customer'\'')\", \"items\": [] } }"
    }
  }
]'
```

<!-- /tabs -->

Создайте корзину для клиента `c-1001`, затем прочитайте её обратно:

```bash
curl -s -o /dev/null -X POST http://localhost:1080/carts -d '{"customer": "c-1001"}'
curl -s http://localhost:1080/carts/current
```

```text
{
  "customer" : "c-1001",
  "items" : [ ]
}
```

Правило захвата называет, откуда берётся значение (`source`), как найти его там (`expression`) и имя, под которым его
хранить (`into`). Источники — `jsonPath` и `xpath` по телу, а также `header`, `queryStringParameter`, `cookie` и
`pathParameter`, у которых выражение — это имя читаемого элемента. Правило, которое ничего не находит, или пустое
значение ничего не меняют.

Захваченное значение хранится как состояние сценария с именем из `into`, поэтому `GET /mockserver/scenario/customer`
отвечает `c-1001` в качестве `currentState`, а сброс его забывает. Шаблоны читают его так:

| Шаблон | Чтение | Запись |
| --- | --- | --- |
| Velocity | `$!scenario.get('customer')` | `$scenario.set('Order1001', 'Paid')` |
| Mustache | `{{#scenario.get}}customer{{/scenario.get}}` | — |

`scenario.get` даёт `Started` для имени, которое никто не задавал. В Velocity есть ещё `scenario.matches('Order1001', 'Paid')`, которое равно `true`, когда сценарий в этом состоянии, и `scenario.set`,
который переводит сценарий изнутри шаблона. Шаблон JavaScript этот сервер не выполняет (запрос получает `500`): читайте захваченные значения через Velocity
или Mustache. Движки шаблонов описаны в [Шаблонах ответов](response-templates.md).

## Переведите сценарий из своего теста

Тест может поставить сценарий в любое состояние без запроса от тестируемого кода: чтобы начать процесс с середины или
заставить зависимость дать сбой в выбранный тестом момент. Переведите заказ `1001` в `Shipped` (ожидания из первого
примера ничего не знают об этом состоянии, поэтому `GET /orders/1001` теперь не находит ни одного):

<!-- tabs -->

**Java**

```java
mockServer.scenario("Order1001").trigger("Shipped");
```

**JavaScript**

```javascript
await mockServer.scenario('Order1001').trigger('Shipped');
```

**Python**

```python
mock_server.scenario("Order1001").trigger("Shipped")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/Order1001/trigger -d '{ "newState": "Shipped" }'
```

<!-- /tabs -->

Сервер отвечает новым состоянием сценария:

```text
{
  "scenarioName" : "Order1001",
  "currentState" : "Shipped"
}
```

### Перевести позже, по таймеру

Установка состояния может также запланировать следующее: сценарий входит в `state` сейчас и переходит в `nextState` через
`transitionAfterMs` миллисекунд. Так моделируется работа, которая завершается сама, например отправка со склада вскоре
после оплаты заказа:

<!-- tabs -->

**Java**

```java
mockServer.scenario("Order1001").set("Paid", 500L, "Shipped");
```

**JavaScript**

```javascript
await mockServer.scenario('Order1001').set('Paid', { transitionAfterMs: 500, nextState: 'Shipped' });
```

**Python**

```python
mock_server.scenario("Order1001").set("Paid", transition_after_ms=500, next_state="Shipped")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/Order1001 \
  -d '{ "state": "Paid", "transitionAfterMs": 500, "nextState": "Shipped" }'
```

<!-- /tabs -->

Заказ оплачен сейчас и отправлен через полсекунды:

```bash
curl -s http://localhost:1080/orders/1001; echo
sleep 1
curl -s http://localhost:1080/mockserver/scenario/Order1001
```

```text
{"id": "1001", "status": "PAID"}
{
  "scenarioName" : "Order1001",
  "currentState" : "Shipped"
}
```

Таймер переводит сценарий, только если по истечении задержки он всё ещё в `state`: если запрос или тест тем временем
перевёл его в другое состояние, таймер ничего не делает. У сценария не более одного таймера; повторная установка заменяет
таймер, а сброс отменяет все таймеры.

## Пусть один запрос переводит другой процесс

Ожидание может перевести не только свой сценарий. Записи в его `crossProtocolScenarios` называют событие, сценарий и
состояние: когда событие происходит, сценарий переходит в это состояние. Так связываются два процесса, которыми тестируемый
код управляет раздельно, например склад, который отправляет заказ `1001`, получив накладную:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/warehouse/dispatch-notes" },
  "httpResponse": { "statusCode": 202 },
  "crossProtocolScenarios": [
    {
      "trigger": "HTTP_REQUEST",
      "matchPattern": "/warehouse/dispatch-notes",
      "scenarioName": "Order1001",
      "targetState": "Shipped"
    }
  ]
}
```

| `trigger` | Событие | `matchPattern` ищется в |
| --- | --- | --- |
| `HTTP_REQUEST` | запрос, на который отвечает это ожидание | пути запроса |
| `WEBSOCKET_CONNECT` | соединение WebSocket, которое принимает сервер, на имитируемом или перенаправляемом WebSocket | пути соединения |
| `DNS_QUERY`, `GRPC_REQUEST` | принимаются и сохраняются, но никогда не возникают (порождаются только два события выше): сценарий не переходит | — |

Сценарий переходит, когда идентификатор события содержит `matchPattern`, а при отсутствии шаблона — на каждое такое
событие. Одно событие переводит каждый сценарий, зарегистрированный на него, из любого ожидания. Регистрация сохраняется
до сброса сервера, даже если её ожидание очищено. В Java `withCrossProtocolScenario(...)` добавляет одну запись, а
`CrossProtocolScenario.onHttpPath("/warehouse", "Order1001", "Shipped")` её строит.

## Разделите сессии

У сценария одно состояние на весь сервер. Когда несколько клиентов одновременно проходят один процесс, например параллельные
диалоги с имитируемой LLM, каждому нужно своё: [Имитация ответов LLM](llm-response-mocking.md) привязывает сценарий
диалога к заголовку, параметру запроса или cookie, так что каждая сессия проходит состояния сама по себе. Список сценариев
показывает такое состояние как `name[value]`.

## Как это работает

- **Состояние.** Сценарий — это имя и состояние. Имя, которое никто не задавал, находится в `Started`; список сценариев,
  `GET /mockserver/scenario`, показывает только те имена, которые что-то задавало.
- **Сопоставление.** Ожидание с `scenarioName` и `scenarioState` подходит запросу только пока сценарий в этом состоянии;
  без `scenarioState` сценарий его не ограничивает. Среди подходящих ожиданий сервер выбирает как всегда: наибольший
  `priority`, затем самое старое ([Начало работы](getting-started.md)).
- **Переход.** После ответа ожидания сценарий переходит в его `newScenarioState`. При `scenarioState` переход происходит,
  только если сценарий всё ещё в этом состоянии, так что два одновременных запроса не могут оба его перевести; без
  `scenarioState` сценарий переходит из любого состояния.
- **Сброс.** Сброс забывает все состояния сценариев, захваченные значения, таймеры и межпротокольные регистрации. Очистка
  части ожиданий оставляет состояния как есть.

## Справочник

### Поля ожидания

| Поле | Тип | По умолчанию | Значение |
| --- | --- | --- | --- |
| `scenarioName` | строка | нет | сценарий, который ожидание читает и переводит |
| `scenarioState` | строка | нет (любое состояние) | состояние, в котором ожидание применяется |
| `newScenarioState` | строка | нет (без перехода) | состояние, в которое сценарий переходит после ответа ожидания |
| `httpResponses` | список ответов, не меньше одного | нет | ответы на выбор, вместо `httpResponse` |
| `responseMode` | `SEQUENTIAL`, `RANDOM`, `WEIGHTED` или `SWITCH` (верхний регистр) | `SEQUENTIAL` | как выбирается ответ из `httpResponses` |
| `switchAfter` | целое число | `1` | при `SWITCH` — на сколько запросов отвечает каждый ответ |
| `responseWeights` | список целых чисел, по одному на ответ | по `1` | при `WEIGHTED` — относительный вес каждого ответа |
| `capture` | список правил захвата (или одно) | нет | значения, которые копируются из подошедшего запроса |
| `crossProtocolScenarios` | список записей | нет | сценарии, которые переводятся при событии |

Правило захвата содержит `source` (`jsonPath`, `xpath`, `header`, `queryStringParameter`, `cookie`, `pathParameter`),
`expression` и `into`. Имя заголовка сопоставляется без учёта регистра; остальные имена — точно. Межпротокольная запись
содержит `trigger`, `scenarioName`, `targetState` и, по желанию, `matchPattern`.

### Control plane

| Запрос | Тело | Ответ |
| --- | --- | --- |
| `GET /mockserver/scenario` | нет | `{"scenarios": [{"scenarioName", "currentState"}, ...]}` |
| `GET /mockserver/scenario/{name}` | нет | `{"scenarioName", "currentState"}` |
| `PUT /mockserver/scenario/{name}` | `{"state"}`, по желанию с `"transitionAfterMs"` и `"nextState"` | новое состояние и таймер, если он был задан |
| `PUT /mockserver/scenario/{name}/trigger` | `{"newState"}` | новое состояние |

`PUT` без обязательного поля отвечает `400` с `{"error": "'state' field is required"}` (или `'newState'`). Таймер
задаётся, только если указаны и `transitionAfterMs` больше `0`, и `nextState`.

| Клиент | Список | Чтение | Установка | Триггер |
| --- | --- | --- | --- | --- |
| Java | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, afterMs, next])` | `scenario(name).trigger(state)` |
| JavaScript | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, {transitionAfterMs, nextState}])` | `scenario(name).trigger(state)` |
| Python | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, transition_after_ms, next_state])` | `scenario(name).trigger(state)` |

[Дашборд](dashboard.md) показывает каждый сценарий, состояния, которые он проходил, и привязанные к нему ожидания, и
может его переводить.

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| построить ответ из запроса или из захваченных значений | [Шаблоны ответов](response-templates.md) |
| проверить, что тестируемый код отправил каждый шаг процесса по порядку | [Проверка запросов](verification.md) |
| написать сценарий многоходового диалога с имитируемой LLM | [Имитация ответов LLM](llm-response-mocking.md) |
| вместо этого ронять долю запросов на сетевом уровне | [Хаос-тестирование](chaos-testing.md) |
