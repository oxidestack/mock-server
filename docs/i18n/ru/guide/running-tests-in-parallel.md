# Параллельный запуск тестов

<!-- languages:begin -->
[English](../../../guide/running-tests-in-parallel.md) · **Русский** · [中文](../../zh/guide/running-tests-in-parallel.md) · [Español](../../es/guide/running-tests-in-parallel.md)
<!-- languages:end -->
<!-- translation of docs/guide/running-tests-in-parallel.md: 28362830e23f -->

Тесты, которые работают одновременно с одним сервером, видят друг друга: ожидание одного теста может ответить на запрос
другого, запросы одного теста попадают в проверку другого, а сброс в одном стирает подготовку остальных. Эта страница
показывает три способа развести параллельные тесты — от самого простого до самого экономного.

В примерах два теста магазина одновременно работают с одним моком склада. Тесту A нужен товар 42 в наличии; тесту B —
чтобы он был распродан.

```mermaid
flowchart TD
    accTitle: Два параллельных теста делят один сервер через пространства имён
    accDescr: Запросы каждого теста несут заголовок с его пространством имён, поэтому каждый видит только своё ожидание для одного и того же пути.
    A["Тест A отправляет GET /inventory/42 с пространством имён test-a"] --> M[mock-server]
    B["Тест B отправляет GET /inventory/42 с пространством имён test-b"] --> M
    M --> EA["ожидание test-a отвечает inStock 3"]
    M --> EB["ожидание test-b отвечает inStock 0"]
```

## Дайте каждому тесту свой сервер

Сервер на каждый тест или на каждый рабочий процесс тестов разводит всё: ожидания, записанные запросы, часы,
хранилища. В тестах ничего менять не нужно, и тест может сбрасывать свой сервер, когда пожелает. Один сервер — это
единственный бинарный файл без среды выполнения, которую нужно запускать ([Время запуска](../../../guide/startup-time.md)), поэтому
это вариант по умолчанию:

- с [Testcontainers](../../../guide/testcontainers.md) — контейнер на каждый тестовый класс, на порту, который выбирает Docker;
- с бинарным файлом или образом — по одному на рабочий процесс запускателя тестов (форки Gradle и Maven, воркеры
  `pytest-xdist`, воркеры Jest), каждый на своём порту, который передаётся тестам этого воркера.

Остальная часть страницы — на случай, когда тесты обязаны делить один сервер: тестируемый код развёрнут с одним
фиксированным адресом или сервер работает для всей команды ([Централизованное развёртывание](centralised-deployment.md)).

## Делите сервер через пространства имён

**Пространство имён** (namespace) — это метка на ожидании. Ожидание с пространством имён отвечает только на запросы,
у которых заголовок `X-MockServer-Namespace` несёт в точности эту метку; ожидание без неё отвечает на все запросы.
Каждый тест выбирает свою метку, ставит её на свои ожидания и добивается, чтобы тестируемый код её отправлял.

Тест A готовит товар 42 в наличии под своим пространством имён `test-a`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.upsert(
    Expectation.when(request().withMethod("GET").withPath("/inventory/42"))
        .withNamespace("test-a")
        .thenRespond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"))
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  namespace: 'test-a',
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
});
```

**Python**

```python
from mockserver import MockServerClient, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        namespace="test-a",
        http_request=HttpRequest(method="GET", path="/inventory/42"),
        http_response=HttpResponse(body='{"sku": "42", "inStock": 3}'),
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "namespace": "test-a",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

Тест B делает то же для того же пути под `test-b`, без остатка:

```json expectation
{
  "namespace": "test-b",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 0}" }
}
```

Теперь запросы каждого теста получают собственный ответ, а запрос без заголовка не получает ни одного:

```bash status=200,200,404
curl -s -i -H 'X-MockServer-Namespace: test-a' http://localhost:1080/inventory/42
curl -s -i -H 'X-MockServer-Namespace: test-b' http://localhost:1080/inventory/42
curl -s -i http://localhost:1080/inventory/42
```

Тестируемый код должен пересылать заголовок: задайте его в тесте на клиенте, которым пользуется код, или пусть код
передаёт заголовок, который получает от теста. Имя заголовка — свойство конфигурации `matchNamespaceHeader`
([Конфигурация](configuration.md)), поэтому в роли метки может выступить уже существующий ваш заголовок, например
идентификатор арендатора или трассировки.

