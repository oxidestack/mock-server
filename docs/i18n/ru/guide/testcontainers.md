# Testcontainers

<!-- languages:begin -->
[English](../../../guide/testcontainers.md) · **Русский** · [中文](../../zh/guide/testcontainers.md) · [Español](../../es/guide/testcontainers.md)
<!-- languages:end -->
<!-- translation of docs/guide/testcontainers.md: 7546680dbc08 -->

[Testcontainers](https://testcontainers.com) позволяет прогону тестов запустить собственный контейнер mock-server и
удалить его после, так что для тестов заранее не нужно ничего установленного и запущенного, кроме Docker. Модули есть для
Java, JavaScript, Python, Ruby, Go, .NET, Rust и PHP. Каждый запускает названный вами образ, ждёт готовности сервера и
выдаёт его адрес, а в большинстве языков — ещё и клиент, уже направленный на него.

```mermaid
sequenceDiagram
    accTitle: Модуль Testcontainers запускает mock-server на один прогон тестов
    participant T as Ваши тесты
    participant TC as Модуль Testcontainers
    participant D as Docker
    participant M as Контейнер mock-server
    T->>TC: запуск с именем образа
    TC->>D: создать и запустить контейнер
    TC->>M: PUT /mockserver/status, пока не 200
    TC-->>T: хост, проброшенный порт, клиент
    T->>M: ожидания, тестируемый код, проверки
    T->>TC: остановка
    TC->>D: удалить контейнер
```

Примеры на этой странице тестируют клиент складского учёта: они имитируют `GET /inventory/42` в контейнере и направляют
тестируемый код на адрес, который выдаёт модуль.

## Запустите контейнер в тестах

Передайте модулю этот образ, `quay.io/oxidestack/mock-server:9.2.1`. При значениях по умолчанию модули запускают другой
образ.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.mockserver.testcontainers.MockServerContainer;
import org.testcontainers.utility.DockerImageName;

class InventoryClientTest {

    @Test
    void readsTheStockLevel() {
        try (MockServerContainer mockServer = new MockServerContainer(
                DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
                    .asCompatibleSubstituteFor("mockserver/mockserver"))) {
            mockServer.start();

            MockServerClient client = mockServer.getClient();
            client
                .when(request().withPath("/inventory/42"))
                .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

            // направьте клиент склада на mockServer.getEndpoint()
        }
    }
}
```

`asCompatibleSubstituteFor` сообщает модулю, что этот образ может заменить тот, которого он ожидает; без него модуль
отказывается запускаться.

**JavaScript**

```javascript
import { MockServerContainer } from '@mockserver/testcontainers';

const container = await MockServerContainer.start({
  image: 'quay.io/oxidestack/mock-server:9.2.1',
});

const mockServer = container.getClient();
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
});

// направьте клиент склада на container.getUrl()

await container.stop();
```

**Python**

```python
from mockserver import HttpRequest, HttpResponse
from testcontainers_mockserver import MockServerContainer

with MockServerContainer(image="quay.io/oxidestack/mock-server:9.2.1") as container:
    mock_server = container.get_client()
    mock_server.when(
        HttpRequest.request("/inventory/42")
    ).respond(
        HttpResponse.response('{"sku": "42", "inStock": 3}')
    )

    # направьте клиент склада на container.get_url()
```

Контейнер останавливается, когда заканчивается блок `with`.

**Ruby**

```ruby
require 'testcontainers/mockserver'

container = Testcontainers::MockServerContainer.new('quay.io/oxidestack/mock-server:9.2.1').start

container.client
  .when(MockServer::HttpRequest.request(path: '/inventory/42'))
  .respond(MockServer::HttpResponse.response(body: '{"sku": "42", "inStock": 3}'))

# направьте клиент склада на container.endpoint

container.stop
```

`MockServerContainer.new(image).use { |c| ... }` останавливает контейнер, когда заканчивается блок.

**Go**

```go
import (
    "context"
    "testing"

    mockserverclient "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9"
)

