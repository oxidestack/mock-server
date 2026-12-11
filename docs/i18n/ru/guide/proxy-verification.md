# Проверка проксируемых запросов

<!-- languages:begin -->
[English](../../../guide/proxy-verification.md) · **Русский** · [中文](../../zh/guide/proxy-verification.md) · [Español](../../es/guide/proxy-verification.md)
<!-- languages:end -->
<!-- translation of docs/guide/proxy-verification.md: 19b751bf6023 -->

Когда mock-server проксирует запросы вашего кода, он записывает обе стороны каждого обмена: что отправил ваш код и что
ответил настоящий сервис. Поэтому тест может проверить не только свои вызовы: что сервис ответил как должен, что запрос
действительно дошёл до сервиса, а не до ожидания, и что вызовы пришли в правильном порядке. На этой странице проверяется
сервис заказов из [Начала работы с проксированием](proxy.md), работающий с настоящим сервисом склада.

```mermaid
sequenceDiagram
    accTitle: Тест проверяет запросы и ответы, записанные mock-server при проксировании
    participant T as Ваш тест
    participant C as Сервис заказов
    participant M as mock-server
    participant I as Сервис склада
    T->>C: оформить заказ на товар 42
    C->>M: GET /inventory/42
    M->>I: GET /inventory/42
    I-->>M: 200 OK
    M-->>C: 200 OK
    C->>M: POST /reservations
    M->>I: POST /reservations
    I-->>M: 201 Created
    M-->>C: 201 Created
    T->>M: PUT /mockserver/verify
    M-->>T: 202 Accepted, или 406 с тем, что отличается
```

В примерах сервис заказов проверил остаток товара 42, а затем зарезервировал одну единицу, `POST /reservations`, и сервис
склада ответил `200` и `201 Created`.

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-inventory", "httpRequest": {"method": "GET", "path": "/stand-in/inventory/42"}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-reservations", "httpRequest": {"method": "POST", "path": "/stand-in/reservations"}, "httpResponse": {"statusCode": 201, "reasonPhrase": "Created", "headers": {"Content-Type": ["application/json"]}, "body": "{\"reservation\": \"r-1001\", \"sku\": \"42\"}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-inventory", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-reservations", "httpRequest": {"path": "/reservations"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/reservations", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X POST http://localhost:1080/reservations -H 'Content-Type: application/json' -d '{"sku": "42", "quantity": 1}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"path": "/.*"}'
-->

## Проверка запросов, отправленных вашим кодом

Проксируемый запрос проверяется как любой другой: matcher запроса и сколько раз он должен был прийти. Сервис заказов
должен был запросить товар 42 ровно один раз:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    request().withMethod("GET").withPath("/inventory/42"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

`times` принимает `atLeast`, `atMost` или оба; `{ "atMost": 0 }` проверяет, что запрос не приходил никогда. Matcher может
быть любым из тех, по которым сопоставляется ожидание, включая операцию OpenAPI или id ожидания: все формы, а также
проверку того, что сервер не получил ни одного запроса, описывает [Верификация](../../../guide/verification.md).

## Проверка того, что запрос дошёл до настоящего сервиса

Когда часть запросов замокана, а остальные проксируются, подходящий запрос мог получить ответ любым из способов.
**Disposition** считает только один вид: `FORWARDED` — запросы, которые сервер отправил дальше сервису, или `MOCKED` —
запросы, на которые ответило ожидание. Эта проверка показывает, что запрос остатка ушёл настоящему сервису склада:

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.Verification.verification;

import org.mockserver.verify.Disposition;

mockServer.verify(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1))
);
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

