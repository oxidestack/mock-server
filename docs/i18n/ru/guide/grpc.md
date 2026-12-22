# Мок gRPC

<!-- languages:begin -->
[English](../../../guide/grpc.md) · **Русский** · [中文](../../zh/guide/grpc.md) · [Español](../../es/guide/grpc.md)
<!-- languages:end -->
<!-- translation of docs/guide/grpc.md: 0a9aeb56f9fb -->

mock-server отвечает на вызовы gRPC на своём обычном порту, по ожиданиям, записанным в JSON. Передайте ему
proto-дескрипторы вашего сервиса, и он превратит сообщение protobuf каждого вызова в JSON, сопоставит его как любой
HTTP-запрос и закодирует JSON вашего ответа обратно в protobuf. Работают унарные вызовы, потоковая передача от сервера,
от клиента и двунаправленная, а также проверка состояния (health check), рефлексия сервера и gRPC-Web, которые
предлагают настоящие серверы gRPC.

```mermaid
sequenceDiagram
    accTitle: Как mock-server отвечает на вызов gRPC
    accDescr: Клиент отправляет сообщение protobuf; mock-server декодирует его в JSON загруженным дескриптором, сопоставляет ожидание и кодирует JSON-ответ обратно в protobuf.
    participant C as Клиент gRPC
    participant M as mock-server
    participant E as Ожидания
    C->>M: POST /inventory.v1.InventoryService/GetStock, protobuf
    M->>M: декодирование дескриптором: {"sku": "42"}
    M->>E: сопоставление пути, заголовков, JSON-тела
    E-->>M: {"sku": "42", "inStock": 3}
    M-->>C: сообщение protobuf, затем трейлер grpc-status 0
```

Примеры на этой странице мокают сервис складских остатков. Тестируемый код вызывает `GetStock`, чтобы узнать остаток
товара, и `WatchStock`, чтобы следить за ним:

```proto
syntax = "proto3";
package inventory.v1;

service InventoryService {
  rpc GetStock (StockRequest) returns (StockLevel);
  rpc WatchStock (StockRequest) returns (stream StockLevel);
  rpc RecordCounts (stream Count) returns (CountSummary);
  rpc Reconcile (stream Count) returns (stream StockLevel);
}

message StockRequest { string sku = 1; }
message StockLevel { string sku = 1; int32 in_stock = 2; }
message Count { string sku = 1; int32 counted = 2; }
message CountSummary { int32 skus = 1; }
```

## Загрузите дескрипторы вашего сервиса

Серверу нужны скомпилированные дескрипторы сервисов, которые он мокает. Скомпилируйте proto-файл в набор дескрипторов
с помощью `protoc`; `--include_imports` кладёт в тот же набор импортируемые файлы:

```sh
protoc --include_imports --descriptor_set_out=inventory.dsc inventory.proto
```

<!-- example-setup
printf '%s' 'Cv0DCg9pbnZlbnRvcnkucHJvdG8SDGludmVudG9yeS52MSIgCgxTdG9ja1JlcXVlc3QSEAoDc2t1GAEgASgJUgNza3UiOQoKU3RvY2tMZXZlbBIQCgNza3UYASABKAlSA3NrdRIZCghpbl9zdG9jaxgCIAEoBVIHaW5TdG9jayIzCgVDb3VudBIQCgNza3UYASABKAlSA3NrdRIYCgdjb3VudGVkGAIgASgFUgdjb3VudGVkIiIKDENvdW50U3VtbWFyeRISCgRza3VzGAEgASgFUgRza3VzMp0CChBJbnZlbnRvcnlTZXJ2aWNlEkAKCEdldFN0b2NrEhouaW52ZW50b3J5LnYxLlN0b2NrUmVxdWVzdBoYLmludmVudG9yeS52MS5TdG9ja0xldmVsEkQKCldhdGNoU3RvY2sSGi5pbnZlbnRvcnkudjEuU3RvY2tSZXF1ZXN0GhguaW52ZW50b3J5LnYxLlN0b2NrTGV2ZWwwARJBCgxSZWNvcmRDb3VudHMSEy5pbnZlbnRvcnkudjEuQ291bnQaGi5pbnZlbnRvcnkudjEuQ291bnRTdW1tYXJ5KAESPgoJUmVjb25jaWxlEhMuaW52ZW50b3J5LnYxLkNvdW50GhguaW52ZW50b3J5LnYxLlN0b2NrTGV2ZWwoATABYgZwcm90bzM=' | base64 -d > inventory.dsc
-->

