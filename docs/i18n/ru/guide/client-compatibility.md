# Совместимость с клиентами

<!-- languages:begin -->
[English](../../../guide/client-compatibility.md) · **Русский** · [中文](../../zh/guide/client-compatibility.md) · [Español](../../es/guide/client-compatibility.md)
<!-- languages:end -->
<!-- translation of docs/guide/client-compatibility.md: 279a20353995 -->

mock-server отвечает на REST API, на котором говорят клиентские библиотеки MockServer, поэтому набор тестов сохраняет
своего клиента при переходе. Эта страница говорит, с какими клиентами и версиями CI этого проекта проверяет сервер, как
сам API сверяется с MockServer, и как подключить клиент к тестовому фреймворку каждого языка, чтобы каждый тест
начинался с чистого сервера.

## Проверено на этом сервере

Эти проверки выполняются при каждом изменении репозитория, на сервере, собранном из этого изменения:

| Клиент | Версия | Что запускается | На чём |
| --- | --- | --- | --- |
| Java-клиент MockServer, `org.mock-server:mockserver-client-java` | 9.2.0 | Java-набор проверок соответствия этого проекта (ожидания, сопоставление, действия, верификация, очистка, инициализация), каждое утверждение проверяется и на образе MockServer 9.2.0, через модуль Testcontainers `org.testcontainers:testcontainers-mockserver` 2.0.5 | образ, на amd64 и arm64 |
| Модуль Testcontainers MockServer, `org.mock-server:mockserver-testcontainers` | 9.2.0 | собственные интеграционные тесты модуля без изменений, с этим образом вместо образа MockServer | образ, на amd64 и arm64 |
| Java-клиент MockServer, через собственные тестовые наборы MockServer | 9.2.0 | интеграционные тесты «чёрного ящика» MockServer 9.2.0 без изменений | бинарный файл |
| JUnit 4 rule, расширение JUnit 5, Spring test listener и стартер Spring Boot MockServer | 9.2.0 | собственные тесты этих модулей без изменений, с [Java-лаунчером](../../../guide/running.md#the-java-launcher) вместо `mockserver-netty` | бинарный файл |

API под клиентами сверяется с MockServer напрямую: каждая сборка воспроизводит сценарии, записанные на образе
MockServer 9.2.0, закреплённом по дайджесту, и сравнивает ответы этого сервера с записанными. Клиент на любом языке,
который шлёт эти запросы, получает эти ответы.

### Версии клиентов

Второй набор запусков прогоняет каждую клиентскую библиотеку и каждый модуль Testcontainers, в нескольких версиях,
через один небольшой сценарий: сбросить сервер, создать ожидание, отправить подходящий запрос штатным HTTP-клиентом
языка, проверить его, очистить ожидание, снова сбросить. Сценарий выполняется на образе этого проекта и, как
контрольный, на образе MockServer 9.2.0, каждый раз в новом контейнере, на amd64-раннере GitHub
([`tools/clients/`](../../../../tools/clients/README.md); workflow `.github/workflows/clients.yml` запускается вручную и
раз в неделю). Ячейка читается как `этот образ / образ MockServer`: `pass` — сценарий завершился, `fail` — нет,
прочерк — у клиента нет выпуска этой линии.

| Клиент | 5.x | 9.1.0 | 9.2.0 | 9.4.1 |
| --- | --- | --- | --- | --- |
| Java-клиент, `mockserver-client-java` | 5.15.0: fail / fail | fail / fail | pass / pass | fail / fail |
| `mockserver-testcontainers` | — | fail / fail | pass / pass | fail / fail |
| Модуль Testcontainers 1.x, `org.testcontainers:mockserver` 1.21.4 | — | — | pass / pass | — |
| Модуль Testcontainers 2.x, `org.testcontainers:testcontainers-mockserver` 2.0.5 | — | — | pass / pass | — |
| JavaScript / Node, `mockserver-client` | 5.15.0: pass / pass | pass / pass | pass / pass | pass / pass |
| Python, `mockserver-client` | 5.16.0: pass / pass | pass / pass | pass / pass | pass / pass |
| Ruby, `mockserver-client` | 5.3.0: pass / pass | pass / pass | pass / pass | pass / pass |
| Go | — | pass / pass | pass / pass | pass / pass |
| .NET | — | pass / pass | pass / pass | pass / pass |
| PHP | — | pass / pass | pass / pass | pass / pass |
| Rust | — | pass / pass | pass / pass | pass / pass |

Оба модуля самого Testcontainers запускают контейнер, а здесь ими управляет Java-клиент 9.2.0. Измерено 10 и 11 декабря 2026 года запусками workflow `Clients`: 48647189623 для всех ячеек, затем, после исправления
неполадок самих сценариев, 48695533906 (Ruby 5.3.0), 48695912641 (модули Testcontainers 1.x и 2.x) и 48703850227
(`mockserver-testcontainers` 9.2.0).

Везде, где образ MockServer проходит, проходит и этот образ. Каждый `fail` — это `fail` и контрольного образа, так что
ни один не отличает два сервера:

- **Java-клиент проверяет версию сервера.** Клиент 5.15.0, 9.1.0 и 9.4.1, а также модуль `mockserver-testcontainers`
  тех же версий отказываются работать с сервером другой мажорной и минорной версии, с сообщением
  `Client version "…" major and minor versions do not match server version "9.2.0"`. Образ MockServer 9.2.0 отвечает
  так же, и этот образ тоже: он сообщает версию 9.2.0, как и образ, который он заменяет. Набору тестов, закрепившему
  другую версию клиента, например 5.15.0, нужен клиент 9.2.0 или образ сервера своей линии.

Остальные клиенты шлют тот же REST API и версию не проверяют; [`docs/divergences.md`](../../../divergences.md)
перечисляет все известные различия в ответах сервера, кто бы ни слал запрос. Ячейка доказывает, что вызовы сценария
(сброс, ожидание, запрос, проверка, очистка) работают, а не все вызовы клиента; проверки из первой таблицы и записанные
сценарии покрывают API шире.

```mermaid
flowchart TD
    accTitle: Что каждая проверка CI запускает на mock-server
    J[Java-клиент 9.2.0] --> C[Набор проверок соответствия]
    T[mockserver-testcontainers 9.2.0] --> I[Собственные интеграционные тесты]
    C --> IMG[Образ, amd64 и arm64]
    I --> IMG
    U[Интеграционные тесты MockServer 9.2.0] --> BIN[Бинарный файл]
    L[Модули JUnit и Spring 9.2.0 на Java-лаунчере] --> BIN
    S[Записанные сценарии с образа MockServer 9.2.0] --> BIN
```

## Версии

Клиент версии 9.2.0 соответствует серверу: это выпуск, который называет версия этого сервера. Java-клиент отказывается
работать с любой другой мажорной и минорной версией ([версии клиентов](#версии-клиентов)); остальные клиенты версию не
проверяют. Java-интеграциям для тестов нужны Java 17 и пространство имён `jakarta`, то есть Spring Boot 3 или новее
([версии Spring Boot](../../../guide/running.md#spring-boot-versions)). Где взять каждый клиент, сказано на странице
[Клиенты](../../../guide/clients.md).

## Чистый сервер для каждого теста

Во всех языках схема одна: один сервер на весь прогон и сброс перед каждым тестом, чтобы ожидания одного теста никогда
не отвечали на запросы другого, а его запросы не попадали в проверки другого. Каждый пример ниже тестирует клиент
склада: настраивает `GET /inventory/42`, запускает проверяемый код и проверяет вызов. Сервер на `localhost:1080`
([Запуск сервера](../../../guide/running.md) запускает его).

<!-- tabs -->

**Java**

```

## Versions

A client of version 9.2.0 matches the server: the release this server's version names. The Java client refuses any other
major and minor version ([the client versions](#the-client-versions)); the other clients do not check. The Java test integrations
need Java 17 and the `jakarta` namespace, which means Spring Boot 3 or later
([Spring Boot versions](running.md#spring-boot-versions)). Where to get each client is on [Clients](clients.md).

## A clean server for every test

The pattern is the same in every language: one server for the whole run, and a reset before each test, so that one
test's expectations never answer another's requests and its requests never count in another's verifications. Each
example below tests an inventory client: it sets up `GET /inventory/42`, runs the code under test, and verifies the
call. The server is on `localhost:1080` ([Running the server](running.md) starts it).

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.mockserver.junit.jupiter.MockServerSettings;
import org.mockserver.verify.VerificationTimes;

@MockServerSettings(ports = {1080}, resetBeforeEach = true)
class InventoryClientTest {

    @Test
    void readsTheStockLevel(MockServerClient mockServer) {
        mockServer
            .when(request().withMethod("GET").withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

        // run the inventory client against http://localhost:1080

        mockServer.verify(request().withPath("/inventory/42"), VerificationTimes.exactly(1));
    }
}
```

Расширение JUnit 5 запускает сервер и сбрасывает его перед каждым тестом
([расширение JUnit 5](../../../guide/running.md#running-via-a-junit-5-test-extension)); с Testcontainers вместо этого
вызывайте `mockServer.reset()` в методе `@BeforeEach`.

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

describe('inventory client', () => {
  it('reads the stock level', async () => {
    await using mockServer = mockServerClient('localhost', 1080);

    await mockServer.mockSimpleResponse('/inventory/42', { sku: '42', inStock: 3 }, 200);

    // run the inventory client against http://localhost:1080

    await mockServer.verify({ path: '/inventory/42' }, 1, 1);
  });
});
```

Клиент освобождаемый: в конце области `await using` сбрасывает сервер и закрывает WebSocket'ы, открытые обратными
вызовами, так что процесс теста может завершиться. Нужен Node.js 20 или TypeScript 5.2 и новее; в остальных случаях
вызывайте `mockServer.reset()` в хуке `afterEach`, он делает то же самое. `mockServer.close()` закрывает WebSocket'ы
без сброса.

**Python**

```python
# conftest.py
import pytest
from mockserver import MockServerClient


@pytest.fixture()
def mock_server():
    with MockServerClient("localhost", 1080) as client:
        client.reset()
        yield client
        client.reset()
```

```python
# test_inventory.py
from mockserver import HttpRequest, HttpResponse, VerificationTimes


def test_reads_the_stock_level(mock_server):
    mock_server.when(
        HttpRequest.request("/inventory/42").with_method("GET")
    ).respond(
        HttpResponse.response('{"sku": "42", "inStock": 3}', status_code=200)
    )

    # run the inventory client against http://localhost:1080

    mock_server.verify(HttpRequest.request("/inventory/42"), VerificationTimes.exactly(1))
```

**Ruby**

```ruby
# spec/spec_helper.rb
require 'mockserver/rspec'
```

```ruby
# spec/inventory_client_spec.rb
RSpec.describe InventoryClient, :mockserver do
  it 'reads the stock level' do
    mockserver.when(
      MockServer::HttpRequest.request(path: '/inventory/42').with_method('GET')
    ).respond(
      MockServer::HttpResponse.response(body: '{"sku": "42", "inStock": 3}', status_code: 200)
    )

    # run the inventory client against http://localhost:1080

    mockserver.verify(
      MockServer::HttpRequest.request(path: '/inventory/42'),
      times: MockServer::VerificationTimes.exactly(1)
    )
  end
end
```

Группа примеров с тегом `:mockserver` получает клиент `mockserver`, который сбрасывается до и после каждого примера.
Он подключается к `127.0.0.1:1080`; переменные окружения `MOCKSERVER_HOST` и `MOCKSERVER_PORT`, а также `let`
`mockserver_host` или `mockserver_port` меняют это.

**Go**

```go
package inventory_test

import (
    "testing"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

func TestReadsTheStockLevel(t *testing.T) {
    client := mockserver.NewMockServerT(t, "localhost", 1080)

    if _, err := client.When(
        mockserver.Request().Method("GET").Path("/inventory/42"),
    ).Respond(
        mockserver.Response().StatusCode(200).Body(`{"sku": "42", "inStock": 3}`),
    ); err != nil {
        t.Fatal(err)
    }

    // run the inventory client against http://localhost:1080

    if err := client.Verify(mockserver.Request().Path("/inventory/42"), mockserver.ExactlyTimes(1)); err != nil {
        t.Fatal(err)
    }
}
```

`NewMockServerT` регистрирует `t.Cleanup`, который сбрасывает сервер, когда тест и его подтесты завершаются;
`MockServerT(t, client)` делает то же для уже имеющегося клиента.

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;
using Xunit;

public class InventoryClientTests : IAsyncLifetime
{
    private readonly MockServerClient mockServer = new("localhost", 1080);

    public Task InitializeAsync() => mockServer.ResetAsync();

    public async Task DisposeAsync()
    {
        await mockServer.ResetAsync();
        mockServer.Dispose();
    }

    [Fact]
    public async Task ReadsTheStockLevel()
    {
        mockServer
            .When(HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"))
            .Respond(HttpResponse.Response().WithStatusCode(200).WithBody("{\"sku\": \"42\", \"inStock\": 3}"));

        // run the inventory client against http://localhost:1080

        await mockServer.VerifyAsync(
            HttpRequest.Request().WithPath("/inventory/42"),
            VerificationTimes.ExactlyTimes(1));
    }
}
```

xUnit создаёт новый экземпляр класса для каждого теста, поэтому `InitializeAsync` сбрасывает сервер перед каждым
тестом.

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};

#[test]
fn reads_the_stock_level() {
    let client = ClientBuilder::new("localhost", 1080).build().unwrap();
    client.reset().unwrap();

    client
        .when(HttpRequest::new().method("GET").path("/inventory/42"))
        .respond(HttpResponse::new().status_code(200).body(r#"{"sku": "42", "inStock": 3}"#))
        .unwrap();

    // run the inventory client against http://localhost:1080

    client
        .verify(HttpRequest::new().path("/inventory/42"), VerificationTimes::exactly(1))
        .unwrap();
}
```

У клиента Rust нет собственной фикстуры: сбрасывайте сервер в начале каждого теста. Если на каждый тест свой контейнер,
функция модуля Testcontainers `testcontainers_mockserver::client(&container)` даёт клиент, указывающий на него
([Testcontainers](../../../guide/testcontainers.md#rust)).

**PHP**

```php
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\Testing\MockServerTestTrait;
use MockServer\VerificationTimes;
use PHPUnit\Framework\TestCase;

final class InventoryClientTest extends TestCase
{
    use MockServerTestTrait;

    protected function setUp(): void
    {
        $this->setUpMockServer();
    }

    protected function tearDown(): void
    {
        $this->tearDownMockServer();
    }

    public function testReadsTheStockLevel(): void
    {
        $this->mockServer
            ->when(HttpRequest::request()->method('GET')->path('/inventory/42'))
            ->respond(HttpResponse::response()->statusCode(200)->body('{"sku": "42", "inStock": 3}'));

        // run the inventory client against http://localhost:1080

        $this->mockServer->verify(HttpRequest::request()->path('/inventory/42'), VerificationTimes::exactly(1));
    }
}
```

Трейт подключает `$this->mockServer` к серверу, который называет переменная окружения `MOCKSERVER_URL`, например
`http://localhost:1080`, и сбрасывает его в `setUpMockServer()` и `tearDownMockServer()`.

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Без клиента тестовая обвязка шлёт этот запрос перед каждым тестом.

<!-- /tabs -->
