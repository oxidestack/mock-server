# 代理入门

<!-- languages:begin -->
[English](../../../guide/proxy.md) · [Русский](../../ru/guide/proxy.md) · **中文** · [Español](../../es/guide/proxy.md)
<!-- languages:end -->
<!-- translation of docs/guide/proxy.md: 62a84392988e -->

mock-server 可以作为代理，位于你的代码和它所调用的真实服务之间。每个请求都会透传给真实服务，服务器则记录请求和返回的响应。
之后你可以看到代码实际发送了什么，在测试中验证它，并把录制内容变成无需真实服务也能回答的期望。本页把服务器放进请求路径一次，并逐一介绍这些用法。

```mermaid
sequenceDiagram
    accTitle: mock-server 作为被测代码与库存服务之间的代理
    accDescr: 代码把请求发给 mock-server，后者转发给真实的库存服务，记录请求和响应，并把响应传回。
    participant C as 被测代码
    participant M as mock-server
    participant I as 库存服务
    C->>M: GET /inventory/42
    Note over M: 没有期望匹配
    M->>I: GET /inventory/42
    I-->>M: 200 OK，库存水平
    Note over M: 记录请求和响应
    M-->>C: 200 OK，库存水平
```

本页以及其他代理页面的示例都围绕同一个订单服务。它向库存服务询问某商品有多少库存（`GET /inventory/42`）；这里 mock-server 位于两者之间。

## 启动服务器和要代理的服务

按[快速入门](getting-started.md)的方式启动服务器：

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.4.1
```

一个端口 `1080` 承接一切：要模拟的请求、要代理的请求，以及 `/mockserver/` 下的控制面请求，HTTP、HTTPS、HTTP/2 和 SOCKS 皆然，
所以你的代码用作代理的地址，就是你的测试发送期望的地址。

为了在没有真实库存服务的情况下跟随示例，请在 `8081` 端口启动第二个服务器来代替它，并给它商品 42：

```sh
docker run -d --rm --name inventory -p 8081:1080 quay.io/oxidestack/mock-server:9.4.1
curl -s -X PUT http://localhost:8081/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

从这里开始，`localhost:8081` 就是“真实服务”。如果你有自己的服务，请改用它的地址。

## 通过代理发送请求

让 `curl` 把服务器用作它的 HTTP 代理，并向库存服务请求商品 42。请求经过代理到达服务，回答原样返回（示例检查时 8081 端口上没有服务，
所以不会运行这个代码块）：

```bash nocheck
curl -i -x http://localhost:1080 http://localhost:8081/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 27

{"sku": "42", "inStock": 3}
```

没有期望匹配这个请求，所以服务器把它转发给了 URL 所指的主机。这是默认行为：发往其他主机且没有任何期望匹配的请求会被代理到那里，
而发给服务器自身的请求会得到 `404 Not Found`。无法到达的主机会得到 `502 Bad Gateway`。

你自己的代码以同样的方式指向代理，通过它的 HTTP 客户端、JVM 或操作系统，无需改变它所调用的内容。同一个端口上有三种代理：

| 种类 | 客户端如何连接 | 对客户端的改动 |
| --- | --- | --- |
| **Web 代理**（HTTP，以及通过 `CONNECT` 的 HTTPS） | 客户端的代理设置，`HTTP_PROXY` 和 `HTTPS_PROXY` | 它的代理设置 |
| **SOCKS 代理**（SOCKS4 和 SOCKS5） | 客户端、JVM 或系统的 SOCKS 设置 | 它的 SOCKS 设置 |
| **端口转发** | 客户端把服务器当作服务本身来调用 | 它的基础 URL，或一条 `/etc/hosts` 记录 |

[配置被测系统](configuring-sut.md)针对常见的 HTTP 客户端、JVM 和 macOS 分别说明了每一种。

## 查看经过的流量

每个被代理的请求都会连同它得到的响应一起记录。获取它们，每个请求附带其响应：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/42" }'
```

位于 `http://localhost:1080/mockserver/dashboard` 的仪表盘会在流量到达时显示相同的内容。
[调试被代理的流量](debugging-proxied-traffic.md)介绍了这两者，以及把流量导出为 HAR 或 `curl` 命令；[网络延迟](network-latency.md)说明每个请求的时间花在了哪里。

## 验证你的代码发送了什么

测试可以像验证被模拟的请求一样验证被代理的请求。下面这个检查确认订单服务请求过一次商品 42，并且该请求是转发到了真实服务而不是某个期望：

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-42", "priority": 5, "httpRequest": {"path": "/inventory/42", "headers": {"X-Stand-In": ["true"]}}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-42", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"headers": {"Host": ["localhost:1080"], "X-Stand-In": ["true"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "stand-in-42"}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "forward-42"}'
-->

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.verify.Verification.verification;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.Disposition;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1))
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// at least once and at most once, forwarded or mocked
await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

# forwarded or mocked
mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

由于服务器还记录了库存服务的回答，验证也可以检查响应：服务是否回答了 `200`，或者它的正文是否匹配某个 JSON schema。
这些以及 `disposition` 字段见[验证被代理的请求](proxy-verification.md)。

## 无需真实服务的回放

