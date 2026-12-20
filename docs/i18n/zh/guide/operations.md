# 运维

<!-- languages:begin -->
[English](../../../guide/operations.md) · [Русский](../../ru/guide/operations.md) · **中文** · [Español](../../es/guide/operations.md)
<!-- languages:end -->
<!-- translation of docs/guide/operations.md: 1bdb7749b03a -->

当服务器不是跑在笔记本上，而是为团队或流水线运行时，需要了解这些：容器、探针、内存、日志、指标、证书、插件、
集群和停止。每一节都链接到它在[配置](configuration.md)页上用到的设置。

## 容器

镜像 `quay.io/oxidestack/mock-server:9.2.2`（[安装](installation.md)）基于 `FROM scratch` 构建：只有一个静态二进制文件，
没有 shell，也没有包管理器。`docker exec <name> sh` 无法工作，而 `docker exec <name> /mock-server healthcheck`
可以。它以用户 `65532:65532` 运行，监听 1080 端口（`SERVER_PORT=1080`），并从 `/config` 读取
`mockserver.properties`，该用户对这个目录有写权限。

以只读方式挂载配置和期望，并让服务器指向它们：

```bash nocheck
docker run -d --rm --name inventory-mock -p 1080:1080 --memory=1g \
  -v "$PWD/mocks:/mocks:ro" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/mocks/inventory.json \
  quay.io/oxidestack/mock-server:9.2.2
```

## 健康与就绪

```mermaid
sequenceDiagram
    accTitle: 编排器如何检查服务器
    participant O as 编排器
    participant M as mock-server
    O->>M: PUT /mockserver/status (liveness)
    M-->>O: 200 和已绑定的端口
    O->>M: GET /mockserver/ready (readiness)
    M-->>O: 初始化器完成前返回 503，之后返回 200
```

- **存活（Liveness）：** `PUT /mockserver/status` 返回 `200`，附带版本和它监听的端口。镜像的 `HEALTHCHECK`
  运行 `mock-server healthcheck`，它把该请求发往 `localhost`，端口取 `MOCKSERVER_SERVER_PORT` 的第一个端口，否则取
  `SERVER_PORT`，否则取 1080，收到 `200` 时以 `0` 退出。对于只能发送 `GET` 的探针，请设置
  [`livenessHttpGetPath`](configuration.md)。
- **就绪（Readiness）：** `GET /mockserver/ready` 在[初始化器](configuration.md)运行完毕之前返回 `503`，之后返回 `200`。
- **等待日志：** 服务器开始监听时会打印 `started on port: 1080` 这一行，Testcontainers 的日志等待策略查找的正是它。

```bash
curl -s http://localhost:1080/mockserver/ready
```

```text
{"status":"READY"}
```

```bash
curl -s -X PUT http://localhost:1080/mockserver/status
```

```text
{
  "artifactId" : "mockserver-core",
  "gitHash" : "98be534e",
  "groupId" : "org.mock-server",
  "ports" : [ 1080 ],
  "version" : "9.3.0"
}
```

## 内存

