# 交互式断点

<!-- languages:begin -->
[English](../../../guide/interactive-breakpoints.md) · [Русский](../../ru/guide/interactive-breakpoints.md) · **中文** · [Español](../../es/guide/interactive-breakpoints.md)
<!-- languages:end -->
<!-- translation of docs/guide/interactive-breakpoints.md: 8c349f59cc58 -->

断点会把一次交互扣留在半途：请求在被响应或转发之前，响应在被写出之前，或流中的单个帧。你的测试代码或仪表盘会看到它，然后原样放行、修改它，或结束它。用它来查看集成实际发送了什么，在你选定的时刻把一个正常的应答变成失败，或逐帧单步执行一个流。

示例围绕一个网店展开，其代码读取 `GET /orders/7`，该请求被模拟或转发到订单服务：

```mermaid
sequenceDiagram
    accTitle: 断点暂停响应，直到你的代码做出决定
    accDescr: 你的测试通过回调 WebSocket 注册一个断点；当网店的请求匹配时，mock-server 扣留响应并把它发给你的测试，测试返回要写出的响应。
    participant T as 你的测试
    participant M as mock-server
    participant W as 网店
    T->>M: 打开回调 WebSocket，获得 clientId
    T->>M: PUT /mockserver/breakpoint/matcher, GET /orders/.*, RESPONSE
    W->>M: GET /orders/7
    Note over M: 响应被扣留
    M->>T: 请求和响应
    T-->>M: 要写出的响应，状态改为 503
    M-->>W: 503
```

在注册第一个断点之前，断点处于关闭状态；没有断点时不产生任何开销。

## 暂停响应并修改它

客户端注册一个断点，包含请求匹配器，以及它所暂停的每个阶段的处理器。它在第一个断点时打开回调 WebSocket，并在之后一直保留；服务器每扣留一个匹配的交互，就运行相应的处理器。下面把每个订单响应都变成 `503`，看看网店如何应对：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

String breakpointId = mockServer.addBreakpoint(
    request().withMethod("GET").withPath("/orders/.*"),
    request -> request,                                               // REQUEST: go on unchanged
    (request, response) -> response.withStatusCode(503).withBody("")  // RESPONSE: write this instead
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const breakpointId = await mockServer.addRequestAndResponseBreakpoint(
  { method: 'GET', path: '/orders/.*' },
  (request) => request,
  (request, response) => ({ ...response, statusCode: 503, body: '' }),
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

mock_server = MockServerClient("localhost", 1080)

def fail(request, response):
    response.status_code = 503
    response.body = ""
    return response

breakpoint_id = mock_server.add_request_and_response_breakpoint(
    HttpRequest(method="GET", path="/orders/.*"),
    lambda request: request,
    fail,
)
```

**REST API**

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "method": "GET", "path": "/orders/.*" },
  "phases": ["REQUEST", "RESPONSE"],
  "clientId": "web-shop-debugger"
}'
```

<!-- /tabs -->

REST 调用注册断点，服务器返回 `201` 和它的 `id`：

```json
{
  "id" : "393b38c0-64b5-450d-a79c-88658861d9fb",
  "phases" : [ "REQUEST", "RESPONSE" ],
  "clientId" : "web-shop-debugger"
}
```

不过，对被扣留的交互做出决定只能通过回调 WebSocket 进行，因此 `clientId` 必须指明一个已连接的 WebSocket 客户端，即语言客户端或仪表盘；客户端会自行填入它。其客户端未连接的断点不会暂停任何东西：请求会立即继续。

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "GET", "path": "/orders/7" },
  "httpResponse": { "body": "{\"id\": 7, \"status\": \"shipped\"}" }
}'
curl -s http://localhost:1080/orders/7
```

处理器返回什么，决定接下来发生什么：

| 阶段 | 返回 | 效果 |
| --- | --- | --- |
| `REQUEST` | 原样的请求 | 请求不加更改地被响应或转发 |
| `REQUEST` | 修改后的请求 | 修改后的请求被响应或转发：添加了请求头、重写了请求体 |
| `REQUEST` | 一个响应 | 该响应被原样写出，请求不再继续 |
| `RESPONSE` | 原样或修改后的响应 | 该响应被写出 |

处理器收到的请求在请求头 `X-MockServer-BreakpointId` 中携带匹配的断点的 id，因此拥有多个断点的同一个客户端可以区分它们。

### 哪些交互会停下

匹配器接受期望的请求匹配器的所有字段：方法、路径（正则表达式）、请求头、查询参数、请求体（[创建期望](creating-expectations.md)）。`REQUEST` 和 `RESPONSE` 阶段会暂停被转发或代理的交互、由匹配的期望（`httpResponse`、`httpResponseTemplate`、`httpResponseClassCallback`）作答的交互，以及因没有任何匹配而返回 `404` 的交互。`RESPONSE` 断点扣留一次性写出的响应；流式响应则改为逐帧扣留（[逐帧单步执行流](#逐帧单步执行流)）。

## 只暂停你想要的交互

默认情况下，断点会暂停它匹配的每个交互。有两类条件可以缩小范围，在匹配器上设置。

**跳过最初的几次命中。** `skipCount` 让这么多次匹配先通过，之后断点才开始暂停，适用于第三次重试或循环中的第十次调用。每个断点各自统计命中次数：

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "method": "GET", "path": "/orders/.*" },
  "phases": ["REQUEST"],
  "clientId": "web-shop-debugger",
  "skipCount": 2
}'
```

