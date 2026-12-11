# 运行服务器

<!-- languages:begin -->
[English](../../../guide/running.md) · [Русский](../../ru/guide/running.md) · **中文** · [Español](../../es/guide/running.md)
<!-- languages:end -->
<!-- translation of docs/guide/running.md: 5727817d320e -->

mock-server 是一个可执行文件，在一个端口上提供所有服务，默认是 `1080`，你也可以选择别的端口：既包括它模拟或代理的请求，也包括测试用来控制它的 `/mockserver/` 下的 REST API。
本页介绍启动它的各种方式，从你笔记本上的容器，到 Java 测试自己启动的服务器，最后给出完整的命令行。

```mermaid
flowchart TD
    accTitle: 选择如何运行 mock-server
    accDescr: 有 Docker 时使用镜像、Testcontainers 或 Compose；没有 Docker 的 Java 测试套件使用 Java 启动器；其他情况使用二进制文件。
    Q1{运行测试的地方有 Docker 吗？}
    Q1 -->|有| Q2{谁来启动服务器？}
    Q2 -->|测试自己| TC[Testcontainers]
    Q2 -->|你，或 CI 任务| D[docker run、Docker Compose]
    Q2 -->|Kubernetes 集群| H[Helm chart]
    Q1 -->|没有| Q3{是 Java 测试套件吗？}
    Q3 -->|是| J[基于二进制文件的 Java 启动器]
    Q3 -->|否| B[发布版本中的二进制文件]
```

本页的示例为一个库存服务的测试启动服务器：被测代码调用 `GET /inventory/42`，得到一小段 JSON 文档。

## 用 Docker 启动

镜像里只有可执行文件，别无他物。运行它，并发布端口 `1080`：

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

当它的状态端点返回 `200`，并给出版本及所监听的端口时，服务器就绪：

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

镜像自带的健康检查询问的是同一个端点。拉取、验证签名、端口映射、内存限制和 `/config` 目录见[安装](installation.md)。

## 不用 Docker 启动

每个发布版本都在其 GitHub release 中附带适用于 Linux（amd64、arm64）和 macOS（Apple 芯片、Intel）的可执行文件，已签名，附有校验和与 SBOM。
下载并验证它的命令见[安装](installation.md)。解压后，用下面的命令启动：

```sh
./mock-server run -p 1080
```

另有两种方式得到同样的可执行文件：在仓库克隆中用 `cargo build --release` 构建
（[安装](installation.md)），或者从镜像中复制 `/mock-server`，这是一个静态 Linux 构建，
可以在任何同架构的 Linux 主机上运行
（[安装](installation.md)）。