事件日志每保留一条记录，常驻内存大约增长 4.6 KiB，所以限制它的设置是 [`maxLogEntries`](configuration.md)。其默认值
根据容器的内存限制确定，最多 250,000 条：务必给容器设置内存限制，并把 `MOCKSERVER_MAX_LOG_ENTRIES` 设为该限制所允许的值。
[`maxEventLogSizeInBytes`](configuration.md) 按对每条记录的正文和请求头大小的估算来淘汰，而不是按进程实际占用的内存。
[内存调优指南](configuration.md)给出了可作起点的取值；[基准测试](https://oxidestack.github.io/mock-server/benchmarks/)
页面有测量数据，并注明了机器和负载。二进制文件使用 mimalloc 分配内存，因为静态 musl 构建自带的分配器会取一把全局锁。

## 日志

记录哪些事件由 [`logLevel`](configuration.md)（`MOCKSERVER_LOG_LEVEL`、`-l`）和
[`logLevelOverrides`](configuration.md) 决定。控制台的每一行都带有 UTC 时间戳、级别、target 和端口：

```text
2026-12-01T22:19:45.889312Z  INFO mock_server::server: port=1080 started on port: 1080
```

`RUST_LOG` 按 target 过滤，例如 `RUST_LOG=mock_server=info,mock_server::matching=off`；不会读取日志配置文件。控制台与事件日志是分开的，
后者由 `PUT /mockserver/retrieve?type=LOGS` 返回，也是验证所读取的内容（[调试](debugging.md)）。控制台的一行最多引用请求体的
前 64 KiB 和期望的前 128 KiB，并附上它们的完整长度；事件日志则完整保留。

## 指标

启用 [`metricsEnabled`](configuration.md) 并抓取 `GET /mockserver/metrics`，或者通过 [OTLP](configuration.md) 或
[Prometheus remote write](configuration.md) 推送同样的序列。这些序列涵盖进程、构建、异步运行时、HTTP 服务器、连接、
转发连接池以及服务器自身的计数器。`grafana/` 中有基于它们的两个 Grafana 仪表盘，一个用于服务器，一个用于负载注入；
`scripts/verify-otlp-metrics.sh` 可解码 OTLP 导出内容以便检查。序列清单见[可观测性](observability.md)。

## 证书

服务器为 HTTPS 出示的证书由其内置 CA 签发，该 CA 的私钥是公开的：在笔记本上没问题，但不要用于任何共享环境。
`mock-server run --proxy-setup`（或 `MOCKSERVER_PROXY_SETUP=true`）会生成自己的 CA，并打印让客户端信任它的命令行；
[TLS 配置](configuration.md)列出了用于自备证书的属性，[HTTPS 与 TLS](tls.md)则逐步讲解。

## 回调插件

类回调来自 [`callbackPlugins`](configuration.md)（`MOCKSERVER_CALLBACK_PLUGINS`，镜像中为 `/libs:/extensions`）所列的回调插件：
把它们挂载到 `/libs` 或 `/extensions`。静态镜像加载 WASM 插件（`.wasm`），无法加载原生插件（`.so`、`.dylib`、`.dll`）。
每个插件在加载时会在 stderr 中列出名称；加载失败的插件会被报告并跳过（[回调插件](../../../callback-plugins.md)）。

## 集群

每个镜像都可以组成集群（[集群配置](configuration.md)）：使用相同集群名称的服务器通过 JGroups 和 Infinispan 的线路协议复制各自的期望。
`make container-tests` 会针对镜像运行 Docker Compose 和 Helm 的集群用例。

## 停止

`PUT /mockserver/stop` 关闭监听器，并让处理中的请求最多在 [`stopDrainMillis`](configuration.md)（默认 15 秒）内完成。
`docker stop` 发送的 `SIGTERM` 以及 `SIGINT` 会结束进程，退出状态为 143 或 130，作为容器的 PID 1 时也一样。若启动时设置了
`persistExpectations`、`persistRecordedExpectations`、`persistRecordedRequestsToDisk` 或 `recordOpenStreamsOnStop`，信号会像
`PUT /mockserver/stop` 一样停止服务器：最多等待 `stopDrainMillis` 让处理中的请求完成，然后写完文件再退出。若都未设置，进程会在
已排队的控制台行写完之后立即结束，不排空请求；此时若要排空，请先发送 `PUT /mockserver/stop`。

等待需要不短于 `stopDrainMillis` 的宽限期，否则运行环境会在文件写完之前杀死进程。`docker stop` 默认等待 10 秒：可用
`docker stop -t <秒数>` 或 Docker Compose 服务的 `stop_grace_period` 加长。在 Kubernetes 中，把 `terminationGracePeriodSeconds`
（Helm chart 中的 [`app.terminationGracePeriodSeconds`](kubernetes.md)，默认 45 秒，足够停止前的休眠加上默认 15 秒的排空）
设为大于停止前休眠加 `stopDrainMillis`。

## 升级

每个版本的步骤见[升级](upgrading.md)。
