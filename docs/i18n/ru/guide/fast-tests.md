# Быстрые тесты

<!-- languages:begin -->
[English](../../../guide/fast-tests.md) · **Русский** · [中文](../../zh/guide/fast-tests.md) · [Español](../../es/guide/fast-tests.md)
<!-- languages:end -->
<!-- translation of docs/guide/fast-tests.md: d8461ba78afe -->

Набор тестов с mock-server быстр, когда сервер запускается один раз и сбрасывается между тестами: сброс занимает
миллисекунды, а запуск — столько, сколько Docker создаёт контейнер. Эта страница показывает такой приём для Java,
JavaScript и Python, как сохранять сервер между локальными запусками, как ограничить его память и как тесты на Java могут
запускать его вообще без контейнера.

```mermaid
flowchart TD
    accTitle: Один сервер на набор тестов, сброс перед каждым тестом
    S[Набор тестов запускается] --> U[Один раз запустить mock-server]
    U --> R[PUT /mockserver/reset]
    R --> T[Тест: создать ожидания, выполнить, проверить]
    T --> M{Ещё тесты?}
    M -->|да| R
    M -->|нет| X[Остановить mock-server]
```

Примеры мокируют сервис склада, как в разделе [Начало работы](getting-started.md): каждый тест задаёт собственный ответ
для `GET /inventory/42`.

## Запустить один раз, сбрасывать перед каждым тестом

**Сброс** (reset) удаляет все ожидания и все записанные запросы, так что следующий тест начинается с пустого сервера.
Сбрасывайте перед каждым тестом, а не после него: тогда тест, упавший на полпути, или прерванный вами запуск не смогут
ничего оставить следующему.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.testcontainers.containers.MockServerContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class InventoryClientTest {

    // static: один контейнер на все тесты класса
    @Container
    static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"));

    static MockServerClient mockServer;

    @BeforeAll
    static void connect() {
        mockServer = new MockServerClient(inventory.getHost(), inventory.getServerPort());
    }

    @BeforeEach
    void reset() {
        mockServer.reset();
    }

    @Test
    void reportsItemInStock() {
        mockServer
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // вызовите тестируемый код, передав inventory.getEndpoint() как базовый URL сервиса склада
    }

    @Test
    void reportsItemSoldOut() {
        mockServer
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 0}"));
        // ...
    }
}
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

// сервер запускается один раз на весь прогон, например как сервис CI на порту 1080
const mockServer = mockServerClient('localhost', 1080);

beforeEach(async () => {
  await mockServer.reset();
});

test('reports an item in stock', async () => {
  await mockServer.mockAnyResponse({
    httpRequest: { path: '/inventory/42' },
    httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
  });
  // вызовите тестируемый код, передав http://localhost:1080 как базовый URL сервиса склада
});
```

**Python**

```python
import pytest
from mockserver import MockServerClient, HttpRequest, HttpResponse


@pytest.fixture(scope="session")
def mock_server():
    # сервер запускается один раз на весь прогон, например как сервис CI на порту 1080
    return MockServerClient("localhost", 1080)


@pytest.fixture(autouse=True)
def reset_mock_server(mock_server):
    mock_server.reset()


def test_reports_item_in_stock(mock_server):
    mock_server.when(HttpRequest(path="/inventory/42")).respond(
        HttpResponse(body='{"sku": "42", "inStock": 3}')
    )
    # вызовите тестируемый код, передав http://localhost:1080 как базовый URL сервиса склада
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

Сброс отвечает `200 OK`. После него на сервере нет ни одного ожидания, поэтому товар снова неизвестен:

```bash status=404
curl -i http://localhost:1080/inventory/42
```

Когда нужно убрать лишь часть состояния, очищайте его выборочно ([Очистка и сброс](clearing-and-resetting.md)). Когда тесты
набора выполняются параллельно на одном сервере, каждому нужны собственные ожидания и запросы
([Параллельный запуск тестов](running-tests-in-parallel.md)).

## Сохранять сервер между локальными запусками

