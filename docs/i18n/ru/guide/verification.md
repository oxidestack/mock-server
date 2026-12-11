# Проверка запросов

<!-- languages:begin -->
[English](../../../guide/verification.md) · **Русский** · [中文](../../zh/guide/verification.md) · [Español](../../es/guide/verification.md)
<!-- languages:end -->
<!-- translation of docs/guide/verification.md: 009f60cd51bc -->

Тесту, который имитирует сервис, обычно нужно знать, что ему отправил тестируемый код: что он списал деньги с карты один
раз, ни разу не просил возврата, зарезервировал товар до того, как принял платёж. Сервер записывает каждый получаемый
запрос, а **проверка** (verification) спрашивает, входят ли в записанные запросы те, что вы ожидаете, столько раз,
сколько ожидаете, и, если попросить, в том порядке, в каком ожидаете.

```mermaid
flowchart TD
    accTitle: Как сервер выносит решение по проверке
    accDescr: Сервер считает записанные запросы, которые подходят, сравнивает число с ожидаемыми times и отвечает 202 или 406; с тайм-аутом он ждёт новых запросов, прежде чем отказать.
    V[PUT /mockserver/verify] --> C[Подсчитать записанные запросы, которые подходят]
    C --> Q{Число укладывается в ожидаемые times?}
    Q -->|да| A[202 Accepted]
    Q -->|нет| W{Остался ли тайм-аут?}
    W -->|да, приходит запрос| C
    W -->|нет| F[406 Not Acceptable, с тем, что было записано]
```

Примеры на этой странице тестируют сервис оформления заказа. Чтобы разместить заказ `o-17`, он резервирует товар 42 в
сервисе склада, а затем списывает платёж в платёжном сервисе; mock-server заменяет оба. Настройте два сервиса, задав
ожиданию платежа идентификатор, который используют последующие примеры:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
    "httpResponse": { "statusCode": 200, "body": "{\"reserved\": 1}" }
  },
  {
    "id": "capture-payment",
    "httpRequest": { "method": "POST", "path": "/payments" },
    "httpResponse": { "statusCode": 201, "body": "{\"paymentId\": \"p-1\", \"status\": \"CAPTURED\"}" }
  }
]'
```

Затем сыграйте роль сервиса оформления заказа, как это сделал бы тестируемый код при размещении заказа:

```bash
curl -s -X POST http://localhost:1080/inventory/42/reserve \
  -H 'Content-Type: application/json' -d '{"orderId": "o-17", "qty": 1}'
curl -s -X POST http://localhost:1080/payments \
  -H 'Content-Type: application/json' -d '{"orderId": "o-17", "amount": "19.90"}'
```

## Проверка того, что запрос был отправлен

Укажите сопоставитель запроса и сколько раз он должен был подойти. Так проверяется, что платёж был списан ровно один
раз:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/payments"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// не меньше одного раза и не больше одного раза
await mockServer.verify({ method: 'POST', path: '/payments' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

mock_server.verify(
    HttpRequest(method="POST", path="/payments"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

Проверка, которая выполняется, отвечает `202 Accepted`. Та, что не выполняется, отвечает `406 Not Acceptable` с
сообщением о причине ([Чтение неудавшейся проверки](#чтение-неудавшейся-проверки)); клиент Java выбрасывает
`AssertionError` с этим сообщением, клиент Node отклоняет промис с ним, а клиент Python вызывает
`MockServerVerificationError`.

Сопоставитель может быть любым сопоставителем запроса: метод, путь, параметры запроса, заголовки, cookie, тело (всё это
описано в разделе [Создание ожиданий](creating-expectations.md)). Этот проверяет, что платёж нёс идентификатор заказа,
сопоставляя тело как JSON, содержащий это поле:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/payments",
    "body": { "type": "JSON", "json": { "orderId": "o-17" } }
  },
  "times": { "atLeast": 1 }
}'
```

**Times** говорят, сколько подходящих запросов допускается. В REST API это `atLeast` и `atMost`; опустите одно из них,
чтобы не ограничивать эту сторону, и опустите `times`, чтобы потребовать ровно один раз:

