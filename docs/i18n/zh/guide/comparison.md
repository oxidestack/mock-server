# 与 MockServer 的比较

<!-- languages:begin -->
[English](../../../guide/comparison.md) · [Русский](../../ru/guide/comparison.md) · **中文** · [Español](../../es/guide/comparison.md)
<!-- languages:end -->
<!-- translation of docs/guide/comparison.md: 1e49716da23d -->

mock-server 是用 Rust 重新实现的 MockServer 9.4.1：REST API、期望（expectation）JSON、命令行和配置都相同，并以 MockServer
自己的 9.4.1 镜像的回答为准。本页帮助你决定是否迁移一套测试或一个环境：哪些保持不变、你能得到什么，以及什么时候
MockServer 的镜像仍是更好的选择。如何迁移请见[从 MockServer 迁移](migrating.md)。

## 简短回答

如果你的测试或环境通过网络访问 MockServer——经由 REST API、客户端库或 Testcontainers 模块——就迁移。此时只需换掉镜像，
得到的服务器更小、更快。

如果有东西依赖服务器内部运行的 Java，就继续使用 MockServer 的镜像：期望中指定了 Java 回调类、使用了 `initializationClass`、
从 jar 加载的扩展、JavaScript 响应模板，或者服务器直接在测试自己的 JVM 内启动、没有独立进程。每一项在迁移之前需要做什么，
见[只有 MockServer 能做的事](#只有-mockserver-能做的事)。

```mermaid
flowchart TD
    accTitle: 判断一套测试能否迁移到 mock-server
    Q1{期望中是否指定了 Java 类，或使用了 JavaScript 模板？}
    Q1 -->|是| W[先编写回调插件，或 Velocity 或 Mustache 模板]
    Q1 -->|否| Q2{是否通过网络访问服务器？}
    Q2 -->|是：REST API、客户端、Testcontainers| M[换掉镜像]
    Q2 -->|否：在测试的 JVM 内| L[使用 Java 启动器，并在机器上放好二进制文件]
    W --> Q2
```

## 保持不变的部分

- **客户端看到的一切。** `/mockserver/` 下的控制面、期望、验证和所检索记录的 JSON、命令行、`MOCKSERVER_*` 环境变量、
  属性文件以及镜像的 `/config` 目录，都与 MockServer 9.4.1 相同。为 9.4.1 构建的客户端库或 Testcontainers 模块无需任何改动；
  图表（chart）的值也一样，只需改镜像名称（[安装](installation.md)）。
- **能模拟什么。** HTTP/1.1、HTTP/2 和 HTTP/3、TLS 与双向 TLS、gRPC、DNS、AsyncAPI 代理（broker）、转发与代理、Velocity 和
  Mustache 模板、OpenAPI 匹配、导入、混沌（chaos）、集群和仪表盘（[API 参考](api.md)）。
- **如何保持一致。** 每次构建都会重放针对 MockServer 9.4.1 镜像录制的场景并比较回答；CI 在每次推送时，在 amd64 和 arm64 上用
  MockServer 自己的 Testcontainers 模块测试来测试本镜像。每个仍有差异的回答都是 [`docs/divergences.md`](../../../divergences.md)
  中的一行，并附有原因；不在该列表中的差异就是应当报告的缺陷。

## 你能得到什么

**速度与内存。** [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) 页面存有作为记录的那次运行：在一台 amd64
机器上运行 `bench/run.sh`，两个镜像在 Docker 中使用相同的 CPU 和内存限制，各跑三轮，覆盖该次运行的所有用例（匹配与未匹配的请求、
JSON 正文、请求头、`verify` 和 `retrieve`，分别有 1 个和 1 000 个期望，日志级别为 `INFO` 和 `WARN`）。在这次运行中，mock-server
相对于 MockServer 的镜像：

| 指标 | mock-server |
| --- | --- |
| 每秒请求数 | 每个用例都更多：为 MockServer 的 [1.5×](https://oxidestack.github.io/mock-server/benchmarks/) 到 [38×](https://oxidestack.github.io/mock-server/benchmarks/) |
| 每个请求的 CPU 时间 | 每个用例都更少：少 [1.5×](https://oxidestack.github.io/mock-server/benchmarks/) 到 [39×](https://oxidestack.github.io/mock-server/benchmarks/) |
| 容器内存峰值 | 任何用例都不超过 [149 MiB](https://oxidestack.github.io/mock-server/benchmarks/)；MockServer 的镜像峰值在 [480 MiB](https://oxidestack.github.io/mock-server/benchmarks/) 到 [617 MiB](https://oxidestack.github.io/mock-server/benchmarks/) 之间 |
| p99 延迟 | 每个用例都更低（[见表](https://oxidestack.github.io/mock-server/benchmarks/)） |

差距在最简单的请求（空 `GET`，无论匹配与否）上最小，在匹配和事件日志负担最重的场景最大：JSON 正文、`verify` 和 `retrieve`。
站点构建会把表中每个数字与该次运行的结果核对，新的运行改变任何一个数字时构建就会失败。换一台机器或另一种负载，绝对数值会不同；
可以迁移的是同一次运行中两个服务器之间的比较。启动时间和 arm64 没有测量，所以对它们不作任何断言。

mock-server 的内存随事件日志增长，而 `MOCKSERVER_MAX_LOG_ENTRIES` 为日志设置了上限（[运维](operations.md)）。

**没有 JVM。** 镜像就是一个静态可执行文件：无需预热、无需调整堆大小、没有 `JAVA_OPTS`。同一个可执行文件也可以在容器之外运行，
从适用于 Linux 或 macOS 的发布版本下载即可（[安装](installation.md)）。

## 只有 MockServer 能做的事

| MockServer 的功能 | 在 mock-server 上需要什么 |
| --- | --- |
| 回调类（`httpResponseClassCallback`、`httpForwardClassCallback`）、`initializationClass`、来自 `/libs` 或 `/extensions` 中 jar 的扩展 | 没有类路径。回调或初始化器是原生或 WASM 的[回调插件](../../../callback-plugins.md)；在你写好它之前，这套测试继续使用 MockServer 的镜像。 |
| `graaljs` 镜像变体上的 `JAVASCRIPT` 响应模板 | 不附带 JavaScript 引擎（MockServer 的标准镜像也没有）。把这类模板改写为 Velocity 或 Mustache（[响应模板](response-templates.md)）。 |
| 在测试的 JVM 内运行服务器的 `ClientAndServer` | Java 启动器保留该 API，但把二进制文件作为独立进程运行，该二进制文件必须在机器上（[运行服务器](running.md)）。使用 Testcontainers 时没有任何变化。 |
| 适用于任何带 JVM 的平台（含 Windows）的 jar，以及用于 Servlet 容器的 WAR | 适用于 amd64 和 arm64 的 Linux 镜像，以及适用于 Linux 和 macOS 的可执行文件。在其他平台上，请从源码构建或运行镜像。 |
| JVM 指标（`jvm_*` 系列）和 JVM 选项 | 指标端点改为提供标准的 `process_*` 系列（[升级](upgrading.md)）。 |

以上各项目前都没有计划。如果你的测试套件需要其中某一项（例如插件的扩展钩子或 JavaScript 模板），请在
[Ideas](https://github.com/oxidestack/mock-server/discussions/categories/ideas) 中提出、开一个 [issue](https://github.com/oxidestack/mock-server/issues) 或提交
[pull request](https://github.com/oxidestack/mock-server/pulls)：接下来做什么由用户的需求决定。

**历史积累。** MockServer 已使用十年，背后有大量已解答的问题；mock-server 的第一个候选发布版本诞生于 2026 年 11 月。
[`docs/divergences.md`](../../../divergences.md) 中未关闭的行，是对仍有差异之处的如实衡量。

## 那 WireMock 呢？

WireMock 有自己的 API 和自己的桩（stub）格式，因此彼此都不能直接替换对方，本项目也没有对它做过基准测试。从 WireMock 迁移到本 API
的测试套件可以带上自己的桩：`PUT /mockserver/import` 会把 WireMock 映射转换为期望（[导入期望](importing-expectations.md)）。

## 每项说法的依据

本页的每项说法要么是“已证明”：任何人都可以运行命令复现它，并且 CI 会重复运行；要么是“已测量”：一次已发布的运行，
只连同其条件一起引用。除此之外不作任何声明。

| 说法 | 状态 | 依据 |
| --- | --- | --- |
| 驱动 MockServer 9.4.1 的客户端、Testcontainers 模块或 Helm chart，只需更换镜像名称即可驱动 mock-server | 已证明，每次推送都会验证 | 每次构建都会重放录制的场景；在 amd64 和 arm64 上用 MockServer 自带的 Testcontainers 测试检验该镜像；每个已知差异都是 [`docs/divergences.md`](../../../divergences.md) 中的一行 |
| README 中的快速开始按所写即可运行 | 已证明，每次推送都会验证 | CI 针对刚构建的镜像，在 amd64 和 arm64 上逐字执行其中的命令 |
| 一个静态可执行文件，无 JVM，提供 amd64 和 arm64 镜像 | 已证明，每次发布都会验证 | `Dockerfile` 与镜像任务 |
| 每个版本都经过签名，并附带 SBOM 和构建来源证明 | 已证明，每次发布都会验证 | [验证镜像](installation.md#验证镜像) |
| 与 MockServer 的镜像相比，每秒请求数更多、CPU 和内存更少、p99 延迟更低 | 已测量：在一台 amd64 机器上运行一次 | [基准测试](https://oxidestack.github.io/mock-server/benchmarks/)页面和 `bench/run.sh` |
| 更快的启动、arm64 上的结果、与 WireMock 的比较 | 未测量 | 不作任何声明 |

## 自己测一测

[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) 页面列出了该次运行的机器、镜像的摘要（digest）和设置、每个用例的每个数字及其在各轮中的范围，
以及可下载的原始结果。有 Docker 和 Python 时，`RESULTS=results.json bench/run.sh` 会在你自己的机器上对两个镜像施加相同的负载。
