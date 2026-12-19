# Пересылка запросов

<!-- languages:begin -->
[English](../../../guide/forward-actions.md) · **Русский** · [中文](../../zh/guide/forward-actions.md) · [Español](../../es/guide/forward-actions.md)
<!-- languages:end -->
<!-- translation of docs/guide/forward-actions.md: 2373b5509ce0 -->

Действие пересылки отправляет подошедший запрос другому сервису и возвращает ответ этого сервиса. Используйте его, чтобы
мокировать часть конечных точек сервиса, пока остальные обращаются к настоящему, направить запрос в другое окружение или
изменить запрос либо ответ по пути. Эта страница описывает пересылку как есть, с изменениями, через шаблон и с запасным
вариантом на случай сбоя сервиса.

```mermaid
sequenceDiagram
    accTitle: Действие пересылки передаёт запрос настоящему сервису
    participant C as Тестируемый код
    participant M as mock-server
    participant R as inventory.svc:8080
    C->>M: GET /inventory/42
    Note over M: подходит ожидание с действием пересылки
    M->>R: GET /inventory/42 (изменённый, если так сказано в действии)
    R-->>M: 200 OK
    M-->>C: 200 OK (изменённый, если так сказано в действии)
```

В примерах запросы к складу из раздела [Начало работы](getting-started.md) отправляются настоящему сервису склада, который
работает по адресу `inventory.svc:8080`. Сервер записывает пересланные запросы вместе с полученными ответами, так что их
можно [проверять](verification.md) и [получать](debugging.md) как любые другие.

## Переслать запрос как он пришёл

`httpForward` задаёт `host`, `port` и `scheme` (`HTTP` или `HTTPS`, по умолчанию `HTTP`), куда отправить запрос. Запрос уходит
без изменений: тот же метод, путь, параметры запроса, заголовки и тело.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.model.HttpForward;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/.*"))
    .forward(
        forward()
            .withHost("inventory.svc")
            .withPort(8080)
            .withScheme(HttpForward.Scheme.HTTP)
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ path: '/inventory/.*' })
  .forward({ host: 'inventory.svc', port: 8080, scheme: 'HTTP' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/.*")
).forward(
    HttpForward(host="inventory.svc", port=8080, scheme="HTTP")
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/.*" },
  "httpForward": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
}'
```

<!-- /tabs -->

Дайте ожиданию, которое само отвечает на один товар, более высокий приоритет, и этот товар будет мокироваться, а все
остальные пойдут к настоящему сервису ([Порядок сопоставления](creating-expectations.md)). Пересылка, цель которой ведёт
обратно на этот же сервер, где запрос снова подходит под ту же пересылку, останавливается после `forwardLoopMaxHops` шагов
(10) с ответом об ошибке, который так и говорит ([Конфигурация](configuration.md)).

Запрос, которому не соответствует ни одно ожидание и у которого в заголовке `Host` указан другой хост, а не этот сервер,
проксируется на этот хост; хост, который не удаётся разрешить, получает `502`. Запуск сервера в роли прокси описан в
разделе [Начало работы с проксированием](proxy.md).

## Изменить запрос или ответ

`httpOverrideForwardedRequest` пересылает изменённый запрос. Его `requestOverride` содержит заменяемые поля в виде полей
сопоставителя запроса, а `socketAddress` — куда отправить; `responseOverride` содержит поля, которые нужно заменить в
ответе. Этот пример отправляет запросы остатков на новый путь сервиса и помечает ответ:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpOverrideForwardedRequest.forwardOverriddenRequest;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.model.SocketAddress;

mockServer
    .when(request().withPath("/inventory/42"))
    .forward(
        forwardOverriddenRequest(
            request()
                .withPath("/v2/stock/42")
                .withSocketAddress("inventory.svc", 8080, SocketAddress.Scheme.HTTP),
            response().withHeader("X-Served-By", "inventory-v2")
        )
    );
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .forward({
    requestOverride: {
      path: '/v2/stock/42',
      socketAddress: { host: 'inventory.svc', port: 8080, scheme: 'HTTP' },
    },
    responseOverride: { headers: { 'X-Served-By': ['inventory-v2'] } },
  });
```

**Python**

```python
from mockserver import HttpOverrideForwardedRequest, SocketAddress

mock_server.when(HttpRequest(path="/inventory/42")).forward(
    HttpOverrideForwardedRequest(
        request_override=HttpRequest(
            path="/v2/stock/42",
            socket_address=SocketAddress(host="inventory.svc", port=8080, scheme="HTTP"),
        ),
        response_override=HttpResponse(headers={"X-Served-By": ["inventory-v2"]}),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "path": "/v2/stock/42",
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "responseOverride": { "headers": { "X-Served-By": ["inventory-v2"] } }
  }
}'
```

<!-- /tabs -->

Поля, которые переопределение не называет, сохраняют значения запроса или ответа; заголовки, названные в переопределении,
заменяют заголовки с тем же именем. Без `socketAddress` запрос уходит на хост, названный в его заголовке `Host`, поэтому
переопределение может менять и только этот заголовок: `"headers": { "Host": ["inventory.svc:8080"] }`. В JSON `httpRequest`
и `httpResponse` принимаются как другие имена для `requestOverride` и `responseOverride`.

### Добавить, заменить или удалить части

`requestModifier` и `responseModifier` правят запрос и ответ, а не заменяют поля: они добавляют (`add`), заменяют
(`replace`) и удаляют (`remove`) заголовки и cookie (а для запроса ещё и параметры запроса) и переписывают `path` запроса
регулярным выражением и подстановкой. `replace` меняет только то, что в запросе или ответе уже есть: имя, которого там нет,
не добавляется.

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "requestModifier": {
      "path": { "regex": "^/inventory/(.+)$", "substitution": "/v2/stock/$1" },
      "headers": {
        "add": { "X-Caller": ["checkout-tests"] },
        "replace": { "Authorization": ["Bearer test-token"] },
        "remove": ["Cookie"]
      },
      "queryStringParameters": { "add": { "warehouse": ["LON"] } }
    },
    "responseModifier": {
      "headers": { "remove": ["Set-Cookie"] }
    }
  }
}
```

Сначала применяется переопределение, затем модификатор, поэтому модификатор может править то, что задало переопределение.

Заголовок, в имени или значении которого есть возврат каретки, перевод строки или байт NUL, нельзя записать в запрос: значение
начало бы другой заголовок. Пересылка пишет в журнал ERROR `exception encoding request` и отправляет только строку запроса, без
заголовков и без тела, как это делает MockServer.

### Построить ответ из настоящего

`responseTemplate` в переопределении формирует ответ шаблоном Velocity или Mustache, который читает и исходный `request`, и
`response` сервиса ([Шаблоны ответов](response-templates.md)). Шаблон должен выдать ответ в виде JSON:

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "responseTemplate": {
      "templateType": "VELOCITY",
      "template": "{ \"statusCode\": $response.statusCode, \"headers\": { \"X-Requested-Path\": [ \"$!request.path\" ] }, \"body\": \"in stock: $!response.body\" }"
    }
  }
}
```

