# Testcontainers

<!-- languages:begin -->
[English](../../../guide/testcontainers.md) · [Русский](../../ru/guide/testcontainers.md) · **中文** · [Español](../../es/guide/testcontainers.md)
<!-- languages:end -->
<!-- translation of docs/guide/testcontainers.md: 7546680dbc08 -->

[Testcontainers](https://testcontainers.com) 让一次测试运行启动自己的 mock-server 容器，并在之后将其删除，因此除 Docker 之外，测试无需预先安装或运行任何东西。
已有适用于 Java、JavaScript、Python、Ruby、Go、.NET、Rust 和 PHP 的模块。每个模块都会启动你指定的镜像，等待服务器就绪，并给出它的地址，
在大多数语言中还会给出一个已经指向它的客户端。

```mermaid
sequenceDiagram
    accTitle: Testcontainers 模块为一次测试运行启动 mock-server
    participant T as 你的测试
    participant TC as Testcontainers 模块
    participant D as Docker
    participant M as mock-server 容器
    T->>TC: 启动，附带镜像名称
    TC->>D: 创建并启动容器
    TC->>M: PUT /mockserver/status，直到 200
    TC-->>T: 主机、映射端口、客户端
    T->>M: 期望、被测代码、验证
    T->>TC: 停止
    TC->>D: 删除容器
```

本页的示例测试一个库存客户端：它们在容器中模拟 `GET /inventory/42`，并把被测代码指向模块给出的地址。

## 在测试中启动容器

给模块传入这个镜像 `quay.io/oxidestack/mock-server:9.2.1`。保持默认值时，模块会启动另一个镜像。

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

            // 将库存客户端指向 mockServer.getEndpoint()
        }
    }
}
```

`asCompatibleSubstituteFor` 告诉模块这个镜像可以代替它所期望的镜像；没有它，模块会拒绝启动。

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

// 将库存客户端指向 container.getUrl()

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

    # 将库存客户端指向 container.get_url()
```

`with` 块结束时容器停止。

**Ruby**

```ruby
require 'testcontainers/mockserver'

container = Testcontainers::MockServerContainer.new('quay.io/oxidestack/mock-server:9.2.1').start

container.client
  .when(MockServer::HttpRequest.request(path: '/inventory/42'))
  .respond(MockServer::HttpResponse.response(body: '{"sku": "42", "inStock": 3}'))

# 将库存客户端指向 container.endpoint

container.stop
```

`MockServerContainer.new(image).use { |c| ... }` 在块结束时停止容器。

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

    // 将库存客户端指向 the address from ctr.URL(ctx)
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

// 将库存客户端指向 container.GetUrl()
```

包名为 `MockServer.Testcontainers`；其命名空间为 `Testcontainers.MockServer`。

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

    // 将库存客户端指向 testcontainers_mockserver::base_url(&container)
}
```

模块固定了镜像名称，因此 testcontainers 的 `ImageExt` 中的 `with_name` 和 `with_tag` 会把两者都替换掉。容器在被丢弃（drop）时停止。

**PHP**

```php
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\Testcontainers\MockServerContainer;

$container = (new MockServerContainer('quay.io/oxidestack/mock-server:9.2.1'))->start();

$container->getMockServerClient()
    ->when(HttpRequest::request()->path('/inventory/42'))
    ->respond(HttpResponse::response()->body('{"sku": "42", "inStock": 3}'));

// 将库存客户端指向 $container->getEndpoint()

$container->stop();
```

客户端是 `getMockServerClient()`：PHP 的 Testcontainers 已经把 `getClient()` 用于 Docker 客户端。

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

