# Инициализация ожиданий

<!-- languages:begin -->
[English](../../../guide/initializing-expectations.md) · **Русский** · [中文](../../zh/guide/initializing-expectations.md) · [Español](../../es/guide/initializing-expectations.md)
<!-- languages:end -->
<!-- translation of docs/guide/initializing-expectations.md: 9c0306a5007c -->

Вместо того чтобы отправлять ожидания, когда сервер уже запущен, можно дать ему файлы, которые он загрузит при старте:
JSON-файлы ожиданий, спецификации OpenAPI или и то и другое. Тогда сервер готов отвечать с первого запроса, что подходит
серверу, запущенному Docker Compose или Kubernetes на весь набор тестов, и мок-окружению для ручного тестирования. При
включённом наблюдении за файлами правка файла меняет ожидания прямо во время работы сервера.

```mermaid
flowchart TD
    accTitle: Что mock-server загружает при запуске
    S[Сервер запускается] --> J[Загрузить каждый файл, подходящий под initializationJsonPath]
    J --> O[Загрузить каждую спецификацию, подходящую под initializationOpenAPIPath]
    O --> R[GET /mockserver/ready отвечает 200]
    R --> W{watchInitializationJson?}
    W -->|true| P[Опрашивать файлы, применять каждое изменение]
```

## Загрузка ожиданий из JSON-файла

Запишите ожидания в JSON-массив точно так, как отправили бы их в `PUT /mockserver/expectation`. Этот файл,
`expectations/inventory.json`, мокает сервис остатков из раздела [Быстрый старт](../../../guide/getting-started.md):

```json
[
  {
    "id": "inventory-42",
    "httpRequest": { "method": "GET", "path": "/inventory/42" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"] },
      "body": "{\"sku\": \"42\", \"inStock\": 3}"
    }
  },
  {
    "id": "inventory-7",
    "httpRequest": { "method": "GET", "path": "/inventory/7" },
    "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"7\", \"inStock\": 0}" }
  }
]
```

Укажите его в `initializationJsonPath` при запуске сервера. С образом смонтируйте каталог и задайте переменную
окружения:

```sh
docker run --rm -p 1080:1080 \
  -v "$PWD/expectations:/config" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json \
  quay.io/oxidestack/mock-server:9.2.1
```

С бинарным файлом передайте его как свойство:

```sh
mock-server run -p 1080 -Dmockserver.initializationJsonPath=expectations/inventory.json
```

Первый запрос отвечает из файла (проверка примеров страницы не может это запустить: для неё нужен сервер, запущенный с
файлом):

```sh nocheck
curl -s http://localhost:1080/inventory/42
```

Путь — абсолютный или относительный к каталогу, в котором работает сервер; сервер ищет его также в корнях своего class
path ([Конфигурация](configuration.md)). Файл содержит то, что принимает `PUT /mockserver/expectation`: любые действия,
действия до и после, шаги, сценарии, шаблоны. Объектные обратные вызовы (`httpResponseObjectCallback`,
`httpForwardObjectCallback`) загружаются, но ничего не делают без подключённого клиента, который их получит.

### Загрузка многих файлов

`initializationJsonPath` — это glob, так что одна настройка загружает дерево каталогов. `expectations/**/*.json`
загружает и `expectations/inventory.json`, и `expectations/orders/payments.json`:

