# Обратные вызовы

<!-- languages:begin -->
[English](../../../guide/callbacks.md) · **Русский** · [中文](../../zh/guide/callbacks.md) · [Español](../../es/guide/callbacks.md)
<!-- languages:end -->
<!-- translation of docs/guide/callbacks.md: 75e3b9cf7049 -->

Обратный вызов (callback) передаёт подошедший запрос коду, и тот решает, каким будет ответ: это функция в вашем тесте
или класс в плагине обратных вызовов, который загружает сервер. Он нужен, когда ответ нельзя выразить фиксированным
ответом, [шаблоном](../../../guide/response-templates.md) или [сценарием](../../../guide/stateful-scenarios.md), например когда ему нужно состояние,
которое хранит ваш тест.

Примеры имитируют сервис склада из раздела [Начало работы](../../../guide/getting-started.md): `POST /inventory/42/reserve` списывает
одну единицу товара 42, а тест хранит остаток.

## Ответ из функции в вашем тесте

Клиенты Java, JavaScript и Python умеют зарегистрировать функцию как действие. Клиент открывает WebSocket к серверу,
сервер отправляет по нему каждый подошедший запрос и ждёт ответ функции:

```mermaid
sequenceDiagram
    accTitle: Обратный вызов-замыкание отвечает через WebSocket теста
    participant T as Ваш тест (клиент)
    participant M as mock-server
    participant C as Тестируемый код
    T->>M: открывает WebSocket обратного вызова
    T->>M: PUT /mockserver/expectation (действие: этот WebSocket)
    C->>M: POST /inventory/42/reserve
    M->>T: запрос по WebSocket
    T-->>M: 201 из вашей функции
    M-->>C: 201 Created
```

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import java.util.concurrent.atomic.AtomicInteger;
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);
AtomicInteger stock = new AtomicInteger(3);

