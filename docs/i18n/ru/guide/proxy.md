# Начало работы с проксированием

<!-- languages:begin -->
[English](../../../guide/proxy.md) · **Русский** · [中文](../../zh/guide/proxy.md) · [Español](../../es/guide/proxy.md)
<!-- languages:end -->
<!-- translation of docs/guide/proxy.md: 62a84392988e -->

mock-server может стоять как прокси между вашим кодом и настоящими сервисами, которые тот вызывает. Каждый запрос
проходит к настоящему сервису, а сервер записывает запрос и вернувшийся ответ. После этого можно увидеть, что ваш код
действительно отправляет, проверить это в тесте и превратить запись в ожидания, отвечающие без настоящего сервиса. На этой
странице сервер один раз ставится на путь запросов, и по очереди разбирается каждое из этих применений.

```mermaid
sequenceDiagram
    accTitle: mock-server как прокси между тестируемым кодом и сервисом склада
    accDescr: Код отправляет запрос в mock-server, тот пересылает его настоящему сервису склада, записывает запрос и ответ и передаёт ответ обратно.
    participant C as Тестируемый код
    participant M as mock-server
    participant I as Сервис склада
    C->>M: GET /inventory/42
    Note over M: ни одно ожидание не подходит
    M->>I: GET /inventory/42
    I-->>M: 200 OK, остаток на складе
    Note over M: записывает запрос и ответ
    M-->>C: 200 OK, остаток на складе
```

Примеры на этой странице и на других страницах о проксировании строятся вокруг одного сервиса заказов. Он спрашивает у
сервиса склада, сколько единиц товара есть в наличии (`GET /inventory/42`); здесь между ними стоит mock-server.

## Запуск сервера и сервиса для проксирования

Запустите сервер, как в [Начале работы](getting-started.md):

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.4.1
```

Один порт, `1080`, принимает всё: запросы для мокирования, запросы для проксирования и запросы control plane под
`/mockserver/` — по HTTP, HTTPS, HTTP/2 и SOCKS, так что адрес, который ваш код использует как прокси, — тот же, на который
ваши тесты отправляют ожидания.

Чтобы пройти примеры без настоящего сервиса склада, запустите второй сервер на порту `8081` вместо него и дайте ему
товар 42:

```sh
docker run -d --rm --name inventory -p 8081:1080 quay.io/oxidestack/mock-server:9.4.1
curl -s -X PUT http://localhost:8081/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

Дальше `localhost:8081` — это «настоящий сервис». Со своим сервисом используйте его адрес.

## Отправка запроса через прокси

Скажите `curl` использовать сервер как HTTP-прокси и запросите у сервиса склада товар 42. Запрос доходит до сервиса через
прокси, и ответ возвращается без изменений (в проверке примеров порт 8081 никто не слушает, поэтому этот блок там не
запускается):

```bash nocheck
curl -i -x http://localhost:1080 http://localhost:8081/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 27

{"sku": "42", "inStock": 3}
```

Ни одно ожидание не подошло под запрос, поэтому сервер переслал его хосту, названному в URL. Так по умолчанию: запрос к
другому хосту, под который не подходит ни одно ожидание, проксируется туда, а запрос, адресованный самому серверу,
получает `404 Not Found`. Недоступный хост получает `502 Bad Gateway`.

Ваш собственный код направляется на прокси так же — через его HTTP-клиент, его JVM или операционную систему, без изменения
того, что он вызывает. На одном порту работают три вида прокси:

| Вид | Как клиент к нему обращается | Что менять в клиенте |
| --- | --- | --- |
| **Веб-прокси** (HTTP и HTTPS через `CONNECT`) | настройка прокси клиента, `HTTP_PROXY` и `HTTPS_PROXY` | его настройку прокси |
| **SOCKS-прокси** (SOCKS4 и SOCKS5) | настройка SOCKS клиента, JVM или системы | его настройку SOCKS |
| **Перенаправление портов** | клиент вызывает сервер так, будто это сам сервис | его базовый URL или запись в `/etc/hosts` |

