# Клиенты

<!-- languages:begin -->
[English](../../../guide/clients.md) · **Русский** · [中文](../../zh/guide/clients.md) · [Español](../../es/guide/clients.md)
<!-- languages:end -->
<!-- translation of docs/guide/clients.md: 44539c12526a -->

Ваши тесты создают ожидания и проверяют, что прошло через сервер, через его **control plane** — REST API под
`/mockserver/` на порту `1080`. Вызывать его можно любым HTTP-клиентом или клиентской библиотекой, которая оборачивает его
на языке ваших тестов: есть библиотеки для Java, JavaScript, Python, Ruby, Go, .NET, Rust и PHP. Эта страница говорит, где
взять каждую библиотеку, как направить её на этот сервер и как называется каждый вызов на каждом языке.

```mermaid
flowchart LR
    accTitle: Каждая клиентская библиотека отправляет control plane одни и те же REST-запросы
    J[Клиент Java] --> API
    N[Клиент Node] --> API
    P[Клиент Python] --> API
    O[Клиенты Ruby, Go, .NET, Rust, PHP] --> API
    C[curl или любой HTTP-клиент] --> API
    API["PUT /mockserver/expectation, /verify, /retrieve, /clear, /reset"] --> M[mock-server на порту 1080]
```

Библиотека не добавляет ничего, чего не делал бы сервер: каждый вызов — один запрос к control plane, так что всё, что
отправляет библиотека, может отправить и `curl`, а [Справочник API](api.md) это описывает. Какие версии библиотек
проверяются на этом сервере в CI, сказано на странице [Совместимость клиентов](../../../guide/client-compatibility.md). Версия библиотек —
`9.2.0`, версия REST API, который обслуживает этот сервер.

Примеры следуют одному сценарию из раздела [Первые шаги](../../../guide/getting-started.md): тестируемый код читает остаток товара 42 из
сервиса склада, `GET /inventory/42`, а тест имитирует этот сервис.

## Выбор клиента

