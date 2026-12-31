# 配置

<!-- languages:begin -->
[English](../../../../../guide/configuration.md) · [Русский](../../../../ru/guide/configuration.md) · **中文** · [Español](../../../../es/guide/configuration.md)
<!-- languages:end -->
<!-- translation of docs/guide/configuration.md: 018f46da5964 -->

服务器的每项设置都是一个属性，例如 `mockserver.maxExpectations`，可以通过命令行、环境变量、属性文件设置，也可以在服务器运行时通过
REST API 设置。本页先说明如何设置一个属性、如何查看服务器正在使用的值，然后列出每个属性的类型、默认值、系统属性、属性文件键和环境变量。

## 设置属性

属性 `mockserver.fooBar` 有四种形式，任意一种都可以设置它：

| 位置 | 形式 | 示例 |
| --- | --- | --- |
| 命令行 | `-Dmockserver.fooBar=value` | `mock-server run -p 1080 -Dmockserver.maxExpectations=2000` |
| 环境变量 | `MOCKSERVER_FOO_BAR=value` | `MOCKSERVER_MAX_EXPECTATIONS=2000 mock-server run -p 1080` |
| 属性文件 | `mockserver.fooBar=value` | `mockserver.properties` 中的一行 `mockserver.maxExpectations=2000` |
| JSON 文件、REST API | `"fooBar": value` | `{"maxExpectations": 2000}` |

环境变量名是属性名的大写下划线形式，前面加 `MOCKSERVER_`。少数名称是例外，下面每个属性的条目都给出了它的变量名。

### 在命令行中

`-D` 选项放在命令之后；它们是服务器的系统属性：

```bash nocheck
mock-server run -p 1080 -Dmockserver.logLevel=DEBUG -Dmockserver.metricsEnabled=true
```

在容器中，设置环境变量：

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_LOG_LEVEL=DEBUG -e MOCKSERVER_METRICS_ENABLED=true \
  quay.io/oxidestack/mock-server:9.4.1
```

### 在属性文件中

如果工作目录中有 `mockserver.properties`，服务器会读取它；镜像在 `/config/mockserver.properties` 中查找，该目录归镜像的用户所有。
你指定的文件如果无法读取，会在启动时报告。

- **类型** 字符串（路径），**默认值** `mockserver.properties`
- **系统属性和属性文件键：** `mockserver.propertyFile`
- **环境变量：** `MOCKSERVER_PROPERTY_FILE`

```properties
# mockserver.properties for the inventory service mock
mockserver.maxExpectations=2000
mockserver.metricsEnabled=true
mockserver.initializationJsonPath=/config/inventory.json
```

属性文件从不设置 `logLevel`；请使用其他形式，或使用 JSON 文件。

### 在 JSON 文件中

名称以 `.json` 结尾的 `propertyFile` 会被当作 JSON 对象读取，其中的属性名不带 `mockserver.`；列表可以写成数组：

```json
{
  "logLevel": "INFO",
  "maxExpectations": 2000,
  "sslSubjectAlternativeNameDomains": ["localhost", "inventory.test"],
  "enableCORSForAllResponses": true
}
```

```bash nocheck
mock-server run -p 1080 -Dmockserver.propertyFile=/config/mockserver.json
```

`GET /mockserver/configuration` 以这种形式返回每个属性，因此把它的输出保存为文件，就得到一份可用来启动另一台服务器的配置，只是缺少其中的凭据
（[见下文](#读回配置时的凭据)）。

### 在服务器运行时

`PUT /mockserver/configuration` 接受同样的 JSON，并立即修改正在运行的服务器，无论它是如何启动的。它以 `200` 返回当前完整的配置：

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevel": "DEBUG", "maxLoggedMatchFailures": 10}'
```

- 一个请求要么整体生效，要么完全不生效：认证和 TLS 设置会一起切换，含有无效值的请求会得到 `400`，且不会改变任何内容。

  ```bash status=400
  curl -s -X PUT http://localhost:1080/mockserver/configuration -d '{"maxLogEntries": -5}'
  ```

  ```text
  maxLogEntries must be between 0 and 1000000, got: -5
  ```

- 有些属性只在启动时读取，例如 [`ringBufferSize`](#日志事件环形缓冲区大小)；`PUT` 不会改变它们，并会记录一条警告说明这一点。
  决定服务器把文件写到哪里、信任什么、谁可以使用它的属性，出于安全考虑在启动时就固定了，它们的条目会注明这一点。
- 修改只作用于服务器本身，不会改动它启动时使用的文件或环境；重启会重新读取这些来源。

## 查看服务器使用的值

`--print-config` 打印每个属性、它的值以及值的来源（`default`、`system-property`、`property-file`、`environment-variable`），
被你改动过的属性还会显示被替换的默认值：

```bash nocheck
MOCKSERVER_MAX_EXPECTATIONS=2000 mock-server --print-config | grep maxExpectations
```

```text
  mockserver.maxExpectations = 2000   [environment-variable]   (default: 15000)
  mockserver.maxExpectationsSizeInBytes = 0   [default]
```

在运行中的服务器上，`GET /mockserver/config` 以 JSON 返回同样的内容，被改动过的属性带有 `default` 字段，`?nonDefault=true`
则只保留你改动过的属性：

```bash
curl -s 'http://localhost:1080/mockserver/config?nonDefault=true'
```

MCP 工具 [`diagnose_config`](mcp-tools.md#diagnose_config) 和仪表板的 **Server Info** 标签页显示的内容相同。
由内存或其他属性推算出的默认值，显示的是此刻推算出的值。凭据始终显示为 `***REDACTED***`，它们的默认值也一样。

**拼错的名称会被报告，而不会被应用。** 不属于任何已知属性的 `mockserver.*` 系统属性或文件键，或者 `MOCKSERVER_*` 变量，
会被忽略，服务器在启动时发出警告，并以你所用的形式指出你可能想写的属性：

```text
WARN mock_server::server: unrecognised MockServer configuration environment variable [MOCKSERVER_METRICS_ENABLE] - it is not a known configuration property and will be ignored (did you mean MOCKSERVER_METRICS_ENABLED?)
```

`--print-config` 的末尾也有同样的提示：

```text
Unrecognised configuration, ignored (names only):
  MOCKSERVER_METRICS_ENABLE   [environment variable]   did you mean MOCKSERVER_METRICS_ENABLED?
```

与某个属性仅在大小写或分隔符上不同的名称（`mockserver.max_expectations`、`MOCKSERVER_MAXEXPECTATIONS`）也会被匹配。
无法识别的名称出现在 `--print-config` 的末尾、`GET /mockserver/config` 中（来源为 `unrecognised`）、`diagnose_config` 的
`unrecognised` 下，以及 Server Info 的 **Unrecognised (ignored)** 下；只显示名称，从不显示值，因此输错的凭据不会泄露。
只作为系统属性读取的属性，例如 [`jsonSchemaAllowRemoteRefs`](#json-schema-远程-ref-解析)，写在文件或环境中时，
也以同样方式报告，并附上它的 `-D` 形式。

## 起步配置

三份可以复制并调整的配置。

**在笔记本电脑上：** 小巧、日志详尽、对浏览器测试开放。

```properties
mockserver.devMode=true
mockserver.logLevel=DEBUG
mockserver.enableCORSForAPI=true
mockserver.enableCORSForAllResponses=true
```

**在 CI 中**，一个 runner 上有多台服务器：内存有界、期望来自文件、日志安静。

```properties
mockserver.logLevel=WARN
mockserver.maxExpectations=1024
mockserver.maxLogEntries=4096
mockserver.initializationJsonPath=/ci/inventory.json
```

**团队共享：** 更大的上限、指标、不启用 CORS，并使用你自己的证书配置 TLS
（[TLS 配置](#tls-配置)）。

```properties
mockserver.logLevel=INFO
mockserver.maxExpectations=16384
mockserver.maxLogEntries=65536
mockserver.metricsEnabled=true
mockserver.enableCORSForAPI=false
mockserver.enableCORSForAllResponses=false
```

读者最常修改的设置：

| 属性 | 默认值 | 改为 |
| --- | --- | --- |
| [`logLevel`](#日志级别) | `INFO` | 请求匹配不上时用 `DEBUG`；CI 中用 `WARN` |
| [`devMode`](#开发模式) | `false` | 笔记本电脑上用 `true`：1,000 个期望和日志条目 |
| [`maxLogEntries`](#内存中保存的最大日志条目数) | 基于内存，最多 250,000 | 请求速率高或请求体大时调小 |
| [`maxEventLogSizeInBytes`](#事件日志的最大字节数) | 基于内存 | 调大以保留更多历史，`0` 表示只按条数限制 |
| [`maxExpectations`](#内存中保存的最大期望数) | 基于内存，最多 15,000 | 小型主机上调小 |
| [`maxSocketTimeout`](#最大套接字超时毫秒) | `20000` | 上游较慢时调大（超过 90 秒时同时调大 `maxFutureTimeout`） |
| [`initializationJsonPath`](#期望初始化-json-文件路径) | 无 | 启动时加载的期望 |
| [`metricsEnabled`](#启用指标) | `false` | 需要 Prometheus 指标时设为 `true` |
| [`enableCORSForAllResponses`](#为所有响应启用-cors) | `false` | 浏览器从其他源调用 mock 时设为 `true` |
| [`proxyRemoteHost`](#代理远程主机)、[`proxyRemotePort`](#代理远程端口) | 无 | 把没有任何期望匹配的请求转发到真实服务 |

## 值是如何读取的

```mermaid
flowchart TD
    accTitle: 服务器从哪里取得属性的值，第一个匹配的来源生效
    P["PUT /mockserver/configuration"] --> S["-Dmockserver.name 系统属性"]
    S --> F["属性文件键"]
    F --> E["MOCKSERVER_NAME 环境变量"]
    E --> D["内置默认值"]
```

属性取下列来源中第一个设置了它的值；空白值视为未设置：

1. 服务器运行时的 `PUT /mockserver/configuration`；
2. 系统属性：命令行上的 `-Dmockserver.<name>`，或在 Java 代码中设置的值，[Java 启动器](../../../java-launcher.md)会把它作为系统属性传递；
3. 属性文件；
4. 环境变量；
5. 默认值。

`serverPort`、`proxyRemoteHost`、`proxyRemotePort` 和 `logLevel` 由启动器先行读取，顺序是：命令行选项（`-p`、`--proxy-to`、`-l`）、
系统属性、`MOCKSERVER_<NAME>`、简短变量（`SERVER_PORT`、`PROXY_REMOTE_HOST`、`PROXY_REMOTE_PORT`、`LOG_LEVEL`），最后是属性文件。
镜像设置 `SERVER_PORT=1080`，文件中的 `mockserver.serverPort` 会覆盖它。

文件和环境变量只在启动时读取一次。大多数属性在每个请求时重新读取，所以 `PUT` 立即生效；少数属性，例如 `nioEventLoopThreadCount`，只在启动时读取。

### 读回配置时的凭据

保存机密的属性（密码、令牌、API 密钥、私钥、云密钥和连接字符串：`proxyAuthenticationPassword`、`dataPlaneBearerAuthenticationToken`、
`clusterFanInPeerAuthToken`、`llmApiKey`、`blobStoreSecretAccessKey` 等）只能写入，不能读出：`GET /mockserver/configuration`
会省略它们，或把它们遮蔽。把 `GET` 的输出用 `PUT` 发回去，凭据保持原样；由它保存下来的配置在另一台服务器上需要重新提供凭据。

有五个属性读回时被遮蔽，因此它们值的其余部分仍可读取和编辑：

- **整个值就是机密：** `llmApiKey`、`prometheusRemoteWriteBearerToken` 和 `prometheusRemoteWriteBasicAuthPassword` 读回时为
  `***REDACTED***`。把它发回去不会改变任何内容。要修改其中一个，就发送新的机密来替换它；空字符串表示清除。仍然含有遮蔽标记的值
  （`sk-***REDACTED***`）会被忽略，并记录一条警告。
- **机密是值的一部分：** [`prometheusRemoteWriteHeaders`](#prometheus-remote-write推送指标) 遮蔽每个凭据请求头，
  [`llmBackendsConfig`](#运行时-llm-后端可选) 遮蔽每个凭据字段（`apiKey`、`token`、`secret`、`password` 等），其余部分仍然可读。
  把值连同遮蔽标记原样发回，再编辑其余部分（重命名请求头、添加一个、把 `X-Scope-OrgID` 从 `tenant-a` 改为 `tenant-b`）：服务器会把每个机密放回去。
  要轮换某个机密，就用新机密替换整个遮蔽标记。绝不要为了绕过遮蔽而把真实机密粘贴回去。带有附加文本的遮蔽标记
  （`Api-Key=***REDACTED***-new`、`Authorization=Bearer ***REDACTED***`）、被重命名而无法找到其值的请求头（只改大小写是可以的，
  除非两个名称随后仅大小写不同），或本身含有遮蔽标记的真实值，都会使服务器不应用该值的任何部分、保留已有的值，并记录一条警告。

`GET /mockserver/config`、`--print-config` 和 Server Info 标签页遮蔽每一个凭据，包括 `GET /mockserver/configuration` 省略的那些：
从它们复制遮蔽标记到 `PUT` 中不会被存储。服务器保留已有的凭据，记录一条指明该属性的警告，并应用请求的其余部分。
请把这类属性设置为真实值，或设置为空值以删除它。

### 将要改变的默认值

计划在未来的主版本中让四项默认值变得更安全：
[`forwardProxyBlockPrivateNetworks`](#阻止转发到私有网络ssrf-防护) 改为 `true`，
[`localBoundIP`](#接受套接字连接的本地绑定-ip) 改为 `127.0.0.1`，
[`attemptToProxyIfNoMatchingExpectation`](#没有匹配期望时尝试代理请求) 改为 `false`，
以及上限
[`maxInitialLineLength`](#http-请求起始行的最大长度)、
[`maxHeaderSize`](#http-请求头的最大大小)
和 [`maxChunkSize`](#http-请求块的最大大小) 分别改为 `8192`、`16384` 和 `16384`。其中某项未设置时，
第一台启动的服务器会记录一条警告，说明将要发生的变化；把它设置为你想要的值（开关类属性任一值皆可），警告就会消失。

## 来自 Java 代码

Java 客户端的 `ConfigurationProperties`（静态 setter，对整个 JVM 全局生效，存储为系统属性）和 `Configuration`（每台服务器一个对象，
传给 `ClientAndServer` 和 `MockServerClient`，它没有设置的内容回退到 `ConfigurationProperties`）都可以使用。借助
[Java 启动器](../../../java-launcher.md)，`ClientAndServer` 以及 JUnit 和 Spring 集成会把本服务器作为进程启动：它此刻得到 JVM 的 `mockserver.*`
系统属性，以及 `Configuration` 的值（作为 `-Dmockserver.*` 选项）。没有属性形式、或持有 Java 对象（监听器、`Delay`）的 `Configuration`
值，在传递时会抛出异常。使用 `@MockServerTest` 时，注解中的 `mockserver.` 属性进入该服务器的 `Configuration`，而不是 JVM，
因此并行测试不会共享它们。

```java
ClientAndServer mockServer = ClientAndServer.startClientAndServer(
    Configuration.configuration().maxExpectations(2000).metricsEnabled(true), 1080);
```

Maven 插件、Spring Boot starter 以及 Java 服务器 jar 的 `java -jar` 都不是本服务器的启动器：请使用镜像或二进制文件（[运行服务器](running.md)）。

## 命令行

| 命令 | 作用 |
| --- | --- |
| `run`（默认） | 启动服务器：`-p, --port`、`-l, --log-level`、`--init`、`--openapi`、`--persist`、`--proxy-to`、`--validate-openapi`、`--validate-enforce`、`--watch`、`--dev`、`--proxy-setup`、`--extensions`、`-D<key>=<value>` |
| `ui` | 启动服务器并在浏览器中打开仪表板 |
| `proxy --to <host[:port]>` | 作为转发代理启动 |
| `openapi <spec>` | 以来自 OpenAPI 规范的期望启动 |
| `import <file> -p <port>` | 把 JSON 文件中的期望加载到运行中的服务器（`-H` 指定其主机） |
| `lint <file>...` | 查找永远无法匹配的期望；`--json`、`--strict`；不需要服务器 |
| `demo` | 带着几个示例期望启动 |
| `version`、`help` | |
| `healthcheck` | 镜像的健康检查 |
| `migrate` | 找出仓库中依赖 JVM 打包服务器的内容，并应用机械性的改写 |

`mock-server --print-config` 打印[正在使用的配置](#查看服务器使用的值)。标志 `-serverPort`、`-proxyRemotePort`、
`-proxyRemoteHost` 和 `-logLevel` 也被接受。

## Rust 原生的设置

服务器不是 JVM，因此一些用于配置 JVM 的输入在这里有自己的含义：

- **JVM 选项。** `JAVA_TOOL_OPTIONS`、`JAVA_OPTS`、`JVM_OPTIONS`、`MOCKSERVER_JAVA_OPTS`、`_JAVA_OPTIONS` 和 `JDK_JAVA_OPTIONS`
  都不会被读取，唯一的例外是 `JAVA_TOOL_OPTIONS`、`JDK_JAVA_OPTIONS` 和 `_JAVA_OPTIONS` 中的堆标志（`-Xmx`、`-XX:MaxHeapSize=`、
  `-XX:MaxRAM=`、`-XX:MaxRAMPercentage=`、`-XX:MinRAMPercentage=`），它们用来确定[基于内存的默认值](#内存使用配置)的大小。
  其中的 `-Dmockserver.<key>` 不会被应用；`mock-server migrate` 会把它改写为环境变量。当其中任何一个或下面的设置存在时，
  服务器在启动时打印一条警告：`JVM-only settings have no effect in mock-server: [...]`。
- **线程设置。** [`nioEventLoopThreadCount`](#事件循环线程数) 设置工作线程；
  [`actionHandlerThreadCount`](#动作处理线程数) 决定模板线程池的大小；
  [`clientNioEventLoopThreadCount`](#客户端事件循环线程数) 和
  [`webSocketClientEventLoopThreadCount`](#客户端-websocket-事件循环线程数) 不起任何作用。
  [`useNativeTransport`](#使用原生传输epoll) 保留一项作用。
- **JavaScript 模板**需要服务器不具备的引擎，因此 `javascript*` 设置不起任何作用。
- **日志文件**（`logback.xml`、`logging.properties`）没有对应物：级别来自 [`logLevel`](#日志级别) 和
  [`logLevelOverrides`](#日志级别覆盖按类别)，`RUST_LOG` 过滤控制台输出。
- **类路径位置。** 指向类路径资源（证书、密钥、JSON 文件）的属性，会先在 `MOCK_SERVER_CLASS_PATH` 的目录和 jar 中查找（Java 启动器把它设置为测试 JVM 的类路径），
  然后再到文件系统中查找。内置的资源，例如默认 CA，已编译进二进制文件。容器镜像将其设置为
  `/mockserver.jar:/libs/*:/extensions/*`，因此可以找到挂载到 `/libs` 或 `/extensions` 中的 jar 里的资源（直接放在其中的文件则找不到）；
  你自己设置的值会替换该列表。

### 插件

类回调、初始化器类等来自回调插件（[回调插件](../../../callback-plugins.md)），其写法与类路径相同。镜像设置为 `/libs:/extensions`。

- **类型** 文件和目录列表，**默认值** 空；镜像中为 `/libs:/extensions`
- **系统属性和属性文件键：** `mockserver.callbackPlugins`
- **环境变量：** `MOCKSERVER_CALLBACK_PLUGINS`

### 云 blob 存储模块

[`blobStoreType`](#blob-存储类型) 的云存储是内置的，在此处列出后即可使用，就像存储的模块在类路径上一样。

- **类型** `s3`、`gcs`、`azure` 的列表，**默认值** 空
- **系统属性和属性文件键：** `mockserver.blobStoreModules`
- **环境变量：** `MOCKSERVER_BLOB_STORE_MODULES`

### 报告的版本

服务器向客户端报告的版本：出现在 `version` 响应头、`PUT /mockserver/status` 的回答、指标的构建信息和 MCP 服务器信息中。
Java 客户端会拿自己的主版本号和次版本号与之比较，并拒绝不同的服务器，因此固定了较旧 Java 客户端（例如 5.15.0）的测试套件，
把它设为客户端的版本，就能原样对本镜像运行（[客户端兼容性](client-compatibility.md)）。改变的只是报告的版本；服务器提供的 API 不变。
不是由点分隔的两到四个数字（可带 `-限定符`）的值会被忽略。它在启动时读取，不能通过 `PUT /mockserver/configuration` 更改。

- **类型** 版本，如 `5.15.0`，**默认值** 镜像的版本，`9.4.1`
- **系统属性和属性文件键：** `mockserver.reportedVersion`
- **环境变量：** `MOCKSERVER_REPORTED_VERSION`

## 日志与指标配置

服务器打印什么、在事件日志中保留什么、统计什么。

| 属性 | 默认值 | 简述 |
| --- | --- | --- |
| [`logLevel`](#日志级别) | `INFO` | 服务器记录和打印的最低级别 |
| [`disableSystemOut`](#禁用向系统输出记录日志) | `false` | 停止向 stdout 打印；事件日志仍然记录 |
| [`disableLogging`](#禁用所有日志) | `false` | 停止打印任何内容；事件日志仍然记录 |
| [`compactLogFormat`](#紧凑日志格式) | `false` | stdout 上每个请求一行 |
| [`logLevelOverrides`](#日志级别覆盖按类别) | 空 | 每个类别或每种事件类型一个级别 |
| [`detailedMatchFailures`](#详细的匹配失败信息) | `true` | 说明是哪个字段使请求无法匹配 |
| [`maxLoggedMatchFailures`](#记录的匹配失败上限) | `50` | 一个请求写入多少条“未匹配”事件 |
| [`detailedVerificationFailures`](#详细的验证失败信息) | `true` | 验证失败时给出差异和摘要 |
| [`failVerificationOnEvictedLog`](#事件日志已淘汰条目时让验证失败) | `true` | 对不完整的日志做上限验证时判定失败 |
| [`metricsEnabled`](#启用指标) | `false` | 提供 Prometheus 指标 |

### 日志级别

服务器在事件日志中记录并打印的最低事件级别，除非打印已被[关闭](#禁用向系统输出记录日志)。`TRACE` 记录最多，`OFF` 什么都不记录。
级别可以在服务器运行时修改。

- **类型** 字符串，**默认值** `INFO`
- **系统属性和属性文件键：** `mockserver.logLevel`
- **环境变量：** `MOCKSERVER_LOG_LEVEL`

可用值为 `TRACE`、`DEBUG`、`INFO`、`WARN`、`ERROR` 和 `OFF`；`java.util.logging` 的名称 `FINEST`、`FINE`、`WARNING` 和 `SEVERE`
分别按 `TRACE`、`DEBUG`、`WARN` 和 `ERROR` 读取。在命令行上，`-l DEBUG`（或 `--log-level DEBUG`）同样可以设置。
属性文件从不提供它；JSON 配置文件可以。

```bash
curl -s -X PUT http://localhost:1080/mockserver/configuration -d '{"logLevel": "DEBUG"}'
```

### 禁用向系统输出记录日志

停止服务器在 stdout 上打印日志行。启动时的错误仍然写到 stderr。事件日志不受影响：验证、`PUT /mockserver/retrieve?type=LOGS`
和仪表板能看到每个事件，也不会节省内存。用它来保持 CI 控制台安静。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.disableSystemOut`
- **环境变量：** `MOCKSERVER_DISABLE_SYSTEM_OUT`

### 禁用所有日志

停止服务器将要打印的每一行日志。与 [`disableSystemOut`](#禁用向系统输出记录日志) 一样，事件日志仍然记录收到的请求和响应，
因此验证、日志检索和仪表板继续可用，内存使用也不变。要少用内存，请调低 [`maxLogEntries`](#内存中保存的最大日志条目数) 或
[`maxEventLogSizeInBytes`](#事件日志的最大字节数)，或者调高日志级别。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.disableLogging`
- **环境变量：** `MOCKSERVER_DISABLE_LOGGING`

### 紧凑日志格式

在 stdout 上每个事件只打印一行，包含方法、路径、状态和期望 id，而不是缩进的 JSON 请求和响应。事件日志、验证、日志检索和仪表板保留完整细节。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.compactLogFormat`
- **环境变量：** `MOCKSERVER_COMPACT_LOG_FORMAT`

由期望 `inventory-42` 应答的一个请求，按默认格式打印如下（这里截短了请求头）：

```text
INFO mock_server::request_lifecycle: port=1080 returning response:

  {
    "statusCode" : 200,
    "body" : "{\"sku\":\"42\",\"inStock\":7}"
  }

 for request:

  {
    "method" : "GET",
    "path" : "/inventory/42",
    "headers" : { ... }
  }

 for action:

  {
    "statusCode" : 200,
    "body" : "{\"sku\":\"42\",\"inStock\":7}"
  }

 from expectation:

  inventory-42
```

紧凑格式下则是：

```text
INFO mock_server::request_lifecycle: port=1080 received request: GET /inventory/42
INFO mock_server::matching: port=1080 request: GET /inventory/42 matched expectation: inventory-42
INFO mock_server::request_lifecycle: port=1080 returning response: 200 for request: GET /inventory/42 for action: 200 from expectation: inventory-42
```

与 [`logLevelOverrides`](#日志级别覆盖按类别) 结合，可以得到简短的控制台输出：例如
`-Dmockserver.compactLogFormat=true -Dmockserver.logLevelOverrides='{"SERVER":"WARN"}'` 还会隐藏启动和停止的日志行。

### 日志级别覆盖（按类别）

一个 JSON 对象，为某个事件类别或某一种事件类型设置级别，优先于全局 [`logLevel`](#日志级别)。事件类型的级别优先于其类别的级别，类别的级别优先于全局级别。

- **类型** JSON 对象，**默认值** 空：全局 `logLevel` 适用于每个事件
- **系统属性和属性文件键：** `mockserver.logLevelOverrides`
- **环境变量：** `MOCKSERVER_LOG_LEVEL_OVERRIDES`

| 类别 | 其中的事件类型 |
| --- | --- |
| `MATCHING` | `EXPECTATION_MATCHED`、`EXPECTATION_NOT_MATCHED`、`NO_MATCH_RESPONSE` |
| `REQUEST_LIFECYCLE` | `RECEIVED_REQUEST`、`FORWARDED_REQUEST`、`EXPECTATION_RESPONSE`、`TEMPLATE_GENERATED` |
| `EXPECTATION_MANAGEMENT` | `CREATED_EXPECTATION`、`UPDATED_EXPECTATION`、`REMOVED_EXPECTATION`、`CLEARED` |
| `VERIFICATION` | `VERIFICATION`、`VERIFICATION_FAILED`、`VERIFICATION_PASSED`、`RETRIEVED` |
| `SERVER` | `SERVER_CONFIGURATION`、`AUTHENTICATION_FAILED`、`OPENAPI_RESPONSE_VALIDATION_FAILED` |
| `GENERAL` | `TRACE`、`DEBUG`、`INFO`、`WARN`、`ERROR`、`EXCEPTION` |

覆盖只能隐藏事件：低于全局级别的事件根本不会产生，所以在 `logLevel=WARN` 时，覆盖 `{"EXPECTATION_MATCHED":"INFO"}` 不会多显示任何内容。
先调低全局级别，再调高嘈杂的类别。覆盖作用于 stdout 和仪表板；验证所读取的事件日志保留每一个事件。

要在控制台保留匹配事件并隐藏“未匹配”事件：

```bash
curl -s -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevelOverrides": {"MATCHING": "WARN", "EXPECTATION_MATCHED": "INFO"}}'
```

作为环境变量，`MOCKSERVER_LOG_LEVEL_OVERRIDES='{"MATCHING":"WARN","EXPECTATION_MANAGEMENT":"WARN"}'`
会隐藏匹配和期望管理事件。作为系统属性或环境变量给出的、不是有效 JSON 的值会被忽略。

### 详细的匹配失败信息

当请求与一个不匹配的期望比较时，服务器记录的事件会指出每个不同的字段及原因。[排查匹配问题](troubleshooting-matching.md)说明了如何阅读它。
关闭它可以得到更短的事件。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.detailedMatchFailures`
- **环境变量：** `MOCKSERVER_DETAILED_MATCH_FAILURES`

### 记录的匹配失败上限

在 `INFO` 级别，一个请求对每个与之比较但不匹配的期望写入一条“请求与期望不匹配”事件，最多写入这里设定的条数。如果有一千个期望而没有上限，
每个未匹配的请求都会写入一千条事件，把验证所统计的已接收请求挤出去。

- **类型** 整数，**默认值** `50`
- **系统属性和属性文件键：** `mockserver.maxLoggedMatchFailures`
- **环境变量：** `MOCKSERVER_MAX_LOGGED_MATCH_FAILURES`

- 事件按期望被比较的顺序写入；一旦存储了 64 条或更多，方法和路径可能匹配的期望所对应的事件排在前面。OpenAPI 期望为每个操作写入一条事件。
- 每个期望仍然都会被比较：由哪个期望应答、最接近匹配事件和最接近匹配请求头都不会改变。对于没有匹配到任何期望的请求，最接近匹配事件的末尾会说明有多少条事件被省略，
  例如 `990 further did-not-match entries were not logged (maxLoggedMatchFailures)`。
- 负值（`-1`）表示全部写入；当测试或工具要对每个期望统计一条事件时，请设置它。`0` 表示一条也不写。
- 解释不匹配原因的 MCP 和仪表板工具在被询问时会重新推算答案，因此这个上限不会改变它们；仪表板的日志只列出已写入的事件。

### 详细的验证失败信息

验证失败的消息会逐字段显示每个已记录的请求与期望请求有何不同，并以 `verification summary:` 块结尾：预期和实际找到了多少个匹配的请求，
最接近的三个已记录请求（以及每个不同的字段），以及验证开始之后到达了多少个请求，这能告诉你带有 `timeout` 的验证是否见到过流量。
响应验证的块涵盖响应；序列验证的块指出失败的步骤及最接近它的请求。该块附加在消息其余部分之后，因此读取消息开头的代码不受影响。

关闭它可以得到较短的消息。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.detailedVerificationFailures`
- **环境变量：** `MOCKSERVER_DETAILED_VERIFICATION_FAILURES`

### 事件日志已淘汰条目时让验证失败

事件日志是有界的（受 [`maxLogEntries`](#内存中保存的最大日志条目数) 和
[`maxEventLogSizeInBytes`](#事件日志的最大字节数) 限制），满了就丢弃最旧的条目，在非常繁忙的服务器上还可能在记录之前就丢弃事件。
一旦条目丢失，验证某个请求**没有**发出、或发出不超过 *n* 次时，就再也无法区分“从未发送”和“发送过，然后被遗忘”。

开启后，如果日志自上次重置以来丢失了条目，带上限的验证就会失败，其消息会说明丢失了什么、多少条以及如何修复。仪表板在 `VERIFICATION_FAILED`
条目上显示同样的内容。丢失的条目只会使计数偏低，因此只有下限的验证永远不受影响。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.failVerificationOnEvictedLog`
- **环境变量：** `MOCKSERVER_FAIL_VERIFICATION_ON_EVICTED_LOG`

| 验证 | 日志有损时是否失败 | 原因 |
| --- | --- | --- |
| `never()` | 是 | 至多 0 次 |
| `atMost(n)` | 是 | 至多 *n* 次 |
| `exactly(n)` | 是 | 至多 *n* 次 |
| `once()` | 是 | 恰好一次：丢失的第二次调用不会被发现 |
| `between(a, b)` | 是 | 至多 *b* 次 |
| `atLeast(n)` | 否 | 没有上限 |
| 不带次数的 `verify(request)` | 否 | 至少一次 |

消息只指出自上次重置以来发生过的原因：

| 消息内容 | 发生了什么 | 怎么办 |
| --- | --- | --- |
| **DROPPED** … because the ring buffer was full | 事件到达的速度快于日志能够记录的速度 | 把日志级别设为 `WARN` 或 `ERROR`，或调低 [`maxLoggedMatchFailures`](#记录的匹配失败上限)（例如调到 `10`）。更大的 [`ringBufferSize`](#日志事件环形缓冲区大小) 只能吸收短暂的突发。 |
| **DROPPED** … exceeded the in-flight byte budget | 等待记录的请求体超出了它们的内存预算 | 把日志级别设为 `WARN` 或 `ERROR`，或把 [`maxEventLogSizeInBytes`](#事件日志的最大字节数) 调到高于消息中的数字。`maxLoggedBodyBytes` 没有帮助。 |
| **EVICTED** … maximum number of entries | 日志达到了 `maxLogEntries` | 调高 [`maxLogEntries`](#内存中保存的最大日志条目数)、调高日志级别，或调低 `maxLoggedMatchFailures`：在 `INFO` 级别，一个请求记录两条条目，外加每个未匹配的期望一条（默认最多 50 条）。 |
| **EVICTED** … maximum size in bytes | 日志达到了 `maxEventLogSizeInBytes` | 调高 `maxEventLogSizeInBytes`，或设置 [`maxLoggedBodyBytes`](#每个条目记录的最大请求体字节数) 使每个条目更小。 |

在测试之间重置服务器或清空整个日志，也会清除这个状态；只清除某一个请求的条目则不会。把它设为 `false`，这类验证就可能在不完整的日志上通过。

### 日志级别为 DEBUG 时 ClientAndServer 启动 UI

由 Java 客户端的 `ClientAndServer` 读取，[Java 启动器](../../../java-launcher.md)也读取：日志级别为 `DEBUG` 时，它在启动时用默认浏览器打开仪表板。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.launchUIForLogLevelDebug`
- **环境变量：** `MOCKSERVER_LAUNCH_UI_FOR_LOG_LEVEL_DEBUG`

### 启用指标

统计服务器的行为，并以 Prometheus 文本格式在 `GET /mockserver/metrics` 提供计数器，同时包含标准的进程指标序列（`process_cpu_seconds_total`、
`process_resident_memory_bytes`、`process_open_fds` 等）。指标序列列表见[可观测性](observability.md)。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.metricsEnabled`
- **环境变量：** `MOCKSERVER_METRICS_ENABLED`

```bash
curl -s -X PUT http://localhost:1080/mockserver/configuration -d '{"metricsEnabled": true}'
```

### 慢请求阈值

往返耗时超过这个毫秒数的转发请求会记录一条 `WARN` 条目，并且在开启[指标](#启用指标)时使 `mock_server_slow_requests_total` 加一。
`0` 表示关闭检查。[网络延迟](network-latency.md)展示了它的用法。

- **类型** 整数（毫秒），**默认值** `0`（关闭）
- **系统属性和属性文件键：** `mockserver.slowRequestThresholdMillis`
- **环境变量：** `MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS`

### 按方法划分的请求耗时直方图标签

添加直方图 `mock_server_request_duration_by_method_seconds`，以 HTTP 方法作标签，用于按方法统计延迟百分位。它的标签只有标准方法，因此规模有界。
需要 [`metricsEnabled`](#启用指标)；[网络延迟](network-latency.md)中有示例查询。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.metricsRequestDurationRouteLabels`
- **环境变量：** `MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS`

### 自定义日志事件监听器

日志事件监听器是一个 Java 对象（`Configuration.logEventListener(...)`、`ClientAndServer.setLogEventListener(...)`），没有属性形式。
服务器运行在测试的 JVM 之外，因此借助 [Java 启动器](../../../java-launcher.md)时，前者在服务器启动时抛出异常，后者抛出 `UnsupportedOperationException`。
请改用 `PUT /mockserver/retrieve?type=LOGS` 读取事件：

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS'
```

## 开发者模式

### 开发模式

按笔记本电脑或测试套件的规模来确定服务器的大小：[`maxLogEntries`](#内存中保存的最大日志条目数) 和
[`maxExpectations`](#内存中保存的最大期望数) 各默认为 `1000`，取代基于内存的默认值。你以任何方式为其中之一设置的值仍然优先。
开发模式生效期间，服务器记录一行 `INFO`，说明所用的大小以及如何更改。

- **类型** 布尔值，**默认值** `false`；Java 客户端的 JUnit 4 规则和 JUnit 5 扩展会把它设为 `true`
- **系统属性和属性文件键：** `mockserver.devMode`
- **环境变量：** `MOCKSERVER_DEV_MODE`

`mock-server run --dev` 在命令行上设置它。

JUnit 4 规则（`MockServerRule`）和 JUnit 5 扩展（`MockServerExtension`）会开启它，因为启动许多短命服务器的测试套件最能从小体积中受益
（32 台服务器的内存占用从约 117 MB 降到约 52 MB）。它的代价是 1000 条的日志：针对一台服务器记录超过 1000 条的测试会丢失最旧的条目，
需要这些条目的 `verify` 就不再匹配。请调高 `maxLogEntries` 和 `maxExpectations`，或设置 `devMode=false`。Spring 集成和你自己构造的
`ClientAndServer` 不会开启它。该设置对测试 JVM 是全局的：一旦某个 fork 中运行过 JUnit 规则或扩展，之后在该 fork 中启动的 `ClientAndServer`
也会得到较小的大小，除非它自己设置了值。

## 内存使用配置

服务器把期望和事件日志保存在内存中，两者各自受条数限制，也可以选择受字节数限制。有几个默认值根据内存确定：依据 JVM 在相同限制下会得到的堆，
即容器内存限制的 45%（没有限制时为机器内存的 45%），并应用 `JAVA_TOOL_OPTIONS`、`JDK_JAVA_OPTIONS` 或 `_JAVA_OPTIONS` 中的 `-Xmx` 和其他堆标志。
这个数字只是默认值的输入：服务器没有堆，也没有垃圾回收器，条目被淘汰时就释放它的内存。每保留一条带小请求体的日志条目，其常驻内存约增长 4.6 KiB
（[运维](operations.md#内存)）。[内存规划](#内存规划指南)把这些设置放在一起讲。

### 内存中保存的最大期望数

服务器保存的期望数量上限。满了之后，再添加一个期望会丢弃优先级最低的最旧期望。

- **类型** 整数，**默认值** 基于内存：假定堆的 KB 数除以 10，最多 `15000`；读不到内存限制时为 `1000`
- **系统属性和属性文件键：** `mockserver.maxExpectations`
- **环境变量：** `MOCKSERVER_MAX_EXPECTATIONS`

默认值在启动时根据假定的堆（见上）一次性算出，而不是根据已用内存：256 MB 的堆得到约 15,000。请求体大的期望比小的占用更多内存；期望较大时请调低数量。

### 期望的最大字节数

在条数之外，再给期望设一个字节预算：一旦它们的估算大小超过预算，就丢弃优先级最低的最旧期望，直到符合预算。它能捕捉条数无法发现的情况，
例如少数几个带有 10 MB 请求体的期望；JSON 请求匹配器是最重的情形，因为它解析出的树是其文本大小的许多倍。它引起的第一次淘汰在每台服务器上记录一次。

- **类型** 整数（字节），**默认值** `0`（关闭）
- **系统属性和属性文件键：** `mockserver.maxExpectationsSizeInBytes`
- **环境变量：** `MOCKSERVER_MAX_EXPECTATIONS_SIZE_IN_BYTES`

它默认关闭，因为丢弃期望就等于移除你设置好的 mock。当你注册大量大型期望时再开启它；取假定堆的约八分之一，可为日志、网络缓冲区和其他部分留出空间。
两个限制中先达到的那个执行淘汰。

### 内存中保存的最大日志条目数

事件日志保留的条目数量上限：收到的请求、响应、匹配结果以及所有其他事件。满了之后，每个新条目都会丢弃最旧的条目。在 `INFO` 级别，一个请求产生两到三条
无论日志级别如何都会保留的条目，外加每个未匹配期望一条（见 [`maxLoggedMatchFailures`](#记录的匹配失败上限)）。

- **类型** 整数，**默认值** 基于内存：假定堆的 KB 数除以 8，最多 `250000`；读不到内存限制时为 `1000`
- **系统属性和属性文件键：** `mockserver.maxLogEntries`
- **环境变量：** `MOCKSERVER_MAX_LOG_ENTRIES`

256 MB 的堆下，默认值约为 30,000 条，可覆盖 10,000 到 15,000 个请求。请求速率高或请求体大时请调低它。任何值都可以，不会取整。
它决定保留多少历史，而不是事件进入时所经过的[环形缓冲区](#日志事件环形缓冲区大小)的大小。

### 日志事件环形缓冲区大小

缓冲区中的槽位数，该缓冲区把事件从请求线程送到唯一一个写事件日志的线程。它只需要吸收突发流量，因此可以比日志小得多。它在启动时读取。

- **类型** 整数，**默认值** `16384`，或者在 `maxLogEntries` 更小时取它，向上取整为 2 的幂
- **系统属性和属性文件键：** `mockserver.ringBufferSize`
- **环境变量：** `MOCKSERVER_RING_BUFFER_SIZE`

更大的缓冲区能够承受短暂的突发。当事件到达的速度超过写入线程的处理能力时，它帮不上忙，这在繁忙服务器的 `INFO` 级别会发生：根据我们自己的负载测试，
在六核、四个期望（请求匹配最后一个，每个请求约六条条目）的情况下，约为每秒 8,000 到 10,000 个请求，有十个期望时大约是这个速率的一半。
请在 `WARN` 或 `ERROR` 级别运行，或者保持 `INFO` 并调低 [`maxLoggedMatchFailures`](#记录的匹配失败上限)（例如调到 `10`）。

缓冲区满时，事件会被丢弃。每次重置之后的第一次丢弃会记录一行 `WARN`（`Log event ring buffer full — dropping log events…`），其中指出两种补救办法，
除非日志或 stdout 已关闭。开启[指标](#启用指标)时，`mock_server_dropped_log_events{reason="ring_full"}` 统计丢弃数，仪表板会显示一个横幅说明该改什么。
对于保留很长历史但请求到达缓慢的服务器，更小的缓冲区能节省一点内存。

### 事件日志的最大字节数

在 [`maxLogEntries`](#内存中保存的最大日志条目数) 之外，再给事件日志设一个字节预算：条数无法看出一个请求体是 10 MB 而另一个是 10 字节，
因此几千个大请求体（LLM 的工具模式和不断增长的对话、累积的事件流）可能在条数仍然很低时就占满内存。一旦保留的条目超过预算，就淘汰最旧的条目直到符合预算。
两个界限中先达到的那个执行淘汰。

- **类型** 整数（字节），**默认值** 基于内存：在 `INFO`、`WARN`、`ERROR` 和 `OFF` 下为假定堆的二十分之一减去 20 MiB，在 `DEBUG` 和 `TRACE` 下为十二分之一；`0` 表示关闭预算
- **系统属性和属性文件键：** `mockserver.maxEventLogSizeInBytes`
- **环境变量：** `MOCKSERVER_MAX_EVENT_LOG_SIZE_IN_BYTES`

- **统计什么：** 每个条目的请求体和请求头字节数，加上每个条目固定的开销，而不是渲染后的消息。条目被淘汰时的重量与它被添加时相同。
- **在 1 GiB 的堆上**，默认值在 `INFO` 和 `WARN` 下约为 50 MiB，在 `DEBUG` 下为 84 MiB；在 2 GiB 上约为 101 MiB 和 169 MiB。它在服务器生命周期内固定；
  更改日志级别会连同下面的等待上限一起改变它。
- **仍在等待记录的条目**有自己的上限，取此预算与假定堆的七分之一（`DEBUG` 和 `TRACE` 下为十二分之一）中较大者，这样较小的预算不会在突发期间丢弃事件。
  把预算调到高于该上限，上限也随之升高；`0` 同时移除两者。低于默认值的预算只限制已保留的条目：要同时限制等待中的条目，请调低
  [`ringBufferSize`](#日志事件环形缓冲区大小)。使用默认值时，无论在哪个日志级别、即使过载，整个日志（已保留的加上等待中的）都保持在假定堆的约四分之一。
- **达到等待上限时**，新条目会被丢弃，而不是耗尽内存；`mock_server_dropped_log_events{reason="in_flight_bytes"}` 统计它们。
- **淘汰会被通告：** 第一次淘汰会记录一条 `WARN`，指出触及的界限、它的值以及如何保留更多。开启
  [`failVerificationOnEvictedLog`](#事件日志已淘汰条目时让验证失败) 时，带上限的验证随后会失败，而不是忽略缺失的条目。

[代理 LLM 和大请求体流量](#代理-llm--大请求体流量而不发生-oom)把它与磁盘捕获搭配使用。

### 每个条目记录的最大请求体字节数

把事件日志中保留的每个请求体和响应体截断到这么多字节，并在保留的副本上添加请求头 `x-mockserver-body-truncated: <original length>`，
这样读者能看出它被截断了以及原来的大小。`0` 表示完整保留请求体。

- **类型** 整数（字节），**默认值** `0`（不限制）
- **系统属性和属性文件键：** `mockserver.maxLoggedBodyBytes`
- **环境变量：** `MOCKSERVER_MAX_LOGGED_BODY_BYTES`

- 控制台上的以及作为文本检索的日志消息引用截断后的副本，并以 base64 显示其请求体，因为截断后的请求体以字节形式保存。条目所指名或引用的期望的请求体
  （最接近匹配、被移除的期望）以同样方式截断，对不匹配的长篇解释也是如此，它的末尾会说明有多少字符被省略。已存储的期望不会改变。
- 对于服务器代理或 mock 的二进制（非 HTTP）消息，每个条目显示前若干字节（至上限）的十六进制和完整长度：
  `...(70000 bytes, only the first 4096 logged, maxLoggedBodyBytes)`。二进制代理监听器仍然接收每一个字节。
- [磁盘捕获](#将录制的请求持久化到磁盘ndjson)在截断之前写入完整的请求体。
- **针对请求体内容的验证**对截断的条目会失败：本该得到 `202` 的地方，它回答 `406`。针对路径、方法或请求头的验证不受影响。

流式响应有自己的上限 [`maxStreamingCaptureBytes`](#流式响应体的最大捕获量)。

### 对象回调期望的最大 WebSocket 数

服务器保持注册的 WebSocket 回调客户端（通过 WebSocket 为某个期望应答请求的客户端库）数量上限。满了之后，注册新的会丢弃最旧的。

- **类型** 整数，**默认值** `1500`
- **系统属性和属性文件键：** `mockserver.maxWebSocketExpectations`
- **环境变量：** `MOCKSERVER_MAX_WEB_SOCKET_EXPECTATIONS`

### 每个被代理 WebSocket 记录的最大帧数

当服务器把 WebSocket 升级请求中继到真实服务器（没有 WebSocket 期望匹配）时，它记录两个方向的帧（文本、二进制、ping、pong、close），并在连接关闭时把它们写入事件日志，
这样已记录的请求和仪表板就能显示这段对话。一个连接上超过这个帧数后，帧仍会被中继，但不再记录。`0` 表示不记录任何帧；升级本身仍会被记录。

- **类型** 整数，**默认值** `1000`
- **系统属性和属性文件键：** `mockserver.webSocketProxyMaxRecordedFrames`
- **环境变量：** `MOCKSERVER_WEB_SOCKET_PROXY_MAX_RECORDED_FRAMES`

### 被代理 WebSocket 的空闲超时

当双方在这么多秒内都没有发送任何内容时，关闭被中继的 WebSocket，以清理被遗弃或半开的中继。`0` 让空闲的中继保持打开，交给 TCP keep-alive 处理，
这适合长时间等待推送事件的连接。

- **类型** 整数（秒），**默认值** `0`（永不）
- **系统属性和属性文件键：** `mockserver.webSocketProxyIdleTimeoutSeconds`
- **环境变量：** `MOCKSERVER_WEB_SOCKET_PROXY_IDLE_TIMEOUT_SECONDS`

### 输出 JVM 内存使用情况

每当期望或事件日志发生第 50 次变化之后，把内存数据写入 CSV 文件 `memoryUsage_<yyyy-MM-dd>.csv`。它的列是 `mockServerPort`、`eventLogSize`、
`maxLogEntries`、`expectationsSize`、`maxExpectations`，然后是进程的 `residentMemoryBytes`、`virtualMemoryBytes` 和 `maxResidentMemoryBytes`。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.outputMemoryUsageCsv`
- **环境变量：** `MOCKSERVER_OUTPUT_MEMORY_USAGE_CSV`

### 输出 JVM 内存使用情况的目录

[`outputMemoryUsageCsv`](#输出-jvm-内存使用情况) 写入文件的位置。请在服务器启动之前设置：带有其他值的 `PUT /mockserver/configuration` 会被忽略并记录一条警告，
因此 API 的调用者无法选择服务器的写入位置。

- **类型** 字符串（目录），**默认值** `.`
- **系统属性和属性文件键：** `mockserver.memoryUsageCsvDirectory`
- **环境变量：** `MOCKSERVER_MEMORY_USAGE_CSV_DIRECTORY`

## 内存规划指南

服务器的内存主要是它的事件日志和期望；有四个设置对它们设限。

| 设置 | 限制 | 何时调整 |
| --- | --- | --- |
| [`maxLogEntries`](#内存中保存的最大日志条目数) | 事件日志中的条目数 | 请求速率高时：在每秒数千个请求下，默认值反正也只能保留几秒钟的历史 |
| [`maxEventLogSizeInBytes`](#事件日志的最大字节数) | 事件日志中的请求体字节数 | 请求体较大时 |
| [`maxExpectations`](#内存中保存的最大期望数) | 期望数 | 期望带有大请求体时 |
| [`logLevel`](#日志级别) `WARN` | “未匹配”条目以及写入它们的工作 | 存储了许多期望时 |

以默认值所假定的堆（容器限制的 45%）和 1 到 5 KB 的请求体为例，可作为起点的值：

| 假定的堆 | `maxExpectations` | `maxLogEntries` | 保留的请求数，约 |
| --- | --- | --- | --- |
| 256 MB | 1,000 | 5,000 | 1,500 到 2,500 |
| 512 MB | 2,000 | 15,000 | 5,000 到 7,500 |
| 1 GB | 5,000 | 40,000 | 13,000 到 20,000 |

```bash nocheck
docker run -d --rm -p 1080:1080 --memory=512m \
  -e MOCKSERVER_MAX_EXPECTATIONS=1000 \
  -e MOCKSERVER_MAX_LOG_ENTRIES=5000 \
  quay.io/oxidestack/mock-server:9.4.1
```

### 日志级别会改变什么

验证所读取的条目，即收到的请求和响应，在每个级别都会保留，因此更改级别绝不会破坏验证。低于 `INFO` 时，服务器既不构建也不保留与它所比较的每个期望对应的
“已匹配”和“因……而未匹配”条目，在存储了许多期望时这是匹配路径上最大的开销：`WARN` 意味着每个请求的条目更少、每个请求的工作更少，以及一个能跟上的写入线程
（从 `DEBUG` 或 `TRACE` 起，它还会把等待条目的上限放宽约 70%）。它不会缩小大请求体，因为大请求体在始终保留的条目上：由字节预算来限制它们。
保留历史的默认字节预算在 `INFO` 和 `WARN` 下相同，在 `DEBUG` 和 `TRACE` 下更大，所以从那些级别降下来时，如果是 `maxEventLogSizeInBytes` 在淘汰条目，请调高它。

[`disableLogging`](#禁用所有日志) 和 [`disableSystemOut`](#禁用向系统输出记录日志) 只是停止打印；它们不节省内存或时间。

### 常见工作负载的设置

请求速率高、任意请求体大小：

```bash nocheck
docker run -d --rm -p 1080:1080 -e MOCKSERVER_MAX_LOG_ENTRIES=5000 quay.io/oxidestack/mock-server:9.4.1
```

响应超过约 100 KB：

```bash nocheck
docker run -d --rm -p 1080:1080 --memory=1g \
  -e MOCKSERVER_MAX_LOG_ENTRIES=1000 -e MOCKSERVER_MAX_EXPECTATIONS=100 \
  quay.io/oxidestack/mock-server:9.4.1
```

以最少的内存获得最大的吞吐量，只验证最近的请求：

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_MAX_LOG_ENTRIES=100 -e MOCKSERVER_LOG_LEVEL=WARN \
  quay.io/oxidestack/mock-server:9.4.1
```

如果有许多正则表达式匹配器，且模式和输入都可信，`-e MOCKSERVER_REGEX_MATCHING_TIMEOUT_MILLIS=0` 还会让每个正则直接内联运行，不带防止失控回溯的保护
（[正则匹配超时](#正则匹配超时)）。同样的设置适用于 Docker Compose（`environment:`）和二进制文件
（`MOCKSERVER_MAX_LOG_ENTRIES=5000 mock-server run -p 1080`）。

### 确定容器大小

务必给容器设置内存限制（`--memory=1g`，或 Kubernetes 中的 `resources.limits.memory`）：没有限制时，基于内存的默认值按整台主机计算，服务器保留的内容可能超出容器应当容纳的量。
在有代表性的负载下，观察常驻内存，或开启 [`outputMemoryUsageCsv`](#输出-jvm-内存使用情况)，并把 `maxLogEntries` 设为限制所允许的值。

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_OUTPUT_MEMORY_USAGE_CSV=true -e MOCKSERVER_MEMORY_USAGE_CSV_DIRECTORY=/config \
  -v "$(pwd)":/config quay.io/oxidestack/mock-server:9.4.1
```

超出限制的容器会被内核从外部杀死，服务器的日志中没有任何记录：它以 `137` 退出，`docker inspect --format '{{json .State}}' <container>` 显示 `"OOMKilled": true`。
请给它更大的限制，或调低 `maxLogEntries`（请求体较大时还要调低 `maxEventLogSizeInBytes`）。

`JAVA_TOOL_OPTIONS` 中的 `-Xmx`（例如 `-e JAVA_TOOL_OPTIONS="-Xmx512m"`）会改变默认值所依据的堆大小；它并不限制服务器的内存。

### 传输中请求体的缓冲区

正在通过服务器的请求体保存在缓冲区中，缓冲区限制为假定堆的四分之一，且至少 64 MiB：512 MiB 的容器中为 64 MiB，1 GiB 的容器中为 115 MiB。

- 发给慢速客户端的大响应开销很小：服务器随客户端的读取一次发送一片。
- 转发或代理的响应在服务器收集它的期间被整体保存，请求体在到达期间也是如此；同时有几个大的就可能达到上限。经 `CONNECT` 或 SOCKS 隧道的响应也一样。

达到上限时，下一个需要缓冲区的连接会被关闭，它未必是占用内存的那个，而服务器继续处理其他一切。请求正在被转发的客户端会得到 `502`；自己的连接被关闭的客户端会看到连接断开。
日志中会出现 `direct memory limit (io.netty.maxDirectMemory) reached`。要提高上限，请在 `JAVA_TOOL_OPTIONS` 中设置 `-XX:MaxDirectMemorySize` 或
`-Dio.netty.maxDirectMemory=<bytes>`，例如 `-e JAVA_TOOL_OPTIONS="-XX:MaxDirectMemorySize=256m"`。

### 服务器在负载下变慢时

在持续负载下越来越慢的服务器，多半是把时间花在了事件日志上：不论日志级别如何，它都记录每个请求和响应，因为验证、已记录的请求和仪表板要读取它们，
而满了的日志会不断淘汰并替换条目。请求速率比请求体大小更能决定这一点：即使很小的响应，它的条目也主要是请求的请求头和匹配上下文。请先调低 `maxLogEntries`，
再应用上表的其余部分。

连接被拒绝或无法打开是另一类问题。`Too many open files` 表示进程没有文件描述符可用了：请调高 `ulimit -n` 或容器的 `nofile` 限制。
`Can't assign requested address`（`BindException`）表示客户端机器用完了源端口。[性能](performance.md)涵盖了这两者。服务器实测的吞吐量、延迟和内存见
[基准测试](https://oxidestack.github.io/mock-server/benchmarks/)页面。

### 代理 LLM / 大请求体流量而不发生 OOM

当服务器代理带有大请求体的流量（例如 LLM 的工具模式和不断增长的对话）时，按字节限制事件日志，并把完整记录保存在磁盘上：

```bash nocheck
MOCKSERVER_MAX_LOG_ENTRIES=5000 \
MOCKSERVER_MAX_EVENT_LOG_SIZE_IN_BYTES=268435456 \
MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK=true \
MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH=recordedRequests.ndjson \
  mock-server run -p 1080
```

- 每次交互完成时都会完整追加到 `recordedRequests.ndjson`，日志跟上之后按小批量写入；被内存淘汰的条目仍保留在磁盘上，强行终止最多丢失最后几 KB。
- 事件日志，也就是仪表板，保留最近的 256 MB 请求体和最多 5,000 个条目。对于 4 GB 的容器，256 MB 是预算的一个不错的起点。
- [`maxLoggedBodyBytes`](#每个条目记录的最大请求体字节数) 可以缩短内存中保留的请求体而不影响文件；它会破坏针对请求体内容的验证。
- 文件中保存完整的请求和响应，包括凭据：请开启 [`redactSecretsInLog`](#在事件日志和仪表板中遮蔽机密)，它对文件的遮蔽方式与对仪表板相同，
  把文件放在受保护的卷上，用完后删除。

## 可扩展性配置

线程、连接，以及让繁忙的服务器持续应答的各项限制。

### 使用原生传输（Epoll）

服务器始终使用平台的原生轮询器（Linux 上是 epoll，macOS 上是 kqueue）。这个设置只保留一项作用：`false` 会让 Linux 上的[响应写入停滞超时](#响应写入停滞超时)
不再把内核记录的已发送字节数当作客户端正在读取。它在启动时读取，`false` 会在启动警告 `JVM-only settings have no effect in mock-server: [...]` 中被点名。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.useNativeTransport`
- **环境变量：** `MOCKSERVER_USE_NATIVE_TRANSPORT`

### TCP 接受队列深度（SO_BACKLOG）

内核最多可以保持多少个已完成握手的连接，直到服务器接受它们。当许多客户端同时连接时它很重要：负载测试逐步加压、连接池重新填充、一批容器同时启动。
已打开的 keep-alive 连接上的流量从不涉及它。

- **类型** 整数，**默认值** `1024`
- **系统属性和属性文件键：** `mockserver.soBacklog`
- **环境变量：** `MOCKSERVER_SO_BACKLOG`

队列满了并不会拒绝连接：内核丢弃握手，客户端在第一次超时后重试，在 Linux 上约为一秒。迹象是中位延迟跳到约一秒，**且没有错误**。看到这种情况时，
先调高它，同时调高操作系统的上限，后者会悄悄压低你设置的值：

- Linux：`sysctl -w net.core.somaxconn=16384`（默认值通常为 4096）
- Docker：`docker run --sysctl net.core.somaxconn=16384 ...`；容器有自己的值，因此仅调主机的不够
- macOS：`sysctl -w kern.ipc.somaxconn=16384`

只有在测得队列处出现丢弃时才调高它，不要养成习惯：默认值起到背压作用，更深的队列会放进服务器可能来不及处理的连接，使缓慢的服务器变成卡死的服务器。

### 空闲连接超时

关闭空闲了这么多毫秒的客户端连接。打开的连接即使安静也占用内存，约 4 KB 内核套接字内存加上服务器自己的状态，因此打开 keep-alive 连接却从不关闭的客户端，
可能慢慢占满一个容器。`0` 表示从不关闭。更改对之后接受的连接生效。

- **类型** 整数（毫秒），**默认值** `300000`（5 分钟）
- **系统属性和属性文件键：** `mockserver.inboundConnectionIdleTimeoutMillis`
- **环境变量：** `MOCKSERVER_INBOUND_CONNECTION_IDLE_TIMEOUT_MILLIS`

空闲指整个超时期间没有读写，也没有进行中的事务。超时从不关闭以下连接：

- 正在等待响应的连接：延迟、缓慢的转发、停在断点处的请求；
- 正在流式传输响应的连接（服务器发送事件、分块或 gRPC 流式传输），无论间隔多长；
- 承载着一个打开的 HTTP/2 流的连接；
- WebSocket，或原始（非 HTTP）的代理连接。

`CONNECT` 或 SOCKS 隧道，在超时期间没有任何内容通过且经它发送的请求都没有在等待响应时，会连同服务器为它建立的内部连接一起被关闭；
正在上传、有延迟或流式响应、或有打开的 HTTP/2 流的隧道保持打开。

有些连接即使有期望在其上应答过，也会被算作空闲：

- **保持连接打开的 `error` 动作**，在其字节发送完毕后就不再等待任何东西，因此连接（或它所经过的隧道）在超时后关闭。
- **`101` 之外的 `1xx` 响应**（`102`、`103`）就是它的期望所发送的全部内容。在 HTTP/1.1 上，连接在超时后关闭。在 HTTP/2 上，服务器发送 `1xx`，
  然后重置该流（`RST_STREAM`，`NO_ERROR`），因此客户端的请求立即失败。在 HTTP/3 上，它发送不带请求体或尾部的 `1xx`（由于 HTTP/3 没有升级机制，`101` 也一样），
  然后以 `H3_NO_ERROR` 重置该流；客户端可能先看不到这个 `1xx`。在 HTTP/2 和 HTTP/3 上，每个这样的期望第一次被使用时会记录一条警告。

**流水线化的 HTTP/1.1 请求。** 在一个连接上流水线发送的请求始终按到达顺序得到应答：服务器一次只处理一个连接上的一个请求，因此流水线化的请求耗时为各延迟之和，而不是其中最长的，排在断点或流之后的请求要等轮到它时才会被记录。曾用于关闭这一行为的 `http1PipeliningInOrder` 属性已在 9.3.0 中移除；仍设置它的配置会被忽略，启动时会记录一条警告。排在仍在生成的响应之后的请求，
并不是出于自身原因在等待。如果那个响应在整个超时期间毫无进展（没有写入任何字节，也没有流事件），连接就会被关闭，这样丢失的响应就不会永远占着队列。
当另一个请求排在其后时，这也会切断长时间的有意延迟或断点，或长于超时的流间隙：如果两者你都依赖，请调高超时。超时为 `0` 时，这类连接保持打开，
服务器在 5 分钟毫无进展后，为每个连接记录一条警告。

常见的 HTTP 客户端（Java、OkHttp、Apache、Python、Node、Go 的客户端）会注意到空闲连接已关闭并打开新的连接。偶尔，恰好在关闭的那一刻发出的请求会失败并需要重试，
与任何会关闭空闲连接的服务器一样。

### 最大打开连接数

服务器同时保持打开的客户端连接数量上限。达到上限时，新连接会被立即关闭（客户端看到的是重置，而不是挂起），最多每 10 秒记录一条警告，
并由 `mock_server_inbound_connections_rejected_total` 计数。每个新连接都会读取它，因此可以在服务器运行时更改。`0` 表示不限制。

- **类型** 整数，**默认值** `0`（不限制）
- **系统属性和属性文件键：** `mockserver.maxInboundConnections`
- **环境变量：** `MOCKSERVER_MAX_INBOUND_CONNECTIONS`

用它作为小型容器中连接内存的上限，例如许多负载测试客户端各自保持一个连接池时；`mock_server_inbound_connections_open` 有助于选择数值。
`CONNECT` 或 SOCKS 隧道占用两个连接，即客户端的和服务器自己的内部连接；如果第二个被拒绝，客户端得到 `502`。HTTP/3 连接不计入。
服务器自己的预热请求（[`startupWarmup`](#启动预热)）在启动后的几秒钟内占用一个连接：限制非常小时要把它考虑在内。

### 响应写入停滞超时

放弃客户端已停止读取的响应：当字节已等待这么多毫秒而客户端一个也没有取走时，响应以不完整的状态结束，记录一条警告，并由
`mock_server_response_write_stalls_total` 计数（[可观测性](observability.md)）。否则，挂起的测试、暂停的调试器或停止读取流的消费者，
会在连接保持打开期间一直占着等待的数据：一整个响应，对于流式转发则最多是 [`maxResponseBodySize`](#上游响应体的最大大小) 加上一个打开的上游连接。
`0` 表示从不放弃。更改对之后接受的连接生效。

- **类型** 整数（毫秒），**默认值** `60000`（1 分钟）
- **系统属性和属性文件键：** `mockserver.responseWriteStallTimeoutMillis`
- **环境变量：** `MOCKSERVER_RESPONSE_WRITE_STALL_TIMEOUT_MILLIS`

什么会结束：

- **HTTP/1.1：** 连接，或它所经过的隧道。
- **HTTP/2**（隧道内也一样）**和 HTTP/3：** 只重置那一个流；其他流继续。停止读取整个连接的 HTTP/2 客户端，其连接会被关闭。
- **流式转发：** 它的上游连接也会被关闭。

在 HTTP/2 上，一个只是在等待被停滞流占着的流控窗口的流，不会随它一起被重置，并且在停滞的流被重置后，会再得到一个周期来接收窗口；
不让任何数据通过的流控帧（连接窗口用尽时的 `WINDOW_UPDATE`、改变初始窗口大小）不算作读取。在 HTTP/3 上，因停滞的流而拿不到连接流控额度的流，同样会再得到一个周期。

每个周期内至少取走一次响应数据的客户端永远不会被切断，等待延迟或缓慢响应的客户端也不会，因为此时没有任何东西在等它。客户端停止读取的 WebSocket 也按同样方式处理。
内核向慢速读取者的发送是成批的，有时相隔数秒：请让超时远高于几秒钟。

### 事件循环线程数

运行一切工作的工作线程数量：接受和读取请求、匹配、动作、转发、控制面和 WebSocket 客户端。它在启动时读取。

- **类型** 整数，配置报告的**默认值**是 `5`；未设置时，服务器为每个可用核心启动一个工作线程
- **系统属性和属性文件键：** `mockserver.nioEventLoopThreadCount`
- **环境变量：** `MOCKSERVER_NIO_EVENT_LOOP_THREAD_COUNT`

### 动作处理线程数

决定渲染响应和转发模板的线程池的大小。其他所有动作都在[工作线程](#事件循环线程数)上运行。设置它会使它在启动警告
`JVM-only settings have no effect in mock-server: [...]` 中被点名。

- **类型** 整数，**默认值** 5 与可用核心数中较大者（六核机器上为 `6`）
- **系统属性和属性文件键：** `mockserver.actionHandlerThreadCount`
- **环境变量：** `MOCKSERVER_ACTION_HANDLER_THREAD_COUNT`

### 最大待处理延迟响应数

在发送响应之前可以同时等待延迟的已匹配请求数量上限：响应或转发的 `delay`、[`globalResponseDelayMillis`](#全局响应延迟) 或混沌延迟。
每个等待中的请求都保存在内存中：面对 10 秒的延迟，每秒 1,000 个请求会使 10,000 个请求在等待。超过上限时，请求会立即得到
`503 Service Unavailable` 和 `Retry-After: 1`。`0` 取消限制，不建议这样做。

- **类型** 整数，**默认值** 基于内存：假定堆除以 64 KB，最多 `100000`（512 MB 的堆约为 8,000；读不到内存限制时为 `1000`）
- **系统属性和属性文件键：** `mockserver.maxPendingDelayedResponses`
- **环境变量：** `MOCKSERVER_MAX_PENDING_DELAYED_RESPONSES`

- 以这种方式被拒绝的请求仍然算作已匹配：它计入期望的 `times`（`once()` 期望就用完了），可能已经消耗了速率限制的配额，且日志中没有它的响应条目。
- 只在等待混沌延迟的转发响应会跳过该延迟，立即发送，因为上游已经被调用过了。
- 延迟的附带动作（后置动作、次级动作、步骤副作用）有各自相同大小的配额；超出后它们被跳过并记录日志，绝不会以 `503` 应答。
- 双向 WebSocket mock 的延迟回复有第三份相同大小的配额，以消息数计。对一条传入消息的回复要么整体发送，要么完全不发：配额已满时，WebSocket 以 `1013`
  （Try Again Later）关闭。在此之前，等待中的延迟回复超过 128 条的连接会停止被读取，直到它们排空，这会使快速的客户端变慢，而不是使其失败。

拒绝最多每 10 秒记录一条 `WARN`，开启[指标](#启用指标)时计入 `mock_server_overload_rejections`（`reason` 为 `delayed_responses`、`delay_skipped`、
`side_actions` 或 `websocket_replies`）；`mock_server_pending_delayed_tasks` 显示有多少在等待。

### 最大排队的模板动作数

可以等待渲染的响应或转发模板数量上限。模板在各自的线程池（[`actionHandlerThreadCount`](#动作处理线程数) 个线程）上渲染，每个等待中的请求都保存在内存中。
超过上限时，使用模板的请求会立即得到 `503 Service Unavailable` 和 `Retry-After: 1`；它仍然算作一次匹配，且日志中没有它的响应条目。`0` 取消限制，不建议这样做。

- **类型** 整数，**默认值** 基于内存，与 [`maxPendingDelayedResponses`](#最大待处理延迟响应数) 相同：最多 `100000`
- **系统属性和属性文件键：** `mockserver.maxQueuedTemplateActions`
- **环境变量：** `MOCKSERVER_MAX_QUEUED_TEMPLATE_ACTIONS`

拒绝最多每 10 秒记录一条 `WARN`，并计入 `mock_server_overload_rejections{reason="template_actions"}`；`mock_server_template_action_queued_tasks` 是队列的长度。
如果在你预期能够处理的负载下出现拒绝，请先简化模板或增加渲染线程，再考虑调高上限。

### 客户端事件循环线程数

为兼容而接受，没有任何作用：转发在[工作线程](#事件循环线程数)上运行。设置它会使它在启动警告 `JVM-only settings have no effect in mock-server: [...]` 中被点名。

- **类型** 整数，**默认值** `5`
- **系统属性和属性文件键：** `mockserver.clientNioEventLoopThreadCount`
- **环境变量：** `MOCKSERVER_CLIENT_NIO_EVENT_LOOP_THREAD_COUNT`

### 客户端 WebSocket 事件循环线程数

为兼容而接受，对服务器没有作用：它的 WebSocket 客户端在[工作线程](#事件循环线程数)上运行。Java 客户端读取同一个属性，用于应答其方法和闭包回调的线程。
设置它会使它在启动警告中被点名。

- **类型** 整数，**默认值** `5`
- **系统属性和属性文件键：** `mockserver.webSocketClientEventLoopThreadCount`
- **环境变量：** `MOCKSERVER_WEB_SOCKET_CLIENT_EVENT_LOOP_THREAD_COUNT`

### 最大 future 超时（毫秒）

任何等待可以持续的最长时间：来自 WebSocket 回调的应答，以及每一次转发，无论 [`maxSocketTimeout`](#最大套接字超时毫秒) 和
[`socketConnectionTimeout`](#最大套接字连接超时毫秒) 怎么设置。先到的那个限制结束等待，因此要让转发等待超过 90 秒，也要调高它。

- **类型** 整数（毫秒），**默认值** `90000`
- **系统属性和属性文件键：** `mockserver.maxFutureTimeout`
- **环境变量：** `MOCKSERVER_MAX_FUTURE_TIMEOUT`
- **类型** 整数（毫秒），**默认值** `90000`
- **系统属性和属性文件键：** `mockserver.maxFutureTimeoutInMillis`
- **环境变量：** `MOCKSERVER_MAX_FUTURE_TIMEOUT_IN_MILLIS`

这两个名称是同一个设置；第二个是 Java API（`Configuration.maxFutureTimeoutInMillis()`）和配置 JSON 中的名称。

### 请求匹配器快速失败

请求匹配器在第一个不匹配的字段处停止。调试不匹配问题时把它设为 `false`：这样每条 `didn't match` 日志事件会列出每个字段，无论是否匹配
（[排查匹配问题](troubleshooting-matching.md)）。最接近匹配的搜索也会比较每个期望的所有字段：最接近的是不同字段最少的期望，其提示指出一个字段并附上 `+N more field(s) differ`；`debugMismatch` 和 `explainUnmatched` 会全部列出。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.matchersFailFast`
- **环境变量：** `MOCKSERVER_MATCHERS_FAIL_FAST`

### 候选索引启用阈值（高级）

针对超大期望集和基准测试的调优旋钮。期望数低于这个值时，匹配按顺序把请求与每个期望比较；达到这个数量后，先用字面方法和路径的索引缩小比较范围。
小于 `2` 的值按 `2` 处理。它在构建请求匹配器时读取，因此在运行中的服务器上更改它不起作用；写在属性文件或环境中的值会被报告为已忽略，并附上应使用的 `-D` 形式。

- **类型** 整数，**默认值** `64`
- **系统属性和属性文件键：** `mockserver.candidateIndexThreshold`
- **环境变量：** 无：只作为系统属性读取

### LLM 对话请求体的最大大小

LLM mock 的对话匹配器（`whenLatestMessageContains`、`whenContainsToolResultFor` 等）为读取消息历史而解析的最大请求体，以字节计。更大的请求体会跳过它们，
并算作不匹配；场景的状态不受影响。超出 16 KiB 到 64 MiB 范围的值，每次读取时都会被调整到较近的边界，并记录一条指明所用值的 `INFO` 条目。

- **类型** 整数（字节），**默认值** `1048576`（1 MiB）
- **系统属性和属性文件键：** `mockserver.maxLlmConversationBodySize`
- **环境变量：** `MOCKSERVER_MAX_LLM_CONVERSATION_BODY_SIZE`

当对话带有非常大的工具结果或很长的历史时请调高它；调低它可以限制一次匹配可能占用的内存。

### 负载生成指标标签

以逗号分隔的自定义标签名，[负载场景](load-injection.md)的 `withLabels(...)` 可以把它们添加到 `mock_server_load_*` Prometheus 指标序列。
Prometheus 在注册指标序列时就固定了它的标签名，因此只有这里列出的名称会出现在其中；其他自定义标签不进入 Prometheus，但仍作为 OpenTelemetry 属性发送。
请在启动时把它设置为你的场景所用的标签，例如 `env,region,team`。

- **类型** 名称列表，**默认值** 空：指标序列只带 `scenario`、`run_id`、`step`、`route`、`method` 和 `status_class`
- **系统属性和属性文件键：** `mockserver.loadGenerationMetricLabels`
- **环境变量：** `MOCKSERVER_LOAD_GENERATION_METRIC_LABELS`

指标序列列表见[可观测性与指标](load-injection.md#可观测性与指标)。

### 连接延迟

接受 TCP 连接后，等待这么多毫秒再从中读取，向客户端展示缓慢的连接建立：它的连接超时、它在延迟下的连接池。

- **类型** 整数（毫秒），**默认值** `0`
- **系统属性和属性文件键：** `mockserver.connectionDelayMillis`
- **环境变量：** `MOCKSERVER_CONNECTION_DELAY_MILLIS`

## 套接字配置

服务器在哪里监听，以及它在套接字上等待多久。

### 服务器端口

服务器监听的端口，或以逗号分隔的多个端口。一个端口提供一切服务：HTTP 和 HTTPS、控制面，以及转发、透明和二进制代理。列出的每个端口都有自己的监听器，
因此 `1080,1081` 可以在一个端口上提供 mock，在另一个上提供透明代理。[运行服务器](running.md)列出了启动它的所有方式。

- **类型** 整数，或以逗号分隔的列表，**默认值** 无：`mock-server run` 需要它；镜像设置 `SERVER_PORT=1080`
- **系统属性和属性文件键：** `mockserver.serverPort`
- **环境变量：** `MOCKSERVER_SERVER_PORT`

在命令行上用 `-p 1080,1081`；Java 启动器传递给 `ClientAndServer.startClientAndServer(...)` 的端口。
[值是如何读取的](#值是如何读取的)给出了这个属性的来源顺序。

### HTTP/3（QUIC）端口

HTTP/3 监听器的 UDP 端口，与 TCP 端口并行；`0` 表示没有。HTTP/3 是实验性的（[HTTP/3](http3.md)）。开启期间，每个 HTTP/1.1 和 HTTP/2 响应都带有一个 `Alt-Svc` 请求头，
把客户端指向它（[`http3AdvertiseAltSvc`](#http3-通告-alt-svc)）。它监听在 [`localBoundIP`](#接受套接字连接的本地绑定-ip) 上，
为空时监听所有地址。

- **类型** 整数，**默认值** `0`（关闭）
- **系统属性和属性文件键：** `mockserver.http3Port`
- **环境变量：** `MOCKSERVER_HTTP3_PORT`

如果端口无法绑定，最常见的原因是另一台服务器被指定了相同的值（并行的测试 fork 共用一个属性文件），服务器不会启动，并用一行说明是哪个端口以及原因。
请给每台服务器各自的端口，或只在需要 HTTP/3 的地方设置它。

### HTTP/3 最大空闲超时

QUIC 连接在这么多毫秒内没有流量后关闭。调高它可以保持长期空闲的 HTTP/3 连接，例如用于服务器发送事件。

- **类型** 整数（毫秒），**默认值** `5000`
- **系统属性和属性文件键：** `mockserver.http3MaxIdleTimeout`
- **环境变量：** `MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT`

### HTTP/3 初始最大数据量

客户端在需要更多流控额度之前，可以通过一个 QUIC 连接（所有流合计）发送多少字节。调低它可以模拟受限的连接，调高它可以支持非常大的请求体。

- **类型** 整数（字节），**默认值** `10000000`（10 MB）
- **系统属性和属性文件键：** `mockserver.http3InitialMaxData`
- **环境变量：** `MOCKSERVER_HTTP3_INITIAL_MAX_DATA`

### HTTP/3 初始最大流数据量（双向）

单个流的同样额度，无论本地还是远程。每个 HTTP/3 请求是一个流，因此这决定在流控介入之前，请求或响应可以有多少在传输中。

- **类型** 整数（字节），**默认值** `1000000`
- **系统属性和属性文件键：** `mockserver.http3InitialMaxStreamDataBidirectional`
- **环境变量：** `MOCKSERVER_HTTP3_INITIAL_MAX_STREAM_DATA_BIDIRECTIONAL`

### HTTP/3 初始最大流数（双向）

一个 QUIC 连接上可以同时打开多少个流，也就是多少个请求。

- **类型** 整数，**默认值** `100`
- **系统属性和属性文件键：** `mockserver.http3InitialMaxStreamsBidirectional`
- **环境变量：** `MOCKSERVER_HTTP3_INITIAL_MAX_STREAMS_BIDIRECTIONAL`

### HTTP/3 QPACK 最大表容量

压缩重复请求头的 QPACK 动态表的大小。`0` 只使用静态表。更大的表能更好地压缩重复的请求头，但每个连接要多占内存。

- **类型** 整数（字节），**默认值** `0`（仅静态表）
- **系统属性和属性文件键：** `mockserver.http3QpackMaxTableCapacity`
- **环境变量：** `MOCKSERVER_HTTP3_QPACK_MAX_TABLE_CAPACITY`

### HTTP/3 alt-svc 最大存活时间

`Alt-Svc` 请求头的 `ma`（max-age），以秒计：客户端记住 HTTP/3 端口多久之后再重新查找。仅在设置了 `http3Port` 且 [`http3AdvertiseAltSvc`](#http3-通告-alt-svc) 开启时使用。

- **类型** 整数（秒），**默认值** `86400`（24 小时）
- **系统属性和属性文件键：** `mockserver.http3AltSvcMaxAge`
- **环境变量：** `MOCKSERVER_HTTP3_ALT_SVC_MAX_AGE`

### HTTP/3 通告 alt-svc

在 HTTP/1.1 和 HTTP/2 响应中添加指向 HTTP/3 端口的 `Alt-Svc` 请求头，使有能力的客户端转向 QUIC，并在失败时回退。`false` 为直接拨号的客户端保留 HTTP/3，而不通告它。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.http3AdvertiseAltSvc`
- **环境变量：** `MOCKSERVER_HTTP3_ADVERTISE_ALT_SVC`

### 启用 HTTP/3 CONNECT-UDP（MASQUE）

把 HTTP/3 监听器变成 CONNECT-UDP 中继（MASQUE，RFC 9298）：它通告 `SETTINGS_ENABLE_CONNECT_PROTOCOL`（RFC 9220），对于带有 `:protocol=connect-udp` 的扩展 `CONNECT`，
会向目标打开一个 UDP 套接字并双向中继数据报。其他 HTTP/3 请求不受影响。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.http3ConnectUdpEnabled`
- **环境变量：** `MOCKSERVER_HTTP3_CONNECT_UDP_ENABLED`

> [!CAUTION]
> 中继可以到达服务器所能到达的任何 UDP 主机和端口，包括私有网络、回环和云元数据地址（`169.254.169.254`）。请用
> [`http3ConnectUdpAllowedTargets`](#http3-connect-udpmasque允许的目标)
> 或 [`forwardProxyBlockPrivateNetworks`](#阻止转发到私有网络ssrf-防护) 加以限制，后者在这里像对转发请求一样阻止这些目标，
> 并且绝不要把中继端口暴露给不受信任的客户端。

### HTTP/3 CONNECT-UDP（MASQUE）允许的目标

CONNECT-UDP 中继可以到达的目标，以逗号分隔，写成 `host` 或 `host:port`（IPv6 字面量放在方括号中：`[::1]:53`）。匹配是精确的且忽略大小写；不带端口的条目允许所有端口。
对任何其他目标的请求得到 `403`，且不会中继任何内容。为空表示允许所有目标，仍受 `forwardProxyBlockPrivateNetworks` 约束。

- **类型** 列表，**默认值** 空：所有目标
- **系统属性和属性文件键：** `mockserver.http3ConnectUdpAllowedTargets`
- **环境变量：** `MOCKSERVER_HTTP3_CONNECT_UDP_ALLOWED_TARGETS`

例如 `-Dmockserver.http3ConnectUdpAllowedTargets="dns.example.com:53,[::1]:9090"`。

### 最大套接字超时（毫秒）

转发等待上游响应第一个字节的时间（毫秒），以及被代理的 WebSocket 升级等待上游握手的时间；超过后，客户端得到 `502 Bad Gateway`，上游连接被关闭。
每次等待还受 [`maxFutureTimeout`](#最大-future-超时毫秒)（默认 90 秒）限制，因此要等待更久，两者都要调高：推理型 LLM 在输出第一个 token 之前可能需要几分钟。
`0` 关闭这个超时，停滞的转发随后在 `maxFutureTimeout` 时以 `502` 结束。

- **类型** 整数（毫秒），**默认值** `20000`
- **系统属性和属性文件键：** `mockserver.maxSocketTimeout`
- **环境变量：** `MOCKSERVER_MAX_SOCKET_TIMEOUT`
- **类型** 整数（毫秒），**默认值** `20000`
- **系统属性和属性文件键：** `mockserver.maxSocketTimeoutInMillis`
- **环境变量：** `MOCKSERVER_MAX_SOCKET_TIMEOUT_IN_MILLIS`

这两个名称是同一个设置；第二个是 Java API 和配置 JSON 中的名称。

### 最大套接字连接超时（毫秒）

服务器允许打开一个连接的时间（毫秒），包括它的 TLS 握手：入站 HTTPS 和服务器终结的 `CONNECT` 隧道，以及服务器转发 HTTP、二进制或 WebSocket（`wss`）流量时到上游的出站 TLS。
入站握手会得到两次这个时间，一次用于接收客户端的 ClientHello 并为它生成证书，另一次用于其余部分，因此客户端最多可以让握手保持打开两倍于该值的时间。
为防范缓慢或恶意的客户端，可以调低它。对入站握手，`0` 或更小的值表示 10 秒。

- **类型** 整数（毫秒），**默认值** `20000`
- **系统属性和属性文件键：** `mockserver.socketConnectionTimeout`
- **环境变量：** `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT`
- **类型** 整数（毫秒），**默认值** `20000`
- **系统属性和属性文件键：** `mockserver.socketConnectionTimeoutInMillis`
- **环境变量：** `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT_IN_MILLIS`

这两个名称是同一个设置；第二个是 Java API 和配置 JSON 中的名称。

### 响应后始终关闭套接字连接

在每个响应之后关闭连接。否则，只有请求要求时（`Connection: close`）连接才会关闭。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.alwaysCloseSocketConnections`
- **环境变量：** `MOCKSERVER_ALWAYS_CLOSE_SOCKET_CONNECTIONS`

### 接受套接字连接的本地绑定 IP

每个监听器绑定的本地地址：HTTP(S) 端口、[DNS 端口](#dns-端口)和 [HTTP/3 端口](#http3quic端口)。`127.0.0.1` 使服务器不暴露在网络上。为空则绑定所有地址，与 `0.0.0.0` 相同。

- **类型** 字符串（IP 地址），**默认值** 空：所有地址
- **系统属性和属性文件键：** `mockserver.localBoundIP`
- **环境变量：** `MOCKSERVER_LOCAL_BOUND_IP`

计划在未来的主版本中把默认值改为 `127.0.0.1`。在你设置它之前，服务器在启动时记录一条说明此事的警告；把它设为任一值，既能保留你想要的行为，也能消除警告。
在容器中，或在其他机器必须访问服务器的任何地方，请设置 `MOCKSERVER_LOCAL_BOUND_IP=0.0.0.0`。

## HTTP 请求解析配置

服务器如何读取请求、接受多少内容，以及对不匹配任何期望的请求如何处理。

### 精确匹配大小写

默认情况下，方法、路径和正则请求体的匹配不区分大小写，因此针对 `/Inventory` 的期望会匹配对 `/inventory` 的请求。开启后，它们只在大小写相同时才匹配，
响应验证中的原因短语也一样。纯字符串请求体始终区分大小写。请求头名称和值、Cookie 和查询参数始终不区分大小写。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.matchExactCase`
- **环境变量：** `MOCKSERVER_MATCH_EXACT_CASE`

### HTTP 请求起始行的最大长度

HTTP/1.1 请求行的最大长度，以字节计：方法、带查询的 URL 和协议。更长的请求行会得到 `414 Request-URI Too Long`，连接被关闭，不进行任何匹配。
它还限制分块请求体中每一行块大小；无论取何值，等待中的块大小行超过 8 KiB 都会得到 `400` 并关闭连接。HTTP/2 和 HTTP/3 把 URL 与请求头一起计算，
对照 [`maxHeaderSize`](#http-请求头的最大大小)。

- **类型** 整数（字节），**默认值** `65536`（64 KB）
- **系统属性和属性文件键：** `mockserver.maxInitialLineLength`
- **环境变量：** `MOCKSERVER_MAX_INITIAL_LINE_LENGTH`

`2147483647` 取消限制，这会让永不结束其请求行的客户端占用内存；`0` 或更小的值按 `1` 处理。Web 服务器和负载均衡器通常接受 8 到 16 KB。
计划在未来的主版本中把默认值改为 `8192`；在你设置它之前，服务器在启动时记录一条说明此事的警告。

### HTTP 请求头的最大大小

请求头的总大小上限，以字节计，适用于 HTTP/1.1、HTTP/2 和 HTTP/3。更大的请求会被拒绝，不进行任何匹配：

- **HTTP/1.1：** `431 Request Header Fields Too Large`，并关闭连接。
- **HTTP/2：** 该流得到 `431`，然后被重置；其他请求继续。按发送时（压缩后）的大小超出限制四分之一以上的请求头会关闭连接。
- **HTTP/3：** 连接以 `H3_EXCESSIVE_LOAD` 关闭，没有 `431`。

- **类型** 整数（字节），**默认值** `262144`（256 KB）
- **系统属性和属性文件键：** `mockserver.maxHeaderSize`
- **环境变量：** `MOCKSERVER_MAX_HEADER_SIZE`

- HTTP/2 和 HTTP/3 按解压后每个请求头的名称和值再加 32 字节计算，其中包括方法、主机和 URL；长 URL 或许多小请求头在这里更快达到限制。服务器在这些客户端连接时告知它们这个限制，
  有些客户端不会发送更大的请求。
- 它们的尾部（trailers）与请求头一样受限：在 HTTP/2 上流被重置（经隧道时，如果响应尚未开始，则在 `431` 之后），在 HTTP/3 上连接以 `H3_EXCESSIVE_LOAD` 关闭。
  分块 HTTP/1.1 请求体之后的尾部同样受限；无论取何值，等待中的尾部超过 8 KiB 都会得到 `400` 并关闭连接。
- 它还限制服务器在转发时从上游读取的内容：HTTP/1.1 和 HTTP/2 上响应的请求头和尾部、上游代理对 `CONNECT` 的回复
  （[`forwardHttpsProxy`](#转发请求的-https-代理)），以及对被代理 WebSocket 握手的回复。超出后客户端得到 `502`，原因作为响应体
  （例如 `upstream response headers are larger than maxHeaderSize (262144 bytes)`），并在 `WARN` 级别记录一次。mock 的响应不受限制。
- 服务器接受的请求即使上游允许的更少，也会被转发，上游的回答（通常是 `431`）会被原样传回。

`2147483647` 取消限制；`0` 或更小的值按 `1` 处理。Web 服务器和负载均衡器通常接受 8 到 64 KB。`8192` 在所有协议上把请求头限制为 8 KB。
计划在未来的主版本中把默认值改为 `16384`；在你设置它之前，服务器在启动时记录一条说明此事的警告。

### HTTP 请求块的最大大小

HTTP/1.1 解码器一次交出的请求体片段的最大大小，以字节计；它不限制请求体本身的大小。

- **类型** 整数（字节），**默认值** `2147483647`
- **系统属性和属性文件键：** `mockserver.maxChunkSize`
- **环境变量：** `MOCKSERVER_MAX_CHUNK_SIZE`

计划在未来的主版本中把默认值改为 `16384`；在你设置它之前，服务器在启动时记录一条说明此事的警告。

### 入站请求体的最大大小

服务器在 HTTP/1.1 和 HTTP/2 上接受的请求体上限，以字节计；它保护服务器免受无休止上传的客户端的影响。更大的请求在 HTTP/1.1 上得到 `413 Payload Too Large`，
在 HTTP/2 上则是流被重置。当连接在 `413` 之后关闭时（请求要求如此，或其请求体已开始），服务器会读取并丢弃其余内容最多 5 秒，
这样先发送完整个请求体再读取的客户端会看到 `413`，而不是连接重置。

- **类型** 整数（字节），**默认值** `10485760`（10 MiB）
- **系统属性和属性文件键：** `mockserver.maxRequestBodySize`
- **环境变量：** `MOCKSERVER_MAX_REQUEST_BODY_SIZE`

- 经 `CONNECT` 隧道时，它还限制解压后的流式响应可以有多少等待客户端读取；超出后流停止，客户端得到不完整的响应。
- 当 [`binaryMessageFraming`](#二进制消息分帧) 指定了某个协议时，它是服务器在其余部分到达期间所保存的最大二进制消息；声明了更长消息的连接会被关闭。
- `0` 或更小的值按 `1` 处理：它从不表示“不限制”。只有在要 mock 大型上传时才调高它；同时有许多大型上传会占用内存。

### gRPC 消息的最大大小

单个已解码 gRPC 消息的上限，以字节计。更大的请求消息会得到 `grpc-status: 8`（`RESOURCE_EXHAUSTED`），这是 gRPC 用于消息过大的状态。该限制在解压期间也有效，
因此小的压缩消息不能膨胀到超过它。它适用于每条消息，而 [`maxRequestBodySize`](#入站请求体的最大大小) 限制整个请求体，请求体中可以包含多条消息。

- **类型** 整数（字节），**默认值** `4194304`（4 MiB，与 gRPC 自己的服务器相同）
- **系统属性和属性文件键：** `mockserver.maxGrpcMessageSize`
- **环境变量：** `MOCKSERVER_MAX_GRPC_MESSAGE_SIZE`

### 上游响应体的最大大小

服务器在转发或代理时从上游接受的响应体上限，以字节计。

- **类型** 整数（字节），**默认值** `52428800`（50 MiB）
- **系统属性和属性文件键：** `mockserver.maxResponseBodySize`
- **环境变量：** `MOCKSERVER_MAX_RESPONSE_BODY_SIZE`

流式响应（`text/event-stream` 等）一到达就传给客户端，因此它的总大小不受限制；这个设置限制的是，在客户端比上游慢时，解压后的响应可以有多少在等待。
只有当客户端取走了几乎所有等待的数据时，服务器才会从上游读取更多，因此慢速客户端会拖住上游；只有一次读取就解压到接近上限的响应（例如压缩炸弹）才会被停止，
客户端得到不完整的响应。等待慢速客户端的时间不计入 [`streamIdleTimeoutSeconds`](#流式响应空闲超时)。服务器不解压的编码（例如编码列表）的流式响应，
会保持编码状态原样传递。`0` 或更小的值按 `1` 处理。

### 正则匹配超时

匹配期间一个正则表达式可以运行的最长时间，以毫秒计。失控的模式，例如对长输入的 `(a+)+b`，会被算作不匹配并记录一条 `WARN`，因此无论期望还是请求都不会使服务器停滞。
`0` 或更小的值关闭这项保护。

- **类型** 整数（毫秒），**默认值** `5000`
- **系统属性和属性文件键：** `mockserver.regexMatchingTimeoutMillis`
- **环境变量：** `MOCKSERVER_REGEX_MATCHING_TIMEOUT_MILLIS`

这项保护在共享的执行器上运行每个正则并等待它，每个请求、每个匹配器、每个正则都有一次交接。`0` 让它们内联运行，对含有许多正则的匹配器明显更快，
但只有在模式和输入都可信时才安全：一个失控的模式随后会阻塞一个工作线程。没有按模式的开关，因为即使很短的模式也可能失控。

### XPath 匹配超时

匹配期间，一个 XPath 表达式针对 XML 请求体可以运行的最长时间，以毫秒计。超出后，该匹配器被算作不匹配，并记录一条 `WARN`。`0` 或更小的值关闭这项保护。

- **类型** 整数（毫秒），**默认值** `5000`
- **系统属性和属性文件键：** `mockserver.xpathMatchingTimeoutMillis`
- **环境变量：** `MOCKSERVER_XPATH_MATCHING_TIMEOUT_MILLIS`

### 自定义 JSON 请求体匹配器

自定义 JsonUnit 匹配器（用于 JSON 请求体中的 `${json-unit.matches:name}` 占位符）提供者的类名。服务器不加载 Java 类，因此该设置被接受但没有任何作用：JSON 请求体使用 JsonUnit 内置的占位符。仅在启动时设置：`PUT /mockserver/configuration` 和客户端的 `updateConfiguration` 不会更改它，并会记录一条警告；该值仍可通过 `GET /mockserver/configuration` 读取。

- **类型** 字符串（类名），**默认值** 空
- **系统属性和属性文件键：** `mockserver.customJsonUnitMatchersClass`
- **环境变量：** `MOCKSERVER_CUSTOM_JSON_UNIT_MATCHERS_CLASS`

### JSON Schema 远程 \$ref 解析

允许 JSON Schema 请求体匹配器获取远程 `$ref`（`http`、`https`、`file`、`jar`）。它默认关闭，因为带有 `"$ref": "https://attacker.example/evil.json"` 的模式
会使服务器在每次请求与它匹配时发出一个请求（服务器端请求伪造）。内联定义和本地的 `#/...` 引用无论如何都有效。只有在你控制每一个 `$ref` 时才开启它。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.jsonSchemaAllowRemoteRefs`
- **环境变量：** 无：只作为系统属性读取

它只作为系统属性读取，即 `-Dmockserver.jsonSchemaAllowRemoteRefs=true`；写在属性文件或环境中时会被报告为已忽略。

### 在未匹配的响应上附加不匹配诊断

当没有任何期望匹配请求时，它的 `404` 带有完整的最接近匹配诊断：一个 `x-mockserver-closest-match` 请求头，以及一个 JSON 响应体，指出最接近的期望和每个不同的字段。
请在调试时使用；它会向发送请求的人显示期望的内容。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.attachMismatchDiagnosticToResponse`
- **环境变量：** `MOCKSERVER_ATTACH_MISMATCH_DIAGNOSTIC_TO_RESPONSE`

它独立于[最接近匹配提示](#未匹配响应上的最接近匹配提示)：两者都开启时，`404` 同时带有两个请求头。

### 未匹配响应上的最接近匹配提示

当没有任何期望匹配请求时，它的 `404` 带有一个 `x-mockserver-closest-match-hint` 请求头，指出最接近的期望和第一个不同的字段，
这样响应本身就能说明某个 mock 为什么没有匹配。该请求头长度有限且不增加响应体，因此它很少暴露期望的内容。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.closestMatchHintEnabled`
- **环境变量：** `MOCKSERVER_CLOSEST_MATCH_HINT_ENABLED`

针对库存服务第 42 项的一个期望：

```json expectation
{
  "id": "inventory-42",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}" }
}
```

对第 41 项的请求得到 `404`，提示说明了原因：

```bash status=404
curl -s -o /dev/null -D - http://localhost:1080/inventory/41 | grep -i closest-match-hint
```

```text
x-mockserver-closest-match-hint: expectation inventory-42: path did not match (  string or regex match failed expected:     /inventory/42    found:     /inventory/41 )
```

搜索是有界的，使大量未匹配请求的洪流仍然开销很小：它最多检查按服务顺序排列的前 1,000 个期望，并为每个方法和路径记住答案，直到期望发生变化。期望更多时，
提示以 `; only the first 1000 expectations were checked` 结尾，诊断响应体带有 `"truncated": true` 和 `expectationsChecked`。当测试要逐字节断言未匹配的 `404` 时，请关闭提示。

### 静态文件目录

当 `GET` 或 `HEAD` 请求没有匹配任何期望且未被代理时，服务器从该目录提供文件：`/assets/site.css` 由目录中的 `assets/site.css` 应答，
其 `Content-Type` 来自扩展名（未知时为 `application/octet-stream`），以 `/` 结尾的路径得到该文件夹的 `index.html`。`HEAD` 得到请求头和 `Content-Length`，没有响应体。

- **类型** 字符串（目录），**默认值** 空：关闭
- **系统属性和属性文件键：** `mockserver.staticFilesDirectory`
- **环境变量：** `MOCKSERVER_STATIC_FILES_DIRECTORY`

- 期望始终优先。缺失的文件、文件夹、其他方法、`/mockserver/` 下的路径，或超过 50 MiB 的文件，得到通常的 `404`。
- 文件在它们自己的小型线程池上读取，与 `FILE` 响应体共用，因此缓慢的读取不会拖住任何其他东西。等待中的读取超过 1,000 个时，后续请求得到带有 `Retry-After: 1` 的
  `503 Service Unavailable`，最多每 10 秒记录一次，并计入 `mock_server_overload_rejections{reason="static_files"}`。
- 由请求选择文件，因此只提供目录内的普通路径：带有 `..`、编码或双重编码的分隔符、反斜杠、盘符或控制字符的路径会被拒绝，隐藏名称（`.env`、`.git`）
  和指向目录之外的符号链接也一样。绝不列出文件夹。只把它指向任何能访问服务器的人都可以读取的文件。
- 它在启动前设置：`PUT /mockserver/configuration` 会忽略它并给出警告。启动时目录缺失会记录一条警告，未匹配的请求得到 `404`。

### 阻止转发到私有网络（SSRF 防护）

拒绝向回环、链路本地、RFC 1918 私有、IPv6 唯一本地、运营商级 NAT（`100.64.0.0/10`，Tailscale 使用）和云元数据地址（`169.254.169.254`）发送请求，
这样能创建期望的人就无法通过服务器访问内部系统（服务器端请求伪造）。被拒绝的 HTTP 请求得到 `502 Bad Gateway`，被拒绝的二进制或 WebSocket 连接被关闭，并有一条警告指出该地址。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.forwardProxyBlockPrivateNetworks`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS`

它适用于服务器发送的一切：

- 每个转发动作：`httpForward`、转发模板、带回退的转发、校验型转发、被覆盖的转发请求、类和对象的转发回调；
- 它代理的未匹配请求，无论是发往客户端指定的目的地、发往 [`proxyRemoteHost`](#代理远程主机) 还是发往 [`proxyPass`](#proxypass-映射) 目标；
  二进制转发；WebSocket 代理；[CONNECT-UDP 中继](#启用-http3-connect-udpmasque)；
- 前置动作、后置动作和步骤的 webhook（不发送；带有 `FAIL_FAST` 的阻塞 webhook 使响应变为 `502`，带有 `BEST_EFFORT` 时响应照常进行）；
- 负载场景的请求（不发送，计为失败，错误类型为 `blocked`，每次运行一条警告）；
- 漂移告警 webhook（[`driftAlertWebhookUrl`](#漂移检测)）；
- 调用你所指定服务的 MCP 工具（`run_contract_test`、`run_resiliency_test`、`run_mcp_contract_test`），它们随后返回指明该地址的错误，且不跟随重定向；
- 从 URL 获取 OpenAPI 规范、它的远程 `$ref` 以及途中的每一次重定向；被拒绝的获取会使该规范失败，并给出指明该地址的消息。每台服务器对它所加载的规范应用自己的值。

服务器经由其发送的上游代理（[`forwardHttpProxy`](#转发请求的-http-代理) 等）不被检查；检查的是它们背后的目的地。经 `forwardHttpsProxy` 或
`forwardSocksProxy` 时，目的地名称仍在服务器运行的地方查询，因此无法解析的名称会被拒绝；经 `forwardHttpProxy` 时，`Host` 请求头也会被检查。
没有上游代理时，服务器连接到它所检查的那个地址，因此 DNS 应答在其间发生变化的名称（DNS 重绑定）无法到达被阻止的地址。你配置的目标，例如 `proxyRemoteHost`，也会被检查：
如果服务器本身必须代理到私有地址，请不要开启它。

未匹配的请求，其 `Host` 用服务器不认作自己的名称（例如 Compose 或 Kubernetes 的服务名）来称呼服务器时，会被当作要代理的请求，开启此项后它得到 `502` 和一条警告，因为该名称解析为私有地址。
请把该名称加入 [`noProxyHosts`](#绕过代理的主机)，或者当服务器不是代理时，把 [`attemptToProxyIfNoMatchingExpectation`](#没有匹配期望时尝试代理请求)
设为 `false`，以便得到 `404`。

它在启动时固定：`PUT /mockserver/configuration` 会忽略不同的值并给出警告，因此 API 的调用者无法把它关闭。它默认关闭，因为 mock 最常用来替代 localhost、Docker 网络或
Kubernetes 服务地址上的服务；在不受信任的调用者可以创建期望的地方请开启它。计划在未来的主版本中把默认值改为 `true`；在你设置它之前，服务器在启动时记录一条说明此事的警告，
所以如果你要转发到这类地址，请设为 `false`。

### 允许转发到的主机

服务器可以向其发送请求的唯一主机。向任何其他主机的转发、代理请求、重放请求或 webhook 都会被拒绝，方式与
[`forwardProxyBlockPrivateNetworks`](#阻止转发到私有网络ssrf-防护) 拒绝它们的方式相同，凡是适用的地方都包括在内，通过 URL 获取 OpenAPI 也是
（来自文件或类路径的规范不受影响）。

- **类型** 列表，**默认值** 空：所有主机
- **系统属性和属性文件键：** `mockserver.forwardProxyAllowedHosts`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_ALLOWED_HOSTS`

以逗号分隔的列表，其中的项可以是：

- 主机名，例如 `api.example.com`，精确匹配，忽略大小写和结尾的点；
- 域，`*.example.com` 或 `.example.com`，匹配 `example.com` 及其下的每个名称；
- IP 地址，例如 `203.0.113.7`，以及 CIDR 块，例如 `10.0.0.0/8` 或 `fd00::/8`，既与以地址给出的目标匹配，也与名称解析到的地址匹配。写成 IPv6 的 IPv4 地址
  （`::ffff:10.1.2.3`、`::10.1.2.3`）按 IPv4 匹配。

当服务器自己建立连接时（转发、代理、webhook、二进制和 WebSocket 代理、CONNECT-UDP），它连接到自己检查过的那个地址，这就挫败了 DNS 重绑定。这项保护在以下情形不成立：
经由上游代理（它自己解析名称）；MCP 工具和 OpenAPI 获取（它们为连接而再次查询名称）；以及列表中只有名称时，因为此时名称不会被解析后再检查。

同时在这个列表和 [`forwardProxyDeniedHosts`](#禁止转发到的主机) 中的主机会被拒绝。主机必须同时通过两个列表和 `forwardProxyBlockPrivateNetworks`。
该列表在启动时固定（`PUT` 不能放宽它），不属于上述任何形式的条目在设置时会被拒绝；如果有一个通过其他方式进入，则每个目标都会被拒绝，直到它被修正。
示例：`api.example.com,*.partner.example,203.0.113.0/24`。

### 禁止转发到的主机

服务器不得向其发送请求的主机，形式与 [`forwardProxyAllowedHosts`](#允许转发到的主机) 相同；列出的主机即使允许列表中有它也会被拒绝。在启动时固定。

- **类型** 列表，**默认值** 空：没有主机
- **系统属性和属性文件键：** `mockserver.forwardProxyDeniedHosts`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_DENIED_HOSTS`

CIDR 块也会拒绝解析到其中的名称，这能挡住指向内部地址的名称：`10.0.0.0/8,169.254.169.254`。列出的名称只拒绝该名称，而不拒绝它的地址。含有任何回环地址
（`127.0.0.0/8`、`::1`）的列表会拒绝服务器所在机器的所有地址：整个 `127.0.0.0/8`、`::1`、`0.0.0.0` 和 `::`。要一次拒绝所有私有和元数据地址，请使用
[`forwardProxyBlockPrivateNetworks`](#阻止转发到私有网络ssrf-防护)。

### 把分号当作查询参数分隔符

在 `&` 之外，也在 `;` 处拆分查询字符串。关闭后，`;` 是值的一部分。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.useSemicolonAsQueryParameterSeparator`
- **环境变量：** `MOCKSERVER_USE_SEMICOLON_AS_QUERY_PARAMETER_SEPARATOR`

### 启动预热

开始监听后，服务器立即在后台向自己发送一个请求，这样首次请求的一次性开销就落在这个请求上，而不是你的第一个测试或就绪探测上。它从不延迟启动。
在服务器不得连接自身的地方请关闭它。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.startupWarmup`
- **环境变量：** `MOCKSERVER_STARTUP_WARMUP`

### 假定所有请求都是 HTTP

服务器读取每个连接的最初几个字节，来判断它承载什么：HTTP、TLS、SOCKS、HTTP/2，或其他任何内容（按二进制处理）。开启后，其他任何内容都被当作 HTTP 读取。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.assumeAllRequestsAreHttp`
- **环境变量：** `MOCKSERVER_ASSUME_ALL_REQUESTS_ARE_HTTP`

**判定。** 不可能是上述任何协议开头的字节会立即得到判定，无论多少。仍有可能的字节（只有 `GET`）最多等待一秒以获取其余部分。连接一旦成为二进制，就保持二进制，TLS 握手除外。

**二进制消息**如果匹配某个二进制期望，就由它应答。当服务器正在代理该连接时，其他每条消息都原样转发（关闭
[`matchBinaryExpectationsWhenProxying`](#代理时匹配二进制期望) 时，每条消息都是如此）。否则，未匹配的消息得到文本
`unknown message format, only HTTP requests are supported for mocking or HTTP & binary requests for proxying, but request is not being proxied and request is not valid
HTTP`，并且连接被关闭。

**什么算作一条消息。** 除非 [`binaryMessageFraming`](#二进制消息分帧) 指定了协议，否则服务器看不出消息在哪里结束，因此它一次取走能读到的一切，最多 256 KiB，
无论这包含多少次网络读取或 TLS 记录。由小消息组成、之后跟着一条较大消息（几 KB 的查询或结果）的会话，会逐条消息地匹配，明文和 TLS 上都是如此，
并且在 TLS 上，单个记录的消息（最多约 16 KiB）总是被整条匹配。但是：

- 随时间到达的消息会被分段匹配，其中没有一段有对应的期望：超过 256 KiB 的任何消息；在 TLS 上，由并非同时到达的多个记录组成的消息；在明文上，分多步写入或
  以带间隔的数据包送达的消息。在客户端与服务器同机时，测量中 TLS 上最多 16,000 字节、明文上最多 40,000 字节的消息总是完整的；跨网络时，大于一个数据包（约 1,400 字节）的明文消息可能被拆分；
- 不等待回复而背靠背发送的消息，如果同时到达，就被当作一条匹配，就像它们一次写入时那样，TLS 记录也包括在内：请给一个期望提供它们的所有字节，并以所有回复作答。

**没有回复的消息**需要一个响应不含数据的二进制期望（`"binaryResponse": {}`，或空的 `binaryData`，返回时不带 `binaryData`）：服务器什么也不写，并保持连接打开。
完全没有期望的消息会得到“unknown message format”文本并关闭连接，这对 PostgreSQL 的 `Terminate` 这类消息是无害的。

**延迟。** 二进制响应可以带有 `delay`。一个连接上的回复保持它们所应答消息的顺序，因此回复要等待之前每一个延迟的回复；未匹配的消息只在它们之后才被应答，其连接才被关闭。
不读取回复的客户端，在有 32 KiB 回复在等它时就不再被读取，与转发时相同：不会丢弃任何内容，只是它的写入停滞。

**中途切换到 TLS。** 以明文开始、随后在同一连接上切换到 TLS 的协议可以被 mock。以 PostgreSQL 为例：用字节 `S` 应答 8 字节的 `SSLRequest`（`00 00 00 08 04 d2 16 2f`），
当客户端开始握手时，服务器用自己的证书应答，所用 TLS 设置与任何连接相同，然后把解密后的消息与二进制期望匹配，并通过 TLS 回复。应答 `N` 则连接保持明文。
握手靠它最初的六个字节识别，因此开头像 ClientHello 的明文消息会被当作握手，而可能是握手开头的一到五字节的消息（最可能是单独的 `0x16`）最多等待一秒。
在代理而非 mock 时，服务器仍然自己应答握手，并通过新的 TLS 连接转发每条解密后的消息，期望在每个连接上都收到升级请求的服务器不会接受这样做。

### 二进制消息分帧

服务器在匹配、转发或记录每条消息之前，如何把二进制连接切分成消息。`RAW` 把一次到达的内容读作一条消息（[见上文](#假定所有请求都是-http)）。
指定协议后，服务器就能从消息本身读出每条消息的结尾。

- **类型** `RAW`、`POSTGRESQL`、`MYSQL`、`REDIS` 或 `LENGTH_PREFIX`，不区分大小写；其他值会记录一次并按 `RAW` 读取，**默认值** `RAW`
- **系统属性和属性文件键：** `mockserver.binaryMessageFraming`
- **环境变量：** `MOCKSERVER_BINARY_MESSAGE_FRAMING`

- `POSTGRESQL`：每条消息自带的长度（启动消息、`SSLRequest`、`GSSENCRequest` 和 `CancelRequest` 没有类型字节；之后的每条消息都有）。
- `MYSQL`：每个数据包开头的 3 字节长度。16 MiB 或更大的负载，作为若干完整数据包和一个较短的最后数据包发送，算作带有全部头部的一条消息。MySQL 服务器先开口说话，
  因此本服务器只能代理 MySQL，不能单独 mock 它：在有转发目标的连接上（端口转发、透明代理、PROXY 协议）设置
  [`forwardBinaryServerFirstWaitMillis`](#转发二进制时服务器先说话的等待)（例如 `250`），服务器就会打开上游、中继它的问候，并对客户端的数据包分帧，
  使每个数据包都可以由期望应答或被转发。
- `REDIS`：一个完整的 RESP2 或 RESP3 值及其包含的一切（命令是批量字符串的数组），或一行内联命令，例如 `PING`；最多嵌套 64 层。
- `LENGTH_PREFIX`：由你用下面四个设置描述的长度字段，适用于每条消息以其长度开头的协议：Thrift 的 framed 传输、MongoDB 的线路协议、TCP 上的 DNS、许多自研协议。

对其中任何一种：

- 消息无论如何到达都被整条匹配：分步到达、分数据包到达、跨多个 TLS 记录、超过 256 KiB；
- 一起发送的消息（`Parse`、`Bind`、`Execute`、`Sync` 的扩展查询批次；流水线化的 Redis 命令）被逐条匹配，每条都需要自己的期望（没有回复的消息用一个响应为空的期望），
  它们的回复按顺序写出；
- 它从第一个字节起，在明文和 TLS 上都有效。中途的握手只在消息可能开始的地方被识别：PostgreSQL 在 `SSLRequest` 之后，MySQL 只在 `SSLRequest` 数据包之后，
  Redis 和长度前缀在任何消息边界；消息内部的字节绝不会被当作握手；
- 它适用于被代理的连接，其中每条消息各自被匹配或转发。来自上游的回复随到随中继；使用 `POSTGRESQL` 时，服务器跟随它们只是为了知道每个回复在哪里结束，
  如果上游发送了 PostgreSQL 不允许的长度，它会记录一条警告并原样中继其余内容。

一条消息最多为 [`maxRequestBodySize`](#入站请求体的最大大小) 字节。声明了更长消息、或违反协议的连接（PostgreSQL 长度低于最小值、MySQL 续包乱序、
Redis 值缺少类型字节或 CRLF 或嵌套过深、长度前缀短于它必须统计的内容）会被立即关闭并给出警告。连接关闭时仍不完整的消息会被丢弃。
该设置涵盖每个端口上的每个二进制连接，因此请在只提供一种协议的服务器上使用它；它在连接被判定为二进制时读取。

### 二进制消息长度前缀字节数

使用 `LENGTH_PREFIX` 分帧时，长度字段的宽度：1、2、4 或 8 字节，按无符号数读取。其他值会记录一次并按 `4` 读取。

- **类型** 整数，**默认值** `4`
- **系统属性和属性文件键：** `mockserver.binaryMessageLengthPrefixBytes`
- **环境变量：** `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTES`

### 二进制消息长度前缀字节序

使用 `LENGTH_PREFIX` 分帧时，长度字段的字节序：`BIG_ENDIAN`（网络字节序）或 `LITTLE_ENDIAN`，不区分大小写。其他值会记录一次并按 `BIG_ENDIAN` 读取。

- **类型** 字符串，**默认值** `BIG_ENDIAN`
- **系统属性和属性文件键：** `mockserver.binaryMessageLengthPrefixByteOrder`
- **环境变量：** `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTE_ORDER`

### 二进制消息长度前缀偏移

使用 `LENGTH_PREFIX` 分帧时，长度字段之前有多少字节，例如类型字节或魔数；它们属于被匹配的消息的一部分。负值或非数字的值会记录一次并按 `0` 读取。

- **类型** 整数（字节），**默认值** `0`
- **系统属性和属性文件键：** `mockserver.binaryMessageLengthPrefixOffset`
- **环境变量：** `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_OFFSET`

### 二进制消息长度是否包含前缀

使用 `LENGTH_PREFIX` 分帧时，长度统计的是整条消息，包括字段之前的字节和字段本身（`true`，MongoDB 的做法），还是只统计字段之后的内容（`false`，Thrift 的 framed 传输和 TCP 上的 DNS 的做法）。
短于消息体之前字节数的整条消息长度会关闭连接。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.binaryMessageLengthIncludesPrefix`
- **环境变量：** `MOCKSERVER_BINARY_MESSAGE_LENGTH_INCLUDES_PREFIX`

### 启用 HTTP/2

关闭后，服务器不在 TLS ALPN 中提供 `h2`，也不接受 `h2c` 升级，因此 HTTP/2 客户端回退到 HTTP/1.1：这是无需修改客户端就能在 HTTP/1.1 上测试它的一种方法。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.http2Enabled`
- **环境变量：** `MOCKSERVER_HTTP2_ENABLED`

### 启用 gRPC 双向流

在 HTTP/2 和 HTTP/3 上，根据已加载描述符中双向流式 gRPC 方法的期望来应答它们。关闭后，针对这类方法的期望回答 `501`，并附带
`gRPC bidi streaming requires the multiplex pipeline (grpcBidiStreamingEnabled=true)`。一元方法和服务器流式方法无论如何都能工作。它需要加载了描述符的 [gRPC](#grpc-配置)。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.grpcBidiStreamingEnabled`
- **环境变量：** `MOCKSERVER_GRPC_BIDI_STREAMING_ENABLED`

## CORS 配置

两条独立的规则决定浏览器可以对服务器做什么：

- **控制面**（每个 `/mockserver/...` 路径，包括 MCP 和指标）、仪表板的实时日志和回调 WebSocket，只应答它们所信任的页面，由
  [`controlPlaneCorsAllowOrigin`](#控制面-cors-允许的来源) 设定。
- **mock 的和被代理的响应**只有在 [`enableCORSForAllResponses`](#为所有响应启用-cors) 开启时才带有 CORS 请求头，此时遵循
  [`corsAllowOrigin`](#cors-允许的来源值) 和其他 `cors*` 设置。

```mermaid
flowchart TD
    accTitle: 服务器如何判断浏览器页面能否调用它的控制面
    A["带有 Origin 请求头、发往 /mockserver/... 的请求"] --> B{"Origin 在 controlPlaneCorsAllowOrigin 中？"}
    B -- 是 --> OK["应答，回显 origin"]
    B -- "否，或列表为空" --> C{"页面位于 localhost、127.0.0.1 或 [::1]？"}
    C -- 是 --> OK
    C -- 否 --> D{"页面由本服务器在受信任的主机名下提供？"}
    D -- 是 --> OK
    D -- 否 --> R["403，预检得不到 CORS 请求头"]
```

### 控制面信任哪些页面

当 `controlPlaneCorsAllowOrigin` 为空时，满足下列条件之一的页面受到信任：

- 位于 `localhost`、`127.0.0.1` 或 `[::1]` 上，任意端口，`http` 或 `https`：`http://localhost:3000` 上的前端开发服务器、浏览器测试；或者
- 由同一台服务器在同一主机和端口提供，例如仪表板，并且服务器是通过 `localhost`、IP 地址、单个词的名称（Docker、Compose 或 Kubernetes 的短服务名，例如
  `http://mockserver:1080`）、以 `.svc` 或以 `.svc.cluster.` 加集群域名结尾的名称、以 `.internal` 结尾的名称（Docker 对主机的称呼、EC2 内部名称），
  或 [`controlPlaneTrustedHostSuffixes`](#控制面信任的主机后缀) 中的后缀访问的。

服务器在任何其他名称下提供的页面，例如 `https://mockserver.example.com`，只有在被列出时才受信任，即使列表中写的是其他源：这能阻止某个网站把它自己的名称指向服务器（DNS 重绑定），
让它的页面看起来像是服务器提供的页面。

来自任何其他页面的请求和 WebSocket 连接，在被任何东西处理之前就以 `403` 拒绝，无论方法是什么，也没有任何期望能够应答它们；它们的预检请求得不到 `Access-Control-Allow-*` 请求头。
这包括沙盒 iframe 和从文件打开的页面发送的 `Origin: null`。curl、客户端库和测试 HTTP 客户端不发送 `Origin`，不受影响。

要让另一台主机上的页面使用控制面（位于 `https://app.example.com` 的前端、指向别处服务器的仪表板），请在 `controlPlaneCorsAllowOrigin` 中列出它的源。
在改写 `Host` 的反向代理或入口之后，仪表板看起来像是另一台主机上的页面：请列出你打开它所用的地址。

对于控制面所服务的请求的预检（任何 `/mockserver/...` 路径，或 `/reset`、`/graphql` 这类旧路径及其所服务的方法），由服务器按这条规则应答，而不是由期望应答。
对此类旧路径上其他方法的未匹配预检，例如针对被 mock 的 GraphQL API 的 `POST /graphql`，只允许所请求的那个方法。

这能阻止其他网站通过访问者的浏览器使用控制面，包括 DNS 重绑定。它不能阻止：

- 控制着你的名称查询的人（恶意 Wi-Fi 网络、本地网络上的欺骗机器、对你集群 DNS 的写权限），他可以重绑定除 IP 地址和 `localhost` 之外的任何受信任名称；
- 对你选择信任的公共名称的重绑定；
- 在把服务器用作代理的浏览器中访问的网站，因为此时它的页面与服务器同源。

在其中任何一种情形适用的地方（公共 Wi-Fi 上的笔记本电脑、能访问服务器的浏览器中的不受信任页面），请同时开启[控制面认证](control-plane-auth.md)。

### 为 mock-server REST API 启用 CORS

按 [`corsAllowOrigin`](#cors-允许的来源值) 规则，在每个路径上应答没有任何期望匹配的 CORS 预检（`OPTIONS`）。服务器自己应答的第一个预检会使它永久开启。
控制面无论如何都按[它自己的规则](#控制面信任哪些页面)应答自己的预检。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.enableCORSForAPI`
- **环境变量：** `MOCKSERVER_ENABLE_CORS_FOR_API`

### 为所有响应启用 CORS

按 [`corsAllowOrigin`](#cors-允许的来源值) 规则，向 mock 的和被代理的响应添加 CORS 请求头。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.enableCORSForAllResponses`
- **环境变量：** `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES`

### CORS 允许的来源值

在 [`enableCORSForAllResponses`](#为所有响应启用-cors) 开启时，mock 的和被代理的响应的 `access-control-allow-origin`。为空则回显请求的 `Origin`，
[`corsAllowCredentials`](#cors-允许凭据值) 为 `true` 时也一样，无论这里写什么。它不影响控制面、仪表板或回调 WebSocket。

- **类型** 字符串，**默认值** 空：请求的 `Origin`
- **系统属性和属性文件键：** `mockserver.corsAllowOrigin`
- **环境变量：** `MOCKSERVER_CORS_ALLOW_ORIGIN`

### 控制面 CORS 允许的来源

允许使用控制面、仪表板实时日志和回调 WebSocket 的浏览器源，以逗号分隔：`https://app.example.com, http://ci-browser:8080`。被允许的页面在 `access-control-allow-origin`
中得到它自己的源；为空时允许什么见[控制面信任哪些页面](#控制面信任哪些页面)。`*` 让每个网站都能通过访问者的浏览器读取并修改服务器：
只在无法触及任何敏感内容的地方使用它。

- **类型** 源的列表，**默认值** 空：本地页面和服务器自己的页面
- **系统属性和属性文件键：** `mockserver.controlPlaneCorsAllowOrigin`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN`

它在启动时设置：`PUT /mockserver/configuration` 会忽略它并给出警告，因此控制面无法放宽它。

### 控制面信任的主机后缀

服务器自己提供的页面（例如仪表板）可以使用控制面的更多主机名结尾：`corp.example, k8s.example`。适用于 `cluster.local` 之外的集群域名，或像
`mockserver.corp.example` 这样的私有名称。

- **类型** 列表，**默认值** 空
- **系统属性和属性文件键：** `mockserver.controlPlaneTrustedHostSuffixes`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES`

- 后缀涵盖它之下的名称，不包括它自身；`corp.example`、`.corp.example` 和 `*.corp.example` 是一样的。
- 任何人都能在其下注册名称的公共后缀（`com`、`co.uk`、`github.io`）不信任任何内容，并在启动时记录一条错误；任何其他无法使用的条目记录一条警告。
- 只列出公共 DNS 无法解析的名称：能把被列出的名称指向服务器的网站可以通过其访问者使用控制面。控制着你网络名称查询的人仍然可以重绑定私有名称，
  因此在这很重要的地方请使用认证。
- 它在启动时设置；`PUT /mockserver/configuration` 会忽略它并给出警告。

### CORS 允许的方法值

CORS 响应的 `access-control-allow-methods`。为空时发送 `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`；只有要缩小列表时才设置它。

- **类型** 字符串，**默认值** 空：`CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`
- **系统属性和属性文件键：** `mockserver.corsAllowMethods`
- **环境变量：** `MOCKSERVER_CORS_ALLOW_METHODS`

### CORS 允许的请求头值

CORS 响应始终允许并暴露的请求头，位于 `access-control-allow-headers` 和 `access-control-expose-headers` 中；预检所请求的请求头（`access-control-request-headers`）会被添加到其中。
为空时，它回送预检所请求的内容，如果预检没有请求任何内容，则发送 `Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization`。

- **类型** 字符串，**默认值** 空
- **系统属性和属性文件键：** `mockserver.corsAllowHeaders`
- **环境变量：** `MOCKSERVER_CORS_ALLOW_HEADERS`

### CORS 允许凭据值

CORS 响应的 `access-control-allow-credentials`。为 `true` 时，`access-control-allow-origin` 回显请求的 `Origin`，而不是 [`corsAllowOrigin`](#cors-允许的来源值)，这是凭据的要求。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.corsAllowCredentials`
- **环境变量：** `MOCKSERVER_CORS_ALLOW_CREDENTIALS`

### CORS 最大存活时间值

`access-control-max-age`，以秒计：浏览器可以缓存预检应答多久。`0` 要求它不缓存；调高它可以减少浏览器客户端向长期运行的服务器发送的预检。

- **类型** 整数（秒），**默认值** `0`
- **系统属性和属性文件键：** `mockserver.corsMaxAgeInSeconds`
- **环境变量：** `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS`

## 默认响应头配置

### 默认响应头

当响应还没有同名请求头（忽略大小写）时，添加到服务器发送的每个响应（mock 的、转发的和被代理的响应、控制面和仪表板）的请求头；期望设置的请求头始终优先。
用于全组织范围的请求头，例如构建或追踪 id。

- **类型** 字符串，**默认值** 空：不添加
- **系统属性和属性文件键：** `mockserver.defaultResponseHeaders`
- **环境变量：** `MOCKSERVER_DEFAULT_RESPONSE_HEADERS`

值是以 `|` 分隔的 `name=value` 对：只有 `|` 分隔请求头，因此值中可以含有逗号（`Cache-Control=no-cache, no-store`），并且一对中只有第一个 `=` 把名称与值分开。
名称和值两侧的空格会被去掉。例如 `X-Served-By=inventory-mock|X-Build=2026.12`。

## 模板限制配置

响应模板和转发模板可以做什么，以及某个模板失败时会怎样。模板的说明见[响应模板](response-templates.md)。

### 在 javascript 模板中只允许特定的类

JavaScript 模板需要 JavaScript 引擎，而服务器不包含它：JavaScript 模板会失败，这个设置和其他 `javascript*` 设置都被接受，在启动警告
`JVM-only settings have no effect in mock-server: [...]` 中被点名，并且没有任何作用。

仅在启动时设置：`PUT /mockserver/configuration` 和客户端的 `updateConfiguration` 不会更改它，并会记录一条警告；其值仍可通过 `GET /mockserver/configuration` 读取。

- **类型** 类名列表，**默认值** 空
- **系统属性和属性文件键：** `mockserver.javascriptAllowedClasses`
- **环境变量：** `MOCKSERVER_JAVASCRIPT_ALLOWED_CLASSES`

### 在 javascript 模板中禁用类

被接受，但没有任何作用（见[上文](#在-javascript-模板中只允许特定的类)）。

仅在启动时设置，同上。

- **类型** 类名列表，**默认值** 空
- **系统属性和属性文件键：** `mockserver.javascriptDisallowedClasses`
- **环境变量：** `MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES`

### 限制 javascript 模板中允许的内容

被接受，但没有任何作用（见[上文](#在-javascript-模板中只允许特定的类)）。

- **类型** 字符串列表，**默认值** 空
- **系统属性和属性文件键：** `mockserver.javascriptDisallowedText`
- **环境变量：** `MOCKSERVER_JAVASCRIPT_DISALLOWED_TEXT`

### JavaScript 模板执行超时

被接受，但没有任何作用（见[上文](#在-javascript-模板中只允许特定的类)）。

- **类型** 整数（毫秒），**默认值** `5000`
- **系统属性和属性文件键：** `mockserver.javascriptTemplateExecutionTimeout`
- **环境变量：** `MOCKSERVER_JAVASCRIPT_TEMPLATE_EXECUTION_TIMEOUT`

### Velocity 模板执行超时

Velocity 模板可以运行的最长时间，以毫秒计。时间到时，模板在下一次 `#foreach` 迭代、宏调用、`#parse`、`#evaluate` 或使用 `#define` 块时以超时错误停止，
因此无限循环（遍历 `[1..2147483647]` 或嵌套循环）、递归宏或块链都无法占住模板线程。模板内部一次缓慢的调用（回溯的正则、遍历巨大的范围）无法被中途停止，
而且这个限制针对的是时间，不是内存。`0` 或更小的值取消限制。

- **类型** 整数（毫秒），**默认值** `5000`
- **系统属性和属性文件键：** `mockserver.velocityTemplateExecutionTimeout`
- **环境变量：** `MOCKSERVER_VELOCITY_TEMPLATE_EXECUTION_TIMEOUT`

### 模板失败时以 500 应答

失败的响应或转发模板（抛出异常、无法解析、超时，或产生的不是有效的响应或请求）会回答 `500 Internal Server Error`，带有 `x-mockserver-template-error: true`，
并以纯文本响应体给出错误：引擎提供时包含模板的行和列以及提示，或者列出输出中的问题。带覆盖的转发的响应模板也是如此。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.templateFailureAsServerError`
- **环境变量：** `MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR`

关闭后，错误只进入日志，请求得到：

| 什么失败了 | 应答 |
| --- | --- |
| 抛出异常的响应或转发模板 | `404 Not Found`，与没有任何内容匹配的请求一样 |
| 输出不是有效响应的响应模板 | `404 Not Found` |
| 输出不是有效请求的转发模板 | `502 Bad Gateway` |
| 抛出异常的转发的响应模板 | `502 Bad Gateway` |
| 输出无效的转发的响应模板 | 上游的响应，原样不变 |

`500` 的响应体可能引用模板或它的输出：当 mock 的调用者不得看到模板细节，或测试期望 `404` 时，请关闭它。

### 禁用 velocity 模板中的类加载

Velocity 模板无法加载 Java 类（通过 `$request.class.classLoader.loadClass(...)` 之类），否则任何能创建期望的人都可以在主机上运行命令。来自请求的值、`$uuid`、`$now`、
`$faker` 以及 `$json`、`$xml` 和 `$math` 工具都能正常使用。无论取何值，模板都保持沙盒化：`false` 会记录一条警告，说明这需要 JVM，并在启动警告中被点名。

仅在启动时设置：`PUT /mockserver/configuration` 和客户端的 `updateConfiguration` 不会更改它，并会记录一条警告；其值仍可通过 `GET /mockserver/configuration` 读取。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.velocityDisallowClassLoading`
- **环境变量：** `MOCKSERVER_VELOCITY_DISALLOW_CLASS_LOADING`

### 限制 velocity 模板中允许的内容

以逗号分隔的文本，Velocity 模板不得包含它们。每一项都是区分大小写的普通子串（不是正则）；包含其中任何一项的模板在运行前就被拒绝。这是沙盒之外的第二道防线，例如防范 `request.class`。

- **类型** 字符串列表，**默认值** 空：不限制
- **系统属性和属性文件键：** `mockserver.velocityDisallowedText`
- **环境变量：** `MOCKSERVER_VELOCITY_DISALLOWED_TEXT`

### 限制 mustache 模板中允许的内容

对 Mustache 模板同样适用。`{{{,{{&` 会拒绝两种不转义地渲染值的形式，适用于绝不能输出原始内容的模板。

- **类型** 字符串列表，**默认值** 空：不限制
- **系统属性和属性文件键：** `mockserver.mustacheDisallowedText`
- **环境变量：** `MOCKSERVER_MUSTACHE_DISALLOWED_TEXT`

### 模板 faker 种子

为模板的 `faker` 辅助工具（Velocity 的 `$faker`、Mustache 的 `{{faker.*}}`）设置种子，使相同的渲染按相同的顺序在每次运行中给出相同的值：稳定的生成数据。
`0` 表示不设种子，每次渲染都是随机的。当数据依次逐个生成时，序列的可复现性最好。

- **类型** 整数，**默认值** `0`（随机）
- **系统属性和属性文件键：** `mockserver.templateFakerSeed`
- **环境变量：** `MOCKSERVER_TEMPLATE_FAKER_SEED`

### 模板系统值允许列表

模板可以用 `systemValue` 辅助工具读取的环境变量和系统属性（Velocity 的 `$systemValue.env('APP_REGION')`、Mustache 的
`{{#systemValue.env}}APP_REGION{{/systemValue.env}}`，读取系统属性时用 `property` 代替 `env`）。

- **类型** 名称列表，**默认值** 空：模板什么也读不到
- **系统属性和属性文件键：** `mockserver.templateSystemValueAllowList`
- **环境变量：** `MOCKSERVER_TEMPLATE_SYSTEM_VALUE_ALLOW_LIST`

- 条目是精确名称（`APP_REGION`）或以 `*` 结尾的前缀（`APP_*`），区分大小写。出现在别处或单独出现的 `*` 会被忽略并给出警告，因此不存在“允许一切”。
- 一个列表同时涵盖两种类型，所以 `app.*` 也允许同名的环境变量（在 Windows 上不区分大小写）。
- 不在列表中的名称读取为空，与未设置的一样，并记录一条指明该名称的警告；模板无法列出名称或值。
- 无论列表怎么写，模板都绝不读取服务器自己的设置：以 `mockserver.` 或 `MOCKSERVER_` 开头的名称（不区分大小写），以及 `javax.net.ssl.keyStorePassword` 和
  `javax.net.ssl.trustStorePassword`。涵盖它们的条目会在启动时被报告。
- 任何能创建期望的人都可以返回这些值，任何能调用 mock 或读取其日志或仪表板的人随后都可以读到它们：绝不要列出机密，避免 `java.*` 这样宽泛的前缀，优先使用精确名称。
  非空的列表在每次启动时都会记录一条警告，指出模板可以读取什么。
- 它在启动时设置；`PUT /mockserver/configuration` 会忽略它并给出警告。

JVM 所提供的系统属性中，`user.home`、`user.dir` 和 `user.name` 按 JVM 的方式推算；在没有用户条目和工作目录的镜像中，它们读取为 `?`（设置了 `HOME` 时为 `HOME`）、`/` 和 `?`。

## 初始化与持久化配置

启动时加载的期望，以及服务器写入磁盘的内容。它们的用法见[初始化期望](initializing-expectations.md)和[持久化期望](persisting-expectations.md)。

### 期望初始化类

在启动时创建期望的类的名称。服务器不加载 Java 类：该名称会在[回调插件](../../../callback-plugins.md)中查找，没有任何插件提供的名称会在启动警告
`JVM-only settings have no effect in mock-server: [...]` 中被点名。对于文件中的期望，请使用
[`initializationJsonPath`](#期望初始化-json-文件路径)。

- **类型** 字符串（类名），**默认值** 无
- **系统属性和属性文件键：** `mockserver.initializationClass`
- **环境变量：** `MOCKSERVER_INITIALIZATION_CLASS`

### 期望初始化 JSON 文件路径

启动时用来创建期望的 JSON 文件：一个[REST API 形式](api.md)的期望数组，与 `PUT /mockserver/expectation` 接受的相同。glob 模式可以加载多个文件。
`mock-server run --init <path>` 设置它。
须在服务器启动前设置（仅限启动时）：`PUT /mockserver/configuration` 和客户端的 `updateConfiguration` 不会改变它，只会记录一条警告，`GET /mockserver/configuration` 仍返回服务器启动时的值。要在服务器运行时加载更多期望，请发送到 `PUT /mockserver/expectation`。

- **类型** 字符串（路径或 glob），**默认值** 无
- **系统属性和属性文件键：** `mockserver.initializationJsonPath`
- **环境变量：** `MOCKSERVER_INITIALIZATION_JSON_PATH`

```bash nocheck
MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json mock-server run -p 1080
```

### 期望初始化 OpenAPI 文件路径

启动时转换成期望的 OpenAPI v3 规范，YAML 或 JSON：每个操作一个期望，用从其模式生成的示例来应答。glob 模式可以加载多个
（[初始化期望](initializing-expectations.md)）。`mock-server run --openapi <spec>` 和 `mock-server openapi <spec>` 设置它。
须在服务器启动前设置（仅限启动时）：`PUT /mockserver/configuration` 和客户端的 `updateConfiguration` 不会改变它，只会记录一条警告，`GET /mockserver/configuration` 仍返回服务器启动时的值。要在服务器运行时添加某个规范的操作，请发送到 `PUT /mockserver/openapi`。

- **类型** 字符串（路径、URL 或 glob），**默认值** 无
- **系统属性和属性文件键：** `mockserver.initializationOpenAPIPath`
- **环境变量：** `MOCKSERVER_INITIALIZATION_OPENAPI_PATH`

### 监视期望初始化文件

轮询初始化的 JSON 和 OpenAPI 文件并应用变更：期望按其键被创建、更新或移除。命令行上的 `--watch` 设置它。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.watchInitializationJson`
- **环境变量：** `MOCKSERVER_WATCH_INITIALIZATION_JSON`

新期望按文件中的顺序创建，但对已有期望重新排序不会改变它们被匹配的顺序。当两个期望共享同一个 `id`（在同一文件中或跨文件）时，保留最后一个，放在第一个的位置；
`mock-server lint` 把每一次这样的替换报告为 `DUPLICATE_ID`。

### 监视期望初始化文件的轮询周期

读取被监视文件以检测变更的频率，以毫秒计。更小则重新加载更快，更大则读取更少。`0` 或更小的值按 `1` 处理。

- **类型** 整数（毫秒），**默认值** `5000`（5 秒）
- **系统属性和属性文件键：** `mockserver.watchInitializationJsonPollPeriodMillis`
- **环境变量：** `MOCKSERVER_WATCH_INITIALIZATION_JSON_POLL_PERIOD_MILLIS`

### 初始化出错时失败

当初始化器失败时（格式错误的 JSON 或 OpenAPI 文件、找不到的初始化器类）阻止服务器启动，而不是记录一条 `WARN` 并在没有这些期望的情况下启动，后者在 CI 或 Kubernetes 中可能不被注意。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.failOnInitializationError`
- **环境变量：** `MOCKSERVER_FAIL_ON_INITIALIZATION_ERROR`

在其他方面有效的 JSON 文件中，无效的期望（例如 `statusCode` 超出 100 到 999）会被跳过，并给出指明其位置、id 和路径的 `WARN`，其余的照常加载；开启此项后，它也会阻止启动。
对于缓慢但有效的初始化器，请等待就绪探针 `GET /mockserver/ready`，它在初始化完成前回答 `503`，完成后回答 `200`。

### 将期望持久化为 JSON

每当有效期望发生变化（添加、清除、过期）时，把它们写入 JSON 文件，这样重启后可以再次加载它们。`mock-server run --persist <path>` 开启它并设置路径。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.persistExpectations`
- **环境变量：** `MOCKSERVER_PERSIST_EXPECTATIONS`

当写入的文件同时也是启动时加载的文件（与 `initializationJsonPath` 路径相同，或由云 blob 存储恢复的文件）时，其中加载失败的期望会在第一次保存时消失。
因此在那次保存之前，服务器会把该文件一次性复制到它旁边的 `<file>.invalid-entries-<timestamp>.bak`，并记录一条指明该副本的 `WARN`：请修复那里的期望并复制回来。
如果无法写入副本，服务器记录一条错误，不覆盖保存该文件，并在下一次保存时再试。

### 持久化期望的文件路径

[`persistExpectations`](#将期望持久化为-json) 写入的位置。请在启动前设置：带有其他值的 `PUT /mockserver/configuration` 会被忽略并给出警告，
因此 API 的调用者无法选择服务器的写入位置。

- **类型** 字符串（路径），**默认值** `persistedExpectations.json`
- **系统属性和属性文件键：** `mockserver.persistedExpectationsPath`
- **环境变量：** `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH`

### 将录制的期望持久化为 JSON

把从被代理流量中录制的期望写入 JSON 文件，随每个转发请求更新。用 [`initializationJsonPath`](#期望初始化-json-文件路径) 在启动时加载它，
就会把录制的流量作为 mock 回放（[录制与回放](record-and-replay.md)）。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.persistRecordedExpectations`
- **环境变量：** `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS`

### 持久化录制期望的文件路径

[`persistRecordedExpectations`](#将录制的期望持久化为-json) 写入的位置。在启动前设置；`PUT` 无法更改它。

- **类型** 字符串（路径），**默认值** `persistedRecordedExpectations.json`
- **系统属性和属性文件键：** `mockserver.persistedRecordedExpectationsPath`
- **环境变量：** `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH`

### 将录制的请求持久化到磁盘（NDJSON）

每次交互完成时，把它追加到 NDJSON 文件，无论是被代理的（`FORWARDED_REQUEST`）还是 mock 的（`EXPECTATION_RESPONSE`）：每行一个紧凑的 JSON 对象，包含请求和响应。
行按小批量写入：当服务器的录制跟上之后、从磁盘导入读取文件之前，以及关闭时，因此强行终止最多丢失最后几 KB。该文件以追加方式打开并在重启后保留，
因此在内存中的事件日志淘汰旧条目的同时，它保留完整的历史。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.persistRecordedRequestsToDisk`
- **环境变量：** `MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK`

请求体在 [`maxLoggedBodyBytes`](#每个条目记录的最大请求体字节数) 截断内存中的副本之前就被完整写入。
[代理 LLM 和大请求体流量](#代理-llm--大请求体流量而不发生-oom)把它与 [`maxEventLogSizeInBytes`](#事件日志的最大字节数) 搭配使用。

### 持久化录制请求的文件路径

[`persistRecordedRequestsToDisk`](#将录制的请求持久化到磁盘ndjson) 追加的位置。新的会话会延续同一个文件：要重新开始，请在会话之间自行截断它。
在启动前设置；`PUT` 无法更改它。

- **类型** 字符串（路径），**默认值** `recordedRequests.ndjson`
- **系统属性和属性文件键：** `mockserver.persistedRecordedRequestsPath`
- **环境变量：** `MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH`

## 验证配置

### 验证失败时返回的最大请求数

失败的验证逐个列出的已记录请求数量上限；超过后，消息不再列出它们。

- **类型** 整数，**默认值** `10`
- **系统属性和属性文件键：** `mockserver.maximumNumberOfRequestToReturnInVerificationFailure`
- **环境变量：** `MOCKSERVER_MAXIMUM_NUMBER_OF_REQUESTS_TO_RETURN_IN_VERIFICATION_FAILURE`

环境变量的名称中是 `REQUESTS`，与属性名不同。

## 代理配置

服务器如何转发请求和代理流量：代理什么、如何连接上游，以及上游失败时怎么做。具体任务见[代理](proxy.md)。

```mermaid
flowchart TD
    accTitle: 服务器如何处理没有任何期望匹配的请求
    A["请求没有匹配任何期望"] --> B{"proxyPass 前缀匹配？"}
    B -- 是 --> F["转发到该映射的目标"]
    B -- 否 --> C{"端口转发：设置了 proxyRemotePort？"}
    C -- 是 --> G["转发到 proxyRemoteHost:proxyRemotePort"]
    C -- 否 --> D{"attemptToProxyIfNoMatchingExpectation 且 Host 指向另一台服务器？"}
    D -- 是 --> H["代理到它所指向的 Host"]
    D -- no --> N["404"]
```

### 代理设置——生成唯一的安全 CA

首次启动时生成服务器自己的证书颁发机构（一个只属于它的密钥对），并保存在
[`directoryToSaveDynamicSSLCertificate`](#保存动态入站证书颁发机构-x509-和私钥的目录) 中，取代内置的 CA，后者的私钥是公开的。
它与 [`dynamicallyCreateCertificateAuthorityCertificate`](#动态创建入站证书颁发机构-x509) 相同，只是为代理设置起了这个名字。
用于任何共享的、长期存在的或团队使用的场景。`mock-server run --proxy-setup` 设置它，并打印下面的设置块。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.proxySetup`
- **环境变量：** `MOCKSERVER_PROXY_SETUP`

无论服务器是如何启动的，`GET /mockserver/proxyConfiguration` 随时返回 CA 证书和代理设置。

### 代理设置日志——启动时打印可复制粘贴的块

启动时打印一个“Proxy Setup”块：CA 证书的绝对路径以及要导出的变量（`HTTPS_PROXY`、`NODE_EXTRA_CA_CERTS`、`SSL_CERT_FILE`、`REQUESTS_CA_BUNDLE`），
包括 Unix 的 `export` 行和 PowerShell 的 `$env:` 行，可以直接粘贴。开启时，服务器还会在启动时把 CA 证书写入证书目录中的 `mockserver-ca.pem`；
关闭时，它在第一次 `GET /mockserver/proxyConfiguration` 时写入该文件。

- **类型** 布尔值，**默认值** `false`；二进制文件和镜像在启动服务器时会开启它
- **系统属性和属性文件键：** `mockserver.proxySetupLogging`
- **环境变量：** `MOCKSERVER_PROXY_SETUP_LOGGING`

测试套件通过 `ClientAndServer` 启动的服务器保持安静，除非你设置它。

### 没有匹配期望时尝试代理请求

当没有任何期望匹配，且请求的 `Host` 指向另一台服务器，而不是服务器自己的地址（`localhost`、`127.0.0.1`、机器名）时，服务器会把请求代理到那里；
无法到达的上游（被拒绝、TLS 错误、超时）得到 `502 Bad Gateway`。不是发往另一台主机的请求得到 `404`。关闭后，未匹配的请求始终得到 `404`，除非服务器作为代理运行（端口转发、`proxyPass`）。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.attemptToProxyIfNoMatchingExpectation`
- **环境变量：** `MOCKSERVER_ATTEMPT_TO_PROXY_IF_NO_MATCHING_EXPECTATION`

计划在未来的主版本中把默认值改为 `false`；在你设置它之前，服务器在启动时记录一条说明此事的警告。如果你把服务器用作代理，请把它设为 `true`。

### 二进制代理

不是一个设置：当上游固定时（使用 `proxyRemotePort` 的端口转发、PROXY 协议头，或透明代理），服务器如何中继二进制（非 HTTP）连接。

- **每个客户端连接一个上游连接**，与客户端的连接一样长时间保持打开，即使空闲；字节随到随双向传递。会话式协议（数据库登录后跟查询）可以工作，主动发送数据的服务器也可以。
- **没有应答期限。** 上游永远不应答的客户端保持连接，直到某一方关闭；TCP keep-alive（[`forwardSocketKeepAlive`](#转发上游-tcp-keepalive)）仍然能发现已经消失的上游。
- **关闭。** 上游关闭时，服务器传递它已发送的内容，并关闭客户端的连接。客户端关闭时，服务器交付客户端已发送的内容，并关闭上游；已停止读取的上游无论如何会在 5 秒后被关闭。
- **背压。** 任何一方都不为另一方缓冲：服务器停止读取较快的一方，直到较慢的一方赶上，因此不读取回复的客户端不会被读取。当有超过 64 条消息等待报告给二进制代理监听器时，它也会停止。
  不会丢弃任何内容。在 [`responseWriteStallTimeoutMillis`](#响应写入停滞超时) 内什么都不接收的上游，其两个连接都会被关闭。
- **日志**中，每次从上游的读取都会得到一条“returning binary response”条目，包括不对应任何消息的读取。
- **二进制代理监听器**一读到客户端的每条消息就会按顺序在它自己的线程上得到通知。它得到的响应以该消息之后上游的最初几个字节完成，如果客户端的下一条消息或关闭先发生，则为 `null`；
  其他上游字节交给它的 `onUpstreamMessage`（如果有的话）。
- **拒绝。** 被 [`forwardProxyBlockPrivateNetworks`](#阻止转发到私有网络ssrf-防护) 阻止的上游地址，或无法到达的上游，会关闭客户端的连接并给出警告。
- **中途切换到 TLS**（PostgreSQL 的 `sslmode=require`）：`SSLRequest` 以明文发往上游，并带回应答；当客户端开始 TLS 时，服务器用自己的证书应答，并在同一连接上与上游开始 TLS。
  它像对待任何转发一样检查上游的证书（[`forwardProxyTLSX509CertificatesTrustManagerType`](#出站受信任证书组)，其默认值 `ANY` 接受任何证书：
  请使用 `JVM` 或 `CUSTOM` 来验证它），并在上游要求客户端证书时出示 [`forwardProxyPrivateKey`](#固定出站客户端私钥) 及其证书链。
  握手失败，或耗时超过 [`socketConnectionTimeout`](#最大套接字连接超时毫秒)，会关闭两个连接并给出警告。
- **从第一个字节起就是 TLS** 的工作方式相同：一个以 TLS 开始的上游连接，检查相同。
- **经由上游代理**时，这唯一的上游连接是一条隧道：`forwardSocksProxy` 用 SOCKS5，`forwardHttpsProxy` 或 `forwardHttpProxy` 用 HTTP `CONNECT`（两者都设置时用 `forwardHttpsProxy`），
  如果设置了，还带上 [`forwardProxyAuthenticationUsername`](#转发请求的代理认证用户名) 和密码。
  [`noProxyHosts`](#绕过代理的主机) 中的主机直接连接。如果代理拒绝该隧道（例如 `407`）或无法到达，客户端的连接就会被关闭，警告会指出该代理、它的设置和它的应答。
- **经 TLS 发往上游的名称**（作为 SNI，并在开启主机名验证时与证书核对）是上游的主机名；当只知道它的地址时（PROXY 头、透明代理、`proxyRemoteHost` 中的地址），则是客户端发送的名称（如果有的话）。

`forwardBinaryRequestsUseSingleConnection` 和 `forwardBinaryRequestsWithoutWaitingForResponse` 已不再存在：作为系统属性、环境变量或属性文件键设置时，
每个都会被忽略，并在启动时给出一条警告；在 JSON 配置文件中则被静默忽略。

**经由服务器的 PostgreSQL** 可以配合 `sslmode=require` 使用。客户端看到的是服务器的证书，而不是数据库的，因此：

- **SCRAM 通道绑定**（`SCRAM-SHA-256-PLUS`，较新的客户端在 TLS 上提供它时会使用）会失败。请在客户端中关闭它（JDBC 用 `channelBinding=disable`，libpq 和 `psql` 用 `channel_binding=disable`），
  或者把数据库的证书和密钥交给服务器：[`privateKeyPath`](#固定入站私钥)、[`x509CertificatePath`](#固定入站-x509-证书链)，
  以及设置为签发它的 CA 的 [`certificateAuthorityCertificate`](#固定入站证书颁发机构-x509-证书链)。
- **客户端证书**不会透传：使用 `cert` 认证的数据库看到的是服务器的客户端证书。
- 不支持 PostgreSQL 17 的直接 TLS（`sslnegotiation=direct`）。

不支持：服务器先开口说话的协议（MySQL、SMTP），除非设置了 [`forwardBinaryServerFirstWaitMillis`](#转发二进制时服务器先说话的等待)，因为只有在客户端发送了内容之后，
才能知道连接是二进制的；以及经由服务器的 `CONNECT` 或 SOCKS 隧道内的二进制连接。

### 代理时匹配二进制期望

在被中继的二进制连接上，每条客户端消息都与二进制期望匹配：字节与某个期望的字节相等的消息，由该期望的二进制响应应答，并且默认不发往上游；其他每条消息都被转发。
没有二进制期望时，一切都被转发。关闭后，什么都不匹配。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.matchBinaryExpectationsWhenProxying`
- **环境变量：** `MOCKSERVER_MATCH_BINARY_EXPECTATIONS_WHEN_PROXYING`

它让测试在会话的大部分时间使用真实服务器，只伪造其中一部分：对于处于简单查询模式且自动提交的 PostgreSQL 客户端，可以为某条 `SELECT` 提供预设结果，为某条 `INSERT` 返回错误
（用 `Times.once()`，这样重试会到达数据库），或者对某条查询完全不回复，以测试客户端的超时。它涵盖每个被中继的二进制连接，包括经由上游代理隧道的连接。
只有当你注册的二进制期望本来就是要应答被代理的消息时，才保持开启。

上游发生什么，按每个期望由二进制响应的 `upstream` 选择：

| `upstream` | 服务器 |
| --- | --- |
| `ANSWER_ONLY`（默认） | 写出二进制响应；消息不被转发 |
| `ANSWER_AND_FORWARD` | 写出二进制响应并转发消息（`INSERT` 真的会发生）；上游的回复被丢弃 |
| `FORWARD_AND_REPLACE` | 转发消息，并在上游的回复结束时，用二进制响应取代它写出；带有 `delay` 时，不早于消息之后的这段时间，并把之后的上游回复压在它后面 |

在 JSON 中，该模式是二进制响应的一个字段：`"binaryResponse": {"binaryData": "<base64>", "upstream": "FORWARD_AND_REPLACE"}`；Java 客户端的
`binaryResponse(bytes).withUpstream(BinaryResponse.Upstream.FORWARD_AND_REPLACE)` 设置的是同一个字段。

后两种需要 [`binaryMessageFraming`](#二进制消息分帧) 为 `POSTGRESQL`，以便知道回复在哪里结束：简单 `Query` 在 `ReadyForQuery` 处；
扩展查询批次（`Parse`、`Bind`、`Describe`、`Execute` 直至 `Sync`）在 `Sync` 之后的 `ReadyForQuery` 处，因此针对批次中 `Parse` 的期望会丢弃或替换对整个批次的回复
（替换内容要包含客户端期望的每条消息，从 `ParseComplete` 到 `ReadyForQuery`；对于在 `Sync` 之前发送 `Flush` 并等待的客户端，请使用 `ANSWER_AND_FORWARD`）。
`CopyData`、`Terminate` 以及其他没有回复的消息没有什么可丢弃的；针对它们的替换会在它之前的回复结束后写出。没有这种分帧时，两种模式都按 `ANSWER_ONLY` 应答，每个连接给出一条警告。
没有上游时，每次匹配都是 `ANSWER_ONLY`。

依赖它之前：

- **上游永远看不到 `ANSWER_ONLY` 的消息**，因此预设的回复必须符合上游的真实状态。对 PostgreSQL：以会话真实的事务状态回复（不在事务中时 `ReadyForQuery` 带 `I`）；
  不要应答后续语句所依赖的语句（`BEGIN`、`SET`、`PREPARE`、命名的 `Parse`）；不要应答启动、认证或 `SSLRequest`。
- **字节必须精确。** 没有分帧时，一次读到的内容就是一条消息：一起发送的两条消息算作一条，大消息可能分几部分到达。字节不同则不匹配，并被原样转发，
  因此会话继续进行，但应答的是真实服务器：请在测试中检查期望是否匹配。要获得精确的字节，请让客户端经过服务器运行一次，并从日志中复制消息。
- **顺序。** 上游的回复按上游的顺序到达客户端，服务器的回复按其消息的顺序到达，但没有任何东西规定两者之间的先后；逐个等待回复的客户端不受影响。当服务器在有已转发的消息尚未得到应答时写出回复，
  它会记录一条警告，说明它们可能乱序到达。上游的回复不会被压在延迟的应答之后，`FORWARD_AND_REPLACE` 的替换除外。
- 动作不是二进制响应的期望不会应答被代理的消息：消息被转发，并给出警告。二进制请求为空、或带有 `not` 的期望，会匹配每条（或几乎每条）消息。
- 被应答的消息按普通 mock 的方式记录日志，不会报告给二进制代理监听器；消息全部被应答的连接不会打开上游连接。用 `ANSWER_AND_FORWARD` 或 `FORWARD_AND_REPLACE` 转发的消息，
  会连同上游发送的内容一起被报告；回复被丢弃期间到达的上游消息（例如一条通知）会随之被丢弃。
- **开销。** 被中继的消息只在可能匹配时才被匹配：存在恰好带有这些字节的二进制期望，或不带字节的二进制期望、带 `not` 的期望、或有条件的期望。其他消息不经匹配就被转发，也不增加匹配条目；
  日志仍会显示每条收到和转发的消息。

### 转发二进制时服务器先说话的等待

服务器在把连接当作二进制并连接上游之前，等待客户端第一个字节的时间，以毫秒计，适用于服务器先开口说话的协议（MySQL、SMTP、FTP）：客户端在等待一个否则永远不会到来的问候。
等待之后，服务器打开上游连接，并把问候以及其后的一切传给客户端。通常几百毫秒就够了。`0` 表示等待客户端。

- **类型** 整数（毫秒），**默认值** `0`（等待客户端）
- **系统属性和属性文件键：** `mockserver.forwardBinaryServerFirstWaitMillis`
- **环境变量：** `MOCKSERVER_FORWARD_BINARY_SERVER_FIRST_WAIT_MILLIS`

它只适用于上游固定的情形（端口转发、PROXY 协议头、透明代理），经由上游代理时也一样，并且在开启 [`assumeAllRequestsAreHttp`](#假定所有请求都是-http) 时不起作用。
连接后在等待之后才发送 HTTP 的客户端（如提前打开连接的连接池）会被当作二进制中继，其请求不会被匹配：在为这类客户端提供服务的端口上请保持 `0`。

### 复用上游连接（连接池）

按主机、端口和协议方案保留空闲的 keep-alive 上游连接，并为下一个请求复用它们：不重复 TCP 和 TLS 握手，向同一上游转发时吞吐量更高，持续转发时也不会耗尽本地端口。
关闭后，每次转发都打开一个连接，并在响应后关闭它。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.forwardConnectionPoolEnabled`
- **环境变量：** `MOCKSERVER_FORWARD_CONNECTION_POOL_ENABLED`

HTTP/1.1 keep-alive 和 HTTP/2 连接会被池化（HTTP/2 每个请求使用新的流，因此通过 `CONNECT` 隧道使用 HTTP/2 的客户端不会为每个请求打开一个上游连接）。
HTTP/3、二进制转发、流式响应以及经由上游代理隧道的连接不会。连接只有在干净时才回到池中：响应之后没有剩余未解码的内容。上游已关闭的、回答了 `Connection: close` 的，
或返回了无效 HTTP 的连接（如 `error` 动作那样）永远不会被复用。

### 每个上游的最大空闲池化连接数

每个上游保留的空闲连接数量上限；更多的会被关闭而不是放入池中，因此池永远不会阻塞。小于 `1` 的值按 `1` 处理。

- **类型** 整数，**默认值** `8`
- **系统属性和属性文件键：** `mockserver.forwardConnectionPoolMaxIdlePerKey`
- **环境变量：** `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_IDLE_PER_KEY`

### 空闲池化连接的超时（毫秒）

空闲的池化连接在被关闭之前保留多久，以毫秒计。`0` 保留到上游关闭它为止。请让它低于上游或 NAT 的空闲窗口，这样连接会在被悄悄丢弃之前就被关闭。

- **类型** 整数（毫秒），**默认值** `30000`
- **系统属性和属性文件键：** `mockserver.forwardConnectionPoolIdleTimeoutMillis`
- **环境变量：** `MOCKSERVER_FORWARD_CONNECTION_POOL_IDLE_TIMEOUT_MILLIS`

### 在持续负载下保持池化连接处于预热状态

突发之后，池最多保留 [`forwardConnectionPoolMaxIdlePerKey`](#每个上游的最大空闲池化连接数) 个连接，并关闭其余的。在对快速上游（应答远低于一毫秒）的极高速率下，
请求发送得比连接归还得更快，因此每个请求都打开新连接，多余的又被关闭：吞吐量被连接建立所限制。开启后，释放的连接会被保留，最多到
[`forwardConnectionPoolMaxTotalPerKey`](#每个上游的最大预热池化连接数)，这样池会增长到并发数并被复用；空闲的连接仍然在空闲超时后关闭。
用于对快速上游的持续转发或负载注入。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.forwardConnectionPoolKeepAlive`
- **环境变量：** `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE`

### 每个上游的最大预热池化连接数

开启 [`forwardConnectionPoolKeepAlive`](#在持续负载下保持池化连接处于预热状态) 时，每个上游保持预热的连接数量上限；永远不低于 `forwardConnectionPoolMaxIdlePerKey`。

- **类型** 整数，**默认值** `2000`
- **系统属性和属性文件键：** `mockserver.forwardConnectionPoolMaxTotalPerKey`
- **环境变量：** `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_TOTAL_PER_KEY`

### 转发上游 TCP keepalive

为上游连接开启 TCP keep-alive（`SO_KEEPALIVE`），使操作系统更早发现已死亡或半开的上游（对长请求或流式请求有用），并在池化连接等待期间让 NAT 和防火墙的映射保持存活。
在 Linux 上，计时器由下面三个设置确定，因此死亡的对端大约两分钟就能发现，而不是系统通常的两小时；在其他系统上，使用系统的计时器。代价是在空闲连接上偶尔发出探测。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.forwardSocketKeepAlive`
- **环境变量：** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE`

### 转发上游 TCP keepalive 空闲秒数

上游连接在第一次探测之前空闲多久，以秒计。仅 Linux；小于 `1` 的值按 `1` 处理。

- **类型** 整数（秒），**默认值** `60`
- **系统属性和属性文件键：** `mockserver.forwardSocketKeepAliveIdleSeconds`
- **环境变量：** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_IDLE_SECONDS`

### 转发上游 TCP keepalive 间隔秒数

开始探测之后，两次探测之间的秒数。仅 Linux；小于 `1` 的值按 `1` 处理。

- **类型** 整数（秒），**默认值** `15`
- **系统属性和属性文件键：** `mockserver.forwardSocketKeepAliveIntervalSeconds`
- **环境变量：** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_INTERVAL_SECONDS`

### 转发上游 TCP keepalive 探测次数

连接在多少次探测未得到应答之后被关闭。仅 Linux；小于 `1` 的值按 `1` 处理。使用默认值时，死亡的对端在它沉默之后约 60 + 4 × 15 = 120 秒被发现。

- **类型** 整数，**默认值** `4`
- **系统属性和属性文件键：** `mockserver.forwardSocketKeepAliveCount`
- **环境变量：** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_COUNT`

### 使用 HTTP/2 转发上游请求

通过 HTTP/2 到达的请求也通过 HTTP/2 转发；否则每次转发都是 HTTP/1.1。HTTP/2 仅在 TLS 上通过 ALPN 协商：纯 HTTP 请求无论如何都通过 HTTP/1.1 转发。
HTTP/2 上游连接与 HTTP/1.1 的一样被池化。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.forwardProxyHttp2Enabled`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_HTTP2_ENABLED`

### 将转发请求升级到 HTTP/2

对每次 TLS 转发都向上游提供 HTTP/2，即使客户端使用的是 HTTP/1.1，并在上游不接受时回退到 HTTP/1.1。有些上游通过 HTTP/2 会立即发送流式（服务器发送事件）响应的头部，
而通过 HTTP/1.1 则把它扣住；通过 HTTP/2，服务器可以立即把头部传递出去。它适用于 `forward` 期望和 HTTPS 代理路径，因此在录制诸如编码助手 CLI 之类的工具时应使用这个设置，
这类工具的后端通过 HTTP/1.1 扣住它的流头部，否则会表现为流式头部超时。纯 HTTP 请求仍然是 HTTP/1.1；流式的 HTTP/2 连接不会被池化。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.forwardProxyHttp2Upgrade`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_HTTP2_UPGRADE`

### 转发循环上限

服务器把同一个请求转发多少次后，就判定它是循环。转发、`proxyPass` 映射或被转发的 WebSocket 升级如果又指回服务器自身，就会在每一跳再次匹配，每次都打开一个连接，直到端口或文件耗尽。

- **类型** 整数，**默认值** `10`
- **系统属性和属性文件键：** `mockserver.forwardLoopMaxHops`
- **环境变量：** `MOCKSERVER_FORWARD_LOOP_MAX_HOPS`

每次转发都会添加一个 `x-mockserver-forwarded-by` 请求头，其中是服务器的标识符，每次启动都是随机且全新的。本服务器已转发过这么多次的请求会得到 `508 Loop Detected`，
响应体说明原因以及该检查什么。服务器只统计它自己的条目，因此服务器链可以工作，有意转发回服务器自身（转发到由另一个期望应答的路径）也可以，直到上限为止。
上游会看到这个请求头；录制的期望会省略它。`0` 不发送该请求头并关闭检测，适用于拒绝未知请求头的上游。

### 在瞬时故障时重试转发的请求

转发或代理的请求在瞬时故障之后重试多少次：连接被拒绝或重置、超时，或上游返回 `502`、`503` 或 `504`。只重试幂等方法（`GET`、`HEAD`、`OPTIONS`、`PUT`、`DELETE`、`TRACE`），
从不重试 `POST` 或 `PATCH`。`0` 表示每个请求只发送一次。

- **类型** 整数，**默认值** `0`
- **系统属性和属性文件键：** `mockserver.forwardProxyRetryCount`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_RETRY_COUNT`

不重试的情形，因为重试会以同样的方式失败，或会重复上游已经收到的请求：服务器根据自己的配置无法建立的转发（无效 PEM 的出站密钥）、
上游的应答不是可读的 HTTP（客户端得到指明原因的 `502`），以及无法到达的上游代理（它的名称无法解析，或它拒绝或忽略连接），后者在第一次发生时会记录一条指明该代理的警告。

### 重试退避（毫秒）

重试之间的基础等待时间，以毫秒计；它随每次尝试增长（先是一个基础值，然后是两个，依此类推）。`0` 表示立即重试。

- **类型** 整数（毫秒），**默认值** `100`
- **系统属性和属性文件键：** `mockserver.forwardProxyRetryBackoffMillis`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_RETRY_BACKOFF_MILLIS`

### 上游熔断器

每个上游（主机和端口）一个熔断器：连续失败 [`forwardProxyCircuitBreakerFailureThreshold`](#熔断器失败阈值) 次后它打开，
发往该上游的请求在 [`forwardProxyCircuitBreakerWindowMillis`](#熔断器打开窗口毫秒) 内立即得到 `503`，而不是等待一个已死亡的上游。
随后放行一个试探请求：成功则熔断器关闭，失败则它再打开一个窗口。每台服务器有自己的熔断器，由它的重置清除。开启[指标](#启用指标)时，
`mock_server_upstream_circuit_open` 是打开的上游数量。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.forwardProxyCircuitBreakerEnabled`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_ENABLED`

对上游没有说明意义的失败，两边都不计：服务器自己的配置（无效的出站密钥或证书、`forwardProxyBlockPrivateNetworks` 拒绝的目标）、超过 [`maxHeaderSize`](#http-请求头的最大大小)
的上游请求头，或无法到达的上游代理，这样一个坏掉的代理不会打开它背后的每个熔断器。已到达、但表示它无法到达上游的代理，则算作该上游的失败。

### 熔断器失败阈值

使某个上游的熔断器打开所需的、对该上游连续失败的次数。小于 `1` 的值按 `1` 处理。

- **类型** 整数，**默认值** `5`
- **系统属性和属性文件键：** `mockserver.forwardProxyCircuitBreakerFailureThreshold`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_FAILURE_THRESHOLD`

### 熔断器打开窗口（毫秒）

打开的熔断器在放行试探请求之前回答 `503` 的时间，以毫秒计。小于 `1` 的值按 `1` 处理。

- **类型** 整数（毫秒），**默认值** `30000`
- **系统属性和属性文件键：** `mockserver.forwardProxyCircuitBreakerWindowMillis`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_WINDOW_MILLIS`

### 转发请求的 HTTP 代理

每次转发都经过的 HTTP 代理，`host:port`，按 `Host` 请求头寻址。[`noProxyHosts`](#绕过代理的主机) 中的主机直接连接。

- **类型** 字符串（`host:port`），**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardHttpProxy`
- **环境变量：** `MOCKSERVER_FORWARD_HTTP_PROXY`

### 转发请求的 HTTPS 代理

每次转发都经 `CONNECT` 通过的 HTTPS 代理，`host:port`，它同时为 TLS 建立隧道。服务器不解析目的地：它在 `CONNECT` 中发送名称，由代理解析，
这适用于只有代理能解析外部名称的环境。`noProxyHosts` 中的主机直接连接。

- **类型** 字符串（`host:port`），**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardHttpsProxy`
- **环境变量：** `MOCKSERVER_FORWARD_HTTPS_PROXY`

### 转发请求的 SOCKS 代理

每次转发都通过的 SOCKS 代理，`host:port`，TLS 在其内部建立隧道。目的地的名称发给代理，由它解析；地址则按地址发送。`noProxyHosts` 中的主机直接连接。

- **类型** 字符串（`host:port`），**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardSocksProxy`
- **环境变量：** `MOCKSERVER_FORWARD_SOCKS_PROXY`

例如 `-Dmockserver.forwardSocksProxy=127.0.0.1:1090`。

### 转发请求的代理认证用户名

服务器在 `CONNECT` 时提供给上游代理的用户名（HTTPS 代理，或二进制流量的隧道）。

- **类型** 字符串，**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardProxyAuthenticationUsername`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_USERNAME`

### 转发请求的代理认证密码

与之配套的密码。`GET /mockserver/configuration` 从不返回它。

- **类型** 字符串（机密），**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardProxyAuthenticationPassword`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_PASSWORD`

### 对 mock-server 的代理认证的 Realm

当客户端把服务器用作代理却没有提供[所需的凭据](#对-mock-server-的代理认证所需的用户名)时，服务器发送的 `407 Proxy Authentication Required`
的 `Proxy-Authenticate` 请求头中的 realm。它只是客户端显示的标签；不改变谁能进入。

- **类型** 字符串，**默认值** `MockServer HTTP Proxy`
- **系统属性和属性文件键：** `mockserver.proxyAuthenticationRealm`
- **环境变量：** `MOCKSERVER_PROXY_SERVER_REALM`

环境变量是 `MOCKSERVER_PROXY_SERVER_REALM`，与属性名不同。

### 对 mock-server 的代理认证所需的用户名

客户端把服务器用作代理时必须提供的用户名。设置了它和密码后，没有它们的代理请求会得到 `407`。

- **类型** 字符串，**默认值** 无
- **系统属性和属性文件键：** `mockserver.proxyAuthenticationUsername`
- **环境变量：** `MOCKSERVER_PROXY_AUTHENTICATION_USERNAME`

### 对 mock-server 的代理认证所需的密码

与之配套的密码。

- **类型** 字符串（机密），**默认值** 无
- **系统属性和属性文件键：** `mockserver.proxyAuthenticationPassword`
- **环境变量：** `MOCKSERVER_PROXY_AUTHENTICATION_PASSWORD`

### ProxyPass 映射

反向代理映射：路径以某个前缀开头的请求被转发到一个目标，前缀被替换为目标的路径。它们在期望和 CORS 之后、在服务器猜测代理目标之前尝试；第一个匹配的前缀生效。

- **类型** JSON 数组，**默认值** 空：无
- **系统属性和属性文件键：** `mockserver.proxyPass`
- **环境变量：** `MOCKSERVER_PROXY_PASS`

每个条目有 `pathPrefix`（必需，例如 `/api/`）、`targetUri`（必需，带路径的目标，例如 `https://inventory-backend:8443/services/`）和 `preserveHost`（可选，默认 `false`：
`true` 保留请求的 `Host`，而不是目标的）。有了前两项，`GET /api/items/42` 会通过 HTTPS 作为 `GET /services/items/42` 发往 `inventory-backend:8443`。

```bash nocheck
MOCKSERVER_PROXY_PASS='[{"pathPrefix":"/api/","targetUri":"https://inventory-backend:8443/services/"},
  {"pathPrefix":"/auth/","targetUri":"http://auth-server:9090/","preserveHost":true}]' mock-server run -p 1080
```

### 绕过代理的主机

以逗号分隔的主机，服务器直接访问它们，从不经过上游代理，也从不按其 `Host` 把未匹配的请求代理到它们。

- **类型** 列表，**默认值** 空
- **系统属性和属性文件键：** `mockserver.noProxyHosts`
- **环境变量：** `MOCKSERVER_NO_PROXY_HOSTS`

- **上游代理：** 发往被列出主机的转发、代理请求、webhook 或二进制消息会跳过 `forwardHttpProxy`、`forwardHttpsProxy` 和 `forwardSocksProxy`，就像 curl 和 Java 对
  `no_proxy` 和 `http.nonProxyHosts` 所做的那样。没有指明主机和端口的转发按它的 `Host` 请求头检查。直接连接仍然受
  [`forwardProxyBlockPrivateNetworks`](#阻止转发到私有网络ssrf-防护) 约束。
- **未匹配的请求：** `Host` 被列出的请求得到 `404`，而不是被代理。
- **条目**是主机名，精确匹配（`example.com`）；域，`*.internal.corp` 或 `.internal.corp`，匹配该名称及其下的所有名称；或 IP 地址（`192.168.1.1`、`::1`），只匹配以该地址给出的目的地。
  忽略大小写和端口。单独的 `*` 和 CIDR 范围什么也不匹配。名称不会被解析，因此要直接访问某个命名的主机，请列出它的名称。
- 它在启动时固定：带有其他值的 `PUT` 会被忽略并给出警告，因此 API 无法让流量绕过你依赖其做日志记录或数据丢失检查的代理。

### 转发时自动调整 Host 请求头

当带覆盖的转发或转发模板发往一个 `socketAddress` 且没有任何东西设置 `Host` 请求头时，服务器把它设置为目标，这样可以避免检查它的上游返回 `421 Misdirected Request`。
关闭后，保留原来的 `Host`。覆盖中显式设置的、或模板更改的 `Host` 始终保留；`requestModifier` 所做的更改仍会被调整。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.forwardAdjustHostHeader`
- **环境变量：** `MOCKSERVER_FORWARD_ADJUST_HOST_HEADER`

### 转发请求的默认 Host 请求头

每个转发请求的 `Host` 请求头，无论目标是什么，适用于按它路由的上游代理。

- **类型** 字符串，**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardDefaultHostHeader`
- **环境变量：** `MOCKSERVER_FORWARD_DEFAULT_HOST_HEADER`

### 转发请求的凭据

为服务器转发或代理到指定主机的每个请求添加一个请求头（例如 `Authorization`），其值取自环境变量。适用于需要令牌或 API 密钥的上游，而这些凭据不应出现在你的期望、模板、日志、录制和仪表板中。该属性只给出变量名；变量值在启动时读取一次。

- **类型** 字符串，**默认值** 空：不添加任何内容
- **系统属性和属性文件键：** `mockserver.forwardCredentialHeadersByHost`
- **环境变量：** `MOCKSERVER_FORWARD_CREDENTIAL_HEADERS_BY_HOST`

以逗号分隔的 `host=Header-Name:ENV_VAR` 条目列表；同一主机的多个请求头用 `;` 分隔。在主机后加 `:port` 可使条目只匹配该端口：不加端口时，条目匹配该主机的所有 HTTPS 端口，因此请尽量写明端口。带端口的条目优先于不带端口的条目。变量名只能包含字母、数字和 `_`，且不能以 `MOCKSERVER_` 开头。该请求头会替换请求上同名的请求头。

```sh
MOCKSERVER_FORWARD_CREDENTIAL_HEADERS_BY_HOST='api.example.com:443=Authorization:API_TOKEN;X-Tenant:TENANT_ID'
MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE=JVM
API_TOKEN='Bearer eyJhbGciOi...'
```

- **默认仅限 HTTPS。** 要通过明文 HTTP 发送凭据（路径上的任何人都能读取），请把条目写成 `http://host:port=Header-Name:ENV_VAR`；端口必不可少。
- **HTTPS 条目需要经过验证的上游。** 除非 [`forwardProxyTLSX509CertificatesTrustManagerType`](#出站受信任证书组) 为 `JVM`（或为 `CUSTOM` 并设置 `forwardProxyTLSCustomTrustX509Certificates`），且 `forwardProxyTLSHostnameVerificationEnabled` 保持 `true`，否则这些条目不起作用，启动时会给出警告。凭据只通过专为该请求新建、用后即关闭的连接发送；该连接只信任启动时的 JVM 根证书（或仅 `CUSTOM` 文件），绝不信任服务器自己的证书颁发机构，会校验主机名，且不使用 TLS 1.0 和 1.1。若设置了 `forwardProxyPrivateKey` 和 `forwardProxyCertificateChain`，它会出示该客户端证书。通过 `PUT /mockserver/configuration` 更改信任设置不会改变这些连接的信任。
- **哪些请求会带上该请求头。** 仅当请求发往的地址、它唯一的 `Host` 请求头（主机名或 IP 地址加可选端口，不含空格和控制字符）以及它的路径（必须以 `/` 开头）都符合条目时；`TRACE` 和 `CONNECT` 绝不带。名称比较忽略大小写且不做 DNS 查询，因此 `localhost` 与 `127.0.0.1` 不同；IPv6 地址无论怎么书写都能匹配，但带区域标识的地址绝不匹配。
- **适用范围。** 转发期望、代理请求（包括服务器解密的 HTTPS）、HTTP/2、WebSocket 升级、Webhook 和回调。不适用于二进制中继和服务器不解密的 HTTPS，因为服务器无法更改其内容。
- **绝不显示。** 转发的请求按服务器收到时的样子记入日志和录制，不含该请求头，即使关闭了 `redactSecretsInLog` 也是如此。启动时会记录哪些主机接收哪些请求头名称（绝不含值），并对每个被忽略的条目给出警告，按位置（如 `entry 2 header 1`）而非内容指明：格式错误的条目、未设置或为空的变量、含换行符或非可打印 ASCII 字符的值，或由服务器或连接控制的请求头（`Host`、`Content-Length`、`Cookie`、`Transfer-Encoding`、`Connection` 等）。
- **模板。** `systemValue` 绝不读取此处列出的变量，即使它在被忽略的条目中，也即使 [`templateSystemValueAllowList`](#模板系统值允许列表) 涵盖了它。可使用 Java 类的模板仍可能接触到环境，因此该属性设置期间，若设置了 `javascriptAllowedClasses`、使用了 `javascriptDisallowedClasses` 或 `velocityDisallowClassLoading` 为 `false`，启动时会给出警告；这三项只能在服务器启动前更改。
- **启动时固定。** `PUT /mockserver/configuration` 会忽略它并给出警告，`GET` 绝不返回它。

任何能创建期望或把服务器当作代理发送请求的人，都能让它带着凭据向该主机发送请求，但无法读取凭据：只列出所有能使用服务器的人都可以访问的主机，并保持控制平面需要认证。若上游把请求头回显回来，客户端会收到它，且它会被记入日志；明文 HTTP 请求会把它交给路径上的任何上游代理；绝不要列出服务器自己的主机和端口。

### 代理远程主机

每个未匹配的请求被转发到的主机（端口转发），与 [`proxyRemotePort`](#代理远程端口) 配合；`Host` 请求头变为该主机，除非设置了
[`forwardDefaultHostHeader`](#转发请求的默认-host-请求头)。`CONNECT` 或 SOCKS 请求是例外：服务器把它隧道到自身，其中未匹配的请求会发往该隧道自己的目标。
`mock-server proxy --to <host[:port]>` 和 `--proxy-to` 同时设置这两项。

- **类型** 字符串，**默认值** 无；只设置了端口时为 `localhost`
- **系统属性和属性文件键：** `mockserver.proxyRemoteHost`
- **环境变量：** `MOCKSERVER_PROXY_REMOTE_HOST`

### 代理远程端口

[远程主机](#代理远程主机)的端口，`1` 到 `65535`。设置它会开启端口转发。

- **类型** 整数，**默认值** 无
- **系统属性和属性文件键：** `mockserver.proxyRemotePort`
- **环境变量：** `MOCKSERVER_PROXY_REMOTE_PORT`

## 数据面认证配置

发往被 mock 端点（数据面）的请求必须携带的凭据。它默认关闭，并且独立于[控制面的](#控制面认证配置)认证和代理认证。

开启后，请求必须满足下面设置的任意一种方案（Basic、Bearer、API 密钥）；不满足的请求在任何期望被匹配之前就得到 `401 Unauthorized`。没有凭据的 gRPC 请求，
包括双向流和服务器反射，得到 gRPC 状态 `UNAUTHENTICATED`。

- **无论如何设置都开放：** 服务器作为控制面处理的请求、健康、状态和就绪探针、gRPC 健康检查（`grpc.health.v1.Health/Check`）以及 `CONNECT` 请求。任何其他路径，
  包括服务器并不提供的 `/mockserver/...` 路径或 `/mockserverfoo`，都是被 mock 的端点。
- **不涵盖：** DNS mock，因为 DNS 查询不携带凭据。
- **失败即关闭：** 开关已开启而没有设置任何方案时，每个被 mock 的请求都会被拒绝。

```bash nocheck
MOCKSERVER_DATA_PLANE_AUTHENTICATION_REQUIRED=true \
MOCKSERVER_DATA_PLANE_BEARER_AUTHENTICATION_TOKEN=inventory-test-token \
  mock-server run -p 1080
```

### 要求被 mock 的端点进行认证

上述规则的开关。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.dataPlaneAuthenticationRequired`
- **环境变量：** `MOCKSERVER_DATA_PLANE_AUTHENTICATION_REQUIRED`

### 数据面 basic 认证用户名

HTTP Basic 要求的用户名。用户名和密码都设置时，Basic 才开启。

- **类型** 字符串，**默认值** 无
- **系统属性和属性文件键：** `mockserver.dataPlaneBasicAuthenticationUsername`
- **环境变量：** `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_USERNAME`

### 数据面 basic 认证密码

HTTP Basic 要求的密码。

- **类型** 字符串（机密），**默认值** 无
- **系统属性和属性文件键：** `mockserver.dataPlaneBasicAuthenticationPassword`
- **环境变量：** `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_PASSWORD`

### 数据面 basic 认证 realm

设置了 Basic 时，`401` 的 `WWW-Authenticate: Basic realm="..."` 质询中的 realm。

- **类型** 字符串，**默认值** `MockServer`
- **系统属性和属性文件键：** `mockserver.dataPlaneBasicAuthenticationRealm`
- **环境变量：** `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_REALM`

### 数据面 bearer 认证令牌

请求必须以 `Authorization: Bearer <token>` 携带的令牌。设置它即开启 Bearer。

- **类型** 字符串（机密），**默认值** 无
- **系统属性和属性文件键：** `mockserver.dataPlaneBearerAuthenticationToken`
- **环境变量：** `MOCKSERVER_DATA_PLANE_BEARER_AUTHENTICATION_TOKEN`

### 数据面 API 密钥请求头名称

携带 API 密钥的请求头，例如 `X-API-Key`。请求头和值都设置时，API 密钥才开启。

- **类型** 字符串，**默认值** 无
- **系统属性和属性文件键：** `mockserver.dataPlaneApiKeyAuthenticationHeader`
- **环境变量：** `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_HEADER`

### 数据面 API 密钥值

该请求头必须具有的值。

- **类型** 字符串（机密），**默认值** 无
- **系统属性和属性文件键：** `mockserver.dataPlaneApiKeyAuthenticationValue`
- **环境变量：** `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_VALUE`

## 流式代理配置

服务器如何中继流式响应（例如 LLM 的服务器发送事件），以及调用真实模型的 AI 功能。它们的用法见[检查 AI 代理流量](ai-traffic-inspection.md)。

### 启用流式响应

把流式的上游响应一到达就中继给客户端，而不是先完整收集，这样流式 API 通过服务器仍然保持响应。响应按其 `Content-Type`（`text/event-stream`、
`application/vnd.amazon.eventstream`、`application/x-ndjson`）算作流式，或者当请求要求流时（`Accept: text/event-stream`、带有 `"stream": true` 的 JSON 请求体、
Gemini 的 `:streamGenerateContent` 调用）。它适用于来自任何主机的每个被代理的响应。不具备上述任何一项的分块响应照常被收集。关闭后，每个被代理的响应都被完整收集。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.streamingResponsesEnabled`
- **环境变量：** `MOCKSERVER_STREAMING_RESPONSES_ENABLED`

### 流式响应体的最大捕获量

事件日志为仪表板的流量检查器和检索 API 保留流式响应的多少字节。客户端始终得到完整的流；超过上限后，记录的响应体被截断，响应被标记为
`x-mockserver-stream-truncated: true`。调高它可以保留超过 256 KB 的 LLM 补全。

- **类型** 整数（字节），**默认值** `262144`（256 KB）
- **系统属性和属性文件键：** `mockserver.maxStreamingCaptureBytes`
- **环境变量：** `MOCKSERVER_MAX_STREAMING_CAPTURE_BYTES`

### OpenAI responses 存储的最大大小

`OPENAI_RESPONSES` mock 保留它返回的每个响应，无论是否流式，这样客户端可以用 `previous_response_id` 继续，或用 `GET /v1/responses/{id}` 再次获取它。每个保留的响应都包含请求的
`tools`、`instructions` 和 `metadata`，对于每轮都发送大型工具定义的代理，这些会累积起来。这个设置限制它们估算的内存：超过后，最近最少使用的先被丢弃，
但最新的始终保留，被丢弃的响应无法再被链接或获取。无论取何值，最多保留 10,000 个；`0` 只按该数量限制。带有 `"store": false` 的请求从不被保留。它可以在服务器运行时更改。

- **类型** 整数（字节），**默认值** 基于内存：假定堆的二十分之一（1 GB 的堆约为 50 MB）
- **系统属性和属性文件键：** `mockserver.maxOpenAiResponsesSizeInBytes`
- **环境变量：** `MOCKSERVER_MAX_OPEN_AI_RESPONSES_SIZE_IN_BYTES`

### 运行时 LLM 后端（可选）

有些功能会调用你运行的真实 LLM：漂移检测针对线上提供商重放录制的固件、探索性的语义匹配，以及 `PUT /mockserver/explain?narrate=true` 的通俗语言摘要
（[排查匹配问题](troubleshooting-matching.md)）。在设置后端之前它们是关闭的，并且失败即关闭：超时或出错的后端会让该功能表现得像未设置一样，并记录一行日志。
线上模型绝不会出现在匹配或断言的路径上。

后端按从简单到复杂的顺序来自：

1. **提供商自己的变量。** 如果设置了 `OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`GEMINI_API_KEY` 或 `OLLAMA_HOST`（按各提供商的 SDK 读取的方式），服务器会自己找到后端。
2. **一个默认后端**，用下面的属性设置。
3. **具名后端**，写在 JSON 文件中，即 [`llmBackendsConfig`](#运行时-llm-后端可选)，用于多个后端或高级配置。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.llmProvider` | `MOCKSERVER_LLM_PROVIDER` | 字符串 | 无 | 默认后端的提供商：`ANTHROPIC`、`OPENAI`、`OPENAI_RESPONSES`、`GEMINI`、`AZURE_OPENAI`、`OLLAMA` 或 `BEDROCK`。Ollama 不需要密钥，在本地运行。 |
| `mockserver.llmApiKey` | `MOCKSERVER_LLM_API_KEY` | 字符串（机密） | 无 | 默认后端的密钥；在显示配置的任何地方都被遮蔽。 |
| `mockserver.llmModel` | `MOCKSERVER_LLM_MODEL` | 字符串 | 提供商的默认值 | 模型，例如 `gpt-4o`、`claude-sonnet-4-5`，或拉取到 Ollama 中的模型。 |
| `mockserver.llmBaseUrl` | `MOCKSERVER_LLM_BASE_URL` | 字符串（URL） | 提供商的端点 | 另一个端点：本地的 Ollama、兼容 OpenAI 的网关。`AZURE_OPENAI` 没有标准端点，没有它就不发送任何内容（`https://my-resource.openai.azure.com`）。 |
| `mockserver.llmBackendsConfig` | `MOCKSERVER_LLM_BACKENDS_CONFIG` | 字符串（路径或 JSON） | 无 | 具名后端：JSON 文件的路径，或 JSON 本身。 |
| `mockserver.llmRequestTimeoutMillis` | `MOCKSERVER_LLM_REQUEST_TIMEOUT_MILLIS` | 整数（毫秒） | `30000` | 对后端的每次调用可以花多长时间；`llmBackendsConfig` 中后端自己的 `timeoutMillis` 优先。超时会让该功能表现得像未设置一样，绝不会使被 mock 的请求失败。对在 CPU 上运行的模型请调高它。 |
| `mockserver.llmSemanticMatchingEnabled` | `MOCKSERVER_LLM_SEMANTIC_MATCHING_ENABLED` | 布尔值 | `false` | 让 `semanticMatch` 对话谓词向线上模型询问意图是否匹配。它不是确定性的：用它来探索，绝不要用它作为 CI 的门槛。需要后端。 |
| `mockserver.llmExplainNarrationEnabled` | `MOCKSERVER_LLM_EXPLAIN_NARRATION_ENABLED` | 布尔值 | `false` | 让 `PUT /mockserver/explain?narrate=true` 和 `explainUnmatched` 把解释（已去除凭据）发给后端，并在它旁边返回后端给出的简短摘要。关闭时，即使设置了后端，也没有任何解释离开服务器。 |
| `mockserver.llmInferUsageEnabled` | `MOCKSERVER_LLM_INFER_USAGE_ENABLED` | 布尔值 | `false` | 对没有 `usage` 的被 mock 补全，填入近似的 `prompt_tokens` 和 `completion_tokens`，由简单的启发式方法根据文本估算，而不是提供商的计费数字。带有 `usage` 的补全从不被更改。 |
| `mockserver.llmEmbeddingMaxResponseValues` | `MOCKSERVER_LLM_EMBEDDING_MAX_RESPONSE_VALUES` | 整数 | `262144` | 一个被 mock 的嵌入响应可以包含的最大数字个数（输入数 × 维度数，再乘以 Cohere 的嵌入类型数；使用 `encoding_format: "base64"` 时为四倍）。超出则以提供商的错误格式得到 `400`。默认值使响应保持在约 5.6 MB 附近；1,536 维、1,000 个输入的批次需要 `384000`。 |
| `mockserver.llmEmbeddingMaxInputCharacters` | `MOCKSERVER_LLM_EMBEDDING_MAX_INPUT_CHARACTERS` | 整数（字符） | `1048576` | `deterministicFromInput` 嵌入可以转换为向量的最长输入；更长的以提供商的错误格式得到 `400`。构建向量所需的内存随文本长度增长（1,048,576 个全是不同单词的字符约需 175 MB）。默认值高于任何真实提供商的单个输入上限。随机嵌入没有限制。 |

```properties
mockserver.llmProvider=OLLAMA
mockserver.llmRequestTimeoutMillis=15000
```

**在运行时更改端点会清除密钥。** 更改 `llmBaseUrl` 的 `PUT /mockserver/configuration`，或在 `llmBaseUrl` 为空时更改 `llmProvider` 的 `PUT /mockserver/configuration`，
如果同一请求中没有新的 `llmApiKey`，就会清除密钥并记录一条警告，这样密钥绝不会发往它不是为之设置的端点。`GET` 返回的 `***REDACTED***` 不算作密钥。

**`llmBackendsConfig` 及其密钥。** 给出路径时，路径按设置的值显示，密钥留在文件中，服务器从不返回该文件。给出 JSON 本身时，每个 `apiKey` 读回为 `***REDACTED***`，其余内容照常显示；
含有 JSON 但并非恰好一个文档的值会被整体遮蔽。把遮蔽后的文档发回是安全的。对一个你只看到被遮蔽密钥的后端重命名或重新排序，或在密钥仍被遮蔽的情况下更改它的 `baseUrl` 或 `provider`，
会使文档的任何部分都不被应用并记录一条警告：请连同更改一起发送该后端的真实密钥。

### LLM 固件（VCR）录制与回放

把 LLM 和 MCP 流量录制为可以提交的固件文件并回放，使用 MCP 工具 [`record_llm_fixtures`](mcp-tools.md#record_llm_fixtures) 和
[`load_expectations_from_file`](mcp-tools.md#load_expectations_from_file)。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.fixtureBodyRedactFields` | `MOCKSERVER_FIXTURE_BODY_REDACT_FIELDS` | JSON 字段名列表 | 空 | 除始终被遮蔽的请求头之外，其值在录制的请求体中被遮蔽的字段：`api_key,password,token`。 |
| `mockserver.llmVcrStrict` | `MOCKSERVER_LLM_VCR_STRICT` | 布尔值 | `false` | 加载固件时，为每个 cassette 路径添加一个低优先级的兜底期望，这样没有任何录制与之匹配的请求会得到 `599`，而不是漏过去：未录制的调用会在测试中暴露出来。工具的 `strict` 参数按每次调用设置它。 |
| `mockserver.llmOptimisationMaxCalls` | `MOCKSERVER_LLM_OPTIMISATION_MAX_CALLS` | 整数 | `200` | 优化报告或简报（`GET /mockserver/llm/optimisationReport`、`export_optimisation_report` 工具）所取的已捕获 LLM 调用的最大数量；保留最新的。 |

### 漂移检测

服务器是否把转发的响应与针对相同请求的 mock 进行比较，以便发现真实服务何时偏离了它们。记录的含义见[漂移检测](drift-detection.md)。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.driftDetectionEnabled` | `MOCKSERVER_DRIFT_DETECTION_ENABLED` | 布尔值 | `true` | 开关。关闭后，比较及其对每个请求的少量开销都被跳过。分析在后台运行，尽力而为：到达速度超过分析速度的响应会被跳过而不是排队，并计入 `mock_server_dropped_drift_analyses`。 |
| `mockserver.driftSampleRate` | `MOCKSERVER_DRIFT_SAMPLE_RATE` | 数字，`0.0` 到 `1.0` | `1.0` | 被分析的转发响应所占的比例：`0.1` 是十分之一。超出范围的值会被调整到较近的边界。 |
| `mockserver.driftSemanticAnalysisEnabled` | `MOCKSERVER_DRIFT_SEMANTIC_ANALYSIS_ENABLED` | 布尔值 | `false` | 配合[运行时 LLM 后端](#运行时-llm-后端可选)，为每条漂移记录添加严重程度（`BREAKING`、`WARNING`、`INFORMATIONAL`）和模型给出的一句话解释；没有后端时，记录保留其结构化数据。 |
| `mockserver.driftResponseTimeThresholdMs` | `MOCKSERVER_DRIFT_RESPONSE_TIME_THRESHOLD_MS` | 整数（毫秒） | `0`（关闭） | 每当某个期望最近 100 个响应的 p95 响应时间超过这个值时，产生一条 `PERFORMANCE` 漂移记录。 |
| `mockserver.driftAlertWebhookEnabled` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_ENABLED` | 布尔值 | `false` | 把每个严重程度足够的漂移 `POST` 到 `driftAlertWebhookUrl`，使 CI 作业或聊天机器人无需轮询 `GET /mockserver/drift` 就能作出反应。尽力而为：缓慢或失败的端点不会改变其他任何东西。 |
| `mockserver.driftAlertWebhookUrl` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_URL` | 字符串（URL） | 空：没有 webhook | 告警发往的位置。请求体为 `{"event":"mockserver.drift.alert","epochTimeMs":...,"severity":...,"drift":{...}}`。 |
| `mockserver.driftAlertSeverityThreshold` | `MOCKSERVER_DRIFT_ALERT_SEVERITY_THRESHOLD` | `BREAKING`、`WARNING` 或 `INFORMATIONAL` | `BREAKING` | 触发告警的最低严重程度；`INFORMATIONAL` 对每个漂移都告警。没有语义分析时，严重程度来自漂移的种类：状态以及被移除或更改的模式是 `BREAKING`，请求头是 `WARNING`，新增是 `INFORMATIONAL`。 |
| `mockserver.driftAlertCooldownMillis` | `MOCKSERVER_DRIFT_ALERT_COOLDOWN_MILLIS` | 整数（毫秒） | `60000` | 同一个漂移（期望、种类和字段）在每个窗口内最多告警一次。 |

### 控制面审计日志

内存中一份有界、只追加的日志，记录通过控制面所做的更改（创建或清除期望等）：谁在何时、从何处更改了什么，适用于团队共享的服务器。它不是流量日志：
不保留请求头或请求体，只保留去除了机密的调用结构和简短的摘要（“Created or updated expectations”）。重置会清空它，只留下这次重置的记录。用
`GET /mockserver/audit` 读取它（`?limit=<n>`，默认 200，最多 1000）。仪表板的 Audit Trail 显示它是否开启，但无法开启它。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.controlPlaneAuditEnabled` | `MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED` | 布尔值 | `false` | 记录每一次获授权的更改。在启动时设置：`PUT` 无法更改它，因此调用者无法为了隐藏它接下来的行为而把它关闭。 |
| `mockserver.controlPlaneAuditMaxEntries` | `MOCKSERVER_CONTROL_PLANE_AUDIT_MAX_ENTRIES` | 整数 | `1000` | 保留多少条目；最旧的先被丢弃。在启动时读取。 |
| `mockserver.controlPlaneAuditReads` | `MOCKSERVER_CONTROL_PLANE_AUDIT_READS` | 布尔值 | `false` | 也记录只读调用（`GET`、`/retrieve`、`/verify`）。 |
| `mockserver.auditLogFile` | `MOCKSERVER_AUDIT_LOG_FILE` | 字符串（路径） | 空：没有文件 | 同时把每个条目作为一行 JSON 追加到这个文件，形成在重启和重置之后仍然保留的记录。缺失的目录会被创建；文件只会增长，因此请用 `logrotate` 之类轮转它。如果无法写入，会记录一条警告并放弃该文件；请求和内存中的日志从不受影响。在启动时设置。 |

### 控制面 OIDC 认证

要求控制面调用携带由你的身份提供商签发的 OIDC bearer 令牌（`Authorization: Bearer <jwt>`），这样只有持有者才能读取或更改服务器的状态。服务器根据提供商的 JWKS 检查签名、
颁发者和/或受众（至少必须设置一个），以及所要求的作用域（如果有）；令牌的 `sub` 成为[审计日志](#控制面审计日志)中的主体。被 mock 的流量不受影响。
每个 OIDC 设置都在启动时固定：`PUT` 无法关闭认证或信任另一个提供商。[控制面认证](control-plane-auth.md)把它与其他方法放在一起讲。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.controlPlaneOidcAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED` | 布尔值 | `false` | 开关。 |
| `mockserver.controlPlaneOidcIssuer` | `MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER` | 字符串（URL） | 空 | 期望的 `iss`；没有 JWKS URI 时，通过它的 `/.well-known/openid-configuration` 查找密钥。 |
| `mockserver.controlPlaneOidcJwksUri` | `MOCKSERVER_CONTROL_PLANE_OIDC_JWKS_URI` | 字符串（URL） | 空：从颁发者查找 | 签名密钥所在的位置；远程主机使用 `https`。 |
| `mockserver.controlPlaneOidcAudience` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE` | 字符串 | 空 | 期望的 `aud`。 |
| `mockserver.controlPlaneOidcRequiredScopes` | `MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES` | 列表，以逗号或空格分隔 | 空：任何有效令牌 | 令牌必须持有的作用域：`mockserver.write,mockserver.read`。 |
| `mockserver.controlPlaneOidcScopeClaim` | `MOCKSERVER_CONTROL_PLANE_OIDC_SCOPE_CLAIM` | 字符串 | `scope` | 保存作用域的声明，例如 `roles`。 |

### 控制面授权

控制面调用的角色，来自 [OIDC](#控制面-oidc-认证) 已验证的主体的作用域或组：`read`、`mutate` 和 `admin`，每个都包含前一个。读取（retrieve、verify、diff 以及所有 `GET`）
需要 `read`；其他一切（创建期望、clear、reset）需要 `mutate`。两个设置都在启动时固定，因此调用者无法把它关闭，也无法给自己授予角色。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.controlPlaneAuthorizationEnabled` | `MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED` | 布尔值 | `false` | 开关。关闭时，已认证的调用不再作进一步检查。 |
| `mockserver.controlPlaneScopeMapping` | `MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING` | `scope=role` 的列表 | 空 | `platform-admins=admin,qa-team=mutate,viewers=read`。主体的各作用域中最高的角色生效。没有任何已映射作用域的主体，其每一次更改都被拒绝，并且除非有角色被映射，其每一次读取也被拒绝：拒绝以 `403` 和 `Forbidden for control plane` 应答（原因记录在日志中，不发送），并以 `outcome=FORBIDDEN` 写入审计。 |

### 交互式断点

在请求（转发之前）、响应（来自上游）、流帧或双向连接的入站帧处暂停被代理或转发的交互，供你通过回调 WebSocket 或在仪表板中检查、修改、继续或中止它们。
通过 `PUT /mockserver/breakpoint/matcher` 注册匹配器来开启它们，在没有注册任何匹配器时没有任何开销。被扣住的交互在等待期间不占用线程。
API 见[交互式断点](interactive-breakpoints.md)。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | 整数（毫秒） | `30000` | 一个交互或帧最多可以被扣住多久，之后自行继续；四种类型共用一个值。 |
| `mockserver.breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | 整数 | `50` | 同时被扣住的交互数量上限，请求和响应合计；超出后，新的交互直接通过。 |

### 混沌自动停止熔断器

针对服务范围的[混沌实验](chaos-testing.md)的安全停止机制：它在滑动窗口内统计混沌配置注入的破坏性故障（`error` 5xx、`drop`、`quota`），超过阈值后，把每个有效的服务范围配置都关闭。
`latency`、`slow`、`truncate`、`malformed` 和 `graphql` 故障不计入，因此只含延迟的实验永远不会被停止。停止会把 `mock_server_active_service_chaos` 设为 `0`，并使
`mock_server_chaos_auto_halt_total` 加一。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | 布尔值 | `false` | 开关；关闭时没有任何开销。 |
| `mockserver.chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | 整数 | `50` | 窗口内使混沌停止的破坏性故障数。 |
| `mockserver.chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | 整数（毫秒） | `60000` | 窗口。 |

例如，在 30 秒内出现超过 20 个错误后停止：`MOCKSERVER_CHAOS_AUTO_HALT_ENABLED=true`、`MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD=20`、`MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS=30000`。

### 速率限制的最大命名配额数

期望的 `rateLimit` 在其请求超过限制后回答 `429 Too Many Requests`，并带有 `Retry-After` 和 `X-RateLimit-*` 请求头；每个具名限制，或每个没有名称的期望，各保持一个计数器。
这个设置限制服务器保留多少计数器。超过上限后，需要新计数器的请求会被放行，因此许多名称既不会耗尽内存，也不会引起意外的限流。

- **类型** 整数，**默认值** `10000`
- **系统属性和属性文件键：** `mockserver.rateLimitMaxNamedQuotas`
- **环境变量：** `MOCKSERVER_RATE_LIMIT_MAX_NAMED_QUOTAS`

库存服务上的两个限制：每分钟 100 个请求的固定窗口，以及容量 20、每秒补充 5 个的令牌桶：

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}" },
  "rateLimit": {
    "name": "inventory-account", "algorithm": "fixed_window", "limit": 100, "windowMillis": 60000, "retryAfter": "60"
  }
}
```

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory" },
  "httpResponse": { "statusCode": 200, "body": "[]" },
  "rateLimit": { "algorithm": "token_bucket", "burst": 20, "refillPerSecond": 5 }
}
```

### 连接生命周期故障与抢占模拟

模仿服务器死亡或关闭的故障：响应进行到一半时重置（`resetMidResponse`）、缓慢关闭（`slowCloseDelay`）和 HTTP/2 `GOAWAY`（`http2GoAway`），通过 `PUT /mockserver/tcpChaos` 注册；
以及抢占模拟（`PUT /mockserver/preemption`），服务器在其中封锁自己：新的数据面请求被拒之门外（HTTP/1.1 得到带有 `Retry-After` 和 `Connection: close` 的 `503`，HTTP/2 得到 `GOAWAY`），
而进行中的请求则排空，就像 Kubernetes 节点排空或 Spot 回收时那样。它从不停止服务器，控制面也从不被封锁。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.connectionLifecycleChaosEnabled` | `MOCKSERVER_CONNECTION_LIFECYCLE_CHAOS_ENABLED` | 布尔值 | `true` | 这些故障和封锁的开关。在注册故障之前，响应路径上不会有任何变化；关闭时，没有任何故障会生效。 |
| `mockserver.preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | 整数（毫秒） | `86400000`（24 小时） | 模拟的排空窗口及其死人开关 TTL 的上限，这样错误的值无法让服务器被封锁更长时间。 |
| `mockserver.connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | 布尔值 | `true` | 把响应中途的重置算作[自动停止](#混沌自动停止熔断器)的破坏性故障。`GOAWAY` 和 `503` 封锁从不计入。 |

### SLO 判定

为每次转发的往返保留一个样本（延迟、是否出错、范围、主机），这样 `PUT /mockserver/verifySLO` 就可以对照它们评判诸如“p95 低于 500 ms”或“错误率低于 1%”之类的目标，并回答 `PASS`、`FAIL` 或
`INCONCLUSIVE`。它不需要[指标](#启用指标)。关闭跟踪时，`verifySLO` 回答 `403`；`400` 表示目标的格式有误。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | 布尔值 | `false` | 开关；关闭时，转发路径不记录任何内容。 |
| `mockserver.sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | 整数（毫秒） | `600000`（10 分钟） | 样本最老可以有多老，从最新的样本算起。 |
| `mockserver.sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | 整数 | `50000` | 最多保留的样本数；最旧的先被丢弃。 |

### 负载生成

让服务器根据具名[负载场景](load-injection.md)对目标产生负载：用 `PUT /mockserver/loadScenario` 注册（它不运行场景），用 `PUT /mockserver/loadScenario/start` 按名称启动（可以同时启动多个，并各自带有可选的延迟），
用 `GET /mockserver/loadScenario` 和 `GET /mockserver/loadScenario/{name}` 跟踪，用 `PUT /mockserver/loadScenario/stop` 停止。场景的步骤通过若干阶段运行，这些阶段保持或逐步增减虚拟用户（`VU`，闭环模型）或到达速率（`RATE`，开环模型），
或者暂停；增减遵循 `LINEAR`、`QUADRATIC` 或 `EXPONENTIAL` 曲线，模板可以让每次迭代有所不同（`$iteration.index`）。产生的流量为 `verifySLO` 所评判的样本提供数据。

注册始终被允许；在开启负载生成之前，启动会回答 `403`，因此服务器绝不会在无人要求时产生流量。即使开启后，下面的上限以及对进行中请求数和每秒请求数的实时限制，也能防止场景使服务器过载。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.loadGenerationEnabled` | `MOCKSERVER_LOAD_GENERATION_ENABLED` | 布尔值 | `false` | 允许启动运行。 |
| `mockserver.loadGenerationMaxVirtualUsers` | `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | 整数 | `50` | 一个场景最多可以驱动的虚拟用户数；要求更多的配置会被拒绝。 |
| `mockserver.loadGenerationMaxInFlightRequests` | `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | 整数 | `200` | 未应答请求的最大数量，实时强制执行，这样缓慢的目标不会堆积工作。 |
| `mockserver.loadGenerationMaxRequestsPerSecond` | `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | 整数 | `500` | 每秒发送的最大请求数，由令牌桶实时强制执行。 |
| `mockserver.loadGenerationMaxDurationMillis` | `MOCKSERVER_LOAD_GENERATION_MAX_DURATION_MILLIS` | 整数（毫秒） | `3600000`（1 小时） | 场景最长可以运行多久；更长的配置会被拒绝。 |
| `mockserver.loadGenerationMaxSteps` | `MOCKSERVER_LOAD_GENERATION_MAX_STEPS` | 整数 | `50` | 一个场景中的最大步骤数。 |
| `mockserver.loadGenerationMaxRate` | `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | 数字 | `5000.0` | `RATE` 阶段可以要求的最高到达速率，以每秒迭代数计。 |
| `mockserver.loadGenerationMaxStages` | `MOCKSERVER_LOAD_GENERATION_MAX_STAGES` | 整数 | `20` | 一个配置中的最大阶段数；具名形状按它展开后的阶段数计算（每个 `STAIRS` 步骤算一个），并且展开从不超过 10,000。 |
| `mockserver.loadGenerationMaxConcurrentScenarios` | `MOCKSERVER_LOAD_GENERATION_MAX_CONCURRENT_SCENARIOS` | 整数 | `10` | 同时处于等待或运行状态的场景数量上限；超出的启动会被拒绝。注册不受限制。 |
| `mockserver.loadGenerationSuppressEventLog` | `MOCKSERVER_LOAD_GENERATION_SUPPRESS_EVENT_LOG` | 布尔值 | `true` | 被读取并报告，但不改变任何内容：场景发送的请求从不成为发送方服务器日志的条目，而以服务器自己的端口为目标的场景，无论取何值，都像任何请求一样被接收并记录。 |
| `mockserver.loadScenarioInitializationJsonPath` | `MOCKSERVER_LOAD_SCENARIO_INITIALIZATION_JSON_PATH` | 字符串（路径） | 空 | 启动时注册的场景的 JSON 数组，状态为 `LOADED`，可以按名称启动。 |

### LLM 令牌与成本指标

开启[指标](#启用指标)时，读取被转发的 LLM 响应的令牌用量，并统计到 `mock_server_llm_input_tokens`、`mock_server_llm_output_tokens` 和 `mock_server_llm_cost_usd` 中，
以 `provider` 和 `model` 为标签。成本来自公布的提供商价格：是估算，不是账单。它与 GenAI span 使用的读取方式相同，即使追踪关闭也会进行。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | 布尔值 | `false` | 开关；关闭时，不会为了用量而读取转发的请求体。 |
| `mockserver.llmCostBudgetUsd` | `MOCKSERVER_LLM_COST_BUDGET_USD` | 数字（美元） | `-1.0`（关闭） | 所有 LLM 补全（mock 的和转发的）成本的预算。一旦超出，每次 LLM 转发（转发期望、断点续行、未匹配的代理、`proxyPass` 路由）都得到 `429`；其他转发继续。负数、空值或格式错误的值从不阻止。触发情况显示在仪表板的 Circuit Breakers 和 `mock_server_llm_cost_budget_tripped` 中；重置会清除它们。 |

流式调用在其流结束时，根据提供商在其中报告的用量被统计；没有用量的流不被统计，并记录一条警告（OpenAI Chat Completions 只有在客户端设置了 `stream_options.include_usage` 时才报告它）。
通过 `proxyPass` 路由的调用在预算被超出后会被阻止，但尚未计入预算。预算见 [LLM 响应 mock](llm-response-mocking.md)。

### 按期望的匹配计数器

开启[指标](#启用指标)时，每当期望应答一个请求就计数一次，记为 `mock_server_expectation_matched_total{expectation_id="..."}`，以显示哪些期望被使用、哪些从未被使用。
每个期望都会增加一个标签值，因此指标序列随期望增长：在 CI 中没有问题，对于有许多期望的长期运行服务器则值得考虑。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.perExpectationMetricsEnabled`
- **环境变量：** `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED`
- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.perExpectationMetrics`
- **环境变量：** `MOCKSERVER_PER_EXPECTATION_METRICS`

第二个名称是同一个开关的旧拼写。

### 在录制的期望中遮蔽机密

在从被代理流量录制的期望中，用 `***REDACTED***` 遮蔽凭据请求头（`Authorization`、`Cookie`、`Set-Cookie`、`x-api-key`、`api-key`）、Cookie 和查询凭据，
无论在哪里检索它们：JSON、生成的客户端代码，以及写入磁盘的文件。被遮蔽的录制无法再对需要凭据的上游回放：要分享或存储录制时请开启它，要对受保护的上游回放时请保持关闭。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.redactSecretsInRecordedExpectations`
- **环境变量：** `MOCKSERVER_REDACT_SECRETS_IN_RECORDED_EXPECTATIONS`

### 对录制的期望去重

检索录制的期望时（JSON、代码或持久化），把仅在路径中的 id 上不同的请求（`/inventory/41`、`/inventory/42`）合并为一个模板化的期望（`/inventory/{id}`）。它很谨慎：
从不合并响应不同的期望，从不放宽单个录制的 id，并保持顺序。录制的条目本身不会改变。它还会启用 [`templatizeRecordedValues`](#将录制的值模板化)。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.deduplicateRecordedExpectations`
- **环境变量：** `MOCKSERVER_DEDUPLICATE_RECORDED_EXPECTATIONS`

### 将录制的值模板化

开启 [`deduplicateRecordedExpectations`](#对录制的期望去重) 时，还会把看起来易变的值变成匹配器，使录制能匹配下一次运行的流量：在查询参数、请求头和 JSON 请求体中，
UUID、较长的数字 id、ISO-8601 日期和日期时间、毫秒时间戳、JWT 和较长的不透明令牌会变成正则（查询或请求头中为 `.+`，JSON 请求体中为 `${json-unit.regex}` 占位符）。
凭据和关联请求头（`Authorization`、`Cookie`、`x-api-key` 等）始终被泛化。短字符串、单词、布尔值、小数字（页面大小、状态）和常见的内容类型保持录制时的样子。没有去重时它不起作用。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.templatizeRecordedValues`
- **环境变量：** `MOCKSERVER_TEMPLATIZE_RECORDED_VALUES`

### 录制的请求体文件目录

用 `extractBodiesLargerThan=<bytes>` 检索录制的期望时，大型响应体存放的位置：每个较大的请求体以其内容的哈希保存，期望指向该文件，这样录制保持较小。
为空时，这样的检索回答 `400`。文件只写在这里，绝不写在调用所指定的位置；目录缺失时会被创建。请使用专用目录：同名文件会被复用或替换，且服务器从不删除这些文件。
在启动前设置；`PUT /mockserver/configuration` 会忽略它并给出警告。

- **类型** 字符串（目录），**默认值** 空：关闭
- **系统属性和属性文件键：** `mockserver.recordedBodyFilesDirectory`
- **环境变量：** `MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY`

请求体按录制时的样子写入，包括机密：[`redactSecretsInRecordedExpectations`](#在录制的期望中遮蔽机密) 遮蔽的是请求头、Cookie 和查询参数，而不是请求体。
请保持该目录私有，并在分享之前检查文件。

### 在事件日志和仪表板中遮蔽机密

在显示事件日志的任何地方，用 `***REDACTED***` 遮蔽凭据：控制台、检索到的日志和各种格式的录制请求（包括 HAR 和 cURL）、仪表板、不匹配的解释以及验证失败的消息。
它涵盖请求头 `Authorization`、`Proxy-Authorization`、`Cookie`、`Set-Cookie`、`x-api-key` 和 `api-key`、Cookie 值、查询凭据（`?key=`、`access_token`）、
[`fixtureBodyRedactFields`](#llm-固件vcr录制与回放) 中列出的 JSON 请求体字段、错误消息，以及[磁盘捕获](#将录制的请求持久化到磁盘ndjson)文件。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.redactSecretsInLog`
- **环境变量：** `MOCKSERVER_REDACT_SECRETS_IN_LOG`

- 遮蔽在每次显示日志时进行，因此它也涵盖在它开启之前录制的请求；已经写出的控制台行和文件不会被重写。
- 匹配和验证看到的仍是真实的值：哪个期望匹配没有任何变化。
- 在文本引用凭据的地方（不匹配的解释），该值的每一次出现都被遮蔽，因此简短或常见的值可能会遮蔽该消息中其他位置的相同文本。超过 4,096 个字符的值，或超出一个条目前 10,000 个值或 262,144 个字符的值，
  只在它们自己的字段中被遮蔽，并给出一次性警告。
- 每次显示日志都会消耗 CPU：检索 2,000 个被代理的条目耗时约为 1.6 倍，列出 10,000 个请求的验证失败约为 2.5 倍。

同时开启 [`redactSecretsInRecordedExpectations`](#在录制的期望中遮蔽机密)，可以在机密能被看到的所有地方都遮蔽它们。

### 记录原始网络流量

被接受，但没有作用：无论开启与否，服务器都不会把原始流量写到它的控制台。它在启动前设置（`PUT /mockserver/configuration` 会拒绝它）。要查看客户端发送了什么，请检索录制的请求或事件日志的
`LOG_ENTRIES`（[调试](debugging.md)），或者在服务器之外用 `tcpdump` 或放在它前面的代理捕获流量。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.logRawNetworkTraffic`
- **环境变量：** `MOCKSERVER_LOG_RAW_NETWORK_TRAFFIC`

## 仪表板分析配置

仪表板可以把匿名使用事件发送到你运行的 PostHog 实例。除非同时设置了端点和密钥，否则它什么也不发送，而镜像两者都没有设置。会发送什么以及关闭它的所有方法，见[仪表板隐私](dashboard-privacy.md)。

### 启用仪表板分析

总开关：`false` 让分析代码根本不加载，没有获取、没有事件、没有同意横幅，无论其他设置如何。仅设置 `true` 而没有端点和密钥，则什么也不会发生。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.dashboardAnalyticsEnabled`
- **环境变量：** `MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED`

### 仪表板分析端点

你的 PostHog 实例的基础 URL（它的 `api_host`，例如 `https://posthog.example.com`）。为空时，分析是关闭的；服务器从不回退到 PostHog 的云服务。在启动前设置：`PUT` 无法更改它，
因此调用者无法把每个仪表板查看者的事件发往别处。

- **类型** 字符串（URL），**默认值** 空：分析关闭
- **系统属性和属性文件键：** `mockserver.dashboardAnalyticsEndpoint`
- **环境变量：** `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT`

### 仪表板分析密钥

该实例的 PostHog 项目密钥，仅可写入。为空时，分析是关闭的。它随配置一起到达浏览器中的仪表板，只能发送事件，不能读取事件。

- **类型** 字符串，**默认值** 空：分析关闭
- **系统属性和属性文件键：** `mockserver.dashboardAnalyticsKey`
- **环境变量：** `MOCKSERVER_DASHBOARD_ANALYTICS_KEY`

### 仪表板分析发行版

发送事件的是服务器的哪个构建，作为每个 `app_open` 事件的 `distribution`：`docker-standard`、`docker-graaljs`、`docker-clustered`、`docker-http3`、`helm` 或 `binary`；
任何其他值都以 `unknown` 发送。镜像设置 `docker-standard`（集群构建为 `docker-clustered`），Helm chart 设置 `helm`；无需自己设置它。

- **类型** 字符串，**默认值** 空
- **系统属性和属性文件键：** `mockserver.dashboardAnalyticsDistribution`
- **环境变量：** `MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION`

### OpenTelemetry（指标、GenAI span 和追踪上下文）

通过 OTLP（HTTP 和 protobuf）导出到 OpenTelemetry collector，分为几个部分，每个默认都是关闭的，并且软性失败：启动时的错误只记录一行，绝不会停止服务器或影响响应。
导出的内容见[可观测性](observability.md)。

**指标**把服务器的指标（请求、匹配、动作、LLM 和混沌计数器）推送到 OTLP，与 Prometheus 端点并存或取代它；它们读取相同的值，因此两种视图一致。进程指标是 OpenTelemetry 的
（`process.cpu.time`、`process.memory.usage`、`process.thread.count` 等）。**GenAI span** 为服务器应答或转发的每个 LLM 补全发出一个 span，遵循 GenAI 语义约定：提供商
（`gen_ai.system`，转发时从目标主机得出）、模型、令牌用量和结束原因。两者都不添加自动插桩。**追踪上下文**读取传入请求的 W3C `traceparent` 和 `tracestate`。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | 布尔值 | `false` | 推送指标。 |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | 整数（秒） | `60` | 推送频率。 |
| `mockserver.otelMetricsTemporality` | `MOCKSERVER_OTEL_METRICS_TEMPORALITY` | `cumulative` 或 `delta` | `cumulative` | 计数器和直方图的报告方式：累计总数，或自上次推送以来的变化。`delta` 适合 New Relic 这类后端，它们因此保留更少的指标序列。Prometheus 始终是累计的；其他值按 `cumulative` 处理。 |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | 布尔值 | `false` | 发出 GenAI span。 |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | 字符串（URL） | 空：`OTEL_EXPORTER_OTLP_ENDPOINT`，否则 `http://localhost:4318` | collector 的基础 URL；会添加 `/v1/metrics` 和 `/v1/traces`。空白视为未设置。 |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | 布尔值 | `false` | 把请求的 `traceparent`（和 `tracestate`）复制到 mock 的响应上，以便在分布式追踪中关联请求与响应。 |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | 布尔值 | `false` | 为没有 `traceparent` 的请求生成新的随机追踪 id。 |

```bash nocheck
MOCKSERVER_OTEL_METRICS_ENABLED=true MOCKSERVER_OTEL_TRACES_ENABLED=true \
MOCKSERVER_OTEL_ENDPOINT=http://otel-collector:4318 mock-server run -p 1080
```

### Prometheus remote write（推送指标）

按一定间隔把 `/mockserver/metrics` 所提供的指标序列（整个注册表）推送到 Prometheus remote-write 端点，适用于短命的 Pod 和没有抓取器的环境：启用 `--web.enable-remote-write-receiver` 的 Prometheus、Grafana Cloud
和 Mimir、New Relic、VictoriaMetrics、Thanos Receive。始终是累计的。它默认关闭并且软性失败：失败的推送只记录一行。凭据从不被记录。

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.prometheusRemoteWriteEnabled` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_ENABLED` | 布尔值 | `false` | 推送。 |
| `mockserver.prometheusRemoteWriteUrl` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_URL` | 字符串（URL） | 空 | `POST` 的目标位置，例如 `http://prometheus:9090/api/v1/write`。开启推送而它为空时，记录一条警告，什么也不推送。 |
| `mockserver.prometheusRemoteWriteProtocolVersion` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_PROTOCOL_VERSION` | `v1` 或 `v2` | `v1` | `v2`（Remote-Write 2.0）对标签做驻留并携带元数据；只有在接收方支持时才使用。其他值按 `v1` 处理。 |
| `mockserver.prometheusRemoteWriteIntervalSeconds` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_INTERVAL_SECONDS` | 整数（秒） | `60` | 推送频率；至少为 `1`。 |
| `mockserver.prometheusRemoteWriteBearerToken` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BEARER_TOKEN` | 字符串（机密） | 无 | bearer 令牌；优先于 Basic。 |
| `mockserver.prometheusRemoteWriteBasicAuthUsername` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_USERNAME` | 字符串 | 无 | Basic 用户名，在没有令牌时使用。 |
| `mockserver.prometheusRemoteWriteBasicAuthPassword` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_PASSWORD` | 字符串（机密） | 无 | Basic 密码。 |
| `mockserver.prometheusRemoteWriteHeaders` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_HEADERS` | `name=value` 的列表 | 空 | 额外的请求头，以逗号分隔，最后应用（因此自定义的 `Authorization` 优先）：New Relic 的 `Api-Key`、Mimir 的 `X-Scope-OrgID`。 |

`GET /mockserver/configuration` 会遮蔽该列表中的凭据请求头：`Api-Key=NRAK-1234,X-Scope-OrgID=tenant-a` 读回为 `Api-Key=***REDACTED***,X-Scope-OrgID=tenant-a`，
把它发回去会保留真实的密钥。如何编辑这样的列表，见[读回配置时的凭据](#读回配置时的凭据)。

### 流式响应空闲超时

当流式的上游响应在这么多秒内没有发送任何内容时将其关闭，并把已捕获的部分记录为被截断；客户端的响应以不完整的状态结束。每个数据块都会重新计时，
而等待慢速客户端取走已到达内容的时间不计入；停止读取的客户端则由[响应写入停滞超时](#响应写入停滞超时)切断。`0` 从不因空闲而关闭流，因此停滞的上游会永远占着它的连接。

- **类型** 整数（秒），**默认值** `60`
- **系统属性和属性文件键：** `mockserver.streamIdleTimeoutSeconds`
- **环境变量：** `MOCKSERVER_STREAM_IDLE_TIMEOUT_SECONDS`

### 客户端关闭的流记录为已完成

客户端在中途关闭的流式转发（断开连接，或重置其 HTTP/2、HTTP/3 流）默认被记录为被截断，且没有块的时间信息。开启后，它改为被记录为已完成，保留
`x-mockserver-chunk-delays-ms`，并标记 `x-mockserver-stream-closed-by-client: true`，这样客户端自行提前离开的流，其记录会作为完整的流回放。只有客户端发起的关闭才算：
上游中断的流，以及服务器自己造成的每一种关闭（响应写入停滞、错误或混沌动作、协议或 QUIC 传输错误、隧道的一侧、停止、断点的
`CLOSE`），仍被记录为被截断，且以最先发生的关闭为准。服务器因自身原因关闭的、以连接关闭来界定结束的上游响应（没有 `Content-Length`，也不是分块的）同样被记录为被截断，无论本属性开启与否。
`PUT /mockserver/configuration` 对此后开始的流生效。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.recordClientClosedStreamsComplete`
- **环境变量：** `MOCKSERVER_RECORD_CLIENT_CLOSED_STREAMS_COMPLETE`

### 停止时记录仍打开的流

流式转发在其流结束时才被记录，因此上游永不结束的流（例如事件流）会在服务器先停止时丢失。开启后，停止（`PUT /mockserver/stop`、进程内的
`stop()`，或命令行的 `SIGINT`、`SIGTERM`）会先结束每个仍打开的被记录的流：客户端看到流的正常结束，该转发被记录为已完成，带有
`x-mockserver-chunk-delays-ms` 和头 `x-mockserver-stream-closed-by-mockserver-stop: true`。随后停止会等待记录写入
`persistedRecordedExpectationsPath`。停止的所有路径共用一次 5 秒的等待：之后的调用仍会结束此后打开的流，但只等待剩余的时间，未能及时记录的流会在一条
`WARN` 中报告一次。[`maxStreamingCaptureBytes`](#流式响应体的最大捕获量) 仍限制保留的内容。设置它还会使信号像 `PUT /mockserver/stop` 一样停止服务器
（[停止](operations.md#停止)）。`PUT /mockserver/configuration` 对此后开始的流生效。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.recordOpenStreamsOnStop`
- **环境变量：** `MOCKSERVER_RECORD_OPEN_STREAMS_ON_STOP`

### 记录被截断流的时序

被记录为截断的流式转发（上游未结束就关闭或重置它、空闲超过
[`streamIdleTimeoutSeconds`](#流式响应空闲超时)、它的上游调用失败，或超过
[`maxStreamingCaptureBytes`](#流式响应体的最大捕获量)）默认不带分块时序。开启后，它会保留截断前已捕获分块的
`x-mockserver-chunk-delays-ms`，并仍标记为 `x-mockserver-stream-truncated: true`；截断之后不再计时，因此内存保持有界。随后
`record_llm_fixtures` 会把带这种时序的截断 `text/event-stream` 记录转成 SSE 响应，按记录的延迟重放截断前捕获的事件，略去被截断在中途的事件，
加上 `x-mockserver-fixture-warning` 头，并让流正常结束。其他内容类型的截断记录，以及关闭本项时的所有记录，仍像以前一样变成单个静态响应。
客户端关闭的流见[客户端关闭的流记录为已完成](#客户端关闭的流记录为已完成)。`PUT /mockserver/configuration` 对此后开始的流生效。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.recordTruncatedStreamTiming`
- **环境变量：** `MOCKSERVER_RECORD_TRUNCATED_STREAM_TIMING`

### 全局响应延迟

在期望发送的每个响应上，除期望自己的延迟之外，再增加这么多毫秒：这里 200，期望上 100，合计 300。这是给每个被 mock 的端点加上一些延迟的快捷方法。

- **类型** 整数（毫秒），**默认值** 空：无延迟
- **系统属性和属性文件键：** `mockserver.globalResponseDelayMillis`
- **环境变量：** `MOCKSERVER_GLOBAL_RESPONSE_DELAY_MILLIS`

### 优雅关闭时的连接排空

停止时（`PUT /mockserver/stop`、`ClientAndServer.stop()`），服务器停止接受连接，并最多等待这么多毫秒，让进行中的请求完成；到期限时，它记录一条带有剩余数量的 `WARN`，然后无论如何停止。
流式响应在其最后一个事件之前都算进行中；保持活动的连接、WebSocket 或 `CONNECT` 隧道不会拖住停止。`0` 表示立即停止。

- **类型** 整数（毫秒），**默认值** `15000`（15 秒）
- **系统属性和属性文件键：** `mockserver.stopDrainMillis`
- **环境变量：** `MOCKSERVER_STOP_DRAIN_MILLIS`

## 存活性配置

### HTTP GET 存活 / 健康检查探针的路径

一个以服务器状态（`200`、它的版本和绑定的端口）应答 `GET` 的路径，与 `PUT /mockserver/status` 相同，供只能发送 `GET` 的探针使用。它在任何期望或代理之前被应答。为空时，只有
`PUT /mockserver/status` 会应答。

- **类型** 字符串（路径），**默认值** 空：无
- **系统属性和属性文件键：** `mockserver.livenessHttpGetPath`
- **环境变量：** `MOCKSERVER_LIVENESS_HTTP_GET_PATH`

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{"livenessHttpGetPath": "/health"}'
curl -s http://localhost:1080/health
```

```text
{
  "artifactId" : "mockserver-core",
  "gitHash" : "98be534e",
  "groupId" : "org.mock-server",
  "ports" : [ 1080 ],
  "version" : "9.4.1"
}
```

## 多租户（命名空间）配置

### 把匹配限定在某个命名空间（租户）的请求头

让多个团队或测试套件共用一台服务器而不使它们的期望相互冲突。期望可以有一个 `namespace`；请求用这个请求头选择它的命名空间，然后匹配该命名空间的期望和全局期望（没有命名空间的），
从不匹配其他命名空间的。没有这个请求头的请求只匹配全局期望。没有带命名空间的期望时，没有任何变化。

- **类型** 字符串（请求头名称），**默认值** `X-MockServer-Namespace`
- **系统属性和属性文件键：** `mockserver.matchNamespaceHeader`
- **环境变量：** `MOCKSERVER_MATCH_NAMESPACE_HEADER`

`PUT /mockserver/clear?type=expectations&namespace=T` 只清除命名空间 `T`，`PUT /mockserver/retrieve?type=active_expectations&namespace=T` 返回 `T` 的期望和全局期望；
两者也都接受以请求头形式给出的命名空间。[并行运行测试](running-tests-in-parallel.md)使用了它。

## OpenAPI 配置

由 OpenAPI 规范生成的期望如何表现，以及校验代理。详见 [OpenAPI](openapi.md)。

### OpenAPI 上下文路径前缀

添加到取自规范的每个路径前面的前缀：使用 `/api/v1` 时，规范中的 `/items` 在 `/api/v1/items` 匹配。

- **类型** 字符串（路径），**默认值** 空
- **系统属性和属性文件键：** `mockserver.openAPIContextPathPrefix`
- **环境变量：** `MOCKSERVER_OPENAPI_CONTEXT_PATH_PREFIX`

### OpenAPI 响应校验

对由规范生成的期望的每个响应，根据其来源的模式进行检查，并把任何违规记录为 `OPENAPI_RESPONSE_VALIDATION_FAILED`。无论如何响应都会发送。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.openAPIResponseValidation`
- **环境变量：** `MOCKSERVER_OPENAPI_RESPONSE_VALIDATION`

### 对 mock 强制执行响应校验

开启 [`openAPIResponseValidation`](#openapi-响应校验) 时，把未通过校验的响应替换为 `502` 和违规列表，就像 [`validateProxyEnforce`](#校验代理强制执行) 对被代理流量所做的那样。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.enforceResponseValidationForMocks`
- **环境变量：** `MOCKSERVER_ENFORCE_RESPONSE_VALIDATION_FOR_MOCKS`

### 根据 OpenAPI 规范校验请求

在应答之前，把由规范生成的期望所匹配的请求，对照该规范进行检查：违反规范的请求（缺失或格式错误的请求体）得到 `400` 和违规列表，并记录为
`OPENAPI_REQUEST_VALIDATION_FAILED`。带有自己请求匹配器的期望不受影响。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.validateRequestsAgainstOpenApiSpec`
- **环境变量：** `MOCKSERVER_VALIDATE_REQUESTS_AGAINST_OPENAPI_SPEC`

### 校验代理的 OpenAPI 规范

一个规范（URL、文件路径，或 JSON 或 YAML 本身），每个被转发或被代理的请求及其上游响应都对照它进行检查。违规被记录为 `OPENAPI_REQUEST_VALIDATION_FAILED` 和
`OPENAPI_RESPONSE_VALIDATION_FAILED`；除非开启了 [`validateProxyEnforce`](#校验代理强制执行)，流量照常通过。命令行上的 `--validate-openapi <spec>` 设置它。

- **类型** 字符串，**默认值** 空：关闭
- **系统属性和属性文件键：** `mockserver.validateProxyOpenAPISpec`
- **环境变量：** `MOCKSERVER_VALIDATE_PROXY_OPENAPI_SPEC`

### 校验代理强制执行

设置了[校验规范](#校验代理的-openapi-规范)时，以 `400` 拒绝违反它的转发请求，并以 `502` 替换违反它的上游响应。流式响应在被检查时已经在传输途中，因此只会被报告。
命令行上的 `--validate-enforce` 设置它。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.validateProxyEnforce`
- **环境变量：** `MOCKSERVER_VALIDATE_PROXY_ENFORCE`

### 生成逼真的示例值

对没有 `example` 的模式，用符合其格式的合理值（电子邮件地址、日期、UUID）填充，而不是固定的占位符。这些值是确定性的：相同的种子给出相同的输出。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.generateRealisticExampleValues`
- **环境变量：** `MOCKSERVER_GENERATE_REALISTIC_EXAMPLE_VALUES`

## 异步消息配置

AsyncAPI 代理 mock（[AsyncAPI](asyncapi.md)）的默认值。`PUT /mockserver/asyncapi` 请求体中的 `brokerConfig` 会在该请求中覆盖它们。

### 默认 Kafka 引导服务器

请求没有给出 `brokerConfig.kafkaBootstrapServers` 时使用的 Kafka 代理。为空时，每个请求都必须指明它的代理。它们是 SASL 请求（`securityProtocol` 为 `SASL_PLAINTEXT` 或 `SASL_SSL`）
唯一可以使用的代理，因为登录凭据由服务器持有，所以 SASL 请求需要设置它。在启动时设置；`PUT` 会忽略它并给出警告。

- **类型** 字符串（`host:port`，以逗号分隔），**默认值** 空
- **系统属性和属性文件键：** `mockserver.asyncKafkaBootstrapServers`
- **环境变量：** `MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS`

### 默认 MQTT 代理 URL

请求没有给出 `brokerConfig.mqttBrokerUrl` 时使用的 MQTT 代理，例如 `tcp://localhost:1883`。

- **类型** 字符串（URL），**默认值** 空
- **系统属性和属性文件键：** `mockserver.asyncMqttBrokerUrl`
- **环境变量：** `MOCKSERVER_ASYNC_MQTT_BROKER_URL`

### 默认 AMQP（RabbitMQ）URI

请求没有给出 `brokerConfig.amqpUri` 时使用的 AMQP 代理，例如 `amqp://guest:guest@localhost:5672/`。每个通道的交换机和路由键来自它的 `bindings.amqp`。

- **类型** 字符串（URI），**默认值** 空
- **系统属性和属性文件键：** `mockserver.asyncAmqpUri`
- **环境变量：** `MOCKSERVER_ASYNC_AMQP_URI`

### Kafka SASL JAAS 配置

请求要求 `SASL_PLAINTEXT` 或 `SASL_SSL` 时，服务器使用的 Kafka SASL 登录（一个 JAAS 配置）；请求选择协议和 `saslMechanism`，这里给出用户名和密码。

- **类型** 字符串（机密），**默认值** 无
- **系统属性和属性文件键：** `mockserver.asyncKafkaSaslJaasConfig`
- **环境变量：** `MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG`

登录凭据只会发往 [`asyncKafkaBootstrapServers`](#默认-kafka-引导服务器) 的代理：SASL 请求必须不指明代理，或指明相同的代理（顺序任意），指明其他代理的请求得到 `400` 且不发送任何内容，
因此调用者无法借助自己的代理收集密码。它在启动时设置：`PUT /mockserver/asyncapi` 以 `400` 拒绝 `saslJaasConfig`，`PUT /mockserver/configuration` 会忽略它并给出警告，并且它从不被返回或打印。

```bash nocheck
MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG='org.apache.kafka.common.security.plain.PlainLoginModule required username="inventory" password="change-me";'
```

### Kafka TLS 密钥库和信任库

请求要求 `SSL` 或 `SASL_SSL` 的 `securityProtocol` 时，Kafka 客户端使用的信任库，以及用于双向 TLS 的密钥库。五个设置各自都是系统属性、属性文件键和环境变量：

- `mockserver.asyncKafkaSslTruststoreLocation` / `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION` （文件路径）
- `mockserver.asyncKafkaSslTruststorePassword` / `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD` （密码；机密）
- `mockserver.asyncKafkaSslKeystoreLocation` / `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_LOCATION` （文件路径）
- `mockserver.asyncKafkaSslKeystorePassword` / `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_PASSWORD` （密码；机密）
- `mockserver.asyncKafkaSslKeyPassword` / `MOCKSERVER_ASYNC_KAFKA_SSL_KEY_PASSWORD` （密码；机密）

它们在启动时设置。`PUT /mockserver/asyncapi` 以 `400` 拒绝 `kafkaSecurity` 的 `ssl*` 字段（任何写法，以及直接放在 `brokerConfig` 中的同名键），并指明取而代之的属性和环境变量，绝不回显其值；
`PUT /mockserver/configuration` 会忽略这五个并给出警告，密码无论取何值都是如此。密码从不被返回、打印或写入日志；`GET /mockserver/configuration` 会显示两个路径。只要设置了其中任何一个，
`SSL` 请求就像 SASL 请求一样被绑定到 [`asyncKafkaBootstrapServers`](#默认-kafka-引导服务器)，因此证书只会发往你选定的代理。

### MQTT TLS 密钥库和信任库

MQTT 客户端连接 `ssl://` 或 `wss://` 代理（除 `tcp://` 和 `ws://` 之外的任何协议）时使用的密钥库和信任库，及其密码和类型（`PKCS12` 或 `JKS`）。六个设置各自都是系统属性、属性文件键和环境变量：

- `mockserver.asyncMqttSslKeystoreLocation` / `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_LOCATION` （文件路径）
- `mockserver.asyncMqttSslKeystorePassword` / `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_PASSWORD` （密码；机密）
- `mockserver.asyncMqttSslKeystoreType` / `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_TYPE` （存储类型）
- `mockserver.asyncMqttSslTruststoreLocation` / `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_LOCATION` （文件路径）
- `mockserver.asyncMqttSslTruststorePassword` / `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_PASSWORD` （密码；机密）
- `mockserver.asyncMqttSslTruststoreType` / `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_TYPE` （存储类型）

它们在启动时设置。`PUT /mockserver/asyncapi` 以 `400` 拒绝 `mqttSecurity.sslProperties` 的每个键，绝不回显其值；`PUT /mockserver/configuration` 会忽略这六个并给出警告，密码无论取何值都是如此。
密码从不被返回、打印或写入日志；`GET /mockserver/configuration` 会显示其余四个。只要设置了其中任何一个，请求中不是 `tcp://` 或 `ws://` 的 `mqttBrokerUrl` 就必须省略，或与
[`asyncMqttBrokerUrl`](#默认-mqtt-代理-url) 相等（忽略 ASCII 大小写），客户端随后连接的就是它；`asyncMqttBrokerUrl` 本身也在启动时固定。

### 每个通道记录的最大消息数

订阅者为每个通道保留的消息数量上限；超出后最旧的先被丢弃，因此繁忙的主题无法占满内存。

- **类型** 整数，**默认值** `1000`
- **系统属性和属性文件键：** `mockserver.asyncRecordedMessageMaxEntries`
- **环境变量：** `MOCKSERVER_ASYNC_RECORDED_MESSAGE_MAX_ENTRIES`

## MCP（模型上下文协议）配置

### 启用 MCP 端点

在 `/mockserver/mcp` 提供 MCP（模型上下文协议，基于其可流式 HTTP 传输，JSON-RPC 2.0），这样 AI 助手就可以创建期望、验证请求、读取流量并调试不匹配（[MCP 设置](mcp-setup.md)）。
它与 REST API 处于同一套控制面认证之下。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.mcpEnabled`
- **环境变量：** `MOCKSERVER_MCP_ENABLED`

## WASM 配置

### 启用 WASM 请求体匹配

允许你上传 WebAssembly 模块作为自定义请求体匹配器，它们在与主机隔离的沙盒中运行（[WASM 规则](wasm-rules.md)）。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.wasmEnabled`
- **环境变量：** `MOCKSERVER_WASM_ENABLED`

### WASM 最大内存页数

模块可以使用的线性内存 64 KiB 页的最大数量：256 页是 16 MiB。对于处理大请求体的模块，请调高它。

- **类型** 整数（页），**默认值** `256`
- **系统属性和属性文件键：** `mockserver.wasmMaxMemoryPages`
- **环境变量：** `MOCKSERVER_WASM_MAX_MEMORY_PAGES`

### WASM 执行超时

一次对模块的调用可以运行的最长时间，以毫秒计。模块在匹配请求时运行，因此无限循环会占住那个线程；超出限制的模块会被停止，并算作不匹配。`0` 取消限制。

- **类型** 整数（毫秒），**默认值** `5000`
- **系统属性和属性文件键：** `mockserver.wasmExecutionTimeoutMillis`
- **环境变量：** `MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS`

## 扩展配置

扩展是服务器在启动时加载的、用来增加行为的类（[扩展](extensions.md)）。本服务器从[回调插件](../../../callback-plugins.md)获取它们，而回调插件目前不提供任何扩展：
`extensions` 中指明的扩展会使启动停止，并给出类不在类路径上的消息，`/extensions` 中的 jar 会在 stderr 上被点名并被忽略。下面的限制是为将来的扩展而接受的。
全部都在启动前设置；`PUT /mockserver/configuration` 会忽略它们并给出警告，因此控制面永远无法加载代码。小于 `1` 的限制按 `1` 处理，`extensionListenerMaxBytes` 除外。

### 扩展

要加载并启动的扩展。每个都必须实现 `org.mockserver.extension.Extension`，并具有公开的无参构造函数；无法加载或启动的扩展会使启动停止。命令行上的 `--extensions` 设置它。

- **类型** 类名列表，**默认值** 空
- **系统属性和属性文件键：** `mockserver.extensions`
- **环境变量：** `MOCKSERVER_EXTENSIONS`

### 扩展扫描

同时加载类路径上 `META-INF/services/org.mockserver.extension.Extension` 文件中列出的每个扩展，并记录每个扩展的来源。仅当你控制着其上的一切时才使用。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.extensionScanning`
- **环境变量：** `MOCKSERVER_EXTENSION_SCANNING`

### 扩展启动超时

每个扩展的 `start`、`onStarted` 和 `stop` 可以花多长时间；缓慢的 `start` 或 `onStarted` 会使启动停止。

- **类型** 整数（毫秒），**默认值** `30000`
- **系统属性和属性文件键：** `mockserver.extensionStartTimeoutMillis`
- **环境变量：** `MOCKSERVER_EXTENSION_START_TIMEOUT_MILLIS`

### 扩展管理路由上限

同时进行的[管理路由](extensions.md)调用（位于 `/mockserver/extensions/<name>/` 之下）的最大数量；更多的调用得到带有 `Retry-After: 1` 的 `503`，
最多每 10 秒记录一次，并计入 `mock_server_overload_rejections{reason="extension_admin"}`。一次调用在其代码返回之前一直占着它的位置，即使超过了它的超时也是如此。

- **类型** 整数，**默认值** `32`
- **系统属性和属性文件键：** `mockserver.extensionAdminMaxInFlight`
- **环境变量：** `MOCKSERVER_EXTENSION_ADMIN_MAX_IN_FLIGHT`

### 扩展管理路由超时

管理路由可以花多长时间；超出后，服务器回答 `500`，中断代码，并丢弃它之后返回的内容。

- **类型** 整数（毫秒），**默认值** `30000`
- **系统属性和属性文件键：** `mockserver.extensionAdminTimeoutMillis`
- **环境变量：** `MOCKSERVER_EXTENSION_ADMIN_TIMEOUT_MILLIS`

### 扩展监听器队列大小

一个监听器可以有多少事件在等待；每个监听器有自己的线程。超出后，发给它的事件被丢弃，计入 `mock_server_extension_listener_dropped_total`，并给出一条警告。

- **类型** 整数，**默认值** `10000`
- **系统属性和属性文件键：** `mockserver.extensionListenerQueueSize`
- **环境变量：** `MOCKSERVER_EXTENSION_LISTENER_QUEUE_SIZE`

### 扩展监听器最大字节数

等待 `ServeEventListener` 和 `ExpectationLifecycleListener` 扩展的事件最多可以持有多少数据，在它们之间平均分配，这样停止读取的那个只会占满它自己的份额；放不下的会被丢弃并计数。
设置了 `maxLoggedBodyBytes` 时，请求体已经被截断。小于 `1` 的值表示默认值。

- **类型** 整数（字节），**默认值** 基于内存：约为假定堆的 5%；没有限制时为 16 MB
- **系统属性和属性文件键：** `mockserver.extensionListenerMaxBytes`
- **环境变量：** `MOCKSERVER_EXTENSION_LISTENER_MAX_BYTES`

### 扩展辅助工具超时

一个模板在[扩展辅助工具](extensions.md)中可以花费的总时间；用完时仍在运行的调用会被中断，模板失败。

- **类型** 整数（毫秒），**默认值** `1000`
- **系统属性和属性文件键：** `mockserver.extensionHelperTimeoutMillis`
- **环境变量：** `MOCKSERVER_EXTENSION_HELPER_TIMEOUT_MILLIS`

### 扩展辅助工具最大并发数

同时进行的辅助工具调用；超出的那个会使它的模板立即失败，而不是等待。

- **类型** 整数，**默认值** `32`
- **系统属性和属性文件键：** `mockserver.extensionHelperMaxInFlight`
- **环境变量：** `MOCKSERVER_EXTENSION_HELPER_MAX_IN_FLIGHT`

### 扩展请求过滤器和响应转换器超时

一个请求的所有[请求过滤器](extensions.md)合计可以花费的时间，响应转换器同样如此。仍在运行的会被中断，请求得到 `500`，
除非它和它之后的每个扩展都是失败即放行。gRPC 调用的 `grpc-timeout` 包含这段时间。请让这个值的两倍远低于 `inboundConnectionIdleTimeoutMillis` 和 `stopDrainMillis`；否则服务器在启动时会发出警告。

- **类型** 整数（毫秒），**默认值** `1000`
- **系统属性和属性文件键：** `mockserver.extensionDataPlaneTimeoutMillis`
- **环境变量：** `MOCKSERVER_EXTENSION_DATA_PLANE_TIMEOUT_MILLIS`

### 扩展请求过滤器和响应转换器最大并发数

同时运行的过滤器和转换器数量，共用；超出后请求得到带有 `Retry-After: 1` 的 `503`（或者，当所有相关扩展都是失败即放行时，跳过它们），计入
`mock_server_overload_rejections{reason="extension_dataplane"}`。

- **类型** 整数，**默认值** `32`
- **系统属性和属性文件键：** `mockserver.extensionDataPlaneMaxInFlight`
- **环境变量：** `MOCKSERVER_EXTENSION_DATA_PLANE_MAX_IN_FLIGHT`



## gRPC 配置

mock gRPC 服务见 [gRPC](grpc.md)。

### 启用 gRPC 支持

接收 HTTP/2 上的 gRPC 请求，把它们的 protobuf 转换为 JSON，并与期望匹配，前提是已加载描述符（来自下面两个目录，或通过 `PUT /mockserver/grpc/descriptors`）；没有描述符时不会拦截任何内容。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.grpcEnabled`
- **环境变量：** `MOCKSERVER_GRPC_ENABLED`

### gRPC 描述符目录

已编译描述符集（`.dsc` 或 `.desc`）的目录，启动时全部加载。用 `protoc --descriptor_set_out=inventory.dsc --include_imports inventory.proto` 生成。

- **类型** 字符串（目录），**默认值** 无
- **系统属性和属性文件键：** `mockserver.grpcDescriptorDirectory`
- **环境变量：** `MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY`

### gRPC proto 源目录

`.proto` 文件的目录，启动时用 `protoc` 编译。

- **类型** 字符串（目录），**默认值** 无
- **系统属性和属性文件键：** `mockserver.grpcProtoDirectory`
- **环境变量：** `MOCKSERVER_GRPC_PROTO_DIRECTORY`

### gRPC protoc 路径

为 [`grpcProtoDirectory`](#grpc-proto-源目录) 运行的 `protoc`；默认值在 `PATH` 中查找它。在启动前设置：`PUT` 无法选择服务器运行哪个程序。

- **类型** 字符串（路径），**默认值** `protoc`
- **系统属性和属性文件键：** `mockserver.grpcProtocPath`
- **环境变量：** `MOCKSERVER_GRPC_PROTOC_PATH`

## DNS 配置

mock DNS 应答见 [DNS](dns.md)。

### 启用 DNS mock

启动一个 UDP DNS 服务器，根据 DNS 期望应答查询（记录类型 `A`、`AAAA`、`CNAME`、`MX`、`SRV`、`TXT` 和 `PTR`）。如果它的[端口](#dns-端口)无法打开，服务器根本不会启动，而不是在没有 DNS 的情况下运行。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.dnsEnabled`
- **环境变量：** `MOCKSERVER_DNS_ENABLED`

### DNS 端口

DNS 服务器的 UDP 端口。`0` 选择一个空闲端口，并跳过被其他程序占用的端口，这样发往 `127.0.0.1` 上该端口的查询会到达本服务器。它监听在
[`localBoundIP`](#接受套接字连接的本地绑定-ip) 上，为空时监听所有地址。仅与 [`dnsEnabled`](#启用-dns-mock) 一起使用。

- **类型** 整数，**默认值** `0`
- **系统属性和属性文件键：** `mockserver.dnsPort`
- **环境变量：** `MOCKSERVER_DNS_PORT`

正在使用的端口位于 `PUT /mockserver/status` 的 `dnsPort` 字段中（`{"ports":[1080],"dnsPort":53053,...}`，DNS 关闭时不存在），也位于启动行 `DNS mock server started on port: ...` 中。
借助 [Java 启动器](../../../java-launcher.md)时，`ClientAndServer.getDnsPort()` 会抛出 `UnsupportedOperationException`：请改为读取状态。

当端口无法打开时，服务器关闭它已打开的端口，打印一行并以非零状态退出，因此容器会停止（在 Kubernetes 中显示 `CrashLoopBackOff`），而不是在没有 DNS 的情况下运行：

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=5353) but UDP port 5353 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false to run without DNS mocking (underlying error: NativeIoException: bind(..) failed with error(-98): Address already in use)
```

`underlying error:` 之后的文本因平台而异；请查找 `Address already in use` 或 `Permission denied`。

- **另一个程序占用了该端口。** 在 `53` 上，它通常是主机的解析器（`systemd-resolved`、`dnsmasq`）；`5353` 是 mDNS，在 macOS 以及带有 Avahi 的 Linux 上被占用。
  在 macOS 上，这包括只监听 IPv4 的程序，因为发往 `127.0.0.1` 的查询会到达它；此时错误会指出冲突，并给出用于查找它的 `lsof` 命令。
- **另一台服务器有相同的 `dnsPort`**，例如共用一个属性文件的并行测试 fork：除第一个之外的每一个都启动失败。请给每个各自的端口，或使用 `0`。
- **该端口需要特权**（`Permission denied`）：在 Linux 上，低于 1024 的端口需要 root，除非 `net.ipv4.ip_unprivileged_port_start` 允许。镜像以非 root 用户运行，因此在
  `--network host` 下，或在该设置为 1024 的任何地方会发生这种情况（Docker 在容器内把它设为 0，所以 `53` 通常在那里可用）。消息列出了解决办法：发布一个从 1024 起的端口，
  使其对应你想要的端口（`dnsPort=5053` 时用 `-p 53:5053/udp`）、以 root 运行（`--user 0`），或 `--sysctl net.ipv4.ip_unprivileged_port_start=53`。
  `--cap-add NET_BIND_SERVICE` 对非 root 用户没有帮助。

不是端口号的 `dnsPort`（大于 65535）以同样的方式失败，行中带有 `its server could not start on UDP port ...`。

### DNS 响应大小和记录限制

DNS 服务器只使用 UDP。大于客户端 UDP 上限（512 字节，或 EDNS(0) 客户端通告的更大尺寸，通常是 4096）的应答，会带着尽可能多的完整记录和 `TC`（截断）标志发送；解析器随后通过 TCP 重试，
而 TCP 不被提供服务。要返回许多记录，请保持在上限之内，或使用 EDNS(0) 客户端。

- 超过 255 字节的 `TXT` 值会按 RFC 1035 的要求拆分成多个字符串；解析器会把它们拼接起来，因此较长的 DKIM 密钥可以完整到达。
- 无法编码的记录（无法解析的 IP 地址、`A` 记录中的 IPv6 值、超过 63 字节的标签、超过 255 字节的名称）会使应答变为 `SERVFAIL`，并记录原因，而不是给出看似合理但错误的应答。

## 服务网格 / sidecar 配置

把服务器作为透明拦截流量的 Kubernetes sidecar 运行。具体设置见[透明代理](transparent-proxy.md)。

### 启用透明代理

把每个连接都当作代理请求，其目标是它的 `Host` 请求头，这样 iptables `REDIRECT` 拦截无需客户端发送 `CONNECT` 或知道代理的存在就能工作。期望匹配的请求由它应答；其他请求被转发到它的原始目标。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.transparentProxyEnabled`
- **环境变量：** `MOCKSERVER_TRANSPARENT_PROXY_ENABLED`

在 Linux 上，被 `REDIRECT` 的连接的原始目的地（`SO_ORIGINAL_DST`）从连接跟踪表中读取。

### 透明代理 TPROXY 模式

用 Linux TPROXY 而不是 `REDIRECT` 来查找原始目的地：它是套接字的本地地址，由 TPROXY 目标保留，因此服务器转发到真实地址，而不是信任 `Host`。需要 Linux、
`CAP_NET_ADMIN` 和 TPROXY iptables 规则。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.transparentProxyTproxy`
- **环境变量：** `MOCKSERVER_TRANSPARENT_PROXY_TPROXY`

### 透明代理 eBPF 原始目的地解析

在一个固定的 eBPF 哈希映射中查找原始目的地，该映射以套接字 cookie 为键，由外部的 `cgroup/connect4` 程序填充：这是 TPROXY 之外恢复原始目的地的另一种方法。需要 Linux、`CAP_BPF`、带有 BTF 的内核，以及该程序。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.transparentProxyEbpf`
- **环境变量：** `MOCKSERVER_TRANSPARENT_PROXY_EBPF`

### 透明代理 eBPF 映射路径

[eBPF 解析](#透明代理-ebpf-原始目的地解析)所用的固定映射：一个 BPF 哈希映射，键为 `u64`（套接字 cookie），值为 6 字节（IPv4 地址和端口，网络字节序）。

- **类型** 字符串（路径），**默认值** `/sys/fs/bpf/mockserver_orig_dst`
- **系统属性和属性文件键：** `mockserver.transparentProxyEbpfMapPath`
- **环境变量：** `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH`

### PROXY 协议受信任来源

当 `transparentProxyEnabled` 开启时，接受 [PROXY 协议头](transparent-proxy.md) 的连接来源：IPv4 和 IPv6 地址以及 CIDR 块，以逗号分隔
（`10.0.1.17`、`10.0.1.0/24`、`fd00:1::/64`）。来自任何其他来源、且以版本 1 或 2 的 PROXY 协议头开头的连接，在读到签名后立即被关闭：
该协议头既不会生效，也不会被转发。不发送协议头的连接不受影响，隧道的环回段也不受影响。请列出添加协议头的负载均衡器，
绝不要列出客户端所在的网段。

来源是连接的 TCP 对端；在保留客户端地址的负载均衡器之后，它是客户端而不是负载均衡器。IPv4 映射的 IPv6 对端按其所含的 IPv4 地址匹配。
下列条目会被拒绝，启动也随之被拒绝，且发生在绑定任何端口之前：主机名、带否定的条目、前缀之后仍有置位比特的条目（`10.1.2.3/8`）、`/0`、
覆盖所有 IPv4 地址的条目（包含 `::ffff:0:0/96` 的 IPv6 块）、带区域 ID 的条目、IPv4 部分带前导零的条目、写作 `::a.b.c.d` 的条目，
以及值不为空却没有任何条目的情况。即使 `transparentProxyEnabled` 当前关闭，也会进行该检查，因为配置更新可能将其开启。生效的条目会在启动时写入日志。

拒绝会以警告形式记录，每分钟最多一次，并附上自上次警告以来的拒绝次数；其间的拒绝以 `DEBUG` 级别记录，这样不断发送协议头的客户端无法写满事件日志。

该属性在启动时固定：提供不同值的配置更新会被忽略，并记录一条警告。

- **类型** 字符串（以逗号分隔的 IP 地址和 CIDR 块），**默认值** 为空，表示接受来自任何来源的协议头
- **系统属性和属性文件键：** `mockserver.proxyProtocolTrustedSources`
- **环境变量：** `MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES`

## 集群配置

多台服务器共享同一个状态：期望和场景状态在共享同一个集群名称的服务器之间复制，通过二进制文件内置的、兼容 JGroups 的传输实现。每台服务器仍然只记录它自己收到的请求；
[fan-in](#集群验证-fan-in) 把它们收集起来用于验证。集群的示例见[持久化期望](persisting-expectations.md)。

```mermaid
flowchart LR
    accTitle: 负载均衡器之后的三台集群服务器共享期望，并为验证收集录制的请求
    LB["负载均衡器"] --> A["mock-server A"]
    LB --> B["mock-server B"]
    LB --> C["mock-server C"]
    A <-- "期望（JGroups）" --> B
    B <-- "期望（JGroups）" --> C
    T["测试：PUT /mockserver/verify"] --> A
    A -. "clusterVerifyFanIn：录制的请求" .-> B
    A -. "clusterVerifyFanIn：录制的请求" .-> C
```

### 状态后端

期望和请求日志存放的位置：`memory`，每台服务器各用各的；或 `infinispan`，在集群中复制。两者都是二进制文件的一部分；无需添加任何东西。

- **类型** `memory` 或 `infinispan`，**默认值** `memory`
- **系统属性和属性文件键：** `mockserver.stateBackend`
- **环境变量：** `MOCKSERVER_STATE_BACKEND`

### 启用集群

通过网络加入集群。关闭时，服务器独自运行，没有传输。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.clusterEnabled`
- **环境变量：** `MOCKSERVER_CLUSTER_ENABLED`

### 集群名称

名称相同的服务器组成一个集群。更改它可以在同一网络上把不同的集群区分开。

- **类型** 字符串，**默认值** `mockserver-cluster`
- **系统属性和属性文件键：** `mockserver.clusterName`
- **环境变量：** `MOCKSERVER_CLUSTER_NAME`

### 集群传输配置

描述传输的 JGroups XML 文件。为空时使用内置的 `SHARED_LOOPBACK` 协议栈，仅限一个进程（没有网络）。对于网络上的主机，请提供带有真实传输和发现协议的文件。
服务器运行的协议有 `TCP`、`SHARED_LOOPBACK`、`TCPPING`、`dns.DNS_PING`、`SHARED_LOOPBACK_PING`、`MERGE3`、`FD_ALL3`、`VERIFY_SUSPECT2`、`NAKACK2`、`UNICAST3`、`STABLE`、`GMS`、`UFC`、`MFC` 和 `FRAG2`；
指明其他协议的文件会在任何绑定之前，以 `unsupported protocol ...` 使启动停止。

- **类型** 字符串（路径），**默认值** 空：内置的 `SHARED_LOOPBACK` 协议栈
- **系统属性和属性文件键：** `mockserver.clusterTransportConfig`
- **环境变量：** `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG`

### 集群共享次数

使用次数有限的期望（`Times.exactly(n)`）在集群中如何统计它的使用次数。开启时，计数通过复制存储上的比较并设置（compare-and-set）共享，因此它在整个集群中恰好应答 *n* 次，
代价是每次匹配时都要进行一次同步的复制写入。关闭时，每台服务器各自计数，更快，集群最多可能每台服务器应答 *n* 次。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.clusterSharedTimesEnabled`
- **环境变量：** `MOCKSERVER_CLUSTER_SHARED_TIMES_ENABLED`

### 集群验证 fan-in

每台服务器各自保存它所收到请求的记录，因此在负载均衡器之后，验证只能看到到达它所询问的那台服务器的流量，可能基于局部情况通过或失败。开启 fan-in 后，服务器向
[`clusterVerifyFanInPeers`](#集群验证-fan-in-对等节点) 中的每个对等节点索取它们的记录，把它们合并，并在整个集群范围内验证或检索；如果某个对等节点无法到达，调用会失败，而不是基于部分数据作答。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.clusterVerifyFanIn`
- **环境变量：** `MOCKSERVER_CLUSTER_VERIFY_FAN_IN`

### 集群验证 fan-in 对等节点

其他服务器的基础 URL，以逗号分隔（`http://mockserver-1:1080,http://mockserver-2:1080`）：除本服务器之外的每一台。为空时，fan-in 不起作用。在启动时固定：fan-in 会把
[对等节点令牌](#集群-fan-in-对等节点认证令牌)发送给每一个，因此 API 的调用者不得能够添加主机。

- **类型** URL 列表，**默认值** 空
- **系统属性和属性文件键：** `mockserver.clusterVerifyFanInPeers`
- **环境变量：** `MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS`

### 集群 fan-in 对等节点认证令牌

fan-in 期间发送给对等节点的 `Authorization` 值，原样使用（因此要带上它的方案：`Bearer eyJ...`），适用于要求认证的控制面。请在每台服务器上设置相同的值；控制面开放时请留空。
把它当作共享机密对待，并优先在服务器之间使用 TLS。`GET /mockserver/configuration` 从不返回它，它在启动时固定（`PUT` 会被忽略，并给出一条不显示它的警告）。

- **类型** 字符串（机密），**默认值** 空：不发送
- **系统属性和属性文件键：** `mockserver.clusterFanInPeerAuthToken`
- **环境变量：** `MOCKSERVER_CLUSTER_FAN_IN_PEER_AUTH_TOKEN`

## 云 blob 存储配置

blob（持久化的期望、录制的 cassette、固件文件）保存在哪里：本地磁盘、内存，或云对象存储。S3、GCS 和 Azure 存储是内置的；只有当云类型的模块列在
[`blobStoreModules`](#云-blob-存储模块) 中时它才会启动，这相当于该模块位于类路径上。Azure 存储根据连接字符串的密钥签发账户 SAS。

### blob 存储类型

`filesystem` 写入本地磁盘；`memory` 把 blob 保存在进程中，进程退出时丢失；`s3`、`gcs` 和 `azure` 使用相应的对象存储，按下面的方式配置。

- **类型** `filesystem`、`memory`、`s3`、`gcs` 或 `azure`，**默认值** `filesystem`
- **系统属性和属性文件键：** `mockserver.blobStoreType`
- **环境变量：** `MOCKSERVER_BLOB_STORE_TYPE`

| 属性 | 环境变量 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- | --- |
| `mockserver.blobStoreBucket` | `MOCKSERVER_BLOB_STORE_BUCKET` | 字符串 | 空 | S3 或 GCS 的存储桶；这两者必需。 |
| `mockserver.blobStoreRegion` | `MOCKSERVER_BLOB_STORE_REGION` | 字符串 | 空：`us-east-1` | S3 区域。 |
| `mockserver.blobStoreEndpoint` | `MOCKSERVER_BLOB_STORE_ENDPOINT` | 字符串（URL） | 空：云自己的端点 | 另一个端点：兼容 S3 的存储（MinIO、LocalStack）或 GCS 模拟器（fake-gcs-server），例如 `http://localhost:9000`。 |
| `mockserver.blobStoreKeyPrefix` | `MOCKSERVER_BLOB_STORE_KEY_PREFIX` | 字符串 | 空 | 每个键的前缀，用于共享一个存储桶。前缀和键之间恰好用一个 `/` 连接，因此 `mockserver`、`mockserver/` 和 `/mockserver/` 都得到 `mockserver/persistedExpectations.json`；开头的 `/` 和重复的 `//` 会被去掉，因为兼容 S3 的存储会拒绝 `//`。 |
| `mockserver.blobStoreContainer` | `MOCKSERVER_BLOB_STORE_CONTAINER` | 字符串 | 空 | Azure 容器；Azure 必需。 |
| `mockserver.blobStoreConnectionString` | `MOCKSERVER_BLOB_STORE_CONNECTION_STRING` | 字符串（机密） | 空 | Azure 连接字符串，包含账户名、密钥和端点；Azure 必需。 |
| `mockserver.blobStoreAccessKeyId` | `MOCKSERVER_BLOB_STORE_ACCESS_KEY_ID` | 字符串（机密） | 空：默认的 AWS 凭据链 | 显式的 S3 访问密钥 id；为空时使用环境、配置文件或实例（IRSA）角色。 |
| `mockserver.blobStoreSecretAccessKey` | `MOCKSERVER_BLOB_STORE_SECRET_ACCESS_KEY` | 字符串（机密） | 空：默认的 AWS 凭据链 | 与之配套的秘密密钥。 |
| `mockserver.blobStoreProjectId` | `MOCKSERVER_BLOB_STORE_PROJECT_ID` | 字符串 | 空：来自 Application Default Credentials | GCS 项目。 |
| `mockserver.blobStoreRestoreTimeoutSeconds` | `MOCKSERVER_BLOB_STORE_RESTORE_TIMEOUT_SECONDS` | 整数（秒） | `10` | 启动时等待从云存储读回持久化期望的时间，超时后不带这些期望启动，并给出警告；否则，无法到达的端点会让启动被云 SDK 的重试（在 AWS 上约两分钟）拖住，使就绪探针失败。`0` 跳过恢复。仅在使用 `persistExpectations` 和云类型时有效（`filesystem` 存储通过 `initializationJsonPath` 重新加载）。启动时只读取一次。 |

## 控制面认证配置

谁可以使用控制面：创建期望、clear、reset、verify、retrieve、stop。四种方法：mTLS、JWT、[OIDC](#控制面-oidc-认证) 和 HTTP Basic。开启多种时，先检查 mTLS，
开启的 mTLS、JWT 和 OIDC 中的每一种都必须通过；Basic 是一种替代方式，因此请求持有效的 Basic 凭据**或**通过其他几种都可以通过。这里的每个设置都在启动时固定：带有其他值的
`PUT /mockserver/configuration` 会被忽略并给出警告，因此调用者无法更改谁可以使用控制面。每种方法的详细说明见[控制面认证](control-plane-auth.md)。

### 启用控制面 mTLS 认证

要求控制面请求通过 mTLS 到达，并带有由 [`controlPlaneTLSMutualAuthenticationCAChain`](#控制面-mtls-认证-ca-链) 验证的客户端证书。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.controlPlaneTLSMutualAuthenticationRequired`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_REQUIRED`

### 控制面 mTLS 认证 CA 链

客户端证书必须由其签发的 CA 链，一个文件或类路径位置。只有这条链有效。未设置时，由服务器自己的 CA 签发的证书会被接受，除非那是内置的 CA（其私钥是公开的）：
此时服务器拒绝启动（并拒绝会导致这种情况的更改），直到你设置这条链，或者用
[`certificateAuthorityCertificate`](#固定入站证书颁发机构-x509-证书链) 和
[`certificateAuthorityPrivateKey`](#固定入站证书颁发机构私钥) 给它一个自己的 CA。包含内置 CA 的链也会使启动停止，因为任何人都可以制造出被接受的证书。

- **类型** 字符串（路径），**默认值** 无
- **系统属性和属性文件键：** `mockserver.controlPlaneTLSMutualAuthenticationCAChain`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`

在 Java 客户端的 JVM 中，同一个属性是客户端为验证服务器证书而信任的唯一一组 CA，因此它必须包含签发该证书的 CA（服务器的 CA，除非服务器有自己的证书）。如果客户端和服务器在同一个 JVM 中共用该属性，
请给服务器它自己的 CA，并把该 CA 放入链中。

环境变量是 `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`，与属性名不同。

### 控制面 mTLS 认证客户端私钥

Java 客户端为 mTLS 出示的私钥，一个文件或类路径位置。它与[下面的证书](#控制面-mtls-认证客户端证书)必须是有效的一对，由 [CA 链](#控制面-mtls-认证-ca-链)中的某个证书签发，
直接签发或通过证书文件中排在它之后的中间 CA 签发，并且不得是 CA 或自签名证书。

- **类型** 字符串（路径），**默认值** 无
- **系统属性和属性文件键：** `mockserver.controlPlanePrivateKeyPath`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH`

### 控制面 mTLS 认证客户端证书

与该密钥配套的证书，一个文件或类路径位置，后面跟着任何中间 CA。

- **类型** 字符串（路径），**默认值** 无
- **系统属性和属性文件键：** `mockserver.controlPlaneX509CertificatePath`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH`

### 启用控制面 JWT 认证

要求控制面请求在 `Authorization: Bearer <jwt>` 中携带 JWT，其签名由 [`controlPlaneJWTAuthenticationJWKSource`](#控制面-jwt-认证-jwk-来源) 中的某个密钥验证。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.controlPlaneJWTAuthenticationRequired`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED`

### 控制面 JWT 认证 JWK 来源

验证 JWT 签名的密钥所在的位置：JWK 集的 URL、文件或类路径位置。

- **类型** 字符串，**默认值** 无
- **系统属性和属性文件键：** `mockserver.controlPlaneJWTAuthenticationJWKSource`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_JWK_SOURCE`

### 控制面 JWT 认证所需的受众

JWT 必须携带的 `aud`。为空时，不检查受众，任何签名有效的令牌都能通过；设置它可以拒绝为其他服务签发的令牌。

- **类型** 字符串，**默认值** 空：不检查
- **系统属性和属性文件键：** `mockserver.controlPlaneJWTAuthenticationExpectedAudience`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_EXPECTED_AUDIENCE`

### 控制面 JWT 认证匹配的声明

JWT 必须以这些值携带的声明，写成以逗号分隔的 `name=value` 对：`scope=internal,sub=user-123`。

- **类型** `name=value` 的列表，**默认值** 无
- **系统属性和属性文件键：** `mockserver.controlPlaneJWTAuthenticationMatchingClaims`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_MATCHING_CLAIMS`

### 控制面 JWT 认证所需的声明

JWT 必须携带的声明，值任意，以逗号分隔：`scope,sub`。

- **类型** 列表，**默认值** 无
- **系统属性和属性文件键：** `mockserver.controlPlaneJWTAuthenticationRequiredClaims`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED_CLAIMS`

### 启用控制面 OIDC 认证

六个设置见[控制面 OIDC 认证](#控制面-oidc-认证)。它默认是安全的：如果下列条件之一不成立，OIDC 检查就不会启动，每个控制面请求都以 `401` 被拒绝：

- [`controlPlaneOidcIssuer`](#控制面-oidc-认证) 和 `controlPlaneOidcAudience` 中至少设置了一个，否则为任何服务签发的、签名有效的令牌都会通过；
- 远程的 `controlPlaneOidcJwksUri`，或用来查找它的颁发者，是 `https://`；纯 `http://` 只允许用于 `localhost` 和回环地址。文件或类路径位置也可以；
- 令牌携带 `exp`，并且只针对非对称算法（`RS*`、`PS*`、`ES*`、EdDSA）进行检查：HMAC 和 `alg=none` 始终被拒绝。

失败的请求得到一句简单的 `Unauthorized for control plane`；原因（期望的颁发者、受众或作用域）只进入服务器的日志。`controlPlaneOidcRequiredScopes` 必须全部存在。
`controlPlaneOidcScopeClaim` 的 `scope` 按空格分隔的字符串读取；`scp`、`roles` 或 `groups` 这类数组声明也可以。已验证主体的作用域随后可以赋予它一个角色：[控制面授权](#控制面授权)。

### 启用控制面 basic 认证

接受控制面的 HTTP Basic 凭据（用户名和密码）；用户来自 [`controlPlaneBasicAuthenticationCredentials`](#控制面-basic-认证凭据) 和
[`controlPlaneBasicAuthenticationUsersFile`](#控制面-basic-认证用户文件)。用户名是[审计日志](#控制面审计日志)中的主体。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.controlPlaneBasicAuthenticationRequired`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED`

- 仅限 HTTPS：通过纯 HTTP 发送的凭据得到 `401`，因为路径上的任何人都能读到它们（而且纯 HTTP 的 `401` 从不要求浏览器输入密码）。
- 同一个地址输错 5 次密码之后，该地址要等待 1 秒，然后是 2、4，依此类推直到 60 秒，之后才会检查新的凭据。已经登录的用户不会被锁定。共用同一个地址的客户端
  （NAT、隐藏地址的负载均衡器）共享这个等待时间。
- 没有配置用户，或有不属于下述形式的条目时，服务器不会启动。

### 控制面 basic 认证凭据

用户，每个为 `username:passwordHash` 或 `username:passwordHash:scopes`，以 `;` 或换行分隔。明文密码会被拒绝；哈希是下列之一：

- **bcrypt**（`$2y$`、`$2b$`、`$2a$`）：`htpasswd -nbB -C 12 admin 'my password'` 会打印一行可以原样使用的内容；
- **argon2**（`$argon2id$`、`$argon2i$`、`$argon2d$`）：`echo -n 'my password' | argon2 "$(openssl rand -hex 8)" -id -e`；
- **PBKDF2**（`$pbkdf2-sha256$`、`$pbkdf2-sha512$`）：Python passlib 的 `pbkdf2_sha256.hash('my password')`。

- **类型** 字符串（机密），**默认值** 空
- **系统属性和属性文件键：** `mockserver.controlPlaneBasicAuthenticationCredentials`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS`

作用域以空格或逗号分隔，通过 [`controlPlaneScopeMapping`](#控制面授权) 赋予用户角色，与 OIDC 作用域相同。工作因子必须在 bcrypt 成本 4 到 16、PBKDF2 10,000 到 10,000,000 次迭代、
argon2 最多 256 MiB、16 轮和 16 条通道之内，因为每次检查都在请求等待期间运行；对于低于当前 OWASP 指南的哈希（bcrypt 成本 10、PBKDF2-SHA256 600,000 次迭代、argon2id 19 MiB 加 2 轮），
服务器在启动时发出警告。除非给出 `-C 12`，`htpasswd -B` 使用成本 5。该值在打印配置时被遮蔽，且 `GET /mockserver/configuration` 从不返回它。

```bash nocheck
MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true \
MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS='admin:$2y$12$Qv0yN...:platform-admins;ci:$2y$12$9fT2a...:qa-team' \
  mock-server run -p 1080
```

### 控制面 basic 认证用户文件

用户文件，每行一个 `username:passwordHash[:scopes]`，形式相同，就像 `htpasswd -B` 写出的那样；空行和以 `#` 开头的行会被跳过。它的用户会加到凭据属性的用户之上。它保存哈希，
因此只让服务器的用户读取它。它在启动时读取，并且在另一个控制面认证设置更改时再次读取。

- **类型** 字符串（路径），**默认值** 空
- **系统属性和属性文件键：** `mockserver.controlPlaneBasicAuthenticationUsersFile`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_USERS_FILE`

### 控制面 basic 认证允许不安全方式（仅限测试）

接受纯 HTTP 上的 Basic 凭据，路径上的任何人都可以解码密码：仅用于不与他人共享的网络上的测试，绝不要用于别处。在终结 TLS 的代理之后，请让代理改用 HTTPS 连接服务器。
开启时服务器会在启动时发出警告。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.controlPlaneBasicAuthenticationAllowInsecure`
- **环境变量：** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_ALLOW_INSECURE`

## TLS 配置

入站的证书（服务器自己的，客户端看到的）和出站的证书（服务器转发时信任什么、出示什么）。具体设置见 [HTTPS 与 TLS](tls.md)。

```mermaid
flowchart LR
    accTitle: 哪些 TLS 设置适用于哪个连接
    C["客户端或测试"] -- "入站 TLS： certificateAuthority*, privateKeyPath, x509CertificatePath, ssl*, tlsMutualAuthentication*" --> M["mock-server"]
    M -- "出站 TLS： forwardProxyTLS*, forwardProxyPrivateKey, forwardProxyCertificateChain, forwardProxyClientCertificatesByHost" --> U["上游服务"]
    J["Java 客户端"] -- "控制面： controlPlaneTLS*, tlsMutualAuthenticationCertificateChain" --> M
```

两个方向都使用 [`tlsProtocols`](#tls-协议版本)。

### 入站 TLS（用于收到的请求）

除非给它一份自己的证书，否则服务器为每个连接生成一份，由它的证书颁发机构（CA）签发，客户端使用的名称作为主体备用名称（SAN）。该 CA 是内置的那个，其私钥是公开的，
除非你让服务器生成自己的 CA 或给它一个。

#### 动态入站证书颁发机构 X.509 和私钥

### 动态创建入站证书颁发机构 X.509

生成一份只属于本服务器的 CA 证书和密钥，这样信任它的 CA 并不意味着信任任何人都能下载到的密钥。这两个 PEM 文件放在
[`directoryToSaveDynamicSSLCertificate`](#保存动态入站证书颁发机构-x509-和私钥的目录) 中，并且只在它们尚不存在时才生成，
因此使用同一个目录重启会保持同一个 CA。[`proxySetup`](#代理设置生成唯一的安全-ca) 设置的是同一件事。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.dynamicallyCreateCertificateAuthorityCertificate`
- **环境变量：** `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE`

### 保存动态入站证书颁发机构 X.509 和私钥的目录

生成的 CA（以及在 [`preventCertificateDynamicUpdate`](#阻止动态入站-x509-更新) 下生成的证书）的写入位置：默认是工作目录。在启动前设置：带有其他值的 `PUT` 会被忽略并给出警告，
因此调用者无法选择服务器的写入位置。

- **类型** 字符串（目录），**默认值** `.`（工作目录）
- **系统属性和属性文件键：** `mockserver.directoryToSaveDynamicSSLCertificate`
- **环境变量：** `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE`

环境变量是 `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE`。

### 启动时主动初始化 TLS

在启动时而不是在第一个 TLS 连接时设置 TLS：此时生成 CA，并加载配置的密钥和证书，因此其中的错误会立即显现。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.proactivelyInitialiseTLS`
- **环境变量：** `MOCKSERVER_PROACTIVELY_INITIALISE_TLS`

### TLS 协议版本

允许的 TLS 版本，入站和出站都适用，以逗号分隔。`TLSv1` 和 `TLSv1.1` 已被弃用（RFC 8996），除非 [`tlsAllowInsecureProtocols`](#允许不安全的-tls-协议) 允许，否则保持关闭：
对于只能使用它们的客户端，请把这个设置为 `TLSv1,TLSv1.1,TLSv1.2`，并把那个设置为 `true`。

- **类型** 列表，**默认值** `TLSv1.2,TLSv1.3`
- **系统属性和属性文件键：** `mockserver.tlsProtocols`
- **环境变量：** `MOCKSERVER_TLS_PROTOCOLS`

### 允许不安全的 TLS 协议

当 [`tlsProtocols`](#tls-协议版本) 列出 `TLSv1` 和 `TLSv1.1` 时保留它们；否则它们会从中被去掉。仅适用于无法使用 TLS 1.2 或 1.3 的遗留客户端。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.tlsAllowInsecureProtocols`
- **环境变量：** `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS`

#### 动态入站私钥和 X.509

### 阻止动态入站 X.509 更新

服务器把它看到的名称（请求和期望的 `Host`、SNI 名称）添加到证书的 SAN 中。开启此项后，它只使用 [`sslSubjectAlternativeNameDomains`](#入站-x509-主体备用名称域名) 和
[`sslSubjectAlternativeNameIps`](#入站-x509-主体备用名称-ip)，并把它生成的证书和密钥作为 `Certificate.pem` 和 `PKCS8PrivateKey.pem` 保存在证书目录中。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.preventCertificateDynamicUpdate`
- **环境变量：** `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE`

### 入站 X.509 域名

生成的证书的 Common Name，同时也是它的第一个 SAN。当客户端通过其他名称访问服务器（例如 Compose 服务名）时更改它，让该名称一开始就出现在证书上。

- **类型** 字符串，**默认值** `localhost`
- **系统属性和属性文件键：** `mockserver.sslCertificateDomainName`
- **环境变量：** `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME`

### 入站 X.509 主体备用名称域名

始终出现在生成的证书上的域名，以逗号分隔：`localhost,inventory.test`。

- **类型** 列表，**默认值** `localhost`
- **系统属性和属性文件键：** `mockserver.sslSubjectAlternativeNameDomains`
- **环境变量：** `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS`

Java 的 `Configuration` 可以向列表追加（`addSslSubjectAlternativeNameDomains(String...)`）或清空它（`clearSslSubjectAlternativeNameDomains()`），而不是替换它。

### 入站 X.509 主体备用名称 IP

始终出现在生成的证书上的 IP 地址，以逗号分隔。

- **类型** 列表，**默认值** `127.0.0.1,0.0.0.0`
- **系统属性和属性文件键：** `mockserver.sslSubjectAlternativeNameIps`
- **环境变量：** `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS`

Java 的 `Configuration` 有 `addSslSubjectAlternativeNameIps(String...)` 和 `clearSslSubjectAlternativeNameIps()`。

### 动态主体备用名称的最大数量

服务器根据它所见（SNI、`Host`）添加到证书中的名称数量上限，每次添加都会生成新的证书。超出后，最早添加的名称会被去掉并给出警告，这样许多不同的名称无法使证书无限增大
（并超出握手所能承载的范围）。已配置的名称，包括 `localhost`，永远不会被去掉。当一台服务器代理超过 100 个主机并且你看到这些警告，或看到长会话中较早使用的主机出现名称不匹配时，请调高它。

- **类型** 整数，**默认值** `100`
- **系统属性和属性文件键：** `mockserver.maxSubjectAlternativeNames`
- **环境变量：** `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES`

### 入站 X.509 证书有效期（天）

生成的证书的有效天数。397 保持在 Apple 对服务器证书 825 天的限制之内（iOS 13、macOS 10.15），更长的证书会被它们拒绝。服务器会在证书过期很久之前就生成新的。
`0` 或更小的值表示默认值。生成的 CA 保持它自己的十年寿命。

- **类型** 整数（天），**默认值** `397`
- **系统属性和属性文件键：** `mockserver.sslCertificateLeafValidityInDays`
- **环境变量：** `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS`

#### 固定（即自定义）入站证书颁发机构 X.509 和私钥

### 固定入站证书颁发机构私钥

你自己的 CA 私钥，PKCS#8 或 PKCS#1 PEM，与 [`certificateAuthorityCertificate`](#固定入站证书颁发机构-x509-证书链) 匹配。把 PKCS#1 转换为 PKCS#8：
`openssl pkcs8 -topk8 -inform PEM -in key_pkcs1.pem -out key_pkcs8.pem -nocrypt`。

- **类型** 字符串（路径），**默认值** 内置 CA 的密钥，已编译进二进制文件
- **系统属性和属性文件键：** `mockserver.certificateAuthorityPrivateKey`
- **环境变量：** `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY`

### 固定入站证书颁发机构 X.509 证书链

你自己的 CA 证书，X.509 PEM，与上面的密钥匹配。

- **类型** 字符串（路径），**默认值** `org/mockserver/socket/CertificateAuthorityCertificate.pem`，即编译进二进制文件的内置 CA
- **系统属性和属性文件键：** `mockserver.certificateAuthorityCertificate`
- **环境变量：** `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE`

设置为空白值时，它指向工作目录，在镜像中是 `/`。

#### 固定（即自定义）入站私钥和 X.509

### 固定入站私钥

你自己的服务器密钥，文件或类路径位置，PKCS#8 或 PKCS#1 PEM，用于 [`x509CertificatePath`](#固定入站-x509-证书链) 中的证书。只有在它也被设置时才使用。
[`certificateAuthorityCertificate`](#固定入站证书颁发机构-x509-证书链) 必须是签发该证书的 CA。

- **类型** 字符串（路径），**默认值** 无
- **系统属性和属性文件键：** `mockserver.privateKeyPath`
- **环境变量：** `MOCKSERVER_TLS_PRIVATE_KEY_PATH`

环境变量是 `MOCKSERVER_TLS_PRIVATE_KEY_PATH`。

### 固定入站 X.509 证书链

与 [`privateKeyPath`](#固定入站私钥) 配套的证书，X.509 PEM；只有在它也被设置时才使用，并且由 `certificateAuthorityCertificate` 签发。

- **类型** 字符串（路径），**默认值** 无
- **系统属性和属性文件键：** `mockserver.x509CertificatePath`
- **环境变量：** `MOCKSERVER_TLS_X509_CERTIFICATE_PATH`

环境变量是 `MOCKSERVER_TLS_X509_CERTIFICATE_PATH`。

#### 入站 mTLS 客户端认证（用于收到的请求）

### 要求入站 mTLS 客户端认证

要求到服务器的每个 TLS 连接都带有客户端证书。它必须由
[`tlsMutualAuthenticationCertificateChain`](#固定入站-mtls-客户端认证-x509-证书链用于信任客户端-x509-证书)
中的某个 CA 或服务器自己的 CA 签发，绝不能由内置 CA 签发：如果 mTLS 只会信任内置 CA，服务器会拒绝启动（解决办法见
[`tlsMutualAuthenticationAllowBundledCa`](#允许入站-mtls-信任内置-ca不安全)）。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.tlsMutualAuthenticationRequired`
- **环境变量：** `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED`

### 固定入站 mTLS 客户端认证 X.509 证书链（用于信任客户端 X.509 证书）

启用 [`tlsMutualAuthenticationRequired`](#要求入站-mtls-客户端认证) 时，客户端证书必须由其签发的 CA 链，X.509 PEM，文件或类路径位置。
Java 客户端读取同一个属性，作为它通过 TLS 连接服务器时所信任的 CA
（[见下文](#mockserverclient-信任的-x509-证书链用于信任-mock-server--负载均衡器证书)）。

- **类型** 字符串（路径），**默认值** 无
- **系统属性和属性文件键：** `mockserver.tlsMutualAuthenticationCertificateChain`
- **环境变量：** `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`

### 允许入站 mTLS 信任内置 CA（不安全）

让入站 mTLS 信任由内置 CA 签发的客户端证书。它的私钥是公开的，因此**任何人都可以制造出服务器接受的证书**，使用任意名称，满足你的期望对客户端证书的任何条件：
仅用于一次性的本地测试。开启期间，每当内置 CA 变得受信任时（启动时、配置更改时、TLS 上下文重建时），都会记录一条警告。它在启动时设置。

- **类型** 布尔值，**默认值** `false`
- **系统属性和属性文件键：** `mockserver.tlsMutualAuthenticationAllowBundledCa`
- **环境变量：** `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA`

没有它时，当 mTLS 会信任内置 CA 时，服务器拒绝启动，`PUT /mockserver/configuration` 回答 `400`。请改为：给服务器它自己的 CA
（[`certificateAuthorityCertificate`](#固定入站证书颁发机构-x509-证书链) 和
[`certificateAuthorityPrivateKey`](#固定入站证书颁发机构私钥)）、设置
[`dynamicallyCreateCertificateAuthorityCertificate`](#动态创建入站证书颁发机构-x509)，或者把 `tlsMutualAuthenticationCertificateChain` 设置为签发你的客户端证书的 CA。

### 出站客户端 TLS/mTLS（用于转发或代理的请求）

### 出站受信任证书组

服务器通过 TLS 转发或代理时信任哪些上游证书：

| 值 | 信任 | 检查主机名 |
| --- | --- | --- |
| `ANY` | 每一份证书（不安全） | 否 |
| `JVM` | 标准 Java 信任库的 118 个根证书，已编译进二进制文件 | 是，除非[关闭](#出站主机名验证) |
| `CUSTOM` | [`forwardProxyTLSCustomTrustX509Certificates`](#固定出站-x509-证书信任链) 中的证书 | 是，除非关闭 |

- **类型** `ANY`、`JVM` 或 `CUSTOM`，**默认值** `ANY`
- **系统属性和属性文件键：** `mockserver.forwardProxyTLSX509CertificatesTrustManagerType`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE`

当与上游的 TLS 失败时（不受信任的证书、另一个主机的证书、不使用 TLS 或在握手期间关闭的上游、耗时超过 [`socketConnectionTimeout`](#最大套接字连接超时毫秒) 的握手），
请求得到 `502 Bad Gateway`，原因作为响应体，并且该失败连同请求一起被记录。不受信任的颁发者读作 `TLS with the upstream failed: SSLHandshakeException: PKIX path building failed: ...`；
上游在握手期间关闭（有些上游以这种方式拒绝某个版本或密码套件）读作 `TLS with the upstream failed: SSLHandshakeException: upstream closed the connection during the TLS handshake`。

### 出站主机名验证

使用 `JVM` 或 `CUSTOM` 信任时，检查上游的证书是否是为服务器所连接的主机签发的；否则，来自受信任 CA 的、任何主机的任何证书都会通过，这就使检查失去了意义。
关闭它可以访问证书指向另一个主机的上游（测试中很常见），同时仍然检查其证书链。`ANY` 从不检查。

- **类型** 布尔值，**默认值** `true`
- **系统属性和属性文件键：** `mockserver.forwardProxyTLSHostnameVerificationEnabled`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED`

#### 固定（即自定义）出站 CA X.509、私钥和 X.509

### 固定出站 X.509 证书信任链

`CUSTOM` 信任所接受的 CA 证书，X.509 PEM，文件或类路径位置：上游证书必须链接到其中之一。使用 `ANY` 或 `JVM` 时被忽略。

- **类型** 字符串（路径），**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardProxyTLSCustomTrustX509Certificates`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES`

### 固定出站客户端私钥

上游要求客户端证书时，服务器出示的私钥，PKCS#8 或 PKCS#1 PEM。

- **类型** 字符串（路径），**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardProxyPrivateKey`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY`

如果它或它的证书链不是有效的 PEM，每次 TLS 转发都得到 `502 Bad Gateway`，附带 `connection to the upstream could not be set up: RuntimeException: Exception creating SSL context for client`，并记录该错误。
这样的转发不会被重试，也不计入熔断器：上游从未被到达。环境变量是 `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY`。

### 固定出站客户端 X.509 证书链

与该密钥配套的证书链，X.509 PEM。

- **类型** 字符串（路径），**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardProxyCertificateChain`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN`

环境变量是 `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN`。

### 按主机的出站客户端证书/密钥（mTLS）

每个上游主机使用不同的客户端证书和密钥：以逗号分隔的 `host=certificateChainPath;privateKeyPath` 条目，主机匹配时忽略大小写。未列出的主机得到上面的固定密钥和证书链，
没有它们时则得到服务器自己生成的证书。

- **类型** 字符串，**默认值** 无
- **系统属性和属性文件键：** `mockserver.forwardProxyClientCertificatesByHost`
- **环境变量：** `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST`

例如 `api.example.com=/certs/api-chain.pem;/certs/api-key.pem,billing.example.com=/certs/billing-chain.pem;/certs/billing-key.pem`。

#### mock-server 客户端

### MockServerClient 信任的 X.509 证书链（用于信任 mock-server / 负载均衡器证书）

对于 Java 客户端：它通过 TLS 调用服务器时所信任的 CA，X.509 PEM，例如通过用自己的证书终结 TLS 的负载均衡器。它与服务器的
[入站 mTLS 链](#固定入站-mtls-客户端认证-x509-证书链用于信任客户端-x509-证书)是同一个属性，
`mockserver.tlsMutualAuthenticationCertificateChain`（`MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`），在客户端的 JVM 中读取。


## 属性索引

本页的每个属性，按字母顺序排列，并给出描述它的小节。

| 属性 | 环境变量 | 小节 |
| --- | --- | --- |
| `mockserver.actionHandlerThreadCount` | `MOCKSERVER_ACTION_HANDLER_THREAD_COUNT` | [动作处理线程数](#动作处理线程数) |
| `mockserver.alwaysCloseSocketConnections` | `MOCKSERVER_ALWAYS_CLOSE_SOCKET_CONNECTIONS` | [响应后始终关闭套接字连接](#响应后始终关闭套接字连接) |
| `mockserver.assumeAllRequestsAreHttp` | `MOCKSERVER_ASSUME_ALL_REQUESTS_ARE_HTTP` | [假定所有请求都是 HTTP](#假定所有请求都是-http) |
| `mockserver.asyncAmqpUri` | `MOCKSERVER_ASYNC_AMQP_URI` | [默认 AMQP（RabbitMQ）URI](#默认-amqprabbitmquri) |
| `mockserver.asyncKafkaBootstrapServers` | `MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS` | [默认 Kafka 引导服务器](#默认-kafka-引导服务器) |
| `mockserver.asyncKafkaSaslJaasConfig` | `MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG` | [Kafka SASL JAAS 配置](#kafka-sasl-jaas-配置) |
| `mockserver.asyncKafkaSslKeyPassword` | `MOCKSERVER_ASYNC_KAFKA_SSL_KEY_PASSWORD` | [Kafka TLS 密钥库和信任库](#kafka-tls-密钥库和信任库) |
| `mockserver.asyncKafkaSslKeystoreLocation` | `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_LOCATION` | [Kafka TLS 密钥库和信任库](#kafka-tls-密钥库和信任库) |
| `mockserver.asyncKafkaSslKeystorePassword` | `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_PASSWORD` | [Kafka TLS 密钥库和信任库](#kafka-tls-密钥库和信任库) |
| `mockserver.asyncKafkaSslTruststoreLocation` | `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION` | [Kafka TLS 密钥库和信任库](#kafka-tls-密钥库和信任库) |
| `mockserver.asyncKafkaSslTruststorePassword` | `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD` | [Kafka TLS 密钥库和信任库](#kafka-tls-密钥库和信任库) |
| `mockserver.asyncMqttBrokerUrl` | `MOCKSERVER_ASYNC_MQTT_BROKER_URL` | [默认 MQTT 代理 URL](#默认-mqtt-代理-url) |
| `mockserver.asyncMqttSslKeystoreLocation` | `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_LOCATION` | [MQTT TLS 密钥库和信任库](#mqtt-tls-密钥库和信任库) |
| `mockserver.asyncMqttSslKeystorePassword` | `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_PASSWORD` | [MQTT TLS 密钥库和信任库](#mqtt-tls-密钥库和信任库) |
| `mockserver.asyncMqttSslKeystoreType` | `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_TYPE` | [MQTT TLS 密钥库和信任库](#mqtt-tls-密钥库和信任库) |
| `mockserver.asyncMqttSslTruststoreLocation` | `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_LOCATION` | [MQTT TLS 密钥库和信任库](#mqtt-tls-密钥库和信任库) |
| `mockserver.asyncMqttSslTruststorePassword` | `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_PASSWORD` | [MQTT TLS 密钥库和信任库](#mqtt-tls-密钥库和信任库) |
| `mockserver.asyncMqttSslTruststoreType` | `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_TYPE` | [MQTT TLS 密钥库和信任库](#mqtt-tls-密钥库和信任库) |
| `mockserver.asyncRecordedMessageMaxEntries` | `MOCKSERVER_ASYNC_RECORDED_MESSAGE_MAX_ENTRIES` | [每个通道记录的最大消息数](#每个通道记录的最大消息数) |
| `mockserver.attachMismatchDiagnosticToResponse` | `MOCKSERVER_ATTACH_MISMATCH_DIAGNOSTIC_TO_RESPONSE` | [在未匹配的响应上附加不匹配诊断](#在未匹配的响应上附加不匹配诊断) |
| `mockserver.attemptToProxyIfNoMatchingExpectation` | `MOCKSERVER_ATTEMPT_TO_PROXY_IF_NO_MATCHING_EXPECTATION` | [没有匹配期望时尝试代理请求](#没有匹配期望时尝试代理请求) |
| `mockserver.auditLogFile` | `MOCKSERVER_AUDIT_LOG_FILE` | [控制面审计日志](#控制面审计日志) |
| `mockserver.binaryMessageFraming` | `MOCKSERVER_BINARY_MESSAGE_FRAMING` | [二进制消息分帧](#二进制消息分帧) |
| `mockserver.binaryMessageLengthIncludesPrefix` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_INCLUDES_PREFIX` | [二进制消息长度是否包含前缀](#二进制消息长度是否包含前缀) |
| `mockserver.binaryMessageLengthPrefixByteOrder` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTE_ORDER` | [二进制消息长度前缀字节序](#二进制消息长度前缀字节序) |
| `mockserver.binaryMessageLengthPrefixBytes` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTES` | [二进制消息长度前缀字节数](#二进制消息长度前缀字节数) |
| `mockserver.binaryMessageLengthPrefixOffset` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_OFFSET` | [二进制消息长度前缀偏移](#二进制消息长度前缀偏移) |
| `mockserver.blobStoreAccessKeyId` | `MOCKSERVER_BLOB_STORE_ACCESS_KEY_ID` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreBucket` | `MOCKSERVER_BLOB_STORE_BUCKET` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreConnectionString` | `MOCKSERVER_BLOB_STORE_CONNECTION_STRING` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreContainer` | `MOCKSERVER_BLOB_STORE_CONTAINER` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreEndpoint` | `MOCKSERVER_BLOB_STORE_ENDPOINT` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreKeyPrefix` | `MOCKSERVER_BLOB_STORE_KEY_PREFIX` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreModules` | `MOCKSERVER_BLOB_STORE_MODULES` | [云 blob 存储模块](#云-blob-存储模块) |
| `mockserver.blobStoreProjectId` | `MOCKSERVER_BLOB_STORE_PROJECT_ID` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreRegion` | `MOCKSERVER_BLOB_STORE_REGION` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreRestoreTimeoutSeconds` | `MOCKSERVER_BLOB_STORE_RESTORE_TIMEOUT_SECONDS` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreSecretAccessKey` | `MOCKSERVER_BLOB_STORE_SECRET_ACCESS_KEY` | [blob 存储类型](#blob-存储类型) |
| `mockserver.blobStoreType` | `MOCKSERVER_BLOB_STORE_TYPE` | [blob 存储类型](#blob-存储类型) |
| `mockserver.breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | [交互式断点](#交互式断点) |
| `mockserver.breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | [交互式断点](#交互式断点) |
| `mockserver.callbackPlugins` | `MOCKSERVER_CALLBACK_PLUGINS` | [插件](#插件) |
| `mockserver.certificateAuthorityCertificate` | `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE` | [固定入站证书颁发机构 X.509 证书链](#固定入站证书颁发机构-x509-证书链) |
| `mockserver.certificateAuthorityPrivateKey` | `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY` | [固定入站证书颁发机构私钥](#固定入站证书颁发机构私钥) |
| `mockserver.chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | [混沌自动停止熔断器](#混沌自动停止熔断器) |
| `mockserver.chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | [混沌自动停止熔断器](#混沌自动停止熔断器) |
| `mockserver.chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | [混沌自动停止熔断器](#混沌自动停止熔断器) |
| `mockserver.clientNioEventLoopThreadCount` | `MOCKSERVER_CLIENT_NIO_EVENT_LOOP_THREAD_COUNT` | [客户端事件循环线程数](#客户端事件循环线程数) |
| `mockserver.closestMatchHintEnabled` | `MOCKSERVER_CLOSEST_MATCH_HINT_ENABLED` | [未匹配响应上的最接近匹配提示](#未匹配响应上的最接近匹配提示) |
| `mockserver.clusterEnabled` | `MOCKSERVER_CLUSTER_ENABLED` | [启用集群](#启用集群) |
| `mockserver.clusterFanInPeerAuthToken` | `MOCKSERVER_CLUSTER_FAN_IN_PEER_AUTH_TOKEN` | [集群 fan-in 对等节点认证令牌](#集群-fan-in-对等节点认证令牌) |
| `mockserver.clusterName` | `MOCKSERVER_CLUSTER_NAME` | [集群名称](#集群名称) |
| `mockserver.clusterSharedTimesEnabled` | `MOCKSERVER_CLUSTER_SHARED_TIMES_ENABLED` | [集群共享次数](#集群共享次数) |
| `mockserver.clusterTransportConfig` | `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG` | [集群传输配置](#集群传输配置) |
| `mockserver.clusterVerifyFanIn` | `MOCKSERVER_CLUSTER_VERIFY_FAN_IN` | [集群验证 fan-in](#集群验证-fan-in) |
| `mockserver.clusterVerifyFanInPeers` | `MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS` | [集群验证 fan-in 对等节点](#集群验证-fan-in-对等节点) |
| `mockserver.compactLogFormat` | `MOCKSERVER_COMPACT_LOG_FORMAT` | [紧凑日志格式](#紧凑日志格式) |
| `mockserver.connectionDelayMillis` | `MOCKSERVER_CONNECTION_DELAY_MILLIS` | [连接延迟](#连接延迟) |
| `mockserver.connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | [连接生命周期故障与抢占模拟](#连接生命周期故障与抢占模拟) |
| `mockserver.connectionLifecycleChaosEnabled` | `MOCKSERVER_CONNECTION_LIFECYCLE_CHAOS_ENABLED` | [连接生命周期故障与抢占模拟](#连接生命周期故障与抢占模拟) |
| `mockserver.controlPlaneAuditEnabled` | `MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED` | [控制面审计日志](#控制面审计日志) |
| `mockserver.controlPlaneAuditMaxEntries` | `MOCKSERVER_CONTROL_PLANE_AUDIT_MAX_ENTRIES` | [控制面审计日志](#控制面审计日志) |
| `mockserver.controlPlaneAuditReads` | `MOCKSERVER_CONTROL_PLANE_AUDIT_READS` | [控制面审计日志](#控制面审计日志) |
| `mockserver.controlPlaneAuthorizationEnabled` | `MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED` | [控制面授权](#控制面授权) |
| `mockserver.controlPlaneBasicAuthenticationAllowInsecure` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_ALLOW_INSECURE` | [控制面 basic 认证允许不安全方式（仅限测试）](#控制面-basic-认证允许不安全方式仅限测试) |
| `mockserver.controlPlaneBasicAuthenticationCredentials` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS` | [控制面 basic 认证凭据](#控制面-basic-认证凭据) |
| `mockserver.controlPlaneBasicAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED` | [启用控制面 basic 认证](#启用控制面-basic-认证) |
| `mockserver.controlPlaneBasicAuthenticationUsersFile` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_USERS_FILE` | [控制面 basic 认证用户文件](#控制面-basic-认证用户文件) |
| `mockserver.controlPlaneCorsAllowOrigin` | `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN` | [控制面 CORS 允许的来源](#控制面-cors-允许的来源) |
| `mockserver.controlPlaneJWTAuthenticationExpectedAudience` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_EXPECTED_AUDIENCE` | [控制面 JWT 认证所需的受众](#控制面-jwt-认证所需的受众) |
| `mockserver.controlPlaneJWTAuthenticationJWKSource` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_JWK_SOURCE` | [控制面 JWT 认证 JWK 来源](#控制面-jwt-认证-jwk-来源) |
| `mockserver.controlPlaneJWTAuthenticationMatchingClaims` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_MATCHING_CLAIMS` | [控制面 JWT 认证匹配的声明](#控制面-jwt-认证匹配的声明) |
| `mockserver.controlPlaneJWTAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED` | [启用控制面 JWT 认证](#启用控制面-jwt-认证) |
| `mockserver.controlPlaneJWTAuthenticationRequiredClaims` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED_CLAIMS` | [控制面 JWT 认证所需的声明](#控制面-jwt-认证所需的声明) |
| `mockserver.controlPlaneOidcAudience` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE` | [控制面 OIDC 认证](#控制面-oidc-认证) |
| `mockserver.controlPlaneOidcAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED` | [控制面 OIDC 认证](#控制面-oidc-认证) |
| `mockserver.controlPlaneOidcIssuer` | `MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER` | [控制面 OIDC 认证](#控制面-oidc-认证) |
| `mockserver.controlPlaneOidcJwksUri` | `MOCKSERVER_CONTROL_PLANE_OIDC_JWKS_URI` | [控制面 OIDC 认证](#控制面-oidc-认证) |
| `mockserver.controlPlaneOidcRequiredScopes` | `MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES` | [控制面 OIDC 认证](#控制面-oidc-认证) |
| `mockserver.controlPlaneOidcScopeClaim` | `MOCKSERVER_CONTROL_PLANE_OIDC_SCOPE_CLAIM` | [控制面 OIDC 认证](#控制面-oidc-认证) |
| `mockserver.controlPlanePrivateKeyPath` | `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH` | [控制面 mTLS 认证客户端私钥](#控制面-mtls-认证客户端私钥) |
| `mockserver.controlPlaneScopeMapping` | `MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING` | [控制面授权](#控制面授权) |
| `mockserver.controlPlaneTLSMutualAuthenticationCAChain` | `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | [控制面 mTLS 认证 CA 链](#控制面-mtls-认证-ca-链) |
| `mockserver.controlPlaneTLSMutualAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | [启用控制面 mTLS 认证](#启用控制面-mtls-认证) |
| `mockserver.controlPlaneTrustedHostSuffixes` | `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES` | [控制面信任的主机后缀](#控制面信任的主机后缀) |
| `mockserver.controlPlaneX509CertificatePath` | `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH` | [控制面 mTLS 认证客户端证书](#控制面-mtls-认证客户端证书) |
| `mockserver.corsAllowCredentials` | `MOCKSERVER_CORS_ALLOW_CREDENTIALS` | [CORS 允许凭据值](#cors-允许凭据值) |
| `mockserver.corsAllowHeaders` | `MOCKSERVER_CORS_ALLOW_HEADERS` | [CORS 允许的请求头值](#cors-允许的请求头值) |
| `mockserver.corsAllowMethods` | `MOCKSERVER_CORS_ALLOW_METHODS` | [CORS 允许的方法值](#cors-允许的方法值) |
| `mockserver.corsAllowOrigin` | `MOCKSERVER_CORS_ALLOW_ORIGIN` | [CORS 允许的来源值](#cors-允许的来源值) |
| `mockserver.corsMaxAgeInSeconds` | `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS` | [CORS 最大存活时间值](#cors-最大存活时间值) |
| `mockserver.customJsonUnitMatchersClass` | `MOCKSERVER_CUSTOM_JSON_UNIT_MATCHERS_CLASS` | [自定义 JSON 请求体匹配器](#自定义-json-请求体匹配器) |
| `mockserver.dashboardAnalyticsDistribution` | `MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION` | [仪表板分析发行版](#仪表板分析发行版) |
| `mockserver.dashboardAnalyticsEnabled` | `MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED` | [启用仪表板分析](#启用仪表板分析) |
| `mockserver.dashboardAnalyticsEndpoint` | `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT` | [仪表板分析端点](#仪表板分析端点) |
| `mockserver.dashboardAnalyticsKey` | `MOCKSERVER_DASHBOARD_ANALYTICS_KEY` | [仪表板分析密钥](#仪表板分析密钥) |
| `mockserver.dataPlaneApiKeyAuthenticationHeader` | `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_HEADER` | [数据面 API 密钥请求头名称](#数据面-api-密钥请求头名称) |
| `mockserver.dataPlaneApiKeyAuthenticationValue` | `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_VALUE` | [数据面 API 密钥值](#数据面-api-密钥值) |
| `mockserver.dataPlaneAuthenticationRequired` | `MOCKSERVER_DATA_PLANE_AUTHENTICATION_REQUIRED` | [要求被 mock 的端点进行认证](#要求被-mock-的端点进行认证) |
| `mockserver.dataPlaneBasicAuthenticationPassword` | `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_PASSWORD` | [数据面 basic 认证密码](#数据面-basic-认证密码) |
| `mockserver.dataPlaneBasicAuthenticationRealm` | `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_REALM` | [数据面 basic 认证 realm](#数据面-basic-认证-realm) |
| `mockserver.dataPlaneBasicAuthenticationUsername` | `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_USERNAME` | [数据面 basic 认证用户名](#数据面-basic-认证用户名) |
| `mockserver.dataPlaneBearerAuthenticationToken` | `MOCKSERVER_DATA_PLANE_BEARER_AUTHENTICATION_TOKEN` | [数据面 bearer 认证令牌](#数据面-bearer-认证令牌) |
| `mockserver.deduplicateRecordedExpectations` | `MOCKSERVER_DEDUPLICATE_RECORDED_EXPECTATIONS` | [对录制的期望去重](#对录制的期望去重) |
| `mockserver.defaultResponseHeaders` | `MOCKSERVER_DEFAULT_RESPONSE_HEADERS` | [默认响应头](#默认响应头) |
| `mockserver.detailedMatchFailures` | `MOCKSERVER_DETAILED_MATCH_FAILURES` | [详细的匹配失败信息](#详细的匹配失败信息) |
| `mockserver.detailedVerificationFailures` | `MOCKSERVER_DETAILED_VERIFICATION_FAILURES` | [详细的验证失败信息](#详细的验证失败信息) |
| `mockserver.devMode` | `MOCKSERVER_DEV_MODE` | [开发模式](#开发模式) |
| `mockserver.directoryToSaveDynamicSSLCertificate` | `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE` | [保存动态入站证书颁发机构 X.509 和私钥的目录](#保存动态入站证书颁发机构-x509-和私钥的目录) |
| `mockserver.disableLogging` | `MOCKSERVER_DISABLE_LOGGING` | [禁用所有日志](#禁用所有日志) |
| `mockserver.disableSystemOut` | `MOCKSERVER_DISABLE_SYSTEM_OUT` | [禁用向系统输出记录日志](#禁用向系统输出记录日志) |
| `mockserver.dnsEnabled` | `MOCKSERVER_DNS_ENABLED` | [启用 DNS mock](#启用-dns-mock) |
| `mockserver.dnsPort` | `MOCKSERVER_DNS_PORT` | [DNS 端口](#dns-端口) |
| `mockserver.driftAlertCooldownMillis` | `MOCKSERVER_DRIFT_ALERT_COOLDOWN_MILLIS` | [漂移检测](#漂移检测) |
| `mockserver.driftAlertSeverityThreshold` | `MOCKSERVER_DRIFT_ALERT_SEVERITY_THRESHOLD` | [漂移检测](#漂移检测) |
| `mockserver.driftAlertWebhookEnabled` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_ENABLED` | [漂移检测](#漂移检测) |
| `mockserver.driftAlertWebhookUrl` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_URL` | [漂移检测](#漂移检测) |
| `mockserver.driftDetectionEnabled` | `MOCKSERVER_DRIFT_DETECTION_ENABLED` | [漂移检测](#漂移检测) |
| `mockserver.driftResponseTimeThresholdMs` | `MOCKSERVER_DRIFT_RESPONSE_TIME_THRESHOLD_MS` | [漂移检测](#漂移检测) |
| `mockserver.driftSampleRate` | `MOCKSERVER_DRIFT_SAMPLE_RATE` | [漂移检测](#漂移检测) |
| `mockserver.driftSemanticAnalysisEnabled` | `MOCKSERVER_DRIFT_SEMANTIC_ANALYSIS_ENABLED` | [漂移检测](#漂移检测) |
| `mockserver.dynamicallyCreateCertificateAuthorityCertificate` | `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE` | [动态创建入站证书颁发机构 X.509](#动态创建入站证书颁发机构-x509) |
| `mockserver.enableCORSForAllResponses` | `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES` | [为所有响应启用 CORS](#为所有响应启用-cors) |
| `mockserver.enableCORSForAPI` | `MOCKSERVER_ENABLE_CORS_FOR_API` | [为 mock-server REST API 启用 CORS](#为-mock-server-rest-api-启用-cors) |
| `mockserver.enforceResponseValidationForMocks` | `MOCKSERVER_ENFORCE_RESPONSE_VALIDATION_FOR_MOCKS` | [对 mock 强制执行响应校验](#对-mock-强制执行响应校验) |
| `mockserver.extensionAdminMaxInFlight` | `MOCKSERVER_EXTENSION_ADMIN_MAX_IN_FLIGHT` | [扩展管理路由上限](#扩展管理路由上限) |
| `mockserver.extensionAdminTimeoutMillis` | `MOCKSERVER_EXTENSION_ADMIN_TIMEOUT_MILLIS` | [扩展管理路由超时](#扩展管理路由超时) |
| `mockserver.extensionDataPlaneMaxInFlight` | `MOCKSERVER_EXTENSION_DATA_PLANE_MAX_IN_FLIGHT` | [扩展请求过滤器和响应转换器最大并发数](#扩展请求过滤器和响应转换器最大并发数) |
| `mockserver.extensionDataPlaneTimeoutMillis` | `MOCKSERVER_EXTENSION_DATA_PLANE_TIMEOUT_MILLIS` | [扩展请求过滤器和响应转换器超时](#扩展请求过滤器和响应转换器超时) |
| `mockserver.extensionHelperMaxInFlight` | `MOCKSERVER_EXTENSION_HELPER_MAX_IN_FLIGHT` | [扩展辅助工具最大并发数](#扩展辅助工具最大并发数) |
| `mockserver.extensionHelperTimeoutMillis` | `MOCKSERVER_EXTENSION_HELPER_TIMEOUT_MILLIS` | [扩展辅助工具超时](#扩展辅助工具超时) |
| `mockserver.extensionListenerMaxBytes` | `MOCKSERVER_EXTENSION_LISTENER_MAX_BYTES` | [扩展监听器最大字节数](#扩展监听器最大字节数) |
| `mockserver.extensionListenerQueueSize` | `MOCKSERVER_EXTENSION_LISTENER_QUEUE_SIZE` | [扩展监听器队列大小](#扩展监听器队列大小) |
| `mockserver.extensions` | `MOCKSERVER_EXTENSIONS` | [扩展](#扩展) |
| `mockserver.extensionScanning` | `MOCKSERVER_EXTENSION_SCANNING` | [扩展扫描](#扩展扫描) |
| `mockserver.extensionStartTimeoutMillis` | `MOCKSERVER_EXTENSION_START_TIMEOUT_MILLIS` | [扩展启动超时](#扩展启动超时) |
| `mockserver.failOnInitializationError` | `MOCKSERVER_FAIL_ON_INITIALIZATION_ERROR` | [初始化出错时失败](#初始化出错时失败) |
| `mockserver.failVerificationOnEvictedLog` | `MOCKSERVER_FAIL_VERIFICATION_ON_EVICTED_LOG` | [事件日志已淘汰条目时让验证失败](#事件日志已淘汰条目时让验证失败) |
| `mockserver.fixtureBodyRedactFields` | `MOCKSERVER_FIXTURE_BODY_REDACT_FIELDS` | [LLM 固件（VCR）录制与回放](#llm-固件vcr录制与回放) |
| `mockserver.forwardAdjustHostHeader` | `MOCKSERVER_FORWARD_ADJUST_HOST_HEADER` | [转发时自动调整 Host 请求头](#转发时自动调整-host-请求头) |
| `mockserver.forwardBinaryServerFirstWaitMillis` | `MOCKSERVER_FORWARD_BINARY_SERVER_FIRST_WAIT_MILLIS` | [转发二进制时服务器先说话的等待](#转发二进制时服务器先说话的等待) |
| `mockserver.forwardConnectionPoolEnabled` | `MOCKSERVER_FORWARD_CONNECTION_POOL_ENABLED` | [复用上游连接（连接池）](#复用上游连接连接池) |
| `mockserver.forwardConnectionPoolIdleTimeoutMillis` | `MOCKSERVER_FORWARD_CONNECTION_POOL_IDLE_TIMEOUT_MILLIS` | [空闲池化连接的超时（毫秒）](#空闲池化连接的超时毫秒) |
| `mockserver.forwardConnectionPoolKeepAlive` | `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE` | [在持续负载下保持池化连接处于预热状态](#在持续负载下保持池化连接处于预热状态) |
| `mockserver.forwardConnectionPoolMaxIdlePerKey` | `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_IDLE_PER_KEY` | [每个上游的最大空闲池化连接数](#每个上游的最大空闲池化连接数) |
| `mockserver.forwardConnectionPoolMaxTotalPerKey` | `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_TOTAL_PER_KEY` | [每个上游的最大预热池化连接数](#每个上游的最大预热池化连接数) |
| `mockserver.forwardCredentialHeadersByHost` | `MOCKSERVER_FORWARD_CREDENTIAL_HEADERS_BY_HOST` | [转发请求的凭据](#转发请求的凭据) |
| `mockserver.forwardDefaultHostHeader` | `MOCKSERVER_FORWARD_DEFAULT_HOST_HEADER` | [转发请求的默认 Host 请求头](#转发请求的默认-host-请求头) |
| `mockserver.forwardHttpProxy` | `MOCKSERVER_FORWARD_HTTP_PROXY` | [转发请求的 HTTP 代理](#转发请求的-http-代理) |
| `mockserver.forwardHttpsProxy` | `MOCKSERVER_FORWARD_HTTPS_PROXY` | [转发请求的 HTTPS 代理](#转发请求的-https-代理) |
| `mockserver.forwardLoopMaxHops` | `MOCKSERVER_FORWARD_LOOP_MAX_HOPS` | [转发循环上限](#转发循环上限) |
| `mockserver.forwardProxyAllowedHosts` | `MOCKSERVER_FORWARD_PROXY_ALLOWED_HOSTS` | [允许转发到的主机](#允许转发到的主机) |
| `mockserver.forwardProxyAuthenticationPassword` | `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_PASSWORD` | [转发请求的代理认证密码](#转发请求的代理认证密码) |
| `mockserver.forwardProxyAuthenticationUsername` | `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_USERNAME` | [转发请求的代理认证用户名](#转发请求的代理认证用户名) |
| `mockserver.forwardProxyBlockPrivateNetworks` | `MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS` | [阻止转发到私有网络（SSRF 防护）](#阻止转发到私有网络ssrf-防护) |
| `mockserver.forwardProxyCertificateChain` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN` | [固定出站客户端 X.509 证书链](#固定出站客户端-x509-证书链) |
| `mockserver.forwardProxyCircuitBreakerEnabled` | `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_ENABLED` | [上游熔断器](#上游熔断器) |
| `mockserver.forwardProxyCircuitBreakerFailureThreshold` | `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_FAILURE_THRESHOLD` | [熔断器失败阈值](#熔断器失败阈值) |
| `mockserver.forwardProxyCircuitBreakerWindowMillis` | `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_WINDOW_MILLIS` | [熔断器打开窗口（毫秒）](#熔断器打开窗口毫秒) |
| `mockserver.forwardProxyClientCertificatesByHost` | `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST` | [按主机的出站客户端证书/密钥（mTLS）](#按主机的出站客户端证书密钥mtls) |
| `mockserver.forwardProxyDeniedHosts` | `MOCKSERVER_FORWARD_PROXY_DENIED_HOSTS` | [禁止转发到的主机](#禁止转发到的主机) |
| `mockserver.forwardProxyHttp2Enabled` | `MOCKSERVER_FORWARD_PROXY_HTTP2_ENABLED` | [使用 HTTP/2 转发上游请求](#使用-http2-转发上游请求) |
| `mockserver.forwardProxyHttp2Upgrade` | `MOCKSERVER_FORWARD_PROXY_HTTP2_UPGRADE` | [将转发请求升级到 HTTP/2](#将转发请求升级到-http2) |
| `mockserver.forwardProxyPrivateKey` | `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY` | [固定出站客户端私钥](#固定出站客户端私钥) |
| `mockserver.forwardProxyRetryBackoffMillis` | `MOCKSERVER_FORWARD_PROXY_RETRY_BACKOFF_MILLIS` | [重试退避（毫秒）](#重试退避毫秒) |
| `mockserver.forwardProxyRetryCount` | `MOCKSERVER_FORWARD_PROXY_RETRY_COUNT` | [在瞬时故障时重试转发的请求](#在瞬时故障时重试转发的请求) |
| `mockserver.forwardProxyTLSCustomTrustX509Certificates` | `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES` | [固定出站 X.509 证书信任链](#固定出站-x509-证书信任链) |
| `mockserver.forwardProxyTLSHostnameVerificationEnabled` | `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED` | [出站主机名验证](#出站主机名验证) |
| `mockserver.forwardProxyTLSX509CertificatesTrustManagerType` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE` | [出站受信任证书组](#出站受信任证书组) |
| `mockserver.forwardSocketKeepAlive` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE` | [转发上游 TCP keepalive](#转发上游-tcp-keepalive) |
| `mockserver.forwardSocketKeepAliveCount` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_COUNT` | [转发上游 TCP keepalive 探测次数](#转发上游-tcp-keepalive-探测次数) |
| `mockserver.forwardSocketKeepAliveIdleSeconds` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_IDLE_SECONDS` | [转发上游 TCP keepalive 空闲秒数](#转发上游-tcp-keepalive-空闲秒数) |
| `mockserver.forwardSocketKeepAliveIntervalSeconds` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_INTERVAL_SECONDS` | [转发上游 TCP keepalive 间隔秒数](#转发上游-tcp-keepalive-间隔秒数) |
| `mockserver.forwardSocksProxy` | `MOCKSERVER_FORWARD_SOCKS_PROXY` | [转发请求的 SOCKS 代理](#转发请求的-socks-代理) |
| `mockserver.generateRealisticExampleValues` | `MOCKSERVER_GENERATE_REALISTIC_EXAMPLE_VALUES` | [生成逼真的示例值](#生成逼真的示例值) |
| `mockserver.globalResponseDelayMillis` | `MOCKSERVER_GLOBAL_RESPONSE_DELAY_MILLIS` | [全局响应延迟](#全局响应延迟) |
| `mockserver.grpcBidiStreamingEnabled` | `MOCKSERVER_GRPC_BIDI_STREAMING_ENABLED` | [启用 gRPC 双向流](#启用-grpc-双向流) |
| `mockserver.grpcDescriptorDirectory` | `MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY` | [gRPC 描述符目录](#grpc-描述符目录) |
| `mockserver.grpcEnabled` | `MOCKSERVER_GRPC_ENABLED` | [启用 gRPC 支持](#启用-grpc-支持) |
| `mockserver.grpcProtocPath` | `MOCKSERVER_GRPC_PROTOC_PATH` | [gRPC protoc 路径](#grpc-protoc-路径) |
| `mockserver.grpcProtoDirectory` | `MOCKSERVER_GRPC_PROTO_DIRECTORY` | [gRPC proto 源目录](#grpc-proto-源目录) |
| `mockserver.http2Enabled` | `MOCKSERVER_HTTP2_ENABLED` | [启用 HTTP/2](#启用-http2) |
| `mockserver.http3AdvertiseAltSvc` | `MOCKSERVER_HTTP3_ADVERTISE_ALT_SVC` | [HTTP/3 通告 alt-svc](#http3-通告-alt-svc) |
| `mockserver.http3AltSvcMaxAge` | `MOCKSERVER_HTTP3_ALT_SVC_MAX_AGE` | [HTTP/3 alt-svc 最大存活时间](#http3-alt-svc-最大存活时间) |
| `mockserver.http3ConnectUdpAllowedTargets` | `MOCKSERVER_HTTP3_CONNECT_UDP_ALLOWED_TARGETS` | [HTTP/3 CONNECT-UDP（MASQUE）允许的目标](#http3-connect-udpmasque允许的目标) |
| `mockserver.http3ConnectUdpEnabled` | `MOCKSERVER_HTTP3_CONNECT_UDP_ENABLED` | [启用 HTTP/3 CONNECT-UDP（MASQUE）](#启用-http3-connect-udpmasque) |
| `mockserver.http3InitialMaxData` | `MOCKSERVER_HTTP3_INITIAL_MAX_DATA` | [HTTP/3 初始最大数据量](#http3-初始最大数据量) |
| `mockserver.http3InitialMaxStreamDataBidirectional` | `MOCKSERVER_HTTP3_INITIAL_MAX_STREAM_DATA_BIDIRECTIONAL` | [HTTP/3 初始最大流数据量（双向）](#http3-初始最大流数据量双向) |
| `mockserver.http3InitialMaxStreamsBidirectional` | `MOCKSERVER_HTTP3_INITIAL_MAX_STREAMS_BIDIRECTIONAL` | [HTTP/3 初始最大流数（双向）](#http3-初始最大流数双向) |
| `mockserver.http3MaxIdleTimeout` | `MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT` | [HTTP/3 最大空闲超时](#http3-最大空闲超时) |
| `mockserver.http3Port` | `MOCKSERVER_HTTP3_PORT` | [HTTP/3（QUIC）端口](#http3quic端口) |
| `mockserver.http3QpackMaxTableCapacity` | `MOCKSERVER_HTTP3_QPACK_MAX_TABLE_CAPACITY` | [HTTP/3 QPACK 最大表容量](#http3-qpack-最大表容量) |
| `mockserver.inboundConnectionIdleTimeoutMillis` | `MOCKSERVER_INBOUND_CONNECTION_IDLE_TIMEOUT_MILLIS` | [空闲连接超时](#空闲连接超时) |
| `mockserver.initializationClass` | `MOCKSERVER_INITIALIZATION_CLASS` | [期望初始化类](#期望初始化类) |
| `mockserver.initializationJsonPath` | `MOCKSERVER_INITIALIZATION_JSON_PATH` | [期望初始化 JSON 文件路径](#期望初始化-json-文件路径) |
| `mockserver.initializationOpenAPIPath` | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH` | [期望初始化 OpenAPI 文件路径](#期望初始化-openapi-文件路径) |
| `mockserver.javascriptAllowedClasses` | `MOCKSERVER_JAVASCRIPT_ALLOWED_CLASSES` | [在 javascript 模板中只允许特定的类](#在-javascript-模板中只允许特定的类) |
| `mockserver.javascriptDisallowedClasses` | `MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES` | [在 javascript 模板中禁用类](#在-javascript-模板中禁用类) |
| `mockserver.javascriptDisallowedText` | `MOCKSERVER_JAVASCRIPT_DISALLOWED_TEXT` | [限制 javascript 模板中允许的内容](#限制-javascript-模板中允许的内容) |
| `mockserver.javascriptTemplateExecutionTimeout` | `MOCKSERVER_JAVASCRIPT_TEMPLATE_EXECUTION_TIMEOUT` | [JavaScript 模板执行超时](#javascript-模板执行超时) |
| `mockserver.launchUIForLogLevelDebug` | `MOCKSERVER_LAUNCH_UI_FOR_LOG_LEVEL_DEBUG` | [日志级别为 DEBUG 时 ClientAndServer 启动 UI](#日志级别为-debug-时-clientandserver-启动-ui) |
| `mockserver.livenessHttpGetPath` | `MOCKSERVER_LIVENESS_HTTP_GET_PATH` | [HTTP GET 存活 / 健康检查探针的路径](#http-get-存活--健康检查探针的路径) |
| `mockserver.llmApiKey` | `MOCKSERVER_LLM_API_KEY` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmBackendsConfig` | `MOCKSERVER_LLM_BACKENDS_CONFIG` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmBaseUrl` | `MOCKSERVER_LLM_BASE_URL` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmCostBudgetUsd` | `MOCKSERVER_LLM_COST_BUDGET_USD` | [LLM 令牌与成本指标](#llm-令牌与成本指标) |
| `mockserver.llmEmbeddingMaxInputCharacters` | `MOCKSERVER_LLM_EMBEDDING_MAX_INPUT_CHARACTERS` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmEmbeddingMaxResponseValues` | `MOCKSERVER_LLM_EMBEDDING_MAX_RESPONSE_VALUES` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmExplainNarrationEnabled` | `MOCKSERVER_LLM_EXPLAIN_NARRATION_ENABLED` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmInferUsageEnabled` | `MOCKSERVER_LLM_INFER_USAGE_ENABLED` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | [LLM 令牌与成本指标](#llm-令牌与成本指标) |
| `mockserver.llmModel` | `MOCKSERVER_LLM_MODEL` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmOptimisationMaxCalls` | `MOCKSERVER_LLM_OPTIMISATION_MAX_CALLS` | [LLM 固件（VCR）录制与回放](#llm-固件vcr录制与回放) |
| `mockserver.llmProvider` | `MOCKSERVER_LLM_PROVIDER` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmRequestTimeoutMillis` | `MOCKSERVER_LLM_REQUEST_TIMEOUT_MILLIS` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmSemanticMatchingEnabled` | `MOCKSERVER_LLM_SEMANTIC_MATCHING_ENABLED` | [运行时 LLM 后端（可选）](#运行时-llm-后端可选) |
| `mockserver.llmVcrStrict` | `MOCKSERVER_LLM_VCR_STRICT` | [LLM 固件（VCR）录制与回放](#llm-固件vcr录制与回放) |
| `mockserver.loadGenerationEnabled` | `MOCKSERVER_LOAD_GENERATION_ENABLED` | [负载生成](#负载生成) |
| `mockserver.loadGenerationMaxConcurrentScenarios` | `MOCKSERVER_LOAD_GENERATION_MAX_CONCURRENT_SCENARIOS` | [负载生成](#负载生成) |
| `mockserver.loadGenerationMaxDurationMillis` | `MOCKSERVER_LOAD_GENERATION_MAX_DURATION_MILLIS` | [负载生成](#负载生成) |
| `mockserver.loadGenerationMaxInFlightRequests` | `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | [负载生成](#负载生成) |
| `mockserver.loadGenerationMaxRate` | `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | [负载生成](#负载生成) |
| `mockserver.loadGenerationMaxRequestsPerSecond` | `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | [负载生成](#负载生成) |
| `mockserver.loadGenerationMaxStages` | `MOCKSERVER_LOAD_GENERATION_MAX_STAGES` | [负载生成](#负载生成) |
| `mockserver.loadGenerationMaxSteps` | `MOCKSERVER_LOAD_GENERATION_MAX_STEPS` | [负载生成](#负载生成) |
| `mockserver.loadGenerationMaxVirtualUsers` | `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | [负载生成](#负载生成) |
| `mockserver.loadGenerationMetricLabels` | `MOCKSERVER_LOAD_GENERATION_METRIC_LABELS` | [负载生成指标标签](#负载生成指标标签) |
| `mockserver.loadGenerationSuppressEventLog` | `MOCKSERVER_LOAD_GENERATION_SUPPRESS_EVENT_LOG` | [负载生成](#负载生成) |
| `mockserver.loadScenarioInitializationJsonPath` | `MOCKSERVER_LOAD_SCENARIO_INITIALIZATION_JSON_PATH` | [负载生成](#负载生成) |
| `mockserver.localBoundIP` | `MOCKSERVER_LOCAL_BOUND_IP` | [接受套接字连接的本地绑定 IP](#接受套接字连接的本地绑定-ip) |
| `mockserver.logLevel` | `MOCKSERVER_LOG_LEVEL` | [日志级别](#日志级别) |
| `mockserver.logLevelOverrides` | `MOCKSERVER_LOG_LEVEL_OVERRIDES` | [日志级别覆盖（按类别）](#日志级别覆盖按类别) |
| `mockserver.logRawNetworkTraffic` | `MOCKSERVER_LOG_RAW_NETWORK_TRAFFIC` | [记录原始网络流量](#记录原始网络流量) |
| `mockserver.matchBinaryExpectationsWhenProxying` | `MOCKSERVER_MATCH_BINARY_EXPECTATIONS_WHEN_PROXYING` | [代理时匹配二进制期望](#代理时匹配二进制期望) |
| `mockserver.matchersFailFast` | `MOCKSERVER_MATCHERS_FAIL_FAST` | [请求匹配器快速失败](#请求匹配器快速失败) |
| `mockserver.matchExactCase` | `MOCKSERVER_MATCH_EXACT_CASE` | [精确匹配大小写](#精确匹配大小写) |
| `mockserver.matchNamespaceHeader` | `MOCKSERVER_MATCH_NAMESPACE_HEADER` | [把匹配限定在某个命名空间（租户）的请求头](#把匹配限定在某个命名空间租户的请求头) |
| `mockserver.maxChunkSize` | `MOCKSERVER_MAX_CHUNK_SIZE` | [HTTP 请求块的最大大小](#http-请求块的最大大小) |
| `mockserver.maxEventLogSizeInBytes` | `MOCKSERVER_MAX_EVENT_LOG_SIZE_IN_BYTES` | [事件日志的最大字节数](#事件日志的最大字节数) |
| `mockserver.maxExpectations` | `MOCKSERVER_MAX_EXPECTATIONS` | [内存中保存的最大期望数](#内存中保存的最大期望数) |
| `mockserver.maxExpectationsSizeInBytes` | `MOCKSERVER_MAX_EXPECTATIONS_SIZE_IN_BYTES` | [期望的最大字节数](#期望的最大字节数) |
| `mockserver.maxFutureTimeout` | `MOCKSERVER_MAX_FUTURE_TIMEOUT` | [最大 future 超时（毫秒）](#最大-future-超时毫秒) |
| `mockserver.maxFutureTimeoutInMillis` | `MOCKSERVER_MAX_FUTURE_TIMEOUT_IN_MILLIS` | [最大 future 超时（毫秒）](#最大-future-超时毫秒) |
| `mockserver.maxGrpcMessageSize` | `MOCKSERVER_MAX_GRPC_MESSAGE_SIZE` | [gRPC 消息的最大大小](#grpc-消息的最大大小) |
| `mockserver.maxHeaderSize` | `MOCKSERVER_MAX_HEADER_SIZE` | [HTTP 请求头的最大大小](#http-请求头的最大大小) |
| `mockserver.maximumNumberOfRequestToReturnInVerificationFailure` | `MOCKSERVER_MAXIMUM_NUMBER_OF_REQUESTS_TO_RETURN_IN_VERIFICATION_FAILURE` | [验证失败时返回的最大请求数](#验证失败时返回的最大请求数) |
| `mockserver.maxInboundConnections` | `MOCKSERVER_MAX_INBOUND_CONNECTIONS` | [最大打开连接数](#最大打开连接数) |
| `mockserver.maxInitialLineLength` | `MOCKSERVER_MAX_INITIAL_LINE_LENGTH` | [HTTP 请求起始行的最大长度](#http-请求起始行的最大长度) |
| `mockserver.maxLlmConversationBodySize` | `MOCKSERVER_MAX_LLM_CONVERSATION_BODY_SIZE` | [LLM 对话请求体的最大大小](#llm-对话请求体的最大大小) |
| `mockserver.maxLogEntries` | `MOCKSERVER_MAX_LOG_ENTRIES` | [内存中保存的最大日志条目数](#内存中保存的最大日志条目数) |
| `mockserver.maxLoggedBodyBytes` | `MOCKSERVER_MAX_LOGGED_BODY_BYTES` | [每个条目记录的最大请求体字节数](#每个条目记录的最大请求体字节数) |
| `mockserver.maxLoggedMatchFailures` | `MOCKSERVER_MAX_LOGGED_MATCH_FAILURES` | [记录的匹配失败上限](#记录的匹配失败上限) |
| `mockserver.maxOpenAiResponsesSizeInBytes` | `MOCKSERVER_MAX_OPEN_AI_RESPONSES_SIZE_IN_BYTES` | [OpenAI responses 存储的最大大小](#openai-responses-存储的最大大小) |
| `mockserver.maxPendingDelayedResponses` | `MOCKSERVER_MAX_PENDING_DELAYED_RESPONSES` | [最大待处理延迟响应数](#最大待处理延迟响应数) |
| `mockserver.maxQueuedTemplateActions` | `MOCKSERVER_MAX_QUEUED_TEMPLATE_ACTIONS` | [最大排队的模板动作数](#最大排队的模板动作数) |
| `mockserver.maxRequestBodySize` | `MOCKSERVER_MAX_REQUEST_BODY_SIZE` | [入站请求体的最大大小](#入站请求体的最大大小) |
| `mockserver.maxResponseBodySize` | `MOCKSERVER_MAX_RESPONSE_BODY_SIZE` | [上游响应体的最大大小](#上游响应体的最大大小) |
| `mockserver.maxSocketTimeout` | `MOCKSERVER_MAX_SOCKET_TIMEOUT` | [最大套接字超时（毫秒）](#最大套接字超时毫秒) |
| `mockserver.maxSocketTimeoutInMillis` | `MOCKSERVER_MAX_SOCKET_TIMEOUT_IN_MILLIS` | [最大套接字超时（毫秒）](#最大套接字超时毫秒) |
| `mockserver.maxStreamingCaptureBytes` | `MOCKSERVER_MAX_STREAMING_CAPTURE_BYTES` | [流式响应体的最大捕获量](#流式响应体的最大捕获量) |
| `mockserver.maxSubjectAlternativeNames` | `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES` | [动态主体备用名称的最大数量](#动态主体备用名称的最大数量) |
| `mockserver.maxWebSocketExpectations` | `MOCKSERVER_MAX_WEB_SOCKET_EXPECTATIONS` | [对象回调期望的最大 WebSocket 数](#对象回调期望的最大-websocket-数) |
| `mockserver.mcpEnabled` | `MOCKSERVER_MCP_ENABLED` | [启用 MCP 端点](#启用-mcp-端点) |
| `mockserver.memoryUsageCsvDirectory` | `MOCKSERVER_MEMORY_USAGE_CSV_DIRECTORY` | [输出 JVM 内存使用情况的目录](#输出-jvm-内存使用情况的目录) |
| `mockserver.metricsEnabled` | `MOCKSERVER_METRICS_ENABLED` | [启用指标](#启用指标) |
| `mockserver.metricsRequestDurationRouteLabels` | `MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS` | [按方法划分的请求耗时直方图标签](#按方法划分的请求耗时直方图标签) |
| `mockserver.mustacheDisallowedText` | `MOCKSERVER_MUSTACHE_DISALLOWED_TEXT` | [限制 mustache 模板中允许的内容](#限制-mustache-模板中允许的内容) |
| `mockserver.nioEventLoopThreadCount` | `MOCKSERVER_NIO_EVENT_LOOP_THREAD_COUNT` | [事件循环线程数](#事件循环线程数) |
| `mockserver.noProxyHosts` | `MOCKSERVER_NO_PROXY_HOSTS` | [绕过代理的主机](#绕过代理的主机) |
| `mockserver.openAPIContextPathPrefix` | `MOCKSERVER_OPENAPI_CONTEXT_PATH_PREFIX` | [OpenAPI 上下文路径前缀](#openapi-上下文路径前缀) |
| `mockserver.openAPIResponseValidation` | `MOCKSERVER_OPENAPI_RESPONSE_VALIDATION` | [OpenAPI 响应校验](#openapi-响应校验) |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | [OpenTelemetry（指标、GenAI span 和追踪上下文）](#opentelemetry指标genai-span-和追踪上下文) |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | [OpenTelemetry（指标、GenAI span 和追踪上下文）](#opentelemetry指标genai-span-和追踪上下文) |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | [OpenTelemetry（指标、GenAI span 和追踪上下文）](#opentelemetry指标genai-span-和追踪上下文) |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | [OpenTelemetry（指标、GenAI span 和追踪上下文）](#opentelemetry指标genai-span-和追踪上下文) |
| `mockserver.otelMetricsTemporality` | `MOCKSERVER_OTEL_METRICS_TEMPORALITY` | [OpenTelemetry（指标、GenAI span 和追踪上下文）](#opentelemetry指标genai-span-和追踪上下文) |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | [OpenTelemetry（指标、GenAI span 和追踪上下文）](#opentelemetry指标genai-span-和追踪上下文) |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | [OpenTelemetry（指标、GenAI span 和追踪上下文）](#opentelemetry指标genai-span-和追踪上下文) |
| `mockserver.outputMemoryUsageCsv` | `MOCKSERVER_OUTPUT_MEMORY_USAGE_CSV` | [输出 JVM 内存使用情况](#输出-jvm-内存使用情况) |
| `mockserver.perExpectationMetrics` | `MOCKSERVER_PER_EXPECTATION_METRICS` | [按期望的匹配计数器](#按期望的匹配计数器) |
| `mockserver.perExpectationMetricsEnabled` | `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED` | [按期望的匹配计数器](#按期望的匹配计数器) |
| `mockserver.persistedExpectationsPath` | `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH` | [持久化期望的文件路径](#持久化期望的文件路径) |
| `mockserver.persistedRecordedExpectationsPath` | `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH` | [持久化录制期望的文件路径](#持久化录制期望的文件路径) |
| `mockserver.persistedRecordedRequestsPath` | `MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH` | [持久化录制请求的文件路径](#持久化录制请求的文件路径) |
| `mockserver.persistExpectations` | `MOCKSERVER_PERSIST_EXPECTATIONS` | [将期望持久化为 JSON](#将期望持久化为-json) |
| `mockserver.persistRecordedExpectations` | `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS` | [将录制的期望持久化为 JSON](#将录制的期望持久化为-json) |
| `mockserver.persistRecordedRequestsToDisk` | `MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK` | [将录制的请求持久化到磁盘（NDJSON）](#将录制的请求持久化到磁盘ndjson) |
| `mockserver.preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | [连接生命周期故障与抢占模拟](#连接生命周期故障与抢占模拟) |
| `mockserver.preventCertificateDynamicUpdate` | `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE` | [阻止动态入站 X.509 更新](#阻止动态入站-x509-更新) |
| `mockserver.privateKeyPath` | `MOCKSERVER_TLS_PRIVATE_KEY_PATH` | [固定入站私钥](#固定入站私钥) |
| `mockserver.proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | [启动时主动初始化 TLS](#启动时主动初始化-tls) |
| `mockserver.prometheusRemoteWriteBasicAuthPassword` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_PASSWORD` | [Prometheus remote write（推送指标）](#prometheus-remote-write推送指标) |
| `mockserver.prometheusRemoteWriteBasicAuthUsername` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_USERNAME` | [Prometheus remote write（推送指标）](#prometheus-remote-write推送指标) |
| `mockserver.prometheusRemoteWriteBearerToken` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BEARER_TOKEN` | [Prometheus remote write（推送指标）](#prometheus-remote-write推送指标) |
| `mockserver.prometheusRemoteWriteEnabled` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_ENABLED` | [Prometheus remote write（推送指标）](#prometheus-remote-write推送指标) |
| `mockserver.prometheusRemoteWriteHeaders` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_HEADERS` | [Prometheus remote write（推送指标）](#prometheus-remote-write推送指标) |
| `mockserver.prometheusRemoteWriteIntervalSeconds` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_INTERVAL_SECONDS` | [Prometheus remote write（推送指标）](#prometheus-remote-write推送指标) |
| `mockserver.prometheusRemoteWriteProtocolVersion` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_PROTOCOL_VERSION` | [Prometheus remote write（推送指标）](#prometheus-remote-write推送指标) |
| `mockserver.prometheusRemoteWriteUrl` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_URL` | [Prometheus remote write（推送指标）](#prometheus-remote-write推送指标) |
| `mockserver.propertyFile` | `MOCKSERVER_PROPERTY_FILE` | [在属性文件中](#在属性文件中) |
| `mockserver.proxyAuthenticationPassword` | `MOCKSERVER_PROXY_AUTHENTICATION_PASSWORD` | [对 mock-server 的代理认证所需的密码](#对-mock-server-的代理认证所需的密码) |
| `mockserver.proxyAuthenticationRealm` | `MOCKSERVER_PROXY_SERVER_REALM` | [对 mock-server 的代理认证的 Realm](#对-mock-server-的代理认证的-realm) |
| `mockserver.proxyAuthenticationUsername` | `MOCKSERVER_PROXY_AUTHENTICATION_USERNAME` | [对 mock-server 的代理认证所需的用户名](#对-mock-server-的代理认证所需的用户名) |
| `mockserver.proxyPass` | `MOCKSERVER_PROXY_PASS` | [ProxyPass 映射](#proxypass-映射) |
| `mockserver.proxyProtocolTrustedSources` | `MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES` | [PROXY 协议受信任来源](#proxy-协议受信任来源) |
| `mockserver.proxyRemoteHost` | `MOCKSERVER_PROXY_REMOTE_HOST` | [代理远程主机](#代理远程主机) |
| `mockserver.proxyRemotePort` | `MOCKSERVER_PROXY_REMOTE_PORT` | [代理远程端口](#代理远程端口) |
| `mockserver.proxySetup` | `MOCKSERVER_PROXY_SETUP` | [代理设置——生成唯一的安全 CA](#代理设置生成唯一的安全-ca) |
| `mockserver.proxySetupLogging` | `MOCKSERVER_PROXY_SETUP_LOGGING` | [代理设置日志——启动时打印可复制粘贴的块](#代理设置日志启动时打印可复制粘贴的块) |
| `mockserver.rateLimitMaxNamedQuotas` | `MOCKSERVER_RATE_LIMIT_MAX_NAMED_QUOTAS` | [速率限制的最大命名配额数](#速率限制的最大命名配额数) |
| `mockserver.recordClientClosedStreamsComplete` | `MOCKSERVER_RECORD_CLIENT_CLOSED_STREAMS_COMPLETE` | [客户端关闭的流记录为已完成](#客户端关闭的流记录为已完成) |
| `mockserver.recordOpenStreamsOnStop` | `MOCKSERVER_RECORD_OPEN_STREAMS_ON_STOP` | [停止时记录仍打开的流](#停止时记录仍打开的流) |
| `mockserver.recordTruncatedStreamTiming` | `MOCKSERVER_RECORD_TRUNCATED_STREAM_TIMING` | [记录被截断流的时序](#记录被截断流的时序) |
| `mockserver.recordedBodyFilesDirectory` | `MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY` | [录制的请求体文件目录](#录制的请求体文件目录) |
| `mockserver.redactSecretsInLog` | `MOCKSERVER_REDACT_SECRETS_IN_LOG` | [在事件日志和仪表板中遮蔽机密](#在事件日志和仪表板中遮蔽机密) |
| `mockserver.redactSecretsInRecordedExpectations` | `MOCKSERVER_REDACT_SECRETS_IN_RECORDED_EXPECTATIONS` | [在录制的期望中遮蔽机密](#在录制的期望中遮蔽机密) |
| `mockserver.regexMatchingTimeoutMillis` | `MOCKSERVER_REGEX_MATCHING_TIMEOUT_MILLIS` | [正则匹配超时](#正则匹配超时) |
| `mockserver.reportedVersion` | `MOCKSERVER_REPORTED_VERSION` | [报告的版本](#报告的版本) |
| `mockserver.responseWriteStallTimeoutMillis` | `MOCKSERVER_RESPONSE_WRITE_STALL_TIMEOUT_MILLIS` | [响应写入停滞超时](#响应写入停滞超时) |
| `mockserver.ringBufferSize` | `MOCKSERVER_RING_BUFFER_SIZE` | [日志事件环形缓冲区大小](#日志事件环形缓冲区大小) |
| `mockserver.serverPort` | `MOCKSERVER_SERVER_PORT` | [服务器端口](#服务器端口) |
| `mockserver.sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | [SLO 判定](#slo-判定) |
| `mockserver.sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | [SLO 判定](#slo-判定) |
| `mockserver.sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | [SLO 判定](#slo-判定) |
| `mockserver.slowRequestThresholdMillis` | `MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS` | [慢请求阈值](#慢请求阈值) |
| `mockserver.soBacklog` | `MOCKSERVER_SO_BACKLOG` | [TCP 接受队列深度（SO_BACKLOG）](#tcp-接受队列深度so_backlog) |
| `mockserver.socketConnectionTimeout` | `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT` | [最大套接字连接超时（毫秒）](#最大套接字连接超时毫秒) |
| `mockserver.socketConnectionTimeoutInMillis` | `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT_IN_MILLIS` | [最大套接字连接超时（毫秒）](#最大套接字连接超时毫秒) |
| `mockserver.sslCertificateDomainName` | `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME` | [入站 X.509 域名](#入站-x509-域名) |
| `mockserver.sslCertificateLeafValidityInDays` | `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS` | [入站 X.509 证书有效期（天）](#入站-x509-证书有效期天) |
| `mockserver.sslSubjectAlternativeNameDomains` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS` | [入站 X.509 主体备用名称域名](#入站-x509-主体备用名称域名) |
| `mockserver.sslSubjectAlternativeNameIps` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS` | [入站 X.509 主体备用名称 IP](#入站-x509-主体备用名称-ip) |
| `mockserver.startupWarmup` | `MOCKSERVER_STARTUP_WARMUP` | [启动预热](#启动预热) |
| `mockserver.stateBackend` | `MOCKSERVER_STATE_BACKEND` | [状态后端](#状态后端) |
| `mockserver.staticFilesDirectory` | `MOCKSERVER_STATIC_FILES_DIRECTORY` | [静态文件目录](#静态文件目录) |
| `mockserver.stopDrainMillis` | `MOCKSERVER_STOP_DRAIN_MILLIS` | [优雅关闭时的连接排空](#优雅关闭时的连接排空) |
| `mockserver.streamIdleTimeoutSeconds` | `MOCKSERVER_STREAM_IDLE_TIMEOUT_SECONDS` | [流式响应空闲超时](#流式响应空闲超时) |
| `mockserver.streamingResponsesEnabled` | `MOCKSERVER_STREAMING_RESPONSES_ENABLED` | [启用流式响应](#启用流式响应) |
| `mockserver.templateFailureAsServerError` | `MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR` | [模板失败时以 500 应答](#模板失败时以-500-应答) |
| `mockserver.templateFakerSeed` | `MOCKSERVER_TEMPLATE_FAKER_SEED` | [模板 faker 种子](#模板-faker-种子) |
| `mockserver.templateSystemValueAllowList` | `MOCKSERVER_TEMPLATE_SYSTEM_VALUE_ALLOW_LIST` | [模板系统值允许列表](#模板系统值允许列表) |
| `mockserver.templatizeRecordedValues` | `MOCKSERVER_TEMPLATIZE_RECORDED_VALUES` | [将录制的值模板化](#将录制的值模板化) |
| `mockserver.tlsAllowInsecureProtocols` | `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS` | [允许不安全的 TLS 协议](#允许不安全的-tls-协议) |
| `mockserver.tlsMutualAuthenticationAllowBundledCa` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA` | [允许入站 mTLS 信任内置 CA（不安全）](#允许入站-mtls-信任内置-ca不安全) |
| `mockserver.tlsMutualAuthenticationCertificateChain` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | [固定入站 mTLS 客户端认证 X.509 证书链（用于信任客户端 X.509 证书）](#固定入站-mtls-客户端认证-x509-证书链用于信任客户端-x509-证书) |
| `mockserver.tlsMutualAuthenticationRequired` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | [要求入站 mTLS 客户端认证](#要求入站-mtls-客户端认证) |
| `mockserver.tlsProtocols` | `MOCKSERVER_TLS_PROTOCOLS` | [TLS 协议版本](#tls-协议版本) |
| `mockserver.transparentProxyEbpf` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF` | [透明代理 eBPF 原始目的地解析](#透明代理-ebpf-原始目的地解析) |
| `mockserver.transparentProxyEbpfMapPath` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH` | [透明代理 eBPF 映射路径](#透明代理-ebpf-映射路径) |
| `mockserver.transparentProxyEnabled` | `MOCKSERVER_TRANSPARENT_PROXY_ENABLED` | [启用透明代理](#启用透明代理) |
| `mockserver.transparentProxyTproxy` | `MOCKSERVER_TRANSPARENT_PROXY_TPROXY` | [透明代理 TPROXY 模式](#透明代理-tproxy-模式) |
| `mockserver.useNativeTransport` | `MOCKSERVER_USE_NATIVE_TRANSPORT` | [使用原生传输（Epoll）](#使用原生传输epoll) |
| `mockserver.useSemicolonAsQueryParameterSeparator` | `MOCKSERVER_USE_SEMICOLON_AS_QUERY_PARAMETER_SEPARATOR` | [把分号当作查询参数分隔符](#把分号当作查询参数分隔符) |
| `mockserver.validateProxyEnforce` | `MOCKSERVER_VALIDATE_PROXY_ENFORCE` | [校验代理强制执行](#校验代理强制执行) |
| `mockserver.validateProxyOpenAPISpec` | `MOCKSERVER_VALIDATE_PROXY_OPENAPI_SPEC` | [校验代理的 OpenAPI 规范](#校验代理的-openapi-规范) |
| `mockserver.validateRequestsAgainstOpenApiSpec` | `MOCKSERVER_VALIDATE_REQUESTS_AGAINST_OPENAPI_SPEC` | [根据 OpenAPI 规范校验请求](#根据-openapi-规范校验请求) |
| `mockserver.velocityDisallowClassLoading` | `MOCKSERVER_VELOCITY_DISALLOW_CLASS_LOADING` | [禁用 velocity 模板中的类加载](#禁用-velocity-模板中的类加载) |
| `mockserver.velocityDisallowedText` | `MOCKSERVER_VELOCITY_DISALLOWED_TEXT` | [限制 velocity 模板中允许的内容](#限制-velocity-模板中允许的内容) |
| `mockserver.velocityTemplateExecutionTimeout` | `MOCKSERVER_VELOCITY_TEMPLATE_EXECUTION_TIMEOUT` | [Velocity 模板执行超时](#velocity-模板执行超时) |
| `mockserver.wasmEnabled` | `MOCKSERVER_WASM_ENABLED` | [启用 WASM 请求体匹配](#启用-wasm-请求体匹配) |
| `mockserver.wasmExecutionTimeoutMillis` | `MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS` | [WASM 执行超时](#wasm-执行超时) |
| `mockserver.wasmMaxMemoryPages` | `MOCKSERVER_WASM_MAX_MEMORY_PAGES` | [WASM 最大内存页数](#wasm-最大内存页数) |
| `mockserver.watchInitializationJson` | `MOCKSERVER_WATCH_INITIALIZATION_JSON` | [监视期望初始化文件](#监视期望初始化文件) |
| `mockserver.watchInitializationJsonPollPeriodMillis` | `MOCKSERVER_WATCH_INITIALIZATION_JSON_POLL_PERIOD_MILLIS` | [监视期望初始化文件的轮询周期](#监视期望初始化文件的轮询周期) |
| `mockserver.webSocketClientEventLoopThreadCount` | `MOCKSERVER_WEB_SOCKET_CLIENT_EVENT_LOOP_THREAD_COUNT` | [客户端 WebSocket 事件循环线程数](#客户端-websocket-事件循环线程数) |
| `mockserver.webSocketProxyIdleTimeoutSeconds` | `MOCKSERVER_WEB_SOCKET_PROXY_IDLE_TIMEOUT_SECONDS` | [被代理 WebSocket 的空闲超时](#被代理-websocket-的空闲超时) |
| `mockserver.webSocketProxyMaxRecordedFrames` | `MOCKSERVER_WEB_SOCKET_PROXY_MAX_RECORDED_FRAMES` | [每个被代理 WebSocket 记录的最大帧数](#每个被代理-websocket-记录的最大帧数) |
| `mockserver.x509CertificatePath` | `MOCKSERVER_TLS_X509_CERTIFICATE_PATH` | [固定入站 X.509 证书链](#固定入站-x509-证书链) |
| `mockserver.xpathMatchingTimeoutMillis` | `MOCKSERVER_XPATH_MATCHING_TIMEOUT_MILLIS` | [XPath 匹配超时](#xpath-匹配超时) |
