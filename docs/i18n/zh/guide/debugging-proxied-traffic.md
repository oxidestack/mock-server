# 调试被代理的流量

<!-- languages:begin -->
[English](../../../guide/debugging-proxied-traffic.md) · [Русский](../../ru/guide/debugging-proxied-traffic.md) · **中文** · [Español](../../es/guide/debugging-proxied-traffic.md)
<!-- languages:end -->
<!-- translation of docs/guide/debugging-proxied-traffic.md: 6caaf5baadfd -->

记录一切的代理是了解系统在网络上究竟做了什么的最快办法：你的代码发出了哪些调用、顺序如何、带着哪些请求头和请求体，
以及各个服务如何应答。本页说明如何读取这些流量（在仪表盘中实时查看，或通过 API 导出），以及如何用它回答常见的问题。
它沿用[代理入门](../../../guide/proxy.md)中的订单服务，该服务对库存服务的调用经由 mock-server 转发。

若想把同样的流量转成期望，请见[录制与回放](../../../guide/record-and-replay.md)。

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "httpRequest": {"path": "/stand-in/inventory/42"}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

## 在仪表盘中查看

代码运行时打开 `http://localhost:1080/mockserver/dashboard`。它与代理使用同一个端口，并在请求经过时实时更新：

- **Requests**：每个请求（无论是被代理的还是被模拟的），按到达顺序显示。打开其中一个，可以看到它的请求行、请求头和请求体，
  以及旁边响应的状态、响应头和响应体。
- **Log**：服务器做出的每个决定，例如把哪个请求转发到了哪里、返回了什么，按顺序排列，让你逐个调用地跟踪多步流程。
- **Sessions**：把相关的请求分组，使一个流程读起来是一次完整的交互，而不是平铺的列表；对于来自 AI 工具的流量，还带有调用图。
- **Library → Export**：无需离开浏览器即可下载流量。选择 *Recorded requests* 范围和一种格式：JSON、日志条目、HAR 或 cURL。

[仪表盘](dashboard.md)页面介绍了每个视图。

## 通过 API 导出

`PUT /mockserver/retrieve` 把同样的流量返回给脚本、同事或其他工具。`type` 决定返回什么，`format` 决定返回的形式，
请求体中的请求匹配器可以进一步缩小范围：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/.*" }'
```

| `format` | `type` | 得到什么 |
| --- | --- | --- |
| `JSON`（默认） | `REQUESTS`、`REQUEST_RESPONSES` | 已记录的请求，或每个请求连同其响应，供你阅读或在脚本中处理 |
| `LOG_ENTRIES` | `REQUESTS`、`REQUEST_RESPONSES` | 服务器针对这些流量的日志条目：每条在 `httpRequest` 和 `httpResponse` 中包含带请求体的请求和响应，以及一个按方法和路径或状态码称呼它们的 `message`；转发的响应带有其 `timing`（[网络延迟](../../../guide/network-latency.md)） |
| `HAR` | `REQUEST_RESPONSES` | 一个 [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) 文件，供浏览器开发者工具和 HTTP 分析工具使用 |
| `CURL` | `REQUESTS`、`REQUEST_RESPONSES` | 每个请求一条 `curl` 命令，可手动重新发送 |
| 代码格式（`JAVA`、`PYTHON` 等） | `RECORDED_EXPECTATIONS` | 被代理的请求及其响应，以代码形式表示的期望（[录制与回放](../../../guide/record-and-replay.md)）；与 `REQUESTS` 搭配时，`JAVA` 返回 JSON |

保存一个 HAR 文件，以便在开发者工具中打开或附到缺陷报告上：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o order-flow.har
```

把每个请求取成一条 `curl` 命令：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS&format=CURL" -d '{ "path": "/inventory/42" }'
```

```text
curl -v 'http://localhost:8081/inventory/42' -H 'Host: localhost:8081' -H 'User-Agent: curl/8.7.1' -H 'Accept: */*' -H 'Proxy-Connection: Keep-Alive' -H 'content-length: 0'
```

该命令调用的是请求的 `Host` 头中的地址。对被代理的请求来说，那就是真实的服务，所以这条命令绕过了 mock-server；
加上 `-x http://localhost:1080` 即可再次经由代理发送。

[API 参考](api.md)列出了所有的 `type` 和 `format`，服务器在 `GET /mockserver/openapi.yaml` 提供其 API 的 OpenAPI 文档。

## 流量能回答的问题

| 问题 | 看哪里 |
| --- | --- |
| 我的代码到底发出了什么？ | 已记录的请求：方法、路径、查询、请求头和请求体，包括框架、SDK 或拦截器添加的内容。 |
| 服务到底返回了什么？ | 已记录的响应：确切的状态、响应头和响应体，包括难以按需触发的错误响应。 |
| 调用按什么顺序发生？ | 按到达顺序排列的请求列表或日志：多余的调用、缺失的重试和意外的扇出都会显现出来。 |
| 为什么我的期望没有匹配？ | 把已记录的请求与期望放在一起比对；[匹配故障排查](../../../guide/troubleshooting-matching.md)逐字段展示服务器自己给出的原因。 |
| 时间花在了哪里？ | 每个转发响应的 `timing` 和延迟指标，见[网络延迟](../../../guide/network-latency.md)。 |
| 如何分享我看到的内容？ | HAR 文件或 JSON 导出就是完整的交互，可直接附到缺陷报告上。 |
| 如何把它变成测试？ | [录制与回放](../../../guide/record-and-replay.md)把它变成期望；[验证被代理的请求](../../../guide/proxy-verification.md)对它做断言。 |
