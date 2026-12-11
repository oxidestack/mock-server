# Изоляция одного сервиса

<!-- languages:begin -->
[English](../../../guide/isolating-single-service.md) · **Русский** · [中文](../../zh/guide/isolating-single-service.md) · [Español](../../es/guide/isolating-single-service.md)
<!-- languages:end -->
<!-- translation of docs/guide/isolating-single-service.md: 5c8e034a191e -->

Иногда нужно запустить один сервис на своей машине, под отладчиком, пока всё, с чем он общается, и всё, что общается с
ним, остаётся в общем окружении. mock-server может встать перед этим окружением и маршрутизировать по запросу: запросы
для вашего сервиса идут на копию на вашей машине, а все остальные запросы идут дальше в окружение. Эта страница
описывает такую настройку, а затем режимы работы, которые определяют, что происходит с запросами, не подошедшими ни под
одно правило.

## Настройка

В примере — одностраничный веб-магазин. Браузер загружает страницу и её скрипты с веб-сервера и из них вызывает два
сервиса: сервис остатков под `/api/inventory/` и сервис заказов под `/api/orders/`. Все три работают в общем тестовом
окружении за `shop-qa.example.com`. Вы хотите отладить сервис остатков: запустить его на своей машине на порту `8080`, а
остальное оставить на месте.

```mermaid
flowchart LR
    accTitle: mock-server направляет один сервис на локальную копию, а остальное — в тестовое окружение
    B[Браузер] --> M[mock-server на localhost:1080]
    M -->|/api/inventory/...| L[Сервис остатков в вашем отладчике, localhost:8080]
    M -->|всё остальное| Q[shop-qa.example.com:443]
    Q --> W[Веб-сервер: страница и скрипты]
    Q --> O[Сервис заказов]
```

Направьте браузер на `http://localhost:1080` вместо окружения и дайте серверу два правила перенаправления.

## Направьте один сервис на свою машину

**Действие перенаправления** отправляет подходящий запрос на другой хост и порт и возвращает ответ. Маршруты создают два
ожидания: одно перенаправляет `/api/inventory/` на вашу машину по HTTP, а второе, с более низким приоритетом,
перенаправляет всё остальное в окружение по HTTPS. Сначала проверяется более высокий приоритет, так что ваш сервис
получает свои запросы, а универсальное правило — остальные.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.matchers.TimeToLive;
import org.mockserver.matchers.Times;
import org.mockserver.model.HttpForward;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

// the inventory service: to the copy in your debugger
mockServer
    .when(request().withPath("/api/inventory/.*"), Times.unlimited(), TimeToLive.unlimited(), 10)
    .forward(forward().withHost("127.0.0.1").withPort(8080).withScheme(HttpForward.Scheme.HTTP));

// everything else: to the test environment
mockServer
    .when(request().withPath("/.*"))
    .forward(forward().withHost("shop-qa.example.com").withPort(443).withScheme(HttpForward.Scheme.HTTPS));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// the inventory service: to the copy in your debugger
await mockServer.mockAnyResponse({
  httpRequest: { path: '/api/inventory/.*' },
  httpForward: { host: '127.0.0.1', port: 8080, scheme: 'HTTP' },
  priority: 10,
});

