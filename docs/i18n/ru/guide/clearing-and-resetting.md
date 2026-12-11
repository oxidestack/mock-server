# Очистка и сброс

<!-- languages:begin -->
[English](../../../guide/clearing-and-resetting.md) · **Русский** · [中文](../../zh/guide/clearing-and-resetting.md) · [Español](../../es/guide/clearing-and-resetting.md)
<!-- languages:end -->
<!-- translation of docs/guide/clearing-and-resetting.md: 4304b4a11bb1 -->

Ожидания и записанные запросы остаются на сервере, пока вы их не удалите. Между тестами обычно нужен чистый сервер — это
**сброс** (reset). Иногда нужно меньше: убрать ожидания одного теста и оставить общие, забыть запросы, отправленные при
подготовке, чтобы они не учитывались в проверке, или навести порядок на долго работающем сервере, никому не мешая. Это
**очистка** (clear), ограниченная тем, что она удаляет, и тем, к каким ожиданиям или запросам применяется.

```mermaid
flowchart TD
    accTitle: Выбор между сбросом и очисткой
    accDescr: Сброс опустошает весь сервер; очистка удаляет ожидания, записанные запросы или и то и другое — целиком или только то, что выбирает фильтр.
    S[Что должно уйти?] --> R{Всё, для следующего теста?}
    R -->|да| RESET[PUT /mockserver/reset]
    R -->|нет| T{Ожидания, записанные запросы или и то и другое?}
    T -->|ожидания| E["clear?type=expectations"]
    T -->|записанные запросы| L["clear?type=log"]
    T -->|и то и другое| A["clear?type=all"]
    E --> F[сужается матчером запроса, id, пространством имён, метаданными или признаком «ни разу не использовалось»]
    L --> F
    A --> F
```

Примеры на этой странице работают с набором тестов каталога, который мокирует два сервиса: сервис склада, ожидания
которого принадлежат команде `team-catalogue`, и сервис цен. Подготовьте их:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "stock-42",
    "httpRequest": { "method": "GET", "path": "/inventory/42" },
    "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
    "metadata": { "owner": "team-catalogue", "tags": ["smoke"] }
  },
  {
    "id": "stock-7",
    "httpRequest": { "method": "GET", "path": "/inventory/7" },
    "httpResponse": { "body": "{\"sku\": \"7\", \"inStock\": 0}" },
    "metadata": { "owner": "team-catalogue" }
  },
  {
    "id": "price-42",
    "httpRequest": { "method": "GET", "path": "/prices/42" },
    "httpResponse": { "body": "{\"sku\": \"42\", \"price\": \"9.90\"}" }
  }
]'
```

и отправьте по запросу к каждому, как это сделал бы тестируемый код:

```bash
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/7
curl -s http://localhost:1080/prices/42
```

## Сброс между тестами

Сброс опустошает сервер: все ожидания, все записанные запросы и записи журнала и всё остальное, что тест может
подготовить (полный список — в разделе [Что удаляет сброс](#что-удаляет-сброс)). Делайте его перед каждым тестом, чтобы
то, что один тест подготовил или отправил, не могло изменить результат другого.

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.reset();
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.reset();
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.reset()
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '[{"id": "stock-42", "httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}, "metadata": {"owner": "team-catalogue", "tags": ["smoke"]}}, {"id": "stock-7", "httpRequest": {"method": "GET", "path": "/inventory/7"}, "httpResponse": {"body": "{\"sku\": \"7\", \"inStock\": 0}"}, "metadata": {"owner": "team-catalogue"}}, {"id": "price-42", "httpRequest": {"method": "GET", "path": "/prices/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"price\": \"9.90\"}"}}]'
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/7
curl -s http://localhost:1080/prices/42
-->

Сброс отвечает `200` и не принимает тела; тело игнорируется. На сервере, которым одновременно пользуются несколько
наборов тестов, не сбрасывайте: очищайте только свои ожидания ([Параллельный запуск тестов](../../../guide/running-tests-in-parallel.md)).
Примеры ниже снова начинаются с описанных выше ожиданий и запросов каталога.

## Забыть запросы, сохранить ожидания

`type=log` очищает то, что записал сервер, и оставляет ожидания на месте. Тест, который сначала прогревает тестируемый код,
может забыть запросы прогрева, чтобы в его проверках учитывались только запросы самого теста:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.model.ClearType;

mockServer.clear(request(), ClearType.LOG);
```

**JavaScript**

```javascript
await mockServer.clear({}, 'LOG');
```

**Python**

```python
mock_server.clear(None, "log")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=log"
```

<!-- /tabs -->

Ожидания по-прежнему отвечают, но ничего больше не записано:

```bash status=200,202
curl -s -i http://localhost:1080/inventory/42
curl -s -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

Проверка видит ровно один запрос, отправленный после очистки. Очищенные записи сразу исчезают из всех выборок, проверок и
представлений панели управления. Пока `logLevel` равен `INFO` или подробнее, они всё ещё занимают место в журнале и
учитываются в `maxLogEntries` и `maxEventLogSizeInBytes`, пока более новые записи не вытеснят их как самые старые; на
уровне `WARN` и выше они удаляются сразу. [Сброс](#сброс-между-тестами) удаляет всё сразу, так что долго работающий
сервер возвращает память, занятую записанными запросами, именно сбросом.

## Удалить часть ожиданий

Передайте матчер запроса, и очистка применится к тому, что ему соответствует. С `type=expectations` она удаляет ожидания,
чей матчер запроса соответствует переданному, и сохраняет записанные запросы. Товар 7 больше не нужен:

<!-- tabs -->

**Java**

```java
mockServer.clear(
    request().withPath("/inventory/7"),
    ClearType.EXPECTATIONS
);
```

**JavaScript**

```javascript
await mockServer.clear({ path: '/inventory/7' }, 'EXPECTATIONS');
```

**Python**

```python
from mockserver import HttpRequest

mock_server.clear(HttpRequest(path="/inventory/7"), "expectations")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{ "path": "/inventory/7" }'
```

<!-- /tabs -->

```bash status=404
curl -s -i http://localhost:1080/inventory/7
```

Матчер с `type=log` очищает только записанные запросы, которым он соответствует; с `type=all` или без `type` — и то, и
другое. Пустой матчер (`{}` или `request()` в Java) ничего не сужает: он очищает всё указанного типа, включая DNS,
бинарные и отрицаемые ожидания.

Матчером может быть и операция OpenAPI (`specUrlOrPayload` и `operationId`): тогда очищаются ожидания и записанные
запросы этой операции; клиенты принимают здесь только HTTP-матчеры запросов, поэтому отправляйте её через REST API.

## Удалить одно ожидание по id

Id выбирает одно ожидание и, если `type` не говорит иного, его записанные запросы. Мок сервиса цен уходит вместе с
отправленным ему запросом:

<!-- tabs -->

**Java**

```java
mockServer.clear("price-42");
```

**JavaScript**

```javascript
await mockServer.clearById('price-42', 'ALL');
```

**Python**

```python
mock_server.clear_by_id("price-42")
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "id": "price-42" }'
```

<!-- /tabs -->

Id, которого нет ни у одного ожидания, даёт ответ `400` с текстом `No expectation found with id …`:

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "id": "price-43" }'
```

## Очистка по пространству имён (мультиарендность)

У ожидания может быть **пространство имён** (namespace), так что оно отвечает только на запросы одного теста или одной
команды, делящей сервер ([Параллельный запуск тестов](../../../guide/running-tests-in-parallel.md)). `namespace=` в очистке удаляет
ожидания этого пространства имён и ничего больше:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"namespace": "team-checkout", "httpRequest": {"path": "/cart/17"}, "httpResponse": {"body": "{}"}}'
-->

<!-- tabs -->

**Java**

```java
mockServer.clearByNamespace("team-checkout");
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?namespace=team-checkout"
```

<!-- /tabs -->

У записанных запросов пространства имён нет, поэтому они остаются даже при `type=all`. Пространство имён можно передать и
заголовком `X-MockServer-Namespace` запроса очистки (заголовок, который называет [`matchNamespaceHeader`](configuration.md));
если заданы оба способа, побеждает параметр запроса. В клиентах JavaScript и Python для этого нет вызова: отправьте
запрос выше. Пустой `namespace=` даёт ответ `400` и ничего не очищает.

## Очистка по метаданным или по неиспользованным ожиданиям

Ещё два фильтра выбирают ожидания по тому, что вы о них знаете, а не по запросам, которым они соответствуют. Они удаляют
только ожидания и оставляют записанные запросы, даже при `type=all`; с `type=log` они отвечают `400`.

### Очистка по метаданным

Метаданные — это JSON-объект, который может нести ожидание ([Создание ожиданий](../../../guide/creating-expectations.md)). Этот вызов
очищает все ожидания, которыми владеет `team-catalogue`:

<!-- tabs -->

**Java**

```java
mockServer.clearByMetadata("owner", "team-catalogue");
```

**JavaScript**

```javascript
await mockServer.clearByMetadata('owner', 'team-catalogue');
```

**Python**

```python
mock_server.clear_by_metadata("owner", "team-catalogue")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations&metadataKey=owner&metadataValue=team-catalogue"
```

<!-- /tabs -->

JSONPath по метаданным выбирает по чему угодно внутри них, например по тегу. Пусть `curl -G --data-urlencode` закодирует
его:

```bash
curl -i -X PUT -G http://localhost:1080/mockserver/clear \
  --data-urlencode "type=expectations" \
  --data-urlencode "metadataJsonPath=\$.tags[?(@ == 'smoke')]"
```

### Очистить ожидания, которые ни разу не использовались