Затем передайте набор дескрипторов серверу одним из трёх способов. Первый — **загрузить его** на запущенный сервер; он
подходит тестам, которые запускают один сервер на весь набор:

<!-- tabs -->

**Java**

```java
import java.nio.file.Files;
import java.nio.file.Path;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.uploadGrpcDescriptor(Files.readAllBytes(Path.of("inventory.dsc")));
```

**JavaScript**

```javascript
const fs = require('fs');
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.uploadGrpcDescriptor(fs.readFileSync('inventory.dsc'));
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

with open("inventory.dsc", "rb") as f:
    mock_server.upload_grpc_descriptor(f.read())
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/grpc/descriptors --data-binary @inventory.dsc
```

<!-- /tabs -->

Сервер отвечает `201` и `{"status":"loaded"}` либо `400`, если тело пустое. Два других способа загружают дескрипторы при
запуске сервера:

- **Загрузить каталог при запуске**: `grpcDescriptorDirectory` задаёт каталог, файлы `.dsc` и `.desc` из которого
  сервер читает при запуске. С образом смонтируйте каталог:

  ```sh
  docker run --rm -p 1080:1080 \
    -v "$(pwd)/descriptors:/descriptors" \
    -e MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY=/descriptors \
    quay.io/oxidestack/mock-server:9.4.0
  ```

- **Скомпилировать proto-файлы при запуске**: `grpcProtoDirectory` задаёт каталог с файлами `.proto`, которые сервер
  компилирует с помощью `protoc` при запуске. `protoc` должен быть в `PATH` или указан в `grpcProtocPath`. В образе
  `protoc` нет: с ним загружайте скомпилированные наборы дескрипторов либо смонтируйте статически собранный `protoc` и
  укажите его в `MOCKSERVER_GRPC_PROTOC_PATH`.