`run` 是默认子命令，所以 `./mock-server -p 1080` 效果相同，沿用已久的标志 `./mock-server -serverPort 1080` 也是如此
（[旧式标志](#旧式标志)）。所有选项都在[从命令行运行](#从命令行运行)中。

## 在测试中启动

由测试运行自己启动和停止的服务器，不需要事先准备环境。有两种方式：在任何运行 Docker 的地方，通过 Testcontainers 使用容器；
以及对 Java 测试套件，使用 Java 启动器，它把二进制文件作为进程启动，放在 JUnit 和 Spring 测试已在使用的 Java API 之后。

无论哪种方式，整个测试套件启动一个服务器，并在测试之间重置它：重置只需几毫秒，新服务器要久得多（[快速测试](../../../guide/fast-tests.md)）。

### Testcontainers

Java、JavaScript、Python、Go、.NET、Rust、Ruby 和 PHP 都有 Testcontainers 模块。每个模块在你给出镜像名称时启动这个镜像，等待服务器就绪，并在测试结束时移除容器。
在 Java 中：

```java
MockServerContainer mockServer = new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
        .asCompatibleSubstituteFor("mockserver/mockserver"));
mockServer.start();
```

[Testcontainers](../../../guide/testcontainers.md) 介绍了模块、依赖，以及每种语言的示例。

### Java 启动器

Java 测试集成（`ClientAndServer`、JUnit 4 规则、JUnit 5 扩展、Spring 测试监听器和 Spring Boot starter）通过构件 `org.mock-server:mockserver-netty` 启动它们的服务器。
**Java 启动器**是一个带有相同类的构件，它改为把本服务器的二进制文件作为独立进程启动，
这样这些集成和你的测试都可以不加改动地运行在它之上。

请从本仓库的克隆构建它；`make java-launcher` 会把它以 `io.github.oxidestack:mockserver-netty:0.1.0` 安装到你本地的 Maven 仓库（它还不在 Maven Central 上）。
然后，在你的构建中，从所用的集成中排除 `mockserver-netty`，并换上启动器。以 JUnit 5 扩展为例：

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

其他集成是 `mockserver-junit-rule`、`mockserver-spring-test-listener` 和
`mockserver-spring-boot-starter`，使用同样的排除；自己调用 `ClientAndServer` 的代码只需用启动器取代 `mockserver-netty`。请使用普通构件：
带 shaded 的 `*-no-dependencies` 构件（`mockserver-junit-jupiter-no-dependencies` 等）内部自带一份 `ClientAndServer`，任何排除都无法移除它。

启动器按以下顺序查找二进制文件，如果都找不到，就无法启动服务器，并给出列出这三处的消息：

1. 系统属性 `mockServer.binary`，例如在 Surefire 的 `systemPropertyVariables` 中设置；
2. 环境变量 `MOCK_SERVER_BINARY`；
3. `PATH` 中的 `mock-server`。

服务器的控制台输出进入这个 JVM 的标准输出，或者追加到系统属性 `mockServer.log` 所指定的文件。测试 JVM 的每个 `mockserver.*` 系统属性都会作为配置传给它启动的每个服务器，在该服务器启动时读取。
服务器在 `stop()` 时或 JVM 退出时停止；被 `SIGKILL` 杀掉的 JVM 会让它继续运行。

进程边界带来的变化：

- **进程内服务器的内部接口不存在。** `getDnsPort()`、`registerListener`、`setLogEventListener`、
  `getScheduler` 和 `getRequestsInFlight` 会抛出 `UnsupportedOperationException`。对于 DNS 模拟，请用 `mockserver.dnsPort` 自己选择端口并使用它。
- **`Configuration` 对象会变成 `-Dmockserver.*` 属性。** 没有属性形式的字段，例如持有 Java 对象的字段，传入时会抛出异常。
- **不会向服务器加载 Java 类。** 类回调或 `initializationClass` 改为指向[回调插件](../../../callback-plugins.md)。文件的查找方式与在 JVM 中相同：启动器把测试的类路径交给服务器，
  因此 `src/test/resources` 下的规范、响应体文件或初始化器都能解析。

[`docs/divergences.md`](../../../divergences.md)（“In-JVM entry points”）列出了这些变化各自的原因。

### 客户端 API：启动与停止

`ClientAndServer` 启动一个服务器，并给出连接到它的客户端。为测试类启动一次，之后停止它：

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
        // 调用库存客户端，指向 http://localhost:1080
    }
}
```

不带端口的 `startClientAndServer()` 选择一个空闲端口，由 `mockServer.getPort()` 返回；带多个端口
（`startClientAndServer(1080, 1081)`）时，服务器监听所有这些端口。后面的示例省略了这里给出的 import。

### 通过 JUnit 4 规则运行

`MockServerRule` 在类的第一个测试之前在空闲端口上启动服务器，并在最后一个测试之后停止它。它为每个 `MockServerClient` 类型的字段赋一个客户端，`mockServerRule.getClient()` 返回同一个客户端：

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
        // 库存客户端调用 http://localhost:<mockServerRule.getPort()>
    }
}
```