`unmatched=true` выбирает ожидания, которым не соответствовал ни один запрос с момента их создания или последнего
изменения: моки, которые набор тестов подготовил и которые ему больше не нужны. Это `clearUnmatchedExpectations()` в Java
и JavaScript и `clear_unmatched_expectations()` в Python:

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations&unmatched=true"
```

### Фильтры

| Параметр | Выбирает ожидания, у которых |
| --- | --- |
| `metadataKey` | в метаданных есть этот ключ с любым значением (`clearByMetadataKey` в клиентах) |
| `metadataValue` | значение под `metadataKey` равно этому, как текст или как JSON: `42` соответствует числу 42 и тексту `"42"`, `%22team-a%22` — тексту `team-a` |
| `metadataJsonPath` | метаданные дают результат для этого JSONPath |
| `unmatched` | `true`: ни разу не соответствовали запросу |

- **В сочетании** друг с другом, с `namespace` или с матчером запроса либо id в теле ожидание удаляется, только если
  соответствует всем сразу.
- **Кодируйте значения.** `%` — это `%25`, `+` — `%2B` (простой `+` означает пробел), `&` — `%26`, `#` — `%23` (HTTP-клиент
  отбрасывает всё начиная с простого `#`); `curl -G --data-urlencode` делает это за вас.
- **Защита.** Пустое значение (`metadataKey=` из незаданной переменной скрипта), одиночный `unmatched=false`, параметр,
  заданный дважды, параметр, имя которого начинается с `metadata` или `unmatched`, но не совпадает ни с одним из этих
  (`metadata_key`), и строка запроса, которую нельзя декодировать (`metadataValue=100%`), дают ответ `400`, и ничего не
  очищается. Регистр имён не учитывается.

> [!WARNING]
> Любой другой неизвестный параметр игнорируется. Фильтр с опечаткой, `metaKey=owner`, оставляет очистку без фильтра, и она
> удаляет все ожидания своего типа.

Значения берутся как есть: значение, начинающееся с `!` или `?`, не является отрицаемым или необязательным матчером.

## Что удаляет сброс

Сброс, `PUT /mockserver/reset`, удаляет:

- все ожидания, состояния сценариев и таймеры [сценариев с состоянием](../../../guide/stateful-scenarios.md), а также запомненные
  матчеры, позволяющие [проверять по id](../../../guide/verification.md) уже удалённого ожидания;
- все записанные запросы, ответы и записи журнала;
- [CRUD-ресурсы](../../../guide/crud-data-store.md) и [файловое хранилище](../../../guide/file-storage.md);
- то, что control plane настроил для других протоколов и инструментов: мокированные провайдеры идентификации
  ([OIDC](../../../guide/oidc-provider.md), [SAML](../../../guide/saml.md), [SCIM](../../../guide/scim.md)), [правила WebAssembly](../../../guide/wasm-rules.md), эксперименты
  [chaos](chaos-testing.md) и запуски [нагрузки](../../../guide/load-injection.md), [точки останова](../../../guide/interactive-breakpoints.md),
  отчёты о [дрейфе](../../../guide/drift-detection.md), счётчики ограничения частоты и метрики.

Он сохраняет конфигурацию и [часы](../../../guide/clock-control.md): замороженные часы остаются замороженными. Если включено
[сохранение ожиданий](../../../guide/persisting-expectations.md), файл перезаписывается без них.

Очистка не затрагивает ничего, кроме ожиданий и записанных запросов.

## Справочник

### `PUT /mockserver/clear`

| Часть | Значение |
| --- | --- |
| параметр запроса `type` | `all` (по умолчанию), `expectations` или `log`, в любом регистре; всё остальное даёт `400` |
| тело | матчер запроса (HTTP, OpenAPI, DNS или бинарный) либо `{ "id": … }`; без тела выбирается всё |
| параметр запроса или заголовок `namespace` | только ожидания этого пространства имён |
| `metadataKey`, `metadataValue`, `metadataJsonPath`, `unmatched` | только ожидания, выбранные, как описано выше |

Ответ — `200` без тела либо `400` с причиной в виде текста.

| | Ожидания | Записанные запросы и журнал |
| --- | --- | --- |
| `clear?type=expectations` | удалены | сохранены |
| `clear?type=log` | сохранены | удалены |
| `clear?type=all` или без `type` | удалены | удалены |
| фильтр по пространству имён, метаданным или `unmatched` | удалены | сохранены |
| `reset` | удалены | удалены, вместе со всем из раздела [Что удаляет сброс](#что-удаляет-сброс) |

### Вызовы в каждом клиенте

| Действие | Java | JavaScript | Python |
| --- | --- | --- | --- |
| сброс | `reset()` | `reset()` | `reset()` |
| очистка по матчеру | `clear(request)`, `clear(request, ClearType)` | `clear(matcher, type)` | `clear(request, clear_type)` |
| очистка по id | `clear(id)`, `clear(id, ClearType)` | `clearById(id, type)` | `clear_by_id(id)` |
| очистка пространства имён | `clearByNamespace(namespace)` | REST API | REST API |
| очистка по метаданным | `clearByMetadata(key, value)`, `clearByMetadataKey(key)`, `clear(request, ExpectationFilter)` | `clearByMetadata`, `clearByMetadataKey`, `clearWithFilter` | `clear_by_metadata`, `clear_by_metadata_key`, `clear(…, expectation_filter=…)` |
| очистка неиспользованных | `clearUnmatchedExpectations()` | `clearUnmatchedExpectations()` | `clear_unmatched_expectations()` |