| Шаблон | Совпадает с |
| --- | --- |
| `*` | любыми символами в пределах одного имени каталога |
| `**` | любыми символами через каталоги, в том числе пустыми |
| `?` | ровно одним символом |
| `[abc]`, `[a-z]`, `[!a-c]` | одним символом из набора, из диапазона или не из него; `*`, `?` и `\` внутри скобок — сами себя, а `-` — сам себя, если стоит первым в скобках |
| `{json,yaml}` | любым из шаблонов, перечисленных через запятую; группы не вкладываются |
| `\*` | специальным символом как таковым; `\\` — обратная косая черта |

### Помощь от редактора

JSON Schema Store сопоставляет имена файлов `mockserverInitialization.json`, `*mockserver*Initialization.json` и
`mockserver*.json` со схемой формата ожиданий, так что VS Code, IntelliJ и другие редакторы, которые её используют,
дополняют поля и отмечают ошибки в таких файлах по мере набора. Схемы, по которым проверяет сам сервер, лежат в этом
репозитории, в `spec/mockserver/schema/` (`expectations.json` для файла).

### Что происходит с некорректным ожиданием

Сервер загружает то, что может, и сообщает об остальном в своём журнале:

- Ожидание, не прошедшее проверку, например `statusCode` равный `2000`, пропускается с `WARN`, называющим его позицию и
  путь; остальной файл загружается.
- Файл, которого нет или который не JSON, пропускается с `WARN`.
- Каждый загруженный файл [проверяется линтером](../../../guide/troubleshooting-matching.md): один `WARN` перечисляет ожидания, которые
  никогда не сработают, например путь без ведущего `/` или ожидание, перекрытое более ранним. Они загружаются без
  изменений.
- Два ожидания с одинаковым `id`, в одном файле или в нескольких, оставляют последнее на месте первого, как это делает
  `PUT /mockserver/expectation`. Журнал и `mockserver lint` сообщают об этом как о `DUPLICATE_ID`.

Когда наполовину загруженный сервер хуже, чем никакого, как в CI, задайте `failOnInitializationError=true`: любое
пропущенное ожидание или файл останавливает сервер, который завершается со статусом `1`.

`GET /mockserver/ready` отвечает `503`, пока файлы не загружены, и `200` после, так что проба готовности или ожидание
теста не начинаются слишком рано.

## Загрузка ожиданий из спецификации OpenAPI

`initializationOpenAPIPath` называет спецификации OpenAPI v3 в YAML или JSON, тоже в виде glob. Сервер создаёт одно
ожидание на операцию, отвечающее примером операции или примером, сгенерированным по её схеме. Со спецификацией сервиса
заказов `specs/orders.yaml`, которая определяет `GET /orders/{orderId}` с примером (это второй сервер, который проверка
примеров не запускает):

```sh nocheck
mock-server run -p 1080 -Dmockserver.initializationOpenAPIPath=specs/orders.yaml
curl -s http://localhost:1080/orders/1001
```

```text
{
  "id" : "1001",
  "status" : "PENDING"
}
```

Обе настройки можно использовать вместе: сначала загружаются JSON-файлы, затем спецификации. Как операции становятся
ожиданиями и как выбрать ответ, рассказывает страница [OpenAPI](../../../guide/openapi.md).

## Перезагрузка файлов при их изменении

При `watchInitializationJson=true` сервер опрашивает файлы каждые `watchInitializationJsonPollPeriodMillis` (по
умолчанию `5000`) и применяет изменения:

```sh
docker run --rm -p 1080:1080 \
  -v "$PWD/expectations:/config" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH='/config/**/*.json' \
  -e MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
  quay.io/oxidestack/mock-server:9.2.1
```

- Ожидание, всё ещё находящееся в файле, найденное по `id`, обновляется на месте.
- Ожидание, исчезнувшее из файла, удаляется; новое в файле — добавляется.
- Ожидания, созданные через API, остаются нетронутыми.
- Новое ожидание занимает своё место в порядке файла. Перестановка существующих не меняет порядок, в котором они
  сопоставляются: для этого задайте им `priority`.

Задайте каждому ожиданию в отслеживаемом файле `id`, чтобы правка обновляла его, а не заменяла. Спецификации, названные
в `initializationOpenAPIPath`, тоже отслеживаются.

## Инициализация из кода

`initializationClass` называет инициализатор, который вызывается при запуске: он возвращает ожидания для загрузки.
Сервер не загружает классы Java, поэтому имя должно быть тем, которое экспортирует [плагин обратных вызовов](../../../callback-plugins.md)
через `CallbackClass::new().with_initializer(...)`; для любого другого имени сервер пишет `WARN` и запускается без него.

```rust
use mock_server_callback_sdk::{CallbackClass, CallbackError, ExpectationInitializer, Value, json};

struct Inventory;

