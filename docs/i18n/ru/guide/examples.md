# Примеры

<!-- languages:begin -->
[English](../../../guide/examples.md) · **Русский** · [中文](../../zh/guide/examples.md) · [Español](../../es/guide/examples.md)
<!-- languages:end -->
<!-- translation of docs/guide/examples.md: dadf63d2cde6 -->

Короткие рецепты для того, что тестам чаще всего нужно от мока: каждый — набор команд `curl`, которые можно вставить
на сервер на `localhost:1080` (его запускает [Начало работы](getting-started.md)), а затем — где искать готовые к запуску
примеры программ для каждого клиента.

Рецепты мокируют два сервиса, которые вызывает оформление заказа: оно спрашивает сервис склада, есть ли товар 42 в
наличии, а затем просит сервис заказов зарезервировать его.

```mermaid
sequenceDiagram
    accTitle: Сценарий оформления заказа, который мокируют рецепты
    participant C as Оформление заказа (тестируемый код)
    participant M as mock-server
    C->>M: GET /inventory?sku=42
    M-->>C: 200, inStock 3
    C->>M: POST /orders {"sku": "42", "quantity": 2}
    M-->>C: 201, orderId 1001
```

## Ответ JSON на запрос с параметрами

Ожидание может сопоставляться по параметрам запроса и отвечать телом JSON. Если тело задано как `json`, сервер отправляет
его с `Content-Type: application/json`:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory",
    "queryStringParameters": { "sku": ["42"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "json": { "sku": "42", "inStock": 3 } }
  }
}'
```

```bash
curl -i "http://localhost:1080/inventory?sku=42"
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 35

{
  "sku" : "42",
  "inStock" : 3
}
```

## Сопоставление полей тела запроса JSON

Сопоставитель тела `JSON` сравнивает названные в нём поля и игнорирует остальные, поэтому это ожидание подходит под заказ
товара 42 с любым количеством:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42" } }
  },
  "httpResponse": {
    "statusCode": 201,
    "body": { "json": { "orderId": "1001", "status": "reserved" } }
  }
}'
```

```bash status=201
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "42", "quantity": 2}'
```

Заказ другого товара не подходит ни под одно ожидание и получает `404`:

```bash status=404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "7", "quantity": 2}'
```

В разделе [Создание ожиданий](creating-expectations.md) описаны остальные способы сопоставить тело: точный JSON, схема
JSON, JSONPath, XML, XPath, регулярные выражения.

## Медленный ответ

`delay` удерживает ответ, чтобы проверить тайм-ауты тестируемого кода. Товар 99 отвечает через полсекунды:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/99" },
  "httpResponse": {
    "statusCode": 200,
    "body": { "json": { "sku": "99", "inStock": 0 } },
    "delay": { "timeUnit": "MILLISECONDS", "value": 500 }
  }
}'
```

```bash
time curl -i http://localhost:1080/inventory/99
```

Оборванные соединения, статусы ошибок для части запросов и деградация со временем описаны в разделе
[Хаос-тестирование](chaos-testing.md).

## Проверка порядка вызовов

Проверка последовательности проходит, если среди записанных запросов есть перечисленные в ней в этом порядке. Оформление
заказа запросило остатки раньше, чем заказало, поэтому эта проверка отвечает `202 Accepted`:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory" },
    { "path": "/orders" }
  ]
}'
```

Обратного порядка не было, и проверка отвечает `406 Not Acceptable` с запросами, которые получил сервер:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/orders" },
    { "path": "/inventory" }
  ]
}'
```

[Верификация](verification.md) описывает счётчики, ответы и ожидание запросов, которые придут позже.

## Превращение ожиданий в тестовый код

Ожидание, настроенное вручную или записанное из реального трафика, можно получить как код на Java и вставить в тест:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=java" -d '{ "path": "/orders" }'
```

```text
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("POST")
                .withPath("/orders")
                .withBody(new JsonBody("{\n  \"sku\" : \"42\"\n}", JsonBodyMatchType.ONLY_MATCHING_FIELDS)),
        Times.unlimited(),
        TimeToLive.unlimited(),
        0
)
.withId("7029cd39-d534-4039-be9a-8e6786176c25")
.respond(
        response()
                .withStatusCode(201)
                .withBody("{\n  \"orderId\" : \"1001\",\n  \"status\" : \"reserved\"\n}")
);
```