Шаблон, выдающий что-то, что не является ответом, получает `500` с причиной.

## Построить пересылаемый запрос шаблоном

`httpForwardTemplate` формирует запрос для отправки шаблоном Velocity или Mustache, который читает полученный запрос.
Сформированный запрос уходит на хост, названный в его заголовке `Host`, или на его `socketAddress`. Этот пример убирает
префикс `/legacy` из каждого пути:

```json expectation
{
  "httpRequest": { "path": "/legacy/.*" },
  "httpForwardTemplate": {
    "templateType": "VELOCITY",
    "template": "{ \"method\": \"$!request.method\", \"path\": \"$!request.path.substring(7)\", \"headers\": { \"Host\": [ \"inventory.svc:8080\" ] } }",
    "responseOverride": { "headers": { "X-Rewritten": ["true"] } }
  }
}
```

Шаблон пересылки может нести также `responseOverride` и `responseModifier`, применяемые к ответу, как описано выше, и
`delay`. Шаблонам `JAVASCRIPT` нужен движок JavaScript, которого у этого сервера нет: такое ожидание отвечает `500`.

## Задержать пересланный ответ

Каждое действие пересылки принимает `delay`, фиксированную или взятую из распределения, как и [у ответа](response-actions.md),
чтобы добавить задержку настоящему сервису:

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "delay": { "timeUnit": "MILLISECONDS", "distribution": { "type": "LOG_NORMAL", "median": 200, "p99": 800 } }
  }
}
```

## Ответить запасным ответом при сбое сервиса

`httpForwardWithFallback` пересылает, как `httpForward`, и отвечает `fallbackResponse`, когда сервис отвечает одним из
`fallbackOnStatusCodes` (по умолчанию от `500` до `599`) или, при `fallbackOnTimeout` (по умолчанию `true`), когда он
недоступен или не отвечает вовремя. Используйте это, чтобы продолжать работу с сервисом, который иногда недоступен, или
чтобы проверить, что тестируемый код делает с ответом из кэша. (Сброс удаляет созданные выше пересылки, которые иначе
сработали бы первыми.)

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpForwardWithFallback": {
    "httpForward": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" },
    "fallbackResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3, \"cached\": true}" },
    "fallbackOnStatusCodes": [502, 503, 504],
    "fallbackOnTimeout": true
  }
}'
```

`inventory.svc` отсюда недоступен, поэтому отвечает запасной ответ:

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku": "42", "inStock": 3, "cached": true}
```

## Пусть решает код

Пересылку может решать и функция в вашем тесте (замыкание-обратный вызов) или плагин обратного вызова, загруженный
сервером: [Обратные вызовы](callbacks.md). Чтобы внедрять сбои в пересылаемый трафик, см.
[Хаос-тестирование](chaos-testing.md); чтобы отправлять копии запроса ещё и другим сервисам, см.
[Действия до и после](before-and-after-actions.md).

## Справочник

| Действие | Поля |
| --- | --- |
| `httpForward` | `host`, `port`, `scheme` (`HTTP`, `HTTPS`), `delay` |
| `httpOverrideForwardedRequest` | `requestOverride` (или `httpRequest`) с `socketAddress`, `requestModifier`, `responseOverride` (или `httpResponse`), `responseModifier`, `responseTemplate`, `delay` |
| `httpForwardTemplate` | `templateType` (`VELOCITY`, `MUSTACHE`), `template`, `responseOverride`, `responseModifier`, `delay` |
| `httpForwardWithFallback` | `httpForward`, `fallbackResponse`, `fallbackOnStatusCodes`, `fallbackOnTimeout`, `delay` |

Модификатор:

| Поле | Содержит |
| --- | --- |
| `path` | `regex` и `substitution` (`$1` для первой группы); только запрос |
| `headers`, `cookies`, `queryStringParameters` | `add` (имя — значения), `replace` (имя — значения), `remove` (список имён); параметры запроса только для запроса |