| `VerificationTimes` в Java | `VerificationTimes` в Python | JavaScript | `times` в REST API |
| --- | --- | --- | --- |
| `once()` | `once()` | `verify(m, 1, 1)` | `{ "atLeast": 1, "atMost": 1 }` или без `times` |
| `exactly(2)` | `exactly(2)` | `verify(m, 2, 2)` | `{ "atLeast": 2, "atMost": 2 }` |
| `atLeast(2)` | `at_least(2)` | `verify(m, 2)` | `{ "atLeast": 2 }` |
| `atMost(2)` | `at_most(2)` | `verify(m, 0, 2)` | `{ "atMost": 2 }` |
| `between(1, 3)` | `between(1, 3)` | `verify(m, 1, 3)` | `{ "atLeast": 1, "atMost": 3 }` |
| `never()` | `exactly(0)` | `verify(m, 0, 0)` | `{ "atMost": 0 }` |

## Проверка того, что запрос не отправлялся

Успешное оформление заказа не должно возвращать платёж. Проверьте возврат, не допуская ни одного запроса:

<!-- tabs -->

**Java**

```java
mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/payments/p-1/refund"),
    VerificationTimes.never()
);
```

**JavaScript**

```javascript
await mockServer.verify({ method: 'POST', path: '/payments/p-1/refund' }, 0, 0);
```

**Python**

```python
mock_server.verify(
    HttpRequest(method="POST", path="/payments/p-1/refund"),
    VerificationTimes.exactly(0),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments/p-1/refund" },
  "times": { "atMost": 0 }
}'
```

<!-- /tabs -->

Чтобы проверить, что сервер **не получил никаких запросов**, вызовите `verifyZeroInteractions()` (Java и JavaScript) или
`verify_zero_interactions()` (Python). В REST API это пустой сопоставитель запроса, подходящий ко всем запросам, с
`"atMost": 0`. После оформления заказа он, конечно, не выполняется, поскольку на сервере два запроса:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {},
  "times": { "atMost": 0 }
}'
```

## Чтение неудавшейся проверки

Спросите, был ли платёж списан дважды, как сделал бы слишком усердно повторяющий попытки сервис оформления заказа:

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "times": { "atLeast": 2 }
}'
```

В сообщении три части. Оно начинается с того, что не выполнилось, и сопоставителя: `Request not found at least 2 times,
expected:<{ "method" : "POST", "path" : "/payments" }>`; затем `but was:<[ … ]>` со всеми записанными запросами целиком,
с заголовками и телами; и заканчивается сводкой:

```text
verification summary:
  expected at least 2 times but matched 1 time among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. POST /inventory/42/reserve differs in: path
```

- Когда **ни один** запрос не подошёл, перед сводкой идёт `closest match diff:`, который по полям показывает, чем
  ближайший записанный запрос отличается от сопоставителя.
- **Ближайшие запросы** перечисляются, когда подошло слишком мало запросов, и ранжируются среди 500 последних
  записанных по числу различающихся полей. В них названы методы, пути, коды состояния и имена полей, но никогда не
  значения заголовков или тел.
- Когда записано больше запросов, чем может перечислить сообщение об ошибке (по умолчанию десять; чтобы изменить,
  задайте в проверке `maximumNumberOfRequestToReturnInVerificationFailure`), средняя часть лишь считает их: `but was
  found 1 time among 2 total requests`.
- Проверка, которой подошло **слишком много** запросов, так и говорит: `Request found 3 times but should have been found
  at most 2 times`.