它的依赖是 `org.mock-server:mockserver-junit-rule:9.2.0`，并带上面的排除。构造函数：

| 构造函数 | 服务器 |
| --- | --- |
| `MockServerRule(Object target)` | 每个测试类一个，使用空闲端口 |
| `MockServerRule(Object target, boolean perTestSuite)` | 为 `true` 时，整个 JVM 的所有类共用一个 |
| `MockServerRule(Object target, Integer... ports)` | 每个测试类一个，使用给定端口 |
| `MockServerRule(Object target, boolean perTestSuite, Integer... ports)` | 两者兼有 |

`getPort()` 给出服务器监听的端口。

### 通过 JUnit 5 测试扩展运行

`MockServerExtension` 在类的第一个测试之前启动服务器，并在最后一个测试之后停止它。它把 `MockServerClient` 或 `ClientAndServer` 注入任何请求它的构造函数、生命周期方法或测试方法：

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

`@BeforeEach` 方法或测试方法同样以参数形式获得客户端：
`void readsTheStockLevel(MockServerClient mockServer)`。

`@MockServerSettings` 设置扩展的选项，并自己注册扩展：只把它放在类上，不要和 `@ExtendWith(MockServerExtension.class)` 一起用，否则会在相同端口上启动第二个服务器。

```java
@MockServerSettings(ports = {1080}, resetBeforeEach = true)
class InventoryClientTest {
    // ...
}
```

| 设置 | 默认值 | 作用 |
| --- | --- | --- |
| `ports` | 一个空闲端口 | 服务器监听的端口 |
| `perTestSuite` | `false` | 为 `true` 时，整个 JVM 的所有类共用一个服务器 |
| `resetBeforeEach` | `false` | 为 `true` 时，在每个测试之前、任何 `@BeforeEach` 方法运行之前重置服务器（期望、记录的请求和日志）；配合 `perTestSuite` 时，在每个类的每个测试之前重置 |

开启 DNS 模拟时，通过启动器无法使用 `getDnsPort()`：设置 `mockserver.dnsEnabled=true` 和你自选的 `mockserver.dnsPort`，并使用该端口。

### 通过 Spring TestExecutionListener 运行

来自 `org.mock-server:mockserver-spring-test-listener:9.2.0` 的 `@MockServerTest`，为带有它的测试类在一个空闲端口上启动一个服务器，每个测试之后重置它，并在 JVM 退出时停止它。它为每个 `MockServerClient` 字段赋一个客户端，并让你的 Spring 配置可以使用该端口：

```java
@RunWith(SpringRunner.class)
@MockServerTest("inventory.url=http://localhost:${mockServerPort}")
@ContextConfiguration(classes = InventoryClientConfig.class)
public class InventoryClientTest {

    @Autowired
    private InventoryClient inventoryClient;   // 读取 ${inventory.url}

    @MockServerPort
    private Integer mockServerPort;

    private MockServerClient mockServerClient;

    @Test
    public void readsTheStockLevel() {
        mockServerClient
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // inventoryClient.stockOf("42") 会调用服务器
    }
}
```

- **属性。** `@MockServerTest` 的每个字符串都是一个测试属性；其中的 `${mockServerPort}` 会变成服务器端口。名为 `mockserver.*` 的属性则用来配置服务器（[配置](configuration.md)），
  例如 `"mockserver.logLevel=WARN"`。服务器是共享的，因此保留的是最先启动它的那个类的 `mockserver.*` 属性。
- **端口。** `@MockServerPort` 把它注入字段。
- **DNS。** 在 `mockserver.dnsEnabled=true` 时，`${mockServerDnsPort}` 和 `@MockServerDnsPort` 给出 DNS 端口。它们从进程内服务器读取，而启动器没有这样的服务器：请设置 `mockserver.dnsPort` 并使用该值。
- **初始化器。** `mockserver.initializationJsonPath` 从 JSON 文件加载期望。`mockserver.initializationClass` 指向回调插件的初始化器；没有插件时，服务器会警告该设置无效
  （[差异](../../../divergences.md)，“Startup with JVM-only input”）。