impl ExpectationInitializer for Inventory {
    fn initialize_expectations(&self) -> Result<Value, CallbackError> {
        Ok(json!([
            {"httpRequest": {"path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}
        ]))
    }
}

fn classes() -> Vec<(String, CallbackClass)> {
    vec![("com.example.InventoryInitializer".into(), CallbackClass::new().with_initializer(Inventory))]
}

mock_server_callback_sdk::export_callback_classes!(classes());
```

Плагина Maven для запуска этого сервера нет, а значит нет и класса-инициализатора Maven: запускайте образ или бинарный
файл перед тестами ([Запуск сервера](../../../guide/running.md)) с JSON-инициализатором либо отправляйте ожидания из тестов.

## Сохранение ожиданий между перезапусками

Загрузка — половина цикла: при `persistExpectations=true` сервер записывает свои ожидания в `persistedExpectationsPath`
при каждом изменении. Направьте обе настройки на один и тот же файл, и ожидания, созданные через API, переживут
перезапуск ([Сохранение ожиданий](../../../guide/persisting-expectations.md)).

Когда этот файл — тот же, что загружается при запуске, ожидание в нём, которое не удалось загрузить, было бы потеряно при
первом сохранении. Поэтому перед этим сохранением сервер один раз копирует файл в `<file>.invalid-entries-<timestamp>.bak`
рядом с ним и пишет `WARN` с названием копии. Если копию записать не удалось, сервер не сохраняет поверх файла.

Записанный трафик можно хранить так же: `persistRecordedExpectations` записывает ожидания, записанные при проксировании,
в `persistedRecordedExpectationsPath` — файл, который можно позже загрузить через `initializationJsonPath`, а
`persistRecordedRequestsToDisk` дописывает каждый обмен в `persistedRecordedRequestsPath` в формате NDJSON.

## Общие ожидания для нескольких серверов

Несколько серверов могут делить один набор ожиданий:

- **Кластер.** При `stateBackend=infinispan` и `clusterEnabled=true` узлы одного `clusterName` реплицируют ожидания,
  состояния сценариев и счётчики совпадений по мере их изменения; каждый узел хранит свои записанные запросы, если не
  включён `clusterVerifyFanIn`. Кластеризация встроена в бинарный файл и в каждый образ.
- **Общий файл.** Узлы, которые следят за одним файлом на общем томе (NFS, EFS, Azure Files) и сохраняют его, подхватывают
  изменения друг друга при следующем опросе:

```sh
MOCKSERVER_INITIALIZATION_JSON_PATH=/shared/expectations.json \
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/shared/expectations.json \
mock-server run -p 1080
```

[Централизованное развёртывание](centralised-deployment.md) описывает оба способа с примерами для Compose и Helm.

## Справочник

| Свойство | По умолчанию | Значение |
| --- | --- | --- |
| `initializationJsonPath` | нет | JSON-файлы ожиданий для загрузки при запуске, glob |
| `initializationOpenAPIPath` | нет | спецификации OpenAPI для загрузки при запуске, glob |
| `initializationClass` | нет | инициализатор, который экспортирует плагин обратных вызовов |
| `watchInitializationJson` | `false` | перезагружать файлы JSON и OpenAPI при их изменении |
| `watchInitializationJsonPollPeriodMillis` | `5000` | как часто читаются отслеживаемые файлы; значение меньше `1` считается как `1` |
| `failOnInitializationError` | `false` | остановить сервер, когда файл или ожидание не удалось загрузить |
| `persistExpectations` | `false` | записывать ожидания в файл при каждом изменении |
| `persistedExpectationsPath` | `persistedExpectations.json` | куда |
| `persistRecordedExpectations` | `false` | записывать ожидания, записанные при проксировании |
| `persistedRecordedExpectationsPath` | `persistedRecordedExpectations.json` | куда |
| `persistRecordedRequestsToDisk` | `false` | дописывать каждый записанный обмен в формате NDJSON |
| `persistedRecordedRequestsPath` | `recordedRequests.ndjson` | куда |

Каждое задаётся как системное свойство (`-Dmockserver.initializationJsonPath=...`), переменная окружения
(`MOCKSERVER_INITIALIZATION_JSON_PATH`) или в файле свойств ([Конфигурация](configuration.md)). Пути сохранения читаются
только при запуске: `PUT /mockserver/configuration` не может изменить, куда пишет сервер.

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| написать ожидания в файлах | [Создание ожиданий](creating-expectations.md) |
| создать ожидания из файлов HAR, Postman, Pact или WireMock | [Импорт ожиданий](importing-expectations.md) |
| сохранять ожидания, созданные через API | [Сохранение ожиданий](../../../guide/persisting-expectations.md) |
| выяснить, почему загруженное ожидание не срабатывает | [Диагностика сопоставления](../../../guide/troubleshooting-matching.md) |
