# 升级

<!-- languages:begin -->
[English](../../../guide/upgrading.md) · [Русский](../../ru/guide/upgrading.md) · **中文** · [Español](../../es/guide/upgrading.md)
<!-- languages:end -->
<!-- translation of docs/guide/upgrading.md: bdd32db03c1a -->

本页带你把 mock-server 的部署从当前运行的版本升级到更新的版本。每个版本一节，最新的在前，说明该版本对你有什么要求；
对每次升级都相同的步骤放在最前面。把项目从 Java 服务器切换到本服务器见[从 MockServer 迁移](migrating.md)。

```mermaid
flowchart TD
    accTitle: 跨多个版本升级
    A[确定你运行的版本] --> B[按从旧到新的顺序阅读每个更新版本的章节]
    B --> C[完成每一项 Action required 变更]
    C --> D[一步把镜像或二进制文件替换为最新版本]
    D --> E{最初的请求和健康检查正常吗？}
    E -->|是| F[完成]
    E -->|否| G[换回之前的版本]
```

## 如何阅读各节

按从旧到新的顺序，应用每个比你的版本更新的版本所对应的章节：从 9.2.0 升级到之后的某个版本，需要读中间每个版本的章节，
再读你要安装的那个版本的章节。只安装最新版本：任何版本都不要求先安装更早的版本。每节有三个列表：

- **Action required**（需要操作）：需要在升级之前或升级时做出的变更；
- **Deprecated**（已弃用）：目前仍可用、但会在以后的版本中停止工作的内容；
- **Removed**（已移除）：不再可用的内容。