- Проверка, которая ждала ([Ожидание запросов, отправленных в фоне](#ожидание-запросов-отправленных-в-фоне)), добавляет,
  сколько запросов пришло за это время: `0 requests arrived after verification started`.

Сводка включена, пока включён `detailedVerificationFailures`, а по умолчанию он включён ([Конфигурация](configuration.md)).
Запрос, который не подошёл, разбирается по полям в разделе [Диагностика сопоставления](troubleshooting-matching.md).

## Проверка по идентификатору ожидания

Идентификатор ожидания заменяет его сопоставитель запроса: проверка по идентификатору считает запросы, на которые
это ожидание ответило или которые оно переслало. Платёж был списан через `capture-payment` один раз:

<!-- tabs -->

**Java**

```java
mockServer.verify("capture-payment", VerificationTimes.once());
```

**JavaScript**

```javascript
await mockServer.verifyById({ id: 'capture-payment' }, 1, 1);
```

**Python**

```python
# в клиенте Python нет вызова для проверки по идентификатору ожидания: используйте REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "expectationId": { "id": "capture-payment" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

Идентификатор продолжает работать и после того, как ожидание исчезло, исчерпано или очищено, до следующего сброса:
сервер помнит сопоставители удалённых ожиданий. Идентификатор, которого у сервера никогда не было, или идентификатор
ожидания, вытесненного из-за достижения `maxExpectations`, даёт `400` с `No expectation found with id …`.

## Проверка по операции OpenAPI

Когда у платёжного сервиса есть спецификация OpenAPI, проверяйте по её операциям вместо написания сопоставителей.
Запрос подходит, если он корректен для операции, названной в `operationId`; без `operationId`, если он корректен для
любой операции спецификации. Спецификация это URL, файл, который сервер может прочитать, или сам документ, как здесь:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.OpenAPIDefinition.openAPI;

mockServer.verify(
    openAPI("payments-api.yaml", "capturePayment"),
    VerificationTimes.once()
);
```

**JavaScript**

```javascript
await mockServer.verify(
  { specUrlOrPayload: 'payments-api.yaml', operationId: 'capturePayment' },
  1, 1,
);
```

**Python**

```python
# клиент Python проверяет только сопоставители HTTP-запросов: используйте REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "specUrlOrPayload": {
      "openapi": "3.0.0",
      "info": { "title": "Payments", "version": "1" },
      "paths": {
        "/payments": { "post": { "operationId": "capturePayment", "responses": { "201": { "description": "captured" } } } },
        "/payments/{id}/refund": { "post": { "operationId": "refundPayment", "responses": { "200": { "description": "refunded" } } } }
      }
    },
    "operationId": "capturePayment"
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

URL из `servers` в спецификации ставит свой путь перед путём каждой операции: при
`"servers": [{ "url": "https://payments.example.com/v1" }]` операция `capturePayment` это `POST /v1/payments`.

## Проверка ответов

Добавьте **сопоставитель ответа**, и проверка будет считать записанные обмены, то есть запрос вместе с ответом,
который дал ему сервер, а не запросы. Ответы это ответы ожиданий и пересланных запросов; `404`, которым сервер
отвечает, когда ничто не подошло, к ним не относится. Так проверяется, что запрос платежа получил успешный ответ со
списанным платежом:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

mockServer.verify(
    request().withPath("/payments"),
    response()
        .withStatusCodeRange("2XX")
        .withBodyMatching(json("{\"status\": \"CAPTURED\"}")),
    VerificationTimes.once()
);
```

**JavaScript**

```javascript
await mockServer.verifyRequestAndResponse(
  { path: '/payments' },
  { statusCodeRange: '2XX', body: { type: 'JSON', json: { status: 'CAPTURED' } } },
  1, 1,
);
```

**Python**

```python
mock_server.verify(
    HttpRequest(path="/payments"),
    VerificationTimes.once(),
    response=HttpResponse(status_code_range="2XX"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/payments" },
  "httpResponse": {
    "statusCodeRange": "2XX",
    "body": { "type": "JSON", "json": { "status": "CAPTURED" } }
  }
}'
```

<!-- /tabs -->

Когда заданы оба сопоставителя, запрос и ответ должны относиться к одному обмену. Опустите сопоставитель запроса, чтобы
считать ответы независимо от запроса: например, ни один обмен при оформлении заказа не получил ошибку сервера
(`verifyResponse` в JavaScript, `verify(response, times)` в Java):

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpResponse": { "statusCodeRange": ">= 500" },
  "times": { "atMost": 0 }
}'
```

Сопоставитель ответа проверяет:

- **статус**: `statusCode` для одного кода или `statusCodeRange` для класса (`2XX`, `5xx`) или сравнения (`>= 400`,
  `> 200`, `< 300`, `<= 204`, `== 201`); диапазон главнее кода;
- **фразу-причину**, как текст или регулярное выражение, с учётом регистра, когда включён `matchExactCase`;
- **заголовки и cookie**, так же, как их проверяет сопоставитель запроса: названные должны присутствовать, прочие могут
  быть;
- **тело**, любым сопоставителем тела, который есть у сопоставителя запроса (JSON, JSON Schema, JSONPath, XML, XPath,
  регулярное выражение, подстрока и остальные), с их параметрами. В Java `withBodyMatching(…)` принимает любой из них;
  ответ, построенный так, годится только для проверки, ожидание вернуть его не может. Сопоставитель тела с `optional`
  подходит и к ответу без тела.

Неудавшаяся проверка ответа начинается с `Response not found …` (или `Response found 2 times but should have been found
at most once …`), перечисляет записанные ответы, а её сводка называет каждый почти подошедший по его запросу и статусу,
например `1. GET /payments returned 500 differs in: response status`.

## Проверка порядка запросов

**Последовательность проверки** (verification sequence) проверяет, что запросы пришли в заданном порядке: каждый
сопоставитель должен подойти к запросу, записанному после того, к которому подошёл предыдущий. Между ними могут быть
другие запросы. Сервис оформления заказа резервирует товар до того, как принимает платёж:

<!-- tabs -->

**Java**

```java
mockServer.verify(
    request().withPath("/inventory/42/reserve"),
    request().withPath("/payments")
);
```

**JavaScript**

```javascript
await mockServer.verifySequence(
  { path: '/inventory/42/reserve' },
  { path: '/payments' },
);
```

**Python**

```python
mock_server.verify_sequence(
    HttpRequest(path="/inventory/42/reserve"),
    HttpRequest(path="/payments"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory/42/reserve" },
    { "path": "/payments" }
  ]
}'
```

<!-- /tabs -->

Обратный порядок не выполняется, и сводка говорит, какой шаг не найден и что подходящий запрос пришёл слишком рано:

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/payments" },
    { "path": "/inventory/42/reserve" }
  ]
}'
```

```text
verification summary:
  step 2 of 2 not found in the 0 recorded requests after step 1 matched recorded request 2 of 2
  1 recorded request matched step 2 but came before step 1's match
```

Последовательность может проверять и ответы: `httpResponses` сопоставляется с `httpRequests` по позиции, а шаг
подходит к обмену, у которого подходят и запрос, и ответ. `null` с любой стороны подходит ко всему. В Java это
`verify(verificationSequence().withRequests(…).withResponses(…))`, в JavaScript `verifySequenceWithResponses([{ request,
response }, …])`, в Python `verify_sequence(*requests, responses=[…])`:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory/42/reserve" },
    { "path": "/payments" }
  ],
  "httpResponses": [
    { "statusCode": 200 },
    { "statusCode": 201 }
  ]
}'
```

Шагами могут быть и идентификаторы ожиданий, `"expectationIds": [{ "id": "…" }, …]` (`verify(String...)` в Java,
`verifySequenceById` в JavaScript), и операции OpenAPI, как в разделе [Проверка по операции
OpenAPI](#проверка-по-операции-openapi).

## Ожидание запросов, отправленных в фоне

Запрос, который тестируемый код отправляет из фоновой задачи, может не дойти до сервера к моменту проверки в тесте.
Задайте проверке `timeout` в миллисекундах, не более 60 000: сервер проверяет заново при каждом новом запросе, отвечает
`202`, как только проверка выполняется, и `406`, когда время вышло. Сервис оформления заказа отправляет письмо с
подтверждением из очереди:

<!-- example-setup
curl -s -X POST http://localhost:1080/notifications -d '{"orderId": "o-17", "template": "order-confirmed"}'
-->

<!-- tabs -->

**Java**

```java
import java.time.Duration;

