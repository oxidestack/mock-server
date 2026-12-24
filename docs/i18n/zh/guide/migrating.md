# 从 MockServer 迁移

<!-- languages:begin -->
[English](../../../guide/migrating.md) · [Русский](../../ru/guide/migrating.md) · **中文** · [Español](../../es/guide/migrating.md)
<!-- languages:end -->
<!-- translation of docs/guide/migrating.md: d7c54c9f51b0 -->

本页写给目前运行 MockServer、想用本服务器取而代之的团队。对大多数测试套件，迁移只需改一个镜像名：mock-server 的应答与 MockServer 9.4.1 一致，
端口、API、配置和客户端都相同。第一部分说明如何迁移，以及迁移前要检查什么；第二部分列出 MockServer 9 的改动，
从 MockServer 8 或更早版本迁来的项目，无论迁到哪个服务器，都会遇到这些改动。本服务器自己的改动，逐个版本记录在 [升级](upgrading.md) 中。

```mermaid
flowchart TD
    accTitle: 把项目从 MockServer 迁到 mock-server
    A[对项目运行 mock-server migrate] --> B{报告了阻碍项或需要处理的事项？}
    B -->|是| C[逐一处理：JVM 选项、Java 类、启动器]
    B -->|否| D[替换镜像名]
    C --> D
    D --> E{测试是否在自己的 JVM 中启动服务器？}
    E -->|是| F[用 Java 启动器取代 mockserver-netty]
    E -->|否| G[运行测试套件]
    F --> G
    G --> H{是否从 MockServer 8 或更早版本迁来？}
    H -->|是| I[对照 MockServer 9 的改动表检查]
```

## 找出需要改动的地方

`mock-server migrate` 会读取一个项目（Compose 文件、Kubernetes 清单、Helm values、属性文件、Dockerfile），
并逐条报告只有 JVM 才懂的设置，以及本服务器如何处理它。以一个用 `JAVA_TOOL_OPTIONS` 传入属性来运行 MockServer 的 Compose 文件为例：

```yaml
services:
  inventory:
    image: mockserver/mockserver:9.2.0
    ports:
      - "1080:1080"
    environment:
      JAVA_TOOL_OPTIONS: -Dmockserver.logLevel=WARN
```

```sh
mock-server migrate .
```

```text
docker-compose.yml
    3  rewrite  image.reference          mockserver/mockserver:9.2.0: maps to the mock-server image (same port, environment, arguments and /config layout); the reference is rewritten once the image has a published name, until then use the locally built mock-server
    7  rewrite  jvm.options.property     JAVA_TOOL_OPTIONS -Dmockserver.logLevel=WARN -> MOCKSERVER_LOG_LEVEL=WARN
summary: 2 rewrite, 0 warn, 0 action, 0 blocker  (run with --write to apply the rewrites)
```

每条发现是以下之一：`rewrite`（机械改写，由 `--write` 应用，原文件保留为 `<file>.orig`）、`warn`、需要你处理的 `action`，或 `blocker`。
最重要的选项：

| 选项 | 作用 |
| --- | --- |
| `--write` | 就地应用改写；`--no-backup` 不保留 `.orig` 副本 |
| `--out DIR` | 把改写后的文件写到 `DIR` 下，不动输入文件 |
| `--helm-values FILE` | 读取 MockServer Helm chart 的 values 文件 |
| `--env` | 同时检查运行它的进程的环境 |
| `--fail-on SEVERITY` | 只要仍有该级别或更高级别的发现，就以 `1` 退出，用来让 CI 步骤失败（默认 `warn`） |
| `--format json` | 以 JSON 输出报告 |

其余选项见 `mock-server migrate --help`。MockServer 自己的命令行没有 `migrate`。

`migrate` 标出的内容，服务器本身会忽略：JVM 选项（`JAVA_TOOL_OPTIONS`、`JAVA_OPTS`、`-Xmx` 等）、`/libs` 中的 Java 类、日志配置文件。
启动时它会打印一条警告，列出发现的这些项（[配置](configuration.md)）。

## 替换镜像

镜像原样取代 MockServer 的位置：端口 `1080`、`MOCKSERVER_*` 环境变量、命令行参数和 `/config` 目录都相同。

```sh
# 之前
docker run -d -p 1080:1080 mockserver/mockserver:9.2.0
# 之后
docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.4.1
```

