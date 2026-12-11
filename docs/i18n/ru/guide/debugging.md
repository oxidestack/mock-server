# Логирование и отладка

<!-- languages:begin -->
[English](../../../guide/debugging.md) · **Русский** · [中文](../../zh/guide/debugging.md) · [Español](../../es/guide/debugging.md)
<!-- languages:end -->
<!-- translation of docs/guide/debugging.md: d37090a88949 -->

Когда тест не получает ожидаемый ответ, сервер может показать, что у него есть и что он видел: свои ожидания,
полученные запросы и то, что на них ответил, свой журнал, счётчики и конфигурацию. Эта страница показывает, как читать
каждое из них из теста или через `curl` и как задать уровень журнала.

- Запрос, не подошедший ни под одно ожидание: его разбирает [Диагностика сопоставления](../../../guide/troubleshooting-matching.md).
- Любой другой симптом (`502`, сбой TLS, пустой дашборд): первый шаг указан в разделе [Диагностика](troubleshooting.md).
- Чтобы смотреть, а не вызывать: [Дашборд](dashboard.md) показывает журнал, ожидания и запросы вживую.

## Примеры на этой странице

Примеры следуют сервису склада из раздела [Начало работы](../../../guide/getting-started.md): одно ожидание для товара 42 и два
запроса, один из которых оно обслуживает, а другой нет.

```bash status=201,200,404
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "inventory-42",
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "httpResponse": {"statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}"},
  "metadata": {"owner": "team-inventory"}
}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null http://localhost:1080/inventory/41
```

В клиентских примерах используется клиент, созданный один раз:

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.log.model.LogEntry;
import org.mockserver.mock.Expectation;
import org.mockserver.mock.ExpectationFilter;
import org.mockserver.model.Format;
import org.mockserver.model.HttpRequest;
import org.mockserver.model.LogEventRequestAndResponse;
import static org.mockserver.model.HttpRequest.request;

