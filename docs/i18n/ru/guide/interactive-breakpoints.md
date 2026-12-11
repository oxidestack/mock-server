# Интерактивные точки останова

<!-- languages:begin -->
[English](../../../guide/interactive-breakpoints.md) · **Русский** · [中文](../../zh/guide/interactive-breakpoints.md) · [Español](../../es/guide/interactive-breakpoints.md)
<!-- languages:end -->
<!-- translation of docs/guide/interactive-breakpoints.md: 8c349f59cc58 -->

Точка останова удерживает обмен на полпути: запрос до того, как на него ответят или перенаправят, ответ до того, как он
записан, или отдельный кадр потока. Ваш тестовый код или дашборд видит его, а затем пропускает без изменений, меняет
или завершает. Используйте это, чтобы увидеть, что интеграция действительно отправляет, превратить хороший ответ в сбой
в выбранный вами момент или пройти поток кадр за кадром.

Примеры построены вокруг веб-магазина, код которого читает `GET /orders/7`, замоканный или перенаправленный на сервис
заказов:

```mermaid
sequenceDiagram
    accTitle: Точка останова приостанавливает ответ, пока ваш код не примет решение
    accDescr: Ваш тест регистрирует точку останова через WebSocket обратного вызова; когда запрос веб-магазина совпадает, mock-server удерживает ответ и отправляет его вашему тесту, который возвращает ответ для записи.
    participant T as Ваш тест
    participant M as mock-server
    participant W as Веб-магазин
    T->>M: открыть WebSocket обратного вызова, получить clientId
    T->>M: PUT /mockserver/breakpoint/matcher, GET /orders/.*, RESPONSE
    W->>M: GET /orders/7
    Note over M: ответ удержан
    M->>T: запрос и ответ
    T-->>M: ответ для записи, статус изменён на 503
    M-->>W: 503
```

Точки останова выключены, пока не зарегистрирована хотя бы одна, и пока их нет, ничего не стоят.

## Приостановите ответ и измените его

Клиент регистрирует точку останова с шаблоном запроса и обработчиком для каждой фазы, которую приостанавливает. Он
открывает WebSocket обратного вызова при первой точке останова и сохраняет его для остальных; каждый обработчик
запускается, когда сервер удерживает подходящий обмен. Здесь каждый ответ по заказу превращается в `503`, чтобы
посмотреть, как справится веб-магазин:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

String breakpointId = mockServer.addBreakpoint(
    request().withMethod("GET").withPath("/orders/.*"),
    request -> request,                                               // REQUEST: go on unchanged
    (request, response) -> response.withStatusCode(503).withBody("")  // RESPONSE: write this instead
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const breakpointId = await mockServer.addRequestAndResponseBreakpoint(
  { method: 'GET', path: '/orders/.*' },
  (request) => request,
  (request, response) => ({ ...response, statusCode: 503, body: '' }),
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

mock_server = MockServerClient("localhost", 1080)

def fail(request, response):
    response.status_code = 503
    response.body = ""
    return response

breakpoint_id = mock_server.add_request_and_response_breakpoint(
    HttpRequest(method="GET", path="/orders/.*"),
    lambda request: request,
    fail,
)
```

**REST API**

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "method": "GET", "path": "/orders/.*" },
  "phases": ["REQUEST", "RESPONSE"],
  "clientId": "web-shop-debugger"
}'
```

<!-- /tabs -->

Вызов REST регистрирует точку останова, и сервер отвечает `201` с её `id`:

```json
{
  "id" : "393b38c0-64b5-450d-a79c-88658861d9fb",
  "phases" : [ "REQUEST", "RESPONSE" ],
  "clientId" : "web-shop-debugger"
}
```

Однако решение по удержанному обмену принимается только через WebSocket обратного вызова, поэтому `clientId` должен
называть подключённого клиента WebSocket — языкового клиента или дашборд; клиенты подставляют его сами. Точка останова,
чей клиент не подключён, ничего не приостанавливает: запрос сразу идёт дальше.

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "GET", "path": "/orders/7" },
  "httpResponse": { "body": "{\"id\": 7, \"status\": \"shipped\"}" }
}'
curl -s http://localhost:1080/orders/7
```

То, что возвращает обработчик, определяет, что произойдёт:

| Фаза | Возврат | Эффект |
| --- | --- | --- |
| `REQUEST` | запрос как есть | на него отвечают или перенаправляют без изменений |
| `REQUEST` | изменённый запрос | отвечают или перенаправляют изменённый: добавлен заголовок, переписано тело |
| `REQUEST` | ответ | этот ответ записывается как есть, и запрос дальше не идёт |
| `RESPONSE` | ответ как есть или изменённый | этот ответ записывается |

Запрос обработчика несёт идентификатор сработавшей точки останова в заголовке `X-MockServer-BreakpointId`, так что один
клиент с несколькими точками останова может их различать.

### Какие обмены останавливаются

Шаблон принимает все поля шаблона запроса ожидания: метод, путь (регулярное выражение), заголовки, параметры запроса,
тело ([Создание ожиданий](creating-expectations.md)). Фазы `REQUEST` и `RESPONSE` приостанавливают обмены, которые
перенаправляются или проксируются, на которые отвечает совпавшее ожидание (`httpResponse`, `httpResponseTemplate`,
`httpResponseClassCallback`) или на которые отвечено `404`, потому что ничего не совпало. Точка останова `RESPONSE`
удерживает ответ, записанный одним куском; потоковый ответ вместо этого удерживается покадрово
([Пошаговая работа с потоком](#пошаговая-работа-с-потоком)).

## Приостанавливайте только нужный обмен

По умолчанию точка останова приостанавливает каждый подходящий обмен. Сузить её можно двумя видами условий, которые
задаются в шаблоне.

**Пропустить первые срабатывания.** `skipCount` пропускает указанное число совпадений, прежде чем точка останова начнёт
приостанавливать, — для третьей повторной попытки или десятого вызова цикла. Каждая точка останова считает свои
срабатывания:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "method": "GET", "path": "/orders/.*" },
  "phases": ["REQUEST"],
  "clientId": "web-shop-debugger",
  "skipCount": 2
}'
```