mockServer.verify(
    request().withPath("/notifications"),
    VerificationTimes.once(),
    Duration.ofSeconds(5)
);
```

**JavaScript**

```javascript
// в клиенте Node нет тайм-аута: повторяйте проверку, пока она не пройдёт или не будет достигнут ваш предел
```

**Python**

```python
# в клиенте Python нет тайм-аута: повторяйте проверку, пока она не пройдёт или не будет достигнут ваш предел
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/notifications" },
  "times": { "atLeast": 1 },
  "timeout": 5000
}'
```

<!-- /tabs -->

Последовательность принимает `timeout` так же. `verify(request, times, Duration)` и `verify(Verification, Duration)` в
клиенте Java ждут на стороне клиента, повторяя проверку с короткой паузой, пока она не выполнится или не истечёт время.

Обратный вопрос, *отсутствие* запроса в течение времени, в Java это `verifyNever`: он не выполняется, как только приходит
подходящий запрос, и возвращается, когда окно прошло без него. Здесь он проверяет, что второе письмо не уходит в течение
двух секунд:

```java
mockServer.verifyNever(
    request().withPath("/notifications").withBody(json("{\"template\": \"order-cancelled\"}")),
    Duration.ofSeconds(2)
);
```

`verifyNever(Verification, Duration)` принимает проверку целиком. Без тайм-аута проверка смотрит на запросы,
записанные в этот момент, и все запросы, на которые сервер ответил, среди них уже есть, так что запрос, который ваш тест
отправил сам и получил на него ответ, ждать не нужно.

## Пересланные или имитированные

Когда сервер [пересылает](proxy.md) часть запросов настоящим сервисам, а на другие отвечает сам, проверка может считать
только один вид: `"disposition": "FORWARDED"` считает запросы, которые он переслал или пропустил через прокси,
`"MOCKED"` те, на которые ожидание ответило ответом. Без него считаются оба. Допустим, проверка на мошенничество при
оформлении заказа, `GET /fraud/check`, идёт к настоящему сервису через ожидание-пересылку:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"path": "/fraud/check", "headers": {"!x-forwarded": [".*"]}}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/fraud/service", "headers": {"x-forwarded": ["yes"]}}}}'
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"path": "/fraud/service"}, "httpResponse": {"body": "clean"}}'
curl -s http://localhost:1080/fraud/check
-->

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.Verification.verification;

import org.mockserver.verify.Disposition;

mockServer.verify(
    verification()
        .withRequest(request().withPath("/fraud/check"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.once())
);
```