// everything else: to the test environment
await mockServer.mockAnyResponse({
  httpRequest: { path: '/.*' },
  httpForward: { host: 'shop-qa.example.com', port: 443, scheme: 'HTTPS' },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward

mock_server = MockServerClient("localhost", 1080)

# the inventory service: to the copy in your debugger
mock_server.when(HttpRequest(path="/api/inventory/.*"), priority=10).forward(
    HttpForward(host="127.0.0.1", port=8080, scheme="HTTP")
)

# everything else: to the test environment
mock_server.when(HttpRequest(path="/.*")).forward(
    HttpForward(host="shop-qa.example.com", port=443, scheme="HTTPS")
)
```

**REST API**

```bash status=201
# the inventory service: to the copy in your debugger
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/api/inventory/.*" },
  "httpForward": { "host": "127.0.0.1", "port": 8080, "scheme": "HTTP" },
  "priority": 10
}'

# everything else: to the test environment
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/.*" },
  "httpForward": { "host": "shop-qa.example.com", "port": 443, "scheme": "HTTPS" }
}'
```

<!-- /tabs -->

Оба отвечают любое число раз, пока работает сервер. Каждый запрос по пути записывается, так что дашборд
(`/mockserver/dashboard`) показывает, что браузер отправил какому сервису, а тест может это проверить ([Верификация
проксированных запросов](../../../guide/proxy-verification.md)). Control plane остаётся по адресу `/mockserver/` и никогда не
перенаправляется.

Запустите сервер из образа или бинарного файла, как в [Быстром старте](../../../guide/getting-started.md), прежде чем создавать
правила: запуска из скрипта Node.js нет. Чтобы направить больше сервисов, добавьте правило на каждый префикс пути; чтобы
сменить отлаживаемый сервис, очистите его правило ([Очистка и сброс](clearing-and-resetting.md)) и добавьте другое.

### Маршруты в конфигурации

Те же маршруты можно зафиксировать при запуске, без ожидания, как [отображения proxyPass](configuration.md): каждое
перенаправляет префикс пути на целевой URL, побеждает первый подходящий префикс, а ожидания проверяются первыми, так что
тест всё равно может замокать отдельный вызов.

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_PROXY_PASS='[{"pathPrefix": "/api/inventory/", "targetUri": "http://host.docker.internal:8080/api/inventory/"}, {"pathPrefix": "/", "targetUri": "https://shop-qa.example.com/"}]' \
  quay.io/oxidestack/mock-server:9.2.1
```

## Мокайте часть вызовов, остальное пропускайте

Ожидание-перенаправление на каждый маршрут точно говорит, куда идёт каждый запрос. Когда большинство запросов должно
просто доходить до настоящего сервиса, пишите ожидания только для вызовов, которые хотите изменить, и пусть сервер
проксирует каждый запрос, не подошедший ни под одно ожидание. Делает ли он это, определяет **режим работы**:

| Режим | Запрос, подходящий под ожидание | Запрос, не подходящий ни под что | Для |
| --- | --- | --- | --- |
| `SIMULATE` | получает действие ожидания | `404 Not Found` | теста только по ожиданиям |
| `SPY` | получает действие ожидания | проксируется на названный в нём хост и записывается | мока нескольких вызовов с пропуском остальных |
| `CAPTURE` | получает действие ожидания | проксируется на названный в нём хост и записывается | записи всего трафика, обычно без ожиданий, для последующего воспроизведения |

`SPY` и `CAPTURE` ведут себя одинаково; название говорит о том, что вы собираетесь делать. Все три задают одно свойство,
`attemptToProxyIfNoMatchingExpectation`, которое по умолчанию включено, так что новый сервер находится в режиме `SPY`.
Запрос приходит на сервер как прокси-запрос (через настройку прокси клиента, туннель `CONNECT` или SOCKS), когда называет
другой хост; запросу, адресованному самому серверу, идти некуда, и он получает `404` в любом режиме. Проброс портов
(`proxyRemoteHost`) и отображения proxyPass перенаправляют в любом режиме, включая `SIMULATE`.

Режим можно менять в любой момент, без перезапуска:

<!-- tabs -->

**Java**

```java
import org.mockserver.mock.MockMode;

mockServer.setMode(MockMode.SIMULATE);
```

**JavaScript**

```javascript
await mockServer.setMode('SIMULATE');
```

**Python**

```python
from mockserver import MockMode

mock_server.set_mode(MockMode.SIMULATE)
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/mode?mode=SIMULATE"
```

<!-- /tabs -->

Сервер отвечает режимом, в котором находится теперь; неизвестный режим получает `400`. Текущий режим можно запросить в
любой момент:

```bash
curl -s http://localhost:1080/mockserver/mode
```

```json
{"mode":"SIMULATE","proxyUnmatchedRequests":false}
```

`proxyUnmatchedRequests` говорит, проксируются ли несопоставленные запросы: `true` в `SPY` и `CAPTURE`. `GET` сообщает
режим, заданный последним, пока свойство с ним согласуется; `PUT /mockserver/configuration` тоже может изменить
свойство. То, что записал `CAPTURE`, возвращается в виде ожиданий, готовых к воспроизведению ([Запись и
воспроизведение](../../../guide/record-and-replay.md)).