- **并行测试。** 这一个服务器为每个类服务，所以并行运行的类会看到彼此的期望，除非每个请求匹配器都带有对其测试唯一的值（[并行运行测试](running-tests-in-parallel.md)）。

#### 每个服务一个服务器

当被测代码调用多个服务时，`@MockServerInstance` 为每个服务启动一个服务器，各自使用自己的空闲端口，`@InjectMockServer("<name>")` 把该实例的客户端交给测试：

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
        // 执行结账，然后：
        payments.verify(request().withPath("/payments"), VerificationTimes.once());
    }
}
```

| 属性 | 作用 |
| --- | --- |
| `name` | 实例的名称：字母、数字、`-` 和 `_`；每个测试类及其父类中只能出现一次 |
| `portProperties` | 被设为实例端口的属性，覆盖 `application.properties` 和 `@TestPropertySource` |
| `baseUrlProperties` | 被设为其基础 URL（`http://localhost:<port>`）的属性 |
| `initializationJsonPath` | 只加载到该实例的期望：文件、类路径资源、形如 `src/test/resources/payments/*.json` 的 glob，或目录（其中直接包含的每个 `*.json`） |
| `properties` | 只针对该实例的 `mockserver.*` 设置 |

每个实例还会设置 `mockserver.<name>.port` 和 `mockserver.<name>.baseUrl`。每个测试之后，实例会被重置并重新加载其初始期望，因此它们对每个测试都成立，存活时间从该次重置起算。
当使用它的最后一个 Spring 上下文关闭时，实例停止：通常是在 JVM 退出时，对标有 `@DirtiesContext` 或被 Spring 缓存驱逐的上下文则更早。
声明相同名称和设置的类共享实例；不要对注入的实例调用 `stop()`，也不要在一个 JVM 中并行运行共享同一实例的类。

### Spring Boot 版本

Java 客户端及其测试集成需要 Java 17 和 `jakarta` 命名空间，因此适用于 Spring Boot 3 及更高版本（Spring Framework 6 及更高版本）。Java 启动器同样为 Java 17 构建。

| Spring Boot | Spring Framework | 命名空间 | 集成 |
| --- | --- | --- | --- |
| 3.x 及更高 | 6 及更高 | `jakarta` | 支持 |
| 2.x | 5.x | `javax` | 不是目标：运行镜像或二进制文件，并用客户端访问它 |

### 一个测试运行中的多个服务器

每个服务器都把期望和事件日志保存在有界的存储中，其默认大小随其可用内存而定，最多 15000 个期望（`maxExpectations`）和 250000 条日志（`maxLogEntries`）。启动许多服务器的测试套件可以用开发模式让它们保持较小，
即在测试 JVM 上设置 `-Dmockserver.devMode=true`，启动器会把它传给它启动的每个服务器：两个存储都只容纳 1000 条。存储满了会丢弃最旧的条目，所以一旦有超过 1000 个请求到达某个服务器，验证就可能再也找不到某个请求；
请自己设置 `mockserver.maxLogEntries` 或 `mockserver.maxExpectations` 来提高任一限制，显式设置的大小总是优先于开发模式。

## 用 Docker Compose 运行

作为 Compose 服务，服务器会与测试环境的其他服务一起启动。下面这个从挂载到 `/config` 的文件中加载库存服务的期望：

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

每个设置都是一个环境变量，即 `MOCKSERVER_` 加上以大写蛇形命名的属性名（[配置](configuration.md)）。同一个服务换上其他设置，就能覆盖常见的场景：

