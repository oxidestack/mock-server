# HTTP/3

<!-- languages:begin -->
[English](../../../guide/http3.md) · [Русский](../../ru/guide/http3.md) · **中文** · [Español](../../es/guide/http3.md)
<!-- languages:end -->
<!-- translation of docs/guide/http3.md: 42acf3fd96f9 -->

mock-server 可以响应通过 UDP 端口上的 QUIC 承载的 HTTP/3 请求，所用的期望（expectation）与它在 TCP 端口上响应 HTTP/1.1 和 HTTP/2 的相同。当被测代码是 HTTP/3 客户端，
或它应通过 `Alt-Svc` 头发现 HTTP/3 并切换过去时，请开启它。HTTP/3 支持是**实验性**的：在你给它指定端口之前它是关闭的，其设置在各版本之间仍可能变化。

<!-- example-env: MOCKSERVER_HTTP3_PORT=8443 -->

```mermaid
flowchart TD
    accTitle: 同一个期望存储同时服务 TCP 端口和 HTTP/3 端口
    accDescr: 客户端先调用 TCP 端口，读取 alt-svc 头，然后通过 QUIC 把后续请求发到 UDP 端口；两个端口使用相同的期望和已记录的请求。
    C[HTTP 客户端] -->|"通过 TCP 的 GET /prices/42，端口 1080"| T[TCP 监听器：HTTP/1.1、HTTP/2]
    T -->|"200 OK, alt-svc: h3=&quot;:8443&quot;"| C
    C -->|"通过 QUIC 的 GET /prices/42，UDP 端口 8443"| Q[HTTP/3 监听器]
    T --> E[期望、已记录的请求]
    Q --> E
```

本页的示例模拟一个价格服务，客户端通过 HTTP/3 读取它：`GET /prices/42` 返回商品 42 的价格。

## 开启 HTTP/3

把 `http3Port` 设为一个 UDP 端口。使用镜像时，把该端口作为 UDP 与 TCP 端口一起发布：

```sh
docker run --rm -p 1080:1080 -p 8443:8443/udp -e MOCKSERVER_HTTP3_PORT=8443 quay.io/oxidestack/mock-server:9.2.1
```

使用二进制文件时，设置同样的环境变量，或在命令行传入该属性；在 Java 中，在启动服务器的 [Java 启动器](../../../java-launcher.md)所用的 `Configuration` 上设置
`http3Port`（[配置](configuration.md)列出了设置属性的所有方式）：

```sh
target/release/mock-server run -p 1080 -Dmockserver.http3Port=8443
```

HTTP/3 监听器随服务器启动，也随它停止。询问服务器它是否已启动：

```bash
curl -s http://localhost:1080/mockserver/http3status
```

```text
{"enabled":true,"port":8443,"activeConnections":0}
```

UDP 端口绑定后，`enabled` 为 `true`，`activeConnections` 统计打开的 QUIC 连接数。HTTP/3 关闭时，应答是 `{"enabled":false,"port":-1,"activeConnections":0}`。该端点属于控制面，因此开启[控制面认证](control-plane-auth.md)时需要凭据。

没有“选一个空闲端口”的取值：默认值 `0` 表示 HTTP/3 关闭。

## 通过 HTTP/3 响应请求