**JavaScript**

```javascript
// в клиенте Node нет disposition: используйте REST API
```

**Python**

```python
# в клиенте Python нет disposition: используйте REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/fraud/check" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

Платёж был имитирован, а не переслан, поэтому тот же вопрос о нём не выполняется, и сводка говорит почему:
`1 recorded request matched but was mocked, not forwarded`.

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/payments" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1 }
}'
```

Disposition применяется только к подсчёту запросов; проверка с сопоставителем ответа или идентификатором ожидания её
игнорирует.

## Все сбои сразу

`verify` останавливается на первой невыполнившейся проверке. `verifyAll` клиента Java выполняет все переданные ему
проверки и выбрасывает один `AssertionError` со списком всех сбоев, так что прогон теста показывает всё, что не так:

```java
mockServer.verifyAll(
    verification().withRequest(request().withPath("/inventory/42/reserve")).withTimes(VerificationTimes.once()),
    verification().withRequest(request().withPath("/payments")).withTimes(VerificationTimes.once()),
    verification().withRequest(request().withPath("/notifications")).withTimes(VerificationTimes.once())
);
```

## DNS-запросы и двоичные сообщения

Сервер записывает и запросы [DNS](dns.md), и получаемые двоичные сообщения, поэтому сопоставитель DNS-запроса или
двоичного запроса проверяет их, отдельно или как шаг последовательности: `verify(dnsRequest("payments.example.com."),
once())` или `verify(binaryRequest(bytes), never())`. Проверка по идентификатору DNS-ожидания или двоичного ожидания
считает запросы и сообщения, на которые оно ответило. Проверка без сопоставителя запроса или с пустым HTTP-сопоставителем
считает только HTTP-запросы, а проверка с сопоставителем ответа или с disposition не может считать DNS-запросы или
двоичные сообщения: она отклоняется с `400` и причиной.

Когда задан `maxLoggedBodyBytes`, записываются только первые байты двоичного сообщения, так что сопоставляйте их. При
включённом `redactSecretsInLog` полученные двоичные сообщения показывают `***REDACTED***`, но проверка по-прежнему
сопоставляет настоящие байты и настоящие значения скрытых заголовков. В Java
`retrieveRecordedRequestDefinitions(dnsRequest(…))` получает DNS-запросы и двоичные сообщения;
`retrieveRecordedRequests` возвращает только HTTP-запросы.

## Как это работает

- **Что записывается.** Каждый запрос, который сервер получает на data plane, попадает в журнал событий, что бы с ним ни
  случилось: ответило ожидание, он переслан, ответил [ресурс CRUD](crud-data-store.md) или ответили `404`. Запросы к
  control plane (`/mockserver/…`) не записываются. Запрос записывается во время обработки, до отправки ответа.
