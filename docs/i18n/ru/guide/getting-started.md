# Начало работы

<!-- languages:begin -->
[English](../../../guide/getting-started.md) · **Русский** · [中文](../../zh/guide/getting-started.md) · [Español](../../es/guide/getting-started.md)
<!-- languages:end -->
<!-- translation of docs/guide/getting-started.md: 84a73803c118 -->

mock-server подменяет HTTP-сервисы, от которых зависит ваш код. Вы говорите ему, что отвечать, направляете на него свой
код вместо настоящего сервиса, а потом спрашиваете, что отправил ваш код. Эта страница проводит вас по этому циклу один
раз, сначала через `curl`, затем из тестового кода, примерно за десять минут.

mock-server — прямая замена MockServer: он отдаёт тот же REST API на том же порту, поэтому клиентские библиотеки и модули
Testcontainers, созданные для MockServer, работают с ним без изменений ([Переход с MockServer](migrating.md)).

```mermaid
sequenceDiagram
    accTitle: Тест управляет mock-server в три шага
    accDescr: Тест задаёт ожидание, запускает тестируемый код, который обращается к mock-server, а затем проверяет, что было отправлено.
    participant T as Ваш тест
    participant M as mock-server
    participant C as Тестируемый код
    T->>M: PUT /mockserver/expectation
    M-->>T: 201 Created
    T->>C: выполнить сценарий
    C->>M: GET /inventory/42
    M-->>C: 200 OK, остаток на складе
    T->>M: PUT /mockserver/verify
    M-->>T: 202 Accepted
```

Примеры на этой странице мокируют сервис склада: тестируемый код спрашивает у него, сколько единиц товара в наличии,
`GET /inventory/42`, и получает небольшой документ JSON.

## Запустите сервер

Запустите образ. Сервер слушает порт `1080` — и для запросов, которые он мокирует, и для запросов, которые им управляют:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Нет Docker? Соберите бинарный файл из этого репозитория ([Установка](installation.md)) и запустите его:

```sh
target/release/mock-server run -p 1080
```

Спросите у него, готов ли он. Он отвечает `200` с версией и портами, которые слушает:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

Пока вы не скажете иного, серверу нечем отвечать, поэтому каждый запрос получает `404 Not Found`:

```bash status=404
curl -i http://localhost:1080/inventory/1
```

Другие способы запуска — Docker Compose, Helm, Testcontainers и из тестов на Java через интеграции с JUnit и Spring —
описаны в разделе [Запуск сервера](running.md).

## Расскажите серверу, что отвечать

