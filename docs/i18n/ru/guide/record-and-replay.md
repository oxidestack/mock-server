# Запись и воспроизведение

<!-- languages:begin -->
[English](../../../guide/record-and-replay.md) · **Русский** · [中文](../../zh/guide/record-and-replay.md) · [Español](../../es/guide/record-and-replay.md)
<!-- languages:end -->
<!-- translation of docs/guide/record-and-replay.md: 6b2f731bf8df -->

Запишите один раз, что отвечает настоящий сервис, а затем пусть mock-server отвечает на те же запросы по записи, при
выключенном сервисе. Воспроизведённая запись быстра, работает офлайн и даёт одни и те же ответы при каждом прогоне, что бы ни
случилось с сервисом или его данными. Поскольку запись — это список обычных ожиданий, в JSON или в виде кода для вашего
клиента, её можно читать, править при изменении API и хранить в системе контроля версий рядом с тестами.

```mermaid
flowchart LR
    accTitle: Однократная запись трафика и его воспроизведение в виде ожиданий
    A[Проксировать трафик к настоящему сервису] --> B[Записанные запросы и ответы]
    B --> C[Превратить в активные ожидания]
    B --> D[Получить как JSON или клиентский код]
    D --> E[Загрузить в тесте или при запуске]
    C --> F[Воспроизвести при выключенном сервисе]
    E --> F
```

Примеры строятся вокруг сервиса заказов из [Начала работы с проксированием](proxy.md): он запрашивает у сервиса склада,
здесь это заменитель на `localhost:8081`, товар 42.

<!-- example-env: MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY=/tmp -->

## Запись сервиса одним вызовом

Сообщите серверу, где находится настоящий сервис, и он будет пересылать туда каждый запрос, под который не подходит ни одно
ожидание, и записывать запрос и ответ. Это делает один вызов retrieve с `forwardUnmatchedTo`:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&forwardUnmatchedTo=http://localhost:8081"
```

Вызов отвечает тем, что записано на данный момент, то есть пустым списком. Теперь запустите тестируемый код или ваш набор
тестов не к сервису, а к `http://localhost:1080`. Здесь его заменяют два запроса за товаром 42 (в проверке примеров порт
8081 никто не слушает, поэтому этот блок там не запускается):

```bash nocheck
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/42
```

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{"proxyRemoteHost": ""}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "priority": 5, "httpRequest": {"path": "/inventory/.*", "headers": {"X-Stand-In": ["true"]}}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/.*"}, "httpOverrideForwardedRequest": {"httpRequest": {"headers": {"Host": ["localhost:1080"], "X-Stand-In": ["true"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "stand-in"}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "forward"}'
-->

Каждый прошедший запрос теперь — **записанное ожидание**: запрос как matcher, ответ сервиса как его ответ. Запросите их:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS"
```

`forwardUnmatchedTo` принимает хост (`localhost`), хост и порт (`localhost:8081`) или URL (`https://api.example.com`,
порт 443; `http://...`, порт 80). Перед соединением сервер проверяет хост той же защитой от частных сетей и метаданных
облака, что и при любой пересылке ([Конфигурация](configuration.md)): заблокированный хост получает `403`, некорректное
значение — `400`, и ни то ни другое ничего не меняет. При включённой авторизации control plane вызову нужна роль, которой
разрешено менять ожидания.

Вызов устанавливает свойства `proxyRemoteHost` и `proxyRemotePort`, так что сервер продолжает пересылать несовпавшие запросы,
пока вы это не отключите; сброс этого не делает. Отключите, когда записано достаточно:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{ "proxyRemoteHost": "" }'
```

Любой способ поставить сервер на путь запросов записывает одинаково: настройка прокси клиента, перенаправление портов или
действие forward ([Настройка тестируемой системы](configuring-sut.md)).

## Воспроизведение записи

### Превращение в активные ожидания

Один вызов превращает запись в активные ожидания на работающем сервере:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/recordings/promote
```

