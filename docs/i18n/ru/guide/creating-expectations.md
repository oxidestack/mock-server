# Создание ожиданий

<!-- languages:begin -->
[English](../../../guide/creating-expectations.md) · **Русский** · [中文](../../zh/guide/creating-expectations.md) · [Español](../../es/guide/creating-expectations.md)
<!-- languages:end -->
<!-- translation of docs/guide/creating-expectations.md: 1175383a18f1 -->

Ожидание — это одно правило, которому следует сервер: когда приходит такой-то запрос, сделать то-то. Эта страница показывает,
как создавать, ограничивать, упорядочивать, помечать и заменять ожидания; страницы, на которые она ссылается, подробно
описывают все матчеры запросов и все действия. Если вы ещё не запускали сервер, сначала прочитайте
[Начало работы](../../../guide/getting-started.md).

```mermaid
flowchart TD
    accTitle: Из чего состоит ожидание
    accDescr: Ожидание содержит матчер запроса, действие и настройки, определяющие, когда оно активно и в каком порядке проверяется.
    E[Ожидание] --> M[Матчер запроса: какие запросы]
    E --> A[Действие: что с ними делать]
    E --> L[times и timeToLive: как долго оно остаётся активным]
    E --> P[priority и percentage: когда оно выигрывает]
    E --> I[id, namespace, metadata: как найти его снова]
```

Примеры на этой странице имитируют сервис склада из [Начала работы](../../../guide/getting-started.md): тестируемый код спрашивает
запросом `GET /inventory/42`, сколько единиц товара 42 есть в наличии.

## Создание ожидания