期望本身没有任何东西是 HTTP/3 特有的。像在其他页面那样创建它，它就会在两个端口上都响应：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/prices/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"price\": 1999}"
  }
}'
```

支持 HTTP/3 的客户端（例如带 `--http3-only` 的 curl 8）现在通过 QUIC 获得价格。服务器使用它自己生成的证书，所以客户端必须信任服务器的 CA，或跳过验证（`-k`）：

```sh nocheck
curl -k --http3-only https://localhost:8443/prices/42
```

该请求与其他请求一样被记录，因此[验证](../../../guide/verification.md)和[仪表盘](dashboard.md)都能看到它。

## 让客户端发现 HTTP/3

HTTP/3 开启期间，TCP 端口上的每个响应都带有一个指明 UDP 端口的 `Alt-Svc` 头。支持 HTTP/3 的客户端从它的第一个响应中读到它，并通过 QUIC 发送之后的请求；如果 QUIC 在途中被阻断，则回退到 TCP：

```bash
curl -si http://localhost:1080/prices/42 | grep -i alt-svc
```

```text
alt-svc: h3=":8443"; ma=86400
```

`ma` 是客户端可以记住该通告多少秒，即 `http3AltSvcMaxAge`。把 `http3AdvertiseAltSvc` 设为 `false`，可在保持 HTTP/3 端口开放的同时不通告它，例如用来测试必须显式配置 HTTP/3 的客户端。

## 服务器无法启动时

如果无法绑定 UDP 端口，服务器不会在没有 HTTP/3 的情况下启动：它会关闭已经打开的 TCP 端口，并记录一行日志，写明端口和原因：

```text
HTTP/3 is enabled (http3Port=8443) but UDP port 8443 could not be bound, so MockServer cannot start: free the port if another application holds it, choose a different http3Port, or remove http3Port to run without HTTP/3 (underlying error: BindException: Address already in use)
```

`Address already in use` 最常见的意思是，另一个用相同配置启动的服务器占用了该端口：共用同一个 `mockserver.http3Port` 的并行测试 fork，或同一主机上的多个实例。请给每个实例各自的端口，或只在一个实例上设置它。`Permission denied` 表示进程无权绑定该端口；在 Linux 上请使用 1024 及以上的端口。

二进制文件和镜像会以非零状态退出，因此容器会停止（在 Kubernetes 上会重启，然后显示 `CrashLoopBackOff`）。从 Java 测试通过 [Java 启动器](../../../java-launcher.md)启动的服务器，其启动会以同样的消息失败，就像 TCP 端口被占用时一样。

## TLS 与客户端证书

QUIC 始终是加密的。HTTP/3 监听器使用 HTTPS 监听器的证书和密钥：默认是生成的那一份，或是 `privateKeyPath` 和 `x509CertificatePath` 所指定的（[HTTPS 与 TLS](../../../guide/tls.md)）。

配置了双向 TLS（`tlsMutualAuthenticationRequired` 或 `tlsMutualAuthenticationCertificateChain`）时，QUIC 握手中的客户端证书会附加到请求上，因此期望和验证可以像在 TCP 上那样对它们进行匹配。

## 通过 HTTP/3 能用什么

请求路径上所有不依赖 TCP 的功能：

- 请求匹配、所有动作（响应、模板、转发、回调、延迟）、记录与验证；
- 请求和响应的[断点](interactive-breakpoints.md)，以及 HTTP 层的[混沌](chaos-testing.md)配置：延迟、错误响应、退化爬坡；
- 流式应答：`sseResponse` 和流式 `llmResponse` 立即发送响应头，每个事件作为单独的 HTTP/3 DATA 帧发送，延迟的事件只阻塞它自己的流。转发得到的流式响应按块中继；
- 服务器作为[代理](../../../guide/proxy.md)运行时转发未匹配的请求；
- [gRPC](grpc.md) 的一元、服务端流和双向流调用，`grpc-status` 在 trailer 中；
- 基于 Streamable HTTP 的 [MCP](mcp-setup.md)，认证和 CORS 规则与 TCP 上相同；
- W3C 追踪上下文：读取 `traceparent` 和 `tracestate` 以确定 span 的父级；`otelPropagateTraceContext` 把它们复制到响应中，`otelGenerateTraceId` 为没有该头的请求创建一个，与 TCP 上相同（[可观测性](../../../guide/observability.md)）。

不能用的：

- **WebSocket。** HTTP/3 上的 WebSocket 需要 RFC 9220 的扩展 CONNECT，服务器未实现。通过 HTTP/3 匹配到的 `webSocketResponse` 期望会返回 `501 Not Implemented` 并附带说明，同时记录一条警告；WebSocket 回调和仪表盘的实时更新使用 TCP。请通过 HTTP/1.1 发送 WebSocket 请求。
- **TCP 层的混沌。** QUIC 没有 TCP 重置、FIN 或缓慢关闭，因此这些故障在 HTTP/3 中没有对应物。
- **仪表盘上的每连接细节。** 仪表盘显示 HTTP/3 端口和打开的连接数，不显示每个连接的地址、流或存活时间。

## 通过服务器中继 UDP（CONNECT-UDP）

当 `http3ConnectUdpEnabled` 设为 `true` 时，HTTP/3 监听器同时也是 CONNECT-UDP 中继（RFC 9298，MASQUE UDP 代理）：它通告扩展 CONNECT，`:protocol` 为 `connect-udp` 的扩展 CONNECT 请求会向 `:authority` 中的目标打开一个 UDP 套接字，并双向中继数据报，每个数据报占一个 HTTP/3 DATA 帧。其他 HTTP/3 请求照常处理。

```mermaid
sequenceDiagram
    accTitle: 通过 mock-server 的 CONNECT-UDP 隧道
    participant C as HTTP/3 客户端
    participant M as mock-server，UDP 8443
    participant D as UDP 目标，dns.example.com:53
    C->>M: CONNECT, :protocol connect-udp, :authority dns.example.com:53
    M->>M: 检查 http3ConnectUdpAllowedTargets 和转发目标规则
    M-->>C: 200，隧道已打开
    C->>M: 携带数据报的 DATA 帧
    M->>D: UDP 数据报
    D-->>M: UDP 数据报
    M-->>C: 携带回复的 DATA 帧