У клиентов Node и Python нет disposition; отправьте REST-запрос. Без него считается каждый подходящий запрос. Disposition
применяется к проверке по matcher запроса; проверка по id ожидания его игнорирует, а проверка с matcher ответа или
считающая DNS-запросы или бинарные сообщения отклоняется с `400`. Если проверка не проходит, сводка сообщает, сколько
подходящих запросов пошло другим путём:

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  1 recorded request matched but was forwarded, not mocked
```

## Проверка того, что ответил сервис

Добавьте matcher ответа, `httpResponse`, и проверка будет считать записанные обмены, а не запросы: те, чей ответ
подходит, и чей запрос тоже подходит, если вы задали matcher запроса. Эта проверка убеждается, что запрос остатка получил
`200`, тело которого имеет форму, на которую полагается сервис заказов: JSON-объект с `sku` и неотрицательным целым
`inStock`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonSchemaBody.jsonSchema;

mockServer.verify(
    request().withMethod("GET").withPath("/inventory/42"),
    response()
        .withStatusCode(200)
        .withBodyMatching(jsonSchema(
            "{\"type\": \"object\", \"required\": [\"sku\", \"inStock\"],"
                + " \"properties\": {\"inStock\": {\"type\": \"integer\", \"minimum\": 0}}}"
        )),
    VerificationTimes.atLeast(1)
);
```

**JavaScript**

```javascript
await mockServer.verifyRequestAndResponse(
  { method: 'GET', path: '/inventory/42' },
  {
    statusCode: 200,
    body: {
      type: 'JSON_SCHEMA',
      jsonSchema: {
        type: 'object',
        required: ['sku', 'inStock'],
        properties: { inStock: { type: 'integer', minimum: 0 } },
      },
    },
  },
  1,
);
```

**Python**