录制内容会变成期望：每个录制的请求是一个请求 matcher，它得到的响应是动作。一次调用就能把代理录制的所有内容变成活动期望：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/recordings/promote
```

从此服务器自己回答这些请求，用来代替的服务就可以撤掉了：

```sh
docker stop inventory
```

[录制与回放](record-and-replay.md)介绍了一次调用完成录制、把录制合并成少数可复用的期望，以及导出为 JSON 或你的客户端代码。

## 模拟一部分请求，代理其余请求

期望优先于代理。为你想控制的请求添加一个期望，其他所有请求仍然透传给真实服务。例如，想看订单服务在商品 42 缺货、而其他商品都来自真实库存时的表现：

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 0}"
  },
  "priority": 10
}
```

[隔离单个服务](isolating-single-service.md)更进一步：把一个服务路由到你机器上运行的副本，其余路由到共享环境，并在仅模拟、代理未匹配的请求、
捕获所有流量之间切换（`SIMULATE`、`SPY`、`CAPTURE`）。

## 服务器如何处理被代理的流量

### HTTPS

HTTPS 客户端发送 `CONNECT inventory.example.com:443`，然后通过隧道说 TLS。服务器自己应答 TLS，使用由它自己的证书颁发机构（CA）签发的
`inventory.example.com` 证书，因此它能读取并记录流量，并与真实服务建立自己的 TLS 连接。客户端必须信任该 CA。服务器在
`/mockserver/proxyConfiguration` 提供它，同时附带常见工具的代理设置：

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

然后让客户端指向它，例如 `curl --cacert mock-server-ca.pem -x http://localhost:1080 https://...`，或对大多数运行时使用
`SSL_CERT_FILE`、`NODE_EXTRA_CA_CERTS` 和 `REQUESTS_CA_BUNDLE`。内置 CA 的私钥是公开的；对于任何共享场景，请用 `run --proxy-setup` 启动服务器以生成它自己的 CA（[TLS](tls.md)）。

### HTTP/2

客户端可以通过 TLS 与服务器使用 HTTP/2。默认情况下服务器以 HTTP/1.1 转发每个请求；两个[配置属性](configuration.md)可以改变这一点：

| 属性 | 默认值 | 作用 |
| --- | --- | --- |
| `forwardProxyHttp2Enabled` | `false` | 通过 HTTP/2 到达的请求以 HTTP/2 转发 |
| `forwardProxyHttp2Upgrade` | `false` | 每次 TLS 转发都向服务提供 HTTP/2，并回退到 HTTP/1.1 |

到服务的 HTTP/2 只通过 TLS 协商；明文 HTTP 总是以 HTTP/1.1 转发。对于在 HTTP/1.1 下会延迟流式响应开头的服务，请开启 `forwardProxyHttp2Upgrade`。

### WebSocket

没有任何 WebSocket 期望匹配的 WebSocket 升级（`Upgrade: websocket`）会通过 `ws` 或 `wss` 中继到真实服务。客户端得到服务的握手响应，
包括其 `Set-Cookie` 标头和协商的子协议，但不含 `Keep-Alive` 和 `Proxy-*` 之类连接级标头；压缩等扩展不会通过中继协商。
之后帧双向流动，直到任一方关闭。服务器记录连接及其帧（文本、二进制、ping、pong、close），每个连接最多 `webSocketProxyMaxRecordedFrames` 帧
（`1000`；`0` 只记录握手）。这适用于明文和 TLS 连接上的 HTTP/1.1 升级。

服务在握手中选择了客户端未提供的子协议时，中继会拒绝：客户端收到 `502`。掩码位错误的帧（客户端的帧应带掩码，服务的帧不应带）
不会被中继：发送方以 `1002`（协议错误）关闭，另一方以 `1001`（离开）关闭。

### 压缩的响应

服务器把客户端的 `Accept-Encoding` 按其顺序和 `q` 值传给服务，但略去它自己无法解压的编码：它能解压 `gzip`、`deflate`、`snappy` 和 `zstd`，不能解压 `br`。
不发送 `Accept-Encoding` 的客户端，服务器也不会替它发送；当它的编码一个都不剩时，向服务请求 `identity`。以上述编码之一压缩的响应会以可读形式录制，
并以解压后的形式传给客户端，不带其 `Content-Encoding` 标头，带上服务的 `Vary` 标头。

### 来自 AI 工具的请求

编码助手和 AI 库会向模型 API 和 MCP 服务器发送 HTTPS 请求；[检查 AI 智能体流量](ai-traffic-inspection.md)介绍了如何让每一个都经过代理。

## 接下来看什么

| 想要 | 阅读 |
| --- | --- |
| 让 HTTP 客户端、JVM 或 macOS 指向代理 | [配置被测系统](configuring-sut.md) |
| 把录制内容变成期望或客户端代码 | [录制与回放](record-and-replay.md) |
| 验证被代理的请求及其得到的响应 | [验证被代理的请求](proxy-verification.md) |
| 检查、导出和分享录制的流量 | [调试被代理的流量](debugging-proxied-traffic.md) |
| 找出慢请求的时间花在了哪里 | [网络延迟](network-latency.md) |
| 在本地运行一个服务并代理其余服务 | [隔离单个服务](isolating-single-service.md) |
| 改变服务器转发的方式：超时、重试、上游代理 | [配置](configuration.md) |
