# 快速测试

<!-- languages:begin -->
[English](../../../guide/fast-tests.md) · [Русский](../../ru/guide/fast-tests.md) · **中文** · [Español](../../es/guide/fast-tests.md)
<!-- languages:end -->
<!-- translation of docs/guide/fast-tests.md: d8461ba78afe -->

使用 mock-server 的测试套件在只启动一次服务器、并在测试之间重置它时是很快的：重置只需几毫秒，而启动则要等 Docker 创建容器那么久。本页展示 Java、JavaScript 和 Python 的这种模式，如何在本地多次运行之间保留服务器，如何限制它的内存，以及 Java 测试如何完全不用容器来运行它。

```mermaid
flowchart TD
    accTitle: 每个套件一台服务器，每个测试前重置
    S[套件启动] --> U[只启动一次 mock-server]
    U --> R[PUT /mockserver/reset]
    R --> T[测试：创建期望、运行、验证]
    T --> M{还有测试吗？}
    M -->|是| R
    M -->|否| X[停止 mock-server]
```

示例模拟一个库存服务，和[快速入门](getting-started.md)中一样：每个测试为 `GET /inventory/42` 设置自己的回答。

## 启动一次，每个测试前重置

**重置**（reset）会移除所有期望和所有已记录的请求，所以下一个测试从空服务器开始。请在每个测试之前而不是之后重置：这样，中途失败的测试或被你中断的运行，就不会给下一个测试留下任何东西。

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

    // static: 该类的所有测试共用一个容器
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
        // 调用被测代码，以 inventory.getEndpoint() 作为库存服务的基础 URL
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

// 服务器在整个运行期间只启动一次，例如作为 CI 服务运行在 1080 端口
const mockServer = mockServerClient('localhost', 1080);

beforeEach(async () => {
  await mockServer.reset();
});

test('reports an item in stock', async () => {
  await mockServer.mockAnyResponse({
    httpRequest: { path: '/inventory/42' },
    httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
  });
  // 调用被测代码，以 http://localhost:1080 作为库存服务的基础 URL
});
```

**Python**

```python
import pytest
from mockserver import MockServerClient, HttpRequest, HttpResponse


@pytest.fixture(scope="session")
def mock_server():
    # 服务器在整个运行期间只启动一次，例如作为 CI 服务运行在 1080 端口
    return MockServerClient("localhost", 1080)


@pytest.fixture(autouse=True)
def reset_mock_server(mock_server):
    mock_server.reset()


def test_reports_item_in_stock(mock_server):
    mock_server.when(HttpRequest(path="/inventory/42")).respond(
        HttpResponse(body='{"sku": "42", "inStock": 3}')
    )
    # 调用被测代码，以 http://localhost:1080 作为库存服务的基础 URL
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

重置以 `200 OK` 作答。此后服务器没有任何期望，所以该商品又变成未知的了：

```bash status=404
curl -i http://localhost:1080/inventory/42
```

当只需要清掉一部分状态时，请改用选择性清除（[清除与重置](clearing-and-resetting.md)）。当套件中的测试针对同一台服务器并行运行时，每个测试都需要自己的期望和请求（[并行运行测试](running-tests-in-parallel.md)）。

## 在本地多次运行之间保留服务器

在你编辑并重新运行测试时，Testcontainers 可以保留上一次运行的容器：对容器调用 `withReuse(true)`，并在 `~/.testcontainers.properties` 中设置 `testcontainers.reuse.enable=true`（[Testcontainers 复用](https://java.testcontainers.org/features/reuse/)）。被复用的服务器仍然保留着上一次运行留下的内容，而每个测试之前的重置会把它们清除；复用时，一次运行中的第一个测试就是负责清除它的那一个。

```java
@Container
static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withReuse(true);
```

对于 JavaScript、Python 和其他所有语言，你自己启动并一直运行的服务器也是如此：只执行一次 `docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1`，并在每个测试之前重置。

## 在 Java 中不用容器运行

[Java 启动器](../../../java-launcher.md)是一个 `mockserver-netty` 构件，它的 `ClientAndServer` 把 `mock-server` 二进制文件作为测试 JVM 的子进程启动。不涉及 Docker 守护进程，所以除了进程之外什么也不会创建。把它放在 `org.mock-server:mockserver-netty` 的位置：

```xml
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

它由本仓库构建，尚未发布：`make java-launcher` 会把它安装到你本地的 Maven 仓库。它先通过系统属性 `mockServer.binary` 查找二进制文件，然后是环境变量 `MOCK_SERVER_BINARY`，最后是 `PATH` 上的 `mock-server`。

在一个空闲端口上启动服务器，每个类只启动一次：

```java
import org.junit.jupiter.api.AfterAll;
import org.mockserver.integration.ClientAndServer;

class InventoryClientTest {

    static ClientAndServer mockServer;

    @BeforeAll
    static void start() {
        mockServer = ClientAndServer.startClientAndServer(0); // 0: 任意空闲端口
        // 被测代码调用 http://localhost:<mockServer.getLocalPort()>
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

JUnit 5 扩展（来自 `mockserver-junit-jupiter` 的 `@MockServerSettings`，并排除它自带的 `mockserver-netty`，改用启动器）会替你完成同样的启动和停止；其选项见[运行服务器](running.md)。

如何选择：

| Java 启动器 | 容器 |
| --- | --- |
| 不需要 Docker | 需要 Docker |
| 启动一个进程，别无其他 | 每次冷启动都创建一个容器，除非复用 |
| 运行为测试机器构建的二进制文件 | 运行镜像，在每台机器上都相同 |
| 共用测试机器的网络 | 有自己的网络，就像多服务集成测试那样 |
| 仅限 Java | 所有语言 |

无论哪种方式，类回调都作为[回调插件](../../../callback-plugins.md)运行，而不是在测试 JVM 中运行。

## 限制它的内存

服务器保存着两样会增长的东西：**事件日志**，其中有已记录的请求以及服务器对它们所做的处理；以及期望。两者都由计数限制，即 `maxLogEntries` 和 `maxExpectations`。它们的默认值取决于服务器可以使用的内存：有内存限制时是容器的内存限制，否则是机器的内存。在大型机器上没有限制时，是 250,000 条日志记录和 15,000 个期望。所以给容器设置内存限制也会降低这些上限：

```java
static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withCreateContainerCmdModifier(cmd ->
        cmd.getHostConfig().withMemory(512 * 1024 * 1024L).withMemorySwap(512 * 1024 * 1024L));
```

要直接设置某个上限，请把它作为环境变量给出，例如 10,000 条日志记录，对于在测试之间重置的套件来说绰绰有余：

```java
inventory.withEnv("MOCKSERVER_MAX_LOG_ENTRIES", "10000");
```

`JAVA_TOOL_OPTIONS` 中的堆大小（`-Xmx128m`）也以同样方式读取：它设定默认值所依据的内存，这里得到 13,824 条日志记录和 11,059 个期望。该变量中的任何其他选项都不起作用，服务器会在启动时发出警告，并指出每一个。每条记录占用的内存见[运维](operations.md)，服务器在负载下的实测内存见[基准测试](https://oxidestack.github.io/mock-server/benchmarks/)页面。

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 了解启动时发生了什么并为其计时 | [启动时间](startup-time.md) |
| 运行其他语言的 Testcontainers 模块 | [Testcontainers](testcontainers.md) |
| 在镜像、二进制文件、Helm 和 Java 启动器之间做选择 | [运行服务器](running.md) |
| 获取你所用语言的客户端 | [客户端](clients.md) |