Спросите у сервера, какие сервисы он знает. Каждый метод указан со своими типами сообщений и признаком потоковости:

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpc/services
```

```text
[ {
  "name" : "inventory.v1.InventoryService",
  "methods" : [ {
    "name" : "GetStock",
    "inputType" : "inventory.v1.StockRequest",
    "outputType" : "inventory.v1.StockLevel",
    "clientStreaming" : false,
    "serverStreaming" : false
  }, {
    "name" : "WatchStock",
    "inputType" : "inventory.v1.StockRequest",
    "outputType" : "inventory.v1.StockLevel",
    "clientStreaming" : false,
    "serverStreaming" : true
  }, ...
```

`PUT /mockserver/grpc/clear` удаляет все загруженные дескрипторы, каким бы способом они ни были загружены. У клиентов
есть те же вызовы: `retrieveGrpcServices()` и `clearGrpcDescriptors()` в Java и JavaScript, `retrieve_grpc_services()` и
`clear_grpc_descriptors()` в Python.

## Ответ на унарный вызов

Вызов gRPC приходит как `POST` на `/<package>.<Service>/<Method>`, а его сообщение становится JSON-телом с именами полей
по JSON-отображению proto (`in_stock` превращается в `inStock`). Сопоставляйте по пути и телу, а отвечайте JSON-ом
сообщения-ответа:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/GetStock")
            .withBody(json("{\"sku\": \"42\"}"))
    )
    .respond(
        response()
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    path: '/inventory.v1.InventoryService/GetStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
  },
  httpResponse: {
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});
```

**Python**

```python
from mockserver import Body, HttpRequest, HttpResponse

mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/GetStock",
        body=Body.json({"sku": "42"}),
    )
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

<!-- /tabs -->

С `grpcurl`, которому proto-файл не нужен, потому что он спрашивает сервер через [рефлексию](#рефлексия-сервера),
вызов выглядит так:

```sh nocheck
grpcurl -plaintext -d '{"sku": "42"}' localhost:1080 inventory.v1.InventoryService/GetStock
```

Статус ответа по умолчанию `OK`: сервер отправляет `grpc-status: 0` трейлером после сообщения; заголовки ответа —
`content-type: application/grpc` и `grpc-accept-encoding`. Сопоставление JSON-тела работает как для HTTP: сообщение
запроса с большим числом полей, чем в шаблоне, всё равно подходит ([Создание ожиданий](creating-expectations.md)).

Сервер также добавляет заголовки к запросу, который сопоставляет, так что можно сопоставлять по ним вместо пути:

| Заголовок | Значение |
| --- | --- |
| `x-grpc-service` | полное имя сервиса, `inventory.v1.InventoryService` |
| `x-grpc-method` | метод, `GetStock` |
| `x-grpc-original-content-type` | тип содержимого вызова, `application/grpc` |
| `x-grpc-client-streaming` | `true`, при вызове с потоком от клиента |

Метаданные, которые отправляет клиент, например `x-tenant-id`, — обычный заголовок запроса: сопоставляйте по нему, как по
любому заголовку.

### Пусть сервер сам придумает сообщение

Совпавшее ожидание, которое отвечает `OK` без тела, получает сообщение, собранное по типу ответа из дескриптора: строки
— `"string"`, числа — `0`, булевы значения — `true`, у перечисления — его первое значение, у повторяющегося поля — один
элемент, вложенное сообщение строится так же, а известные типы вроде `google.protobuf.Timestamp` получают корректное
значение. Применяйте это, когда тесту нужен корректно сформированный ответ и неважно, что в нём; заданное вами тело
всегда отправляется как есть.

Тело ответа в виде JSON-массива отправляется по одному сообщению на элемент, а `[]` — как отсутствие сообщений:
вызов завершается статусом и пустым телом. Это верно и для унарного метода, так что мок может ответить на вызов
со стримингом сервера нулём, одним или многими сообщениями. Ответ, тип которого `google.protobuf.Value` или
`google.protobuf.ListValue`, сам записывается как JSON-массив, поэтому его тело — всегда одно сообщение.

## Возврат ошибки

Задайте статус gRPC заголовком ответа: `grpc-status` с числом или `grpc-status-name` с именем и, при желании,
`grpc-message`. Сервер переносит оба в трейлер. Этот пример отвечает `NOT_FOUND` для товара, которого нет на складе:

<!-- tabs -->

**Java**

```java
mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/GetStock")
            .withBody(json("{\"sku\": \"999\"}"))
    )
    .respond(
        response()
            .withHeader("grpc-status-name", "NOT_FOUND")
            .withHeader("grpc-message", "no item 999")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    path: '/inventory.v1.InventoryService/GetStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '999' }) },
  },
  httpResponse: {
    headers: { 'grpc-status-name': ['NOT_FOUND'], 'grpc-message': ['no item 999'] },
  },
});
```

**Python**

```python
mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/GetStock",
        body=Body.json({"sku": "999"}),
    )
).respond(
    HttpResponse(headers={"grpc-status-name": ["NOT_FOUND"], "grpc-message": ["no item 999"]})
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"999\"}" }
  },
  "httpResponse": {
    "headers": {
      "grpc-status-name": ["NOT_FOUND"],
      "grpc-message": ["no item 999"]
    }
  }
}'
```

<!-- /tabs -->

Пишите `grpc-message` обычным текстом: сервер сам кодирует его процентным кодированием при передаче, так что буквы с
диакритикой, другие письменности, переводы строк и `%` доходят до клиента как написаны.

Ответ с HTTP-статусом вне `2xx` и без собственного `grpc-status` отправляется как ошибка gRPC, а его тело отбрасывается,
потому что это не сообщение типа метода:

| Статус HTTP | Статус gRPC |
| --- | --- |
| `400` | `INTERNAL` (13) |
| `401` | `UNAUTHENTICATED` (16) |
| `403` | `PERMISSION_DENIED` (7) |
| `404` | `UNIMPLEMENTED` (12) |
| `429`, `502`, `503`, `504` | `UNAVAILABLE` (14) |
| любой другой | `UNKNOWN` (2) |

В `grpc-message` указан статус HTTP, например `MockServer returned HTTP 503`. Заданный вами `grpc-status` всегда
главнее статуса HTTP.

Вызов, которому не соответствует ни одно ожидание, получает `404` сервера, поэтому он завершается с `UNIMPLEMENTED` и
сообщением `MockServer returned HTTP 404 Not Found`: опечатка в имени метода или дескриптор, не подходящий вашим
ожиданиям, видны клиенту как ошибка, а не как выдуманный ответ.

Коды состояния gRPC для справки: `OK` 0, `CANCELLED` 1, `UNKNOWN` 2, `INVALID_ARGUMENT` 3, `DEADLINE_EXCEEDED` 4,
`NOT_FOUND` 5, `ALREADY_EXISTS` 6, `PERMISSION_DENIED` 7, `RESOURCE_EXHAUSTED` 8, `FAILED_PRECONDITION` 9, `ABORTED`
10, `OUT_OF_RANGE` 11, `UNIMPLEMENTED` 12, `INTERNAL` 13, `UNAVAILABLE` 14, `DATA_LOSS` 15, `UNAUTHENTICATED` 16.

### Дедлайны и ограничения

- **Дедлайны.** Дедлайн клиента приходит заголовком `grpc-timeout`. Если он истёк до того, как сервер записал ответ,
  например из-за более долгого `delay` в ожидании, вызов завершается с `DEADLINE_EXCEEDED` и сообщением
  `deadline exceeded after 300ms`, а запоздавший ответ отбрасывается. В потоке сервер останавливается на дедлайне и не
  отправляет больше сообщений. По `grpc-timeout` тоже можно сопоставлять.
- **Размер сообщения.** Сообщение запроса больше `maxGrpcMessageSize` (по умолчанию 4 МиБ) завершается с
  `RESOURCE_EXHAUSTED` и сообщением вроде `gRPC message size 6 exceeds maximum allowed 4`.
- **Сжатие.** Сервер читает `identity` и `gzip`. Сообщение, сжатое чем-то другим, завершается с `UNIMPLEMENTED`, а в
  ответе есть `grpc-accept-encoding: identity, gzip`.

## Потоковые ответы

Для метода с потоком от сервера отвечайте `grpcStreamResponse`: сообщения по порядку, у каждого необязательная
задержка, и статус, которым завершить. Этот пример отправляет остаток товара 42 сразу и ещё раз через 200 миллисекунд:

<!-- tabs -->

**Java**

```java
import static java.util.concurrent.TimeUnit.MILLISECONDS;
import static org.mockserver.model.Delay.delay;
import static org.mockserver.model.GrpcStreamResponse.grpcStreamResponse;

mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/WatchStock")
            .withBody(json("{\"sku\": \"42\"}"))
    )
    .respondWithGrpcStream(
        grpcStreamResponse()
            .withStatusName("OK")
            .withMessage("{\"sku\": \"42\", \"inStock\": 3}")
            .withMessage("{\"sku\": \"42\", \"inStock\": 2}", delay(MILLISECONDS, 200))
    );
```

**JavaScript**

```javascript
await mockServer.respondWithGrpcStream(
  {
    path: '/inventory.v1.InventoryService/WatchStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
  },
  {
    statusName: 'OK',
    messages: [
      { json: JSON.stringify({ sku: '42', inStock: 3 }) },
      { json: JSON.stringify({ sku: '42', inStock: 2 }), delay: { timeUnit: 'MILLISECONDS', value: 200 } },
    ],
  },
  { unlimited: true },
);
```

**Python**

```python
from mockserver import Delay, GrpcStreamMessage, GrpcStreamResponse

mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/WatchStock",
        body=Body.json({"sku": "42"}),
    )
).respond_with_grpc_stream(
    GrpcStreamResponse(
        status_name="OK",
        messages=[
            GrpcStreamMessage(json='{"sku": "42", "inStock": 3}'),
            GrpcStreamMessage(json='{"sku": "42", "inStock": 2}', delay=Delay(value=200)),
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/WatchStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "grpcStreamResponse": {
    "statusName": "OK",
    "messages": [
      { "json": "{\"sku\": \"42\", \"inStock\": 3}" },
      { "json": "{\"sku\": \"42\", \"inStock\": 2}",
        "delay": { "timeUnit": "MILLISECONDS", "value": 200 } }
    ]
  }
}'
```

<!-- /tabs -->

Методы `respondWith…` клиента Node отвечают один раз, если не задан `times`, отсюда `{ unlimited: true }`.

Чтобы завершить поток ошибкой после нескольких сообщений, задайте в `statusName` имя кода, а в `statusMessage` текст:
`"statusName": "UNAVAILABLE", "statusMessage": "warehouse offline"` отправляет сообщения, затем этот статус. Сообщение
может быть [шаблоном ответа](response-templates.md): при `"templateType": "VELOCITY"` или `"MUSTACHE"` его `json`
сначала рендерится по запросу, так что `"$!jsonPath.find('$.sku')"` подставляет запрошенный товар. У
`grpcStreamResponse` есть также `headers` ответа, `delay` перед первым сообщением и `closeConnection`.

## Приём потока от клиента

Вызов с потоком от клиента сопоставляется, когда клиент отправил все свои сообщения. Тело запроса тогда — JSON-массив
этих сообщений, а в запросе есть `x-grpc-client-streaming: true`. `RecordCounts` отправляет по одному подсчёту на товар;
этот пример отвечает на любой такой вызов итогом:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/RecordCounts"
  },
  "httpResponse": {
    "body": "{\"skus\": 2}"
  }
}'
```

Записанный запрос вызова, посчитавшего два товара, имеет такое тело, которое можно проверить шаблоном тела или
верификацией:

```text
[{
  "sku": "42",
  "counted": 3
},{
  "sku": "7",
  "counted": 5
}]
```

## Двунаправленный обмен (bidirectional streaming)

Двунаправленная потоковая передача выключена, пока `grpcBidiStreamingEnabled` не равен `true`. Без неё ожидание
`grpcBidiResponse` отвечает HTTP `501`, который клиент видит как `UNKNOWN`.

`grpcBidiResponse` отвечает по мере поступления сообщений, не дожидаясь, пока клиент закончит:

- `messages` отправляются сразу при открытии вызова;
- `rules` проверяются по порядку на каждое сообщение от клиента, и первое правило, чей `matchJson` его принимает,
  отправляет свои `responses`. `matchJson` принимает равное ему сообщение либо такое, которое целиком совпадает с ним
  как с регулярным выражением, по строкам; ведущий `!` инвертирует условие. Сообщение — это JSON декодированного
  сообщения в том виде, в каком он записан в записанных запросах (`"sku": "42"`, пробел после двоеточия);
- когда клиент закрывает свою сторону, сервер завершает вызов статусом из `statusName`.

`Reconcile` получает подсчёты и на каждый подсчёт товара 42 отвечает остатком, который он теперь записывает, взятым из
подсчёта по шаблону:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.GrpcBidiResponse.grpcBidiResponse;
import static org.mockserver.model.GrpcBidiRule.grpcBidiRule;
import static org.mockserver.model.GrpcStreamMessage.grpcStreamMessage;
import static org.mockserver.model.HttpTemplate.TemplateType.VELOCITY;

mockServer
    .when(
        request().withPath("/inventory.v1.InventoryService/Reconcile")
    )
    .respondWithGrpcBidi(
        grpcBidiResponse()
            .withStatusName("OK")
            .withRule(
                grpcBidiRule(".*\"sku\": \"42\".*")
                    .withResponse(
                        grpcStreamMessage("{\"sku\": \"42\", \"inStock\": $!jsonPath.find('$.counted')}")
                            .withTemplateType(VELOCITY)
                    )
            )
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory.v1.InventoryService/Reconcile' },
  grpcBidiResponse: {
    statusName: 'OK',
    rules: [{
      matchJson: '.*"sku": "42".*',
      responses: [{
        json: '{"sku": "42", "inStock": $!jsonPath.find(\'$.counted\')}',
        templateType: 'VELOCITY',
      }],
    }],
  },
});
```

**Python**

```python
from mockserver import GrpcBidiResponse, GrpcBidiRule

mock_server.when(
    HttpRequest(path="/inventory.v1.InventoryService/Reconcile")
).respond_with_grpc_bidi(
    GrpcBidiResponse(
        status_name="OK",
        rules=[
            GrpcBidiRule(
                match_json='.*"sku": "42".*',
                responses=[
                    GrpcStreamMessage(
                        json="""{"sku": "42", "inStock": $!jsonPath.find('$.counted')}""",
                        template_type="VELOCITY",
                    )
                ],
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory.v1.InventoryService/Reconcile" },
  "grpcBidiResponse": {
    "statusName": "OK",
    "rules": [ {
      "matchJson": ".*\"sku\": \"42\".*",
      "responses": [ {
        "json": "{\"sku\": \"42\", \"inStock\": $!jsonPath.find('\''$.counted'\'')}",
        "templateType": "VELOCITY"
      } ]
    } ]
  }
}'
```

<!-- /tabs -->

Шаблон здесь рендерится по сообщению клиента, поэтому он может также продвинуть [сценарий](stateful-scenarios.md)
вызовом `$scenario.set(...)`. Шаблоны включаются явно, а `VELOCITY` и `MUSTACHE` — движки, которые принимает
двунаправленный поток.

У каждого сообщения и ответа каждого правила может быть свой `delay`; они отправляются по порядку, каждое после своей
задержки. `delay` у самого `grpcBidiResponse` задерживает заголовки ответа. Вызов записывается и проверяется, как любой
другой; `times` ограничивает, на сколько вызовов отвечает ожидание. Клиент, который уходит, не закрыв свою сторону,
освобождает ожидание.

## Проверка того, что отправил код

Вызовы gRPC записываются как JSON-запросы, которыми они были сопоставлены, поэтому верификации и выборки работают без
изменений. Этот пример проверяет, что тестируемый код запросил товар 42:

<!-- example-setup
curl -s -X POST http://localhost:1080/inventory.v1.InventoryService/GetStock -H 'content-type: application/grpc-web-text' -d 'AAAAAAQKAjQy'
-->

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withPath("/inventory.v1.InventoryService/GetStock")
        .withBody(json("{\"sku\": \"42\"}")),
    VerificationTimes.atLeast(1)
);
```

**JavaScript**

```javascript
await mockServer.verify({
  path: '/inventory.v1.InventoryService/GetStock',
  body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
}, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    HttpRequest(path="/inventory.v1.InventoryService/GetStock", body=Body.json({"sku": "42"})),
    VerificationTimes.at_least(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

## Двоичные метаданные

Метаданные, имя которых оканчивается на `-bin`, несут байты, закодированные в base64 при передаче. Сервер передаёт такие
значения как есть: записывайте их в base64, и в шаблоне, и в заголовке ответа. Байты `01 02 03 04` — это `AQIDBA==`. Для
имён с `-bin` дополняющие `=` при сопоставлении игнорируются, поэтому `AQIDBA==` и `AQIDBA`, который отправляют клиенты,
— одно и то же значение. В остальном значение `-bin` сравнивается как любое значение заголовка: без учёта регистра,
поэтому два значения, различающиеся только регистром, совпадают, хотя декодируются в разные байты.

## Вызов из браузера (gRPC-Web)

Вызовы по gRPC-Web, варианту для браузеров, попадают в те же ожидания без какой-либо настройки. Сервер принимает
`application/grpc-web` и `application/grpc-web+proto` с тем же кадрированием, что и gRPC, а также
`application/grpc-web-text` и `application/grpc-web-text+proto`, тело которых — base64, по HTTP/1.1 и HTTP/2. Ответ
помещает статус в кадр трейлера в конце тела, поскольку браузер не может читать трейлеры HTTP/2. На `grpcStreamResponse` сервер отвечает так же: каждое сообщение
идёт кадром (для типов `-text` каждый кадр кодируется в base64 отдельно), а последний фрагмент — кадр трейлера.

Поэтому унарный вызов легко отправить через `curl`. `AAAAAAQKAjQy` — это `StockRequest` для товара 42 в кадре, в base64:

```bash
curl -s -X POST http://localhost:1080/inventory.v1.InventoryService/GetStock \
  -H 'content-type: application/grpc-web-text' -d 'AAAAAAQKAjQy'
```

```text
AAAAAAYKAjQyEAOAAAAAEGdycGMtc3RhdHVzOiAwDQo=
```

Раскодированный, это сообщение `StockLevel`, `sku` `42` и `inStock` `3`, затем кадр трейлера `grpc-status: 0`. Проверка
состояния, рефлексия и [хаос](chaos-testing.md) gRPC работают и через gRPC-Web. Ответ потоком от сервера по gRPC-Web
здесь исключение: он записывается как обычный поток gRPC (`content-type: application/grpc`, кадры
сообщений как есть, статус в HTTP-трейлерах), без кадра трейлера и без base64 для типов содержимого `-text`, каким бы
ни был тип gRPC-Web в запросе. Браузер его не прочитает, поэтому тестируйте потоки по gRPC.

Протокол Connect (`application/connect+proto`, его используют connectrpc) — другое кадрирование, и сервер его не
обслуживает.

## Перенаправление вызовов на настоящий сервер и их запись

Ожидание с перенаправлением отправляет вызов gRPC дальше, на настоящий сервер, и возвращает его ответ; так же поступает
сервер, работающий как [прокси](proxy.md), для вызовов, которым не соответствует ни одно ожидание. Сервер заново
кадрирует запрос, отправляет его по HTTP/2 и декодирует ответ:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;

mockServer
    .when(
        request().withPath("/inventory.v1.InventoryService/GetStock")
    )
    .forward(
        forward()
            .withHost("inventory.example.com")
            .withPort(50051)
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory.v1.InventoryService/GetStock' },
  httpForward: { host: 'inventory.example.com', port: 50051 },
});
```

**Python**

```python
from mockserver import HttpForward

mock_server.when(
    HttpRequest(path="/inventory.v1.InventoryService/GetStock")
).forward(
    HttpForward(host="inventory.example.com", port=50051)
)
```

**REST API**

```sh nocheck
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory.v1.InventoryService/GetStock" },
  "httpForward": { "host": "inventory.example.com", "port": 50051 }
}'
```

<!-- /tabs -->

Пример REST не запускается проверкой страницы: он заменил бы замоканный `GetStock` перенаправлением на несуществующий
хост.

Когда дескриптор загружен, каждый перенаправленный обмен записывается с путём, статусом и сообщениями в виде JSON.
Получите запись как ожидания и загрузите их позже, чтобы отвечать без настоящего сервера
([Запись и воспроизведение](record-and-replay.md)):

```sh nocheck
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON" \
  -d '{ "path": "/inventory.v1.InventoryService/GetStock" }' > recorded.json
curl -i -X PUT http://localhost:1080/mockserver/expectation -d @recorded.json
```

Что покрывает перенаправление:

- унарные запросы и запросы с потоком от клиента, унарные ответы и ответы потоком от сервера; двунаправленные потоки не
  перенаправляются;
- без дескриптора вызов всё равно перенаправляется, но записывается как двоичный;
- вызов gRPC уходит к настоящему серверу по TLS как HTTP/2 с `te: trailers`, с дескриптором или без него, поэтому
  `grpc-status` сервера доходит до клиента в трейлерах; серверу без шифрования вызов уходит по HTTP/1.1, который
  большинство серверов gRPC отвергает, и сервер пишет предупреждение в журнал.
- ответ `OK` без сообщений записывается с телом `[]`, а затем передаётся и воспроизводится как поток без сообщений
  и с настоящим `grpc-status`; неуспешный статус без сообщений записывается без тела. Если настоящий сервер шлёт
  несколько сообщений для метода, тип которого `google.protobuf.Value` или `google.protobuf.ListValue`, число
  сообщений не сохранить в JSON-массиве: вызов записывается как одно сообщение, а сервер пишет предупреждение;
- завершающие метаданные настоящего сервера (`x-cost`, ключ `-bin`) доходят до клиента как трейлеры, записываются и
  воспроизводятся в поле `trailers` ответа, а не как заголовки ответа; `grpc-status` и `grpc-message` остаются среди
  заголовков записи. `redactSecretsInLog` и `redactSecretsInRecordedExpectations` маскируют чувствительный трейлер,
  например `x-api-key`, так же, как заголовок;
- заголовки запроса `grpc-timeout` и `grpc-previous-rpc-attempts` не записываются, поэтому воспроизведённый вызов с
  другим дедлайном или числом повторов всё равно совпадает.

## Проверки состояния (health checks)

Сервер сам отвечает на проверку состояния gRPC, `grpc.health.v1.Health/Check`: ей не нужны ни дескриптор, ни ожидание, и
отключить её нельзя, так что пробы Kubernetes и проверки состояния клиентов работают с самого начала.

Проверка с пустым именем сервиса — общий статус сервера, `SERVING`, пока вы его не измените. Проверка именованного
сервиса завершается с `NOT_FOUND`, пока вы не зарегистрируете этот сервис, так что опечатка в имени никогда не выглядит
как «здоров». Зарегистрируйте сервис остатков, здесь как не обслуживающий, чтобы проверить реакцию тестируемого кода:

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpc/health -d '{
  "service": "inventory.v1.InventoryService",
  "status": "NOT_SERVING"
}'
```

```text
{
  "status" : "registered",
  "service" : "inventory.v1.InventoryService",
  "servingStatus" : "NOT_SERVING"
}
```

`status` — одно из `SERVING`, `NOT_SERVING`, `UNKNOWN` и `SERVICE_UNKNOWN`. Сервис `""` задаёт общий статус, который
относится только к пустому имени; именованные сервисы его не наследуют. `GET` перечисляет заданное, а общий статус — как
`_default`:

```bash
curl -s http://localhost:1080/mockserver/grpc/health
```

```text
{
  "_default" : "SERVING",
  "inventory.v1.InventoryService" : "NOT_SERVING"
}
```

Сброс очищает все регистрации. Сбои для сервиса, например `UNAVAILABLE` для доли его вызовов, задержка или квота
запросов, — это профиль [хаоса](chaos-testing.md), отдельный от статуса здоровья.

## Рефлексия сервера

Сервер отвечает по протоколу рефлексии, `grpc.reflection.v1.ServerReflection` и `v1alpha`, по загруженным дескрипторам,
поэтому `grpcurl`, `grpcui` и плагины IDE находят сервисы без proto-файла:

```sh nocheck
grpcurl -plaintext localhost:1080 list
grpcurl -plaintext localhost:1080 describe inventory.v1.InventoryService
grpcurl -plaintext localhost:1080 describe inventory.v1.StockLevel
```

Рефлексия показывает загруженные сервисы любому, кто может её вызвать. При включённом `dataPlaneAuthenticationRequired`
([Аутентификация control plane](control-plane-auth.md)) ей нужны те же учётные данные, что и замоканным методам
(`grpcurl -H 'authorization: Bearer <token>'`), и без них она отвечает `UNAUTHENTICATED`; проверка состояния остаётся
открытой.

## gRPC поверх HTTP/3

При включённом слушателе [HTTP/3](http3.md) унарные вызовы, вызовы с потоком от сервера и двунаправленные вызовы работают
и по QUIC, со статусом в завершающих заголовках, и сопоставляются с теми же ожиданиями. Двунаправленной передаче и там
нужен `grpcBidiStreamingEnabled`.

## Справочник

| Свойство | По умолчанию | Что задаёт |
| --- | --- | --- |
| `grpcEnabled` | `true` | декодируются ли и сопоставляются ли вызовы gRPC; это происходит только после загрузки дескриптора. Проверка состояния отвечает в любом случае |
| `grpcDescriptorDirectory` | нет | каталог наборов дескрипторов (`.dsc`, `.desc`), читаемых при запуске |
| `grpcProtoDirectory` | нет | каталог файлов `.proto`, компилируемых при запуске |
| `grpcProtocPath` | `protoc` | компилятор для `grpcProtoDirectory`; задаётся только при запуске, `PUT /mockserver/configuration` игнорирует его с предупреждением |
| `grpcBidiStreamingEnabled` | `false` | двунаправленная потоковая передача |
| `maxGrpcMessageSize` | `4194304` | наибольшее сообщение запроса, в байтах |

Каждое из них также доступно как переменная окружения (`MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY` и так далее), системное
свойство и строка файла свойств ([Конфигурация](configuration.md)).

| Endpoint | Действие |
| --- | --- |
| `PUT /mockserver/grpc/descriptors` | загружает набор дескрипторов из тела; `201` |
| `PUT /mockserver/grpc/services` | перечисляет загруженные сервисы и их методы |
| `PUT /mockserver/grpc/clear` | удаляет все загруженные дескрипторы; `200` |
| `PUT /mockserver/grpc/health` | задаёт статус здоровья сервиса |
| `GET /mockserver/grpc/health` | перечисляет заданные статусы здоровья |

Это endpoint-ы control plane, поэтому к ним применяется [аутентификация control plane](control-plane-auth.md).

| Действие | Для | Поля |
| --- | --- | --- |
| `httpResponse` | унарные методы и методы с потоком от клиента | `body` (сообщение в JSON), `headers` (`grpc-status`, `grpc-status-name`, `grpc-message`, метаданные), `delay` |
| `grpcStreamResponse` | методы с потоком от сервера | `messages` (`json`, `delay`, `templateType`), `statusName`, `statusMessage`, `headers`, `delay`, `closeConnection` |
| `grpcBidiResponse` | двунаправленные методы | `messages`, `rules` (`matchJson`, `responses`), `statusName`, `statusMessage`, `headers`, `delay`, `closeConnection` |
