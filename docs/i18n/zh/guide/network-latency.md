# 网络延迟

<!-- languages:begin -->
[English](../../../guide/network-latency.md) · [Русский](../../ru/guide/network-latency.md) · **中文** · [Español](../../es/guide/network-latency.md)
<!-- languages:end -->
<!-- translation of docs/guide/network-latency.md: a4a3c183f858 -->

服务变慢，或者时快时慢，首先要问的是时间花在了哪里：花在连上服务，花在服务算出应答，还是花在应答的传输。
mock-server 以代理的身份处在链路中时，会为它转发的每个请求计时，可以标记其中较慢的请求，并把它们计入指标。
本页为 [代理入门](../../../guide/proxy.md) 中的订单服务找出慢调用，它的库存服务有时要花将近一秒才应答。

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS=500 MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS=true -->

```mermaid
sequenceDiagram
    accTitle: mock-server 为转发的请求计时的三个阶段
    participant M as mock-server
    participant I as 库存服务
    Note over M: 请求开始
    M->>I: TCP connect, TLS handshake
    Note over M: 连接已建立（连接时间）
    M->>I: GET /inventory/42
    Note over I: 服务算出应答
    I-->>M: 响应的第一个字节（首字节时间）
    I-->>M: 正文的其余部分
    Note over M: 响应接收完毕（总时间）
```

## 启动带计时的服务器

每个转发的请求都会被计时，无需开启任何设置。标记慢请求和延迟指标则是设置项。以 500 ms 的阈值并开启指标启动服务器：

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS=500 \
  -e MOCKSERVER_METRICS_ENABLED=true \
  -e MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS=true \
  quay.io/oxidestack/mock-server:9.2.1
```

要用 [代理入门](../../../guide/proxy.md) 中的替身重现慢服务，给它的应答加 600 ms 延迟，然后经代理发一个请求（示例检查在 8081 端口上没有服务，
因此不会运行这个代码块）：

```bash nocheck
curl -s -X PUT http://localhost:8081/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "value": 600 }
  }
}'
curl -s -x http://localhost:1080 http://localhost:8081/inventory/42
```

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "httpRequest": {"path": "/stand-in/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}", "delay": {"timeUnit": "MILLISECONDS", "value": 600}}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

## 查看每个请求的计时

服务器会在转发对应的日志条目里，为每个转发的响应保存一份 `timing`。检索这段流量的日志条目并把它挑出来：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=LOG_ENTRIES" \
  -d '{ "path": "/inventory/42" }' | jq '.[] | select(.type == "FORWARDED_REQUEST") | .httpResponse.timing'
```

```json
{
  "connectionEstablishedMillis": 1796178700561,
  "connectionTimeInMillis": 2,
  "requestStartedMillis": 1796178700559,
  "responseReceivedMillis": 1796178701164,
  "timeToFirstByteInMillis": 605,
  "totalTimeInMillis": 605
}
```

| 字段 | 度量的内容 |
| --- | --- |
| `requestStartedMillis` | 服务器开始转发的时刻，自纪元起的毫秒数 |
| `connectionEstablishedMillis` | 到服务的连接就绪的时刻 |
| `responseReceivedMillis` | 整个响应到达的时刻 |
| `connectionTimeInMillis` | 从开始到连接就绪：域名解析、TCP 连接，对 HTTPS 还包括 TLS 握手 |
| `timeToFirstByteInMillis` | 从开始到响应的第一个字节：连接时间加上服务应答所花的时间 |
| `totalTimeInMillis` | 从开始到响应的最后一个字节 |

据此可得出请求的每个阶段：

- **连接**，`connectionTimeInMillis`：数值高说明问题在网络、域名解析或缓慢的 TLS 握手。
- **等待**，`timeToFirstByteInMillis − connectionTimeInMillis`：服务在应答之前花费的时间；这里是 603 ms，几乎全部来自替身的延迟。
  服务内部的缓慢会体现在这里。
- **接收**，`totalTimeInMillis − timeToFirstByteInMillis`：正文的传输；数值高说明应答很大或链路很慢。

