# 升级

<!-- languages:begin -->
[English](../../../guide/upgrading.md) · [Русский](../../ru/guide/upgrading.md) · **中文** · [Español](../../es/guide/upgrading.md)
<!-- languages:end -->
<!-- translation of docs/guide/upgrading.md: afacd85342c0 -->

如何把 mock-server 的部署从当前运行的版本升级到较新的版本；从 Java 服务器迁移项目见 [Moving from MockServer](../../../guide/migrating.md)。找出每个比你的版本更新的版本的章节，
并从最旧的开始依次应用：从 9.2.0 升到更晚的版本，意味着先看中间每个版本的章节，再看你想要的那个版本的章节。没有需要改动之处的版本
会如此说明。然后[一步升级](#如何升级)到最新版本：从不需要先安装某个中间版本。

每个章节列出该版本对部署或客户端的要求：**Action required** 下是在升级之前或升级时要做的更改；**Deprecated** 下是仍然可用、
但会在以后的版本中停止的内容；**Removed** 下是已经停止的内容。该版本改动的其余一切见
[变更日志](https://github.com/oxidestack/mock-server/blob/main/CHANGELOG.md)。只有正式版本才有章节：候选版本（`-rc.N`）
在其 GitHub release 上说明，其改动写在发布它的正式版本之下。

你所运行版本的文档也在本站：每个页面顶部的版本选择器可以在各版本之间切换，旧版本的页面会链接到最新版本中的同一页面。

## 如何升级

mock-server 把期望和事件日志保存在内存中，除非你配置了持久化或录制，否则不会写入自己的任何文件。
升级只是替换容器（或二进制文件），别无其他，回滚则是用旧版本重复同样的步骤。启动时没有重新加载的期望
（`initializationJsonPath`、客户端的 `ClientAndServer` 设置）在重启后会丢失。

1. 阅读下面每个比你的版本更新的版本的章节，并把其中的更改应用到你的配置、环境、chart 值或客户端。
2. 替换容器：
   - `docker run` 或 Docker Compose：更改镜像的标签（`quay.io/oxidestack/mock-server:<version>`）并重新启动
     （`docker compose up -d`）。
   - Testcontainers：更改传给 `MockServerContainer` 的镜像名（通过 `asCompatibleSubstituteFor` 声明它与
     `mockserver/mockserver` 兼容）。
   - Helm：把发布升级到新版本的 chart `oci://quay.io/oxidestack/charts/mock-server`，并使用你自己的 values 文件；chart 会安装同一版本的镜像。
3. 观察最初几分钟：容器的健康检查、最初几个请求的状态，以及（如果你抓取它的话）`/mockserver/metrics`。要回滚，用你原来的版本重复第 2 步。

## 升级到 X.Y.Z（首个版本，版本号和日期尚未确定）

<!-- Placeholder: replace "X.Y.Z" in this heading and the Unreleased heading of CHANGELOG.md with the first release's
     number when it is cut (tags follow upstream; the first is expected to be 9.2.0). Every later release gets its
     own section above this one. -->

mock-server 的首个版本。它提供其编号所对应的 9.2.0 版本的 REST API、数据面和配置，包括 `version` 头，因此 9.2.0 版本的
客户端无需任何更改。所有已知差异列于 [`docs/divergences.md`](../../../divergences.md)；下面是从 Java 镜像迁移过来的部署
必须做的更改，完整的迁移见 [Moving from MockServer](../../../guide/migrating.md)。

### Action required

- **JavaScript 模板。** `JAVASCRIPT` 响应模板会失败：服务器没有 JavaScript 引擎，也没有带引擎的镜像变体。
  请用 Velocity 或 Mustache 重写这类模板。
- **Java 类。** 回调类（`httpResponseClassCallback`、`httpForwardClassCallback`）、`initializationClass` 和服务器扩展
  不会从 `/libs` 或 `/extensions` 中的 jar 加载：服务器在警告中点名每个这样的 jar 并忽略它。回调或初始化器由回调插件提供
  （原生或 WASM；`MOCKSERVER_CALLBACK_PLUGINS`）。依赖这类类的部署在迁移之前需要一个插件。
- **JVM 设置。** `JAVA_TOOL_OPTIONS`、`JAVA_OPTS`、`MOCKSERVER_JAVA_OPTS`、线程池数量和 `javascript*` 键都没有作用；服务器在启动时
  写一行 WARN 指出它们。内存由容器的限制以及 `maxExpectations` 和 `maxLogEntries`（每保留一条日志条目约 4.6 KiB 常驻内存）限定：
  请把这些变量中的 `-Dmockserver.<key>=<value>` 迁移到 `MOCKSERVER_<KEY>` 或属性文件。`mock-server migrate` 会完成这一改写。
- **基于 JVM 指标构建的仪表盘和告警。** `/mockserver/metrics` 提供 Prometheus 标准进程收集器的 `process_*` 序列和
  一个 `*_build_info` 序列，取代 `jvm_gc_*`、`jvm_memory_*` 和 `jvm_threads_*`；`mock_server_*` 的请求和混沌序列与上游相同。
  请修改读取 `jvm_*` 序列的任何面板或告警。

### Deprecated

无。

### Removed

- 镜像变体 `graaljs`、`snapshot`、`root`、`root-snapshot`、`local`、`aot` 和 `clustered`：每个版本只发布一个镜像，
  覆盖两个平台，集群和 HTTP/3 都在其中。
- `mockserver-war` 和 `mockserver-proxy-war` Tomcat 包：请把容器运行在 servlet 容器旁边。
- 向上游 PostHog 项目发送仪表盘分析：镜像中的 `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT` 和
  `MOCKSERVER_DASHBOARD_ANALYTICS_KEY` 为空，所以除非你把两者都设置，否则不会发送任何分析数据。
- JVM 的控制台日志格式：控制台行是 Rust 原生的（`tracing`），但 Testcontainers 等待策略所读取的行（`started on port: 1080`）
  予以保留。事件日志（`retrieve?type=LOGS`、`LOG_ENTRIES`、仪表盘）不变。解析其他控制台行的流水线需要新的匹配模式。