没有模块时，用你所用语言的通用容器启动该镜像，并等到这个请求应答 `200`（[等待服务器就绪](#等待服务器就绪)）。

<!-- /tabs -->

## 整个运行共用一个容器

启动容器比重置服务器要慢得多。在运行开始时启动一个，在各个测试类或文件之间共用，并在每个测试之前用客户端的 `reset()` 重置它
（[客户端兼容性](../../../guide/client-compatibility.md)展示了每种语言中的做法）。[快速测试](../../../guide/fast-tests.md)补充了跨运行复用容器以及内存限制。

## 固定镜像版本

保持默认的模块会根据其构建所用的客户端库版本选择标签，使服务器和客户端相匹配。使用这个镜像时，请自己指定标签：

- `quay.io/oxidestack/mock-server:9.2.1`，这些页面所记述的候选发布版；
- `quay.io/oxidestack/mock-server:mockserver-<version>` 用于正式发布：每个发布版还带有模块推导出的标签 `mockserver-<version>`，
  因此你的客户端版本就指明了相匹配的镜像（[安装](installation.md)）。

## 等待服务器就绪

每个模块都会自行等待。如果改用通用容器启动该镜像，请等待以下两个信号之一：

- **status 端点**，更可靠：服务器一开始接受请求，`PUT /mockserver/status` 就应答 `200`。镜像自己的健康检查问的就是它。
- 服务器绑定端口后以 `INFO` 级别记录的**启动行**。单个端口时它是 `started on port: 1080`，多个端口时是 `started on ports: [1080, 1090]`：

```text
2026-12-01T22:07:27.163426Z  INFO mock_server::server: port=1080 started on port: 1080
2026-12-01T22:07:27.163426Z  INFO mock_server::server: port=1080 started on ports: [1080, 1090]
```

匹配 `started on port`，不带冒号，这样在添加第二个端口时等待仍然有效：

```java
new GenericContainer<>("quay.io/oxidestack/mock-server:9.2.1")
    .withExposedPorts(1080)
    .waitingFor(Wait.forLogMessage(".*started on port.*", 1));
```

在 `MOCKSERVER_LOG_LEVEL=WARN` 或更高级别时不会记录这一行，对它的等待会超时；status 端点在任何日志级别都会应答。

## 模块参考

| 语言 | 包 | 如何添加 | 要求 |
| --- | --- | --- | --- |
| [Java](#java) | `org.mock-server:mockserver-testcontainers` | Maven 或 Gradle，见下 | Java 17 |
| [JavaScript](#javascript) | `@mockserver/testcontainers`（npm） | `npm install --save-dev @mockserver/testcontainers` | Node.js 20 或 22 及更高版本 |
| [Python](#python) | `testcontainers-mockserver`（PyPI） | `pip install testcontainers-mockserver` | Python 3.9、testcontainers 4.0 |
| [Ruby](#ruby) | `testcontainers-mockserver`（RubyGems） | `gem "testcontainers-mockserver", group: :test` | Ruby 3.0 |
| [Go](#go) | `github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9` | 对该路径执行 `go get` | Go 1.25 |
| [.NET](#net) | `MockServer.Testcontainers`（NuGet） | `dotnet add package MockServer.Testcontainers` | .NET 8 |
| [Rust](#rust) | `testcontainers-mockserver`（crates.io） | `cargo add --dev testcontainers-mockserver testcontainers --features testcontainers/blocking` | Rust 1.70、testcontainers 0.23 |
| [PHP](#php) | `mock-server/mockserver-testcontainers`（Packagist） | `composer require --dev mock-server/mockserver-testcontainers` | PHP 8.1 |

每个模块还会带上该语言的客户端库。其中，Java 模块自己的集成测试在本项目的 CI 中针对这个镜像运行（[客户端兼容性](../../../guide/client-compatibility.md)）。

### Java

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-testcontainers</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

在 Gradle 中使用 `testImplementation 'org.mock-server:mockserver-testcontainers:9.2.0'`。该模块会带上 Testcontainers 和 Java 客户端。

| 方法 | 作用 |
| --- | --- |
| `getClient()` | 指向容器的 `MockServerClient`，创建一次，并随容器一起关闭 |
| `getEndpoint()`、`getSecureEndpoint()` | HTTP 和 HTTPS 基础 URL，二者共用同一个端口 |
| `getServerPort()` | 映射端口 |
| `withServerPort(int)` | 服务器在容器内监听的端口 |
| `withLogLevel(String)` | 日志级别，例如 `DEBUG` |
| `withProperty(key, value)`、`withProperties(Map)` | 任意设置，使用其环境变量的名称（`MOCKSERVER_MAX_EXPECTATIONS`） |
| `withInitializationJson(String)` | 把期望文件从主机复制到容器中，并在启动时加载 |
| `withDnsPort(int)` | 开启 DNS 模拟，并通过 UDP 暴露其端口 |
| `withHttp3(int)` | 开启 HTTP/3，并通过 UDP 暴露其端口 |
| `withTransparentProxy()` | 开启透明代理并添加 `NET_ADMIN` 能力；重定向规则需要你自己设置 |

要访问其他容器，例如消息代理，请使用 Testcontainers 自己的 `withNetwork` 和 `withNetworkAliases`。

Testcontainers 本身也有一个模块 `org.testcontainers:testcontainers-mockserver`，类为 `org.testcontainers.mockserver.MockServerContainer`：
只有一个端口，没有辅助方法，也没有自己的客户端。本项目的 Java 一致性测试套件用相同的镜像名称和 `asCompatibleSubstituteFor`，针对这个镜像运行它：

```java
MockServerContainer container = new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
        .asCompatibleSubstituteFor("mockserver/mockserver"));
container.start();
MockServerClient client = new MockServerClient(container.getHost(), container.getServerPort());
```

### JavaScript

`MockServerContainer.start(options)` 接受 `image`、`serverPort` 和 `env`（服务器环境变量的映射）。启动后的容器提供 `getUrl()`（也可用 `getEndpoint()`）、
`getSecureEndpoint()`、`getHost()`、`getPort()`、`getClient()`（指向它的 Node 客户端）和 `stop()`。附带 TypeScript 类型。

### Python

`MockServerContainer(image=...)` 可作为上下文管理器使用。它提供 `get_url()`、`get_secure_url()`、`get_host()`、`get_port()` 和 `get_client()`（指向它的 Python 客户端）。

| 方法 | 作用 |
| --- | --- |
| `with_server_port(port)` | 服务器在容器内监听的端口 |
| `with_log_level(level)` | 设置 `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | 设置服务器的任意环境变量 |
| `with_initialization_json(path)` | 在启动时从容器内该路径的文件加载期望，该文件需要由你挂载或复制进去 |

### Ruby

`Testcontainers::MockServerContainer.new(image)` 提供 `client`、`endpoint`、`secure_endpoint`、`host` 和 `server_port`；`stop` 也会关闭客户端。

| 方法 | 作用 |
| --- | --- |
| `with_server_port(port)` | 服务器在容器内监听的端口 |
| `with_log_level(level)` | 设置 `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | 设置服务器的任意环境变量 |
| `with_initialization_json(path)` | 从主机挂载一个期望文件，并在启动时加载 |

### Go

`mockserver.Run(ctx, image, opts...)` 接受镜像和 Testcontainers 的 `ContainerCustomizer` 选项，并在 `/mockserver/status` 应答 `200` 后返回。
容器提供 `URL(ctx)`、`ServerPort(ctx)` 和 `Client(ctx)`（指向它的 Go 客户端）；`Terminate(ctx)` 将其删除。

### .NET

`MockServerBuilder` 构建容器；启动后的容器提供 `GetUrl()`、`GetSecureUrl()`、`GetConnectionString()`（`host:port`）、`GetMappedPort()` 和 `GetClient()`（指向它的 .NET 客户端）。

| 方法 | 作用 |
| --- | --- |
| `WithImage(string)` | 镜像：本服务器的镜像，如上 |
| `WithLogLevel(string)` | 日志级别 |
| `WithMockServerProperty(key, value)` | 任意设置，作为环境变量 |
| `WithPortBinding(hostPort, containerPort)` | 固定的主机端口，而非随机端口 |

### Rust

`MockServer::default()`，用 testcontainers 的 `SyncRunner` 启动，或者在 Tokio 测试中用其 `AsyncRunner`。`testcontainers_mockserver::base_url(&container)` 和
`client(&container)` 给出地址和客户端；`async_base_url` 和 `async_client` 是它们的异步形式。

| 方法 | 作用 |
| --- | --- |
| `with_name(name)`、`with_tag(tag)` | 镜像：本服务器的镜像，如上（来自 `ImageExt`） |
| `with_env(key, value)` | 设置服务器的任意环境变量 |
| `with_server_port(port)` | 服务器在容器内监听的端口 |

### PHP

`new MockServerContainer($image)` 启动后提供 `getEndpoint()`、`getSecureEndpoint()`、`getServerPort()` 和 `getMockServerClient()`。
Testcontainers 自己的 `GenericContainer` 方法（`withNetwork`、`withEnvironment` 等）同样可用。

| 方法 | 作用 |
| --- | --- |
| `withServerPort(int)` | 服务器在容器内监听的端口 |
| `withLogLevel(string)` | 设置 `MOCKSERVER_LOG_LEVEL` |
| `withMockServerProperty(key, value)` | 任意设置，使用其环境变量的名称 |
| `withInitializationJson(path)` | 把期望文件从主机复制到容器中，并在启动时加载 |
