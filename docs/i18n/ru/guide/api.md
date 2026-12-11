# Справочник API

<!-- languages:begin -->
[English](../../../guide/api.md) · **Русский** · [中文](../../zh/guide/api.md) · [Español](../../es/guide/api.md)
<!-- languages:end -->
<!-- translation of docs/guide/api.md: 1b19cae45cc0 -->

У сервера два лица на одном порту. **Control plane** — все пути под `/mockserver/` — это REST API, через которое
тесты и инструменты создают ожидания, проверяют запросы и читают журнал. **Data plane** — все остальные запросы,
на которые сервер отвечает по ожиданиям. Эта страница перечисляет операции control plane; полный контракт — документ
OpenAPI, он лежит в репозитории как `spec/mockserver/mockserver-openapi.yaml` и отдаётся самим сервером:

```bash
curl -s -o mockserver-openapi.yaml http://localhost:1080/mockserver/openapi.yaml
head -3 mockserver-openapi.yaml
```

```text
openapi: 3.0.0
servers:
  - url: 'http://localhost:1080/'
```

Тела запросов проверяются по JSON-схемам из `spec/mockserver/schema/`; запрос, который им не соответствует, получает
ответ `400` с описанием ошибки. Каждая операция также отвечает по пути без `/mockserver` (`PUT /expectation`,
`PUT /reset`), которым пользуются старые клиенты. Клиентские библиотеки ([Клиенты](clients.md)) оборачивают эти вызовы.

```mermaid
flowchart LR
    accTitle: Control plane и data plane используют один порт
    T["Ваш тест"] -- "PUT /mockserver/expectation, /verify, /retrieve" --> CP["Control plane /mockserver/*"]
    A["Тестируемый код"] -- "GET /inventory/42" --> DP["Data plane: все остальные пути"]
    CP --> S[("Ожидания и журнал событий")]
    DP --> S
```

## Создание ожиданий

`PUT /mockserver/expectation` принимает одно ожидание или массив и отвечает `201`, возвращая их в сохранённом виде, с
заполненными идентификаторами, приоритетом, числом срабатываний и временем жизни:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "inventory-42",
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "httpResponse": {"statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}"}
}'
```

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku":"42","inStock":7}
```

Условия запроса, действия (ответ, перенаправление, callback, ошибка), число срабатываний, приоритет и остальные поля
описаны на странице [Создание ожиданий](creating-expectations.md), а их схема — `spec/mockserver/schema/expectation.json`.
Ожидания можно получить и из документа OpenAPI или Swagger (`PUT /mockserver/openapi`, [OpenAPI](openapi.md)), из HAR,
Postman, WireMock, Mountebank, Mockoon или записанного трафика (`PUT /mockserver/import`,
[Импорт ожиданий](importing-expectations.md)), а при запуске — из файлов (`--init`, `--openapi`,
[`initializationJsonPath`](configuration.md),
[`initializationOpenAPIPath`](configuration.md)).

## Проверка, получение, очистка

```bash status=202
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "times": {"atLeast": 1}
}'
```

| Операция | Запрос | Что делает |
| --- | --- | --- |
| Проверка количества | `PUT /mockserver/verify` | `202`, если запросов получено столько раз, сколько требуется; иначе `406` с описанием расхождения ([Верификация](verification.md)) |
| Проверка порядка | `PUT /mockserver/verifySequence` | то же для запросов в заданном порядке |
| Получение | `PUT /mockserver/retrieve?type=...` | `requests` (по умолчанию), `request_responses`, `recorded_expectations`, `active_expectations`, `logs`, `metrics`; `format=` `json` (по умолчанию), `log_entries`, `har` либо генератор кода или экспорт |
| Очистка | `PUT /mockserver/clear?type=...` | `all` (по умолчанию), `log` или `expectations` для запросов, которые подходят под условие из тела ([Очистка и сброс](clearing-and-resetting.md)) |
| Сброс | `PUT /mockserver/reset` | удаляет все ожидания и записанные запросы |
| Lint | `PUT /mockserver/lint` | сообщает об ожиданиях, которые никогда не сработают, как это делает `mock-server lint` |

## Управление сервером

| Операция | Запрос | Что делает |
| --- | --- | --- |
| Статус | `PUT /mockserver/status` | `200` с версией и занятыми портами |
| Готовность | `GET /mockserver/ready` | `200` с `{"status":"READY"}`, когда отработали инициализаторы, до этого `503` |
| Привязка | `PUT /mockserver/bind` | начинает слушать дополнительные порты |
| Конфигурация | `GET`, `PUT /mockserver/configuration` | читает или меняет конфигурацию на работающем сервере ([Конфигурация](configuration.md)) |
| Действующая конфигурация | `GET /mockserver/config` | каждое свойство с его значением и источником ([Конфигурация](configuration.md)) |
| Метрики | `GET /mockserver/metrics` | текст Prometheus, при включённом [`metricsEnabled`](configuration.md); `PUT /mockserver/retrieve?type=METRICS` даёт те же счётчики ([Наблюдаемость](observability.md)) |
| Дашборд | `GET /mockserver/dashboard` | веб-дашборд, встроенный в бинарный файл ([Дашборд](dashboard.md)) |
| Остановка | `PUT /mockserver/stop` | закрывает слушатели; запросы в обработке завершаются в течение времени, заданного [`stopDrainMillis`](configuration.md) |

## Другие операции

У каждой из них есть своя страница, а их пути — в документе OpenAPI:

| Область | Пути | Страница |
| --- | --- | --- |
| gRPC | `/mockserver/grpc/*` | [gRPC](grpc.md) |
| Брокеры AsyncAPI | `/mockserver/asyncapi` | [AsyncAPI](asyncapi.md) |
| Хаос | `/mockserver/serviceChaos`, `/mockserver/tcpChaos`, `/mockserver/grpcChaos` | [Хаос-тестирование](chaos-testing.md) |
| Хранилища CRUD | `/mockserver/crud` | [Хранилище CRUD](crud-data-store.md) |
| Файловое хранилище | `/mockserver/files/*` | [Файловое хранилище](../../../guide/file-storage.md) |
| Часы | `/mockserver/clock` | [Управление часами](clock-control.md) |
| Дрейф | `/mockserver/drift` | [Обнаружение дрейфа](../../../guide/drift-detection.md) |
| Сценарии | `/mockserver/scenario` | [Сценарии с состоянием](stateful-scenarios.md) |
| MCP | `/mockserver/mcp` | [Настройка MCP](mcp-setup.md) |

Помимо HTTP/1.1, тот же порт принимает HTTP/2, TLS и бинарные протоколы; у HTTP/3
([`http3Port`](configuration.md))
и DNS ([`dnsEnabled`](configuration.md)) есть собственные порты. Операции, на которые отвечает сервер,
перечислены в `src/control.rs` (`OPERATIONS`); `docs/coverage.md` и [`docs/divergences.md`](../../../divergences.md)
говорят, где поведение ещё дорабатывается.

Class callback (`httpResponseClassCallback`, `httpForwardClassCallback`) называет класс, который сервер находит среди
своих [плагинов callback](../../../callback-plugins.md).