**只针对某些响应。** 在 `RESPONSE` 阶段，`responseStatusCodeMin` 和 `responseStatusCodeMax`（含边界，可省略任一个）以及 `responseBodyContains`（正则表达式）只暂停满足所有已设条件的响应。它们对其他阶段没有作用，因为那里还没有响应。只在服务器错误时停下：

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/.*" },
  "phases": ["RESPONSE"],
  "clientId": "web-shop-debugger",
  "responseStatusCodeMin": 500
}'
```

客户端通过 REST 调用或仪表盘注册这些条件。服务器无法使用的注册会被以 `400` 和原因拒绝：

```bash status=400
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/.*" },
  "phases": ["RESPONSE"],
  "clientId": "web-shop-debugger",
  "responseStatusCodeMin": 500,
  "responseStatusCodeMax": 400
}'
```

```text
{"error":"'responseStatusCodeMin' must not be greater than 'responseStatusCodeMax'"}
```

其他拒绝情形有：缺少 `clientId`、负的 `skipCount`、不是有效正则表达式的 `responseBodyContains`，以及不存在的阶段（消息中列出存在的四个）。

## 逐帧单步执行流

另外两个阶段每次扣留流中的一帧：

| 阶段 | 扣留 |
| --- | --- |
| `RESPONSE_STREAM` | 服务器发送的每一帧：SSE 事件、HTTP/1.1 分块、gRPC 服务端流消息、WebSocket 或 GraphQL 订阅消息 |
| `INBOUND_STREAM` | 客户端在双向连接上发送的每一帧：WebSocket、GraphQL 订阅、基于 HTTP/2 和 HTTP/3 的 gRPC 双向流 |

它们涵盖转发的流，以及服务器根据期望生成的流。流处理器对每一帧返回五种动作之一：

| 动作 | 效果 |
| --- | --- |
| `CONTINUE` | 该帧不加更改地继续 |
| `MODIFY` | 用给定的 `body` 取代该帧 |
| `DROP` | 该帧被丢弃；另一方永远看不到它 |
| `INJECT` | 该帧继续，其后跟一个带给定 `body` 的额外帧 |
| `CLOSE` | 流在这一帧结束，仍被扣留的帧被丢弃 |

<!-- tabs -->

**Java**

```java
import java.util.EnumSet;
import org.mockserver.mock.breakpoint.BreakpointPhase;
import org.mockserver.serialization.model.StreamFrameDecisionDTO;