Сервер отвечает `201 Created` и добавленными ожиданиями. По пути он маскирует учётные данные (заголовок `Authorization` и
другие секреты), объединяет повторяющиеся запросы (`consolidate`) и обобщает изменчивые значения (`parameterize`), как
описано в разделе [Превращение записи в переиспользуемые ожидания](#превращение-записи-в-переиспользуемые-ожидания); каждое
из ожиданий отвечает неограниченное число раз. Добавьте `?consolidate=false` или `?parameterize=false`, чтобы пропустить
шаг, и передайте matcher запроса в теле, чтобы превратить только часть записи:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/recordings/promote -d '{ "path": "/inventory/.*" }'
```

Тело запроса, записанное как JSON, сохраняется как компактный текст, который увидел сервер (`{"a":1}`),
и сопоставляется как этот текст: повторный запрос с тем же JSON, но с другими пробелами (`{ "a": 1 }`), получит 404.

Теперь сервис можно убрать. Товар 42 приходит из записи:

```bash
curl -i http://localhost:1080/inventory/42
```

### Хранение вместе с тестами

Чтобы воспроизвести в другом прогоне, сохраните запись и загрузите её там. Получите её как JSON:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON&consolidate=true" \
  -o inventory-recording.json
```

затем загрузите файл в сервер при запуске через свойство `initializationJsonPath`
([Инициализация ожиданий](initializing-expectations.md)) или отправьте его в `PUT /mockserver/expectation`, который принимает
список. Без `consolidate` каждое записанное ожидание отвечает один раз (`"times": { "remainingTimes": 1 }`) в порядке, в
котором запросы были записаны, что воспроизводит прогон в точности так, как он проходил.

Чтобы запись сохранялась на диск по мере роста, включите `persistRecordedExpectations`: сервер записывает каждое записанное
ожидание в `persistedRecordedExpectationsPath` (по умолчанию `persistedRecordedExpectations.json`) при каждой пересылке
запроса, так что перезапуск ничего не теряет ([Конфигурация](configuration.md)). Загружайте файл так же.

## Превращение записи в переиспользуемые ожидания

В исходном виде запись содержит по одному одноразовому ожиданию на запрос: пятьдесят запросов за товаром 42 — это пятьдесят
ожиданий. У вызова retrieve есть параметры, превращающие её в компактный набор; каждый выключен, пока вы его не добавите, и
каждый меняет только то, что возвращает вызов, но не то, что записано.

| Параметр | Что делает |
| --- | --- |
| `consolidate=true` | Одно ожидание на форму запроса, отвечающее неограниченное число раз. Запросы, отличающиеся только id в пути (`/inventory/42`, `/inventory/7`), становятся одним ожиданием `/inventory/{id}`; изменчивые заголовки запроса (`Authorization`, `User-Agent`, заголовки трассировки) уходят из matcher'а; запрос, получавший со временем разные ответы, воспроизводит их как последовательность. |
| `parameterize=true` | Дополнительно превращает изменчивые значения в параметрах запроса, заголовках и JSON-телах (UUID, длинные id, временные метки, JWT, длинные токены) в matcher'ы с регулярными выражениями, так что ожидание подходит следующему запросу, а не только записанному. Короткие строки, слова, булевы значения и малые числа остаются как были. |
| `repeatsAsScenarios=true` | Запрос, записанный несколько раз с разными ответами (заказ проходит `pending`, `packed`, `shipped`), становится одним ожиданием, которое воспроизводит ответы в записанном порядке, а затем продолжает отдавать последний. Запросы считаются одинаковыми, только когда одинаково всё, что содержит matcher, включая каждый заголовок; запрос, каждый раз получавший один и тот же ответ, остаётся как есть, а заголовки ответа, меняющиеся при каждом вызове, например `Date`, игнорируются. |
| `captureHeaders=X-Tenant,Accept` | Оставляет в каждом matcher'е только названные вами заголовки запроса (в любом регистре); `captureHeaders=` не оставляет ни одного. С `repeatsAsScenarios` запросы различают только эти заголовки, поэтому назовите их, когда клиент отправляет заголовок, меняющийся при каждом вызове (`traceparent`, `x-request-id`). |
| `extractBodiesLargerThan=1024` | Записывает каждое тело ответа больше этого числа байт в файл и отвечает файловым телом с его именем, так что запись с большими данными остаётся читаемой. |

Сочетайте их как нужно. Запрос, который `repeatsAsScenarios` превратил в последовательность, остаётся этой последовательностью
и при `consolidate`. Этот вызов получает записанные запросы к складу как последовательности, сопоставляя только по заголовку
`X-Tenant`, с большими телами в файлах:

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.RecordedExpectationsOptions.recordedExpectationsOptions;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

Expectation[] recorded = mockServer.retrieveRecordedExpectations(
    request().withPath("/inventory/.*"),
    recordedExpectationsOptions()
        .withRepeatsAsScenarios(true)
        .withCaptureHeaders("X-Tenant")
        .withExtractBodiesLargerThan(1024L)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const recorded = await mockServer.retrieveRecordedExpectations(
  { path: '/inventory/.*' },
  { repeatsAsScenarios: true, captureHeaders: ['X-Tenant'], extractBodiesLargerThan: 1024 },
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, RecordedExpectationsOptions

mock_server = MockServerClient("localhost", 1080)

recorded = mock_server.retrieve_recorded_expectations(
    HttpRequest(path="/inventory/.*"),
    options=RecordedExpectationsOptions()
    .with_repeats_as_scenarios()
    .with_capture_headers("X-Tenant")
    .with_extract_bodies_larger_than(1024),
)
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&repeatsAsScenarios=true&captureHeaders=X-Tenant&extractBodiesLargerThan=1024" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Тела в файлах

`extractBodiesLargerThan` пишет только в каталог, названный свойством `recordedBodyFilesDirectory`; вызов не может выбрать
другой, а без этого свойства отвечает `400`. Каждый файл называется по хэшу его содержимого (например, `3f2a…9c.json`), так
что тело хранится один раз, а файл с таким именем используется повторно или заменяется. Один вызов пишет не более 1000
файлов и 256 МБ и не начинает новых файлов после `maxFutureTimeout` (по умолчанию 90 секунд); оставшиеся после этого тела
остаются в ожиданиях. При включённой авторизации control plane вызову нужна роль, которой разрешено менять ожидания.

> [!WARNING]
> Файлы тел содержат ответы в точности как записано, включая токены и персональные данные:
> `redactSecretsInRecordedExpectations` маскирует заголовки, cookie и параметры запроса, но не тела. Держите каталог
> закрытым и проверяйте его файлы, прежде чем делиться ими или коммитить. Сервер никогда их не удаляет, даже при сбросе.
> Они доступны для чтения только пользователю, от имени которого работает сервер, так что серверу, который воспроизводит
> их от другого пользователя (скажем, в другом контейнере), их сначала нужно сделать читаемыми.

### Настройки для каждого получения

Два свойства применяют то же формирование к каждому получению без параметров запроса: `deduplicateRecordedExpectations`
сворачивает запросы, отличающиеся только сегментом-id пути, в одно ожидание `/inventory/{id}`, а `templatizeRecordedValues`
вместе с ним обобщает изменчивые значения запроса, заголовков и JSON-тела, как `parameterize`. Оба выключены по умолчанию
([Конфигурация](configuration.md)).

### Заголовки, которые запись опускает

Записанное ожидание никогда не сопоставляется по заголовкам, которые описывают лишь то, как подключался записывающий клиент:
`Content-Length`, `Connection` и названные в нём заголовки, `Keep-Alive`, `TE`, `Trailer`, `Transfer-Encoding`, `Upgrade` и
каждый заголовок `Proxy-*`, например `Proxy-Connection`, который отправляет `curl -x`. Они опускаются из каждого записанного
ожидания, в любом формате — при превращении в активные, при записи в файл или сохранении, — так что запись воспроизводится
для другого клиента. `Host` остаётся, чтобы записи двух сервисов с одинаковыми путями не смешивались; при превращении в
активные он тоже убирается, чтобы код, вызывающий mock-server напрямую, подходил под превращённые ожидания. Сами записанные
запросы сохраняют каждый заголовок.

## Экспорт записи в виде кода

Запись или активные ожидания можно получить обратно как код для вашего клиента, готовый для вставки в тест: один вызов
клиента на ожидание с нужными импортами. Задайте `format`:

| `format` | Код для |
| --- | --- |
| `java` | builder DSL клиента Java |
| `javascript` | клиента Node, `mockserver-client` (`mockAnyResponse`) |
| `python` | клиента Python, `mockserver` (`upsert`) |
| `go` | клиента Go (`Upsert`) |
| `csharp` | клиента .NET, `MockServer.Client` (`Upsert`) |
| `ruby` | клиента Ruby, gem `mockserver-client` (`upsert`) |
| `rust` | клиента Rust, крейта `mockserver-client` (`upsert`) |
| `php` | клиента PHP, `mock-server/mockserver-client` (`upsertExpectation`) |
| `json` | JSON, который читают все клиенты и сервер |

Все языки, кроме Java, встраивают JSON ожидания в вызов клиента, так что код работает с опубликованным клиентом и создаёт
то же ожидание. `type=ACTIVE_EXPECTATIONS` экспортирует активные ожидания так же.

<!-- tabs -->

**Java**

```java
import org.mockserver.model.Format;

String code = mockServer.retrieveRecordedExpectations(
    request().withPath("/inventory/42"),
    Format.JAVA
);
```

**JavaScript**

```javascript
const code = await mockServer.retrieveRecordedExpectationsAsCode('javascript', { path: '/inventory/42' });
```

**Python**

```python
code = mock_server.retrieve_recorded_expectations_as_code("python", HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java" -d '{
  "path": "/inventory/42"
}'
```

<!-- /tabs -->

Для записи выше формат Java даёт:

```java
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("GET")
                .withPath("/inventory/42")
                .withHeaders(
                        new Header("Host", "localhost:1080"),
                        new Header("User-Agent", "curl/8.7.1"),
                        new Header("Accept", "*/*")
                )
                .withSecure(false)
                .withKeepAlive(true)
                .withProtocol(Protocol.HTTP_1_1),
        Times.once(),
        TimeToLive.unlimited(),
        0
)
.respond(
        response()
                .withStatusCode(200)
                .withReasonPhrase("OK")
                .withHeaders(
                        new Header("Content-Type", "application/json"),
                        new Header("x-mockserver-response-time-ms", "13")
                )
                .withBody("{\"sku\": \"42\", \"inStock\": 3}")
);
```

В [дашборде](dashboard.md) **Library → Export** предлагает те же форматы, каждый с **Copy as code**, и строит код проверок
по записанным запросам на Java, JavaScript, Python, Go, C#, Ruby и Rust.

## Получение записанного

Сервер записывает каждый полученный запрос, проксированный или совпавший с ожиданием, и каждый ответ, который он дал или
передал дальше. Три типа получения читают их, от старых к новым, с фильтром по matcher'у запроса, переданному в теле:

| `type` | Что возвращается | `format` |
| --- | --- | --- |
| `RECORDED_EXPECTATIONS` | каждый проксированный или пересланный запрос и его ответ в виде ожидания | `json` (по умолчанию) и форматы кода выше |
| `REQUESTS` | каждый полученный запрос | `json` (по умолчанию), `log_entries`, `curl` |
| `REQUEST_RESPONSES` | каждый полученный запрос с его ответом | `json` (по умолчанию), `log_entries`, `har`, `curl` |

Параметры из раздела [Превращение записи в переиспользуемые ожидания](#превращение-записи-в-переиспользуемые-ожидания)
применяются к `RECORDED_EXPECTATIONS`.

### Получение записанных ожиданий

<!-- tabs -->

**Java**

```java
Expectation[] recorded = mockServer.retrieveRecordedExpectations(
    request().withMethod("GET").withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const recorded = await mockServer.retrieveRecordedExpectations({ method: 'GET', path: '/inventory/.*' });
```

**Python**

```python
recorded = mock_server.retrieve_recorded_expectations(HttpRequest(method="GET", path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{
  "method": "GET",
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Получение записанных запросов

<!-- tabs -->

**Java**

```java
import org.mockserver.model.HttpRequest;

HttpRequest[] requests = mockServer.retrieveRecordedRequests(
    request().withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const requests = await mockServer.retrieveRecordedRequests({ path: '/inventory/.*' });
```

**Python**

```python
recorded_requests = mock_server.retrieve_recorded_requests(HttpRequest(path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Получение запросов вместе с ответами

<!-- tabs -->

**Java**

```java
import org.mockserver.model.LogEventRequestAndResponse;

LogEventRequestAndResponse[] exchanges = mockServer.retrieveRecordedRequestsAndResponses(
    request().withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const exchanges = await mockServer.retrieveRecordedRequestsAndResponses({ path: '/inventory/.*' });
```

**Python**

```python
exchanges = mock_server.retrieve_recorded_requests_and_responses(HttpRequest(path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### Получение в виде HAR

Файл [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) открывается в инструментах разработчика браузера и других
HTTP-инструментах:

<!-- tabs -->

**Java**

```java
String har = mockServer.retrieveRecordedRequestsAndResponses(
    request().withPath("/inventory/.*"),
    Format.HAR
);
```

**JavaScript**

```javascript
const har = await mockServer.retrieveRecordedRequestsAndResponsesAsHar({ path: '/inventory/.*' });
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -d '{
  "path": "/inventory/.*"
}' -o inventory.har
```

<!-- /tabs -->

Что с этим делать, показывает [Отладка проксируемого трафика](debugging-proxied-traffic.md): дашборд, команды `curl` для
повтора одного запроса и что содержит каждый формат.