计时存在于日志条目中（`format=LOG_ENTRIES`，也可用 `GET /mockserver/retrieve?type=LOGS`）以及仪表盘的日志里。
`REQUEST_RESPONSES` 的纯 JSON 不含它，HAR 导出也会把每个条目的 `timings` 留空（`wait`、`receive` 和 `send` 为 `0`，其余为 `-1`），
所以请从日志条目中取数。

## 标记慢请求

逐条翻看计时去找慢请求太费事。把 `slowRequestThresholdMillis` 设为大于 `0` 的值后，服务器会标记每个总时间超过它的转发请求：
记录一条 `WARN` 条目，仪表盘和日志检索都会显示它；开启指标时，还会把它计入 `mock_server_slow_requests_total` 指标。

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" | grep -A10 'slow forwarded request'
```

条目会写明请求、用时和阈值：

```text
slow forwarded request

  GET /inventory/42

 took

  605

 ms (threshold

  500

 ms)
```

阈值默认为 `0`，即关闭。可用环境变量 `MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS` 设置，也可用命令行
`-Dmockserver.slowRequestThresholdMillis=500`，或在属性文件中写 `mockserver.slowRequestThresholdMillis=500`（[配置](configuration.md)）。
它只作用于转发和代理的请求。

## 从指标得到延迟百分位

开启指标（`metricsEnabled`）后，`GET /mockserver/metrics` 提供 Prometheus 指标，其中有请求耗时的直方图：

| 指标 | 计时对象 |
| --- | --- |
| `mock_server_request_duration_seconds` | 服务器处理的每个请求，无论是模拟的、转发的还是发往控制面的，计到响应交出去等待写出为止 |
| `mock_server_request_transport_duration_seconds` | 同样的请求，从读取请求头到写出响应的最后一个字节 |
| `mock_server_request_duration_by_method_seconds` | 同第一个，带 `method` 标签；仅在开启 `metricsRequestDurationRouteLabels` 时提供 |
| `mock_server_slow_requests_total` | 超过 `slowRequestThresholdMillis` 的转发请求 |

```bash
curl -s http://localhost:1080/mockserver/metrics | grep -E '^mock_server_(slow_requests_total|request_duration_seconds_count)'
```

```text
mock_server_request_duration_seconds_count 7
mock_server_slow_requests_total 1.0
```

`method` 标签只取标准 HTTP 方法，因此不会让序列数量成倍增长。Prometheus 的查询：

```text
# 95th percentile over every request, in a 15-minute window
histogram_quantile(0.95, rate(mock_server_request_duration_seconds_bucket[15m]))

# 95th percentile of GET requests
histogram_quantile(0.95, rate(mock_server_request_duration_by_method_seconds_bucket{method="GET"}[15m]))

# slow forwarded requests per second, in a 5-minute window
rate(mock_server_slow_requests_total[5m])
```

[可观测性](../../../guide/observability.md) 列出了全部指标以及如何抓取它们。

## 在 Kubernetes 中

把服务器放到你想计时的依赖的链路上，可采用 [Kubernetes 中的混沌代理](chaos-kubernetes.md) 中的任一模式：
一个把调用发给 mock-server、再由它转发到真实后端的 Service；在应用上设置 `HTTP_PROXY` 和 `HTTPS_PROXY`；
或在应用的 Pod 里放一个 sidecar。然后在 mock-server 容器上设置同样的环境变量：

```yaml
env:
  - name: MOCKSERVER_METRICS_ENABLED
    value: "true"
  - name: MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS
    value: "500"
  - name: MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS
    value: "true"
```

并让 Prometheus 抓取 `/mockserver/metrics`。同一个服务器可以对其中一些转发注入故障，同时为所有转发计时
（[混沌测试](chaos-testing.md)）。

## 计时没有显示什么

服务器工作在 HTTP 层，只为它自己到服务的连接计时。它不显示：

- 客户端与 mock-server 之间发生的事：计时从服务器转发时才开始；
- 单独的域名解析：它包含在连接时间里；
- 数据包：重传、丢包和拥塞需要抓包或 TCP 分析工具，与本视图相辅相成；
- 没有发给它的流量：服务器只为经过它的流量计时。