String streamBreakpointId = mockServer.addBreakpoint(
    request().withPath("/orders/7/events"),
    EnumSet.of(BreakpointPhase.RESPONSE_STREAM),
    frame -> new StreamFrameDecisionDTO()
        .setCorrelationId(frame.getCorrelationId())
        .setAction("DROP")
);
```

**JavaScript**

```javascript
const streamBreakpointId = await mockServer.addBreakpoint(
  { path: '/orders/7/events' },
  ['RESPONSE_STREAM'],
  null,
  null,
  (frame) => ({ action: 'DROP' }),
);
```

**Python**

```python
stream_breakpoint_id = mock_server.add_breakpoint(
    HttpRequest(path="/orders/7/events"),
    ["RESPONSE_STREAM"],
    stream_frame_handler=lambda frame: {"action": "DROP"},
)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/7/events" },
  "phases": ["RESPONSE_STREAM"],
  "clientId": "web-shop-debugger"
}'
```

<!-- /tabs -->

帧按流的顺序到达和离开：对某一帧的决定要在它之前那一帧被决定之后才生效。当 SSE 或分块流在有帧被扣留时结束，结束会等待该帧的决定，这样客户端仍能收到它。当流失败或其客户端离开时，仍被扣留的帧会被丢弃。对于 gRPC，`MODIFY` 或 `INJECT` 的字节必须是完整的 gRPC 帧（1 字节的压缩标志、4 字节的大端长度、消息）：服务器原样转交它们。

## 通过仪表盘

仪表盘的 **Breakpoints** 面板无需代码就能完成这一切（[仪表盘](dashboard.md)）。它和其他客户端一样是一个回调 WebSocket 客户端，有自己的 `clientId`，并显示它是已连接（绿色）、正在重连（黄色）还是已断开（红色）；它会自动重连，每次失败后等待更久。

- **Matchers** 根据方法、路径模式、阶段、**Skip count** 以及 **Min status** 和 **Max status** 范围注册断点，并列出、移除和清除断点。它的范围框接受 Traffic 搜索的运算符（`method:POST path:/orders/* status:>=500`）；**Apply scope** 据此填写表单，`status:` 运算符会把阶段设为仅响应，因为状态只有在有响应时才存在。
- **Live Exchanges** 在每个被扣留的请求或响应到达时显示它，带有 **Continue**、**Modify**（以 JSON 编辑）按钮，对于请求还有 **Abort**，它会直接向网店返回 `503`，不再继续。
- **Live Streams** 显示每个被扣留的帧，包括其方向、流、序号和解码后的预览，带有 **Continue**、**Modify**、**Drop**、**Inject** 和 **Close** 按钮。

## 决定如何传递

每个客户端和仪表盘都连接一次回调 WebSocket `/_mockserver_callback_websocket`，即对象回调所用的那一个，并获得一个 `clientId`。断点属于注册它的客户端，它扣留的交互只发给该客户端，因此多个客户端可以并行调试。被扣留的请求或响应作为请求（在 `RESPONSE` 阶段还带上响应）发给客户端，客户端以请求或响应作答，如[上面](#暂停响应并修改它)的表格所示。

被扣留的帧以 `PausedStreamFrameDTO` 发送：

| 字段 | 含义 |
| --- | --- |
| `correlationId` | 该帧独有；应答会重复它 |
| `streamId` | 同一个流或连接的所有帧都相同 |
| `sequenceNumber` | 该帧在其流中的位置，从 `0` 开始 |
| `direction` | `OUTBOUND`（发往客户端）或 `INBOUND`（来自客户端） |
| `phase` | `RESPONSE_STREAM` 或 `INBOUND_STREAM` |
| `body` | 帧的字节，Base64 编码（RFC 4648，无换行）：gRPC 帧带长度前缀，WebSocket 文本或二进制，SSE 为 UTF-8 文本 |
| `requestMethod`, `requestPath` | 打开该流的请求，已知时给出 |
| `breakpointId` | 匹配的断点 |

客户端以 `StreamFrameDecisionDTO` 作答：相同的 `correlationId`、上述五种之一的 `action`，以及 `MODIFY` 和 `INJECT` 所需的 Base64 `body`。

### 服务器何时放行被扣留的项

客户端可以要求在服务器未等到其决定就结束扣留时得到通知：它在打开 WebSocket 时声明 `breakpointReleased` 能力，放在 `X-MockServer-Capabilities` 请求头或 `capabilities` 查询参数中（`/_mockserver_callback_websocket?capabilities=breakpointReleased`），与其他以逗号分隔的名称并列。随后服务器会为每个这样的项向它发送一个 `BreakpointReleasedDTO`：

| 字段 | 含义 |
| --- | --- |
| `correlationId` | 所涉及的被扣留的请求、响应或帧 |
| `reason` | `TIMEOUT`：在 `breakpointTimeoutMillis` 内没有收到决定，该项被原样放行；`STREAM_ENDED`：被扣留的帧所属的流已结束，该帧被丢弃 |
| `message` | 同样的意思用文字表述，例如 `The paused request was not resolved within the breakpoint timeout (1000 ms), so MockServer continued it unchanged.` |

客户端之后针对该 `correlationId` 发送的决定会被忽略。未声明该能力的客户端不会收到任何东西，该项在那里仍然显示为可处理。

## 限制

- **时间。** 在 `breakpointTimeoutMillis`（默认 30 秒）内无人决定的交互或帧会原样继续，之后发来的决定会被忽略。提出请求的客户端会被告知（[服务器何时放行被扣留的项](#服务器何时放行被扣留的项)）。
- **数量。** 所有阶段合计，同一时间最多扣留 `breakpointMaxHeld`（默认 `50`）个交互和帧；超过之后，新的匹配会直接继续而不暂停。
- **断开连接。** 客户端的 WebSocket 关闭时，服务器会移除它的断点，并放行为它扣留的一切。
- **线程。** 扣留一个交互不会阻塞服务器的任何线程；其他流量照常处理。
- **生命周期。** 断点持续到它被移除、其客户端断开连接，或服务器被重置为止。
- **PHP。** PHP 客户端没有断点：它没有可接收被扣留交互的 WebSocket。

## 参考

| 端点 | 请求体 | 应答 |
| --- | --- | --- |
| `PUT /mockserver/breakpoint/matcher` | `httpRequest`、`phases`、`clientId`，以及可选的 `skipCount`、`responseStatusCodeMin`、`responseStatusCodeMax`、`responseBodyContains` | `201`，附带断点及其 `id`；`400`，附带原因 |
| `GET` 或 `PUT /mockserver/breakpoint/matchers` | 无 | `200`，`{"matchers": [...]}`，每项带有注册时的字段 |
| `PUT /mockserver/breakpoint/matcher/remove` | `{"id": "..."}` | `200`，`{"status": "removed", "id": "..."}`；未知 id 为 `404` |
| `PUT /mockserver/breakpoint/matcher/clear` | 无 | `200`，`{"status": "cleared", "count": 4}`，即被移除的数量 |

列出并清除本页注册的断点：

```bash
curl -s http://localhost:1080/mockserver/breakpoint/matchers
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher/clear
```

客户端有 `listBreakpointMatchers()`、`removeBreakpointMatcher(id)` 和 `clearBreakpointMatchers()`（Python 和 Ruby 中是 `list_breakpoint_matchers` 等）。

| 属性 | 环境变量 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | `30000` | 交互或帧等待决定多久，之后原样继续。 |
| `breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | `50` | 同时最多可以扣留多少交互和帧。 |

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 查看经过的每个请求和响应 | [仪表盘](dashboard.md) |
| 每次都用自己的代码响应请求，而不只是在调试时 | [创建期望](creating-expectations.md) |
| 让故障随机或按规则发生 | [混沌测试](chaos-testing.md) |
