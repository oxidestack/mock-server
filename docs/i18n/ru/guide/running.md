# Запуск сервера

<!-- languages:begin -->
[English](../../../guide/running.md) · **Русский** · [中文](../../zh/guide/running.md) · [Español](../../es/guide/running.md)
<!-- languages:end -->
<!-- translation of docs/guide/running.md: 5727817d320e -->

mock-server — один исполняемый файл, который обслуживает всё на одном порту, `1080`, если вы не выберете другой: и
запросы, которые он мокает или проксирует, и REST API под `/mockserver/`, которым тесты им управляют. Эта страница
показывает каждый способ его запустить — от контейнера на вашем ноутбуке до сервера, который Java-тест запускает
сам, — и заканчивается полной командной строкой.

```mermaid
flowchart TD
    accTitle: Выбор способа запуска mock-server
    accDescr: Docker ведёт к образу, Testcontainers или Compose; Java-набор тестов без Docker использует Java-лаунчер; в остальных случаях — бинарный файл.
    Q1{Есть ли Docker там, где работают тесты?}
    Q1 -->|да| Q2{Кто запускает сервер?}
    Q2 -->|сам тест| TC[Testcontainers]
    Q2 -->|вы или задача CI| D[docker run, Docker Compose]
    Q2 -->|кластер Kubernetes| H[Helm-чарт]
    Q1 -->|нет| Q3{Это набор Java-тестов?}
    Q3 -->|да| J[Java-лаунчер поверх бинарного файла]
    Q3 -->|нет| B[Бинарный файл из релиза]
```

В примерах на этой странице запускается сервер для тестов сервиса склада: тестируемый код вызывает
`GET /inventory/42` и получает небольшой JSON-документ.

## Запуск в Docker

Образ содержит исполняемый файл и больше ничего. Запустите его, опубликовав порт `1080`:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Сервер готов, когда его конечная точка статуса отвечает `200`, сообщая версию и порты, которые он слушает:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

Встроенная проверка работоспособности образа обращается к той же конечной точке. Загрузка, проверка подписи,
проброс портов, лимиты памяти и каталог `/config` описаны на странице [Установка](installation.md).

## Запуск без Docker

К каждому релизу на GitHub прикреплён подписанный исполняемый файл для Linux (amd64, arm64) и macOS (Apple silicon,
Intel) вместе с контрольной суммой и SBOM. Команды, которые его скачивают и проверяют, есть на странице
[Установка](installation.md). Распакованный, он запускается так:

```sh
./mock-server run -p 1080
```

Тот же исполняемый файл дают ещё два способа: собрать его из клона репозитория командой `cargo build --release`
([Установка](installation.md)) или скопировать `/mock-server` из образа — это статическая сборка для Linux, которая
работает на любом хосте Linux своей архитектуры
([Установка](installation.md)).

