# Ошибки и обрывы соединений

<!-- languages:begin -->
[English](../../../guide/error-actions.md) · **Русский** · [中文](../../zh/guide/error-actions.md) · [Español](../../es/guide/error-actions.md)
<!-- languages:end -->
<!-- translation of docs/guide/error-actions.md: a0a40df79246 -->

Действие-ошибка `httpError` отвечает на подошедший запрос чем-то, кроме корректного ответа: закрытым соединением,
TCP-сбросом (reset), сброшенным потоком HTTP/2 или HTTP/3 либо байтами, которые не являются HTTP. Используйте его, чтобы
проверить, справляется ли тестируемый код с зависимостью, которая ломается ниже уровня кодов состояния: его повторные
попытки, тайм-ауты и сообщения об ошибках. Для статусов ошибок (`500`, `503`) берите обычный [ответ](response-actions.md),
для сбоев всего сервиса — [Хаос-тестирование](chaos-testing.md).

В примерах ломается сервис склада из раздела [Начало работы](getting-started.md), `GET /inventory/42`.

## Закрыть соединение

`dropConnection` закрывает соединение, не отвечая. Клиент видит, что соединение оборвалось без ответа:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpError.error;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/42"))
    .error(error().withDropConnection(true));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ path: '/inventory/42' })
  .error({ dropConnection: true });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpError

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/42")
).error(
    HttpError(drop_connection=True)
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpError": { "dropConnection": true }
}'
```

<!-- /tabs -->

```bash
curl -sS http://localhost:1080/inventory/42 || echo "curl failed with exit code $?"
```

```text
curl: (52) Empty reply from server
```

Добавьте `delay`, фиксированную или [взятую из распределения](response-actions.md), чтобы сначала удерживать соединение
открытым, как сделал бы сервис, который зависает, а потом сдаётся. Клиент с более коротким тайм-аутом сдастся до закрытия:

```json expectation
{
  "httpRequest": { "path": "/inventory/7" },
  "httpError": { "dropConnection": true, "delay": { "timeUnit": "SECONDS", "value": 5 } }
}
```

## Сбросить соединение

`resetConnection` отвечает TCP-сбросом, как это делает упавший сервер или обрывающий соединение балансировщик. Клиент
видит «connection reset by peer» (`ECONNRESET`), а не конец потока:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/9" },
  "httpError": { "resetConnection": true }
}'
curl -sS http://localhost:1080/inventory/9 || echo "curl failed with exit code $?"
```

```text
curl: (56) Recv failure: Connection reset by peer
```

| Транспорт | Что происходит |
| --- | --- |
| HTTP/1.1, с TLS или без | соединение сбрасывается, без предварительного сообщения о закрытии TLS |
| HTTP/2 | сбрасывается всё TCP-соединение, поэтому остальные запросы по нему тоже падают; чтобы провалить только один запрос, используйте [`streamError`](#сброс-одного-потока-http2-или-http3) |
| HTTP/3 | QUIC работает поверх UDP, где сброса нет: QUIC-соединение сразу закрывается с `H3_INTERNAL_ERROR` |
| прокси сервера (туннель HTTPS `CONNECT` или SOCKS) | сбрасывается собственное соединение клиента с сервером |

`resetConnection` главнее `streamError` и `dropConnection`. Заданные рядом `responseBytes` записываются первыми, но сброс
отбрасывает то, что клиент ещё не прочитал, так что они могут не дойти. Сбой WireMock `CONNECTION_RESET_BY_PEER`
[импортируется](importing-expectations.md) как `resetConnection`.

## Отправить байты, которые не являются ответом

`responseBytes` в base64 записываются в соединение как есть, вместо ответа: обрезанный ответ, искажённая строка статуса,
случайные байты. Этот обещает 100 байт тела, отправляет 4 и закрывает соединение:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/export" },
  "httpError": {
    "responseBytes": "SFRUUC8xLjEgMjAwIE9LDQpDb250ZW50LUxlbmd0aDogMTAwDQoNCjQyLDM=",
    "dropConnection": true
  }
}'
curl -sS http://localhost:1080/inventory/export || echo "curl failed with exit code $?"
```

```text
42,3
curl: (18) transfer closed with 96 bytes remaining to read
```

Без `dropConnection` соединение остаётся открытым после этих байтов и закрывается позже, как любое простаивающее; следующий
запрос по нему обрабатывается как обычно. Клиент, который обращается к серверу через его прокси `CONNECT` или SOCKS,
получает те же байты. Сырые байты уходят только по HTTP/1.1: запрос по HTTP/2 их не получает, и его поток остаётся без
ответа, а при `dropConnection` сбрасывается только этот поток.

## Сброс одного потока HTTP/2 или HTTP/3

`streamError` сбрасывает только поток подошедшего запроса с указанным кодом ошибки: `RST_STREAM` в HTTP/2 или
`RESET_STREAM` в HTTP/3. Остальные запросы по тому же соединению продолжают работать. По HTTP/1.1, где потоков нет,
соединение закрывается, как при `dropConnection`. `streamError` главнее `dropConnection`.

```json expectation
{
  "httpRequest": { "path": "/inventory/42/history" },
  "httpError": { "streamError": 7 }
}
```

| Протокол | Имя | Код |
| --- | --- | --- |
| HTTP/2 | `NO_ERROR` | 0 |
| HTTP/2 | `PROTOCOL_ERROR` | 1 |
| HTTP/2 | `INTERNAL_ERROR` | 2 |
| HTTP/2 | `REFUSED_STREAM` | 7 |
| HTTP/2 | `CANCEL` | 8 |
| HTTP/2 | `ENHANCE_YOUR_CALM` | 11 |
| HTTP/2 | `HTTP_1_1_REQUIRED` | 13 |
| HTTP/3 | `H3_INTERNAL_ERROR` | 258 (`0x102`) |
| HTTP/3 | `H3_REQUEST_REJECTED` | 267 (`0x10b`) |
| HTTP/3 | `H3_REQUEST_CANCELLED` | 268 (`0x10c`) |

## Ответить до конца загрузки

Чтобы ответить и закрыть соединение, пока клиент ещё отправляет тело, как делает сервер, отклоняющий большую загрузку,
задайте `respondBeforeBody` в сопоставителе запроса и ответьте ответом или ошибкой
([Сопоставители запросов](request-matchers.md)).

## Справочник

| Поле `httpError` | Что делает |
| --- | --- |
| `dropConnection` | закрыть соединение (или, по HTTP/2 с `responseBytes`, сбросить поток) |
| `resetConnection` | сбросить TCP-соединение; главнее остальных |
| `responseBytes` | байты в base64, записываемые вместо ответа; только HTTP/1.1 |
| `streamError` | сбросить поток запроса HTTP/2 или HTTP/3 с этим кодом; главнее `dropConnection` |
| `delay` | подождать, прежде чем делать что-либо из этого |

В Java: `error().withDropConnection(true)`, `.withResetConnection(true)`, `.withResponseBytes(bytes)`,
`.withStreamError(code)`, `.withDelay(...)`; в Python `HttpError(drop_connection=..., reset_connection=...,
response_bytes=..., stream_error=..., delay=...)`.
