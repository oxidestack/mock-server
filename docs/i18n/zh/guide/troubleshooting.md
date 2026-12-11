# 故障排查

<!-- languages:begin -->
[English](../../../guide/troubleshooting.md) · [Русский](../../ru/guide/troubleshooting.md) · **中文** · [Español](../../es/guide/troubleshooting.md)
<!-- languages:end -->
<!-- translation of docs/guide/troubleshooting.md: a46feeb320bd -->

出了问题，但你还不知道哪一页能解释它。找到症状，做它指出的第一步，再按链接找到解决办法。示例使用[快速开始](../../../guide/getting-started.md)中的
库存服务：在 `localhost:1080` 的服务器上有一个针对 `GET /inventory/42` 的期望。

## 找到症状

| 症状 | 第一步 |
| --- | --- |
| [请求得到 404](#请求得到-404) | 读取响应的 `x-mockserver-closest-match-hint` 头 |
| [回答的期望不对](#回答的期望不对) | 在日志中找到 `EXPECTATION_MATCHED` 条目 |
| [转发得到 502](#转发得到-502) | 读取 `502` 的响应体 |
| [TLS 握手失败](#tls-握手失败) | 读取服务器关于握手的 `WARN` 行 |
| [仪表盘为空](#仪表盘为空) | 从同一主机和端口通过 API 检索日志 |
| [验证失败](#验证失败) | 读取失败信息末尾的 `verification summary:` |
| [LLM 模拟的响应格式不对](#llm-模拟的响应格式不对) | 检查期望的 `provider` 和 `completion.streaming` |
| [服务器或容器无法启动](#服务器或容器无法启动) | `docker logs <container>`，或服务器的最后一行 |
| [某项设置似乎被忽略](#某项设置似乎被忽略) | 在启动日志中查找 `unrecognised` |
| [模板失败](#模板失败) | 读取带有 `x-mockserver-template-error: true` 的 `500` 响应体 |
| [OpenAPI 规范加载失败](#openapi-规范加载失败) | 读取响应体，或列出问题的 `WARN` |
| [健康检查失败](#健康检查失败) | 比较检查所用端口与服务器端口 |
| [内存持续增长](#内存持续增长) | 比较常驻内存与 `maxLogEntries` |
| [`/mockserver/dashboard` 返回 404](#mockserverdashboard-返回-404) | 检查二进制文件是如何构建的 |
| [类回调失败](#类回调失败) | 在 stderr 中查找插件相关的行 |
| [转发返回 508](#转发返回-508-loop-detected) | 检查转发的主机和端口 |
| [Java 测试无法启动服务器](#java-测试无法启动服务器) | 读取 launcher 的异常 |

## 请求得到 404

`404` 表示没有任何活动期望匹配。有三种工具可以说明原因：

- **响应本身。** 除非关闭了 [`closestMatchHintEnabled`](configuration.md)，响应会带有
  `x-mockserver-closest-match-hint`，指出最接近的期望以及第一个不同的字段。
- **`PUT /mockserver/debugMismatch`** 把请求与每个活动期望比较，并说明对每个期望哪些字段匹配。
- **`PUT /mockserver/explainUnmatched`** 针对日志中已有的未匹配请求，对最接近的期望排序；加上 `"suggestFixes": true`
  时，会提出能让其中一个匹配的最小改动；仪表盘可以预览并应用它。

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "inventory-42", "httpRequest":
{"method": "GET", "path": "/inventory/42"}, "httpResponse": {"statusCode": 200, "body":
"{\"sku\":\"42\",\"inStock\":7}"}}'
-->

```bash status=404
curl -s -o /dev/null -D - http://localhost:1080/inventory/41 | grep -i closest-match-hint
```

```text
x-mockserver-closest-match-hint: expectation inventory-42: path did not match (  string or regex match failed expected:     /inventory/42    found:     /inventory/41 )
```

[匹配问题排查](troubleshooting-matching.md)有完整的检查清单：期望是否仍然有效、请求是否到达，以及常见的陷阱（末尾斜杠、
路径中的正则元字符）。

**没有提示头的 404** 可能意味着某个期望确实匹配了，但它的动作在构造响应时失败：没有插件提供的类回调，或者在
[`templateFailureAsServerError`](configuration.md) 关闭时失败的模板。这种失败走的是未匹配路径，所以得到的是一个光秃秃的
`404`，唯一的线索是包含 `Exception:` 的日志条目（模板还会包含 `transforming template`）：

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS' | grep -c 'Exception:' || true
```

## 回答的期望不对

当多个期望匹配时，由优先级决定，其次是它们的创建顺序（[匹配顺序](creating-expectations.md)）。日志中的
`EXPECTATION_MATCHED` 条目会指出胜出的那个；请求结构化条目，以查看每个条目的 `type`：

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES'
```

在纯文本日志中搜索 `matched expectation`。把该期望的 `priority` 及其在
`PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` 中的位置，与你本意的那个期望比较（[调试](debugging.md)）。

## 转发得到 502

上游失败的转发或代理请求会得到 `502 Bad Gateway`，响应体会说明原因：

| 响应体开头 | 失败的是什么 |
| --- | --- |
| `upstream host name could not be resolved`、`upstream refused the connection`、`connection to the upstream timed out`、`upstream address could not be reached`、`upstream proxy set by forwardHttpProxy could not be reached`、`upstream closed the pooled keep-alive connection` | 连接；每种情况该改什么，见[转发为何失败](debugging.md) |
| 关于本地端口或打开文件耗尽的消息 | 通常是转发指回了服务器自身（[`forwardLoopMaxHops`](configuration.md)） |
| `connection to the upstream could not be set up` | 服务器自身的配置，例如不是有效 PEM 的 [`forwardProxyPrivateKey`](configuration.md) |
| `TLS with the upstream failed` | 上游的证书或 TLS（[出站受信任证书组](configuration.md)） |
| `HTTP/2 error from the upstream` | 上游的 HTTP/2 |
| `response from the upstream could not be decoded` | 上游的响应 |

响应体为空表示服务器无法归类的失败：把 [`logLevel`](configuration.md) 设为 `TRACE` 即可看到它。对于缓慢而不是失败的上游，
请读取已记录请求和响应的 `timing`（[请求转发耗时](debugging.md)、[网络延迟](network-latency.md)）。

## TLS 握手失败

服务器会以 `WARN` 级别记录客户端失败的握手，每个客户端地址一次（之后为 `DEBUG`），附带原因及其可能的起因，例如客户端不信任服务器的证书颁发机构。
把 `logLevel` 设为 `DEBUG` 可看到每一次。[HTTPS 与 TLS](tls.md)有原因对照表：不受信任的 CA、精简客户端镜像中为空的信任库、
协议不匹配、证书过期、mTLS 证书链问题、`426 Upgrade Required`。

## 仪表盘为空

仪表盘读取的日志和期望与 API 相同。在仪表盘所指向的主机和端口上询问 API：

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS'
```

- **API 也什么都不返回：** 服务器被重置或清除了（[清除与重置](clearing-and-resetting.md)），或者
  [`maxLogEntries`](configuration.md) 太小，条目已被淘汰。
- **API 返回了数据：** 仪表盘指向了另一台服务器，或者其中的某个过滤器隐藏了所有内容（[仪表盘](dashboard.md)）。
- **`/mockserver/dashboard` 返回 404：** 见[下文](#mockserverdashboard-返回-404)。

## 验证失败

失败的验证以 `verification summary:` 结尾，其中显示最接近的已记录请求和每个不同的字段
（[`detailedVerificationFailures`](configuration.md)）。首先确认请求确实到达了服务器，可使用
`PUT /mockserver/retrieve?type=REQUESTS`。如果条目已被淘汰，带上限的验证会故意失败并说明原因
（[`failVerificationOnEvictedLog`](configuration.md)）。API 见[验证](verification.md)。

## LLM 模拟的响应格式不对

格式来自期望，而不是请求：`httpLlmResponse.provider` 选择 API 的格式，`completion.streaming` 选择返回单个 JSON 响应体还是
server-sent events。

- 没有 `provider` 时，响应是 `400` 和 `{"error":"unsupported LLM provider: null", ...}`：加上它。
- `provider` 错误时，响应体采用另一个 API 的字段名和外层结构。
- `completion.streaming` 错误时，期待事件流的客户端得到的是单个 JSON 响应体，或者相反。

[LLM 响应模拟](llm-response-mocking.md)列出了各提供方，以及流式传输如何改变响应。

## 服务器或容器无法启动

镜像基于 `FROM scratch` 构建：里面没有 shell，也没有 `curl`，`docker exec -it <container> sh` 无法工作。先看日志：

```bash nocheck
docker logs inventory-mock
```

- **主机端口被占用。** Docker 拒绝启动容器并自行说明；`docker logs` 为空。不通过 Docker 端口映射启动的服务器会记录
  `Exception while binding MockServer to port <port>` 以及 `Address already in use` 并停止；用
  `lsof -nP -iTCP:<port> -sTCP:LISTEN` 找到另一个进程。
- **容器中缺少证书或密钥文件：** 检查卷挂载。
- **没有给出端口。** `mock-server run` 需要 `-p`、`MOCKSERVER_SERVER_PORT`、`mockserver.serverPort` 或属性文件；镜像设置了
  `SERVER_PORT=1080`。
- **指定的属性文件无法读取。** 由 `mockserver.propertyFile` 或 `MOCKSERVER_PROPERTY_FILE` 指定的文件在启动时会被报告；
  默认的 `mockserver.properties` 只在存在时才读取。
- **DNS 或 HTTP/3 已启用，但其 UDP 端口被占用。** 服务器停止，并给出一行说明端口和解决办法的信息（[DNS 端口](configuration.md)）。

## 某项设置似乎被忽略

未知的 `mockserver.*` 属性或 `MOCKSERVER_*` 变量会被忽略，启动时给出一条 `WARN`：

```text
WARN mock_server::server: unrecognised MockServer configuration environment variable [MOCKSERVER_METRICS_ENABLE] - it is not a known configuration property and will be ignored (did you mean MOCKSERVER_METRICS_ENABLED?)
```

在[配置](configuration.md)页检查它的形式（系统属性、环境变量或文件键），并用 `GET /mockserver/config` 或
`mock-server --print-config` 查看服务器实际使用的内容（[查看服务器使用的配置](configuration.md)）。JVM 标志
（`-Xmx`、`JAVA_TOOL_OPTIONS`）有单独的警告 `JVM-only settings have no effect in mock-server: [...]`：内存受容器限制和
[`maxLogEntries`](configuration.md) 约束。

## 模板失败

失败的模板返回 `500`，带有 `x-mockserver-template-error: true`，错误以纯文本放在响应体中，引擎提供时还包含行号和列号；
日志中记为 `Exception: ... transforming template`。当 [`templateFailureAsServerError`](configuration.md) 关闭时，
响应则是一个光秃秃的 `404`（见[上文](#请求得到-404)）。检查期望使用哪个引擎（Velocity 还是 Mustache）及其语法。
JavaScript 模板会失败，因为服务器没有 JavaScript 引擎。两种引擎见[响应模板](response-templates.md)。

## OpenAPI 规范加载失败

完全无法读取的规范（无法解析的 YAML 或 JSON、无法访问的路径或 URL）会被拒绝，解析器的消息就是响应体。加载时有问题的规范
（缺少必填字段、无法解析的 `$ref`）仍会创建其期望，并记录一条 `WARN`
（`loaded OpenAPI spec with problems that may stop parts of it working as expected`）列出这些问题。
规范如何变成期望见 [OpenAPI](openapi.md)。

## 健康检查失败

`mock-server healthcheck` 把 `PUT /mockserver/status` 发往 `localhost`，端口取 `MOCKSERVER_SERVER_PORT` 的第一个端口，
否则取 `SERVER_PORT`，否则取 1080。监听在其他端口的服务器会使检查失败：把 `SERVER_PORT` 或 `MOCKSERVER_SERVER_PORT` 设为服务器的端口。
在 Compose、Kubernetes 和 ECS 中的检查见[安装](installation.md)。

## 内存持续增长

每保留一条日志记录，常驻内存约增长 4.6 KiB，直到达到 [`maxLogEntries`](configuration.md)；请调低
`MOCKSERVER_MAX_LOG_ENTRIES`（[运维](operations.md)、[内存调优指南](configuration.md)）。

## `/mockserver/dashboard` 返回 404

二进制文件构建时没有包含仪表盘。`make dashboard`（需要 Node 22 和 `upstream/mockserver` 子模块）会把它构建到 `dashboard/`，
下一次构建会将其嵌入；镜像在单独的阶段构建它。

## 类回调失败

服务器不加载 Java 类：类回调的名称会在 [`callbackPlugins`](configuration.md) 的[回调插件](../../../callback-plugins.md)中查找，
这些插件在进程内注册，原生或 WASM 均可。镜像无法加载原生插件，插件目录中的 `.jar` 会在 stderr 中列出名称，但不会被加载。
[`initializationClass`](configuration.md) 以同样的方式查找。

## 转发返回 508 Loop Detected

转发的主机和端口指回服务器自身、请求再次匹配同一个转发时，会在 [`forwardLoopMaxHops`](configuration.md) 跳（默认 10）之后被拦下，
返回 `508`，响应体说明原因：

```text
MockServer did not forward this request because it has already forwarded it 10 times, so the forward's target leads back to this MockServer, where the request matched a forward again: check the forward's host and port, or raise forwardLoopMaxHops if the repeated forwarding is intended
```

把转发指向真正的上游，或指向由另一个期望应答的路径。

## Java 测试无法启动服务器

使用 [Java launcher](../../../java-launcher.md) 时，`ClientAndServer` 以及 JUnit 和 Spring 集成会把服务器作为进程启动。

- **找不到二进制文件。** 异常会列出查找的三个位置：系统属性 `mockServer.binary`、`MOCK_SERVER_BINARY`，以及 `PATH` 中的 `mock-server`。
- **反而启动了 JVM 内的服务器。** `mockserver-netty-no-dependencies` jar 自带 `ClientAndServer`：请使用未打包依赖的模块，
  并排除 `mockserver-netty`。
- **服务器比它的 JVM 活得更久。** 被 `SIGKILL` 杀死的 JVM 不会运行 shutdown hook，所以它启动的进程会留下：请自行停止它。
- **`UnsupportedOperationException: in-JVM: ...`** 该方法读取同一 JVM 中服务器的内部状态
  （`registerListener`、`setLogEventListener`、`getScheduler` 等），而进程没有这些。
- **Testcontainers 拒绝该镜像。** 把它声明为替代品：
  `DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1").asCompatibleSubstituteFor("mockserver/mockserver")`。

## 仍然没有解决

- 把测试套件迁到本服务器时发生变化的行为，见[从 MockServer 迁移](migrating.md)和
  [`docs/divergences.md`](../../../divergences.md)；那里没有列出的就是 bug。
- [调试](debugging.md)说明如何读取期望、请求、日志和指标；[匹配问题排查](troubleshooting-matching.md)深入分析不匹配；
  [AI 调试](ai-debugging.md)则通过 MCP 工具完成这些事。
- 问题先到 [DeepWiki](https://deepwiki.com/oxidestack/mock-server)，它根据代码和文档回答（两者不一致时，以文档为准），
  然后到 [Discussions](https://github.com/oxidestack/mock-server/discussions)；缺陷请提交到
  [issues](https://github.com/oxidestack/mock-server/issues)，并附上请求和你得到的响应。