Отправьте ожидание из кода теста или как JSON на `PUT /mockserver/expectation` (вкладка **REST API**). Это ожидание
отвечает на каждый `GET /inventory/42` уровнем запаса:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(response().withStatusCode(200).withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ method: 'GET', path: '/inventory/42' })
  .respond({ statusCode: 200, body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

Сервер отвечает `201 Created` и возвращает сохранённые ожидания в виде JSON-массива, каждое с выданным ему `id` и
подставленными значениями по умолчанию. Чтобы создать сразу несколько, отправьте в одном запросе JSON-массив ожиданий.
Ожидание без действия отклоняется ответом `400 Bad Request` с сообщением, перечисляющим недостающее.

JSON одинаков, каким бы клиентом он ни отправлялся, поэтому любой пример на этих страницах можно отправить через `curl`;
[Справочник API](api.md) описывает точку входа, а [Клиенты](../../../guide/clients.md) подсказывают, где взять клиент для вашего языка.
Клиенты без типизированного сеттера для поля принимают ожидание как JSON: `mockAnyResponse({...})` в JavaScript,
`upsert(Expectation.from_dict({...}))` в Python.

## Выбор запросов, к которым оно применяется

Часть `httpRequest` — это **матчер запроса**. Должно совпасть каждое заданное вами поле; пропущенное поле совпадает с
чем угодно, так что `{}` совпадает с любым запросом. Матчер запроса может проверять:

| Что сопоставляется | См. |
| --- | --- |
| метод, путь, параметры пути, параметры запроса, заголовки, cookie | [Матчеры запросов](../../../guide/request-matchers.md) |
| протокол, TLS, адрес клиента, утверждения JWT | [Матчеры запросов](../../../guide/request-matchers.md) |
| тело: текст, JSON, XML, схема, форма, загрузка файла, GraphQL | [Сопоставление тела запроса](body-matchers.md) |
| один из нескольких матчеров или if/then/else | [Матчеры запросов](../../../guide/request-matchers.md) |
| операция спецификации OpenAPI | [Матчеры запросов](../../../guide/request-matchers.md) |

Один и тот же JSON матчера запроса выбирает запросы везде, где сервер его принимает: в ожидании, в
[проверке](../../../guide/verification.md), при [получении записанных запросов](../../../guide/debugging.md) и при [очистке](clearing-and-resetting.md).

## Выбор действия

Остальная часть ожидания — его **действие**, ровно одно из этих полей:

| Действие | Поле | Страница |
| --- | --- | --- |
| Ответить описанным вами ответом | `httpResponse` | [Ответы](../../../guide/response-actions.md) |
| Ответить ответом, который шаблон строит из запроса | `httpResponseTemplate` | [Шаблоны ответов](../../../guide/response-templates.md) |
| Передать запрос настоящему сервису | `httpForward`, `httpOverrideForwardedRequest`, `httpForwardTemplate` | [Перенаправление запросов](../../../guide/forward-actions.md) |
| Перенаправить и ответить запасным ответом, если сервис не справился | `httpForwardWithFallback` | [Перенаправление запросов](../../../guide/forward-actions.md) |
| Позволить решить коду теста или плагину | `httpResponseObjectCallback`, `httpResponseClassCallback` и их формы для перенаправления | [Обратные вызовы](callbacks.md) |
| Оборвать соединение или отправить байты, не являющиеся HTTP | `httpError` | [Ошибки и обрывы соединения](../../../guide/error-actions.md) |
| Ответить так, как ответил бы провайдер LLM | `httpLlmResponse` | [Ответы](../../../guide/response-actions.md) |
| Принять WebSocket и обмениваться сообщениями | `httpWebSocketResponse` | [Ответы](../../../guide/response-actions.md) |
| Отвечать по очереди из списка ответов | `httpResponses` | [Сценарии с состоянием](../../../guide/stateful-scenarios.md) |

## Ограничение частоты и срока ответов

По умолчанию ожидание отвечает на каждый подходящий запрос, пока работает сервер. `times` ограничивает число запросов, на
которые оно отвечает; `timeToLive` ограничивает время, в течение которого оно остаётся активным, считая с момента его
создания. Когда что-то одно исчерпано, ожидание перестаёт совпадать, и отвечает следующее в [порядке
сопоставления](#порядок-сопоставления) либо `404`, если следующего нет.

Это ожидание отвечает на первые два запроса о товаре 42 в течение ближайшей минуты:

<!-- tabs -->

**Java**

```java
import java.util.concurrent.TimeUnit;
import org.mockserver.matchers.TimeToLive;
import org.mockserver.matchers.Times;

mockServer
    .when(
        request().withPath("/inventory/42"),
        Times.exactly(2),
        TimeToLive.exactly(TimeUnit.SECONDS, 60L)
    )
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withTimes(2)
  .withTimeToLive({ timeUnit: 'SECONDS', timeToLive: 60, unlimited: false })
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import Times, TimeToLive

mock_server.when(
    HttpRequest(path="/inventory/42"),
    times=Times.exactly(2),
    time_to_live=TimeToLive.exactly(60, "SECONDS"),
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=200,201
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "times": { "remainingTimes": 2 },
  "timeToLive": { "timeUnit": "SECONDS", "timeToLive": 60 }
}'
```

<!-- /tabs -->

Для третьего запроса активного ожидания нет:

```bash status=200,200,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

## Порядок сопоставления

Когда запросу соответствует несколько активных ожиданий, сервер берёт то, у которого наибольший `priority`; при равных
приоритетах — созданное первым. Отвечает только оно, и только оно засчитывает использование в свой `times`.

```mermaid
flowchart TD
    accTitle: Как сервер выбирает ожидание, которое отвечает на запрос
    R[Приходит запрос] --> C[Взять активные ожидания его пространства имён и глобальные]
    C --> O[Упорядочить: сначала наибольший priority, затем самые старые]
    O --> N{Следующее ожидание совпадает с запросом?}
    N -->|нет| N2{Остались ещё?}
    N2 -->|да| N
    N2 -->|нет| X[404 Not Found или проксировать запрос]
    N -->|да| PC{Позволяет ли его percentage ответить в этот раз?}
    PC -->|нет| N2
    PC -->|да| A[Выполнить его действие и засчитать одно использование]
```

Два ожидания с одним и тем же матчером, первое отвечает три раза, второе два, ответят на пять запросов в таком порядке:
первое, первое, первое, второе, второе.

### Ответ по умолчанию

Отрицательный приоритет ставит ожидание позади всех остальных. С матчером, которому соответствует всё, оно отвечает на
всё, на что не отвечает больше ничто, здесь `503` вместо `404`:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {},
  "httpResponse": { "statusCode": 503, "body": "inventory is down" },
  "priority": -10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

Товар 42 получает уровень запаса; любой другой запрос получает ответ по умолчанию:

```bash status=200,503
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/7
```

### Отвечать только на часть запросов: `percentage`

`percentage` (от `0` до `100`) заставляет ожидание отвечать только на эту долю подходящих запросов, выбираемых случайно
для каждого запроса. Запросы, которые оно пропускает, достаются следующему ожиданию в порядке сопоставления. Опустите его
или задайте `100`, чтобы отвечать на каждый запрос; `0` не отвечает никогда. Используйте это для зависимости, которая
иногда отказывает: с приведёнными ниже ожиданиями примерно один запрос из пяти о товаре 42 получает `503`, а остальные
получают уровень запаса.

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withPercentage(20)
    .withPriority(10)
    .respond(response().withStatusCode(503));

mockServer
    .when(request().withPath("/inventory/42"))
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { statusCode: 503 },
  percentage: 20,
  priority: 10,
});
await mockServer
  .when({ path: '/inventory/42' })
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import Expectation

mock_server.upsert(Expectation(
    http_request=HttpRequest(path="/inventory/42"),
    http_response=HttpResponse(status_code=503),
    percentage=20,
    priority=10,
))
mock_server.when(HttpRequest(path="/inventory/42")).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "statusCode": 503 },
  "percentage": 20,
  "priority": 10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

Отказ, который должен произойти заданное число раз и затем прекратиться, — это ограничение `times` (как в
[Начале работы](../../../guide/getting-started.md)) или ответ, который
[восстанавливается после нескольких отказов](../../../guide/response-actions.md). Отказы, внедряемые во весь сервис, описаны в
[Хаос-тестировании](chaos-testing.md).

## Изменение ожидания: обновление по id

Ожидание, созданное с `id`, который уже есть у активного ожидания, заменяет это ожидание, оставаясь на его месте в порядке
сопоставления; ожидание, созданное без `id`, получает новый случайный UUID. Задавайте ожиданиям собственные id, когда
тесту нужно изменить одно из них, например когда товар 42 распродан:

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withId("stock-42")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

// позже в тесте: тот же id заменяет его
mockServer
    .when(request().withPath("/inventory/42"))
    .withId("stock-42")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 0}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withId('stock-42')
  .respond({ body: '{"sku": "42", "inStock": 3}' });

// позже в тесте: тот же id заменяет его
await mockServer
  .when({ path: '/inventory/42' })
  .withId('stock-42')
  .respond({ body: '{"sku": "42", "inStock": 0}' });
```

**Python**

```python
mock_server.when(HttpRequest(path="/inventory/42")).with_id("stock-42").respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)

# позже в тесте: тот же id заменяет его
mock_server.when(HttpRequest(path="/inventory/42")).with_id("stock-42").respond(
    HttpResponse(body='{"sku": "42", "inStock": 0}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 0}" }
}'
```

<!-- /tabs -->

Теперь на сервере одно ожидание, и товара 42 нет в наличии:

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku": "42", "inStock": 0}
```

Id также удаляет одно ожидание ([Очистка и сброс](clearing-and-resetting.md)) и помогает найти его в
[панели](../../../guide/dashboard.md) и в журналах.

## Общий сервер для нескольких команд: пространства имён

Ожидание с `namespace` отвечает только на запросы, указывающие то же пространство имён в заголовке
`X-MockServer-Namespace` (имя заголовка задаёт настройка `matchNamespaceHeader`, [Конфигурация](configuration.md)).
Ожидание без него **глобальное**: оно отвечает на запросы с любым пространством имён или без него. Запрос без заголовка
получает ответ только от глобальных ожиданий. Пространство имён, которое пусто или состоит из одних пробелов, считается
отсутствующим.

Это позволяет нескольким наборам тестов делить один сервер, не отвечая на запросы друг друга: каждый набор отправляет
свой заголовок и создаёт ожидания в своём пространстве имён.

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withNamespace("checkout-tests")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { body: '{"sku": "42", "inStock": 3}' },
  namespace: 'checkout-tests',
});
```

**Python**

```python
mock_server.upsert(Expectation(
    http_request=HttpRequest(path="/inventory/42"),
    http_response=HttpResponse(body='{"sku": "42", "inStock": 3}'),
    namespace="checkout-tests",
))
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "namespace": "checkout-tests"
}'
```

<!-- /tabs -->

Уровень запаса получает только запрос из этого пространства имён:

```bash status=200,404,404
curl -i -H 'X-MockServer-Namespace: checkout-tests' http://localhost:1080/inventory/42
curl -i -H 'X-MockServer-Namespace: search-tests' http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

Каждый набор может затем удалять только свои ожидания и запросы
([Очистка и сброс](clearing-and-resetting.md)); см. также
[Параллельный запуск тестов](../../../guide/running-tests-in-parallel.md).

## Метки ожиданий: metadata

`metadata` — это JSON-объект меток, которые вы прикрепляете к ожиданию: владелец, имя теста, список тегов. Сервер хранит
его вместе с ожиданием и возвращает при получении ожиданий, показывает в панели и записывает в файлы сохранённых
ожиданий; он никогда не влияет на то, каким запросам соответствует ожидание. Ключи — строки; значения — любой JSON.
Изменение только metadata ожидания по его id обновляет его на месте.

<!-- tabs -->

**Java**

```java
import java.util.List;

mockServer
    .when(request().withPath("/inventory/42"))
    .withMetadata("owner", "checkout-team")
    .withMetadata("tags", List.of("smoke", "inventory"))
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withMetadata('owner', 'checkout-team')
  .withMetadata('tags', ['smoke', 'inventory'])
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
mock_server.when(HttpRequest(path="/inventory/42")).with_metadata(
    {"owner": "checkout-team", "tags": ["smoke", "inventory"]}
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "metadata": { "owner": "checkout-team", "tags": ["smoke", "inventory"] }
}'
```

<!-- /tabs -->

Получайте или очищайте ожидания по их metadata с помощью параметров запроса `metadataKey`, `metadataValue` и
`metadataJsonPath` ([Очистка и сброс](clearing-and-resetting.md),
[Журналирование и отладка](../../../guide/debugging.md)). Metadata учитывается в памяти, которую сервер выделяет под ожидания: делайте
его небольшим и никогда не кладите в него секреты. Остальные клиенты его тоже принимают: Go `.WithMetadataEntry(key, value)`,
.NET `.WithMetadata(key, value)`, Ruby `.with_metadata(...)`, Rust `.metadata_entry(key, value)`,
PHP `->withMetadata([...])`.

## Ответы, меняющиеся со временем

Ожидание может также отвечать разным ответом на каждый запрос (`httpResponses`) или участвовать в именованном сценарии,
состояние которого запросы продвигают (`scenarioName`, `scenarioState`, `newScenarioState`). То и другое описано в
[Сценариях с состоянием](../../../guide/stateful-scenarios.md). Дополнительные вызовы до или после ответа, например вебхук, описаны в
[Действиях до и после](before-and-after-actions.md).

## Справочник

Поля ожидания в JSON:

| Поле | Что содержит | По умолчанию |
| --- | --- | --- |
| `httpRequest` | Матчер запроса ([Матчеры запросов](../../../guide/request-matchers.md)) | соответствует любому запросу |
| одно поле действия | Что делать ([Выбор действия](#выбор-действия)) | обязательно |
| `times` | `{ "remainingTimes": n }` или `{ "unlimited": true }` | без ограничения |
| `timeToLive` | `{ "timeUnit": "SECONDS", "timeToLive": n }`; единицы от `NANOSECONDS` до `DAYS`, либо `{ "unlimited": true }` | без ограничения |
| `priority` | Целое число; большее проверяется раньше, отрицательное идёт позади значения по умолчанию `0` | `0` |
| `percentage` | От `0` до `100`: доля подходящих запросов, на которые оно отвечает | `100` |
| `id` | Его идентичность; новое ожидание с существующим id заменяет то | случайный UUID |
| `namespace` | Значение `X-MockServer-Namespace`, которое должен нести запрос | нет: глобальное |
| `metadata` | JSON-объект меток | нет |
| `httpResponses`, `responseMode`, `scenarioName`, `scenarioState`, `newScenarioState` | Меняющиеся ответы ([Сценарии с состоянием](../../../guide/stateful-scenarios.md)) | нет |
| `beforeActions`, `afterActions` | Дополнительные вызовы вокруг действия ([Действия до и после](before-and-after-actions.md)) | нет |

Методы клиентов, которые их задают:

| Поле | Java | JavaScript | Python |
| --- | --- | --- | --- |
| `times`, `timeToLive`, `priority` | `when(request, Times, TimeToLive, priority)` | `.withTimes(n)`, `.withTimeToLive({...})`, `.withPriority(n)` | `when(request, times=, time_to_live=, priority=)` |
| `id` | `.withId(id)` | `.withId(id)` | `.with_id(id)` |
| `percentage` | `.withPercentage(n)` | JSON, `mockAnyResponse` | `Expectation(percentage=n)` |
| `namespace` | `.withNamespace(name)` | JSON, `mockAnyResponse` | `Expectation(namespace=name)` |
| `metadata` | `.withMetadata(key, value)`, `.withMetadata(map)` | `.withMetadata(key, value)`, `.withMetadata(object)` | `.with_metadata(key, value)`, `.with_metadata(dict)` |

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| сопоставлять не только по пути | [Матчеры запросов](../../../guide/request-matchers.md), [Сопоставление тела запроса](body-matchers.md) |
| сформировать ответ, замедлить или оборвать его | [Ответы](../../../guide/response-actions.md), [Ошибки и обрывы соединения](../../../guide/error-actions.md) |
| передавать запросы настоящему сервису | [Перенаправление запросов](../../../guide/forward-actions.md) |
| выяснить, почему запрос не совпал | [Разбор сопоставления](../../../guide/troubleshooting-matching.md) |
| проверить, что отправил ваш код | [Проверка](../../../guide/verification.md) |
| загрузить ожидания из файлов или из спецификации OpenAPI | [Инициализация ожиданий](../../../guide/initializing-expectations.md), [OpenAPI и WSDL](../../../guide/openapi.md) |
