# 客户端兼容性

<!-- languages:begin -->
[English](../../../guide/client-compatibility.md) · [Русский](../../ru/guide/client-compatibility.md) · **中文** · [Español](../../es/guide/client-compatibility.md)
<!-- languages:end -->
<!-- translation of docs/guide/client-compatibility.md: 93ce5ee22bf2 -->

mock-server 响应 MockServer 客户端库所使用的 REST API，因此迁移时测试套件可以保留原有的客户端。本页说明本项目的 CI
用哪些客户端和版本对这台服务器运行测试，API 本身如何与 MockServer 对齐，以及如何把客户端接入各语言的测试框架，使每个
测试都从干净的服务器开始。

## 针对本服务器的测试

以下测试在对本仓库的每次改动时运行，针对由该改动构建出的服务器：

| 客户端 | 版本 | 运行内容 | 针对 |
| --- | --- | --- | --- |
| MockServer 的 Java 客户端，`org.mock-server:mockserver-client-java` | 9.4.1 | 本项目的 Java 一致性测试套件（期望、匹配、动作、验证、清除、初始化），每条断言也在 MockServer 9.4.1 的镜像上执行，通过 Testcontainers 模块 `org.testcontainers:testcontainers-mockserver` 2.0.5 | 镜像，在 amd64 和 arm64 上 |
| MockServer 的 Testcontainers 模块，`org.mock-server:mockserver-testcontainers` | 9.4.1 | 该模块自带的集成测试，不作修改，用本镜像代替 MockServer 的镜像 | 镜像，在 amd64 和 arm64 上 |
| MockServer 的 Java 客户端，通过 MockServer 自带的测试套件 | 9.4.1 | MockServer 9.4.1 的黑盒集成测试，不作修改 | 二进制文件 |
| MockServer 的 JUnit 4 规则、JUnit 5 扩展、Spring 测试监听器和 Spring Boot starter | 9.4.1 | 这些模块自带的测试，不作修改，用 [Java 启动器](running.md#java-启动器)代替 `mockserver-netty` | 二进制文件 |

客户端之下的 API 直接与 MockServer 对齐：每次构建都会重放在 MockServer 9.4.1 镜像（按摘要固定）上录制的场景，并把本服务器的
响应与录制的响应比较。任何语言的客户端发出这些请求，都会得到这些响应。

### 客户端版本

第二组运行让每个客户端库和每个 Testcontainers 模块，在若干版本下，执行同一个小场景：重置服务器、创建期望、用该语言自带的
HTTP 客户端发送匹配的请求、验证、清除期望、再次重置。场景针对本项目的镜像运行，并以 MockServer 9.4.1 的镜像作为对照，
每次都在全新的容器中，运行于 GitHub 托管的 amd64 运行器上
（[`tools/clients/`](../../../../tools/clients/README.md)；工作流为 `.github/workflows/clients.yml`，手动触发并每周运行）。
每个单元格为 `本镜像 / MockServer 的镜像`：`pass` 表示场景完成，`fail` 表示未完成，破折号表示该客户端没有这条版本线的发布。

| 客户端 | 5.x | 9.1.0 | 9.2.0 | 9.3.0 | 9.4.0 | 9.4.1 |
| --- | --- | --- | --- | --- | --- | --- |
| Java 客户端，`mockserver-client-java` | 5.15.0: fail / fail | fail / fail | fail / fail | fail / fail | pass / pass | pass / pass |
| 设置了 [`reportedVersion`](configuration.md#报告的版本) 的 Java 客户端，`MOCKSERVER_REPORTED_VERSION` 等于客户端版本 | 5.15.0: pass / fail | pass / fail | pass / fail | pass / fail | — | pass / pass |
| `mockserver-testcontainers` | — | fail / fail | fail / fail | fail / fail | pass / pass | pass / pass |
| Testcontainers 1.x 模块，`org.testcontainers:mockserver` 1.21.4 | — | — | — | — | pass / pass | — |
| Testcontainers 2.x 模块，`org.testcontainers:testcontainers-mockserver` 2.0.5 | — | — | — | — | — | pass / pass |
| JavaScript / Node，`mockserver-client` | 5.15.0: pass / pass | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Python，`mockserver-client` | 5.16.0: pass / pass | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Ruby，`mockserver-client` | 5.3.0: pass / pass | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Go | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| .NET | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| PHP | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Rust | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |

Testcontainers 自身的两个 Testcontainers 模块负责启动容器，在这里由 9.4.1 的 Java 客户端驱动。测量于 2026 年 12 月 23 日，
通过一次 `Clients` 工作流运行 51281188061 覆盖所有单元格。

带 `reportedVersion` 的一行让同样的 Java 客户端在本镜像上运行，该设置等于客户端自己的版本：每个都通过（`pass`），而没有此设置的
MockServer 镜像会拒绝它们（`fail`）。例外是 9.4.1 客户端：它的主版本号和次版本号与服务器一致：此处为 9.4.0，MockServer 的镜像为 9.4.1。

凡是 MockServer 的镜像通过的单元格，本镜像也通过。每一个 `fail` 对照组也是 `fail`，因此没有一个是两台服务器之间的差异：

- **Java 客户端会检查服务器的版本。** 客户端 5.15.0、9.1.0、9.2.0 和 9.3.0，以及同样这些版本的 `mockserver-testcontainers` 模块，会拒绝主版本号和
  次版本号不同的服务器，并返回
  `Client version "…" major and minor versions do not match server version "9.4.0"`。MockServer 9.4.1 自己的镜像给出同样的回答（版本为 9.4.1）。
  本镜像在本项目自己的 9.4.1 发布之前报告 9.4.0，并拒绝同样的客户端。固定了其他客户端版本（例如 5.15.0）的测试套件，需要对应的 9.4 客户端，
  或者在本镜像上设置 [`reportedVersion`](configuration.md#报告的版本)（`MOCKSERVER_REPORTED_VERSION=5.15.0`），
  而 MockServer 的镜像做不到这一点（[从 MockServer 迁移](migrating.md#替换镜像)）。

其他客户端发送同样的 REST API，并且不检查版本；[`docs/divergences.md`](../../../divergences.md) 列出服务器回答中所有已知的差异，
无论由哪个客户端发出请求。单元格证明的是场景中的调用（重置、期望、请求、验证、清除）可用，而不是客户端的全部调用；第一张表中的
检查和录制的场景覆盖更广的 API。

```mermaid
flowchart TD
    accTitle: CI 的各项检查分别针对 mock-server 的什么运行
    J[Java 客户端 9.4.1] --> C[一致性测试套件]
    T[mockserver-testcontainers 9.4.1] --> I[其自带的集成测试]
    C --> IMG[镜像，amd64 和 arm64]
    I --> IMG
    U[MockServer 9.4.1 集成测试] --> BIN[二进制文件]
    L[Java 启动器上的 JUnit 和 Spring 模块 9.4.1] --> BIN
    S[来自 MockServer 9.4.1 镜像的录制场景] --> BIN
```

## 版本

9.4.0 或 9.4.1 版本的客户端与服务器匹配：前者就是本服务器版本号所指的发行版，后者是其后的补丁版本。Java 客户端拒绝任何其他主版本号和次版本号
（[客户端版本](#客户端版本)）；其他客户端不检查。Java 测试集成需要 Java 17 和 `jakarta` 命名空间，也就是 Spring Boot 3
或更高版本（[Spring Boot 版本](running.md#spring-boot-版本)）。各客户端从哪里获取，见[客户端](clients.md)。

## 每个测试一个干净的服务器

各语言的模式相同：整个运行共用一个服务器，每个测试之前重置，这样一个测试的期望不会响应另一个测试的请求，它的请求也不会计入另一个
测试的验证。下面每个示例都测试一个库存客户端：设置 `GET /inventory/42`，运行被测代码，并验证该调用。服务器在 `localhost:1080`
（[运行服务器](running.md)说明如何启动它）。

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

        // 针对 http://localhost:1080 运行库存客户端

        mockServer.verify(request().withPath("/inventory/42"), VerificationTimes.exactly(1));
    }
}
```

JUnit 5 扩展会启动服务器并在每个测试之前重置它
（[JUnit 5 扩展](running.md#通过-junit-5-测试扩展运行)）；使用 Testcontainers 时，改为在 `@BeforeEach` 方法中调用
`mockServer.reset()`。

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

describe('inventory client', () => {
  it('reads the stock level', async () => {
    await using mockServer = mockServerClient('localhost', 1080);

    await mockServer.mockSimpleResponse('/inventory/42', { sku: '42', inStock: 3 }, 200);

    // 针对 http://localhost:1080 运行库存客户端

    await mockServer.verify({ path: '/inventory/42' }, 1, 1);
  });
});
```

该客户端是可释放的（disposable）：作用域结束时，`await using` 会重置服务器，并关闭回调打开的 WebSocket，使测试进程得以退出。它需要
Node.js 20 或 TypeScript 5.2 及更高版本；其他情况下，在 `afterEach` 钩子中调用 `mockServer.reset()`，效果相同。`mockServer.close()`
只关闭 WebSocket，不重置。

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

    # 针对 http://localhost:1080 运行库存客户端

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

    # 针对 http://localhost:1080 运行库存客户端

    mockserver.verify(
      MockServer::HttpRequest.request(path: '/inventory/42'),
      times: MockServer::VerificationTimes.exactly(1)
    )
  end
end
```

标记了 `:mockserver` 的示例组会得到一个 `mockserver` 客户端，在每个示例之前和之后重置。它连接到 `127.0.0.1:1080`；环境变量
`MOCKSERVER_HOST` 和 `MOCKSERVER_PORT`，或名为 `mockserver_host`、`mockserver_port` 的 `let`，可以改变这一点。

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

    // 针对 http://localhost:1080 运行库存客户端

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

        // 针对 http://localhost:1080 运行库存客户端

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

    // 针对 http://localhost:1080 运行库存客户端

    client
        .verify(HttpRequest::new().path("/inventory/42"), VerificationTimes::exactly(1))
        .unwrap();
}
```

Rust 客户端没有自己的夹具：在每个测试开始时重置。如果每个测试一个容器，Testcontainers 模块的
`testcontainers_mockserver::client(&container)` 会给出指向它的客户端（[Testcontainers](testcontainers.md#rust)）。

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

        // 针对 http://localhost:1080 运行库存客户端

        $this->mockServer->verify(HttpRequest::request()->path('/inventory/42'), VerificationTimes::exactly(1));
    }
}
```

该 trait 把 `$this->mockServer` 连接到环境变量 `MOCKSERVER_URL` 所指定的服务器，例如 `http://localhost:1080`，并在
`setUpMockServer()` 和 `tearDownMockServer()` 中重置它。

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

没有客户端时，测试框架在每个测试之前发送这个请求。

<!-- /tabs -->