Пока вы правите и перезапускаете тесты, Testcontainers может сохранять контейнер от предыдущего запуска: вызовите
`withReuse(true)` у контейнера и задайте `testcontainers.reuse.enable=true` в `~/.testcontainers.properties`
([повторное использование Testcontainers](https://java.testcontainers.org/features/reuse/)). Повторно используемый сервер
всё ещё хранит то, что оставил прошлый запуск, а это удаляет сброс перед каждым тестом; при повторном использовании первый
тест прогона и есть тот, что его очищает.

```java
@Container
static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withReuse(true);
```

Для JavaScript, Python и любого другого языка то же верно для сервера, который вы запускаете сами и оставляете работать:
`docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1` один раз и сброс перед каждым тестом.

## Запуск без контейнера из Java

[Java-лаунчер](../../../java-launcher.md) — артефакт `mockserver-netty`, чей `ClientAndServer` запускает бинарный файл
`mock-server` как дочерний процесс JVM теста. Демон Docker не нужен, поэтому создаётся только процесс. Подставьте его
вместо `org.mock-server:mockserver-netty`:

```xml
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

Он собирается из этого репозитория и пока не опубликован: `make java-launcher` устанавливает его в ваш локальный
репозиторий Maven. Бинарный файл он находит через системное свойство `mockServer.binary`, затем через переменную окружения
`MOCK_SERVER_BINARY`, затем как `mock-server` в `PATH`.

Запустите сервер на свободном порту, один раз для класса:

```java
import org.junit.jupiter.api.AfterAll;
import org.mockserver.integration.ClientAndServer;

class InventoryClientTest {

    static ClientAndServer mockServer;

    @BeforeAll
    static void start() {
        mockServer = ClientAndServer.startClientAndServer(0); // 0: любой свободный порт
        // тестируемый код обращается к http://localhost:<mockServer.getLocalPort()>
    }

    @BeforeEach
    void reset() {
        mockServer.reset();
    }

    @AfterAll
    static void stop() {
        mockServer.stop();
    }
}
```

Расширение JUnit 5 (`@MockServerSettings` из `mockserver-junit-jupiter`, с исключённым собственным `mockserver-netty` в
пользу лаунчера) запускает и останавливает сервер за вас; параметры описаны в разделе [Запуск сервера](running.md).

Что выбрать:

| Java-лаунчер | Контейнер |
| --- | --- |
| не требует Docker | требует Docker |
| запускает процесс и ничего больше | создаёт контейнер при каждом холодном старте, если не используется повторно |
| запускает бинарный файл, собранный для машины с тестами | запускает образ, одинаковый на любой машине |
| использует сеть машины с тестами | имеет собственную сеть, как в интеграционном тесте из нескольких сервисов |
| только Java | любой язык |

В любом случае обратный вызов-класс выполняется как [плагин обратного вызова](../../../callback-plugins.md), а не в JVM
теста.

## Ограничить память

Сервер хранит две растущие вещи: **журнал событий**, где лежат записанные запросы и то, что сервер с ними сделал, и
ожидания. Каждая ограничена числом: `maxLogEntries` и `maxExpectations`. Их значения по умолчанию определяются памятью,
которую серверу разрешено использовать: лимитом памяти контейнера, если он есть, иначе памятью машины. Без лимита на
большой машине это 250 000 записей журнала и 15 000 ожиданий. Поэтому лимит памяти контейнера снижает и эти границы:

```java
static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withCreateContainerCmdModifier(cmd ->
        cmd.getHostConfig().withMemory(512 * 1024 * 1024L).withMemorySwap(512 * 1024 * 1024L));
```

Чтобы задать границу напрямую, укажите её переменной окружения, например журнал в 10 000 записей, которого с запасом
хватает набору, сбрасывающемуся между тестами:

```java
inventory.withEnv("MOCKSERVER_MAX_LOG_ENTRIES", "10000");
```

Размер кучи в `JAVA_TOOL_OPTIONS` (`-Xmx128m`) читается так же: он задаёт память, от которой берутся значения по
умолчанию, здесь 13 824 записи журнала и 11 059 ожиданий. Любая другая опция в этой переменной не действует, и сервер
предупреждает об этом при запуске, называя каждую. Сколько памяти занимает каждая запись, описано в разделе
[Эксплуатация](operations.md), а измеренную память сервера под нагрузкой показывает страница
[Бенчмарки](https://oxidestack.github.io/mock-server/benchmarks/).

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| узнать, что происходит при запуске, и замерить это | [Время запуска](startup-time.md) |
| использовать модули Testcontainers для других языков | [Testcontainers](testcontainers.md) |
| выбрать между образом, бинарным файлом, Helm и Java-лаунчером | [Запуск сервера](running.md) |
| получить клиент для вашего языка | [Клиенты](clients.md) |