func TestReadsTheStockLevel(t *testing.T) {
    ctx := context.Background()

    ctr, err := mockserver.Run(ctx, "quay.io/oxidestack/mock-server:9.2.1")
    if err != nil {
        t.Fatal(err)
    }
    defer ctr.Terminate(ctx)

    client, err := ctr.Client(ctx)
    if err != nil {
        t.Fatal(err)
    }
    if _, err := client.When(mockserverclient.Request().Path("/inventory/42")).
        Respond(mockserverclient.Response().Body(`{"sku": "42", "inStock": 3}`)); err != nil {
        t.Fatal(err)
    }

    // направьте клиент склада на the address from ctr.URL(ctx)
}
```

**.NET**

```csharp
using MockServer.Client.Models;
using Testcontainers.MockServer;

await using var container = new MockServerBuilder()
    .WithImage("quay.io/oxidestack/mock-server:9.2.1")
    .Build();
await container.StartAsync();

container.GetClient()
    .When(HttpRequest.Request().WithPath("/inventory/42"))
    .Respond(HttpResponse.Response().WithBody("{\"sku\": \"42\", \"inStock\": 3}"));

// направьте клиент склада на container.GetUrl()
```

Пакет называется `MockServer.Testcontainers`; его пространство имён — `Testcontainers.MockServer`.

**Rust**

```rust
use mockserver_client::{HttpRequest, HttpResponse};
use testcontainers::runners::SyncRunner;
use testcontainers::ImageExt;
use testcontainers_mockserver::MockServer;