`format=json` выдаёт те же ожидания в виде JSON, готовыми к загрузке при запуске ([Инициализация
ожиданий](initializing-expectations.md)).

## Примеры программ для каждого клиента

Клиентские библиотеки поставляются из репозитория `mock-server/mockserver-monorepo`, в каталоге
[`examples/`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples) которого лежат запускаемые
программы, по одной папке на клиент или интерфейс, и в каждой есть `README.md` с описанием того, что она показывает, что
ей нужно и какой вывод ожидать. Они обращаются к серверу на `localhost:1080`: сначала запустите этот сервер именно там.

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Скрипты из `curl/`, `json/` и `chaos/` читают адрес сервера из `MOCKSERVER_URL`; задайте
`http://localhost:1080`.

| Папка | Что в ней |
| --- | --- |
| `curl/`, `json/` | shell-скрипты и отправляемый ими JSON, по подпапке на каждую возможность REST API: создание ожиданий, все сопоставители, ответы, пересылки, шаблоны, ошибки, верификация, получение, очистка, OpenAPI, контрактные тесты, Pact, сценарии с состоянием, GraphQL, потоки gRPC, WebSocket, server-sent events, двоичные тела, DNS, LLM, MCP и A2A |
| `java/`, `node/`, `python/`, `ruby/`, `go/`, `dotnet/`, `rust/`, `php/` | каждый клиент в деле: ожидания, верификация, проксирование, а в некоторых клиентах ещё интерактивные точки останова, моки LLM и MCP; в каждом папка `scenario/` для сценариев с состоянием |
| `postman/`, `bruno/` | коллекции REST API ([коллекции API](api-collections.md)) |
| `docker-compose/` | конфигурации Compose: моки из OpenAPI, записывающий прокси, проверяющий прокси, прокси хаоса, взаимный TLS, сохраняемые ожидания, инициализатор и способы задать порт; укажите в каждой образ этого сервера ([Запуск сервера](running.md)) |
| `kubernetes/` | локальный кластер k3d с Prometheus, OpenTelemetry Collector и Grafana, рисующей графики метрик нагрузочного сценария ([Внедрение нагрузки](load-injection.md)); укажите образ этого сервера в его манифестах |
| `chaos/` | внедрение сбоев на уровнях HTTP, TCP, gRPC и LLM: распределения задержек, ошибки с `Retry-After`, обрывы соединений с фиксированным seed, нарастание, окна простоя на управляемых часах, ограничения частоты, TCP-сбросы и замедление, статусы gRPC, оборванные потоки ([Хаос-тестирование](chaos-testing.md)) |
| `wasm/` | правила сопоставления, скомпилированные в WASM, на Rust и Go ([правила WASM](wasm-rules.md)) |

Для некоторых из них нужно то, что этот сервер делает иначе:

- **Шаблоны JavaScript** (в `template_response/` и `template_forward/`) требуют движка JavaScript, которого у этого сервера
  нет; их версии на Velocity работают. Пишите такой шаблон на Velocity или Mustache
  ([Шаблоны ответов](response-templates.md)).
- **Классовые обратные вызовы** (`callback/`, `forward_class_callback/`) называют класс Java. Этот сервер не загружает
  классы Java: обратный вызов — это [плагин обратного вызова](../../../callback-plugins.md), нативный или WASM.
- **Сервер внутри теста** (примеры на Java с `ClientAndServer`, правилом или расширением JUnit) запускает этот сервер
  только через [Java-лаунчер](running.md) вместо `mockserver-netty`. Пример на Node, запускающий свой сервер через
  `mockserver-node`, запускает сервер на Java: запустите этот сервер сами.
- **Панель Grafana** из `kubernetes/` содержит панели для кучи JVM, сборки мусора и потоков, и они остаются пустыми: у этого
  сервера нет JVM, и он экспортирует вместо них стандартные ряды `process_*` ([Наблюдаемость](observability.md)).