`run` — подкоманда по умолчанию, поэтому `./mock-server -p 1080` делает то же самое, как и давние флаги
`./mock-server -serverPort 1080` ([Устаревшие флаги](#устаревшие-флаги)). Все параметры перечислены в разделе
[Запуск из командной строки](#запуск-из-командной-строки).

## Запуск из тестов

Сервер, который прогон тестов запускает и останавливает сам, не требует заранее подготовленного окружения. Это делают
два способа: контейнер через Testcontainers — везде, где работает Docker, — и, для наборов на Java, Java-лаунчер,
который запускает бинарный файл как процесс за тем самым Java API, которым уже пользуются тесты JUnit и Spring.

В обоих случаях запускайте один сервер на весь набор и сбрасывайте его между тестами: сброс занимает миллисекунды, а
новый сервер — намного дольше ([Быстрые тесты](../../../guide/fast-tests.md)).

### Testcontainers

Модули Testcontainers есть для Java, JavaScript, Python, Go, .NET, Rust, Ruby и PHP. Каждый запускает этот образ,
когда вы передаёте ему имя образа, ждёт готовности сервера и удаляет контейнер, когда тесты заканчиваются. В Java:

```java
MockServerContainer mockServer = new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
        .asCompatibleSubstituteFor("mockserver/mockserver"));
mockServer.start();
```

[Testcontainers](../../../guide/testcontainers.md) описывает модуль, зависимость и пример для каждого языка.

### Java-лаунчер

Интеграции Java-тестов (`ClientAndServer`, правило JUnit 4, расширение JUnit 5, слушатель Spring-тестов и стартер
Spring Boot) запускают свой сервер через артефакт `org.mock-server:mockserver-netty`. **Java-лаунчер** — это артефакт
с теми же классами, который вместо этого запускает бинарный файл этого сервера отдельным процессом, так что эти
интеграции и ваши тесты работают поверх него без изменений.

Соберите его из клона этого репозитория; `make java-launcher` устанавливает его в ваш локальный репозиторий Maven как
`io.github.oxidestack:mockserver-netty:0.1.0` (в Maven Central его пока нет). Затем в своей сборке исключите
`mockserver-netty` из используемой интеграции и добавьте лаунчер вместо него. Для расширения JUnit 5:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-junit-jupiter</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
    <exclusions>
        <exclusion>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-netty</artifactId>
        </exclusion>
    </exclusions>
</dependency>
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

Остальные интеграции — `mockserver-junit-rule`, `mockserver-spring-test-listener` и
`mockserver-spring-boot-starter`, с тем же исключением; коду, который сам вызывает `ClientAndServer`, нужен только
лаунчер вместо `mockserver-netty`. Используйте обычные артефакты: «теневые» (shaded) `*-no-dependencies`
(`mockserver-junit-jupiter-no-dependencies` и другие) несут внутри собственный `ClientAndServer`, который никакое
исключение не удалит.

Лаунчер ищет бинарный файл в таком порядке и, если нигде его нет, не запускает сервер, выдавая сообщение со всеми
тремя вариантами:

1. системное свойство `mockServer.binary`, например заданное в `systemPropertyVariables` Surefire;
2. переменная окружения `MOCK_SERVER_BINARY`;
3. `mock-server` в `PATH`.

Консольный вывод сервера идёт в стандартный вывод этой JVM либо, с дозаписью, в файл, названный системным свойством
`mockServer.log`. Каждое системное свойство `mockserver.*` тестовой JVM доходит до каждого запускаемого ею сервера как
конфигурация, читаемая при запуске этого сервера. Сервер останавливается на `stop()` или когда JVM завершается; JVM,
убитая через `SIGKILL`, оставляет его работать.

Что меняет граница процесса:

- **Внутренностей сервера внутри JVM нет.** `getDnsPort()`, `registerListener`, `setLogEventListener`,
  `getScheduler` и `getRequestsInFlight` бросают `UnsupportedOperationException`. Для мока DNS выберите порт сами через
  `mockserver.dnsPort` и пользуйтесь им.
- **Объект `Configuration` превращается в свойства `-Dmockserver.*`.** Поле, у которого нет формы свойства, например
  хранящее Java-объект, бросает исключение при передаче.
- **В сервер не загружаются классы Java.** Класс обратного вызова или `initializationClass` вместо этого называют
  [плагин обратных вызовов](../../../callback-plugins.md). Файлы находятся как в JVM: лаунчер передаёт серверу class path
  теста, так что спецификация, файл тела или инициализатор под `src/test/resources` разрешаются.

[`docs/divergences.md`](../../../divergences.md) («In-JVM entry points») перечисляет каждое из этих отличий с причиной.

### Клиентский API: запуск и остановка

`ClientAndServer` запускает сервер и даёт подключённый к нему клиент. Запустите его один раз на тестовый класс и
остановите после:

```java
import static org.mockserver.integration.ClientAndServer.startClientAndServer;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockserver.integration.ClientAndServer;

class InventoryClientTest {

    static ClientAndServer mockServer;

    @BeforeAll
    static void startServer() {
        mockServer = startClientAndServer(1080);
    }

    @AfterAll
    static void stopServer() {
        mockServer.stop();
    }

    @Test
    void readsTheStockLevel() {
        mockServer
            .when(request().withMethod("GET").withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // вызовите клиент склада, нацеленный на http://localhost:1080
    }
}
```

`startClientAndServer()` без порта выбирает свободный, который возвращает `mockServer.getPort()`; с несколькими
портами (`startClientAndServer(1080, 1081)`) сервер слушает на всех. В последующих примерах показанные здесь импорты
опущены.

### Запуск через правило JUnit 4

`MockServerRule` запускает сервер на свободном порту перед первым тестом класса и останавливает после последнего. Он
присваивает клиент каждому полю типа `MockServerClient`, а `mockServerRule.getClient()` возвращает того же клиента:

```java
public class InventoryClientTest {

    @Rule
    public MockServerRule mockServerRule = new MockServerRule(this);

    private MockServerClient mockServerClient;

    @Test
    public void readsTheStockLevel() {
        mockServerClient
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // клиент склада обращается к http://localhost:<mockServerRule.getPort()>
    }
}
```

Его зависимость — `org.mock-server:mockserver-junit-rule:9.2.0` с исключением, показанным выше. Конструкторы:

| Конструктор | Сервер |
| --- | --- |
| `MockServerRule(Object target)` | по одному на тестовый класс, на свободном порту |
| `MockServerRule(Object target, boolean perTestSuite)` | при `true` — один на все классы JVM |
| `MockServerRule(Object target, Integer... ports)` | по одному на тестовый класс, на заданных портах |
| `MockServerRule(Object target, boolean perTestSuite, Integer... ports)` | оба |

`getPort()` возвращает порт, который слушает сервер.

### Запуск через тестовое расширение JUnit 5

`MockServerExtension` запускает сервер перед первым тестом класса и останавливает после последнего. Он внедряет
`MockServerClient` или `ClientAndServer` в любой конструктор, метод жизненного цикла или тестовый метод, который его
запрашивает:

```java
@ExtendWith(MockServerExtension.class)
class InventoryClientTest {

    private final MockServerClient mockServer;

    InventoryClientTest(MockServerClient mockServer) {
        this.mockServer = mockServer;
    }

    @Test
    void readsTheStockLevel() {
        mockServer
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // ...
    }
}
```

Метод `@BeforeEach` или тестовый метод получает клиента так же, параметром:
`void readsTheStockLevel(MockServerClient mockServer)`.

`@MockServerSettings` задаёт параметры расширения и сам регистрирует расширение: ставьте его на класс отдельно, никогда
вместе с `@ExtendWith(MockServerExtension.class)`, которое запустило бы второй сервер на тех же портах.

```java
@MockServerSettings(ports = {1080}, resetBeforeEach = true)
class InventoryClientTest {
    // ...
}
```

| Настройка | По умолчанию | Что делает |
| --- | --- | --- |
| `ports` | свободный порт | порты, которые слушает сервер |
| `perTestSuite` | `false` | при `true` — один сервер на все классы JVM |
| `resetBeforeEach` | `false` | при `true` сервер сбрасывается (ожидания, записанные запросы и журналы) перед каждым тестом, раньше любого метода `@BeforeEach`; с `perTestSuite` — перед каждым тестом каждого класса |

При включённом моке DNS `getDnsPort()` через лаунчер недоступен: задайте `mockserver.dnsEnabled=true` и
`mockserver.dnsPort` по своему выбору и пользуйтесь этим портом.

### Запуск через Spring TestExecutionListener

`@MockServerTest` из `org.mock-server:mockserver-spring-test-listener:9.2.0` запускает один сервер на свободном порту
для тестовых классов, которые его несут, сбрасывает его после каждого теста и останавливает, когда JVM завершается. Он
присваивает клиент каждому полю `MockServerClient` и делает порт доступным вашей конфигурации Spring:

```java
@RunWith(SpringRunner.class)
@MockServerTest("inventory.url=http://localhost:${mockServerPort}")
@ContextConfiguration(classes = InventoryClientConfig.class)
public class InventoryClientTest {

    @Autowired
    private InventoryClient inventoryClient;   // читает ${inventory.url}

    @MockServerPort
    private Integer mockServerPort;

    private MockServerClient mockServerClient;

    @Test
    public void readsTheStockLevel() {
        mockServerClient
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // inventoryClient.stockOf("42") обращается к серверу
    }
}
```

- **Свойства.** Каждая строка `@MockServerTest` — тестовое свойство; `${mockServerPort}` в ней становится портом
  сервера. Свойство с именем `mockserver.*` вместо этого настраивает сервер ([Конфигурация](configuration.md)),
  например `"mockserver.logLevel=WARN"`. Сервер общий, поэтому остаются `mockserver.*` свойства того класса, который
  запустил его первым.
- **Порт.** `@MockServerPort` внедряет его в поле.
- **DNS.** При `mockserver.dnsEnabled=true` порт DNS дают `${mockServerDnsPort}` и `@MockServerDnsPort`. Они читают его
  у сервера внутри JVM, которого у лаунчера нет: задайте `mockserver.dnsPort` и пользуйтесь этим значением.
- **Инициализаторы.** `mockserver.initializationJsonPath` загружает ожидания из JSON-файла. `mockserver.initializationClass`
  называет инициализатор плагина обратных вызовов; без него сервер предупреждает, что настройка не действует
  ([расхождения](../../../divergences.md), «Startup with JVM-only input»).
- **Параллельные тесты.** Единственный сервер обслуживает каждый класс, поэтому классы, выполняемые параллельно, видят
  ожидания друг друга, если только каждый шаблон запроса не несёт значение, уникальное для своего теста ([Параллельный
  запуск тестов](running-tests-in-parallel.md)).

#### Один сервер на сервис

Когда тестируемый код вызывает несколько сервисов, `@MockServerInstance` запускает по серверу на каждый, каждый на
своём свободном порту, а `@InjectMockServer("<name>")` выдаёт тесту клиента этого экземпляра:

```java
@RunWith(SpringRunner.class)
@SpringBootTest
@MockServerInstance(name = "inventory", baseUrlProperties = "inventory.url")
@MockServerInstance(
    name = "payments",
    portProperties = "payments.port",
    initializationJsonPath = "src/test/resources/payments"
)
public class CheckoutTest {

    @InjectMockServer("inventory")
    private MockServerClient inventory;

    @InjectMockServer("payments")
    private MockServerClient payments;

    @Test
    public void reservesStockThenCharges() {
        inventory
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // выполните оформление заказа, затем:
        payments.verify(request().withPath("/payments"), VerificationTimes.once());
    }
}
```

| Атрибут | Что делает |
| --- | --- |
| `name` | имя экземпляра: буквы, цифры, `-` и `_`; один раз на тестовый класс и его суперклассы |
| `portProperties` | свойства, которым присваивается порт экземпляра, перекрывая `application.properties` и `@TestPropertySource` |
| `baseUrlProperties` | свойства, которым присваивается его базовый URL, `http://localhost:<port>` |
| `initializationJsonPath` | ожидания, загружаемые только в этот экземпляр: файл, ресурс class path, glob вида `src/test/resources/payments/*.json` или каталог (каждый `*.json` прямо в нём) |
| `properties` | настройки `mockserver.*` только для этого экземпляра |

Каждый экземпляр также задаёт `mockserver.<name>.port` и `mockserver.<name>.baseUrl`. После каждого теста экземпляр
сбрасывается и снова загружает свои начальные ожидания, так что они действуют для каждого теста, а время жизни
отсчитывается от этого сброса. Экземпляр останавливается, когда закрывается последний использующий его контекст
Spring: обычно при завершении JVM, раньше — для контекста, помеченного `@DirtiesContext` или вытесненного из кэша
Spring. Классы, объявляющие одно и то же имя и настройки, делят экземпляр; не вызывайте `stop()` у внедрённого и не
запускайте параллельно в одной JVM классы, которые делят один.

### Версии Spring Boot

Клиенту Java и его тестовым интеграциям нужны Java 17 и пространство имён `jakarta`, поэтому они работают со Spring
Boot 3 и новее (Spring Framework 6 и новее). Java-лаунчер тоже собран для Java 17.

| Spring Boot | Spring Framework | Пространство имён | Интеграции |
| --- | --- | --- | --- |
| 3.x и новее | 6 и новее | `jakarta` | поддерживаются |
| 2.x | 5.x | `javax` | не цель: запускайте образ или бинарный файл и используйте клиент против него |

### Много серверов в одном прогоне тестов

Каждый сервер держит свои ожидания и журнал событий в ограниченных хранилищах, чьи размеры по умолчанию следуют
доступной ему памяти, вплоть до 15000 ожиданий (`maxExpectations`) и 250000 записей журнала (`maxLogEntries`). Набор,
который запускает много серверов, может держать их небольшими в режиме разработки, `-Dmockserver.devMode=true` на
тестовой JVM, который лаунчер передаёт каждому запускаемому серверу: оба хранилища вмещают по 1000 записей. Полное
хранилище отбрасывает самые старые записи, поэтому проверка может перестать находить запрос, когда на один сервер
пришло больше 1000; задайте `mockserver.maxLogEntries` или `mockserver.maxExpectations` сами, чтобы поднять любой из
лимитов: явно заданный размер всегда побеждает режим разработки.

## Запуск в Docker Compose

Как сервис Compose сервер запускается вместе с остальными сервисами тестового окружения. Этот загружает ожидания
сервиса склада из файла, смонтированного в `/config`:

```yaml
services:
  inventory:
    image: quay.io/oxidestack/mock-server:9.2.1
    ports:
      - "1080:1080"
    environment:
      MOCKSERVER_INITIALIZATION_JSON_PATH: /config/inventory.json
    volumes:
      - ./mocks:/config
```

Каждая настройка — переменная окружения, `MOCKSERVER_` и имя свойства в верхнем регистре со знаками подчёркивания
([Конфигурация](configuration.md)). Тот же сервис с другими настройками покрывает типичные случаи:

| Чтобы | Задайте |
| --- | --- |
| отдавать моки, созданные из спецификации OpenAPI | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH: /config/inventory-api.yaml` |
| проксировать на настоящий сервис и записывать то, что проходит | `MOCKSERVER_PROXY_REMOTE_HOST`, `MOCKSERVER_PROXY_REMOTE_PORT` и `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS: "true"` с `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH` ([Запись и воспроизведение](record-and-replay.md)) |
| проксировать на настоящий сервис и проверять его трафик по спецификации | `command: proxy --to inventory:8080 --validate-openapi /config/inventory-api.yaml` ([Прокси с проверкой контракта](#прокси-с-проверкой-контракта)) |
| прокси с добавленной задержкой и ошибками | ожидания, которые пересылают с задержкой или проваливают долю запросов ([Хаос-тестирование](chaos-testing.md)) |

Точка входа образа — исполняемый файл, поэтому `command` сервиса — это его командная строка. Проброс портов, файлы
свойств и другие примеры Compose есть на странице [Установка](installation.md).

## Запуск в Kubernetes

Helm-чарт запускает сервер как Deployment с Service:

```sh
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 mock-server oci://quay.io/oxidestack/charts/mock-server
```

[Helm и Kubernetes](kubernetes.md) описывает проверку чарта, его значения, постоянное хранение, TLS, кластеризацию и
доступ к серверу из ваших тестов. Серверу, общему для нескольких команд или конвейеров, посвящено
[Централизованное развёртывание](centralised-deployment.md).

## Загрузка ожиданий при старте

Как бы он ни был запущен, сервер может стартовать с уже готовыми ожиданиями и сохранять созданные позже между
перезапусками:

| Чтобы | Командная строка | Переменная окружения |
| --- | --- | --- |
| загрузить ожидания из JSON-файла или glob | `--init <fileOrGlob>` | `MOCKSERVER_INITIALIZATION_JSON_PATH` |
| перезагружать их при изменении файлов | `--watch` | `MOCKSERVER_WATCH_INITIALIZATION_JSON=true` |
| создать ожидания из спецификации OpenAPI | `--openapi <fileOrUrl>` | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH` |
| хранить ожидания в файле между перезапусками | `--persist <file> --init <file>` | `MOCKSERVER_PERSIST_EXPECTATIONS=true`, `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH` и `MOCKSERVER_INITIALIZATION_JSON_PATH`, называющие один и тот же файл |

С образом смонтируйте файлы и назовите их:

```sh
docker run --rm -p 1080:1080 \
    -v "$(pwd)/mocks:/config" \
    -e MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json \
    quay.io/oxidestack/mock-server:9.2.1
```

Работающий сервер также принимает ожидания пакетом из файлов других инструментов: файла HAR, сохранённого со вкладки
«Сеть» браузера, коллекции Postman, маппингов WireMock и другого — через `PUT /mockserver/import`. Здесь браузер
записал один вызов сервиса склада:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/import?format=har" --data-binary @- <<'EOF'
{"log": {"version": "1.2", "creator": {"name": "browser", "version": "1"}, "entries": [{
  "request": {"method": "GET", "url": "http://localhost:1080/inventory/42", "headers": [], "queryString": []},
  "response": {"status": 200, "headers": [{"name": "Content-Type", "value": "application/json"}],
    "content": {"mimeType": "application/json", "text": "{\"sku\": \"42\", \"inStock\": 3}"}}}]}}
EOF
```

С этого момента сервер отвечает на этот запрос так, как записано:

```bash
curl -i http://localhost:1080/inventory/42
```

Подробности — в разделах [Инициализация ожиданий](initializing-expectations.md), [Сохранение
ожиданий](persisting-expectations.md) и [Импорт ожиданий](importing-expectations.md).

## Запуск из командной строки

```text
mock-server [subcommand] [options]
```

### Подкоманды

| Подкоманда | Что делает | Пример |
| --- | --- | --- |
| `run` | запускает сервер для мокинга и проксирования; по умолчанию, поэтому голые параметры — это `run` | `mock-server run -p 1080` |
| `ui` | запускает сервер и открывает [дашборд](dashboard.md) в браузере | `mock-server ui -p 1080` |
| `proxy` | запускает сервер как пересылающий прокси, более короткий `run --proxy-to` | `mock-server proxy --to inventory.example.com:8080 -p 1080` |
| `openapi` | запускает сервер с ожиданиями, созданными из спецификации OpenAPI | `mock-server openapi ./inventory-api.yaml -p 1080` |
| `import` | загружает ожидания из JSON-файла в уже работающий сервер | `mock-server import ./inventory.json -p 1080` |
| `lint` | проверяет файлы ожиданий на ожидания, которые не могут сработать как написаны; сервер не нужен | `mock-server lint ./inventory.json` |
| `demo` | запускает сервер с примерами ожиданий и печатает, что попробовать | `mock-server demo -p 1080` |
| `version` | печатает версию и завершается | `mock-server version` |
| `help` | печатает справку по команде или по одной подкоманде | `mock-server help run` |

### Параметры run

| Параметр | Что делает | Свойство |
| --- | --- | --- |
| `-p`, `--port <ports>` | порт или список портов через запятую (`1080,1081`); каждый обслуживает HTTP, HTTPS и все протоколы прокси | `serverPort` |
| `--proxy-to <target>` | пересылает запросы, которым не подошло ни одно ожидание, на `host:port`, `https://host[:port]` (443 по умолчанию) или `http://host[:port]` (80); хост без порта и без схемы отвергается | `proxyRemoteHost`, `proxyRemotePort` |
| `--init <fileOrGlob>` | создаёт ожидания из JSON-файла или glob при старте | `initializationJsonPath` |
| `--openapi <fileOrUrl>` | создаёт ожидания из спецификации OpenAPI при старте | `initializationOpenAPIPath` |
| `--watch` | перезагружает файлы `--init` или `--openapi` при их изменении, проверяя каждые 5 секунд (`watchInitializationJsonPollPeriodMillis`) | `watchInitializationJson` |
| `--persist <file>` | записывает ожидания в файл по мере их изменения; передайте тот же файл в `--init`, чтобы загрузить его при следующем запуске | `persistExpectations`, `persistedExpectationsPath` |
| `-l`, `--log-level <level>` | `TRACE`, `DEBUG`, `INFO` (по умолчанию), `WARN`, `ERROR` или `OFF`; `FINEST`, `FINE`, `WARNING` и `SEVERE` тоже принимаются | `logLevel` |
| `--dev` | режим разработки: не больше 1000 ожиданий и 1000 записей журнала, если не задано явно ([Много серверов в одном прогоне тестов](#много-серверов-в-одном-прогоне-тестов)) | `devMode` |
| `--validate-openapi <spec>` | проверяет каждый пересылаемый или проксируемый запрос и ответ на него по спецификации OpenAPI: файлу, URL или самому документу | `validateProxyOpenAPISpec` |
| `--validate-enforce` | вместе с `--validate-openapi` отвергает запрос, нарушающий спецификацию, ответом `400` и заменяет ответ, который её нарушает, на `502` | `validateProxyEnforce` |
| `--proxy-setup` | настраивает сервер как прокси, перехватывающий TLS, со своим центром сертификации, и печатает настройки, нужные клиенту ([Настройка тестируемой системы](configuring-sut.md)) | `proxySetup` |
| `--print-config` | печатает действующую конфигурацию и завершается ([ниже](#просмотр-действующей-конфигурации)) | |
| `-D<key>=<value>` | задаёт любое свойство, `-Dmockserver.logLevel=WARN`; можно повторять | любое |
| `--extensions <classes>` | называет классы расширений Java, которые этот сервер загрузить не может: запуск завершается ошибкой, если названо хоть одно ([Расширения](../../../guide/extensions.md)) | `extensions` |
| `-h`, `--help` | печатает справку | |

Каждое свойство — `mockserver.<name>`, оно же задаётся переменной окружения `MOCKSERVER_<NAME>`
([Конфигурация](configuration.md)).

### Параметры остальных подкоманд

| Подкоманда | Аргументы и параметры |
| --- | --- |
| `proxy` | `--to <target>` (обязательно, как `--proxy-to` выше), `-p`, `-l`, `--validate-openapi`, `--validate-enforce` |
| `openapi` | `<fileOrUrl>` (обязательно), `-p`, `-l` |
| `import` | `<file>` (обязательно): одно ожидание или массив, в том виде, как их записывают `--persist` и экспорт дашборда; `-p <port>` (обязательно) и `-H`, `--host <host>` (по умолчанию `localhost`) работающего сервера |
| `lint` | `<file>...` (один или несколько, проверяются вместе в заданном порядке); `--json` — отчёт в виде JSON; `--strict` — завершиться с `1` при предупреждении |
| `demo` | `-p` (по умолчанию `1080`), `-l`, `-D<key>=<value>` |

`import` создаёт каждое ожидание или обновляет ожидание с тем же `id` и завершается с ненулевым статусом, если файл
отсутствует или некорректен либо сервер недоступен.

`lint` не запускает сервер и не меняет файлы. Он называет каждую находку с файлом и позицией ожидания в нём, считая от
0:

```text
inventory.json [1] any method inventory/7
  WARNING PATH_MISSING_LEADING_SLASH: never matches: request paths always start with /, so use "/inventory/7"
checked 2 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

Он завершается с `0`, если нашёл только предупреждения, с `1` при предупреждении под `--strict` и с `1`, если файл
не читается или содержит недопустимое ожидание. Каждое правило объясняет [Диагностика
совпадений](../../../guide/troubleshooting-matching.md).

`demo` отвечает на `GET /hello` и `GET /users/{id}` и печатает адрес дашборда и команды `curl`, которые стоит
попробовать.

### Примеры

```sh
# моки склада из файла, с перезагрузкой при его изменении
mock-server run -p 1080 --init ./inventory.json --watch

# два порта
mock-server run -p 1080,1081

# моки из спецификации; ожидания, созданные позже, сохраняются между перезапусками
mock-server run -p 1080 --openapi ./inventory-api.yaml --persist ./expectations.json

# запросы, которым не подошло ни одно ожидание, уходят на настоящий сервис
mock-server run -p 1080 --proxy-to https://inventory.example.com

# проверка файлов в CI, с отказом при любом предупреждении
mock-server lint --strict ./inventory.json ./orders.json
```

### Прокси с проверкой контракта

С `--validate-openapi` прокси проверяет трафик между клиентом и настоящим сервисом по спецификации сервиса. Начните
без `--validate-enforce`: всё проходит без изменений, а каждое нарушение записывается как событие
`OPENAPI_REQUEST_VALIDATION_FAILED` или `OPENAPI_RESPONSE_VALIDATION_FAILED` с методом, путём, нарушением и местом в
схеме. События видны в журнале и на дашборде:

```sh
mock-server proxy --to https://inventory.example.com -p 1080 \
    --validate-openapi ./inventory-api.yaml
```

Когда журнал чист, добавьте `--validate-enforce`, чтобы остановить нарушения: запрос, нарушающий спецификацию,
получает `400`, а нарушающий её ответ заменяется на `502`. О потоковом ответе (chunked или server-sent events)
только сообщается, поскольку его заголовки дошли до клиента раньше, чем тело завершено.

### Просмотр действующей конфигурации

`--print-config` печатает каждое свойство как `name = value   [source]`, где источник — системное свойство (`-D`),
файл свойств, переменная окружения или значение по умолчанию; параметры `-p` и `-l` в отчёт не входят. Изменённое
свойство показывает значение по умолчанию, которое оно заменило, секреты печатаются как `***REDACTED***`, а каждый
ключ `mockserver.*` или `MOCKSERVER_*`, не являющийся известным свойством, перечисляется вместе со свойством, которое
он, скорее всего, означает. Работающий сервер выдаёт тот же отчёт в виде JSON; с `nonDefault=true` — только свойства
не со значениями по умолчанию:

```bash
curl -s "http://localhost:1080/mockserver/config?nonDefault=true"
```

### Откуда берётся настройка

Если одна настройка задана в нескольких местах, побеждает первое из этих:

1. командная строка (`-p 1080`);
2. системное свойство (`-Dmockserver.serverPort=1080`);
3. переменная окружения, длинная форма `MOCKSERVER_SERVER_PORT` раньше короткой `SERVER_PORT`;
4. файл свойств, `mockserver.properties`.

[Конфигурация](configuration.md) перечисляет имена каждого свойства и то, как разрешаются четыре, которыми владеет
командная строка (`serverPort`, `proxyRemoteHost`, `proxyRemotePort`, `logLevel`).

### Устаревшие флаги

Четыре флага с одним дефисом работают, как всегда, так что существующие скрипты и команды контейнеров запускаются без
изменений:

| Флаг | То же самое, что |
| --- | --- |
| `-serverPort <ports>` | `run -p <ports>` |
| `-proxyRemoteHost <host>` | хост из `run --proxy-to` |
| `-proxyRemotePort <port>` | порт из `run --proxy-to` |
| `-logLevel <level>` | `run -l <level>` |

```sh
mock-server -serverPort 1080 -proxyRemoteHost inventory.example.com -proxyRemotePort 8080 -logLevel WARN
```

### Консоль

Сервер пишет собственные строки журнала в консоль, каждую с временной меткой UTC, уровнем, источником и портом,
например `INFO mock_server::server: port=1080 started on port: 1080`; `RUST_LOG` фильтрует их по источнику. Журнал
событий, который показывают `PUT /mockserver/retrieve?type=LOGS` и дашборд, — отдельная запись того, что сделал
каждый запрос ([Эксплуатация](operations.md), [Отладка](debugging.md)).

## Лаунчеры, которые не запускают этот сервер

Некоторые пакеты, запускающие для вас мок-сервер, запускают Java-сервер, а не этот. У каждого здесь есть замена:

### Homebrew и npx

`brew install mockserver` и `npx -p mockserver-node mockserver run` устанавливают и запускают Java-сервер. Ни формулы
Homebrew, ни npm-пакета этого сервера не публикуется: скачайте бинарный файл
([Запуск без Docker](#запуск-без-docker)) или запустите образ.

### Плагин Maven

`mockserver-maven-plugin` запускает Java-сервер внутри JVM Maven или форкает его, а собственные зависимости плагина
нельзя заменить Java-лаунчером. Для сервера вокруг фазы `integration-test` используйте Testcontainers или Java-лаунчер
в самих тестах либо пусть сборка запускает бинарный файл (`mock-server run -p 1080`). `initializationJson` плагина —
это `--init` сервера; его `initializationClass`, класс Java, заменяется ожиданиями, которые создают тесты, или
JSON-инициализатором ([Инициализация ожиданий](initializing-expectations.md)).

### Модуль NPM и плагин Grunt

`mockserver-node` и его задача Grunt скачивают и запускают Java-сервер. Из Node.js запускайте образ (через модуль Node
для Testcontainers, [Testcontainers](../../../guide/testcontainers.md)) или бинарный файл как дочерний процесс и используйте против
него клиент Node, `mockserver-client`.

### Веб-архив (WAR)

`mockserver-war` и `mockserver-proxy-war` развёртывают Java-сервер в сервлет-контейнере. Этот сервер — не WAR:
запускайте образ или бинарный файл рядом с сервлет-контейнером, за собственным обратным прокси, если им нужно делить
имя хоста.

### Запуск через клиентскую библиотеку (бинарный пакет)

Клиенты Node, Python, Ruby, Go, .NET и Rust могут скачивать и запускать встроенный Java-сервер (их помощники
`ensureBinary`, `start`, `BinaryLauncher` и `launcher::start`, управляемые `MOCKSERVER_BINARY_BASE_URL`,
`MOCKSERVER_BINARY_CACHE` и `MOCKSERVER_SKIP_BINARY_DOWNLOAD`). Такого пакета этого сервера нет: запускайте образ или
бинарный файл сами, а эти библиотеки используйте только как клиенты ([Клиенты](clients.md)).

### Внутри процесса, без HTTP-сервера

Java-сервер может работать и внутри тестовой JVM вообще без порта, получая запросы как вызовы методов (например, для
обработчика AWS Lambda). Этот сервер — всегда процесс с портом: используйте `ClientAndServer` Java-лаунчера и
отправляйте запросы через интерфейс loopback.