**Только определённые ответы.** В фазе `RESPONSE` условия `responseStatusCodeMin` и `responseStatusCodeMax`
(включительно, любое можно опустить) и `responseBodyContains` (регулярное выражение) приостанавливают только ответы,
отвечающие всем заданным условиям. На другие фазы они не влияют, поскольку там ответа ещё нет. Чтобы останавливаться
только на ошибках сервера:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/.*" },
  "phases": ["RESPONSE"],
  "clientId": "web-shop-debugger",
  "responseStatusCodeMin": 500
}'
```

Клиенты регистрируют эти условия через вызов REST или дашборд. Регистрация, которую сервер не может использовать,
отклоняется с `400` и причиной:

```bash status=400
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/.*" },
  "phases": ["RESPONSE"],
  "clientId": "web-shop-debugger",
  "responseStatusCodeMin": 500,
  "responseStatusCodeMax": 400
}'
```

```text
{"error":"'responseStatusCodeMin' must not be greater than 'responseStatusCodeMax'"}
```

Остальные отказы — отсутствующий `clientId`, отрицательный `skipCount`, `responseBodyContains`, не являющийся
корректным регулярным выражением, и несуществующая фаза (в сообщении перечислены четыре существующие).

## Пошаговая работа с потоком

Ещё две фазы удерживают потоки по одному кадру:

| Фаза | Удерживает |
| --- | --- |
| `RESPONSE_STREAM` | каждый кадр, который отправляет сервер: событие SSE, часть HTTP/1.1, сообщение gRPC с потоком от сервера, сообщение WebSocket или подписки GraphQL |
| `INBOUND_STREAM` | каждый кадр, который клиент отправляет по двустороннему соединению: WebSocket, подписка GraphQL, двунаправленный gRPC по HTTP/2 и HTTP/3 |

Они охватывают перенаправленные потоки и потоки, которые сервер генерирует из ожиданий. Обработчик потока возвращает
для каждого кадра одно из пяти действий:

| Действие | Эффект |
| --- | --- |
| `CONTINUE` | кадр идёт дальше без изменений |
| `MODIFY` | вместо кадра идёт заданное `body` |
| `DROP` | кадр отбрасывается; другая сторона его никогда не увидит |
| `INJECT` | кадр идёт дальше, за ним следует дополнительный кадр с заданным `body` |
| `CLOSE` | поток завершается на этом кадре, а удерживаемые кадры отбрасываются |

<!-- tabs -->

**Java**

```java
import java.util.EnumSet;
import org.mockserver.mock.breakpoint.BreakpointPhase;
import org.mockserver.serialization.model.StreamFrameDecisionDTO;