mockServer
    .when(request().withMethod("POST").withPath("/inventory/42/reserve"))
    .respond(httpRequest ->
        stock.get() > 0
            ? response().withStatusCode(201).withBody("{\"inStock\": " + stock.decrementAndGet() + "}")
            : response().withStatusCode(409).withBody("{\"error\": \"sold out\"}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);
let stock = 3;

await mockServer.mockWithCallback(
  { method: 'POST', path: '/inventory/42/reserve' },
  (request) =>
    stock > 0
      ? { statusCode: 201, body: JSON.stringify({ inStock: --stock }) }
      : { statusCode: 409, body: '{"error": "sold out"}' }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)
stock = {"count": 3}

def reserve(request: HttpRequest) -> HttpResponse:
    if stock["count"] > 0:
        stock["count"] -= 1
        return HttpResponse(status_code=201, body=f'{{"inStock": {stock["count"]}}}')
    return HttpResponse(status_code=409, body='{"error": "sold out"}')

mock_server.when(
    HttpRequest(method="POST", path="/inventory/42/reserve")
).respond(reserve)
```

<!-- /tabs -->

Функция получает запрос в виде модели запроса клиента и возвращает ответ; она может и создавать новые ожидания, потому
что выполняется в вашем тесте, где клиент под рукой. Обратный вызов живёт, пока жив WebSocket клиента: когда процесс
теста завершается, спрашивать ожиданию некого. Действие, которое сохраняет клиент, — это `httpResponseObjectCallback`
с именем его WebSocket; создать такое действие одним лишь REST API нельзя.

Сервер хранит не более `maxWebSocketExpectations` WebSocket обратных вызовов (по умолчанию `1500`); сверх этого самые
старые заменяются ([Конфигурация](configuration.md)). В клиенте Java у каждого ожидания с обратным вызовом свой клиент
WebSocket с малым числом потоков; при большой нагрузке на один обратный вызов увеличьте
`webSocketClientEventLoopThreadCount` в JVM теста (`ConfigurationProperties.webSocketClientEventLoopThreadCount(n)`).
Это настройка клиента, поэтому сервер её игнорирует.

## Изменение пересылаемого запроса

Функция может также решать, как пересылать: она получает запрос и возвращает запрос для отправки, а необязательная
вторая функция получает отправленный запрос и пришедший ответ и возвращает ответ, который нужно отдать.

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/.*"))
    .forward(
        httpRequest -> request()
            .withPath(httpRequest.getPath().getValue().replace("/inventory/", "/v2/stock/"))
            .withHeader("Host", "inventory.svc:8080"),
        (httpRequest, httpResponse) -> httpResponse.withHeader("X-Served-By", "inventory-v2")
    );
```

**JavaScript**

```javascript
await mockServer.mockWithForwardCallback(
  { path: '/inventory/.*' },
  (request) => ({
    ...request,
    path: request.path.replace('/inventory/', '/v2/stock/'),
    headers: { ...request.headers, Host: ['inventory.svc:8080'] },
  })
);
```

**Python**

```python
def to_v2(request: HttpRequest) -> HttpRequest:
    return HttpRequest(
        method=request.method,
        path=request.path.replace("/inventory/", "/v2/stock/"),
        headers={"Host": ["inventory.svc:8080"]},
    )

def mark(request: HttpRequest, response: HttpResponse) -> HttpResponse:
    return HttpResponse(
        status_code=response.status_code,
        headers={"X-Served-By": ["inventory-v2"]},
        body=response.body,
    )

mock_server.when(HttpRequest(path="/inventory/.*")).forward(to_v2, mark)
```

<!-- /tabs -->

Клиент JavaScript принимает только функцию запроса. Для изменений, которым код не нужен, проще
[переопределение или модификатор](../../../guide/forward-actions.md), и открытое соединение им не
требуется.

## Ответ из плагина обратных вызовов

Обратный вызов класса называет класс, и сервер его запускает. Этот сервер не запускает Java: классы поставляют
**плагины обратных вызовов** — нативные или WASM-модули, собранные с `mock-server-callback-sdk`, которые экспортируют
классы по имени, так что JSON ожидания называет класс так же, как назвал бы Java-класс:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
  "httpResponseClassCallback": { "callbackClass": "com.example.inventory.ReserveCallback" }
}'
```

Запустите сервер с плагинами, перечисленными в `mockserver.callbackPlugins` (`MOCKSERVER_CALLBACK_PLUGINS`): файлы или
каталоги через `:`. Образ уже читает `/libs` и `/extensions`, поэтому смонтированный туда плагин загрузится
(статический образ загружает WASM-плагины, но не нативные):

```bash nocheck
mock-server run -p 1080 -Dmockserver.callbackPlugins=inventory-callbacks.wasm
```

Плагины загружаются при запуске, о каждом сообщается в stderr; плагин, который не загрузился, отмечается в сообщении и
пропускается. Имя класса, которое не экспортирует ни один плагин, не находится, и запросы, подходящие ожиданию,
получают `404`, как здесь, где ни один плагин не загружен:

```bash status=404
curl -i -X POST http://localhost:1080/inventory/42/reserve
```

| Действие | Класс реализует | Получает | Возвращает |
| --- | --- | --- | --- |
| `httpResponseClassCallback` | `ExpectationResponseCallback` | запрос | ответ |
| `httpForwardClassCallback` | `ExpectationForwardCallback` | запрос | запрос для пересылки |
| `httpForwardClassCallback` | `ExpectationForwardAndResponseCallback` | запрос; затем отправленный запрос и ответ | запрос для пересылки; затем ответ, который нужно отдать |

В Java их создают `.respond(callback("..."))` и `.forward(callback("..."))` (`HttpClassCallback.callback`); JSON
может отправить любой клиент. В разделе [Плагины обратных вызовов](../../../callback-plugins.md) показано, как написать
и собрать плагин и как журналируется ошибка обратного вызова; Java-лаунчер для тестов внутри JVM передаёт плагины так же
([Java-лаунчер](../../../java-launcher.md)).

## Справочник

| Действие | Создаётся | Отвечает |
| --- | --- | --- |
| `httpResponseObjectCallback` | функцией-обратным вызовом клиента (`respond(fn)`, `mockWithCallback`) | ваша функция по WebSocket клиента |
| `httpForwardObjectCallback` | обратным вызовом пересылки клиента (`forward(fn)`, `mockWithForwardCallback`) | ваши функции по WebSocket клиента |
| `httpResponseClassCallback` | `{ "callbackClass": "..." }` | класс плагина обратных вызовов |
| `httpForwardClassCallback` | `{ "callbackClass": "..." }` | класс плагина обратных вызовов |

Каждое действие-обратный вызов принимает `delay`: фиксированную или [выбираемую из распределения](../../../guide/response-actions.md).