[Настройка тестируемой системы](configuring-sut.md) показывает каждый вариант для распространённых HTTP-клиентов, JVM и
macOS.

## Просмотр того, что прошло через прокси

Каждый проксированный запрос записывается вместе с полученным ответом. Получите их, каждый запрос с его ответом:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/42" }'
```

Дашборд по адресу `http://localhost:1080/mockserver/dashboard` показывает тот же трафик по мере его поступления.
Оба способа, а также экспорт трафика в виде HAR или команд `curl` описаны в
[Отладке проксируемого трафика](debugging-proxied-traffic.md); [Сетевая задержка](network-latency.md) показывает, куда ушло
время каждого запроса.

## Проверка того, что отправил ваш код

Тест может проверять проксируемые запросы точно так же, как замоканные. Эта проверка убеждается, что сервис заказов
запросил товар 42 один раз и что запрос дошёл до настоящего сервиса, а не до ожидания:

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-42", "priority": 5, "httpRequest": {"path": "/inventory/42", "headers": {"X-Stand-In": ["true"]}}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-42", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"headers": {"Host": ["localhost:1080"], "X-Stand-In": ["true"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "stand-in-42"}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "forward-42"}'
-->

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.verify.Verification.verification;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.Disposition;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1))
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// at least once and at most once, forwarded or mocked
await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

# forwarded or mocked
mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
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

Поскольку сервер записал и то, что ответил сервис склада, проверка может проверить и ответ: что сервис ответил `200` или
что его тело соответствует JSON-схеме. Об этом и о поле `disposition` рассказывает страница
[Проверка проксируемых запросов](proxy-verification.md).

## Воспроизведение без настоящего сервиса

Запись становится ожиданиями: каждый записанный запрос — это matcher запроса, а полученный на него ответ — действие.
Превратите всё, что записал прокси, в активные ожидания одним вызовом:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/recordings/promote
```

С этого момента сервер отвечает на эти запросы сам, и сервис-заменитель можно убрать:

```sh
docker stop inventory
```

[Запись и воспроизведение](record-and-replay.md) описывает запись одним вызовом, объединение записи в несколько
переиспользуемых ожиданий и экспорт в JSON или в код для вашего клиента.

## Часть запросов мокировать, остальные проксировать

Ожидания имеют приоритет над проксированием. Добавьте одно для запроса, который хотите контролировать, и все остальные
запросы по-прежнему идут к настоящему сервису. Чтобы увидеть, как сервис заказов ведёт себя, когда товара 42 нет на
складе, а все остальные товары берутся из настоящего склада:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 0}"
  },
  "priority": 10
}
```

[Изоляция одного сервиса](isolating-single-service.md) идёт дальше: направьте один сервис на копию, запущенную на вашей
машине, остальные — в общее окружение и переключайтесь между только мокированием, проксированием несовпавших запросов и
захватом всего трафика (`SIMULATE`, `SPY`, `CAPTURE`).

## Как сервер обрабатывает проксируемый трафик

### HTTPS

HTTPS-клиент отправляет `CONNECT inventory.example.com:443`, а затем говорит по TLS через туннель. Сервер сам отвечает на
TLS сертификатом для `inventory.example.com`, подписанным его собственным удостоверяющим центром (CA), так что он может
читать и записывать трафик, и открывает собственное TLS-соединение с настоящим сервисом. Клиент должен доверять этому CA.
Сервер отдаёт его вместе с настройками прокси для распространённых инструментов по адресу `/mockserver/proxyConfiguration`:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

Затем укажите его клиенту, например `curl --cacert mock-server-ca.pem -x http://localhost:1080 https://...` или
`SSL_CERT_FILE`, `NODE_EXTRA_CA_CERTS` и `REQUESTS_CA_BUNDLE` для большинства сред выполнения. Закрытый ключ встроенного CA
общеизвестен; для всего общего запустите сервер с `run --proxy-setup`, чтобы создать собственный CA ([TLS](tls.md)).