| Язык | Пакет | Установка | Требуется |
| --- | --- | --- | --- |
| [Java](#java) | `org.mock-server:mockserver-client-java` в Maven Central | Maven или Gradle, ниже | Java 17 |
| [JavaScript](#javascript) | `mockserver-client` в npm | `npm install --save-dev mockserver-client@9.2.0` | Node.js |
| [Python](#python) | `mockserver-client` в PyPI | `pip install mockserver-client==9.2.0` | Python 3.9 |
| [Ruby](#ruby) | гем `mockserver-client` | `gem install mockserver-client -v 9.2.0` | Ruby 3.0 |
| [Go](#go) | `github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9` | `go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9@v9.2.0` | Go 1.21 |
| [.NET](#net) | `MockServerClient` в NuGet | `dotnet add package MockServerClient --version 9.2.0` | .NET Standard 2.0 или .NET 8 |
| [Rust](#rust) | крейт `mockserver-client` | `cargo add --dev mockserver-client@9.2.0` | Rust 1.75 |
| [PHP](#php) | `mock-server/mockserver-client` в Packagist | `composer require --dev mock-server/mockserver-client:9.2.0` | PHP 8.1 |

Вашего языка нет в списке? Отправляйте запросы из вкладок **REST API** ниже HTTP-клиентом вашего языка.

## Управление сервером из теста

Когда сервер работает на `localhost:1080` ([Запуск сервера](../../../guide/running.md)), тест через своего клиента делает три вещи:
создаёт ожидание до запуска тестируемого кода, затем проверяет, что код запросил товар 42 ровно один раз, и сбрасывает
сервер для следующего теста.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );

// ... запустите тестируемый код ...

mockServer.verify(request().withMethod("GET").withPath("/inventory/42"), VerificationTimes.exactly(1));
mockServer.reset();
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});

// ... запустите тестируемый код ...

await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1); // не меньше 1, не больше 1
await mockServer.reset();
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

with MockServerClient("localhost", 1080) as mock_server:
    mock_server.when(
        HttpRequest(method="GET", path="/inventory/42")
    ).respond(
        HttpResponse(
            status_code=200,
            headers={"Content-Type": ["application/json"]},
            body='{"sku": "42", "inStock": 3}',
        )
    )

    # ... запустите тестируемый код ...

    mock_server.verify(HttpRequest(method="GET", path="/inventory/42"), VerificationTimes.exactly(1))
    mock_server.reset()
```

**Ruby**

```ruby
require 'mockserver-client'

mock_server = MockServer::Client.new('localhost', 1080)

mock_server.when(
  MockServer::HttpRequest.new(method: 'GET', path: '/inventory/42')
).respond(
  MockServer::HttpResponse.new(
    status_code: 200,
    headers: { 'Content-Type' => ['application/json'] },
    body: '{"sku": "42", "inStock": 3}'
  )
)

# ... запустите тестируемый код ...

mock_server.verify(
  MockServer::HttpRequest.new(method: 'GET', path: '/inventory/42'),
  times: MockServer::VerificationTimes.exactly(1)
)
mock_server.reset
mock_server.close
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

mockServer := mockserver.New("localhost", 1080)

_, err := mockServer.When(
    mockserver.Request().Method("GET").Path("/inventory/42"),
).Respond(
    mockserver.Response().
        StatusCode(200).
        Header("Content-Type", "application/json").
        Body(`{"sku": "42", "inStock": 3}`),
)
if err != nil {
    t.Fatal(err)
}

// ... запустите тестируемый код ...

if err := mockServer.Verify(
    mockserver.Request().Method("GET").Path("/inventory/42"),
    mockserver.ExactlyTimes(1),
); err != nil {
    t.Fatal(err)
}
mockServer.Reset()
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var mockServer = new MockServerClient("localhost", 1080);

mockServer.When(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42")
).Respond(
    HttpResponse.Response()
        .WithStatusCode(200)
        .WithHeader("Content-Type", "application/json")
        .WithBody("{\"sku\": \"42\", \"inStock\": 3}")
);

// ... запустите тестируемый код ...

mockServer.Verify(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"),
    VerificationTimes.ExactlyTimes(1)
);
mockServer.Reset();
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};

let mock_server = ClientBuilder::new("localhost", 1080).build()?;

mock_server
    .when(HttpRequest::new().method("GET").path("/inventory/42"))
    .respond(
        HttpResponse::new()
            .status_code(200)
            .header("Content-Type", "application/json")
            .body(r#"{"sku": "42", "inStock": 3}"#),
    )?;

// ... запустите тестируемый код ...

mock_server.verify(
    HttpRequest::new().method("GET").path("/inventory/42"),
    VerificationTimes::exactly(1),
)?;
mock_server.reset()?;
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\VerificationTimes;

$mockServer = new MockServerClient('localhost', 1080);

$mockServer->when(
    HttpRequest::request()->method('GET')->path('/inventory/42')
)->respond(
    HttpResponse::response()
        ->statusCode(200)
        ->header('Content-Type', 'application/json')
        ->body('{"sku": "42", "inStock": 3}')
);

// ... запустите тестируемый код ...

$mockServer->verify(
    HttpRequest::request()->method('GET')->path('/inventory/42'),
    VerificationTimes::exactly(1)
);
$mockServer->reset();
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'

# этот запрос отправляет тестируемый код
curl -i http://localhost:1080/inventory/42

curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'

curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

### Когда проверка не проходит

На проверку, которая не выполняется, сервер отвечает `406 Not Acceptable` и сообщением со списком полученных запросов;
каждая библиотека превращает этот ответ в сбой, принятый в её языке, с тем же сообщением:

| Клиент | Проверка не прошла | Сервер недоступен |
| --- | --- | --- |
| Java | бросает `AssertionError` | бросает непроверяемое исключение |
| JavaScript | возвращённый promise отклоняется | возвращённый promise отклоняется |
| Python | вызывает `mockserver.exceptions.MockServerVerificationError`, подкласс `AssertionError` | вызывает `MockServerConnectionError` |
| Ruby | вызывает `MockServer::VerificationError` | вызывает `MockServer::ConnectionError` |
| Go | возвращает `*mockserver.VerificationError` | возвращает ошибку |
| .NET | бросает `MockServer.Client.Exceptions.VerificationException` | бросает `MockServerClientException` |
| Rust | возвращает `Err(Error::VerificationFailure(message))` | возвращает другой `Err` |
| PHP | бросает `MockServer\Exception\VerificationException` | бросает `MockServer\Exception\ConnectionException` |

Поскольку сбои Java и Python — это `AssertionError`, тестовая среда сообщает о них как о непройденных утверждениях, а не
как об ошибках. Сообщение и все виды проверок показывает страница [Проверка](../../../guide/verification.md).

## Запуск сервера для тестов

Библиотеки обращаются к серверу; ни одна из них не запускает этот. Запускайте mock-server до начала тестов — как образ,
бинарный файл или модуль Testcontainers ([Запуск сервера](../../../guide/running.md), [Testcontainers](../../../guide/testcontainers.md)) — и направляйте
клиента на его хост и порт.

В нескольких библиотеках есть и вызов, который скачивает и запускает собственный комплект сервера: `setupMockServer()` в
JavaScript (через пакет `mockserver-node`), фикстура pytest `mockserver`, когда `MOCKSERVER_HOST` не задан,
`MockServer::BinaryLauncher` в Ruby, `mockserver.StartServer` в Go, `MockServerBinaryLauncher.Start` в .NET,
`mockserver_client::launcher::start` в Rust и `BinaryLauncher` в PHP. Этот комплект — сервер на Java, а не mock-server, так
что не используйте эти вызовы и подключайтесь к серверу, который вы запустили.

## Java

### Добавьте зависимость

Клиент Java — это `mockserver-client-java` в группе `org.mock-server` Maven Central. Maven:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-client-java</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

Gradle:

```kotlin
testImplementation("org.mock-server:mockserver-client-java:9.2.0")
```

Его POM объявляет собственные зависимости (Netty, Jackson и другие), которые Maven и Gradle разрешают вместе с вашими. Если
эти версии конфликтуют с версиями вашего проекта, используйте вместо него **`mockserver-client-java-no-dependencies`** той
же версии: те же классы, все зависимости включены в jar под переименованными пакетами, а POM не объявляет ни одной. Обе
формы работают с этим сервером без изменений.

Чтобы держать несколько артефактов `org.mock-server` на одной версии, подключите спецификацию зависимостей (BOM),
`mockserver-bom`, и объявляйте артефакты без версии. Она задаёт версии только артефактов `org.mock-server`, но не их
сторонних зависимостей:

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-bom</artifactId>
            <version>9.2.0</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>
```

В Gradle то же самое — `testImplementation(platform("org.mock-server:mockserver-bom:9.2.0"))`.

### Подключение к серверу

`new MockServerClient(host, port)` подключается к серверу по этому адресу; третий аргумент добавляет контекстный путь — для
сервера за обратным прокси, скажем, по `/mocks`. `MockServerClient.builder()` называет каждый параметр, по умолчанию это
`localhost` и `1080`:

```java
MockServerClient mockServer = MockServerClient.builder()
    .host("mocks.internal.example.com")
    .port(1080)
    .contextPath("/mocks")
    .secure(true)
    .build();
```

| Метод билдера (или метод клиента) | Что делает |
| --- | --- |
| `secure(true)` (`withSecure(true)`) | обращается к control plane по HTTPS; сервер принимает HTTP и HTTPS на одном порту ([TLS](../../../guide/tls.md)) |
| `controlPlaneJWT(token)` (`withControlPlaneJWT(token)`) | отправляет `Authorization: Bearer <token>` с каждым запросом к control plane; форма с `Supplier<String>` опрашивается заново для каждого запроса, для токена с истекающим сроком |
| `controlPlaneBasicAuthentication(user, password)` (`withControlPlaneBasicAuthentication(...)`) | отправляет вместо этого имя пользователя и пароль; сервер принимает их только по HTTPS, поэтому задайте и `secure(true)` |
| `proxyConfiguration(...)` | обращается к серверу через HTTP-прокси |
| `requestOverride(request)` | подмешивает заданные поля в каждый запрос, который отправляет клиент |

Как включить аутентификацию на сервере, рассказывает страница [Аутентификация control plane](control-plane-auth.md). Если
заданы и JWT, и имя пользователя, клиент отправляет JWT.

### Другие вызовы

Помимо вызовов, которые есть у каждого клиента ([Как называется каждый вызов](#как-называется-каждый-вызов)), клиент Java
оборачивает эти конечные точки:

| Вызов | Конечная точка | Что делает |
| --- | --- | --- |
| `upsert(expectations...)` | `PUT /mockserver/expectation` | создаёт ожидания, построенные как объекты `Expectation`, или заменяет ожидание с тем же `id` |
| `importExpectations(json)`, `importExpectationsFromFile(path)` | `PUT /mockserver/expectation` | загружает ожидания из JSON, одно или массив, в форме, которую возвращает `retrieveActiveExpectations` |
| `importDocument(json, format)` | `PUT /mockserver/import` | импортирует документ HAR, Postman, Pact, WireMock, Mountebank или Mockoon как ожидания; пустой `format` позволяет серверу определить его самому ([Импорт ожиданий](../../../guide/importing-expectations.md)) |
| `retrieveActiveExpectationsById(id)`, `retrieveRecordedRequestsById(id)` и другие формы `...ById` | `PUT /mockserver/retrieve` | ограничивает получение тем, чему соответствовало одно ожидание |
| `retrieveMode()`, `setMode(mode)` | `GET` и `PUT /mockserver/mode` | читает и задаёт режим работы |
| `deleteLoadScenario(name)` | `DELETE /mockserver/loadScenario/{name}` | останавливает и удаляет сценарий нагрузки ([Нагрузка](../../../guide/load-injection.md)) |
| `replay(request)` | `PUT /mockserver/replay` | повторно отправляет записанный запрос настоящему сервису, для которого он предназначался, и возвращает ответ этого сервиса |
| `retrieveMetrics()` | `PUT /mockserver/retrieve?type=METRICS` | возвращает счётчики сервера в виде JSON |
| `scrapeMetrics()` | `GET /mockserver/metrics` | возвращает текст Prometheus, когда на сервере задан `metricsEnabled` |
| `hasStarted()`, `hasStopped()` | `PUT /mockserver/status` | опрашивает, пока сервер не ответит или пока не перестанет отвечать |
| `stop()`, `stopAsync()` | `PUT /mockserver/stop` | останавливает сервер |

`importDocument` отказывается от `format=recording`, который загружает записанный трафик в журнал событий, а не создаёт
ожидания: отправьте такой запрос на конечную точку сами. Например, сопоставление заглушки WireMock:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/import?format=wiremock" -d '{
  "mappings": [
    {
      "request": { "method": "GET", "url": "/inventory/42" },
      "response": { "status": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
    }
  ]
}'
```

Сервер отвечает созданными ожиданиями и списком `warnings` со всем, что в документе он не смог представить; `importDocument`
записывает эти предупреждения в журнал.

### Kotlin

`mockserver-client-kotlin` добавляет к клиенту Java DSL: билдеры и функции-расширения для `MockServerClient`, благодаря
которым ожидание читается как один блок Kotlin. Он подтягивает `mockserver-client-java` и стандартную библиотеку Kotlin:

```kotlin
testImplementation("org.mock-server:mockserver-client-kotlin:9.2.0")
```

```kotlin
import org.mockserver.client.MockServerClient
import org.mockserver.client.kotlin.expect
import org.mockserver.client.kotlin.verify
import org.mockserver.verify.VerificationTimes

val mockServer = MockServerClient("localhost", 1080)

mockServer.expect {
    request {
        method = "GET"
        path = "/inventory/42"
    }
    respond {
        status = 200
        header("Content-Type", "application/json")
        json("""{ "sku": "42", "inStock": 3 }""")
    }
}

// ... запустите тестируемый код ...

mockServer.verify(VerificationTimes.exactly(1)) { method = "GET"; path = "/inventory/42" }
```

Блок ожидания принимает `id`, `times`, `timeToLive` и ровно один `request { }` и одно действие: `respond`, `forward` или
`error`. DSL бросает `IllegalStateException`, прежде чем что-либо отправит, если запрос или действие отсутствует или
повторяется. `verifySequence { request { ... } }`, `clear { ... }`, `retrieveRecordedRequests { ... }` и
`retrieveActiveExpectations { ... }` принимают тот же блок запроса, а самостоятельные билдеры `request { }`, `response { }`
и `expectation { }` возвращают объекты Java для любого метода клиента Java. Вызовы блокирующие, как и вызовы клиента Java:
из корутины запускайте их в `withContext(Dispatchers.IO)`.

### Spring Boot

`mockserver-spring-boot-starter` регистрирует в приложении Spring Boot bean `MockServerClient`, подключённый к серверу,
который он запускает при старте контекста и останавливает при его закрытии. Он выключен, пока свойство его не включит,
поэтому держите свойства в тестовом или разработческом профиле:

```properties
mockserver.enabled=true
mockserver.port=1080
```

| Свойство | По умолчанию | Что делает |
| --- | --- | --- |
| `mockserver.enabled` | `false` | запускает сервер и регистрирует bean |
| `mockserver.port` | `0` | порт сервера; `0` берёт свободный, который возвращает `getPort()` у bean |
| `mockserver.initialization-json` | нет | файл ожиданий, который сервер загружает при запуске ([Инициализация ожиданий](../../../guide/initializing-expectations.md)) |
| `mockserver.log-level` | нет | уровень журнала сервера: `WARN`, `INFO`, `DEBUG` или `OFF` |

Bean можно внедрять как `MockServerClient` или `ClientAndServer`; ваш собственный bean его заменяет. Стартер запускает
сервер через `ClientAndServer`, как правило JUnit 4, расширение JUnit 5 и слушатель Spring-тестов: какие зависимости делают
так, чтобы это был бинарный файл mock-server, сказано на странице [Запуск сервера](../../../guide/running.md).

### Артефакты, запускающие сервер

Остальные артефакты `org.mock-server` запускают сервер внутри JVM теста. С этим сервером используется обычная форма
каждого, с исключённым `mockserver-netty` и добавленным вместо него Java-лаунчером ([Запуск сервера](../../../guide/running.md)); их формы
`-no-dependencies` несут сервер на Java внутри jar, и никакое исключение его не убирает.

| Артефакт | Что он даёт | С этим сервером |
| --- | --- | --- |
| `mockserver-netty` | `ClientAndServer`, который запускает сервер и является его клиентом | заменяется Java-лаунчером |
| `mockserver-junit-rule` | `@Rule` для JUnit 4 | обычная форма, с лаунчером |
| `mockserver-junit-jupiter` | расширение JUnit 5, `@MockServerSettings` | обычная форма, с лаунчером |
| `mockserver-spring-test-listener` | Spring `TestExecutionListener`, `@MockServerTest` | обычная форма, с лаунчером |
| `mockserver-spring-boot-starter` | bean [Spring Boot](#spring-boot) | обычная форма, с лаунчером |
| `mockserver-integration-testing` | вспомогательные средства утверждений и базовые классы для интеграционных тестов | любая форма |
| `mockserver-netty:9.2.0:jar-with-dependencies` | сервер, запускаемый как `java -jar` | вместо него бинарный файл mock-server ([Установка](installation.md)) |
| `mockserver-maven-plugin`, `mockserver-war`, `mockserver-proxy-war` | сервер, запускаемый сборкой Maven или развёрнутый в сервлет-контейнере | нет: запустите образ или бинарный файл ([Запуск сервера](../../../guide/running.md)) |

## JavaScript

Клиент Node — это пакет `mockserver-client` в npm:

```sh
npm install --save-dev mockserver-client@9.2.0
```

`mockServerClient(host, port)` возвращает клиента, каждый вызов которого возвращает promise. Полная сигнатура —
`mockServerClient(host, port, contextPath, tls, caCertPemFilePath, options)`; `tls`, равный `true`, обращается по HTTPS, а
`options` принимает:

| Параметр | Что делает |
| --- | --- |
| `bearerToken` или `bearerTokenSupplier` (функция, опрашиваемая заново для каждого запроса) | отправляет `Authorization: Bearer <token>` с каждым запросом к control plane |
| `basicAuthUsername`, `basicAuthPassword` | отправляет вместо этого имя пользователя и пароль, которые сервер принимает только по HTTPS |
| `clientCertPemFilePath`, `clientKeyPemFilePath` | предъявляет клиентский сертификат для сервера, требующего взаимный TLS |
| `callbackWebSocketTimeoutMillis` | как долго обратный вызов или точка останова ждут принятия своего WebSocket; по умолчанию `10000` |

```javascript
const mockServer = mockServerClient('localhost', 1080, undefined, true, undefined, {
  bearerTokenSupplier: () => tokens.current(),
});
```

Обратные вызовы, на которые отвечает ваш код Node (`mockWithCallback`), и точки останова держат открытым WebSocket к
серверу, из-за чего процесс Node остаётся живым. `close()` закрывает их, и `reset()` тоже. Они общие для всех клиентов
процесса, направленных на один и тот же хост, порт и контекстный путь, так что закрытие у одного клиента закрывает их у
всех.

Пакет находит свои файлы через карту `exports`. Импортировать можно сам пакет (`mockserver-client`, с именованными
импортами ES-модулей, такими как `import { mockServerClient } from 'mockserver-client'`) и `mockserver-client/` с
последующими `mockServerClient`, `llm`, `mcpMockBuilder`, `a2aMockBuilder`, `setupMockServer`, `sendRequest` или
`webSocketClient`; `mockServer` и `llmTypes` содержат только типы TypeScript. Типы ссылаются на `Buffer` из Node, поэтому
проекту на TypeScript нужен `@types/node`, а также `"node"` в `types`, когда их перечисляет `tsconfig.json`.

Тот же клиент работает в браузере: `mockServerClient.js` в пакете и в репозитории исходников клиента определяет глобальный
`mockServerClient`, когда загружается тегом `<script>`. Страница тогда обращается к control plane с другого источника
(origin), что сервер разрешает, когда задан `enableCORSForAPI` ([CORS](cors.md)).

Пакет `mockserver-node` и его задачи Grunt запускают сервер на Java и с mock-server не нужны: запускайте сервер перед
прогоном тестов ([Запуск сервера для тестов](#запуск-сервера-для-тестов)).

## Python

Клиент Python — это пакет `mockserver-client` в PyPI:

```sh
pip install mockserver-client==9.2.0
```

В нём два клиента с одними и теми же вызовами: `MockServerClient`, который блокируется, и `AsyncMockServerClient`, чьи
вызовы — корутины. Оба работают как менеджеры контекста, закрывающие соединения клиента в конце блока:

```python
import asyncio

from mockserver import AsyncMockServerClient, HttpRequest, HttpResponse

async def main():
    async with AsyncMockServerClient("localhost", 1080) as mock_server:
        await mock_server.when(
            HttpRequest(method="GET", path="/inventory/42")
        ).respond(
            HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
        )

asyncio.run(main())
```

Конструктор принимает `context_path`, `secure`, `ca_cert_path`, `tls_verify`, `client_cert_path` и `client_key_path` для
TLS, а для control plane с аутентификацией — `control_plane_bearer_token`, `control_plane_bearer_token_supplier` или
`control_plane_basic_auth=(user, password)`.

Установка пакета также регистрирует фикстуру pytest `mockserver`: клиент, сбрасываемый до и после каждого теста. Задайте
`MOCKSERVER_HOST` и `MOCKSERVER_PORT` для запущенного вами сервера, и фикстура подключится к нему:

```python
from mockserver import HttpRequest, HttpResponse

def test_reads_the_stock_level(mockserver):
    mockserver.when(
        HttpRequest(method="GET", path="/inventory/42")
    ).respond(
        HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
    )
```

```sh
MOCKSERVER_HOST=localhost MOCKSERVER_PORT=1080 pytest
```

## Ruby

Клиент Ruby — это гем `mockserver-client`. В `Gemfile`:

```ruby
gem 'mockserver-client', '9.2.0'
```

`MockServer::Client.new(host, port)` принимает ключевые слова `context_path:`, `secure:`, `ca_cert_path:`, `tls_verify:` и
`control_plane_basic_auth:`. Если передан блок, он передаёт ему клиента и закрывает его после блока. `include MockServer` в
начале файла позволяет писать `HttpRequest` вместо `MockServer::HttpRequest`.

```ruby
require 'mockserver-client'
include MockServer

Client.new('localhost', 1080) do |mock_server|
  mock_server.when(
    HttpRequest.new(method: 'GET', path: '/inventory/42')
  ).respond(
    HttpResponse.new(status_code: 200, body: '{"sku": "42", "inStock": 3}')
  )
end
```

## Go

Клиент Go — это модуль репозитория исходников клиента:

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9@v9.2.0
```

`mockserver.New(host, port, options...)` принимает параметры соединения: `WithTLS()`, `WithContextPath(path)`,
`WithCACertPEMPath(path)`, `WithClientCertPEM(certPath, keyPath)`, `WithTimeout(duration)`,
`WithControlPlaneBearerToken(token)`, `WithControlPlaneBearerTokenSupplier(func)` и
`WithControlPlaneBasicAuthentication(user, password)`. Каждый вызов последним результатом возвращает `error`:

```go
mockServer := mockserver.New("localhost", 1080, mockserver.WithTimeout(5*time.Second))

requests, err := mockServer.RetrieveRecordedRequests(mockserver.Request().Path("/inventory/42"))
```

## .NET

Клиент .NET — это пакет `MockServerClient` в NuGet; его пространство имён — `MockServer.Client`, а типы запросов и ответов
находятся в `MockServer.Client.Models`:

```xml
<PackageReference Include="MockServerClient" Version="9.2.0" />
```

`new MockServerClient(host, port, contextPath, secure)` подключается к серверу; клиент реализует `IDisposable`, так что
`using var` освобождает его в конце области. У каждого вызова есть форма `...Async`, возвращающая `Task`:

```csharp
await mockServer.VerifyAsync(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"),
    VerificationTimes.ExactlyTimes(1)
);
```

`WithControlPlaneBasicAuthentication(user, password)` у клиента отправляет имя пользователя и пароль в control plane с
аутентификацией.

## Rust

Клиент Rust — это крейт `mockserver-client`. Он использует блокирующий клиент `reqwest`, так что тестам не нужна
асинхронная среда выполнения:

```toml
[dev-dependencies]
mockserver-client = "9.2.0"
```

`ClientBuilder::new(host, port)` настраивает соединение, `.secure(true)` — для HTTPS, а
`.control_plane_basic_authentication(user, password)` — для control plane с аутентификацией; `.build()` возвращает
`MockServerClient`. Каждый вызов возвращает `mockserver_client::Result`, так что тест, возвращающий `Result`, может везде
использовать `?`:

```rust
#[test]
fn reads_the_stock_level() -> mockserver_client::Result<()> {
    let mock_server = ClientBuilder::new("localhost", 1080).build()?;
    mock_server.reset()?;
    // ... создайте ожидание, запустите тестируемый код, проверьте ...
    Ok(())
}
```

## PHP

Клиент PHP — это пакет `mock-server/mockserver-client` в Packagist, построенный на Guzzle:

```sh
composer require --dev mock-server/mockserver-client:9.2.0
```

`new MockServerClient($host, $port, $contextPath, $secure, $guzzleOptions, $controlPlaneBearerToken)` подключается к
серверу; у каждого аргумента есть значение по умолчанию (`'localhost'`, `1080`, без контекстного пути, обычный HTTP), а
именованные аргументы выбирают нужные. `withControlPlaneBasicAuthentication($user, $password)` отправляет имя пользователя
и пароль вместо токена:

```php
$mockServer = new MockServerClient(port: 1080, controlPlaneBearerToken: getenv('MOCK_SERVER_TOKEN'));
```

## Как называется каждый вызов

Вызовы, которые есть у каждого клиента, с конечной точкой, на которую каждый из них отправляет запрос. Аргументы — это
сопоставитель запросов, построенный билдером запросов клиента (`request` в таблице), а для проверки ещё и число раз.

| Что | Java | JavaScript | Python | Ruby |
| --- | --- | --- | --- | --- |
| Создать ожидание | `when(request).respond(response)` | `mockAnyResponse(expectation)` | `when(request).respond(response)` | `when(request).respond(response)` |
| Проверить запросы | `verify(request, VerificationTimes.exactly(1))` | `verify(request, atLeast, atMost)` | `verify(request, VerificationTimes.exactly(1))` | `verify(request, times: VerificationTimes.exactly(1))` |
| Проверить порядок | `verify(request1, request2, ...)` | `verifySequence(request1, request2, ...)` | `verify_sequence(request1, request2, ...)` | `verify_sequence(request1, request2, ...)` |
| Получить записанные запросы | `retrieveRecordedRequests(request)` | `retrieveRecordedRequests(request)` | `retrieve_recorded_requests(request)` | `retrieve_recorded_requests(request: request)` |
| Получить активные ожидания | `retrieveActiveExpectations(request)` | `retrieveActiveExpectations(request)` | `retrieve_active_expectations(request)` | `retrieve_active_expectations(request: request)` |
| Получить записанные ожидания | `retrieveRecordedExpectations(request)` | `retrieveRecordedExpectations(request)` | `retrieve_recorded_expectations(request)` | `retrieve_recorded_expectations(request: request)` |
| Получить журнал | `retrieveLogMessages(request)` | `retrieveLogMessages(request)` | `retrieve_log_messages(request)` | `retrieve_log_messages(request: request)` |
| Очистить | `clear(request, ClearType.LOG)` | `clear(request, 'LOG')` | `clear(request, "LOG")` | `clear(request, type: 'LOG')` |
| Сбросить | `reset()` | `reset()` | `reset()` | `reset` |
| Слушать ещё порты | `bind(port...)` | `bind([port, ...])` | `bind(port, ...)` | `bind(port, ...)` |

| Что | Go | .NET | Rust | PHP |
| --- | --- | --- | --- | --- |
| Создать ожидание | `When(request).Respond(response)` | `When(request).Respond(response)` | `when(request).respond(response)` | `when($request)->respond($response)` |
| Проверить запросы | `Verify(request, ExactlyTimes(1))` | `Verify(request, VerificationTimes.ExactlyTimes(1))` | `verify(request, VerificationTimes::exactly(1))` | `verify($request, VerificationTimes::exactly(1))` |
| Проверить порядок | `VerifySequence(request1, request2, ...)` | `VerifySequence(request1, request2, ...)` | `verify_sequence(vec![request1, request2])` | `verifySequence($request1, $request2, ...)` |
| Получить записанные запросы | `RetrieveRecordedRequests(request)` | `RetrieveRecordedRequests(request)` | `retrieve_recorded_requests(Some(&request))` | `retrieveRecordedRequests($request)` |
| Получить активные ожидания | `RetrieveActiveExpectations(request)` | `RetrieveActiveExpectations(request)` | `retrieve_active_expectations(Some(&request))` | `retrieveActiveExpectations($request)` |
| Получить записанные ожидания | `RetrieveRecordedExpectations(request)` | `RetrieveRecordedExpectations(request)` | `retrieve_recorded_expectations(Some(&request))` | `retrieveRecordedExpectations($request)` |
| Получить журнал | `RetrieveLogMessages(request)` | `RetrieveLogMessages(request)` | `retrieve_log_messages(Some(&request))` | `retrieveLogMessages($request)` |
| Очистить | `Clear(request, mockserver.ClearLog)` | `Clear(request, "LOG")` | `clear(Some(&request), Some(ClearType::Log))` | `clear($request, 'LOG')` |
| Сбросить | `Reset()` | `Reset()` | `reset()` | `reset()` |
| Слушать ещё порты | `Bind(port, ...)` | `Bind(port, ...)` | `bind(&[port])` | `bind($port, ...)` |

REST-запросы, стоящие за ними, для товара 42 из сценария:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s http://localhost:1080/inventory/42
-->

```bash status=202
# проверить порядок: товар 42 запрошен, и ничего другого до или после него не требуется
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [ { "method": "GET", "path": "/inventory/42" } ]
}'
```

```bash
# получить записанные запросы, активные ожидания, записанные ожидания и журнал
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{ "path": "/inventory/42" }'
```

`retrieve` принимает также `format=JAVA`, который возвращает ожидания как код клиента Java, и `type=REQUEST_RESPONSES` —
запросы вместе с ответами, которые дал сервер.

```bash
# очистить журнал товара 42 и сохранить его ожидание (type=EXPECTATIONS сохраняет журнал, type=ALL очищает оба)
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=LOG" -d '{ "path": "/inventory/42" }'

# слушать ещё и на одном порту, свободном; ответ называет его
curl -s -X PUT http://localhost:1080/mockserver/bind -d '{ "ports": [0] }'

# удалить все ожидания и всё записанное
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Страницы [Проверка](../../../guide/verification.md), [Очистка и сброс](clearing-and-resetting.md) и [Справочник API](api.md) описывают
каждый запрос полностью. Сервер также отдаёт описание своего API в OpenAPI 3 по `GET /mockserver/openapi.yaml`:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml | sed -n 1,3p
```