- **Что видит проверка.** Запросы, записанные с последнего сброса или очистки журнала
  ([Очистка и сброс](clearing-and-resetting.md)), от каждого теста, использовавшего сервер. Тесты, которые делят сервер
  параллельно, разделяют свои проверки по тому, что несут их запросы
  ([Параллельный запуск тестов](running-tests-in-parallel.md)).
- **Как далеко назад.** В журнале не более `maxLogEntries` записей, самые старые отбрасываются первыми
  ([Конфигурация](configuration.md)). После того как записи были отброшены, проверку с верхней границей (`never`,
  `atMost`, `exactly`) доказать нельзя, поскольку отброшенный запрос мог подойти, и она не выполняется, сообщая об
  этом; задайте `failVerificationOnEvictedLog` равным `false`, чтобы она проходила по тому, что осталось.
- **Просмотр запросов.** Чтобы посмотреть, что записано, а не проверять утверждением, получите это:
  `PUT /mockserver/retrieve?type=REQUESTS` с сопоставителем запроса в качестве тела или `retrieveRecordedRequests` в
  клиентах ([Начало работы](../../../guide/getting-started.md), [Справочник API](api.md)).

## Справка

### `PUT /mockserver/verify`

| Поле | Значение |
| --- | --- |
| `httpRequest` | сопоставитель запроса; также сопоставитель OpenAPI (`specUrlOrPayload`, `operationId`), DNS или двоичный |
| `httpResponse` | сопоставитель ответа; тогда проверка считает обмены |
| `expectationId` | `{ "id": … }` вместо `httpRequest`: запросы, которые обработало это ожидание |
| `times` | `atLeast` и `atMost`; ровно один раз, если опущено |
| `disposition` | `FORWARDED` или `MOCKED`: считать только запросы, обработанные так |
| `timeout` | миллисекунды ожидания выполнения проверки, не более 60 000; по умолчанию `0` |
| `maximumNumberOfRequestToReturnInVerificationFailure` | сколько записанных запросов перечисляет сбой целиком; по умолчанию одноимённое свойство конфигурации, `10` |

### `PUT /mockserver/verifySequence`

| Поле | Значение |
| --- | --- |
| `httpRequests` | сопоставители запросов в том порядке, в каком запросы должны были прийти |
| `httpResponses` | сопоставители ответов, сопоставляемые с `httpRequests` по позиции; `null` подходит ко всему |
| `expectationIds` | `[{ "id": … }, …]` вместо `httpRequests` |
| `timeout`, `maximumNumberOfRequestToReturnInVerificationFailure` | как для `verify` |

### Ответы

| Статус | Значение |
| --- | --- |
| `202 Accepted` | проверка выполняется; без тела |
| `406 Not Acceptable` | не выполняется; тело объясняет причину текстом |
| `400 Bad Request` | проверка недопустима (JSON, который сервер не может прочитать, неизвестный идентификатор ожидания) |

### Вызовы в каждом клиенте

| Чтобы | Java | JavaScript | Python |
| --- | --- | --- | --- |
| посчитать запросы | `verify(request, times)` | `verify(matcher, atLeast, atMost)` | `verify(request, times)` |
| посчитать по идентификатору ожидания | `verify(id, times)` | `verifyById({ id }, atLeast, atMost)` | REST API |
| посчитать обмены | `verify(request, response, times)`, `verify(response, times)` | `verifyRequestAndResponse`, `verifyResponse` | `verify(request, times, response=…)` |
| никаких запросов вообще | `verifyZeroInteractions()` | `verifyZeroInteractions()` | `verify_zero_interactions()` |
| проверить порядок | `verify(request, request, …)`, `verify(VerificationSequence)` | `verifySequence`, `verifySequenceWithResponses` | `verify_sequence(*requests, responses=…)` |
| порядок по идентификаторам ожиданий | `verify(id, id, …)` | `verifySequenceById` | REST API |
| ждать | `verify(request, times, Duration)`, `verify(Verification, Duration)` | `timeout` в REST API | `timeout` в REST API |
| ни одного за окно времени | `verifyNever(request, Duration)` | — | — |
| по disposition | `verify(verification().withDisposition(…))` | REST API | REST API |
| все сбои сразу | `verifyAll(Verification...)` | — | — |