| 想要 | 设置 |
| --- | --- |
| 提供由 OpenAPI 规范生成的模拟 | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH: /config/inventory-api.yaml` |
| 代理到真实服务并记录经过的内容 | `MOCKSERVER_PROXY_REMOTE_HOST`、`MOCKSERVER_PROXY_REMOTE_PORT`，以及 `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS: "true"` 配合 `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH`（[录制与回放](record-and-replay.md)） |
| 代理到真实服务并按规范检查其流量 | `command: proxy --to inventory:8080 --validate-openapi /config/inventory-api.yaml`（[校验契约的代理](#校验契约的代理)） |
| 带额外延迟和错误的代理 | 带延迟转发或让一定比例请求失败的期望（[混沌测试](chaos-testing.md)） |

镜像的入口点就是可执行文件，所以服务的 `command` 就是它的命令行。端口映射、属性文件和更多 Compose 示例见[安装](installation.md)。

## 在 Kubernetes 中运行

Helm chart 把服务器作为带 Service 的 Deployment 运行：

```sh
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 mock-server oci://quay.io/oxidestack/charts/mock-server
```

[Helm 与 Kubernetes](kubernetes.md) 介绍了如何验证 chart、它的 values、持久化、TLS、集群以及如何在你的测试中访问服务器。由多个团队或流水线共享的服务器是[集中式部署](centralised-deployment.md)的主题。

## 启动时加载期望

无论怎样运行，服务器都可以在启动时就已准备好期望，并在重启之间保留之后创建的期望：

| 想要 | 命令行 | 环境变量 |
| --- | --- | --- |
| 从 JSON 文件或 glob 加载期望 | `--init <fileOrGlob>` | `MOCKSERVER_INITIALIZATION_JSON_PATH` |
| 文件变化时重新加载 | `--watch` | `MOCKSERVER_WATCH_INITIALIZATION_JSON=true` |
| 从 OpenAPI 规范创建期望 | `--openapi <fileOrUrl>` | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH` |
| 在重启之间把期望保存在文件中 | `--persist <file> --init <file>` | `MOCKSERVER_PERSIST_EXPECTATIONS=true`，且 `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH` 和 `MOCKSERVER_INITIALIZATION_JSON_PATH` 指向同一个文件 |

使用镜像时，挂载文件并指明它们：

```sh
docker run --rm -p 1080:1080 \
    -v "$(pwd)/mocks:/config" \
    -e MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json \
    quay.io/oxidestack/mock-server:9.2.1
```

运行中的服务器还可以通过 `PUT /mockserver/import` 批量接收来自其他工具的文件中的期望：浏览器网络面板保存的 HAR 文件、Postman 集合、WireMock 映射等。下面是浏览器录下了对库存服务的一次调用：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/import?format=har" --data-binary @- <<'EOF'
{"log": {"version": "1.2", "creator": {"name": "browser", "version": "1"}, "entries": [{
  "request": {"method": "GET", "url": "http://localhost:1080/inventory/42", "headers": [], "queryString": []},
  "response": {"status": 200, "headers": [{"name": "Content-Type", "value": "application/json"}],
    "content": {"mimeType": "application/json", "text": "{\"sku\": \"42\", \"inStock\": 3}"}}}]}}
