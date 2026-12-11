# 性能

<!-- languages:begin -->
[English](../../../guide/performance.md) · [Русский](../../ru/guide/performance.md) · **中文** · [Español](../../es/guide/performance.md)
<!-- languages:end -->
<!-- translation of docs/guide/performance.md: f9316cb24a34 -->

一个 mock-server 能服务多少流量，需要多少 CPU 和内存，以及当一个实例被许多测试套件共享、承受负载测试或录制大请求体时应当调整什么。实测数据在[基准测试](https://oxidestack.github.io/mock-server/benchmarks/)页面中，附有机器、负载和运行的原始输出；本页对这些数据加以解释并链接过去。

| 页面 | 回答的问题 |
| --- | --- |
| 性能（本页） | 一个实例作为模拟能**服务**多少流量，如何调优？ |
| [负载注入](load-injection.md) | 如何从服务器**发送**负载？ |
| [负载注入性能](load-injection-performance.md) | 服务器能**发送**多少负载？ |
| [基准测试](https://oxidestack.github.io/mock-server/benchmarks/) | 实测数据及其运行记录 |

本页的示例围绕一个共享实例展开，它为团队的测试套件以及针对 `GET /inventory/42` 的夜间负载测试模拟一个库存服务。

## 读懂这些数据

对每一类请求，基准测试页面给出每秒服务的请求数、每个请求的 CPU 时间、p50、p99 和 p99.9 的延迟，以及服务器进程及其容器的内存。每一类请求都分别在 1 个和 1000 个期望下、日志级别 `INFO` 和 `WARN` 下、使用默认事件日志和 `MOCKSERVER_MAX_LOG_ENTRIES=100000` 的情况下测量：

| 行 | 请求 | 代表什么 |
| --- | --- | --- |
| `matched` | 在期望 `GET /e<i>` 中请求 `GET /e<n-1>` | 模拟应答的最廉价的请求 |
| `unmatched` | 没有任何期望匹配的请求 | `404`，包括查找最接近的期望 |
| `json` | 针对 JSON 请求体匹配器的 JSON 请求体 | 匹配被测代码所发送的内容 |
| `headers` | 按请求头匹配的请求 | 请求头匹配 |
| `verify` | 针对已满的事件日志的 `PUT /mockserver/verify` | 测试的验证 |
| `retrieve` | 针对已满的事件日志的 `PUT /mockserver/retrieve` | 读回已收到的内容 |

[与 MockServer 的对比](comparison.md)汇总了这些数据。

## 限制内存

服务器保存两样会随使用增长的东西：**期望**和**事件日志**，后者记录收到的每个请求、它匹配的期望以及发出的响应。`verify`、`retrieve` 和[仪表板](dashboard.md)读取的就是这份日志，所以服务器在任何日志级别下都会保留它。

两者都以数量为界。日志满时，最旧的条目会被丢弃以腾出空间，其内存立即释放。一个请求会增加两到三个条目（请求、匹配结果、响应）；在 `INFO` 级别，一个与许多期望比较过的请求会为每个期望各增加一个匹配或不匹配条目。

```mermaid
flowchart TD
    accTitle: 服务器的内存去了哪里以及由什么限制
    R[GET /inventory/42] --> L[事件日志：请求、匹配、响应]
    L --> B1{超过 maxLogEntries？}
    B1 -->|是| D[丢弃最旧的条目]
    E[PUT /mockserver/expectation] --> X[期望]
    X --> B2{超过 maxExpectations？}
    B2 -->|是| V[丢弃最旧的期望]
```

两个数量的默认值取决于服务器可使用的内存：有容器内存限制时取该限制，否则取机器内存，如果在 `JAVA_TOOL_OPTIONS` 中给出了堆大小（`-Xmx`）则取该堆大小。它们最多为 250,000 条日志条目和 15,000 个期望。可以从服务器的配置中读取它正在使用的值：

```bash
curl -s http://localhost:1080/mockserver/configuration | jq '{maxLogEntries, maxExpectations}'
```

```text
{
  "maxLogEntries": 250000,
  "maxExpectations": 15000
}
```

在典型请求下，一条日志条目约占 4.6 KiB 常驻内存，请求体较大时更多。请按你给服务器的内存来确定日志大小：100,000 条约 450 MiB，40,000 条约 180 MiB。对于放在 512 MiB 容器中的共享库存模拟：

```sh
docker run -d -p 1080:1080 --memory 512m \
  -e MOCKSERVER_MAX_LOG_ENTRIES=40000 \
  -e MOCKSERVER_LOG_LEVEL=WARN \
  quay.io/oxidestack/mock-server:9.2.1
```

还有哪些做法能降低内存：

- **日志级别 `WARN`。**每个期望的匹配和不匹配条目只在 `INFO` 及更详细的级别保留。在 `WARN` 下它们既不生成也不保留，所以针对许多期望的请求产生的条目更少、工作量更小。`verify` 所读取的内容在任何级别都保留。
- **`maxLoggedBodyBytes`。**每个被记录的请求体只保留前几个字节。按请求体匹配的 `verify` 看到的就是截短后的请求体。
- **`maxExpectations` 或 `maxExpectationsSizeInBytes`。**带大请求体的期望占用的内存与其大小成正比；后者按大小而不是数量来限制它们。

`maxEventLogSizeInBytes` 不限制内存，`disableLogging` 和 `disableSystemOut` 也不限制：它们只是让控制台静默，请求仍然会被记录。

### 监控

开启 `metricsEnabled=true` 后，`GET /mockserver/metrics` 以 Prometheus 格式报告事件日志和期望的大小以及进程的常驻内存：

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true -->

```bash
curl -s http://localhost:1080/mockserver/metrics | grep -E '^(mock_server_event_log_retained|mock_server_expectations_bytes|process_resident_memory_bytes)'
```

| 指标 | 度量内容 |
| --- | --- |
| `mock_server_event_log_retained_entries` | 事件日志中的条目 |
| `mock_server_event_log_retained_bytes` | 它们占用的字节数 |
| `mock_server_expectations_bytes` | 期望占用的字节数 |
| `process_resident_memory_bytes` | 进程的常驻内存 |

`docker stats` 显示容器内存相对于其限制的用量。因内存被杀死的容器（`"OOMKilled": true`，退出码 137）需要更小的 `maxLogEntries` 或更高的限制。每个指标见[可观测性](observability.md)。

### 被代理的大请求体

代理并录制大请求体（如 LLM 补全或文件下载）的服务器，会把每个请求体保存在其日志条目中。如上所述，用 `maxLoggedBodyBytes` 以及按内存确定的 `maxLogEntries` 来限制它们。

## 当服务器变慢或连接失败时

从你看到的现象入手：

```mermaid
flowchart TD
    accTitle: 找出变慢或失败的服务器触到了哪个限制
    S{你看到了什么？} -->|Too many open files| F[该机器上的文件描述符]
    S -->|Can't assign requested address| P[客户端机器上的临时端口]
    S -->|中位延迟约 1 秒，没有错误| Q[连接突发期间接受队列已满]
    S -->|越来越慢，内存上升| M[事件日志或期望过大]
```

前三项是操作系统的限制，出现在运行服务器的机器或发送负载的机器上，哪个先触顶就是哪个。任何服务器设置都无法改变它们。最后一项是服务器自身的：[限制内存](#限制内存)。

### Too many open files

每个打开的 TCP 连接占用一个文件描述符，所以进程的打开文件数上限决定了它能持有的连接数。服务器按启动时的限制运行，不会改动它。请在服务器启动的地方提高它：

- 在 systemd 单元中：`LimitNOFILE=1048576`；
- 对于容器：`docker run --ulimit nofile=1048576:1048576`；在 Kubernetes 中，运行时的默认值通常已经很高；
- 在 macOS 上，在启动该二进制文件的 shell 中：`ulimit -n 65536`。

该错误来自报告它的那台机器，而不是服务器拒绝连接或网络出了问题。

### Can't assign requested address

一个连接由源地址、源端口、目的地址和目的端口标识。向同一个服务器打开大量连接的负载生成器，会为每个连接从其临时端口范围中取一个源端口，所以该范围限制了它能同时持有的连接数：

| 平台 | 默认范围 | 同时连接数 | 如何扩大 |
| --- | --- | --- | --- |
| macOS | 49152–65535 | 约 16,000 | `sudo sysctl -w net.inet.ip.portrange.first=32768` |
| Linux | 32768–60999 | 约 28,000 | `sysctl -w net.ipv4.ip_local_port_range="10000 65535"`，或 `docker run --sysctl net.ipv4.ip_local_port_range="10000 65535"` |

- **让范围的起点远高于固定服务的端口。**如果某个连接占用了某个服务稍后要绑定的端口，该服务就无法绑定它。Linux 默认的起点 32768 是一个安全的下限。
- **`sysctl -w` 只持续到下次重启。**在 macOS 上写入 `/etc/sysctl.conf`，在 Linux 上写入 `/etc/sysctl.d/` 下的文件使其永久生效；`docker run --sysctl` 只对该容器生效。
- **已关闭的连接会在 `TIME_WAIT` 状态下占用端口一段时间**：macOS 上为 30 秒（`net.inet.tcp.msl` 的两倍，即 15 秒），Linux 上为 60 秒。一个关闭 10,000 个连接再打开 10,000 个新连接的测试需要 20,000 个端口。在 Linux 上，`net.ipv4.tcp_tw_reuse=1` 会把这些套接字重用于新的出站连接（其默认值 `2` 只对回环这样做）。macOS 没有这样的设置：请在两次运行之间等待。
- **增加服务器端口没有用**：这个范围属于客户端。要突破它，请增加客户端的源地址（回环别名），或增加发送负载的机器。

此错误的修复方法与 *Too many open files* 的修复方法不同：请采用错误信息所指明的那一种。

### 大约一秒的延迟，且没有错误

服务器接受连接时，内核会把已完成的握手保存在队列中，直到服务器取走它们。服务器以 1024 的队列监听。内核在 Linux 上用 `net.core.somaxconn`、在 macOS 上用 `kern.ipc.somaxconn` 来限制它；容器有自己的值（`docker run --sysctl net.core.somaxconn=16384`）。队列满时，内核丢弃握手，客户端在第一次超时后重发，在 Linux 上约一秒。因此，新连接的突发表现为约一秒的中位延迟而没有错误。已打开连接上的请求从不在这个队列里等待：请在负载生成器中保持连接存活。

### 持续负载下越来越慢

满的事件日志消耗的是内存，而不是造成停顿：每个被丢弃的条目都会立即释放。随期望数量增长的是每个请求所做的匹配工作：从 64 个期望起，服务器按字面路径为它们建立索引（见下文）。请先查看上面的内存指标，然后采用以下做法：

| 改动 | 适用场景 | 代价 |
| --- | --- | --- |
| 降低 `maxLogEntries` | 内存增长超出服务器所有 | `verify`、`retrieve` 和仪表板的历史变少 |
| 日志级别 `WARN` | 期望很多、请求速率高 | 日志中没有每个期望的匹配条目 |
| 设置 `maxLoggedBodyBytes` | 请求体或响应体很大 | 对请求体的 `verify` 看到的是截短后的内容 |
| 降低 `maxExpectations` | 期望持有大请求体 | 同时存在的期望变少 |
| 提高容器内存 | 它给出的默认值保留得太少 | 更多内存 |

基准测试页面既用默认日志、也用 `maxLogEntries=100000` 测量服务器，由此可以看出日志大小的代价。

### 按用途的设置

| 用途 | 设置 |
| --- | --- |
| 测试套件的模拟 | 默认值；容器的内存限制决定日志大小 |
| 长期运行的共享实例 | 按其内存确定的 `maxLogEntries`，`WARN` |
| 负载测试，或高请求速率 | `WARN`、较小的 `maxLogEntries`，请求体大时加 `maxLoggedBodyBytes` |

## 运行多个节点

一个节点就能服务很高的请求速率。若要高可用、滚动更新或更大容量，请运行多个共享状态的节点。[集中式部署](centralised-deployment.md)介绍了各种架构，并附有 Docker Compose 和 Helm 示例。

### 复制的状态

集群状态后端通过 JGroups 在节点之间同步复制状态：期望、场景状态、CRUD 数据存储和混沌配置在写入返回时就已出现在每个节点上，期望的 `times` 限制在整个集群范围内计数。不需要共享文件系统，服务器的每个镜像都带有它。用以下方式开启：

| 属性 | 环境变量 | 默认值 | 设置为 |
| --- | --- | --- | --- |
| `stateBackend` | `MOCKSERVER_STATE_BACKEND` | `memory` | `infinispan` |
| `clusterEnabled` | `MOCKSERVER_CLUSTER_ENABLED` | `false` | `true` |
| `clusterName` | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | 一个名称，每个节点相同 |

事件日志保留在接收每个请求的节点上，所以 `verify` 和 `retrieve` 只看到该节点的请求。要在整个集群范围内计数，请设置 `clusterVerifyFanIn=true`，并在 `clusterVerifyFanInPeers` 中列出其他节点（`http://mockserver-1:1080,http://mockserver-2:1080`）：每个节点随后向其对等节点询问它们记录的请求。这适用于按次数的验证（`exactly`、`atLeast`、`atMost`）；对序列的验证以及仪表板的实时流量仍然只在一个节点上。当控制平面要求凭据时，请设置 `clusterFanInPeerAuthToken`（每个节点相同）为节点发送给对等节点的内容（`Bearer <jwt>`）；没有它，对等节点会拒绝查询，验证随之失败。

### 改用共享文件

多个相互独立的节点可以通过一个可读写文件共享期望。节点在其期望变化时写入该文件，在文件变化时读取它，所以其他节点会稍后才看到变化，而不是立即看到。这适合已经共享卷的少数几个节点。每个节点需要：

- 相同的文件系统，可读写：同一台机器、NFS、AWS EFS、Azure Files；
- 相同的[初始化](initializing-expectations.md)和[持久化](../../../guide/persisting-expectations.md)设置，二者都指向同一个文件；
- 当它们共用一台机器时，各自使用不同的端口。

像这样启动每个节点（它会启动一个服务器，所以示例检查不会运行它）：

```bash nocheck
MOCKSERVER_INITIALIZATION_JSON_PATH=inventory-expectations.json \
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=inventory-expectations.json \
mock-server run -p 1080
```

## 数据是如何测量的

这些数据由仓库的 `bench/run.sh` 生成（[`bench/README.md`](../../../../bench/README.md) 说明了如何运行）：

- **每个服务器都在相同的限制下。**本服务器和 `oracle.env` 固定的对比镜像在 Docker 中运行，各用 2 个 CPU 和 1 GiB 内存，在同一台主机上，各轮之间交替顺序。
- **负载来自 [oha](https://github.com/hatoo/oha)**，使用 64 个连接。
- **每个测量窗口之前先预热**，默认 20 秒，然后进行三轮测量窗口。
- **每个请求的 CPU 时间，而不仅是每秒请求数。**窗口内容器的 CPU 时间除以它所服务的请求数，在共享机器上是稳定的；请求速率则取决于机器上还运行着什么。
- **一切都保留。**运行时间、提交、镜像摘要、机器、平均负载以及每个原始读数，都随基准测试页面一并发布（`results-raw.tar.gz`）。

每次变更还会在 CI 中按一个请求所需的指令数和分配次数，对照已提交的基线进行把关（`bench/gate.py`）。更早的运行各有其方法，记录在 [`docs/benchmarks.md`](../../../benchmarks.md) 中；请把它们相互比较，而不要与基准测试页面比较。

## 服务器如何处理请求

这些数据从何而来：

- **异步运行时。**[Tokio](https://tokio.rs) 和 [hyper](https://hyper.rs) 通过工作线程池服务每个连接，除非 `nioEventLoopThreadCount` 指定数量，否则每个 CPU 一个，不为每个请求分配线程。
- **期望的索引。**从 64 个期望起，具有字面路径的期望按路径建立索引，请求只与路径可能匹配它的期望以及无法建立索引的期望（正则路径）比较。它们仍按匹配顺序比较，所以得到的答案与完整扫描相同。
- **用于匹配的快照。**请求针对期望的一份快照进行匹配，无需加锁，添加或移除期望不必等待正在处理的请求。
- **提前停止的匹配器。**匹配一个期望时，在第一个不匹配的字段处就会停止。
- **上游连接池。**被转发和被代理的请求会重用到上游服务器的连接。
- **用于延迟的定时器。**响应延迟是一个定时器，不占用线程。
- **事件日志就地写入**，在处理每个请求时写入，并逐条释放。
- **[mimalloc](https://github.com/microsoft/mimalloc)** 是镜像静态构建所用的分配器。

## 参考

影响吞吐量和内存的设置。[配置](configuration.md)列出了每个属性及其环境变量。

| 属性 | 默认值 | 作用 |
| --- | --- | --- |
| `nioEventLoopThreadCount` | 每个 CPU 一个 | 工作线程数 |
| `maxExpectations` | 取决于内存，最多 15,000 | 保存的期望数 |
| `maxExpectationsSizeInBytes` | `0`，不限制 | 期望所占字节数的上限 |
| `maxLogEntries` | 取决于内存，最多 250,000 | 保存的事件日志条目数 |
| `maxLoggedBodyBytes` | `0`，保留完整请求体 | 每个被记录的请求体所保留的字节数 |
| `logLevel` | `INFO` | 在 `WARN` 下，没有每个期望的匹配条目 |
| `maxInboundConnections` | `0`，不限制 | 同时服务的连接数 |
| `soBacklog` | `1024` | 接受队列的深度，启动时读取 |
| `actionHandlerThreadCount`, `clientNioEventLoopThreadCount`, `webSocketClientEventLoopThreadCount` | — | 无效；设置其中任何一个时，服务器在启动时发出警告 |