```python
mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.at_least(1),
    response=HttpResponse(
        status_code=200,
        body={
            "type": "JSON_SCHEMA",
            "jsonSchema": {
                "type": "object",
                "required": ["sku", "inStock"],
                "properties": {"inStock": {"type": "integer", "minimum": 0}},
            },
        },
    ),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "type": "JSON_SCHEMA",
      "jsonSchema": {
        "type": "object",
        "required": ["sku", "inStock"],
        "properties": { "inStock": { "type": "integer", "minimum": 0 } }
      }
    }
  },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

Опустите matcher запроса, чтобы проверять ответы независимо от того, на какой запрос они были даны. Диапазон статусов
превращается в проверку всего прогона, например что ни один сервис, к которому обращался сервис заказов, не вернул
серверную ошибку:

<!-- tabs -->

**Java**

```java
mockServer.verify(
    response().withStatusCodeRange("5XX"),
    VerificationTimes.exactly(0)
);
```

**JavaScript**

```javascript
await mockServer.verifyResponse({ statusCodeRange: '5XX' }, 0, 0);
```

**Python**

```python
mock_server.verify(
    times=VerificationTimes.exactly(0),
    response=HttpResponse(status_code_range="5XX"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpResponse": { "statusCodeRange": "5XX" },
  "times": { "atMost": 0 }
}'
```

<!-- /tabs -->

Считаются только обмены с настоящим ответом: ответы, которые дали ожидания, и ответы, которые сервисы вернули через
прокси. `404`, который сервер даёт запросу, не подошедшему ни под одно ожидание, к ним не относится. Неудачная проверка
ответа отвечает `406` с `Response not found ...` (или `Response found 2 times but should have been found at most once
...`), перечисляет записанные ответы и заканчивается ближайшими из них:

```text
verification summary:
  expected at least once but matched 0 times among 1 recorded response
  closest non-matching responses (fewest differing fields first):
    1. POST /reservations returned 201 differs in: response status
```

### Что может проверить matcher ответа

| Поле | Как сопоставляется |
| --- | --- |
| `statusCode` | точно: `200` |
| `statusCodeRange` | класс, `2XX` или `5xx` (в любом регистре), либо сравнение: `>= 400`, `> 200`, `< 300`, `<= 204`, `== 201`; имеет приоритет над `statusCode` |
| `reasonPhrase` | как текст или регулярное выражение; с учётом регистра, когда включён `matchExactCase` |
| `headers` | как в запросе: перечисленные заголовки должны быть, остальные допустимы; несколько значений и `!` для отрицания одного |
| `cookies` | как в запросе: перечисленные cookie должны быть, остальные допустимы; `!` для отрицания одной |
| `body` | любой matcher тела запроса: JSON, JSON Schema, JsonPath, XML, XML Schema, XPath, текст, регулярное выражение, форма, multipart, бинарное, с `not`, `subString` и `matchType`; `optional`-тело подходит и ответу без тела |

В Java matcher тела подключается к ответу через `withBodyMatching(...)`, например
`response().withBodyMatching(regex("r-[0-9]+"))`; такой ответ проверяется, но ожидание вернуть его не может. Каждый
matcher описан в [Matcher'ах тела](body-matchers.md).

## Проверка порядка вызовов

**Последовательность проверки** (verification sequence) проверяет, что запросы пришли в заданном порядке, каждый хотя бы
раз, каждый после предыдущего. Если рядом с `httpRequests` указан `httpResponses`, каждый шаг проверяет запрос и его ответ
в одном обмене, сопоставляя по позиции: первый запрос с первым ответом. Запрос или ответ шага можно оставить пустым, чтобы
он подходил под любой.

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.VerificationSequence.verificationSequence;

mockServer.verify(
    verificationSequence()
        .withRequests(
            request().withMethod("GET").withPath("/inventory/42"),
            request().withMethod("POST").withPath("/reservations")
        )
        .withResponses(
            response().withStatusCode(200),
            response().withStatusCode(201)
        )
);
```

**JavaScript**

```javascript
await mockServer.verifySequenceWithResponses([
  { request: { method: 'GET', path: '/inventory/42' }, response: { statusCode: 200 } },
  { request: { method: 'POST', path: '/reservations' }, response: { statusCode: 201 } },
]);
```

**Python**

```python
mock_server.verify_sequence(
    HttpRequest(method="GET", path="/inventory/42"),
    HttpRequest(method="POST", path="/reservations"),
    responses=[HttpResponse(status_code=200), HttpResponse(status_code=201)],
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "method": "GET", "path": "/inventory/42" },
    { "method": "POST", "path": "/reservations" }
  ],
  "httpResponses": [
    { "statusCode": 200 },
    { "statusCode": 201 }
  ]
}'
```

<!-- /tabs -->

Непройденная последовательность сообщает, какой шаг она не нашла и пришёл ли запрос для этого шага слишком рано, что
обычно означает другой порядок вызовов. Запрос резервирования перед проверкой остатка:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "method": "POST", "path": "/reservations" },
    { "method": "GET", "path": "/inventory/42" }
  ]
}'
```

```text
verification summary:
  step 2 of 2 not found in the 0 recorded requests after step 1 matched recorded request 2 of 2
  1 recorded request matched step 2 but came before step 1's match
```

## Ожидание запросов, которые придут позже

Код, вызывающий сервис в фоне, может ещё не отправить запрос к моменту проверки в тесте. Клиент Java ждёт за вас: он
повторно опрашивает сервер с короткой паузой, пока проверка не выполнится или не истечёт время:

```java
import java.time.Duration;

// passes as soon as the request has arrived once; fails with the last answer after 5 seconds
mockServer.verify(
    request().withMethod("POST").withPath("/reservations"),
    VerificationTimes.once(),
    Duration.ofSeconds(5)
);