某个列表没有内容时，会明确说明。版本的其他所有变更见[更新日志](https://github.com/oxidestack/mock-server/blob/main/CHANGELOG.md)。
只有正式版本才有章节：候选版本（`-rc.N`）在其 GitHub 发布页中说明，它带来的变更出现在发布它的那个版本的章节下。本站顶部的版本选择器会切换到你所运行版本的文档。

## 如何升级

服务器把期望和已记录的请求保存在内存中，除非你配置了持久化或录制，否则不会写任何文件。因此升级只需替换容器或二进制文件，
别无其他，回滚则是用原来的版本重复同一步。无需同时升级 JVM。启动时没有重新加载的期望（来自初始化文件或来自你的测试）
在重启后会丢失；初始化文件的读取方式与 9.2.0 相同。

1. 把每个比你的版本更新的章节中的 **Action required** 变更应用到你的配置、环境变量、chart 取值和测试中。
2. 替换服务器：
   - **`docker run` 或 Docker Compose**：修改镜像标签 `quay.io/oxidestack/mock-server:<version>`，然后重新启动
     （`docker compose up -d`）。
   - **Helm**：把 release 升级到新版本的 chart，它会安装同一版本的镜像：
     `helm upgrade mock-server oci://quay.io/oxidestack/charts/mock-server --version <version>`，并带上你的取值文件
     （[Helm 与 Kubernetes](kubernetes.md)）。
   - **Testcontainers**：修改你的测试传给模块的镜像名称中的标签（[Testcontainers](testcontainers.md)）。
   - **二进制文件**：下载新版本的压缩包并验证（[安装](installation.md)），然后替换可执行文件；对于 Java launcher，
     让 `mockServer.binary` 或 `MOCK_SERVER_BINARY` 指向它。
3. 观察最初几分钟：健康检查、最初几个请求的状态码，以及（如果你在抓取）`/mockserver/metrics` 上的指标。要回滚，用之前的版本重复第 2 步。

在新版本为其他人提供服务之前，先用它运行你的测试套件。

## 升级到 9.4.1

### Action required

- **`initializationJsonPath` 和 `initializationOpenAPIPath` 现在仅在启动时设置。** 为其中任何一个提供其他值的 `PUT /mockserver/configuration` 会被接受，但不会改变它：服务器会记录一条警告，`GET /mockserver/configuration` 仍返回启动时的值。请在服务器启动时通过属性或环境变量设置这两项。如果测试或脚本曾在服务器运行时把它们指向其他文件，请改用 `PUT /mockserver/expectation` 加载这些期望；OpenAPI 规范则用 `PUT /mockserver/openapi`。

### Deprecated

Nothing.

### Removed

Nothing.

## 升级到 9.4.0

### Action required

- **`customJsonUnitMatchersClass` 现在仅在启动时设置。** 提供其他值的 `PUT /mockserver/configuration` 会被忽略并给出警告，`GET /mockserver/configuration` 返回当前生效的值。请在服务器启动时通过属性或环境变量设置。服务器不加载 Java 类，因此该设置仍然没有任何作用。

### Deprecated

Nothing.

### Removed

Nothing.

## 升级到 9.3.0

### Action required

- **看起来像 API 调用的被代理请求。** 代理客户端经服务器发往其他主机的请求，无论是绝对形式（`PUT http://upstream/mockserver/clear`）
  还是在 `CONNECT` 或 SOCKS 隧道内（`PUT /clear`），都会与期望匹配并被转发，即使其路径是服务器自身 API 的路由；以前这类请求
  由控制平面处理。原来以其他主机名经代理管理服务器的客户端，现在必须直接访问服务器：用它自己的地址、它监听的端口或回环地址。
  另一台服务器作为代理转发的请求（`x-forwarded-by: MockServer_…`）不再被任何控制平面处理：发往控制平面路径时得到 `404`。
  `x-forwarded-by` 头不再出现在已记录的期望中
  （[调试被代理的流量](debugging-proxied-traffic.md#看起来像服务器自身-api-的调用)）。

- **代理凭据覆盖所有代理协议。** 设置了 `proxyAuthenticationUsername` 和 `proxyAuthenticationPassword` 时，SOCKS5
  客户端必须用该用户名和密码认证，SOCKS4 客户端会被拒绝（SOCKS4 没有密码），HTTP/3 `CONNECT-UDP` 需要
  `Proxy-Authorization` 头。请为客户端配置凭据；若要开放代理，则不要设置凭据。
- **现在只在启动时读取的设置。** `velocityDisallowClassLoading`、`javascriptAllowedClasses`、
  `javascriptDisallowedClasses` 以及 AsyncAPI Kafka 和 MQTT 的 TLS 存储（`asyncKafkaSsl*`、`asyncMqttSsl*`）只在启动时读取。
  `PUT /mockserver/configuration` 中提供的其他值会被忽略并给出警告，指定密钥库或信任库的 AsyncAPI 请求会被拒绝。
  请在服务器启动时通过属性或环境变量设置它们。

### Deprecated

Nothing.

### Removed

- `http1PipeliningInOrder`：流水线化的 HTTP/1.1 请求现在总是按到达顺序应答。仍设置它的配置可以启动，但会给出警告。

## 升级到 9.2.0

mock-server 的第一个版本。它提供与其版本号所对应的 9.2.0 版本相同的 REST API、数据面和配置，包括 `version` 响应头，
所以 9.2.0 版本的客户端无需改动即可使用；每一个已知差异都是 [`docs/divergences.md`](../../../divergences.md) 中的一行。
从 Java 镜像迁移的部署需要做下面的变更；完整的迁移见[从 MockServer 迁移](migrating.md)。

### Action required

- **JavaScript 模板。** `JAVASCRIPT` 响应或转发模板会失败：服务器没有 JavaScript 引擎，也没有任何镜像变体提供它。
  请把这类模板改写成 Velocity 或 Mustache（[响应模板](response-templates.md)）。
- **Java 类。** 回调类（`httpResponseClassCallback`、`httpForwardClassCallback`）、`initializationClass` 和服务器扩展
  不会从 `/libs` 或 `/extensions` 中的 jar 加载：服务器会在警告中列出在那里找到的每个 jar，并忽略它。回调或初始化器是
  [回调插件](../../../callback-plugins.md)，原生或 WASM 均可，在 `MOCKSERVER_CALLBACK_PLUGINS` 中指定；升级需要它们的部署之前，请先编写好。
- **JVM 设置。** `JAVA_TOOL_OPTIONS`、`JAVA_OPTS`、`MOCKSERVER_JAVA_OPTS`、线程池数量和 `javascript*` 属性都不起作用，
  服务器会在启动时用一行 `WARN` 列出它发现的这些项。把这些变量中的任何 `-Dmockserver.<name>=<value>` 移到
  `MOCKSERVER_<NAME>` 或属性文件；`mock-server migrate` 会完成这一改写。内存受容器限制以及 `maxExpectations` 和
  `maxLogEntries` 约束，每保留一条日志记录约占用 4.6 KiB 常驻内存（[运维](operations.md)）。
- **指标。** `/mockserver/metrics` 提供标准的 `process_*` 序列和 `mock_server_native_build_info`，取代
  `jvm_gc_*`、`jvm_memory_*` 和 `jvm_threads_*` 序列；`mock_server_*` 的请求和混沌序列保持不变。请修改读取 `jvm_*`
  序列的仪表盘面板或告警。

### Deprecated

无。

### Removed

- **镜像变体。** 每个版本只发布一个镜像，面向 amd64 和 arm64；没有 `graaljs`、`snapshot`、`root`、`root-snapshot`、
  `local`、`aot` 或 `clustered` 变体。集群和 HTTP/3 都在这唯一的镜像中。
- **WAR 包。** `mockserver-war` 和 `mockserver-proxy-war` 没有对应物：把容器运行在 servlet 容器旁边（[运行服务器](running.md)）。
- **仪表盘分析。** 镜像中 `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT` 和 `MOCKSERVER_DASHBOARD_ANALYTICS_KEY` 为空，
  因此除非你把两者都设置，仪表盘不会发送任何分析数据（[仪表盘隐私](dashboard-privacy.md)）。
- **控制台日志的格式。** 控制台行是服务器自己的格式：UTC 时间戳、级别、来源和端口，然后是消息。Testcontainers 等待所读取的那一行
  `started on port: 1080` 予以保留，事件日志（`retrieve?type=LOGS`、`LOG_ENTRIES`、仪表盘）保持不变；解析其他控制台行的流水线需要新的匹配模式（[运维](operations.md)）。
