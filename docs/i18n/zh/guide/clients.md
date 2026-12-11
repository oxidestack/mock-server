# 客户端

<!-- languages:begin -->
[English](../../../guide/clients.md) · [Русский](../../ru/guide/clients.md) · **中文** · [Español](../../es/guide/clients.md)
<!-- languages:end -->
<!-- translation of docs/guide/clients.md: 44539c12526a -->

你的测试通过服务器的**控制面**创建期望（expectation）并检查经过服务器的内容，控制面就是端口 `1080` 上 `/mockserver/` 之下的 REST API。
你可以用任何 HTTP 客户端调用它，也可以使用以测试语言封装了它的客户端库：Java、JavaScript、Python、Ruby、Go、.NET、Rust 和 PHP 都有。
本页说明从哪里获取每个库、如何让它指向本服务器，以及每个调用在每种语言中叫什么。

```mermaid
flowchart LR
    accTitle: 每个客户端库都向控制面发送相同的 REST 请求
    J[Java 客户端] --> API
    N[Node 客户端] --> API
    P[Python 客户端] --> API
    O[Ruby、Go、.NET、Rust、PHP 客户端] --> API
    C[curl 或任何 HTTP 客户端] --> API
    API["PUT /mockserver/expectation, /verify, /retrieve, /clear, /reset"] --> M[端口 1080 上的 mock-server]
```

库不会增加服务器所没有的功能：每个调用都是对控制面的一次请求，所以库发送的任何内容，`curl` 也都能发送，[API 参考](api.md)对此都有记载。
哪些库版本在 CI 中针对本服务器运行，见[客户端兼容性](../../../guide/client-compatibility.md)。这些库的版本是 `9.2.0`，即本服务器所提供的 REST API 的版本。

示例沿用[快速入门](../../../guide/getting-started.md)中的同一个场景：被测代码从库存服务读取商品 42 的库存量，即 `GET /inventory/42`，测试则模拟这个服务。

## 选择客户端

