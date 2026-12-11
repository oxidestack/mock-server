# 客户端兼容性

<!-- languages:begin -->
[English](../../../guide/client-compatibility.md) · [Русский](../../ru/guide/client-compatibility.md) · **中文** · [Español](../../es/guide/client-compatibility.md)
<!-- languages:end -->
<!-- translation of docs/guide/client-compatibility.md: 279a20353995 -->

mock-server 回答 MockServer 客户端库所使用的 REST API，因此测试套件迁移时可以保留原来的客户端。本页说明本项目的 CI 针对本服务器运行了哪些客户端及版本、API 本身如何与 MockServer 对齐，以及如何把客户端接入各语言的测试框架，使每个测试都从干净的服务器开始。

## 针对本服务器的测试

以下检查在仓库的每次变更时运行，针对由该变更构建的服务器：

| 客户端 | 版本 | 运行内容 | 针对 |
| --- | --- | --- | --- |
| MockServer 的 Java 客户端，`org.mock-server:mockserver-client-java` | 9.2.0 | 本项目的 Java 一致性测试套件（期望、匹配、动作、验证、清除、初始化），每条断言也在 MockServer 9.2.0 的镜像上执行，通过 Testcontainers 模块 `org.testcontainers:testcontainers-mockserver` 2.0.5 | 镜像，amd64 与 arm64 |
| MockServer 的 Testcontainers 模块，`org.mock-server:mockserver-testcontainers` | 9.2.0 | 该模块自带的集成测试，不作修改，用本镜像代替 MockServer 的镜像 | 镜像，amd64 与 arm64 |
| MockServer 的 Java 客户端，通过 MockServer 自带的测试套件 | 9.2.0 | MockServer 9.2.0 的黑盒集成测试，不作修改 | 二进制文件 |
| MockServer 的 JUnit 4 rule、JUnit 5 扩展、Spring 测试监听器和 Spring Boot starter | 9.2.0 | 这些模块自带的测试，不作修改，用 [Java 启动器](../../../guide/running.md#the-java-launcher)代替 `mockserver-netty` | 二进制文件 |

API 本身直接与 MockServer 对齐：每次构建都会重放在 MockServer 9.2.0 镜像（按摘要固定）上录制的场景，并将本服务器的回答与录制的回答比较。任何语言的客户端只要发出这些请求，就会得到这些回答。

### 客户端版本

第二组运行让每个客户端库和每个 Testcontainers 模块，在若干版本下，执行同一个小场景：重置服务器、创建期望、用该语言自带的 HTTP 客户端发送匹配的请求、验证、清除期望、再次重置。场景针对本项目的镜像运行，并以 MockServer 9.2.0 的镜像作为对照，每次都在全新的容器中，运行于 GitHub 托管的 amd64 运行器上（[`tools/clients/`](../../../../tools/clients/README.md)；工作流为 `.github/workflows/clients.yml`，手动触发并每周运行）。每个单元格为 `本镜像 / MockServer 的镜像`：`pass` 表示场景完成，`fail` 表示未完成，破折号表示该客户端没有这条版本线的发布。

| 客户端 | 5.x | 9.1.0 | 9.2.0 | 9.4.1 |
| --- | --- | --- | --- | --- |
| Java 客户端，`mockserver-client-java` | 5.15.0: fail / fail | fail / fail | pass / pass | fail / fail |
| `mockserver-testcontainers` | — | fail / fail | pass / pass | fail / fail |
| Testcontainers 1.x 模块，`org.testcontainers:mockserver` 1.21.4 | — | — | pass / pass | — |
| Testcontainers 2.x 模块，`org.testcontainers:testcontainers-mockserver` 2.0.5 | — | — | pass / pass | — |
| JavaScript / Node, `mockserver-client` | 5.15.0: pass / pass | pass / pass | pass / pass | pass / pass |
| Python, `mockserver-client` | 5.16.0: pass / pass | pass / pass | pass / pass | pass / pass |
| Ruby, `mockserver-client` | 5.3.0: pass / pass | pass / pass | pass / pass | pass / pass |
| Go | — | pass / pass | pass / pass | pass / pass |
| .NET | — | pass / pass | pass / pass | pass / pass |
| PHP | — | pass / pass | pass / pass | pass / pass |
| Rust | — | pass / pass | pass / pass | pass / pass |

Testcontainers 自己的两个模块负责启动容器，此处由 9.2.0 的 Java 客户端驱动。测量于 2026 年 12 月 10 日和 11 日，来自 `Clients` 工作流的运行：所有单元格见 48647189623；修复场景自身的缺陷后，又有 48695533906（Ruby 5.3.0）、48695912641（Testcontainers 1.x 和 2.x 模块）和 48703850227（`mockserver-testcontainers` 9.2.0）。

凡是 MockServer 的镜像通过的单元格，本镜像也通过。每个 `fail` 对照镜像也是 `fail`，所以没有一个是两个服务器之间的差异：

- **Java 客户端会检查服务器版本。** 客户端 5.15.0、9.1.0 和 9.4.1，以及相同版本的 `mockserver-testcontainers` 模块，会拒绝主版本和次版本不同的服务器，报错为 `Client version "…" major and minor versions do not match server version "9.2.0"`。MockServer 9.2.0 的镜像给出同样的回答，本镜像也一样：它报告 9.2.0，与它所替代的镜像相同。固定了其他客户端版本（例如 5.15.0）的套件，需要对应的 9.2.0 客户端，或同一版本线的服务器镜像。

其他客户端发送同样的 REST API，并且不检查版本；[`docs/divergences.md`](../../../divergences.md) 列出服务器回答中所有已知的差异，无论由哪个客户端发出请求。单元格证明的是场景中的调用（重置、期望、请求、验证、清除）可用，而不是客户端的全部调用；第一张表中的检查和录制的场景覆盖更广的 API。

```mermaid
flowchart TD
    accTitle: CI 的每项检查针对 mock-server 运行什么
    J[Java 客户端 9.2.0] --> C[一致性测试套件]
    T[mockserver-testcontainers 9.2.0] --> I[其自带的集成测试]
    C --> IMG[镜像，amd64 与 arm64]
    I --> IMG
    U[MockServer 9.2.0 集成测试] --> BIN[二进制文件]
    L[Java 启动器上的 JUnit 与 Spring 模块 9.2.0] --> BIN
    S[来自 MockServer 9.2.0 镜像的录制场景] --> BIN
```

## 版本

9.2.0 版本的客户端与服务器匹配：这是本服务器版本所指向的发布。Java 客户端会拒绝任何其他主版本和次版本（[客户端版本](#客户端版本)）；其他客户端不检查。Java 测试集成需要 Java 17 和 `jakarta` 命名空间，也就是 Spring Boot 3 或更高版本（[Spring Boot 版本](../../../guide/running.md#spring-boot-versions)）。各客户端的获取方式见[客户端](../../../guide/clients.md)。

## 每个测试一个干净的服务器

各语言的模式相同：整个运行使用一个服务器，每个测试之前重置，这样一个测试的期望不会回答另一个测试的请求，它的请求也不会计入另一个测试的验证。下面的每个示例都测试一个库存客户端：设置 `GET /inventory/42`，运行被测代码，并验证该调用。服务器位于 `localhost:1080`（[运行服务器](../../../guide/running.md)说明如何启动）。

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

JUnit 5 扩展会启动服务器并在每个测试前重置它（[JUnit 5 扩展](../../../guide/running.md#running-via-a-junit-5-test-extension)）；使用 Testcontainers 时，改为在 `@BeforeEach` 方法中调用 `mockServer.reset()`。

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

该客户端是可释放的：在作用域结束时，`await using` 会重置服务器，并关闭回调打开的 WebSocket，这样测试进程才能退出。它需要 Node.js 20 或 TypeScript 5.2 及更高版本；其他情况下，在 `afterEach` 钩子中调用 `mockServer.reset()`，效果相同。`mockServer.close()` 只关闭 WebSocket，不重置。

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

带有 `:mockserver` 标签的示例组会获得一个 `mockserver` 客户端，在每个示例前后重置。它连接到 `127.0.0.1:1080`；环境变量 `MOCKSERVER_HOST` 和 `MOCKSERVER_PORT`，或 `let` 定义的 `mockserver_host`、`mockserver_port`，可以改变这一点。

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

`NewMockServerT` 会注册一个 `t.Cleanup`，在测试及其子测试结束时重置服务器；`MockServerT(t, client)` 对已有的客户端做同样的事。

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

xUnit 为每个测试创建类的新实例，因此 `InitializeAsync` 会在每个测试之前重置服务器。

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

Rust 客户端没有自己的夹具：在每个测试开始时重置。如果每个测试一个容器，Testcontainers 模块的 `testcontainers_mockserver::client(&container)` 会给出指向它的客户端（[Testcontainers](../../../guide/testcontainers.md#rust)）。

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

该 trait 将 `$this->mockServer` 连接到环境变量 `MOCKSERVER_URL` 所指的服务器，例如 `http://localhost:1080`，并在 `setUpMockServer()` 和 `tearDownMockServer()` 中重置它。

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

没有客户端时，测试工具在每个测试之前发送这个请求。

<!-- /tabs -->
