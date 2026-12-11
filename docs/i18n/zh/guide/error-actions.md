# 错误与断开的连接

<!-- languages:begin -->
[English](../../../guide/error-actions.md) · [Русский](../../ru/guide/error-actions.md) · **中文** · [Español](../../es/guide/error-actions.md)
<!-- languages:end -->
<!-- translation of docs/guide/error-actions.md: a0a40df79246 -->

错误动作 `httpError` 用合法响应之外的东西来回答匹配的请求：关闭连接、TCP 重置、被重置的 HTTP/2 或 HTTP/3 流，或不是 HTTP 的字节。用它来测试被测代码能否应对在状态码层面之下失败的依赖：它的重试、超时和错误消息。对于错误状态（`500`、`503`），请使用普通的[响应](response-actions.md)；对于整个服务范围的故障，请使用[混沌测试](chaos-testing.md)。

示例会弄坏[快速入门](getting-started.md)中的库存服务，`GET /inventory/42`。

## 关闭连接

`dropConnection` 不作答直接关闭连接。客户端看到连接结束，没有收到任何响应：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpError.error;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/42"))
    .error(error().withDropConnection(true));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ path: '/inventory/42' })
  .error({ dropConnection: true });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpError

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/42")
).error(
    HttpError(drop_connection=True)
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpError": { "dropConnection": true }
}'
```

<!-- /tabs -->

```bash
curl -sS http://localhost:1080/inventory/42 || echo "curl failed with exit code $?"
```

```text
curl: (52) Empty reply from server
```

加上 `delay`（固定值，或[从分布中抽取](response-actions.md)），先让连接保持打开，就像一个先挂起、最后放弃的服务那样。超时更短的客户端会在关闭之前就放弃：

```json expectation
{
  "httpRequest": { "path": "/inventory/7" },
  "httpError": { "dropConnection": true, "delay": { "timeUnit": "SECONDS", "value": 5 } }
}
```

## 重置连接

`resetConnection` 以 TCP 重置作答，就像崩溃的服务器或中止连接的负载均衡器那样。客户端看到的是“connection reset by peer”（`ECONNRESET`），而不是流的结束：

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/9" },
  "httpError": { "resetConnection": true }
}'
curl -sS http://localhost:1080/inventory/9 || echo "curl failed with exit code $?"
```

```text
curl: (56) Recv failure: Connection reset by peer
```

| 协议 | 会发生什么 |
| --- | --- |
| HTTP/1.1，无论是否使用 TLS | 连接被重置，事先没有 TLS 关闭消息 |
| HTTP/2 | 整条 TCP 连接被重置，所以该连接上的其他请求也会失败；若只想让一个请求失败，请使用 [`streamError`](#重置单个-http2-或-http3-流) |
| HTTP/3 | QUIC 运行在没有重置机制的 UDP 之上：QUIC 连接会立即以 `H3_INTERNAL_ERROR` 关闭 |
| 服务器的代理（HTTPS `CONNECT` 隧道或 SOCKS） | 客户端到服务器的自身连接被重置 |

`resetConnection` 优先于 `streamError` 和 `dropConnection`。与它同时设置的 `responseBytes` 会先被写出，但重置会丢弃客户端尚未读取的内容，所以它们可能根本到不了。WireMock 的 `CONNECTION_RESET_BY_PEER` 故障会被[导入](importing-expectations.md)为 `resetConnection`。

## 发送不是响应的字节

以 base64 给出的 `responseBytes` 会原样写入连接，取代响应：被截断的响应、格式错误的状态行、随机字节。下面这个承诺了 100 字节的主体，却只发送 4 字节，然后关闭连接：

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/export" },
  "httpError": {
    "responseBytes": "SFRUUC8xLjEgMjAwIE9LDQpDb250ZW50LUxlbmd0aDogMTAwDQoNCjQyLDM=",
    "dropConnection": true
  }
}'
curl -sS http://localhost:1080/inventory/export || echo "curl failed with exit code $?"
```

```text
42,3
curl: (18) transfer closed with 96 bytes remaining to read
```

没有 `dropConnection` 时，连接在这些字节之后保持打开，之后像任何空闲连接一样被关闭；其上之后的请求照常得到回答。通过服务器的 `CONNECT` 或 SOCKS 代理访问服务器的客户端会收到同样的字节。原始字节只能走 HTTP/1.1：HTTP/2 上的请求收不到它们，其流得不到任何回答；若带有 `dropConnection`，则只重置那一条流。

## 重置单个 HTTP/2 或 HTTP/3 流

`streamError` 只重置匹配请求的那条流，使用给定的错误码：HTTP/2 的 `RST_STREAM`，或 HTTP/3 的 `RESET_STREAM`。同一连接上的其他请求照常继续。在没有流的 HTTP/1.1 上，则像 `dropConnection` 一样改为关闭连接。`streamError` 优先于 `dropConnection`。

```json expectation
{
  "httpRequest": { "path": "/inventory/42/history" },
  "httpError": { "streamError": 7 }
}
```

| 协议 | 名称 | 代码 |
| --- | --- | --- |
| HTTP/2 | `NO_ERROR` | 0 |
| HTTP/2 | `PROTOCOL_ERROR` | 1 |
| HTTP/2 | `INTERNAL_ERROR` | 2 |
| HTTP/2 | `REFUSED_STREAM` | 7 |
| HTTP/2 | `CANCEL` | 8 |
| HTTP/2 | `ENHANCE_YOUR_CALM` | 11 |
| HTTP/2 | `HTTP_1_1_REQUIRED` | 13 |
| HTTP/3 | `H3_INTERNAL_ERROR` | 258 (`0x102`) |
| HTTP/3 | `H3_REQUEST_REJECTED` | 267 (`0x10b`) |
| HTTP/3 | `H3_REQUEST_CANCELLED` | 268 (`0x10c`) |

## 在上传结束之前作答

若要在客户端仍在发送主体时就作答并关闭连接，就像拒绝大文件上传的服务器那样，请在请求匹配器上设置 `respondBeforeBody`，并以响应或错误作答（[请求匹配器](request-matchers.md)）。

## 参考

| `httpError` 的字段 | 作用 |
| --- | --- |
| `dropConnection` | 关闭连接（或者在 HTTP/2 上带有 `responseBytes` 时，重置该流） |
| `resetConnection` | 重置 TCP 连接；优先于其他字段 |
| `responseBytes` | 以 base64 给出的字节，取代响应写出；仅限 HTTP/1.1 |
| `streamError` | 以此错误码重置请求的 HTTP/2 或 HTTP/3 流；优先于 `dropConnection` |
| `delay` | 在做以上任何事之前先等待 |

在 Java 中：`error().withDropConnection(true)`、`.withResetConnection(true)`、`.withResponseBytes(bytes)`、
`.withStreamError(code)`、`.withDelay(...)`；在 Python 中 `HttpError(drop_connection=..., reset_connection=...,
response_bytes=..., stream_error=..., delay=...)`。