// fails as soon as a matching request arrives; passes when 2 seconds go by without one
mockServer.verifyNever(
    request().withMethod("DELETE").withPath("/reservations/.*"),
    Duration.ofSeconds(2)
);
```

Обе принимают и целый `Verification`. Это собственный цикл клиента поверх `PUT /mockserver/verify`; с другим клиентом
повторяйте проверку так же. Запрос, полученный сервером, виден следующей проверке, так что повтор ждёт ваш код, но не
сервер.

## Сбор всех ошибок сразу

`verify(...)` останавливается на первой непройденной проверке. Метод `verifyAll(...)` клиента Java выполняет все
переданные ему проверки и выбрасывает один `AssertionError` со списком всех ошибок, так что один прогон теста показывает
всё, что пошло не так:

```java
mockServer.verifyAll(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1)),
    verification()
        .withRequest(request().withMethod("POST").withPath("/reservations"))
        .withResponse(response().withStatusCode(201))
        .withTimes(VerificationTimes.exactly(1))
);
```

## Как работает проверка

Сервер хранит каждый полученный запрос и каждый ответ, который он дал или передал дальше, в журнале событий в порядке
поступления. Проверка читает этот журнал:

- **По matcher запроса** она считает полученные запросы, которые подходят под matcher (с disposition — только
  `FORWARDED` или `MOCKED`), и сравнивает число с `times`.
- **С matcher ответа** она считает обмены, у которых подходят ответ и запрос, если он задан.
- **По id ожидания** она считает запросы, на которые ответило это ожидание. Id остаётся пригодным и после того, как
  ожидание израсходовано или очищено: сервер помнит matcher'ы удалённых ожиданий до следующего сброса, не более
  `maxExpectations` штук и около шестнадцатой части доступной ему памяти, самые старые отбрасываются первыми; устаревший id
  отклоняется с `No expectation found with id ...`.
- **Как последовательность** она проходит журнал по порядку, находя каждый шаг после совпадения предыдущего.

Она отвечает `202 Accepted`, когда проверка выполнена, и `406 Not Acceptable` с сообщением, когда нет. Сообщение называет,
что ожидалось, и перечисляет, что было записано (до `maximumNumberOfRequestToReturnInVerificationFailure` запросов, по
умолчанию `10`), затем `closest match diff:` ближайшего. При включённом `detailedVerificationFailures` (по умолчанию)
завершает его `verification summary:`: число совпадений среди скольких записанных, ближайшие несовпавшие запросы или
ответы с полями, которыми они отличаются (ранжируются среди 500 последних), сколько пришло после начала проверки или
пока она ждала, а также, как выше, замечания о disposition и последовательности. Он называет методы, пути, статусы и имена
полей, но никогда не значения заголовков или тел.

DNS-запросы и бинарные сообщения тоже есть в журнале, поэтому их проверяет matcher DNS-запроса или бинарного запроса, а id
ожидания считает те, на которые ответил его DNS- или бинарный ответ. Пустой matcher запроса считает только HTTP-запросы.
При заданном `maxLoggedBodyBytes` у бинарного сообщения сохраняются только первые байты, так что сопоставляйте их; при
включённом `redactSecretsInLog` полученные сообщения показывают `***REDACTED***`, тогда как проверка по-прежнему
сопоставляет настоящие байты и значения заголовков.

### Общие серверы и параллельные тесты

- Журнал хранит не более `maxLogEntries` записей (выводится из доступной памяти, не более 250 000) и при заполнении
  отбрасывает самые старые. Долгий прогон с большим трафиком может вытеснить запрос до того, как тест его проверит;
  поднимите предел или делайте сброс между тестами. `maxExpectations` (по умолчанию не более 15 000) так же ограничивает
  ожидания ([Конфигурация](configuration.md)).
- Тесты, делящие сервер, видят запросы друг друга. Дайте каждому тесту собственные пути, собственный заголовок или параметр
  запроса в matcher'ах либо собственный сервер; избегайте широких matcher'ов вроде голого `/inventory/.*`. `clear` или
  `reset` затрагивает все тесты на сервере. Варианты описаны в [Параллельном запуске тестов](../../../guide/running-tests-in-parallel.md).
- Чтобы увидеть, что записал сервер, пока вы отлаживаете проверку, получите запросы
  ([Запись и воспроизведение](record-and-replay.md#получение-записанных-запросов)).