EOF
```

从此，服务器就按录制的内容回答该请求：

```bash
curl -i http://localhost:1080/inventory/42
```

详情见[初始化期望](initializing-expectations.md)、[持久化期望](persisting-expectations.md)和[导入期望](importing-expectations.md)。

## 从命令行运行

```text
mock-server [subcommand] [options]
```

### 子命令

| 子命令 | 作用 | 示例 |
| --- | --- | --- |
| `run` | 启动用于模拟和代理的服务器；默认子命令，所以单独的选项就是一个 `run` | `mock-server run -p 1080` |
| `ui` | 启动服务器，并在浏览器中打开[仪表盘](dashboard.md) | `mock-server ui -p 1080` |
| `proxy` | 把服务器作为转发代理启动，是更简短的 `run --proxy-to` | `mock-server proxy --to inventory.example.com:8080 -p 1080` |
| `openapi` | 启动服务器，并使用由 OpenAPI 规范生成的期望 | `mock-server openapi ./inventory-api.yaml -p 1080` |
| `import` | 把 JSON 文件中的期望加载到已在运行的服务器 | `mock-server import ./inventory.json -p 1080` |
| `lint` | 检查期望文件中按所写内容无法匹配的期望；不需要服务器 | `mock-server lint ./inventory.json` |
| `demo` | 用示例期望启动服务器，并打印可以尝试的内容 | `mock-server demo -p 1080` |
| `version` | 打印版本并退出 | `mock-server version` |
| `help` | 打印命令或某个子命令的用法 | `mock-server help run` |

### run 的选项

| 选项 | 作用 | 属性 |
| --- | --- | --- |
| `-p`、`--port <ports>` | 端口，或逗号分隔的端口列表（`1080,1081`）；每个端口都提供 HTTP、HTTPS 以及所有代理协议 | `serverPort` |
| `--proxy-to <target>` | 把没有期望匹配的请求转发到 `host:port`、`https://host[:port]`（默认 443）或 `http://host[:port]`（默认 80）；既没有端口也没有协议的主机会被拒绝 | `proxyRemoteHost`、`proxyRemotePort` |
| `--init <fileOrGlob>` | 启动时从 JSON 文件或 glob 创建期望 | `initializationJsonPath` |
| `--openapi <fileOrUrl>` | 启动时从 OpenAPI 规范创建期望 | `initializationOpenAPIPath` |
| `--watch` | 当 `--init` 或 `--openapi` 的文件变化时重新加载，每 5 秒检查一次（`watchInitializationJsonPollPeriodMillis`） | `watchInitializationJson` |
| `--persist <file>` | 期望变化时把它们写入文件；把同一个文件交给 `--init`，即可在下次启动时加载它 | `persistExpectations`、`persistedExpectationsPath` |
| `-l`、`--log-level <level>` | `TRACE`、`DEBUG`、`INFO`（默认）、`WARN`、`ERROR` 或 `OFF`；`FINEST`、`FINE`、`WARNING` 和 `SEVERE` 也被接受 | `logLevel` |
| `--dev` | 开发模式：除非显式设置，最多 1000 个期望和 1000 条日志（[一个测试运行中的多个服务器](#一个测试运行中的多个服务器)） | `devMode` |
| `--validate-openapi <spec>` | 按 OpenAPI 规范检查每个被转发或代理的请求及其响应：可以是文件、URL，或文档本身 | `validateProxyOpenAPISpec` |
| `--validate-enforce` | 与 `--validate-openapi` 一起使用时，以 `400` 拒绝违反规范的请求，并把违反规范的响应替换为 `502` | `validateProxyEnforce` |
| `--proxy-setup` | 把服务器设置成带有自己证书颁发机构的 TLS 拦截代理，并打印客户端所需的设置（[配置被测系统](configuring-sut.md)） | `proxySetup` |
| `--print-config` | 打印生效的配置并退出（[见下](#查看生效的配置)） | |
| `-D<key>=<value>` | 设置任意属性，`-Dmockserver.logLevel=WARN`；可重复 | 任意 |
| `--extensions <classes>` | 指定 Java 扩展类，本服务器无法加载它们：指定任何一个都会使启动失败（[扩展](../../../guide/extensions.md)） | `extensions` |
| `-h`、`--help` | 打印用法 | |

每个属性都是 `mockserver.<name>`，也可以通过环境变量 `MOCKSERVER_<NAME>` 设置（[配置](configuration.md)）。

### 其他子命令的选项

| 子命令 | 参数和选项 |
| --- | --- |
| `proxy` | `--to <target>`（必需，同上面的 `--proxy-to`）、`-p`、`-l`、`--validate-openapi`、`--validate-enforce` |
| `openapi` | `<fileOrUrl>`（必需）、`-p`、`-l` |
| `import` | `<file>`（必需）：一个期望或一个数组，与 `--persist` 和仪表盘导出所写的格式相同；`-p <port>`（必需）以及运行中服务器的 `-H`、`--host <host>`（默认 `localhost`） |
| `lint` | `<file>...`（一个或多个，按给定顺序一起检查）；`--json` 以 JSON 输出报告；`--strict` 在出现警告时以 `1` 退出 |
| `demo` | `-p`（默认 `1080`）、`-l`、`-D<key>=<value>` |

`import` 会创建每个期望，或更新具有相同 `id` 的期望，并在文件缺失或无效、或无法连接服务器时以非零状态退出。

`lint` 不启动服务器，也不修改文件。它给出每条发现，附上文件和期望在其中的位置（从 0 开始计数）：

```text
inventory.json [1] any method inventory/7
  WARNING PATH_MISSING_LEADING_SLASH: never matches: request paths always start with /, so use "/inventory/7"
checked 2 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

只发现警告时它以 `0` 退出，使用 `--strict` 时遇到警告以 `1` 退出，文件无法读取或包含无效期望时也以 `1` 退出。每条规则见[排查匹配问题](../../../guide/troubleshooting-matching.md)。

`demo` 回答 `GET /hello` 和 `GET /users/{id}`，并打印仪表盘的地址和可以尝试的 `curl` 命令。

### 示例

```sh
# 来自文件的库存模拟，文件变化时重新加载
mock-server run -p 1080 --init ./inventory.json --watch

# 两个端口
mock-server run -p 1080,1081

# 来自规范的模拟，之后创建的期望在重启之间保留
mock-server run -p 1080 --openapi ./inventory-api.yaml --persist ./expectations.json

# 没有期望匹配的请求转到真实服务
mock-server run -p 1080 --proxy-to https://inventory.example.com

# 在 CI 中检查这些文件，出现任何警告即失败
mock-server lint --strict ./inventory.json ./orders.json
```

### 校验契约的代理

使用 `--validate-openapi` 时，代理按服务的规范检查客户端与真实服务之间的流量。先不加 `--validate-enforce` 启动：一切原样通过，每个违规都被记录为
`OPENAPI_REQUEST_VALIDATION_FAILED` 或 `OPENAPI_RESPONSE_VALIDATION_FAILED` 事件，附上方法、路径、违规内容以及它在 schema 中的位置。这些事件出现在日志和仪表盘中：

```sh
mock-server proxy --to https://inventory.example.com -p 1080 \
    --validate-openapi ./inventory-api.yaml
```

日志干净之后，再加上 `--validate-enforce` 来阻止违规：违反规范的请求得到 `400`，违反规范的响应被替换为 `502`。流式响应（分块，或 server-sent events）只会被报告，
因为它的响应头在响应体完成之前就已发给客户端了。

### 查看生效的配置

`--print-config` 把每个属性打印为 `name = value   [source]`，来源是系统属性（`-D`）、属性文件、环境变量或默认值；选项 `-p` 和 `-l` 不在报告中。被改动的属性会显示它所替换的默认值，
机密打印为 `***REDACTED***`，每个不是已知属性的 `mockserver.*` 或 `MOCKSERVER_*` 键都会被列出，并附上它最可能指的属性。运行中的服务器以 JSON 给出同样的报告；加上 `nonDefault=true` 则只给出不是默认值的属性：

```bash
curl -s "http://localhost:1080/mockserver/config?nonDefault=true"
```

### 设置来自哪里

同一个设置在多处给出时，以下最靠前的一个生效：

1. 命令行（`-p 1080`）；
2. 系统属性（`-Dmockserver.serverPort=1080`）；
3. 环境变量，长形式 `MOCKSERVER_SERVER_PORT` 优先于短形式 `SERVER_PORT`；
4. 属性文件 `mockserver.properties`。

[配置](configuration.md)给出每个属性的名称，以及命令行所拥有的四个属性（`serverPort`、`proxyRemoteHost`、`proxyRemotePort`、`logLevel`）如何解析。

### 旧式标志

四个单横线标志依然照旧工作，所以现有脚本和容器命令无需改动即可运行：

| 标志 | 等同于 |
| --- | --- |
| `-serverPort <ports>` | `run -p <ports>` |
| `-proxyRemoteHost <host>` | `run --proxy-to` 的主机 |
| `-proxyRemotePort <port>` | `run --proxy-to` 的端口 |
| `-logLevel <level>` | `run -l <level>` |

```sh
mock-server -serverPort 1080 -proxyRemoteHost inventory.example.com -proxyRemotePort 8080 -logLevel WARN
```

### 控制台

服务器把自己的日志行写到控制台，每行带有 UTC 时间戳、级别、来源和端口，例如 `INFO mock_server::server: port=1080 started on port: 1080`；`RUST_LOG` 按来源过滤它们。
事件日志（`PUT /mockserver/retrieve?type=LOGS` 和仪表盘所显示的）是另一份记录，记载每个请求做了什么（[运维](operations.md)、[调试](debugging.md)）。

## 不启动本服务器的启动器

一些替你启动模拟服务器的软件包启动的是 Java 服务器，而不是本服务器。这里为每一种都给出了替代方案：

### Homebrew 和 npx

`brew install mockserver` 和 `npx -p mockserver-node mockserver run` 会安装并启动 Java 服务器。本服务器没有发布 Homebrew formula 或 npm 包：请下载二进制文件
（[不用 Docker 启动](#不用-docker-启动)）或运行镜像。

### Maven 插件

`mockserver-maven-plugin` 在 Maven 的 JVM 内启动 Java 服务器，或者 fork 一个，而插件自己的依赖无法换成 Java 启动器。需要围绕 `integration-test` 阶段的服务器时，请在测试本身中使用 Testcontainers 或 Java 启动器，
或者让构建启动二进制文件（`mock-server run -p 1080`）。插件的 `initializationJson` 就是服务器的 `--init`；它的 `initializationClass` 是一个 Java 类，可以用测试创建的期望，或者 JSON 初始化器来替代
（[初始化期望](initializing-expectations.md)）。

### NPM 模块和 Grunt 插件

`mockserver-node` 及其 Grunt 任务会下载并启动 Java 服务器。在 Node.js 中，请启动镜像（用 Testcontainers 的 Node 模块，[Testcontainers](../../../guide/testcontainers.md)）或者把二进制文件作为子进程启动，
并用 Node 客户端 `mockserver-client` 去访问它。

### Web 归档（WAR）

`mockserver-war` 和 `mockserver-proxy-war` 把 Java 服务器部署到 servlet 容器中。本服务器不是 WAR：请在 servlet 容器旁边运行镜像或二进制文件，如果两者必须共用一个主机名，就放在你自己的反向代理之后。

### 通过客户端库运行（二进制包）

Node、Python、Ruby、Go、.NET 和 Rust 客户端可以下载并启动打包的 Java 服务器（它们的 `ensureBinary`、`start`、`BinaryLauncher` 和 `launcher::start` 辅助函数，
由 `MOCKSERVER_BINARY_BASE_URL`、`MOCKSERVER_BINARY_CACHE` 和 `MOCKSERVER_SKIP_BINARY_DOWNLOAD` 控制）。本服务器没有这样的包：请自己启动镜像或二进制文件，
并把这些库只当作客户端使用（[客户端](clients.md)）。

### 进程内运行，不带 HTTP 服务器

Java 服务器也可以在测试 JVM 内部完全不占端口地运行，请求以方法调用的形式传入（例如用于 AWS Lambda 处理程序）。本服务器始终是一个带端口的进程：请使用 Java 启动器的 `ClientAndServer`，并通过回环接口发送请求。