#[test]
fn reads_the_stock_level() {
    let container = MockServer::default()
        .with_name("quay.io/oxidestack/mock-server")
        .with_tag("9.2.1")
        .start()
        .unwrap();

    let client = testcontainers_mockserver::client(&container).unwrap();
    client
        .when(HttpRequest::new().path("/inventory/42"))
        .respond(HttpResponse::new().body(r#"{"sku": "42", "inStock": 3}"#))
        .unwrap();

    // направьте клиент склада на testcontainers_mockserver::base_url(&container)
}
```

Модуль фиксирует имя образа, поэтому `with_name` и `with_tag` из `ImageExt` testcontainers заменяют и то и другое.
Контейнер останавливается при освобождении (drop).

**PHP**

```php
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\Testcontainers\MockServerContainer;

$container = (new MockServerContainer('quay.io/oxidestack/mock-server:9.2.1'))->start();

$container->getMockServerClient()
    ->when(HttpRequest::request()->path('/inventory/42'))
    ->respond(HttpResponse::response()->body('{"sku": "42", "inStock": 3}'));

// направьте клиент склада на $container->getEndpoint()

$container->stop();
```

Клиент — `getMockServerClient()`: Testcontainers для PHP уже использует `getClient()` для клиента Docker.

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

Без модуля запустите образ универсальным контейнером вашего языка и дождитесь, пока этот запрос ответит `200`
([Дождитесь готовности сервера](#дождитесь-готовности-сервера)).

<!-- /tabs -->

## Один контейнер на весь прогон

Запуск контейнера занимает намного больше времени, чем сброс сервера. Запустите один в начале прогона, разделите его между
тестовыми классами или файлами и сбрасывайте перед каждым тестом через `reset()` клиента
([Совместимость клиентов](../../../guide/client-compatibility.md) показывает приём на каждом языке). [Быстрые тесты](../../../guide/fast-tests.md)
добавляют повторное использование контейнера между прогонами и ограничения памяти.

## Зафиксируйте версию образа

Модуль со значениями по умолчанию выбирает тег по версии клиентской библиотеки, с которой он собран, чтобы сервер и
клиент совпадали. С этим образом называйте тег сами:

- `quay.io/oxidestack/mock-server:9.2.1` — релиз-кандидат, который описывают эти страницы;
- `quay.io/oxidestack/mock-server:mockserver-<version>` для релиза: каждый релиз несёт также тег `mockserver-<version>`,
  который выводят модули, так что версия вашего клиента называет подходящий образ
  ([Установка](installation.md)).

## Дождитесь готовности сервера

Каждый модуль ждёт сам. Когда вы запускаете образ универсальным контейнером, ждите по одному из двух сигналов:

- **Конечная точка status** — более надёжный: `PUT /mockserver/status` отвечает `200`, как только сервер принимает
  запросы. Собственная проверка работоспособности образа спрашивает именно её.
- **Строка запуска**, которую сервер пишет на уровне `INFO`, когда привязал свои порты. Для одного порта она выглядит как
  `started on port: 1080`, для нескольких — `started on ports: [1080, 1090]`:

```text
2026-12-01T22:07:27.163426Z  INFO mock_server::server: port=1080 started on port: 1080
2026-12-01T22:07:27.163426Z  INFO mock_server::server: port=1080 started on ports: [1080, 1090]
```

Сопоставляйте `started on port` без двоеточия, чтобы ожидание продолжало работать, когда добавится второй порт:

```java
new GenericContainer<>("quay.io/oxidestack/mock-server:9.2.1")
    .withExposedPorts(1080)
    .waitingFor(Wait.forLogMessage(".*started on port.*", 1));
```

На уровне `MOCKSERVER_LOG_LEVEL=WARN` и выше эта строка не пишется, и ожидание по ней завершается тайм-аутом; конечная
точка status отвечает на любом уровне журнала.

## Справочник по модулям

| Язык | Пакет | Как добавить | Требуется |
| --- | --- | --- | --- |
| [Java](#java) | `org.mock-server:mockserver-testcontainers` | Maven или Gradle, ниже | Java 17 |
| [JavaScript](#javascript) | `@mockserver/testcontainers` (npm) | `npm install --save-dev @mockserver/testcontainers` | Node.js 20 или 22 и новее |
| [Python](#python) | `testcontainers-mockserver` (PyPI) | `pip install testcontainers-mockserver` | Python 3.9, testcontainers 4.0 |
| [Ruby](#ruby) | `testcontainers-mockserver` (RubyGems) | `gem "testcontainers-mockserver", group: :test` | Ruby 3.0 |
| [Go](#go) | `github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9` | `go get` по этому пути | Go 1.25 |
| [.NET](#net) | `MockServer.Testcontainers` (NuGet) | `dotnet add package MockServer.Testcontainers` | .NET 8 |
| [Rust](#rust) | `testcontainers-mockserver` (crates.io) | `cargo add --dev testcontainers-mockserver testcontainers --features testcontainers/blocking` | Rust 1.70, testcontainers 0.23 |
| [PHP](#php) | `mock-server/mockserver-testcontainers` (Packagist) | `composer require --dev mock-server/mockserver-testcontainers` | PHP 8.1 |

Каждый модуль приносит с собой и клиентскую библиотеку своего языка. Из них собственные интеграционные тесты модуля Java
выполняются на этом образе в CI проекта ([Совместимость клиентов](../../../guide/client-compatibility.md)).

### Java

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-testcontainers</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

В Gradle: `testImplementation 'org.mock-server:mockserver-testcontainers:9.2.0'`. Модуль приносит Testcontainers и клиент
Java.

| Метод | Что делает |
| --- | --- |
| `getClient()` | `MockServerClient`, направленный на контейнер, создаётся один раз и закрывается вместе с ним |
| `getEndpoint()`, `getSecureEndpoint()` | базовые URL HTTP и HTTPS, оба на одном порту |
| `getServerPort()` | проброшенный порт |
| `withServerPort(int)` | порт, который сервер слушает внутри контейнера |
| `withLogLevel(String)` | уровень журнала, например `DEBUG` |
| `withProperty(key, value)`, `withProperties(Map)` | любая настройка по имени её переменной окружения (`MOCKSERVER_MAX_EXPECTATIONS`) |
| `withInitializationJson(String)` | копирует файл ожиданий с хоста в контейнер и загружает его при запуске |
| `withDnsPort(int)` | включает имитацию DNS и открывает её порт по UDP |
| `withHttp3(int)` | включает HTTP/3 и открывает его порт по UDP |
| `withTransparentProxy()` | включает прозрачное проксирование и добавляет возможность `NET_ADMIN`; правила перенаправления вы задаёте сами |

Чтобы достучаться до других контейнеров, например брокера сообщений, используйте собственные `withNetwork` и
`withNetworkAliases` Testcontainers.

У самого Testcontainers тоже есть модуль, `org.testcontainers:testcontainers-mockserver`, с классом
`org.testcontainers.mockserver.MockServerContainer`: один порт, без вспомогательных методов и без собственного клиента.
Набор проверок соответствия Java этого проекта запускает его на этом образе с тем же именем образа и
`asCompatibleSubstituteFor`:

```java
MockServerContainer container = new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
        .asCompatibleSubstituteFor("mockserver/mockserver"));
container.start();
MockServerClient client = new MockServerClient(container.getHost(), container.getServerPort());
```

### JavaScript

`MockServerContainer.start(options)` принимает `image`, `serverPort` и `env` — словарь переменных окружения сервера.
Запущенный контейнер выдаёт `getUrl()` (также `getEndpoint()`), `getSecureEndpoint()`, `getHost()`, `getPort()`,
`getClient()` — клиент Node, направленный на него, — и `stop()`. Типы для TypeScript входят в комплект.

### Python

`MockServerContainer(image=...)` работает как менеджер контекста. Он выдаёт `get_url()`, `get_secure_url()`, `get_host()`,
`get_port()` и `get_client()` — клиент Python, направленный на него.

| Метод | Что делает |
| --- | --- |
| `with_server_port(port)` | порт, который сервер слушает внутри контейнера |
| `with_log_level(level)` | задаёт `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | задаёт любую переменную окружения сервера |
| `with_initialization_json(path)` | загружает ожидания при запуске из файла по этому пути внутри контейнера, который вы монтируете или копируете туда |

### Ruby

`Testcontainers::MockServerContainer.new(image)` выдаёт `client`, `endpoint`, `secure_endpoint`, `host` и `server_port`;
`stop` также закрывает клиент.

| Метод | Что делает |
| --- | --- |
| `with_server_port(port)` | порт, который сервер слушает внутри контейнера |
| `with_log_level(level)` | задаёт `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | задаёт любую переменную окружения сервера |
| `with_initialization_json(path)` | монтирует файл ожиданий с хоста и загружает его при запуске |

### Go

`mockserver.Run(ctx, image, opts...)` принимает образ и параметры `ContainerCustomizer` Testcontainers и возвращает управление,
когда `/mockserver/status` отвечает `200`. Контейнер выдаёт `URL(ctx)`, `ServerPort(ctx)` и `Client(ctx)` — клиент Go,
направленный на него; `Terminate(ctx)` удаляет его.

### .NET

`MockServerBuilder` собирает контейнер; запущенный контейнер выдаёт `GetUrl()`, `GetSecureUrl()`, `GetConnectionString()`
(`host:port`), `GetMappedPort()` и `GetClient()` — клиент .NET, направленный на него.

| Метод | Что делает |
| --- | --- |
| `WithImage(string)` | образ: этого сервера, как выше |
| `WithLogLevel(string)` | уровень журнала |
| `WithMockServerProperty(key, value)` | любая настройка, как переменная окружения |
| `WithPortBinding(hostPort, containerPort)` | фиксированный порт хоста вместо случайного |

### Rust

`MockServer::default()`, запускаемый через `SyncRunner` testcontainers или, в тестах Tokio, через его `AsyncRunner`.
`testcontainers_mockserver::base_url(&container)` и `client(&container)` выдают адрес и клиент; `async_base_url` и
`async_client` — их асинхронные формы.

| Метод | Что делает |
| --- | --- |
| `with_name(name)`, `with_tag(tag)` | образ: этого сервера, как выше (из `ImageExt`) |
| `with_env(key, value)` | задаёт любую переменную окружения сервера |
| `with_server_port(port)` | порт, который сервер слушает внутри контейнера |

### PHP

`new MockServerContainer($image)` после запуска выдаёт `getEndpoint()`, `getSecureEndpoint()`, `getServerPort()` и
`getMockServerClient()`. Методы собственного `GenericContainer` Testcontainers (`withNetwork`, `withEnvironment` и другие)
тоже доступны.

| Метод | Что делает |
| --- | --- |
| `withServerPort(int)` | порт, который сервер слушает внутри контейнера |
| `withLogLevel(string)` | задаёт `MOCKSERVER_LOG_LEVEL` |
| `withMockServerProperty(key, value)` | любая настройка по имени её переменной окружения |
| `withInitializationJson(path)` | копирует файл ожиданий с хоста в контейнер и загружает его при запуске |