### Проверяйте и очищайте в пределах пространства имён

Записанные запросы по пространствам имён не делятся: проверка считает запросы всех тестов. Поместите заголовок
пространства имён в шаблон запроса проверки, и она будет считать только запросы этого теста:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": { "X-MockServer-Namespace": ["test-a"] }
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

Когда тест заканчивается, он удаляет только свои ожидания и не трогает чужие. Никогда не сбрасывайте общий сервер между
тестами: сброс удаляет ожидания всех тестов.

<!-- tabs -->

**Java**

```java
mockServer.clearByNamespace("test-a");
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?namespace=test-a"
```

<!-- /tabs -->

В клиентах JavaScript и Python для этого нет вызова; отправьте запрос выше. Очистка по пространству имён удаляет только
ожидания этого пространства, даже с `type=ALL`: записанные запросы не привязаны к пространствам имён, поэтому они
остаются. Пространство имён можно передать и заголовком `X-MockServer-Namespace` запроса очистки вместо параметра
запроса; `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` принимает тот же фильтр, чтобы вывести ожидания одного
теста.

Тест B не затронут, а запросы теста A ничего не находят:

```bash status=200,404
curl -s -i -H 'X-MockServer-Namespace: test-b' http://localhost:1080/inventory/42
curl -s -i -H 'X-MockServer-Namespace: test-a' http://localhost:1080/inventory/42
```

## Делите сервер через значение в каждом запросе

Без пространств имён то же разделение даёт любое значение, уникальное для теста и путешествующее в каждом запросе
тестируемого кода: cookie сессии, заголовок с идентификатором корреляции, идентификатор клиента в пути. Каждый тест
генерирует значение, например UUID, и называет его в каждом шаблоне запроса своих ожиданий и проверок. Ожидание для
сессии `5f0c…` тогда никогда не совпадёт с запросом другой сессии:

```json expectation
{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "cookies": { "sessionId": "5f0c2a8e-1b7d-4c39-9e2a-0d6b1f3c7a42" }
  },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}
```

```bash
curl -s -b 'sessionId=5f0c2a8e-1b7d-4c39-9e2a-0d6b1f3c7a42' http://localhost:1080/inventory/42
```

Очищайте по идентификатору ожидания или по шаблону запроса со значением ([Очистка и
сброс](clearing-and-resetting.md)).

## Что параллельные тесты на одном сервере всё же делят

Пространства имён и уникальные значения разводят ожидания. Всё остальное — одно на сервер, и параллельные тесты на нём
должны этого не трогать или договариваться о нём:

- **Записанные запросы.** Один журнал событий на всех: проверка без значения или заголовка теста считает запросы других
  тестов, а представления [отладки](debugging.md) показывают трафик и неудавшиеся совпадения всех вперемешку. В журнале
  не больше `maxLogEntries` записей; при большом параллельном трафике первыми уходят самые старые, и проверка с верхней
  границей (`never`, `atMost`, `exactly`) тогда падает, потому что доказать её нельзя
  ([Проверка запросов](../../../guide/verification.md)). Для долгого и напряжённого прогона поднимите лимит.
- **Сброс и очистка без фильтра**, которые удаляют ожидания и запросы всех тестов.
- **Часы** ([Управление часами](clock-control.md)), **сценарии** ([Сценарии с состоянием](../../../guide/stateful-scenarios.md)),
  [CRUD-ресурсы](crud-data-store.md) и [файловое хранилище](../../../guide/file-storage.md).
- **Широкие шаблоны.** Ожидание без пространства имён или то, что совпадает только по `path("/api")`, отвечает на
  запросы всех тестов. Давайте ожиданиям каждого теста самые узкие шаблоны, какие возможны.

У проверки, которая падает лишь время от времени, обычно одна из трёх причин: тестируемый код отправляет запрос в фоне,
а тест проверяет слишком рано (задайте проверке `timeout`, [Проверка
запросов](../../../guide/verification.md)); вмешались запросы или сброс другого теста; либо журнал
отбросил записи. Сервер записывает запрос по мере обработки, поэтому запрос, на который ваш тест уже получил ответ,
всегда доступен для проверки.