```

目标在套接字打开之前检查。`http3ConnectUdpAllowedTargets` 是以逗号分隔的允许列表，条目为 `host` 或 `host:port`（IPv6 字面量放在方括号中，`[::1]:53`），精确比较且不区分大小写；没有端口的主机在任何端口上都被允许。设置了该列表时，列表之外的目标会被以 `403` 拒绝。代理的转发目标规则同样适用，其中包括 `forwardProxyBlockPrivateNetworks`。无法解析的目标以 `403` 拒绝；没有 `:authority` 或其格式错误的请求得到 `400`；无法打开套接字时得到 `502`。拒绝的原因写入日志，不会发给客户端。

日志和仪表盘的日志会显示每个打开的隧道（`INFO`）以及每次拒绝或中继失败（`WARN`、`ERROR`）；客户端关闭隧道记录在 `DEBUG` 级别。

> [!CAUTION]
> 开启 CONNECT-UDP 且没有允许列表时，服务器会把 UDP 中继到它能到达的任何地址：其私有网络上的其他主机、它的环回接口、`169.254.169.254` 这类云元数据端点。只在测试网络中开启它，把 `http3ConnectUdpAllowedTargets` 设为测试所需的目标，并且绝不要把该端口暴露给不受信任的客户端。

## 来自 Linux 主机的大响应

HTTP/3 套接字请求 4 MiB 的 UDP 接收缓冲区，而 Linux 授予的不会超过 `net.core.rmem_max`。在该上限很小的主机上，客户端下载大响应时回传的数据包可能被丢弃；大多数客户端能恢复，但有些会在几兆字节的响应上停滞。

要查看是否丢包，请在服务器的网络命名空间中读取 `RcvbufErrors`，即 `/proc/net/snmp` 第二个 `Udp:` 行的第五个数字；丢包时它会上升。镜像里没有 shell，所以请从与服务器共享网络的容器中读取：

```sh
docker run --rm --network container:<mock-server container> alpine grep Udp: /proc/net/snmp
```

对于直接运行在主机上的服务器，请在主机上运行 `grep Udp: /proc/net/snmp`。

要修复它，请在主机上调高该上限，并把它写进 `/etc/sysctl.d/` 下的文件，使其在重启后仍然有效：

```sh
sysctl -w net.core.rmem_max=4194304
```

容器或 pod 无法修改这个值；在 Kubernetes 上，请在节点上设置它们。

## 参考

每个属性也是一个环境变量：`http3MaxIdleTimeout` 是 `MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT`，依此类推。[配置](configuration.md)完整描述了每一项。

| 属性 | 默认值 | 设置的内容 |
| --- | --- | --- |
| `http3Port` | `0`（关闭） | HTTP/3 监听器的 UDP 端口 |
| `http3MaxIdleTimeout` | `5000` | QUIC 连接在无流量多少毫秒后关闭 |
| `http3InitialMaxData` | `10000000` | 连接的流量控制上限，单位为字节 |
| `http3InitialMaxStreamDataBidirectional` | `1000000` | 每个流的流量控制上限，单位为字节 |
| `http3InitialMaxStreamsBidirectional` | `100` | 一个连接上同时打开的双向流的最大数量 |
| `http3QpackMaxTableCapacity` | `0` | QPACK 动态头表的容量，单位为字节 |
| `http3AdvertiseAltSvc` | `true` | TCP 响应是否带有 `Alt-Svc` 头 |
| `http3AltSvcMaxAge` | `86400` | 该头的 `ma`，单位为秒 |
| `http3ConnectUdpEnabled` | `false` | CONNECT-UDP 中继 |
| `http3ConnectUdpAllowedTargets` | 空（任何目标） | 中继可以访问的目标 |

| 端点 | 应答 |
| --- | --- |
| `GET /mockserver/http3status` | `enabled`、`port`（关闭时为 `-1`）和 `activeConnections` |