在 Testcontainers 中，给模块指定这个镜像，并用 `asCompatibleSubstituteFor("mockserver/mockserver")` 将其声明为替代品
（[Testcontainers](testcontainers.md)）。用 Helm 时，使用本项目的 chart，或在 MockServer 的 chart 中设置本镜像
（[Helm 与 Kubernetes](kubernetes.md)）。客户端库无需改动（[客户端](clients.md)），但 Java 客户端有一条规则：**Java 客户端必须与镜像的主版本号和次版本号一致，或者设置 `reportedVersion`。**
Java 客户端会拒绝报告的主版本号和次版本号与自己不同的服务器，而本镜像与 MockServer 的镜像一样报告 9.4.1。固定了 5.x、9.1、9.2 或 9.3 客户端的测试套件，
要么改用 9.4 客户端，要么在镜像上设置 `MOCKSERVER_REPORTED_VERSION=5.15.0`（即其客户端的版本）
（[`reportedVersion`](configuration.md#报告的版本)）；其他客户端不检查版本（[客户端兼容性](client-compatibility.md)）。

镜像有两点不同：

- **只有一个镜像，没有变体。** HTTP/3 和集群功能在每个镜像里都有；没有 `-http3`、`clustered-` 或 `graaljs` 标签，也没有 Helm 的 `image.variant`。
- **健康检查**是二进制自带的 `healthcheck` 子命令，而不是 MockServer 的 `/mockserver-healthcheck` 脚本。你自己的、调用
  `PUT /mockserver/status` 的探针在两者上都能用（[安装](installation.md)）。

## 自行启动服务器的测试

`ClientAndServer`、JUnit 4 规则、JUnit 5 扩展、Spring 的 `@MockServerTest` 监听器和 Spring Boot starter，
都通过 `mockserver-netty`（即 Java 版 MockServer）在测试的 JVM 内启动服务器。把它排除掉，加入 Java 启动器：
这个制品含有相同的类，但启动的是本服务器的二进制；测试代码保持不变。依赖项、启动器如何找到二进制，
以及少数无法跨进程边界工作的方法，见 [运行服务器](running.md)。请使用普通制品，而不是带阴影的 `-no-dependencies` 制品，后者自带 `mockserver-netty`。

Maven 插件、WAR、`mockserver-node`、Homebrew，以及 Node、Python、Ruby、Go、.NET 和 Rust 客户端的服务器启动器，启动的都是 Java 版 MockServer，在这里没有对应物。
[不启动本服务器的启动器](running.md) 列出了各自的替代方案。

## MockServer 9 改了什么

MockServer 9.0.0 是一次大版本发布，9.1.0、9.2.0 和 9.3.0 又固定了更多启动时的设置。本服务器的行为与 9.3.0 相同，
因此从 MockServer 8 或更早版本迁来的项目，无论用哪个服务器，都会遇到下面的每一项改动。
MockServer [变更日志](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md)中截至 9.3.0 的每一条
`BREAKING` 都在这里，另外还有那些虽非破坏性、却仍会改变未改动配置行为的变化。某一节会注明本服务器在哪里有不同的做法。

它们大多只影响用到所述功能的人。有五项可能影响没有任何特殊配置的普通 HTTP 模拟：

1. 超出 100-999 的 `statusCode` 会被拒绝，且无法关闭；
2. 服务器内部的意外故障，对控制面请求返回 `500`，不再是 `400`；
3. 匹配次数过多的验证会失败，措辞也有变化；
4. 初始化文件中重复的 `id` 保留最后一个条目，不再是第一个；
5. 日志对每个请求最多保留 50 条未匹配条目。

下面的属性与其他属性一样设置：环境变量（`MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR=false`）、命令行或属性文件中的
`-Dmockserver.templateFailureAsServerError=false`，或者对可在服务器运行时更改的属性，用 `PUT /mockserver/configuration`（[配置](configuration.md)）。

### 谁需要动手

| 改动 | 如果你有以下情况，就会受影响 | 怎么做 |
| --- | --- | --- |
| [失败的模板返回 500](#失败的模板返回-500而不是-404) | 你使用响应或转发模板 | 预期在原先看到 `404` 或 `502` 的地方得到 `500`，或设置 `templateFailureAsServerError=false` |
| [50 条未匹配日志条目](#每个请求最多记录-50-条未匹配条目) | 你有超过 50 个期望，并在 `INFO` 级别读取未匹配条目 | 设置 `maxLoggedMatchFailures=-1` |
| [二进制期望在被代理的连接上应答](#二进制期望在被代理的连接上也会应答) | 你代理二进制流量，且同一服务器上有二进制期望 | 设置 `matchBinaryExpectationsWhenProxying=false` 以转发全部流量 |
| [statusCode 必须是 100-999](#超出-100-999-范围的-statuscode-会被拒绝) | 某个期望或文件中的 `statusCode` 为 `0` 或其他超范围的值 | 设置你本意的状态码 |
| [HTTP/3 需要它的端口](#http3-和-dns-没有端口就拒绝启动) | 你设置了 `http3Port` | 若端口被其他进程占用，请释放它；这里无需安装任何东西 |
| [DNS 需要它的端口](#http3-和-dns-没有端口就拒绝启动) | 你设置了 `dnsEnabled=true` 且 `dnsPort` 固定 | 释放该端口，或保持 `dnsPort=0` |
| [内部故障返回 500](#内部故障返回-500而不是-400) | 你的代码把控制面的任何 `400` 都读作“我的输入有误”，或把 Java 客户端的 `IllegalArgumentException` 当作兜底来捕获 | 把 `500` 视为服务器的故障；`400` 仍表示你的请求被拒绝 |
| [控制面 mTLS 只信任其证书链](#控制面-mtls-只信任其配置的证书链) | 你使用 `controlPlaneTLSMutualAuthenticationCAChain`，证书由服务器自己的 CA 签发；或要求控制面 mTLS 但没有证书链，用的是内置 CA | 把服务器的 CA 放进证书链，或给服务器配它自己的 CA |
| [mTLS 从不信任内置 CA](#mtls-从不信任内置的证书颁发机构)（9.1.0） | 你使用 `tlsMutualAuthenticationRequired` 或 `tlsMutualAuthenticationCertificateChain`，而服务器用的是默认 CA | 给服务器配它自己的 CA，或指定签发你的客户端证书的 CA |
| [每个客户端连接一个上游连接](#每个客户端连接对应一个上游连接) | 你代理二进制协议 | 去掉 `forwardBinaryRequestsWithoutWaitingForResponse`；检查你的上游代理是否允许对 443 以外的端口做 `CONNECT` |
| [重复的 id 保留最后一个条目](#重复的-id-保留最后一个条目) | 某个初始化文件重复了 `id` | 去掉重复项，或把你想要的条目放在最后 |
| [次数过多的失败写作 “found”](#匹配次数过多的验证报告-found) | 测试断言 `never()`、`atMost`、`exactly` 或 `between` 失败的文本 | 更新断言 |
| [响应体验证会应用匹配器](#响应体验证会应用其匹配器) | 响应验证使用了正则、JSON path、schema、XPath、表单、multipart、模糊、GraphQL、JSON-RPC、WASM 或 `allOf` 匹配器，或 `matchType`、`not` | 修正匹配器或代码：之前能通过只是因为匹配器被忽略了 |
| [OpenAPI 验证只统计一个操作](#openapi-验证只统计指定的操作) | 你用 `openAPI(...)` 和 `operationId` 做验证 | 同上 |
| [AsyncAPI 的计数放在 `count` 里](#asyncapi-验证把计数放在-count-里) | 你在 `PUT /mockserver/asyncapi/verify` 的顶层发送 `atLeast`、`atMost` 或 `exactly` | 把它们移进 `count` |
| [日志条目每个正文只写一次](#log_entries-每个正文只写一次) | 你从条目的 `message` 或 `arguments` 中读取正文 | 改读 `httpRequest` 或 `httpResponse` |
| [GenAI span 改名](#genai-追踪-span-有了新的操作名) | 追踪、仪表盘或告警匹配 `gen_ai.operation.name == "chat"` | 同时匹配 `generate_content` 和 `text_completion` |
| [Node `llm` 类型声明](#mockserver-clientllm-没有默认导出) | TypeScript 以默认导入方式引入 `mockserver-client/llm` | 改用具名导入 |
| [Node `exports` 映射](#node-包带有-exports-映射) | 你导入了 `mockserver-client` 或 `mockserver-node` 中映射未列出的路径 | 导入包本身或列出的路径 |
| [Node 记录的请求按请求标注类型](#记录的请求按请求类型标注) | TypeScript 把 `retrieveRecordedRequests` 的结果标注为 `HttpResponse[]` | 把每个结果收窄为 `HttpRequest` |
| [Rust 枚举为 non_exhaustive](#每个公开的-rust-枚举都是-non_exhaustive) | Rust 的 `match` 列出了客户端枚举的每个变体 | 增加一个 `_ =>` 分支 |
| [Go 模块路径 `/v9`](#go-模块迁到了-v9) | 你使用 Go 客户端或 Testcontainers 的 Go 模块 | 修改导入路径 |
| [只有受信任的页面](#只有受信任的网页才能调用控制面)（9.1.0） | 另一台主机上的浏览器页面，或位于会改写 `Host` 的代理之后的仪表盘，调用该 API；或你为此设置了 `corsAllowOrigin` | 设置 `controlPlaneCorsAllowOrigin` |
| [启动时固定的安全设置](#启动时固定的设置)（9.2.0） | 你在服务器运行时更改 `forwardProxyBlockPrivateNetworks`、文件路径、控制面的认证、授权或审计、`dashboardAnalyticsEndpoint`、`noProxyHosts` 或集群 fan-in 设置 | 在启动前设置它们 |
| [新的 LLM 端点会丢弃密钥](#新的-llm-端点会丢弃密钥)（9.2.0） | 你在运行时更改 `llmBaseUrl` 或 `llmProvider`，并依赖之前的密钥 | 在同一个请求里发送 `llmApiKey` |
| [Kafka SASL 在启动时设置](#kafka-sasl-登录和-broker-在启动时固定)（9.2.0） | 你发送 `kafkaSecurity.saslJaasConfig`，或指向其他 broker 的 SASL 请求 | 在启动时设置 `asyncKafkaSaslJaasConfig` 和 `asyncKafkaBootstrapServers` |
| [Kafka 和 MQTT 的 TLS 存储在启动时设置](#kafka-和-mqtt-的-tls-存储在启动时固定)（9.3.0） | 你发送 `kafkaSecurity.ssl*` 或 `mqttSecurity.sslProperties`，或在设置了 MQTT 存储时更改 `asyncMqttBrokerUrl` | 在启动时设置 `asyncKafkaSsl*` 和 `asyncMqttSsl*` 属性 |
| [模板类设置在启动时固定](#模板类设置在启动时固定)（9.3.0） | 你在服务器运行时更改 `velocityDisallowClassLoading`、`javascriptAllowedClasses` 或 `javascriptDisallowedClasses` | 在服务器启动前设置它们 |
| [通过 retrieve 录制需要 `MUTATE`](#通过-retrieve-录制需要-mutate-角色)（9.2.0） | 启用 `controlPlaneAuthorizationEnabled` 时，只读主体发送 `forwardUnmatchedTo` | 授予它 `MUTATE` |
| [WAR 强制执行 mTLS](#war-强制执行双向-tls)（9.2.0） | 你部署 `mockserver-war` 或 `mockserver-proxy-war` | 本服务器不适用，它不是 WAR |

## 默认值的变化与更严格的检查

### 失败的模板返回 500，而不是 404

`templateFailureAsServerError` 默认为 `true`。模板抛出异常、无法解析、超时，或渲染出的结果不是有效的响应或请求时，
会返回 `500`，带头 `x-mockserver-template-error: true`，错误信息作为正文。MockServer 8 返回 `404`，转发模板则返回 `502`。两种情况下错误都会被记录。

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{"httpRequest": {"path": "/inventory/broken"}, "httpResponseTemplate": {"templateType": "VELOCITY", "template": "#if("}}'
-->

```bash status=500
curl -i "http://localhost:1080/inventory/broken"
```

`templateFailureAsServerError=false` 可恢复旧的应答（[配置](configuration.md)）。

### 每个请求最多记录 50 条未匹配条目

在 `INFO` 级别，一个请求与超过 50 个期望比较时，只记录前 50 条 “request didn't match expectation” 条目，
最接近匹配的那条会说明漏掉了多少条。每个期望仍然都会被比较：由哪个期望应答、最接近的匹配、`404` 中的提示和 explain 输出都不变。
只是 `retrieveLogMessages`、`LOG_ENTRIES` 和仪表盘日志显示的内容变短了。`maxLoggedMatchFailures=-1` 会记录每一次比较。

### 二进制期望在被代理的连接上也会应答

在服务器代理的连接上（端口转发、PROXY protocol 头、透明代理），MockServer 8 从不查看二进制期望。
`matchBinaryExpectationsWhenProxying` 默认为 `true` 后，字节与某个二进制期望匹配的消息由它应答，不再转发；其他消息照旧转发。
要转发全部消息，把它设为 `false`，可在启动时设置，也可在服务器运行时设置：

```bash
curl -i -X PUT "http://localhost:1080/mockserver/configuration" -d '{
  "matchBinaryExpectationsWhenProxying": false
}'
```

在测试的 JVM 中，`ConfigurationProperties.matchBinaryExpectationsWhenProxying(false)` 设置系统属性，
Java 启动器会把它与 JVM 的其他 `mockserver.*` 属性一起传给服务器。

### 超出 100-999 范围的 statusCode 会被拒绝

MockServer 8 的仪表盘会把空白的状态码变成 `0` 并注册它，服务器随后应答 `HTTP/1.1 0`，HTTP 客户端会拒绝这样的响应。
现在，`statusCode` 超出 100-999 的期望会被以 `400` 拒绝，并指出该字段；任何三位数的状态码，哪怕是 `999`，都能接受：

```bash status=400
curl -i -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "statusCode": 0 }
}'
```

对文件则宽松一些。`initializationJsonPath` 文件中，或从云 blob 存储恢复的持久化期望中，无效的期望会被跳过，并记录一条 WARN，写明其位置、id 和路径，
文件的其余部分照常加载；MockServer 8 会跳过整个文件。若 `failOnInitializationError=true`，被跳过的条目仍会使启动失败。
含有这类条目的 `persistedExpectationsPath` 文件，会在服务器首次覆写它之前，被复制为 `<file>.invalid-entries-<timestamp>.bak`。
请在你的文件中搜索 `"statusCode" : 0` 及其他超范围的值。

### HTTP/3 和 DNS 没有端口就拒绝启动

**HTTP/3。** 设置了 `http3Port` 时，若服务器无法绑定该 UDP 端口，就拒绝启动；MockServer 8 只记录一条警告，并只提供 HTTP/1.1 和 HTTP/2。
MockServer 9 还把 QUIC 库移到一个需主动选用的 jar 中，并在一段时间内提供需主动选用的镜像（`-http3` 标签，Helm 的 `image.variant=http3`）；
自修复 [#2869](https://github.com/mock-server/mockserver-monorepo/issues/2869) 的版本起，其标准镜像就提供 HTTP/3，这些标签只是别名。
本服务器没有什么需要主动选用的：只要设置了 `http3Port`，镜像和二进制就提供 HTTP/3（[安装](installation.md)）。没有 `http3Port` 时，一切照旧。

**DNS。** 设置 `dnsEnabled=true` 时，若服务器无法启动其 DNS 监听器，就拒绝启动，而 MockServer 8 会在没有 DNS 的情况下继续运行。
`dnsPort` 保持默认值 `0` 时，由操作系统挑选空闲端口，这种情况很少发生。多个服务器共用同一个固定的 `dnsPort` 时则会发生，
例如并行的测试 fork 读取同一个属性文件：MockServer 8 让第一个提供 DNS，其余的悄悄不提供；现在除第一个之外，每个都会失败，报：

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=1053) but UDP port 1053 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false
```

释放该端口、换一个端口、改回 `dnsPort=0`，或设置 `dnsEnabled=false`。

### 内部故障返回 500，而不是 400

服务器处理控制面请求时发生内部故障，过去返回 `400 Bad Request` 并附上异常信息，读起来像是你的请求有误。
现在返回 `500 Internal Server Error`，正文为 `unexpected error processing request, see the MockServer log for correlation id: <id>`，
日志中以该 id 记录了详细信息。服务器无法接受的请求（无法读取的 JSON、校验失败的匹配器、无效的参数、不支持的操作）仍返回 `400` 并说明问题所在。

各客户端的报告方式：

| 客户端 | `500` |
| --- | --- |
| Java | `ClientException`。`retrieveLogsByCorrelationId` 和 `retrieveActiveExpectations(requestDefinition, format)` 现在对 400 及以上的每个状态都会抛出异常，而不再返回错误正文：`400` 抛 `IllegalArgumentException`，`401` 抛 `AuthenticationException`，其余抛 `ClientException`（[匹配排障](troubleshooting-matching.md)） |
| PHP | `MockServerException`，原先是 `InvalidRequestException` |
| Rust | `Error::UnexpectedStatus`，原先是 `Error::InvalidRequest` |
| Node、Python、Ruby、Go、.NET | 与之前相同 |

### 控制面 mTLS 只信任其配置的证书链

启用控制面 mTLS 并设置了 `controlPlaneTLSMutualAuthenticationCAChain` 时，双方过去除了证书链，还会信任服务器自己的 CA
（`certificateAuthorityCertificate`，默认是内置的那个，其私钥是公开的）。现在只信任证书链：

- **服务器**只接受证书链所签发的客户端证书。如果你的证书由服务器自己的 CA 签发，请把它加入证书链；如果该 CA 是内置的，
  请用你自己的 CA 签发客户端证书。要求控制面 mTLS 却没有证书链、会回退到内置 CA 的服务器将拒绝启动：请设置证书链，
  或用 `certificateAuthorityCertificate` 和 `certificateAuthorityPrivateKey` 给服务器配它自己的 CA。
- **Java 客户端**（`MockServerClient`、JUnit 规则和扩展、Spring 监听器）校验服务器证书时只信任该证书链。
  如果该证书由服务器的默认 CA 签发，请把这个 CA 加入客户端的证书链，否则握手会失败。在服务器读取同一证书链的地方
  （JUnit 规则和扩展、Spring 监听器、`ClientAndServer`），服务器会拒绝包含内置 CA 的证书链：请改给它配它自己的 CA，并把那个 CA 放进证书链。

没有控制面 mTLS 时，一切照旧（[控制面认证](control-plane-auth.md)、[HTTPS 与 TLS](tls.md)）。

### mTLS 从不信任内置的证书颁发机构

启用 mTLS（`tlsMutualAuthenticationRequired=true`，或设置了 `tlsMutualAuthenticationCertificateChain`）时，
服务器过去会接受其自己的 CA 所签发的客户端证书。默认情况下那是内置的 CA，其私钥是公开的，因此任何人都能造出服务器接受的证书。
现在，客户端证书绝不再信任它：

| 配置 | 现在 |
| --- | --- |
| 启用 mTLS，无证书链，默认 CA | 服务器拒绝启动；`PUT /mockserver/configuration` 返回 `400` 并指出修复方法 |
| 证书链中包含内置 CA | 同上 |
| 证书链中不含它，默认 CA | 服务器启动，只信任该证书链，因此默认 CA 所签发的证书（例如 `MockServerClient` 默认出示的那个）会被拒绝 |

有三种修复方式：给服务器配它自己的 CA（`certificateAuthorityCertificate`、`certificateAuthorityPrivateKey`）并用它签发客户端证书；
设置 `dynamicallyCreateCertificateAuthorityCertificate=true`，让服务器自己生成；或者把 `tlsMutualAuthenticationCertificateChain`
设为签发你的客户端证书的 CA。仅用于一次性的本地测试时，`tlsMutualAuthenticationAllowBundledCa=true`（只能在启动时设置）可恢复旧的信任，
每当内置 CA 变得受信任时，服务器都会记录一条警告：启动时、配置变更时，以及每次重建 TLS 上下文时（[HTTPS 与 TLS](tls.md)）。

## 二进制代理

### 每个客户端连接对应一个上游连接

代理二进制（非 HTTP）协议时，过去每条消息都会打开一个新的上游连接。现在，一个客户端连接在其整个生命周期内对应一个上游连接：
客户端发送的一切都写入它，上游回送的一切都随到随转发，客户端连接关闭时上游连接也随之关闭。上游始终不应答的客户端，不再在 `maxFutureTimeout` 之后被切断。

经由上游代理时，该连接是一条隧道：通过 `forwardSocksProxy` 的 SOCKS5，或通过 `forwardHttpsProxy` 或 `forwardHttpProxy` 的 `CONNECT`，
若设置了 `forwardProxyAuthenticationUsername` 和 `forwardProxyAuthenticationPassword`，则一并使用。MockServer 8 把原始字节当作目标，直接发给 `forwardHttpProxy`。
许多代理会拒绝对 443 以外端口的 `CONNECT`；请把这类目标列入 `noProxyHosts`。被拒绝的 `CONNECT` 会关闭客户端连接，并记录一条警告，写明代理、设置和状态。

中途切换到 TLS 的客户端，例如使用 `sslmode=require` 的 PostgreSQL，其上游连接会在同一连接上升级，因此这类数据库可以端到端代理。
SCRAM 通道绑定需要客户端设置 `channelBinding=disable`，或给服务器配上数据库自己的证书。

`forwardBinaryRequestsWithoutWaitingForResponse` 已被移除，也没有任何办法恢复逐条消息转发。仍然设置的值会被忽略，并在启动时记录一条警告：

```text
MockServer configuration environment variable [MOCKSERVER_FORWARD_BINARY_REQUESTS_WITHOUT_WAITING_FOR_RESPONSE] was removed in 9.0.0 and is ignored: a proxied binary connection is always relayed
```

在 Java 代码中，请移除对 `ConfigurationProperties` 和 `Configuration` 的 `forwardBinaryRequestsWithoutWaitingForResponse` 方法的调用、
对 `NettyHttpClient.sendRequest(BinaryMessage, ...)` 两个重载的调用，以及对 `MockServerBinaryClientCodec` 及其编码器和解码器的引用。
另见 [二进制期望在被代理的连接上也会应答](#二进制期望在被代理的连接上也会应答)。

## 初始化文件

### 重复的 id 保留最后一个条目

加载 `initializationJsonPath` 文件时，无论是启动时还是 `--watch` 重新加载，过去对每个重复的 `id` 都保留第一个期望，忽略后面的，
而 `PUT /mockserver/expectation` 逐条 upsert，始终保留最后一个。现在加载文件也保留最后一个，并放在第一个的位置上，就像原地更新一样；
稍后加载的文件仍会替换较早文件中 id 相同的期望。

`mock-server lint`，以及文件加载时记录的 WARN，会把每个被替换的条目报告为 `DUPLICATE_ID`，并说明是同一文件中靠后的条目，还是后加载的文件替换了它：

```text
expectations.json [0] any method /dup
  WARNING DUPLICATE_ID: is replaced by a later entry in the same file with the same id (any method /dup); loading a file keeps only the last entry for each id
  see expectations.json [1] any method /dup
checked 1 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

依赖第一个条目被使用的文件，需要把 id 改成唯一的，或把该条目移到最后。同一批文件中的无效条目会被跳过，而不是致命错误
（[超出 100-999 范围的 statusCode 会被拒绝](#超出-100-999-范围的-statuscode-会被拒绝)）。

## 验证与日志

### 匹配次数过多的验证报告 "found"

验证的上限被超出时（`never()`、`exactly(n)`、`atMost(n)`、`between(m, n)`、`verifyZeroInteractions()`），失败信息如下：

```text
Request found 1 time but should have been found at most 0 times, expected:<...> but was:<...>
```

MockServer 8 在这种情况下，与匹配次数过少时一样，信息以 `Request not found` 开头。响应验证同样读作 `Response found ...`。
匹配次数过少的失败仍以 `Request not found` 或 `Response not found` 开头。

<!-- example-setup
curl -s "http://localhost:1080/inventory/over-count"
-->

```bash status=406
curl -i -X PUT "http://localhost:1080/mockserver/verify" -d '{
  "httpRequest": { "path": "/inventory/over-count" },
  "times": { "atMost": 0 }
}'
```

请更新对确切文本的断言，或改为断言 “found” 和次数。

### 响应体验证会应用其匹配器

按正文做的响应验证（`PUT /mockserver/verify` 中的 `httpResponse`、`verifySequence` 中的 `httpResponses`，或 `verify(..., response()..., ...)`），
若使用正则、JSON path、JSON schema、XPath、XML schema、表单、multipart、模糊、GraphQL、JSON-RPC、WASM 或 `allOf` 匹配器，
或带有 `matchType` 或 `not`，现在会应用该匹配器。MockServer 8 忽略它，只要任何一条记录的响应具有 JSON 对象正文就通过。
开始失败的验证，过去是碰巧通过：请修正匹配器或代码。在 Java 中，这些匹配器放在 `response().withBodyMatching(...)` 里。

### OpenAPI 验证只统计指定的操作

带 `specUrlOrPayload` 和 `operationId` 的 `verify` 过去会忽略规范，统计每个记录的请求，因此可能在不该通过时通过。
现在它只统计该操作的请求。`verifySequence` 不受影响。

### AsyncAPI 验证把计数放在 count 里

`PUT /mockserver/asyncapi/verify`（Java 客户端的 `verifyAsyncMessage`）对顶层的 `atLeast`、`atMost` 或 `exactly`，
或任何它不认识的字段，返回 `400`，而过去它只检查至少有一条消息：

```bash status=400
curl -i -X PUT "http://localhost:1080/mockserver/asyncapi/verify" -d '{ "channel": "orders", "atMost": 0 }'
```

请把计数放进 `count`：

```json
{ "channel": "orders", "count": { "atMost": 0 } }
```

### LOG_ENTRIES 每个正文只写一次

用 `format=LOG_ENTRIES` 检索的条目，过去把请求写了三遍：在 `httpRequest` 中、在 `arguments` 中，以及在渲染后的 `message` 中。
现在完整的请求和响应只出现在 `httpRequest`（或 `httpRequests`）和 `httpResponse` 中。`arguments` 和 `message` 指向同一个请求或响应的地方，
显示的是它的方法和路径（`"POST /orders"`）或状态（`"201"`），与 `compactLogFormat` 在控制台上的写法相同；
属于另一个请求的参数，例如用来比较的那个请求，仍然完整写出。MCP 工具 `retrieve_logs` 和 `raw_retrieve` 也是如此。请从 `httpRequest` 和 `httpResponse` 读取正文。

### GenAI 追踪 span 有了新的操作名

遵循 OpenTelemetry GenAI 约定，不是聊天补全的 span 不再一律命名为 `chat`：
Gemini 调用是 `generate_content`；旧式、fill-in-the-middle 和 Ollama `/api/generate` 的补全，以及转发到提示词字符串模型的 Bedrock `InvokeModel` 调用，是 `text_completion`。
嵌入和重排序的 span 是 `embeddings <model>` 和 `rerank <model>`。token 与成本指标按提供方和模型打标签，不变。
按 `gen_ai.operation.name == "chat"` 或 `chat` 前缀选取，或按名称挑选嵌入和重排序 span 的查询、仪表盘或告警，需要改用新名称（[可观测性](observability.md)）。

## 客户端

**Java。** 除了上面已经写到的 [控制面 mTLS 证书链](#控制面-mtls-只信任其配置的证书链)、
[被移除的二进制转发 API](#每个客户端连接对应一个上游连接)、
[内部故障的 `500`](#内部故障返回-500而不是-400)、
[AsyncAPI 计数](#asyncapi-验证把计数放在-count-里) 和
[次数过多的措辞](#匹配次数过多的验证报告-found) 之外：`NottableString.withStyle`、`withSchemaType` 和 `Parameter.withStyle`
返回新实例，而不是修改 `this`，因此请使用返回值。

### mockserver-client/llm 没有默认导出

Node 客户端的深层导入 `mockserver-client/llm` 的类型声明，描述的是由具名导出组成的普通对象，JavaScript 一直如此。
从 `mockserver-client` 本身导入的一切，类型检查与之前一样。

- 没有 `esModuleInterop` 或 `allowSyntheticDefaultImports` 时，默认导入不再能编译：请使用
  `import llm = require('mockserver-client/llm')`、`import * as llm from 'mockserver-client/llm'`、
  `import { llm } from 'mockserver-client'`，或开启 `esModuleInterop`。
- 读取模块的 `.default` 是编译错误：去掉它。
- 具名导入、`import * as`，以及经类型检查的 JavaScript 中的 `require` 都可用。
- 你自己的、与被导入的构建器类型同名的值（`Provider`、`Role`，或十个构建器之一）会报错 `TS2440`，而不是悄悄遮蔽它：请使用导入的值，
  或重命名导入（`import { Provider as ProviderName }`）。
- 对 `mockserver-client/llm` 的扩充仍能编译，但作用范围变小了：添加到某个构建器接口或 `Llm` 上的成员，
  在该路径导出的工厂、构建器或对象上不可见。请扩充 `mockserver-client`，或新的 `mockserver-client/llmTypes`，构建器类型现在位于那里；
  `TurnBuilder` 与其他构建器构造函数声明在一起。

### Node 包带有 exports 映射

`mockserver-client` 和 `mockserver-node` 声明了 `exports` 映射，因此 require 它未列出的路径（`.d.ts` 文件、`test/` 下的任何内容、启动器的 `tasks/mockServer.js`）
会以 `ERR_PACKAGE_PATH_NOT_EXPORTED` 失败。作为回报，ES 模块可以不带 `.js` 导入深层路径，如 `mockserver-client/llm`，这在过去会以 `ERR_MODULE_NOT_FOUND` 失败。

客户端的映射列出了包本身和每个模块，带 `.js` 与不带 `.js` 的形式都有：`index`、`llm`、`setupMockServer`、`mockServerClient`、`mcpMockBuilder`、
`a2aMockBuilder`、`sendRequest`、`webSocketClient`，以及仅含类型的 `llmTypes` 和 `mockServer`。启动器的映射列出 `index`、`downloadJar` 和 `downloadBinary`。
两者都列出了 `package.json`：需要按磁盘位置取文件时，请解析 `<package>/package.json`。

### 记录的请求按请求类型标注

`retrieveRecordedRequests` 和 `retrieveRecordedRequestsById` 过去的类型是 `Promise<HttpResponse[]>`，尽管它们返回的是请求，所以读取 `path` 需要强制转换。
现在是 `Promise<RequestDefinition[]>`，因为 DNS 或二进制过滤器返回的是 DNS 查询或二进制消息。声明了 `HttpResponse[]`，
或直接读取 `.headers`、`.body` 或 `.cookies` 的代码，需要先收窄每个结果：

```typescript
if ('path' in request) {
  console.log(request.headers);
}
```

### 每个公开的 Rust 枚举都是 non_exhaustive

列出 Rust crate 中某个公开枚举每个变体的 `match`，不再能编译；请加一个通配分支：

```rust
match metric {
    LoadThresholdMetric::CheckFailureRate => ...,
    _ => ...,
}
```

`LoadThresholdMetric` 新增了 `CheckFailureRate`，即服务器为 `CHECK_FAILURE_RATE` 阈值发送的值。服务器发送的枚举
（`ResponseMode`、`BinaryUpstream`、`CrossProtocolTrigger` 以及 `Load*` 枚举）新增了 `Unknown`：较新的服务器发来的值读作 `Unknown`，
而不是让整个响应失败。`Unknown` 不能再发回去；序列化它，或发送含有它的期望或负载场景，都会报错，且不会有任何内容到达服务器。
`upsert_raw` 会原样回传服务器的 JSON。

用结构体字面量，而不是构造函数和构建器来创建 `Delay` 或 `HttpTemplate` 的代码，需要补上新增的字段：
`Delay` 上的 `distribution`、`template` 和 `template_type`；`HttpTemplate` 上的 `delay`、`primary`、`response_override` 和 `response_modifier`。

### Go 模块迁到了 /v9

遵循 Go 对主版本的规则，自 9.0.0 起，Go 客户端的模块路径和 Testcontainers Go 模块的路径都以 `/v9` 结尾。请修改导入并获取新的主版本：

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9
```

### Python 的 forward 覆盖

在 `HttpOverrideForwardedRequest` 上，`http_request` 和 `http_response` 是 `request_override` 和 `response_override` 的已弃用别名；
过去它们会抛出 `TypeError`。请使用新名称。

## 浏览器中的控制面，以及启动时固定的设置

MockServer 9.1.0 和 9.2.0 堵上了若干途径，通过这些途径，网页或任何被允许修改配置的人，可以削弱一个正在运行的服务器。

### 只有受信任的网页才能调用控制面

从 MockServer 7.0.0 到 9.0.0，控制面（每个 `/mockserver/...` 路径）、仪表盘的实时日志和回调 WebSocket 会应答任何网页，
所以你浏览器中打开的任何网站，都能读取你机器上服务器记录的流量，或修改它。现在由 `controlPlaneCorsAllowOrigin` 决定它们应答哪些页面。
保持为空（默认值）时，它们应答：

- 位于 `localhost`、`127.0.0.1` 或 `[::1]` 上的页面，任何端口，HTTP 或 HTTPS；
- 服务器自己提供的页面，例如仪表盘，在相同的主机和端口上，前提是你通过 `localhost`、IP 地址、单个词的名称（如 Compose 服务名 `inventory`）、
  以 `.svc` 或 `.svc.cluster.local` 结尾的 Kubernetes 服务名，或以 `.internal` 结尾的名称（`host.docker.internal`、EC2 实例的内部名称）访问服务器。

```mermaid
flowchart TD
    accTitle: 哪些网页可以调用控制面
    R[带有 Origin 头的浏览器请求] --> L{Origin 在 localhost、127.0.0.1 或 ::1 上？}
    L -->|是| OK[予以应答]
    L -->|否| S{由服务器自己在安全名称下提供？}
    S -->|是| OK
    S -->|否| A{列在 controlPlaneCorsAllowOrigin 中，或其名称以 controlPlaneTrustedHostSuffixes 结尾？}
    A -->|是| OK
    A -->|否| F[403 Forbidden]
```

这些名称受到限制，是为了防止 DNS 重绑定：恶意网站把自己的域名指向服务器，使其页面看起来像是服务器提供的页面。
位于 `http://evil.example.com:1080`、携带 `Host: evil.example.com:1080` 的页面会被拒绝。服务器在任何其他名称下提供的页面，
例如 `https://mocks.example.com`，只有当其 origin 列在 `controlPlaneCorsAllowOrigin` 中，或其名称以 `controlPlaneTrustedHostSuffixes` 中列出的后缀结尾
（`corp.example`，适用于有自己域名的集群）时才受信任，即使 `controlPlaneCorsAllowOrigin` 列出了其他 origin 也是如此。
只列出公共 DNS 无法解析的名称，或开启控制面认证；能够控制你的域名解析的人（恶意的 Wi-Fi 网络、网络中的欺骗主机、集群的 DNS）
仍然可以重绑定除 IP 地址和 `localhost` 之外的任何名称。

任何其他页面，无论使用什么方法，都会在请求被处理、或任何期望能够应答之前，以 `403` 拒绝；来自沙盒框架或本地文件的 `Origin: null` 也是如此。
这涵盖每个 `/mockserver/...` 路径、API 在该处提供相应方法的旧式路径（如 `/reset` 或 `/expectation`）、存活检测路径，以及仪表盘和回调 WebSocket。
它的预检请求得不到 CORS 头。非浏览器客户端，`curl` 和各客户端库，不发送 `Origin`，不受影响：

```bash status=403
curl -i -X PUT "http://localhost:1080/mockserver/status" -H 'Origin: http://evil.example.com'
```

`controlPlaneCorsAllowOrigin` 和 `controlPlaneTrustedHostSuffixes` 只在启动时读取；`PUT /mockserver/configuration` 会忽略它们并给出警告。
设置一个 origin，或用逗号分隔的列表：

```sh
-Dmockserver.controlPlaneCorsAllowOrigin=https://app.example.com
# 或者在 Docker 中
-e MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN=https://app.example.com
```

以下人员需要它：位于另一台主机上的页面调用该 API 的人（位于 `https://app.example.com` 的前端、由 CI 主机提供的浏览器测试）；
在另一台主机上、经由改写 `Host` 的代理或 ingress、或在不是 `.svc`、`.svc.cluster.local` 或 `.internal` 的带点名称下打开仪表盘的人；
为了让某个页面能调用 API 而设置了 `corsAllowOrigin` 的人；以及在改写 `Host` 的代理之后运行早于 9.1.0 的 Java 客户端的人，
因为这些客户端在回调和断点 WebSocket 上发送的 `Origin`，是根据它们所连接的地址构造的（请升级客户端，或列出该地址，例如 `http://mocks-proxy:1080`）。

`corsAllowOrigin` 不再适用于控制面。它和 `enableCORSForAllResponses` 仍适用于模拟和代理的响应，但有以下不同：

- 对控制面所提供请求的预检（`/reset` 或 `/graphql` 这类旧式路径，只有使用 API 在该处提供的方法，大多数是 `PUT`，才算数）
  按 `controlPlaneCorsAllowOrigin` 应答，而不是由 `OPTIONS` 期望或 `corsAllowOrigin` 应答；
- `respondBeforeBody` 期望不再应答控制面所提供的请求；
- 来自 `controlPlaneCorsAllowOrigin` 不允许的页面的浏览器请求，即使有模拟本可应答，也会得到 `403`，包括：
  对 `/loadScenario/start` 或 `/loadScenario/stop` 的 `GET` 或 `DELETE`；`PUT /pact`；对 `/loadScenario/<name>/` 下更深路径的 `GET` 或 `DELETE`
  （`GET /loadScenario/<name>/report` 除外）；对 `/chaosExperiment/profiles/<name>/` 下的 `GET`、`PUT` 或 `DELETE`；
  对 `/chaosExperiment/apply/<name>/` 下的 `POST`；以及对不是路由的 `/mockserver` 或 `/_mockserver_` 路径的任何方法；
- 对旧式路径上另一种方法的未匹配预检，例如对被模拟的 GraphQL API 发 `POST /graphql`，在 `Access-Control-Allow-Methods` 中只允许所请求的方法；
- 被模拟路径的预检不再带有多余的 `deprecated` 头。

同一版本还让回调 WebSocket 在开启控制面认证时要求认证，仪表盘早已如此。9.1.0 起的 Java、Node、Python、Go、Rust 和 .NET 客户端会在其上发送它们的 bearer token，
使用 mTLS 时还会发送客户端证书，因此请将它们与服务器一同升级。浏览器无法发送 token，所以开启 JWT 或 OIDC 认证时，
Node 客户端的浏览器构建和仪表盘需要为回调和断点使用 mTLS。第二个连接注册已在使用的客户端 id 时，若来自同一个已认证的调用方，会立即接管；
若来自其他人，则只有在旧连接已有 2 秒不应答 ping 时才会接管；旧连接仍在应答时，新来者会得到 `403`（另一个调用方）或 `409`（[CORS](cors.md)）。

### 启动时固定的设置

在 MockServer 9.1.0 之前，`PUT /mockserver/configuration`（或客户端的 `updateConfiguration`）可以在运行中的服务器上更改这些设置，
因此任何被允许修改配置的人都能削弱它。在 9.2.0 中，它们只在启动时读取。设置了不同值的 `PUT` 仍会得到应答，但该值被忽略，
并记录一条警告（绝不显示密钥），`GET /mockserver/configuration` 报告生效的值；发送的值与已生效的值相同的 `PUT`，
例如回传整个配置的那种，不会记录任何内容。请在服务器启动前，以环境变量或 `-Dmockserver.` 属性设置它们：

| 设置 | 运行时更改可能造成的后果 |
| --- | --- |
| `forwardProxyBlockPrivateNetworks`（与 `forwardProxyAllowedHosts` 和 `forwardProxyDeniedHosts` 一样，已是如此） | 关闭阻止转发、代理、重放和 webhook 访问回环、私有和云元数据地址的屏障 |
| `auditLogFile`、`persistedExpectationsPath`、`persistedRecordedExpectationsPath`、`persistedRecordedRequestsPath`、`memoryUsageCsvDirectory`、`directoryToSaveDynamicSSLCertificate`，以及 `grpcProtocPath`（它所运行的 `protoc`） | 把审计日志，或生成的证书及其私钥送到别处；让 `format=recording` 的导入指向另一个文件。其中大多数本来就在启动时读取，所以对它们而言只是报告的值会变 |
| 控制面 mTLS（`controlPlaneTLSMutualAuthenticationRequired`、`controlPlaneTLSMutualAuthenticationCAChain`）、JWT（`controlPlaneJWTAuthenticationRequired`、`…JWKSource`、`…ExpectedAudience`、`…MatchingClaims`、`…RequiredClaims`）、OIDC（`controlPlaneOidcAuthenticationRequired`、`controlPlaneOidcIssuer`、`…JwksUri`、`…Audience`、`…RequiredScopes`、`…ScopeClaim`）、`controlPlaneAuthorizationEnabled`、`controlPlaneScopeMapping`、`controlPlaneAuditEnabled`、`dashboardAnalyticsEndpoint`（与 `controlPlaneBasicAuthentication*` 一样，已是如此） | 关闭认证、信任另一把密钥或身份提供方、授予角色、在做更改之前停止审计，或把每位仪表盘查看者的事件送到别处。仪表盘的审计追踪视图显示审计是否开启，而不是用来开关它；`controlPlaneAuditReads` 和 `controlPlaneAuditMaxEntries` 仍可在运行时更改 |
| `noProxyHosts` | 让转发的流量绕过你依赖其做日志或数据泄露检查的上游代理 |
| `clusterVerifyFanInPeers`、`clusterFanInPeerAuthToken` | 把自己的主机加入 fan-in 对等节点，并收集可写入每个节点的 token |

例如：

```sh
-e MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS=true
-e MOCKSERVER_AUDIT_LOG_FILE=/var/log/mock-server/audit.ndjson
-e MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED=true
-e MOCKSERVER_NO_PROXY_HOSTS="*.internal.corp,localhost"
-e MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS=http://mocks-1:1080,http://mocks-2:1080
```

### 新的 LLM 端点会丢弃密钥

`llmBaseUrl` 仍可在运行时更改，但在 9.1.0 之前，先前设置的密钥会随之发往新端点，
所以任何被允许修改配置的人，都能用自己的服务器收集到它。更改默认 LLM 后端发送请求目标的 `PUT`（另一个 `llmBaseUrl`，
或在 `llmBaseUrl` 为空时换一个 `llmProvider`）若不带 `llmApiKey`，会清除该密钥并记录一条警告；`GET` 返回的 `***REDACTED***` 不算密钥。
在 `llmBackendsConfig` 中，`baseUrl` 或 `provider` 改变而密钥仍被掩码的后端不会被应用。请同时发送两者：

```sh
curl -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"llmBaseUrl": "https://gateway.example.com", "llmApiKey": "sk-..."}'
```

### Kafka SASL 登录和 broker 在启动时固定

在 9.1.0 之前，`PUT /mockserver/asyncapi` 可以在 `brokerConfig.kafkaSecurity.saslJaasConfig` 中携带它自己的 SASL 登录。
JAAS 配置会指定一个 Java 类，让 Kafka 客户端去加载，所以任何能访问 API 的人都能选择在服务器中运行的代码。
该字段，以及服务器不认识的任何 `kafkaSecurity` 字段，现在都会以 `400` 拒绝；登录配置是 `asyncKafkaSaslJaasConfig`，在启动时设置，
`PUT /mockserver/configuration` 会忽略它并给出警告。

既然登录配置由服务器持有，它就只会发给你选定的 broker：`SASL_PLAINTEXT` 或 `SASL_SSL` 请求要么不写 `kafkaBootstrapServers`，
要么写的 broker 与 `asyncKafkaBootstrapServers` 相同（顺序不限）；否则，或者当 `asyncKafkaBootstrapServers` 未设置时，
它会得到 `400`，且不发送任何内容。`asyncKafkaBootstrapServers` 同样只能在启动时设置。`PLAINTEXT` 和 `SSL` 请求仍可指定任意 broker。
请在服务器启动前设置这两项，并在请求中保留 `securityProtocol` 和 `saslMechanism`：

```sh
-e MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS=broker:9093 \
-e MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG='org.apache.kafka.common.security.plain.PlainLoginModule required username="user" password="pass";'
```

### Kafka 和 MQTT 的 TLS 存储在启动时固定

直到 9.2.0，`PUT /mockserver/asyncapi` 都可以指明 Kafka 和 MQTT 客户端的密钥库和信任库（`kafkaSecurity.sslKeystoreLocation` 之类、`mqttSecurity.sslProperties`），
因此任何能访问 API 的人都能让服务器读取它能读取的任何密钥库格式文件。现在这些字段会以 `400` 被拒绝；存储改为 `asyncKafkaSsl*` 和 `asyncMqttSsl*` 属性，在启动时设置
（[Kafka](configuration.md)、[MQTT](configuration.md)），`PUT /mockserver/configuration` 会忽略它们并给出警告。

既然证书由服务器持有，它就只会发往你选定的代理：设置了存储时，`SSL` 的 Kafka 请求要省略 `kafkaBootstrapServers` 或指明与 `asyncKafkaBootstrapServers` 相同的代理，
URL 不是 `tcp://` 或 `ws://` 的 MQTT 请求要省略 `mqttBrokerUrl` 或重复 `asyncMqttBrokerUrl`（它因此也在启动时固定）；否则得到 `400`。不使用存储的请求不受影响。

```sh
-e MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS=broker:9094 \
-e MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION=/certs/kafka-trust.jks \
-e MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD=changeit
```

### 模板类设置在启动时固定

在 9.2.0 中，除非设置了 `forwardCredentialHeadersByHost`，`velocityDisallowClassLoading`、`javascriptAllowedClasses` 和 `javascriptDisallowedClasses` 仍可通过 `PUT /mockserver/configuration`（或客户端的 `updateConfiguration`）更改。在 9.3.0 中，它们始终只在启动时读取：设置了不同值的 `PUT` 会得到应答，但该值被忽略，记录一条警告，`GET /mockserver/configuration` 报告生效的值。请通过环境变量或 `-Dmockserver.` 属性设置；启动时的值照常生效。

```sh
-e MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES=java.lang.Runtime
```

### 通过 retrieve 录制需要 MUTATE 角色

`retrieve?type=RECORDED_EXPECTATIONS&forwardUnmatchedTo=<upstream>` 会改变未匹配请求的转发目标，授权却把它算作读取。
启用 `controlPlaneAuthorizationEnabled` 时，只有 `READ` 的主体发送 `forwardUnmatchedTo` 会得到 `403`，与 `extractBodiesLargerThan` 相同；它需要 `MUTATE`。
不带该参数，或没有控制面授权时，一切照旧（[控制面认证](control-plane-auth.md)）。

### WAR 强制执行双向 TLS

MockServer 的 WAR（`mockserver-war`、`mockserver-proxy-war`）过去忽略 `tlsMutualAuthenticationRequired`，现在对于没有经 servlet 容器验证的客户端证书的请求，
在明文 HTTP 上返回 `426 Upgrade Required`，在 HTTPS 上返回 `401`。本服务器不是 WAR（[运行服务器](running.md)）；
在它自己的监听器上，该设置的执行方式见 [mTLS 从不信任内置的证书颁发机构](#mtls-从不信任内置的证书颁发机构)。

## 值得检查的细微变化

这些都没有标为 `BREAKING`，但每一项都会改变未改动配置的行为。

### 镜像的布局与内存

- **没有 jar。** MockServer 的镜像把 jar 拆成 `/mockserver.jar` 和 `/mockserver-deps.jar`，如果你覆盖 `ENTRYPOINT` 或把 jar 拷出来，这就有影响。
  本镜像不含 jar：入口是静态二进制 `/mock-server`，接受相同的参数（[安装](installation.md)），拷出来后可独立运行（[安装](installation.md)）。
- **更小的堆上限，不同的日志默认值。** MockServer 的镜像把堆上限设为容器内存限制的 45%，原先是 75%，支持的最小限制是 512 MiB
  （`-clustered` 为 768 MiB）。`maxLogEntries` 的默认值由堆推算，上限为 250,000，所以它的默认值变了：小容器中更低，大容器中更高。
  本服务器没有堆；它根据容器的限制计算出相同的默认值，其内存随所保留的条目增长。请把 `MOCKSERVER_MAX_LOG_ENTRIES` 设为限制所允许的值（[运维](operations.md)）。

| 容器内存限制 | MockServer 8 的 `maxLogEntries` 默认值 | 9.x 默认值 |
| --- | --- | --- |
| 512 MiB | 最多约 45,000，再减去启动时已用的堆 | 27,136 |
| 1 GiB | 最多约 92,500，再减去启动时已用的堆 | 56,576 |
| 2 GiB | 100,000（固定上限） | 115,456 |
| 4 GiB | 100,000（固定上限） | 233,472 |

- **事件日志也按大小限制。** `maxEventLogSizeInBytes` 默认为堆预算的二十分之一（`DEBUG` 和 `TRACE` 下为十二分之一）；`0` 表示只按条数限制。
  你之前设置的值现在会被强制执行，可能保留更少的条目。本服务器像其他基于堆的默认值一样，根据 MockServer 镜像在同一容器中会得到的堆来推算它。
- **ZGC。** MockServer 的镜像通过 `JAVA_TOOL_OPTIONS`（Helm 的 `app.jvmOptions`）从 G1 改用 ZGC。本服务器没有 JVM 或垃圾回收器；
  那里的回收器标志会在启动时被报告，且不起任何作用（[配置](configuration.md)）。标准镜像运行 Java 26 或更高版本，其中 `-XX:+ZGenerational` 是未知选项，会使 JVM 无法启动：请将它从 `app.jvmOptions` 中去掉（本服务器会像对待其他 JVM 标志一样忽略它并给出同样的提示）。

### 网络行为

- **`Host` 中的服务名得到 `502`。** 开启 `forwardProxyBlockPrivateNetworks` 时，未匹配的请求若其 `Host` 以服务器不认作自己的名称
  （Compose 或 Kubernetes 的服务名）指向服务器，会得到 `502 Bad Gateway` 而不是 `404`，因为该名称解析到私有地址。请把该名称加入 `noProxyHosts`，
  或者如果服务器不是代理，就设置 `attemptToProxyIfNoMatchingExpectation=false`。
- **`localBoundIP` 也会绑定 UDP 端口。** DNS 和 HTTP/3 端口现在只监听该地址，过去监听所有地址。请把 DNS 查询和 HTTP/3 请求发往该地址，或不设置 `localBoundIP`。
- **HTTP/1.1 请求的大小限制。** `maxInitialLineLength`（64 KB）和 `maxHeaderSize`（256 KB）过去没有限制。
  更长的请求行得到 `414`，更大的头得到 `431`，其他任何无法读取的请求（无效的头、错误的块大小）得到 `400`，且连接关闭；
  MockServer 8 会记录一条 `ERROR`，并根据已读取的内容应答。把任一项设为 `2147483647` 可取消限制。

```bash status=414
curl -i "http://localhost:1080/$(printf '%070000d' 0)"
```

- **空闲和停滞的连接会关闭。** 空闲的客户端连接在 5 分钟后关闭（`inboundConnectionIdleTimeoutMillis`，`0` 表示永不）。
  1 分钟无人读取的响应会被作为不完整而结束（`responseWriteStallTimeoutMillis`，`0` 表示关闭）：HTTP/1.1 连接或隧道关闭，
  HTTP/2 或 HTTP/3 流被重置，而其他流继续进行。
- **HTTP/2 流量控制。** 客户端的 `SETTINGS_INITIAL_WINDOW_SIZE` 变更若会使某个流的窗口溢出，则整个连接会以 `FLOW_CONTROL_ERROR`（RFC 9113）关闭，
  而不只是重置该流；这发生在 MockServer 升级到 Netty 4.2.19 之后。本服务器的做法相同。
- **类型不合理的 multipart 部分。** 同一次升级之后，MockServer 会把声明为 `Content-Type: text` 的文件部分读作 `application/octet-stream`，
  因此针对它的 `partContentTypes` 匹配器要写 `application/octet-stream`。本服务器的做法相同。

### 测试、日志与导入

- **JUnit 规则和扩展默认使用开发模式**：1000 条日志条目和 1000 个期望，而不是由堆推算。要更深的历史，请提高上限，或设置 `mockserver.devMode=false`。
  启动器像其他 `mockserver.*` 属性一样传递 `mockserver.devMode`；在 JVM 之外，二进制的 `--dev` 设置相同的上限。
- **导入的 id 跟随请求。** HAR 和 Postman 导入（不含 OpenAPI）根据期望所匹配的请求（`har-2b8b3c539704`）而非其位置（`har-0`）推导 `id`。
  重新导入同一个文件，过去总是更新它自己的期望；现在，不同的文件不会再覆盖另一个文件在相同位置的期望。重新导入在 MockServer 8 下首次导入的文件之前，
  请先清除一次旧的期望，否则会得到两份副本。
- **没有内部的 `x-http2-*` 头。** `x-http2-scheme`、`x-http2-stream-id` 和 `x-http2-stream-weight` 不再泄漏到记录、匹配或转发的消息中；
  指名其中某个的期望或验证必须去掉它。
- **被放弃的上传记录为 `INFO`。** HTTP/1.1 或 HTTP/2 上传在中途被其客户端放弃时，记录一条 `INFO` 条目，而不是 `ERROR`，在 `WARN` 或 `ERROR` 级别不记录任何内容：
  基于它的告警不再触发。
- **事件日志略有滞后。** 条目可能晚至 10 ms 才到达控制台、磁盘捕获或仪表盘，且磁盘捕获分批写入：强制终止可能丢失最多 8 KB 尚未刷新的条目。
- **Maven 插件**在其服务器无法启动时会让构建失败，**Windows 客户端启动器**（运行下载的 `mockserver.bat`）则针对 `cmd.exe` 为其路径和参数加引号。
  两者启动的都是 Java 版 MockServer，而不是本服务器（[Maven 插件](running.md)、[客户端启动器](running.md)）。

## 另请参阅

- MockServer 的 [变更日志](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md)：9.x 的每一项变更，无论是否破坏性
- [`docs/divergences.md`](../../../divergences.md)：与 MockServer 9.4.1 的每一处已知差异及其原因
- [与 MockServer 的比较](comparison.md)：迁移的收益与代价
- [升级](upgrading.md)：本服务器自己的版本