MockServerClient client = new MockServerClient("localhost", 1080);
```

**JavaScript**

```javascript
const client = require('mockserver-client').mockServerClient("localhost", 1080);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/status
```

<!-- /tabs -->

## Что можно получить

Всё, кроме метрик и конфигурации, приходит из `PUT /mockserver/retrieve` с параметром `type`; его тело — необязательный
матчер запроса, и возвращаются только записи для подходящих запросов.

| Что | Запрос | Java-клиент | Возвращает |
| --- | --- | --- | --- |
| [Активные ожидания](#получение-активных-ожиданий) | `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` | `retrieveActiveExpectations(...)` | ожидания в порядке сопоставления |
| [Записанные ожидания](#получение-записанных-ожиданий) | `PUT /mockserver/retrieve?type=RECORDED_EXPECTATIONS` | `retrieveRecordedExpectations(...)` | ожидания, созданные из проксированного трафика |
| [Записанные запросы](#получение-записанных-запросов) | `PUT /mockserver/retrieve?type=REQUESTS` | `retrieveRecordedRequests(...)` | запросы |
| [Запросы и ответы](#получение-записанных-запросов-и-ответов) | `PUT /mockserver/retrieve?type=REQUEST_RESPONSES` | `retrieveRecordedRequestsAndResponses(...)` | пары запрос-ответ или HAR |
| [Журнал](#получение-записанного-журнала) | `PUT /mockserver/retrieve?type=LOGS` | `retrieveLogMessagesArray(...)` | сообщения журнала |
| [Метрики](#получение-метрик) | `PUT /mockserver/retrieve?type=METRICS`, `GET /mockserver/metrics` | `retrieveMetrics()` | счётчики в JSON; текст Prometheus |
| [Конфигурация](#получение-и-обновление-конфигурации) | `GET /mockserver/configuration` | `retrieveConfiguration()` | JSON |

- **По id ожидания.** Вместо матчера запроса тело `{"id": "inventory-42"}` (или метод клиента `...ById`) сужает ответ,
  как при [очистке](clearing-and-resetting.md) или [проверке](../../../guide/verification.md): `ACTIVE_EXPECTATIONS` возвращает только
  это ожидание, а остальные типы — записи для запросов, которые оно обслуживает. Неизвестный id получает ответ `400` с
  текстом `No expectation found with id ...`.
- **Размер.** Результат retrieve целиком собирается в памяти и намного больше тел, которые содержит: тело встречается в
  записи журнала несколько раз, а каждый байт, не являющийся печатным текстом, занимает шесть символов. Получайте
  меньше с более узким матчером, [очищайте](clearing-and-resetting.md) журнал или храните меньше с помощью
  [`maxLogEntries`](configuration.md), [`maxEventLogSizeInBytes`](configuration.md) или
  [`maxLoggedBodyBytes`](configuration.md). Очень большой retrieve может занять столько памяти, сколько позволяет
  контейнер.
- **Формат.** `format=` выбирает вид: `JSON` (по умолчанию), `LOG_ENTRIES` для структурированных записей журнала, `HAR`
  для запросов и ответов или язык программирования для ожиданий ([как код](#как-код)).

## Получение активных ожиданий

Ожидания, по которым отвечает сервер, в порядке, в котором он их перебирает: сначала с высшим приоритетом, затем более
старые.

### Все или для одного запроса

<!-- tabs -->

**Java**

```java
Expectation[] all = client.retrieveActiveExpectations(null);
Expectation[] forItem42 = client.retrieveActiveExpectations(request().withMethod("GET").withPath("/inventory/42"));
Expectation[] byId = client.retrieveActiveExpectationsById("inventory-42");
```

**JavaScript**

```javascript
client.retrieveActiveExpectations({}).then(console.log);
client.retrieveActiveExpectations({method: "GET", path: "/inventory/42"}).then(console.log);
client.retrieveActiveExpectationsById("inventory-42").then(console.log);
```

**Python**

```python
all_expectations = client.retrieve_active_expectations()
for_item_42 = client.retrieve_active_expectations(HttpRequest(method="GET", path="/inventory/42"))
by_id = client.retrieve_active_expectations_by_id("inventory-42")
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS' \
  -d '{"method": "GET", "path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS' -d '{"id": "inventory-42"}'
```

<!-- /tabs -->

Матчер запроса возвращает каждое ожидание, чей матчер подходит этому запросу, часто не одно; id возвращает ровно одно.

### По метаданным, неиспользуемые или постранично

Параметры запроса сужают `ACTIVE_EXPECTATIONS` дальше; ожидание должно пройти все заданные:

- `metadataKey` вместе с `metadataValue` или `metadataJsonPath`: ожидания, чьи
  [метаданные](creating-expectations.md) совпадают. Текстовое значение сравнивается как текст, любое другое — как JSON.
- `unmatched=true`: ожидания, под которые не подошёл ни один запрос с момента создания или последнего изменения; так
  находят моки, которые ваши тесты больше не используют. У каждого сервера свой счётчик.
- `offset` и `limit`: одна страница. Порядок (приоритет, затем возраст) сохраняется, пока ожидания не меняются.
  `RECORDED_EXPECTATIONS` тоже их принимает, в порядке поступления запросов.

<!-- tabs -->

**Java**

```java
Expectation[] owned = client.retrieveActiveExpectationsByMetadata("owner", "team-inventory");
Expectation[] unused = client.retrieveUnmatchedExpectations();
Expectation[] secondPage = client.retrieveActiveExpectations(null,
    ExpectationFilter.expectationFilter().withOffset(50).withLimit(50));
Expectation[] recordedPage = client.retrieveRecordedExpectations(null, 50, 50);
```

**JavaScript**

```javascript
client.retrieveActiveExpectationsByMetadata("owner", "team-inventory").then(console.log);
client.retrieveUnmatchedExpectations().then(console.log);
client.retrieveActiveExpectations({}, {offset: 50, limit: 50}).then(console.log);
client.retrieveRecordedExpectations({}, 50, 50).then(console.log);
```

**Python**

```python
from mockserver.models import ExpectationFilter

owned = client.retrieve_active_expectations_by_metadata("owner", "team-inventory")
unused = client.retrieve_unmatched_expectations()
second_page = client.retrieve_active_expectations(None, ExpectationFilter().with_offset(50).with_limit(50))
recorded_page = client.retrieve_recorded_expectations(None, offset=50, limit=50)
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&metadataKey=owner&metadataValue=team-inventory'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&unmatched=true'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&offset=50&limit=50'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&offset=50&limit=50'
```

<!-- /tabs -->

### Как код

`format=JAVA` превращает ожидания в код, который создаёт их заново и готов к вставке в тест:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=JAVA' \
  -d '{"path": "/inventory/42"}'
```

```text
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("GET")
                .withPath("/inventory/42"),
        Times.unlimited(),
        TimeToLive.unlimited(),
        0
)
.withId("inventory-42")
.withMetadata("owner", "team-inventory")
.respond(
        response()
                .withStatusCode(200)
                .withBody("{\"sku\":\"42\",\"inStock\":7}")
);
```

Другие языки, для активных и записанных ожиданий одинаково:

| `format=` | Код для | Каждое ожидание превращается в |
| --- | --- | --- |
| `JAVA` | Java-клиента | цепочку `when(...).respond(...)` |
| `JAVASCRIPT` | клиента для Node (`mockserver-client`) | вызов `mockAnyResponse(...)` с его JSON |
| `PYTHON` | Python-клиента (`mockserver`) | вызов `client.upsert(...)` |
| `GO` | Go-клиента (`mockserver-client-go`) | вызов `client.Upsert(...)` |
| `CSHARP` | .NET-клиента (`MockServer.Client`) | вызов `client.Upsert(...)` |
| `RUBY` | Ruby-клиента (`mockserver-client`) | вызов `client.upsert(...)` |
| `RUST` | крейта Rust (`mockserver-client`) | вызов `client.upsert(...)` |
| `PHP` | PHP-клиента (`mock-server/mockserver-client`) | вызов `$client->upsertExpectation(...)` |
| `JSON` | любого клиента или `PUT /mockserver/expectation` | ожидание в виде JSON (по умолчанию) |

В клиентах: `retrieveActiveExpectations(matcher, Format.JAVA)` и `retrieveRecordedExpectations(matcher, Format.PYTHON)`
в Java возвращают код строкой; у клиента для Node есть `retrieveExpectationsAsCode("java", matcher)` и
`retrieveRecordedExpectationsAsCode(...)`; у Python-клиента — `retrieve_expectations_as_code("java", request)` и
`retrieve_recorded_expectations_as_code(...)`.

## Получение записанных ожиданий

Каждый запрос, который сервер проксирует, действием [пересылки](../../../guide/forward-actions.md) или как прокси, записывается вместе с
полученным ответом и может быть прочитан обратно как ожидания, отвечающие так же: быстрый способ построить моки
реальной системы ([Запись и воспроизведение](../../../guide/record-and-replay.md)). Они возвращаются в порядке записи.

<!-- tabs -->

**Java**

```java
Expectation[] recorded = client.retrieveRecordedExpectations(request().withPath("/inventory/42"));
String asJava = client.retrieveRecordedExpectations(request().withPath("/inventory/42"), Format.JAVA);
```

**JavaScript**

```javascript
client.retrieveRecordedExpectations({path: "/inventory/42"}).then(console.log);
client.retrieveRecordedExpectationsAsCode("javascript", {path: "/inventory/42"}).then(console.log);
```

**Python**

```python
recorded = client.retrieve_recorded_expectations(HttpRequest(path="/inventory/42"))
as_python = client.retrieve_recorded_expectations_as_code("python", HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=PYTHON' \
  -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

Что записанные ожидания скрывают, схлопывают или извлекают при получении, задают
[`redactSecretsInRecordedExpectations`](configuration.md),
[`deduplicateRecordedExpectations`](configuration.md),
[`templatizeRecordedValues`](configuration.md) и
[`recordedBodyFilesDirectory`](configuration.md).

## Получение записанных запросов

Каждый запрос, который получает сервер, записывается, обслужило ли его ожидание, был ли он проксирован или ничто не
подошло. Они возвращаются в порядке поступления:

<!-- tabs -->

**Java**

```java
HttpRequest[] all = client.retrieveRecordedRequests(null);
HttpRequest[] forItem42 = client.retrieveRecordedRequests(request().withPath("/inventory/42"));
String asJava = client.retrieveRecordedRequests(request().withPath("/inventory/42"), Format.JAVA);
```

**JavaScript**

```javascript
client.retrieveRecordedRequests({}).then(console.log);
client.retrieveRecordedRequests({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
all_requests = client.retrieve_recorded_requests()
for_item_42 = client.retrieve_recorded_requests(HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUESTS' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

```text
[ {
  "headers" : {
    "content-length" : [ "0" ],
    "Accept" : [ "*/*" ],
    "User-Agent" : [ "curl/8.7.1" ],
    "Host" : [ "localhost:1080" ]
  },
  "keepAlive" : true,
  "method" : "GET",
  "path" : "/inventory/42",
  "protocol" : "HTTP_1_1",
  "secure" : false,
  ...
} ]
```

`format=JAVA` возвращает запросы как Java-код, который их строит, что удобно для проверки.

## Получение записанных запросов и ответов

Те же запросы, каждый с ответом, который отправил сервер, в порядке поступления; `format=HAR` возвращает их как HTTP
Archive, который открывают инструменты разработчика браузеров и просмотрщики HAR.

<!-- tabs -->

**Java**

```java
LogEventRequestAndResponse[] pairs = client.retrieveRecordedRequestsAndResponses(request().withPath("/inventory/42"));
String har = client.retrieveRecordedRequestsAndResponses(request().withPath("/inventory/42"), Format.HAR);
```

**JavaScript**

```javascript
client.retrieveRecordedRequestsAndResponses({path: "/inventory/42"}).then(console.log);
client.retrieveRecordedRequestsAndResponsesAsHar({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
import requests

pairs = client.retrieve_recorded_requests_and_responses(HttpRequest(path="/inventory/42"))
# в Python-клиенте нет метода для HAR: обратитесь к REST API
har = requests.put("http://localhost:1080/mockserver/retrieve",
                   params={"type": "REQUEST_RESPONSES", "format": "HAR"},
                   json={"path": "/inventory/42"}).text
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

## Тайминги пересылки запросов

Пересланный или проксированный ответ несёт объект `timing`, так что видно, куда уходит время upstream:

| Поле | Что измеряет |
| --- | --- |
| `connectionTimeInMillis` | открытие соединения с upstream, включая его TLS-рукопожатие |
| `timeToFirstByteInMillis` | от отправки запроса до первого байта ответа: соединение плюс работа upstream |
| `totalTimeInMillis` | от отправки запроса до получения всего ответа |
| `requestStartedMillis`, `connectionEstablishedMillis`, `responseReceivedMillis` | моменты, между которыми это измеряется, в миллисекундах с начала эпохи Unix |

Он есть в записях `FORWARDED_REQUEST` журнала (`PUT /mockserver/retrieve?type=LOGS&format=LOG_ENTRIES`), а экспорт HAR
превращает его в `timings` каждой записи; пары запрос-ответ из `REQUEST_RESPONSES` его не содержат. Сокращённая запись:

```jsonc
{
  "type": "FORWARDED_REQUEST",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": "...",
    "timing": {
      "requestStartedMillis": 1796144352961,
      "connectionEstablishedMillis": 1796144352976,
      "responseReceivedMillis": 1796144353103,
      "connectionTimeInMillis": 15,
      "timeToFirstByteInMillis": 85,
      "totalTimeInMillis": 142
    }
  }
}
```

[Сетевые задержки](../../../guide/network-latency.md) используют эти поля, флаг медленного запроса и гистограммы задержек, чтобы
находить медленные upstream.

## Почему пересылка не удалась (502 Bad Gateway)

Когда сервер не получает ответа от upstream, на который пересылает или проксирует, он отвечает `502 Bad Gateway`, а тело
говорит, почему и что менять; запись журнала для запроса и [Дашборд](dashboard.md) показывают тот же текст. Если
соединение не удалось установить, тело никогда не называет хост или адрес upstream.

| Тело начинается с | Что произошло | Что менять |
| --- | --- | --- |
| `upstream host name could not be resolved` | имя хоста не разрешается там, где работает сервер | написание, а также DNS, файл hosts или сеть контейнера сервера |
| `upstream refused the connection` | на этом порту никто не слушает | запустить upstream или исправить порт |
| `connection to the upstream timed out` | нет соединения за время [`socketConnectionTimeout`](configuration.md) | межсетевой экран, маршрут, VPN или нужный прокси; либо увеличить таймаут. Запрос, проксированный только потому, что его `Host` указывает на другой сервер, ждёт одну секунду |
| `upstream address could not be reached` | нет сетевого маршрута до upstream | адрес, а также нужные сеть, VPN или прокси |
| `upstream proxy set by forwardHttpProxy could not be reached` (или `forwardHttpsProxy`, `forwardSocksProxy`) | прокси upstream недоступен; к самому upstream не обращались | запустить прокси или исправить это свойство |
| `upstream closed the pooled keep-alive connection` | upstream закрыл повторно используемое соединение, не ответив на запрос, например `POST`, который сервер не отправляет дважды (`GET` отправляется снова по новому соединению) | задать [`forwardConnectionPoolIdleTimeoutMillis`](configuration.md) меньше keep-alive-таймаута upstream или выключить [пулинг](configuration.md); upstream может также закрыть соединение, чтобы отклонить запрос, например со слишком большими заголовками |
| `the forward's target is the address MockServer received the request on` (отдельно или после другой причины) | пересылка, возможно, указывает на сам сервер | указать её на настоящий upstream |
| `MockServer ran out of local ports or open files` | не удалось открыть соединение, обычно потому что пересылка указывает обратно на сервер | проверить хост и порт пересылки; иначе меньше одновременных пересылок или выше лимит открытых файлов |
| `TLS with the upstream failed` | не удалось TLS-рукопожатие | [HTTPS и TLS](../../../guide/tls.md) |

Ошибка HTTP/2 от upstream или ответ, который не удаётся декодировать, называется так же. Пустое тело означает сбой,
который сервер не смог классифицировать: задайте [`logLevel`](configuration.md) равным `TRACE`, чтобы его увидеть.
MCP-инструмент `explain_forward_failure` даёт ИИ-ассистенту те же причины ([MCP-инструменты](../../../guide/mcp-tools.md)).

## Получение записанного журнала

Сервер журналирует каждый свой шаг: созданные ожидания, запросы, [сопоставленные](../../../guide/request-matchers.md) или нет,
выполненные действия ([ответ](../../../guide/response-actions.md), [пересылка](../../../guide/forward-actions.md), обратный вызов,
[ошибка](../../../guide/error-actions.md)), возвращённые ответы, очистки и сбросы. При проксировании запись `FORWARDED_REQUEST`
содержит и отправленный запрос, и полученный ответ.

<!-- tabs -->

**Java**

```java
String[] all = client.retrieveLogMessagesArray(null);
String[] forItem42 = client.retrieveLogMessagesArray(request().withPath("/inventory/42"));
LogEntry[] entries = client.retrieveLogEntries(request().withPath("/inventory/42"));
```

**JavaScript**

```javascript
client.retrieveLogMessages({}).then(console.log);
client.retrieveLogMessages({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
all_messages = client.retrieve_log_messages()
for_item_42 = client.retrieve_log_messages(HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

Сообщения возвращаются в порядке записи, как текст, разделённый строками `------------------------------------`, или
как структурированные записи с их `type` при `format=LOG_ENTRIES`. Без матчера или с `{}` возвращаются все сообщения,
включая DNS и двоичные запросы; матчер, задающий любое поле, возвращает сообщения для подходящих запросов и те, что не
относятся ни к какому запросу.

## Получение метрик

При включённом [`metricsEnabled`](configuration.md) сервер считает запросы, совпадения, действия и WebSocket-соединения.
`PUT /mockserver/retrieve?type=METRICS` возвращает счётчики одним JSON-объектом (`{}`, пока метрики выключены), а
`GET /mockserver/metrics` — полный набор рядов Prometheus ([Наблюдаемость](../../../guide/observability.md)).

<!-- tabs -->

**Java**

```java
String metrics = client.retrieveMetrics();
```

**JavaScript**

```javascript
client.retrieveMetrics().then(console.log);
```

**Python**

```python
metrics = client.retrieve_metrics()
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=METRICS'
```

<!-- /tabs -->

## Получение и обновление конфигурации

`GET /mockserver/configuration` возвращает используемую конфигурацию; `PUT` с несколькими свойствами меняет их и
оставляет остальные как есть ([Конфигурация](configuration.md)).

<!-- tabs -->

**Java**

```java
String configuration = client.retrieveConfiguration();
client.updateConfiguration("{\"logLevel\": \"DEBUG\", \"maxExpectations\": 5000}");
```

**JavaScript**

```javascript
client.retrieveConfiguration().then(console.log);
client.updateConfiguration({logLevel: "DEBUG", maxExpectations: 5000}).then(console.log);
```

**Python**

```python
configuration = client.retrieve_configuration()
client.update_configuration('{"logLevel": "DEBUG", "maxExpectations": 5000}')
```

**REST API**

```bash
curl -s -o /dev/null http://localhost:1080/mockserver/configuration
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevel": "DEBUG", "maxExpectations": 5000}'
```

<!-- /tabs -->

## Логирование

Каждое взаимодействие с сервером журналируется, и это часто самый быстрый способ понять, почему тест падает. Объём
определяет [уровень журнала](configuration.md):

| Уровень | Добавляет |
| --- | --- |
| `WARN` | ошибки и проблемы |
| `INFO` | каждое взаимодействие: созданные ожидания, сопоставленные или нет запросы, очистки, проверки |
| `DEBUG` | результат каждого матчера, например какой заголовок не совпал |
| `TRACE` | низкоуровневые подробности и сбои, обычно не считающиеся ошибками; многословно, но полезно, когда сложный матчер (JSON Schema) не совпадает |

`OFF` выключает журналирование: `-Dmockserver.logLevel=OFF` или `MOCKSERVER_LOG_LEVEL=OFF`. Уровень можно менять,
пока сервер работает ([выше](#получение-и-обновление-конфигурации)). Всё, что пишет сервер, ему подчиняется: чужих
логгеров для настройки нет, а конфигурационные файлы журналирования (`logback.xml`, свойства `java.util.logging`) не
читаются. `RUST_LOG` фильтрует консоль по target, а [`logLevelOverrides`](configuration.md) задаёт уровни по категориям.

### В командной строке и в контейнере

```bash nocheck
mock-server run -p 1080 -l DEBUG
mock-server run -p 1080 -Dmockserver.logLevel=DEBUG
docker run -d --rm -p 1080:1080 -e MOCKSERVER_LOG_LEVEL=DEBUG quay.io/oxidestack/mock-server:9.2.1
```

Работает и `-logLevel DEBUG` с `-serverPort 1080`. Каждая строка консоли содержит метку времени UTC, уровень, target и
порт ([Эксплуатация](operations.md)).

### Из Java-тестов

С [Java-лончером](../../../java-launcher.md) сервер как процесс запускают [правило JUnit 4](../../../guide/running.md),
[расширение JUnit 5](../../../guide/running.md) и [`ClientAndServer`](../../../guide/running.md). Его журнал — это его консоль, которую лончер
копирует в стандартный вывод JVM теста или дописывает в файл, названный системным свойством `mockServer.log`; его
уровень — `mockserver.logLevel`, передаваемый дальше, как и каждое свойство `mockserver.*`:

```text
-Dmockserver.logLevel=DEBUG -DmockServer.log=target/mock-server.log
```

Клиентские классы, работающие в JVM теста, журналируют через SLF4J, поэтому настраиваются конфигурацией журналирования
вашего проекта:

- если в проекте есть провайдер SLF4J (Logback, `log4j-slf4j2-impl` из Log4j 2, `slf4j-simple`), они пишут через него;
- без него SLF4J печатает `No SLF4J providers were found`, и они ничего не журналируют. Добавьте провайдер, например
  `org.slf4j:slf4j-jdk14:2.0.17`, и настройте его как обычно (для него — `-Djava.util.logging.config.file=...`).

Затенённые (shaded) артефакты `-no-dependencies` запускают сервер внутри JVM и с лончером не работают.

### Сырой сетевой трафик

[`logRawNetworkTraffic`](configuration.md) принимается и ничего не пишет: чтобы увидеть, что именно отправил клиент,
получите [записанные запросы](#получение-записанных-запросов) или `LOG_ENTRIES` журнала либо перехватите трафик вне
сервера с помощью `tcpdump` или прокси перед ним.

### Другие лончеры

Плагин Maven, модуль npm `mockserver-node` и задача Grunt запускают другой сервер, не этот: запускайте этот сервер, как
описано в разделе [Запуск сервера](../../../guide/running.md), и задавайте его уровень через `MOCKSERVER_LOG_LEVEL` или `-l`.