**Ожидание** (expectation) связывает сопоставитель запроса с действием. Сопоставитель говорит, к каким запросам оно
относится; действие — что с ними делать, здесь — ответить ответом. Это ожидание отвечает на `GET /inventory/42` остатком
на складе. Отправьте его из тестового кода или через `curl` (вкладка **REST API**):

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/inventory/42")
    )
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(
        status_code=200,
        headers={"Content-Type": ["application/json"]},
        body='{"sku": "42", "inStock": 3}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42"
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

<!-- /tabs -->

Сервер отвечает `201 Created` и возвращает ожидание в том виде, в каком сохранил его, теперь с `id` и заполненными
значениями по умолчанию: неограниченные `times` и `timeToLive`, поэтому оно отвечает на каждый подходящий запрос, пока
работает сервер. Теперь запрос получает остаток на складе:

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 27

{"sku": "42", "inStock": 3}
```

Сопоставитель может проверять гораздо больше, чем метод и путь: параметры запроса, заголовки, cookie, тело как текст,
JSON, XML или схему, либо операцию спецификации OpenAPI. Действие может также переслать запрос настоящему сервису,
вызвать ваш код или оборвать соединение. Все варианты описаны в разделе [Создание ожиданий](creating-expectations.md);
где взять клиент для вашего языка, сказано в разделе [Клиенты](clients.md).

## Направьте на него свой код

Настройте тестируемый код так, чтобы он обращался к `http://localhost:1080` там, где вызывал бы сервис склада: базовый URL
в его конфигурации, переменная окружения или свойство, которое задаёт ваш тест. Запросы ко всем мокируемым сервисам идут на
один и тот же порт; давайте ожиданиям каждого сервиса свои пути или различайте их по заголовку `Host`.

Если тестируемый код нельзя перенастроить, например потому что адрес зашит в библиотеку, сервер может встать на пути в роли
прокси ([Начало работы с проксированием](proxy.md)).

## Проверьте, что отправил ваш код

Сервер записывает каждый полученный запрос, подошло ему ожидание или нет. **Верификация** (verification) спрашивает, входят
ли в записанные запросы те, что вы ожидаете, столько раз, сколько вы ожидаете. Эта проверяет, что тестируемый код
запросил товар 42 ровно один раз:

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withMethod("GET")
        .withPath("/inventory/42"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
// не меньше одного раза и не больше одного
await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import VerificationTimes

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

Верификация, которая выполняется, отвечает `202 Accepted`, и клиенты возвращаются нормально. Та, что не выполняется,
отвечает `406 Not Acceptable`, и клиенты падают с тем же сообщением. Спросим про товар 7, который код никогда не запрашивал:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/7" },
  "times": { "atLeast": 1 }
}'
```

Сообщение называет, что ожидалось, перечисляет полученные запросы и заканчивается сводкой о ближайших из них и о полях,
в которых они различаются:

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. GET /inventory/42 differs in: path
    2. GET /inventory/1 differs in: path
```

Чтобы увидеть сами записанные запросы, получите их, отфильтровав любым сопоставителем запроса:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/42" }'
```

[Верификация](verification.md) описывает последовательности запросов, проверку данных сервером ответов и ожидание запроса,
который придёт позже.

## Сброс между тестами

Ожидания и записанные запросы остаются, пока вы их не удалите. Сбрасывайте сервер перед каждым тестом, чтобы ожидания
одного теста не отвечали на запросы другого, а его запросы не учитывались в верификациях другого:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

У клиентов есть тот же вызов: `mockServer.reset()` в Java и JavaScript, `mock_server.reset()` в Python. После сброса
товар 42 снова неизвестен:

```bash status=404
curl -i http://localhost:1080/inventory/42
```

Чтобы удалить только часть ожиданий или часть записанных запросов, см. [Очистка и сброс](clearing-and-resetting.md).
Один сервер на весь набор тестов со сбросом между тестами работает намного быстрее, чем сервер на каждый тест
([Быстрые тесты](fast-tests.md)).

## Как сервер выбирает ответ

Когда запросу соответствует несколько ожиданий, сервер берёт то, у которого наибольший `priority` (`0`, пока вы не
зададите другое); при равных приоритетах — созданное первым. Ожидание с ограниченным числом `times` перестаёт
подходить, когда оно исчерпано, и отвечает следующее в этом порядке. Когда не подходит ни одно ожидание, сервер отвечает
`404 Not Found`, если только он не настроен проксировать такие запросы настоящему сервису ([Начало работы с
проксированием](proxy.md)).

```mermaid
flowchart TD
    accTitle: Как mock-server выбирает ответ на запрос
    R[Приходит запрос] --> Q{Подходит ли ему активное ожидание?}
    Q -->|да| P[Взять с наибольшим приоритетом, затем самое старое]
    P --> A[Выполнить его действие и засчитать одно использование]
    Q -->|нет| N[Ответить 404 Not Found]
```

Такой порядок позволяет легко разыгрывать сбои. Чтобы проверить, что тестируемый код повторяет запрос, когда сервис склада
ненадолго недоступен, добавьте ожидание, которое один раз отвечает `503`, с более высоким приоритетом, чем то, что отвечает
обычно. Отправьте оба, как в разделе [Расскажите серверу, что отвечать](#расскажите-серверу-что-отвечать):

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}
```

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 503 },
  "times": { "remainingTimes": 1 },
  "priority": 10
}
```

Первый запрос получает `503`, и это ожидание исчерпывается; каждый следующий запрос получает остаток на складе:

```bash status=503,200,200
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

Ответы по очереди, доля запросов, которые падают случайно, и сценарии, где ответ зависит от предыдущих запросов, описаны
в разделах [Создание ожиданий](creating-expectations.md) и [Сценарии с состоянием](stateful-scenarios.md).

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| сопоставлять по заголовкам, параметрам запроса или телу, а также пересылать или вызывать код вместо ответа | [Создание ожиданий](creating-expectations.md) |
| запускать сервер для каждого прогона тестов из самого теста | [Testcontainers](testcontainers.md) |
| создавать ожидания из спецификации OpenAPI или загружать их из файлов при запуске | [OpenAPI и WSDL](openapi.md), [Инициализация ожиданий](initializing-expectations.md) |
| записать трафик настоящего сервиса и воспроизвести его | [Запись и воспроизведение](record-and-replay.md) |
| выяснить, почему запрос не подошёл | [Диагностика сопоставления](troubleshooting-matching.md) |
| видеть ожидания и запросы по мере их появления | [Панель](dashboard.md) |
| мокировать gRPC, GraphQL или провайдера LLM | [gRPC](grpc.md), [GraphQL](graphql.md), [Мокирование ответов LLM](llm-response-mocking.md) |
| изменить порты, журналирование, лимиты памяти или TLS | [Конфигурация](configuration.md) |