String streamBreakpointId = mockServer.addBreakpoint(
    request().withPath("/orders/7/events"),
    EnumSet.of(BreakpointPhase.RESPONSE_STREAM),
    frame -> new StreamFrameDecisionDTO()
        .setCorrelationId(frame.getCorrelationId())
        .setAction("DROP")
);
```

**JavaScript**

```javascript
const streamBreakpointId = await mockServer.addBreakpoint(
  { path: '/orders/7/events' },
  ['RESPONSE_STREAM'],
  null,
  null,
  (frame) => ({ action: 'DROP' }),
);
```

**Python**

```python
stream_breakpoint_id = mock_server.add_breakpoint(
    HttpRequest(path="/orders/7/events"),
    ["RESPONSE_STREAM"],
    stream_frame_handler=lambda frame: {"action": "DROP"},
)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/7/events" },
  "phases": ["RESPONSE_STREAM"],
  "clientId": "web-shop-debugger"
}'
```

<!-- /tabs -->

Кадры приходят и уходят в порядке потока: решение по одному кадру вступает в силу, когда принято решение по
предыдущему. Когда поток SSE или частями завершается, пока кадр удерживается, завершение ждёт решения по этому кадру, так
что клиент всё равно его получает. Когда поток обрывается или его клиент уходит, удерживаемые кадры отбрасываются. Для
gRPC байты `MODIFY` или `INJECT` должны быть целым кадром gRPC (1 байт флага сжатия, 4 байта длины в порядке big-endian,
сообщение): сервер передаёт их как есть.

## Из дашборда

Панель **Breakpoints** дашборда делает всё это без кода ([Дашборд](dashboard.md)). Это такой же клиент WebSocket
обратного вызова, как остальные, со своим `clientId`; она показывает, подключена ли она (зелёный), переподключается
(жёлтый) или отключена (красный); она переподключается сама, ожидая после каждой неудачи всё дольше.

- **Matchers** регистрирует точку останова по методу, шаблону пути, фазам, **Skip count** и диапазону **Min status** и
  **Max status**, а также перечисляет, удаляет и очищает точки останова. Поле области принимает операторы поиска Traffic
  (`method:POST path:/orders/* status:>=500`); **Apply scope** заполняет по ним форму, а оператор `status:` ставит
  фазу только ответа, поскольку статус появляется лишь с ответом.
- **Live Exchanges** показывает каждый удержанный запрос или ответ по мере поступления, с кнопками **Continue**,
  **Modify** (правка в виде JSON) и, для запроса, **Abort**, который отвечает веб-магазину `503`, не идя дальше.
- **Live Streams** показывает каждый удержанный кадр с направлением, потоком, порядковым номером и декодированным
  предпросмотром, с кнопками **Continue**, **Modify**, **Drop**, **Inject** и **Close**.

## Как путешествуют решения

Каждый клиент и дашборд один раз подключаются к WebSocket обратного вызова `/_mockserver_callback_websocket`, тому
самому, которым пользуются объектные обратные вызовы, и получают `clientId`. Точка останова принадлежит клиенту, который
её зарегистрировал, и её удержанные обмены идут только этому клиенту, так что несколько клиентов могут отлаживать
параллельно. Удержанный запрос или ответ отправляется клиенту как запрос (с ответом, в фазе `RESPONSE`), а клиент
отвечает запросом или ответом, как в таблице [выше](#приостановите-ответ-и-измените-его).

Удержанный кадр отправляется как `PausedStreamFrameDTO`:

| Поле | Значение |
| --- | --- |
| `correlationId` | уникален для этого кадра; ответ повторяет его |
| `streamId` | одинаков для всех кадров одного потока или соединения |
| `sequenceNumber` | место кадра в его потоке, начиная с `0` |
| `direction` | `OUTBOUND` (к клиенту) или `INBOUND` (от него) |
| `phase` | `RESPONSE_STREAM` или `INBOUND_STREAM` |
| `body` | байты кадра в Base64 (RFC 4648, без переносов строк): кадры gRPC с префиксом длины, текст или двоичные данные WebSocket, текст SSE в UTF-8 |
| `requestMethod`, `requestPath` | запрос, открывший поток, если известен |
| `breakpointId` | сработавшая точка останова |

Клиент отвечает `StreamFrameDecisionDTO`: тот же `correlationId`, `action` из пяти выше и `body` в Base64 для `MODIFY` и
`INJECT`.

### Когда сервер отпускает удержанный элемент

Клиент может попросить сообщать ему, когда сервер завершает удержание без его решения: он называет возможность
`breakpointReleased` при открытии WebSocket, в заголовке `X-MockServer-Capabilities` или параметре запроса
`capabilities` (`/_mockserver_callback_websocket?capabilities=breakpointReleased`), среди других имён через запятую.
Тогда сервер отправляет ему `BreakpointReleasedDTO` на каждый такой элемент:

| Поле | Значение |
| --- | --- |
| `correlationId` | удержанный запрос, ответ или кадр, о котором идёт речь |
| `reason` | `TIMEOUT`: решение не пришло за `breakpointTimeoutMillis`, и элемент пошёл дальше без изменений; `STREAM_ENDED`: поток, которому принадлежал удержанный кадр, завершился, и кадр отброшен |
| `message` | то же словами, например `The paused request was not resolved within the breakpoint timeout (1000 ms), so MockServer continued it unchanged.` |

Решение, которое клиент отправит потом для этого `correlationId`, игнорируется. Клиенту, не назвавшему эту возможность,
ничего не отправляется, и элемент остаётся ему предложен.

## Ограничения

- **Время.** Обмен или кадр, по которому никто не принял решение за `breakpointTimeoutMillis` (по умолчанию 30
  секунд), идёт дальше без изменений, а присланное позже решение игнорируется. Клиент, который попросил, получает
  уведомление ([Когда сервер отпускает удержанный элемент](#когда-сервер-отпускает-удержанный-элемент)).
- **Сколько.** Одновременно удерживается не более `breakpointMaxHeld` (по умолчанию `50`) обменов и кадров по всем
  фазам; сверх этого новые совпадения идут дальше без приостановки.
- **Отключения.** Когда WebSocket клиента закрывается, сервер удаляет его точки останова и пропускает всё удержанное для
  него.
- **Потоки.** Удержание обмена не блокирует ни одного потока сервера; остальной трафик обслуживается как обычно.
- **Время жизни.** Точка останова живёт, пока её не удалят, пока её клиент не отключится или пока сервер не сброшен.
- **PHP.** У клиента PHP нет точек останова: у него нет WebSocket для получения удержанных обменов.

## Справочник

| Endpoint | Тело | Ответы |
| --- | --- | --- |
| `PUT /mockserver/breakpoint/matcher` | `httpRequest`, `phases`, `clientId` и, при желании, `skipCount`, `responseStatusCodeMin`, `responseStatusCodeMax`, `responseBodyContains` | `201` с точкой останова и её `id`; `400` с причиной |
| `GET` или `PUT /mockserver/breakpoint/matchers` | нет | `200`, `{"matchers": [...]}`, каждый с полями, с которыми был зарегистрирован |
| `PUT /mockserver/breakpoint/matcher/remove` | `{"id": "..."}` | `200`, `{"status": "removed", "id": "..."}`; `404` для неизвестного id |
| `PUT /mockserver/breakpoint/matcher/clear` | нет | `200`, `{"status": "cleared", "count": 4}`, число удалённых |

Перечислите и очистите точки останова, зарегистрированные на этой странице:

```bash
curl -s http://localhost:1080/mockserver/breakpoint/matchers
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher/clear
```

У клиентов есть `listBreakpointMatchers()`, `removeBreakpointMatcher(id)` и `clearBreakpointMatchers()`
(`list_breakpoint_matchers` и так далее в Python и Ruby).

| Свойство | Переменная окружения | По умолчанию | Значение |
| --- | --- | --- | --- |
| `breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | `30000` | Сколько обмен или кадр ждёт решения, прежде чем пойти дальше без изменений. |
| `breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | `50` | Сколько обменов и кадров можно удерживать одновременно. |

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| видеть каждый запрос и ответ по мере прохождения | [Дашборд](dashboard.md) |
| отвечать на запросы своим кодом всегда, а не только при отладке | [Создание ожиданий](creating-expectations.md) |
| вызывать сбои случайно или по правилу | [Chaos-тестирование](chaos-testing.md) |