| 语言 | 包 | 安装 | 要求 |
| --- | --- | --- | --- |
| [Java](#java) | Maven Central 上的 `org.mock-server:mockserver-client-java` | Maven 或 Gradle，见下文 | Java 17 |
| [JavaScript](#javascript) | npm 上的 `mockserver-client` | `npm install --save-dev mockserver-client@9.2.0` | Node.js |
| [Python](#python) | PyPI 上的 `mockserver-client` | `pip install mockserver-client==9.2.0` | Python 3.9 |
| [Ruby](#ruby) | gem `mockserver-client` | `gem install mockserver-client -v 9.2.0` | Ruby 3.0 |
| [Go](#go) | `github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9` | `go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9@v9.2.0` | Go 1.21 |
| [.NET](#net) | NuGet 上的 `MockServerClient` | `dotnet add package MockServerClient --version 9.2.0` | .NET Standard 2.0 或 .NET 8 |
| [Rust](#rust) | crate `mockserver-client` | `cargo add --dev mockserver-client@9.2.0` | Rust 1.75 |
| [PHP](#php) | Packagist 上的 `mock-server/mockserver-client` | `composer require --dev mock-server/mockserver-client:9.2.0` | PHP 8.1 |

列表中没有你的语言？用你所用语言的 HTTP 客户端发送下面 **REST API** 标签页中的请求即可。

## 在测试中驱动服务器

服务器在 `localhost:1080` 上运行时（[运行服务器](../../../guide/running.md)），测试通过它的客户端做三件事：在被测代码运行之前创建期望，之后验证代码恰好请求了一次商品 42，并为下一个测试重置服务器。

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

// ... 运行被测代码 ...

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

// ... 运行被测代码 ...

await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1); // 至少 1 次，至多 1 次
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

    # ... 运行被测代码 ...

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

# ... 运行被测代码 ...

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

// ... 运行被测代码 ...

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

// ... 运行被测代码 ...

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

// ... 运行被测代码 ...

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

// ... 运行被测代码 ...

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

# 被测代码发送这个请求
curl -i http://localhost:1080/inventory/42

curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'

curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

### 验证失败时

对于不成立的验证，服务器返回 `406 Not Acceptable`，以及一条列出它所收到请求的消息；每个库都会把该回答转换为其语言中的失败，并带上同样的消息：

| 客户端 | 验证失败 | 无法连接到服务器 |
| --- | --- | --- |
| Java | 抛出 `AssertionError` | 抛出非受检异常 |
| JavaScript | 返回的 promise 被拒绝 | 返回的 promise 被拒绝 |
| Python | 抛出 `mockserver.exceptions.MockServerVerificationError`，它是 `AssertionError` | 抛出 `MockServerConnectionError` |
| Ruby | 抛出 `MockServer::VerificationError` | 抛出 `MockServer::ConnectionError` |
| Go | 返回 `*mockserver.VerificationError` | 返回一个错误 |
| .NET | 抛出 `MockServer.Client.Exceptions.VerificationException` | 抛出 `MockServerClientException` |
| Rust | 返回 `Err(Error::VerificationFailure(message))` | 返回另一个 `Err` |
| PHP | 抛出 `MockServer\Exception\VerificationException` | 抛出 `MockServer\Exception\ConnectionException` |

由于 Java 和 Python 的失败是 `AssertionError`，测试框架会把它们报告为断言失败，而不是错误。[验证](../../../guide/verification.md)展示了消息和各种验证。

## 为测试启动服务器

这些库只与服务器通信，没有一个会启动本服务器。请在测试运行之前启动 mock-server，可以是镜像、二进制文件或 Testcontainers 模块（[运行服务器](../../../guide/running.md)、[Testcontainers](../../../guide/testcontainers.md)），并让客户端指向它的主机和端口。

有几个库还提供了下载并启动它们自带服务器包的调用：JavaScript 中的 `setupMockServer()`（通过 `mockserver-node` 包）、未设置 `MOCKSERVER_HOST` 时的 pytest 夹具 `mockserver`、
Ruby 中的 `MockServer::BinaryLauncher`、Go 中的 `mockserver.StartServer`、.NET 中的 `MockServerBinaryLauncher.Start`、Rust 中的 `mockserver_client::launcher::start`，以及 PHP 中的 `BinaryLauncher`。
这个包是一个 Java 服务器，不是 mock-server，所以请不要使用这些调用，而是连接你自己启动的服务器。

## Java

### 添加依赖

Java 客户端是 `mockserver-client-java`，位于 Maven Central 的 `org.mock-server` 组中。Maven：

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-client-java</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

Gradle：

```kotlin
testImplementation("org.mock-server:mockserver-client-java:9.2.0")
```

它的 POM 声明了自己的依赖（Netty、Jackson 等），Maven 和 Gradle 会把它们与你的依赖一起解析。如果这些版本与你项目中的冲突，请改用同一版本的 **`mockserver-client-java-no-dependencies`**：
类相同，所有依赖都以重定位后的包名打包进 jar 内，POM 中不声明任何依赖。两种形式在本服务器上都无需改动即可使用。

若要让多个 `org.mock-server` 构件保持在同一版本，请导入物料清单 `mockserver-bom`，并在声明构件时不写版本。它只设置 `org.mock-server` 构件的版本，从不涉及它们的第三方依赖：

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

在 Gradle 中等价的写法是 `testImplementation(platform("org.mock-server:mockserver-bom:9.2.0"))`。

### 连接到服务器

`new MockServerClient(host, port)` 连接到该地址的服务器；第三个参数添加上下文路径，用于位于反向代理之后、比如在 `/mocks` 的服务器。`MockServerClient.builder()` 列出了每个选项，默认值为 `localhost` 和 `1080`：

```java
MockServerClient mockServer = MockServerClient.builder()
    .host("mocks.internal.example.com")
    .port(1080)
    .contextPath("/mocks")
    .secure(true)
    .build();
```

| 构建器方法（或客户端上的方法） | 作用 |
| --- | --- |
| `secure(true)`（`withSecure(true)`） | 通过 HTTPS 与控制面通信；服务器在同一端口上同时接受 HTTP 和 HTTPS（[TLS](../../../guide/tls.md)） |
| `controlPlaneJWT(token)`（`withControlPlaneJWT(token)`） | 在每个控制面请求上发送 `Authorization: Bearer <token>`；`Supplier<String>` 形式在每次请求时都会再次获取，适用于会过期的令牌 |
| `controlPlaneBasicAuthentication(user, password)`（`withControlPlaneBasicAuthentication(...)`） | 改为发送用户名和密码；服务器只通过 HTTPS 接受它们，所以还要设置 `secure(true)` |
| `proxyConfiguration(...)` | 通过 HTTP 代理访问服务器 |
| `requestOverride(request)` | 把给定字段合并进客户端发送的每个请求 |

如何在服务器上开启认证，见[控制面认证](control-plane-auth.md)。同时设置了 JWT 和用户名时，客户端发送 JWT。

### 其他调用

除了每个客户端都有的调用（[每个调用叫什么](#每个调用叫什么)），Java 客户端还封装了这些端点：

| 调用 | 端点 | 作用 |
| --- | --- | --- |
| `upsert(expectations...)` | `PUT /mockserver/expectation` | 创建以 `Expectation` 对象构建的期望，或替换具有相同 `id` 的期望 |
| `importExpectations(json)`、`importExpectationsFromFile(path)` | `PUT /mockserver/expectation` | 从 JSON（一个或一个数组）加载期望，格式与 `retrieveActiveExpectations` 返回的一致 |
| `importDocument(json, format)` | `PUT /mockserver/import` | 把 HAR、Postman、Pact、WireMock、Mountebank 或 Mockoon 文档导入为期望；`format` 留空则由服务器自行检测（[导入期望](../../../guide/importing-expectations.md)） |
| `retrieveActiveExpectationsById(id)`、`retrieveRecordedRequestsById(id)` 及其他 `...ById` 形式 | `PUT /mockserver/retrieve` | 把检索限定为某一个期望所匹配的内容 |
| `retrieveMode()`、`setMode(mode)` | `GET` 和 `PUT /mockserver/mode` | 读取和设置运行模式 |
| `deleteLoadScenario(name)` | `DELETE /mockserver/loadScenario/{name}` | 停止并删除一个负载场景（[负载注入](../../../guide/load-injection.md)） |
| `replay(request)` | `PUT /mockserver/replay` | 把一个已记录的请求再次发送到它原本要访问的真实服务，并返回该服务的响应 |
| `retrieveMetrics()` | `PUT /mockserver/retrieve?type=METRICS` | 以 JSON 形式返回服务器的计数器 |
| `scrapeMetrics()` | `GET /mockserver/metrics` | 在服务器设置了 `metricsEnabled` 时返回 Prometheus 文本 |
| `hasStarted()`、`hasStopped()` | `PUT /mockserver/status` | 轮询，直到服务器应答，或直到它不再应答 |
| `stop()`、`stopAsync()` | `PUT /mockserver/stop` | 停止服务器 |

`importDocument` 拒绝 `format=recording`，它把已记录的流量加载到事件日志而不是创建期望：请自己把这类请求发送到端点。例如一个 WireMock 桩映射：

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

服务器返回它所创建的期望，以及一个 `warnings` 列表，列出文档中它无法表示的内容；`importDocument` 会记录这些警告。

### Kotlin

`mockserver-client-kotlin` 为 Java 客户端添加了一个 DSL：`MockServerClient` 上的构建器和扩展函数，使期望读起来就像一个 Kotlin 代码块。它会引入 `mockserver-client-java` 和 Kotlin 标准库：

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

// ... 运行被测代码 ...

mockServer.verify(VerificationTimes.exactly(1)) { method = "GET"; path = "/inventory/42" }
```

期望块接受 `id`、`times`、`timeToLive`，以及恰好一个 `request { }` 和一个动作：`respond`、`forward` 或 `error`。当请求或动作缺失或重复时，DSL 在发送任何内容之前就会抛出 `IllegalStateException`。
`verifySequence { request { ... } }`、`clear { ... }`、`retrieveRecordedRequests { ... }` 和 `retrieveActiveExpectations { ... }` 接受同样的请求块，
独立的 `request { }`、`response { }` 和 `expectation { }` 构建器返回 Java 对象，可用于 Java 客户端的任何方法。这些调用是阻塞的，与 Java 客户端的调用一样：在协程中，请在 `withContext(Dispatchers.IO)` 中运行它们。

### Spring Boot

`mockserver-spring-boot-starter` 在 Spring Boot 应用中注册一个 `MockServerClient` bean，它连接到一个服务器；该服务器在上下文启动时启动，在上下文关闭时停止。在某个属性打开它之前它是关闭的，所以请把这些属性放在测试或开发配置（profile）中：

```properties
mockserver.enabled=true
mockserver.port=1080
```

| 属性 | 默认值 | 作用 |
| --- | --- | --- |
| `mockserver.enabled` | `false` | 启动服务器并注册 bean |
| `mockserver.port` | `0` | 服务器的端口；`0` 表示取一个空闲端口，bean 上的 `getPort()` 会返回它 |
| `mockserver.initialization-json` | 无 | 服务器启动时加载的期望文件（[初始化期望](../../../guide/initializing-expectations.md)） |
| `mockserver.log-level` | 无 | 服务器的日志级别：`WARN`、`INFO`、`DEBUG` 或 `OFF` |

该 bean 可按 `MockServerClient` 或 `ClientAndServer` 注入；你自己的 bean 会替换它。该 starter 通过 `ClientAndServer` 启动服务器，与 JUnit 4 规则、JUnit 5 扩展和 Spring 测试监听器一样：
哪些依赖会让它启动 mock-server 二进制文件，见[运行服务器](../../../guide/running.md)。

### 会启动服务器的构件

其他 `org.mock-server` 构件会在测试的 JVM 内启动一个服务器。对于本服务器，使用其中每个的普通形式，排除 `mockserver-netty` 并改为加入 Java 启动器（[运行服务器](../../../guide/running.md)）；
它们的 `-no-dependencies` 形式在 jar 内带有一个 Java 服务器，任何排除都无法去掉它。

| 构件 | 它提供什么 | 与本服务器配合 |
| --- | --- | --- |
| `mockserver-netty` | `ClientAndServer`，它启动一个服务器并且就是它的客户端 | 由 Java 启动器取代 |
| `mockserver-junit-rule` | JUnit 4 的 `@Rule` | 普通形式，加启动器 |
| `mockserver-junit-jupiter` | JUnit 5 扩展，`@MockServerSettings` | 普通形式，加启动器 |
| `mockserver-spring-test-listener` | Spring 的 `TestExecutionListener`，`@MockServerTest` | 普通形式，加启动器 |
| `mockserver-spring-boot-starter` | [Spring Boot](#spring-boot) bean | 普通形式，加启动器 |
| `mockserver-integration-testing` | 集成测试的断言辅助工具和基类 | 两种形式皆可 |
| `mockserver-netty:9.2.0:jar-with-dependencies` | 以 `java -jar` 运行的服务器 | 改用 mock-server 二进制文件（[安装](installation.md)） |
| `mockserver-maven-plugin`、`mockserver-war`、`mockserver-proxy-war` | 由 Maven 构建启动或部署在 Servlet 容器中的服务器 | 无：启动镜像或二进制文件（[运行服务器](../../../guide/running.md)） |

## JavaScript

Node 客户端是 npm 上的 `mockserver-client` 包：

```sh
npm install --save-dev mockserver-client@9.2.0
```

`mockServerClient(host, port)` 返回一个客户端，它的每个调用都返回 promise。完整签名是 `mockServerClient(host, port, contextPath, tls, caCertPemFilePath, options)`；`tls` 设为 `true` 时使用 HTTPS，`options` 接受：

| 选项 | 作用 |
| --- | --- |
| `bearerToken`，或 `bearerTokenSupplier`（每次请求都会再次调用的函数） | 在每个控制面请求上发送 `Authorization: Bearer <token>` |
| `basicAuthUsername`、`basicAuthPassword` | 改为发送用户名和密码，服务器只通过 HTTPS 接受它们 |
| `clientCertPemFilePath`、`clientKeyPemFilePath` | 出示客户端证书，用于要求双向 TLS 的服务器 |
| `callbackWebSocketTimeoutMillis` | 回调或断点等待其 WebSocket 被接受的时长；默认 `10000` |

```javascript
const mockServer = mockServerClient('localhost', 1080, undefined, true, undefined, {
  bearerTokenSupplier: () => tokens.current(),
});
```

由你的 Node 代码应答的回调（`mockWithCallback`）和断点会保持一个到服务器的 WebSocket 处于打开状态，这会让 Node 进程一直存活。`close()` 会关闭它们，`reset()` 同样会。
指向同一主机、端口和上下文路径的、进程内的所有客户端共享它们，所以关闭其中一个客户端的就会关闭全部。

该包通过 `exports` 映射解析其文件。你可以导入的路径是包本身（`mockserver-client`，支持具名 ES 模块导入，如 `import { mockServerClient } from 'mockserver-client'`），
以及 `mockserver-client/` 后跟 `mockServerClient`、`llm`、`mcpMockBuilder`、`a2aMockBuilder`、`setupMockServer`、`sendRequest` 或 `webSocketClient`；`mockServer` 和 `llmTypes` 只含 TypeScript 类型。
类型声明引用了 Node 的 `Buffer`，所以 TypeScript 项目需要 `@types/node`，并且当其 `tsconfig.json` 列出 `types` 时还要在其中加入 `"node"`。

同一个客户端也可以在浏览器中运行：包内以及客户端源代码仓库中的 `mockServerClient.js`，在用 `<script>` 标签加载时定义全局的 `mockServerClient`。
这时页面会从另一个来源（origin）调用控制面，服务器在设置了 `enableCORSForAPI` 后会允许这样做（[CORS](cors.md)）。

`mockserver-node` 包及其 Grunt 任务启动的是 Java 服务器，对 mock-server 没有用处：请在测试运行之前启动服务器（[为测试启动服务器](#为测试启动服务器)）。

## Python

Python 客户端是 PyPI 上的 `mockserver-client` 包：

```sh
pip install mockserver-client==9.2.0
```

它有两个调用相同的客户端：会阻塞的 `MockServerClient`，以及调用都是协程的 `AsyncMockServerClient`。两者都可用作上下文管理器，在代码块结束时关闭客户端的连接：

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

构造函数接受用于 TLS 的 `context_path`、`secure`、`ca_cert_path`、`tls_verify`、`client_cert_path` 和 `client_key_path`，以及用于启用认证的控制面的 `control_plane_bearer_token`、`control_plane_bearer_token_supplier` 或 `control_plane_basic_auth=(user, password)`。

安装该包还会注册一个 pytest 夹具 `mockserver`：一个在每个测试前后都会重置的客户端。把 `MOCKSERVER_HOST` 和 `MOCKSERVER_PORT` 设为你启动的服务器，夹具就会连接到它：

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

Ruby 客户端是 gem `mockserver-client`。在 `Gemfile` 中：

```ruby
gem 'mockserver-client', '9.2.0'
```

`MockServer::Client.new(host, port)` 接受关键字 `context_path:`、`secure:`、`ca_cert_path:`、`tls_verify:` 和 `control_plane_basic_auth:`。给定代码块时，它把客户端传给代码块，并在块结束后关闭它。
在文件顶部写 `include MockServer`，就可以用 `HttpRequest` 代替 `MockServer::HttpRequest`。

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

Go 客户端是客户端源代码仓库中的一个模块：

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9@v9.2.0
```

`mockserver.New(host, port, options...)` 接受连接选项：`WithTLS()`、`WithContextPath(path)`、`WithCACertPEMPath(path)`、`WithClientCertPEM(certPath, keyPath)`、`WithTimeout(duration)`、
`WithControlPlaneBearerToken(token)`、`WithControlPlaneBearerTokenSupplier(func)` 和 `WithControlPlaneBasicAuthentication(user, password)`。每个调用的最后一个返回值都是 `error`：

```go
mockServer := mockserver.New("localhost", 1080, mockserver.WithTimeout(5*time.Second))

requests, err := mockServer.RetrieveRecordedRequests(mockserver.Request().Path("/inventory/42"))
```

## .NET

.NET 客户端是 NuGet 上的 `MockServerClient` 包；其命名空间是 `MockServer.Client`，请求和响应类型在 `MockServer.Client.Models` 中：

```xml
<PackageReference Include="MockServerClient" Version="9.2.0" />
```

`new MockServerClient(host, port, contextPath, secure)` 连接到服务器；客户端实现了 `IDisposable`，所以 `using var` 会在作用域结束时释放它。每个调用都有返回 `Task` 的 `...Async` 形式：

```csharp
await mockServer.VerifyAsync(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"),
    VerificationTimes.ExactlyTimes(1)
);
```

客户端上的 `WithControlPlaneBasicAuthentication(user, password)` 向启用认证的控制面发送用户名和密码。

## Rust

Rust 客户端是 crate `mockserver-client`。它使用 `reqwest` 的阻塞客户端，所以测试不需要异步运行时：

```toml
[dev-dependencies]
mockserver-client = "9.2.0"
```

`ClientBuilder::new(host, port)` 配置连接，用 `.secure(true)` 启用 HTTPS，用 `.control_plane_basic_authentication(user, password)` 连接启用认证的控制面，`.build()` 返回 `MockServerClient`。
每个调用都返回 `mockserver_client::Result`，所以返回 `Result` 的测试可以处处使用 `?`：

```rust
#[test]
fn reads_the_stock_level() -> mockserver_client::Result<()> {
    let mock_server = ClientBuilder::new("localhost", 1080).build()?;
    mock_server.reset()?;
    // ... 创建期望，运行被测代码，验证 ...
    Ok(())
}
```

## PHP

PHP 客户端是 Packagist 上的 `mock-server/mockserver-client` 包，基于 Guzzle 构建：

```sh
composer require --dev mock-server/mockserver-client:9.2.0
```

`new MockServerClient($host, $port, $contextPath, $secure, $guzzleOptions, $controlPlaneBearerToken)` 连接到服务器；每个参数都有默认值（`'localhost'`、`1080`、无上下文路径、明文 HTTP），
可以用具名参数选择你需要的。`withControlPlaneBasicAuthentication($user, $password)` 发送用户名和密码，而不是令牌：

```php
$mockServer = new MockServerClient(port: 1080, controlPlaneBearerToken: getenv('MOCK_SERVER_TOKEN'));
```

## 每个调用叫什么

每个客户端都有的调用，以及各自发送的端点。参数是用客户端的请求构建器构建的请求匹配器（表中的 `request`），对于验证还有次数。

| 做什么 | Java | JavaScript | Python | Ruby |
| --- | --- | --- | --- | --- |
| 创建期望 | `when(request).respond(response)` | `mockAnyResponse(expectation)` | `when(request).respond(response)` | `when(request).respond(response)` |
| 验证请求 | `verify(request, VerificationTimes.exactly(1))` | `verify(request, atLeast, atMost)` | `verify(request, VerificationTimes.exactly(1))` | `verify(request, times: VerificationTimes.exactly(1))` |
| 验证顺序 | `verify(request1, request2, ...)` | `verifySequence(request1, request2, ...)` | `verify_sequence(request1, request2, ...)` | `verify_sequence(request1, request2, ...)` |
| 检索已记录的请求 | `retrieveRecordedRequests(request)` | `retrieveRecordedRequests(request)` | `retrieve_recorded_requests(request)` | `retrieve_recorded_requests(request: request)` |
| 检索活动的期望 | `retrieveActiveExpectations(request)` | `retrieveActiveExpectations(request)` | `retrieve_active_expectations(request)` | `retrieve_active_expectations(request: request)` |
| 检索已记录的期望 | `retrieveRecordedExpectations(request)` | `retrieveRecordedExpectations(request)` | `retrieve_recorded_expectations(request)` | `retrieve_recorded_expectations(request: request)` |
| 检索日志 | `retrieveLogMessages(request)` | `retrieveLogMessages(request)` | `retrieve_log_messages(request)` | `retrieve_log_messages(request: request)` |
| 清除 | `clear(request, ClearType.LOG)` | `clear(request, 'LOG')` | `clear(request, "LOG")` | `clear(request, type: 'LOG')` |
| 重置 | `reset()` | `reset()` | `reset()` | `reset` |
| 监听更多端口 | `bind(port...)` | `bind([port, ...])` | `bind(port, ...)` | `bind(port, ...)` |

| 做什么 | Go | .NET | Rust | PHP |
| --- | --- | --- | --- | --- |
| 创建期望 | `When(request).Respond(response)` | `When(request).Respond(response)` | `when(request).respond(response)` | `when($request)->respond($response)` |
| 验证请求 | `Verify(request, ExactlyTimes(1))` | `Verify(request, VerificationTimes.ExactlyTimes(1))` | `verify(request, VerificationTimes::exactly(1))` | `verify($request, VerificationTimes::exactly(1))` |
| 验证顺序 | `VerifySequence(request1, request2, ...)` | `VerifySequence(request1, request2, ...)` | `verify_sequence(vec![request1, request2])` | `verifySequence($request1, $request2, ...)` |
| 检索已记录的请求 | `RetrieveRecordedRequests(request)` | `RetrieveRecordedRequests(request)` | `retrieve_recorded_requests(Some(&request))` | `retrieveRecordedRequests($request)` |
| 检索活动的期望 | `RetrieveActiveExpectations(request)` | `RetrieveActiveExpectations(request)` | `retrieve_active_expectations(Some(&request))` | `retrieveActiveExpectations($request)` |
| 检索已记录的期望 | `RetrieveRecordedExpectations(request)` | `RetrieveRecordedExpectations(request)` | `retrieve_recorded_expectations(Some(&request))` | `retrieveRecordedExpectations($request)` |
| 检索日志 | `RetrieveLogMessages(request)` | `RetrieveLogMessages(request)` | `retrieve_log_messages(Some(&request))` | `retrieveLogMessages($request)` |
| 清除 | `Clear(request, mockserver.ClearLog)` | `Clear(request, "LOG")` | `clear(Some(&request), Some(ClearType::Log))` | `clear($request, 'LOG')` |
| 重置 | `Reset()` | `Reset()` | `reset()` | `reset()` |
| 监听更多端口 | `Bind(port, ...)` | `Bind(port, ...)` | `bind(&[port])` | `bind($port, ...)` |

这些调用背后的 REST API 请求，以场景中的商品 42 为例：

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s http://localhost:1080/inventory/42
-->

```bash status=202
# 验证顺序：请求了商品 42，在它之前或之后不要求任何其他请求
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [ { "method": "GET", "path": "/inventory/42" } ]
}'
```

```bash
# 检索已记录的请求、活动的期望、已记录的期望和日志
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{ "path": "/inventory/42" }'
```

`retrieve` 还接受 `format=JAVA`，它把期望作为 Java 客户端代码返回；以及 `type=REQUEST_RESPONSES`，返回请求及服务器给出的响应。

```bash
# 清除商品 42 的日志并保留它的期望（type=EXPECTATIONS 保留日志，type=ALL 两者都清除）
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=LOG" -d '{ "path": "/inventory/42" }'

# 再多监听一个端口，一个空闲端口；回答中会给出它
curl -s -X PUT http://localhost:1080/mockserver/bind -d '{ "ports": [0] }'

# 删除所有期望和所有已记录的内容
curl -i -X PUT http://localhost:1080/mockserver/reset
```

[验证](../../../guide/verification.md)、[清除与重置](clearing-and-resetting.md)和 [API 参考](api.md)完整介绍了每个请求。服务器还通过 `GET /mockserver/openapi.yaml` 以 OpenAPI 3 提供它的 API 描述：

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml | sed -n 1,3p
```