### HTTP/2

Клиент может говорить с сервером по HTTP/2 поверх TLS. По умолчанию сервер пересылает каждый запрос по HTTP/1.1; это
меняют два [свойства конфигурации](configuration.md):

| Свойство | По умолчанию | Что делает |
| --- | --- | --- |
| `forwardProxyHttp2Enabled` | `false` | запрос, пришедший по HTTP/2, пересылается по HTTP/2 |
| `forwardProxyHttp2Upgrade` | `false` | каждая пересылка по TLS предлагает сервису HTTP/2 с откатом на HTTP/1.1 |

HTTP/2 к сервису согласуется только поверх TLS; обычный HTTP всегда пересылается по HTTP/1.1. Включите
`forwardProxyHttp2Upgrade` для сервиса, который при HTTP/1.1 задерживает начало потокового ответа.

### WebSocket

Обновление до WebSocket (`Upgrade: websocket`), под которое не подходит ни одно WebSocket-ожидание, ретранслируется
настоящему сервису по `ws` или `wss`. Клиент получает ответ сервиса на рукопожатие с его заголовками `Set-Cookie` и
согласованным подпротоколом, но без заголовков уровня соединения, таких как `Keep-Alive` и `Proxy-*`; расширения вроде
сжатия через ретрансляцию не согласуются. Затем кадры идут в обе стороны, пока одна из сторон не закроет соединение.
Сервер записывает соединение и его кадры (текст, бинарные, ping, pong, close), до `webSocketProxyMaxRecordedFrames` кадров на
соединение (`1000`; `0` записывает только рукопожатие). Это относится к обновлениям HTTP/1.1 по обычным и TLS-соединениям.

Если сервис в рукопожатии выбирает подпротокол, который клиент не предлагал, ретрансляция отказывает: клиент получает
`502`. Кадр с неверным битом маски (кадры клиента замаскированы, кадры сервиса нет) не ретранслируется: отправитель
получает закрытие с кодом `1002` (ошибка протокола), другая сторона — с `1001` (уход).

### Сжатые ответы

Сервер передаёт сервису `Accept-Encoding` клиента в его порядке и с его значениями `q`, опуская кодировки, которые сам
распаковать не может: он распаковывает `gzip`, `deflate`, `snappy` и `zstd`, но не `br`. Если клиент не отправляет
`Accept-Encoding`, сервер его не добавляет, а когда ни одной из его кодировок не остаётся, у сервиса запрашивается
`identity`. Ответ, сжатый одной из этих кодировок, записывается в читаемом виде и передаётся клиенту распакованным, без
заголовка `Content-Encoding` и с заголовком `Vary` сервиса.

### Запросы от ИИ-инструментов

Помощники по программированию и ИИ-библиотеки отправляют HTTPS-запросы к API моделей и серверам MCP; [Просмотр трафика
ИИ-агентов](ai-traffic-inspection.md) показывает, как направить каждый из них через прокси.

## Куда идти дальше

| Чтобы | Читайте |
| --- | --- |
| направить HTTP-клиент, JVM или macOS на прокси | [Настройка тестируемой системы](configuring-sut.md) |
| превратить запись в ожидания или в клиентский код | [Запись и воспроизведение](record-and-replay.md) |
| проверить проксируемые запросы и полученные на них ответы | [Проверка проксируемых запросов](proxy-verification.md) |
| просмотреть, экспортировать и передать записанный трафик | [Отладка проксируемого трафика](debugging-proxied-traffic.md) |
| выяснить, куда ушло время медленного запроса | [Сетевая задержка](network-latency.md) |
| запустить один сервис локально, а остальные проксировать | [Изоляция одного сервиса](isolating-single-service.md) |
| изменить, как сервер пересылает: тайм-ауты, повторы, вышестоящие прокси | [Конфигурация](configuration.md) |
