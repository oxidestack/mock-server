# 日志与调试

<!-- languages:begin -->
[English](../../../guide/debugging.md) · [Русский](../../ru/guide/debugging.md) · **中文** · [Español](../../es/guide/debugging.md)
<!-- languages:end -->
<!-- translation of docs/guide/debugging.md: d37090a88949 -->

当测试没有得到预期的应答时，服务器可以告诉你它持有什么、看到了什么：它拥有的期望、它收到的请求及其应答、日志、计数器和配置。
本页说明如何在测试中或用 `curl` 读取其中每一项，以及如何设置日志级别。

- 没有匹配任何期望的请求：[匹配故障排查](../../../guide/troubleshooting-matching.md)逐步说明。
- 其他任何症状（`502`、TLS 失败、空白的仪表盘）：[故障排查](troubleshooting.md)给出第一步。
- 想看而不是调用：[仪表盘](dashboard.md)实时显示日志、期望和请求。

## 本页的示例

示例沿用[快速入门](../../../guide/getting-started.md)中的库存服务：一个针对商品 42 的期望，以及两个请求，一个会被应答，一个不会。

```bash status=201,200,404
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "inventory-42",
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "httpResponse": {"statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}"},
  "metadata": {"owner": "team-inventory"}
}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null http://localhost:1080/inventory/41
```

客户端示例使用一个只创建一次的客户端：

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.log.model.LogEntry;
import org.mockserver.mock.Expectation;
import org.mockserver.mock.ExpectationFilter;
import org.mockserver.model.Format;
import org.mockserver.model.HttpRequest;
import org.mockserver.model.LogEventRequestAndResponse;
import static org.mockserver.model.HttpRequest.request;

MockServerClient client = new MockServerClient("localhost", 1080);
```

**JavaScript**

```javascript
const client = require('mockserver-client').mockServerClient("localhost", 1080);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/status
```

<!-- /tabs -->

## 可以检索什么

除指标和配置之外，其余都来自带 `type` 的 `PUT /mockserver/retrieve`；它的请求体是可选的请求匹配器，只返回匹配请求对应的条目。

| 内容 | 请求 | Java 客户端 | 返回 |
| --- | --- | --- | --- |
| [活动期望](#检索活动期望) | `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` | `retrieveActiveExpectations(...)` | 期望，按匹配顺序 |
| [已记录的期望](#检索已记录的期望) | `PUT /mockserver/retrieve?type=RECORDED_EXPECTATIONS` | `retrieveRecordedExpectations(...)` | 由被代理的流量生成的期望 |
| [已记录的请求](#检索已记录的请求) | `PUT /mockserver/retrieve?type=REQUESTS` | `retrieveRecordedRequests(...)` | 请求 |
| [请求和响应](#检索已记录的请求和响应) | `PUT /mockserver/retrieve?type=REQUEST_RESPONSES` | `retrieveRecordedRequestsAndResponses(...)` | 请求与响应的配对，或 HAR |
| [日志](#检索已记录的日志) | `PUT /mockserver/retrieve?type=LOGS` | `retrieveLogMessagesArray(...)` | 日志消息 |
| [指标](#检索指标) | `PUT /mockserver/retrieve?type=METRICS`、`GET /mockserver/metrics` | `retrieveMetrics()` | JSON 形式的计数；Prometheus 文本 |
| [配置](#检索与更新配置) | `GET /mockserver/configuration` | `retrieveConfiguration()` | JSON |

- **按期望 id。** 用请求体 `{"id": "inventory-42"}`（或客户端的 `...ById` 方法）代替请求匹配器来缩小结果，
  与[清除](clearing-and-resetting.md)或[验证](../../../guide/verification.md)时一样：
  `ACTIVE_EXPECTATIONS` 只返回该期望，其他类型则返回它所匹配请求的条目。
  未知的 id 会得到 `400` 应答，内容为 `No expectation found with id ...`。
- **大小。** 检索结果在内存中整体构建，并且比其中包含的请求体大得多：一个请求体在一条日志条目中出现多次，
  每个不可打印的文本字节占六个字符。用更窄的匹配器少检索一些，[清除](clearing-and-resetting.md)日志，或者少保留一些：
  [`maxLogEntries`](configuration.md)、
  [`maxEventLogSizeInBytes`](configuration.md)或
  [`maxLoggedBodyBytes`](configuration.md)。非常大的检索可能占用容器允许的全部内存。
- **格式。** `format=` 选择形式：`JSON`（默认）、`LOG_ENTRIES`（日志的结构化条目）、`HAR`（请求和响应），
  或者用于期望的某种编程语言（[以代码形式](#以代码形式)）。

## 检索活动期望

服务器据以应答的期望，按它尝试的顺序排列：优先级最高的在前，同级则最早的在前。

### 全部，或某个请求对应的期望

<!-- tabs -->

**Java**

```java
Expectation[] all = client.retrieveActiveExpectations(null);
Expectation[] forItem42 = client.retrieveActiveExpectations(request().withMethod("GET").withPath("/inventory/42"));
Expectation[] byId = client.retrieveActiveExpectationsById("inventory-42");
```

**JavaScript**

```javascript
client.retrieveActiveExpectations({}).then(console.log);
client.retrieveActiveExpectations({method: "GET", path: "/inventory/42"}).then(console.log);
client.retrieveActiveExpectationsById("inventory-42").then(console.log);
```

**Python**

```python
all_expectations = client.retrieve_active_expectations()
for_item_42 = client.retrieve_active_expectations(HttpRequest(method="GET", path="/inventory/42"))
by_id = client.retrieve_active_expectations_by_id("inventory-42")
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS' \
  -d '{"method": "GET", "path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS' -d '{"id": "inventory-42"}'
```

<!-- /tabs -->

请求匹配器返回每一个其匹配器能匹配该请求的期望，通常不止一个；id 则恰好返回一个。

### 按元数据、未使用，或逐页

查询参数可进一步缩小 `ACTIVE_EXPECTATIONS` 的范围；期望必须通过给出的所有条件：

- `metadataKey`，配合 `metadataValue` 或 `metadataJsonPath`：[元数据](creating-expectations.md)匹配的期望。
  文本值按文本比较，其他值按 JSON 比较。
- `unmatched=true`：自创建或上次修改以来没有任何请求匹配过的期望，用来找出测试不再使用的模拟。每台服务器各自计数。
- `offset` 和 `limit`：取一页。只要期望没有变化，顺序（先优先级，后存在时间）就保持不变。
  `RECORDED_EXPECTATIONS` 也接受它们，顺序为请求到达的顺序。

<!-- tabs -->

**Java**

```java
Expectation[] owned = client.retrieveActiveExpectationsByMetadata("owner", "team-inventory");
Expectation[] unused = client.retrieveUnmatchedExpectations();
Expectation[] secondPage = client.retrieveActiveExpectations(null,
    ExpectationFilter.expectationFilter().withOffset(50).withLimit(50));
Expectation[] recordedPage = client.retrieveRecordedExpectations(null, 50, 50);
```

**JavaScript**

```javascript
client.retrieveActiveExpectationsByMetadata("owner", "team-inventory").then(console.log);
client.retrieveUnmatchedExpectations().then(console.log);
client.retrieveActiveExpectations({}, {offset: 50, limit: 50}).then(console.log);
client.retrieveRecordedExpectations({}, 50, 50).then(console.log);
```

**Python**

```python
from mockserver.models import ExpectationFilter

owned = client.retrieve_active_expectations_by_metadata("owner", "team-inventory")
unused = client.retrieve_unmatched_expectations()
second_page = client.retrieve_active_expectations(None, ExpectationFilter().with_offset(50).with_limit(50))
recorded_page = client.retrieve_recorded_expectations(None, offset=50, limit=50)
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&metadataKey=owner&metadataValue=team-inventory'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&unmatched=true'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&offset=50&limit=50'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&offset=50&limit=50'
```

<!-- /tabs -->

### 以代码形式

`format=JAVA` 把期望转成能重新创建它们的代码，可以直接粘贴进测试：

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=JAVA' \
  -d '{"path": "/inventory/42"}'
```

```text
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("GET")
                .withPath("/inventory/42"),
        Times.unlimited(),
        TimeToLive.unlimited(),
        0
)
.withId("inventory-42")
.withMetadata("owner", "team-inventory")
.respond(
        response()
                .withStatusCode(200)
                .withBody("{\"sku\":\"42\",\"inStock\":7}")
);
```

其他语言，对活动期望和已记录的期望都适用：

| `format=` | 生成的代码 | 每个期望变成 |
| --- | --- | --- |
| `JAVA` | Java 客户端 | 一条 `when(...).respond(...)` 链 |
| `JAVASCRIPT` | Node 客户端（`mockserver-client`） | 一次带其 JSON 的 `mockAnyResponse(...)` 调用 |
| `PYTHON` | Python 客户端（`mockserver`） | 一次 `client.upsert(...)` 调用 |
| `GO` | Go 客户端（`mockserver-client-go`） | 一次 `client.Upsert(...)` 调用 |
| `CSHARP` | .NET 客户端（`MockServer.Client`） | 一次 `client.Upsert(...)` 调用 |
| `RUBY` | Ruby 客户端（`mockserver-client`） | 一次 `client.upsert(...)` 调用 |
| `RUST` | Rust crate（`mockserver-client`） | 一次 `client.upsert(...)` 调用 |
| `PHP` | PHP 客户端（`mock-server/mockserver-client`） | 一次 `$client->upsertExpectation(...)` 调用 |
| `JSON` | 任何客户端，或 `PUT /mockserver/expectation` | 作为 JSON 的期望（默认） |

在各客户端中：Java 的 `retrieveActiveExpectations(matcher, Format.JAVA)` 和
`retrieveRecordedExpectations(matcher, Format.PYTHON)` 以字符串形式返回代码；Node 客户端有
`retrieveExpectationsAsCode("java", matcher)` 和 `retrieveRecordedExpectationsAsCode(...)`；Python 客户端有
`retrieve_expectations_as_code("java", request)` 和 `retrieve_recorded_expectations_as_code(...)`。

## 检索已记录的期望

服务器代理的每个请求，无论是通过[转发动作](../../../guide/forward-actions.md)还是作为代理，都会连同它得到的响应一起记录下来，
并可以读回为以同样方式应答的期望：这是为真实系统构建模拟的快捷办法（[录制与回放](../../../guide/record-and-replay.md)）。
它们按记录的顺序返回。

<!-- tabs -->

**Java**

```java
Expectation[] recorded = client.retrieveRecordedExpectations(request().withPath("/inventory/42"));
String asJava = client.retrieveRecordedExpectations(request().withPath("/inventory/42"), Format.JAVA);
```

**JavaScript**

```javascript
client.retrieveRecordedExpectations({path: "/inventory/42"}).then(console.log);
client.retrieveRecordedExpectationsAsCode("javascript", {path: "/inventory/42"}).then(console.log);
```

**Python**

```python
recorded = client.retrieve_recorded_expectations(HttpRequest(path="/inventory/42"))
as_python = client.retrieve_recorded_expectations_as_code("python", HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=PYTHON' \
  -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

检索时已记录的期望隐藏、合并或提取什么，由
[`redactSecretsInRecordedExpectations`](configuration.md)、
[`deduplicateRecordedExpectations`](configuration.md)、
[`templatizeRecordedValues`](configuration.md)和
[`recordedBodyFilesDirectory`](configuration.md)设定。

## 检索已记录的请求

服务器收到的每个请求都会被记录，无论是由期望应答、被代理，还是没有任何匹配。它们按到达的顺序返回：

<!-- tabs -->

**Java**

```java
HttpRequest[] all = client.retrieveRecordedRequests(null);
HttpRequest[] forItem42 = client.retrieveRecordedRequests(request().withPath("/inventory/42"));
String asJava = client.retrieveRecordedRequests(request().withPath("/inventory/42"), Format.JAVA);
```

**JavaScript**

```javascript
client.retrieveRecordedRequests({}).then(console.log);
client.retrieveRecordedRequests({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
all_requests = client.retrieve_recorded_requests()
for_item_42 = client.retrieve_recorded_requests(HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUESTS' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

```text
[ {
  "headers" : {
    "content-length" : [ "0" ],
    "Accept" : [ "*/*" ],
    "User-Agent" : [ "curl/8.7.1" ],
    "Host" : [ "localhost:1080" ]
  },
  "keepAlive" : true,
  "method" : "GET",
  "path" : "/inventory/42",
  "protocol" : "HTTP_1_1",
  "secure" : false,
  ...
} ]
```

`format=JAVA` 把请求返回为构建它们的 Java 代码，便于写验证。

## 检索已记录的请求和响应

同样的请求，每个都附上服务器发出的响应，按到达的顺序排列；`format=HAR` 把它们返回为浏览器开发者工具和 HAR 查看器能打开的
HTTP Archive。

<!-- tabs -->

**Java**

```java
LogEventRequestAndResponse[] pairs = client.retrieveRecordedRequestsAndResponses(request().withPath("/inventory/42"));
String har = client.retrieveRecordedRequestsAndResponses(request().withPath("/inventory/42"), Format.HAR);
```

**JavaScript**

```javascript
client.retrieveRecordedRequestsAndResponses({path: "/inventory/42"}).then(console.log);
client.retrieveRecordedRequestsAndResponsesAsHar({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
import requests

pairs = client.retrieve_recorded_requests_and_responses(HttpRequest(path="/inventory/42"))
# Python 客户端没有 HAR 方法：请直接调用 REST API
har = requests.put("http://localhost:1080/mockserver/retrieve",
                   params={"type": "REQUEST_RESPONSES", "format": "HAR"},
                   json={"path": "/inventory/42"}).text
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

## 请求转发耗时

被转发或被代理的响应带有一个 `timing` 对象，让你看到上游的时间花在了哪里：

| 字段 | 度量 |
| --- | --- |
| `connectionTimeInMillis` | 与上游建立连接，包括其 TLS 握手 |
| `timeToFirstByteInMillis` | 从发送请求到响应的第一个字节：连接加上上游的处理 |
| `totalTimeInMillis` | 从发送请求到收到整个响应 |
| `requestStartedMillis`、`connectionEstablishedMillis`、`responseReceivedMillis` | 上述各项所度量的时刻，自 Unix 纪元起的毫秒数 |

它位于日志的 `FORWARDED_REQUEST` 条目中（`PUT /mockserver/retrieve?type=LOGS&format=LOG_ENTRIES`），
HAR 导出会把它转成每个条目的 `timings`；`REQUEST_RESPONSES` 的请求与响应配对不带它。一个精简的条目：

```jsonc
{
  "type": "FORWARDED_REQUEST",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": "...",
    "timing": {
      "requestStartedMillis": 1796144352961,
      "connectionEstablishedMillis": 1796144352976,
      "responseReceivedMillis": 1796144353103,
      "connectionTimeInMillis": 15,
      "timeToFirstByteInMillis": 85,
      "totalTimeInMillis": 142
    }
  }
}
```

[网络延迟](../../../guide/network-latency.md)使用这些字段、慢请求标志和延迟直方图来找出缓慢的上游。

## 转发失败的原因（502 Bad Gateway）

当服务器从它转发或代理的上游得不到响应时，它会应答 `502 Bad Gateway`，响应体说明原因以及该改什么；
该请求的日志条目和[仪表盘](dashboard.md)显示同样的文字。对于无法建立的连接，响应体从不写出上游的主机或地址。

| 响应体开头 | 发生了什么 | 该改什么 |
| --- | --- | --- |
| `upstream host name could not be resolved` | 该主机名在服务器所在的位置无法解析 | 拼写，以及服务器的 DNS、hosts 文件或容器网络 |
| `upstream refused the connection` | 该端口上没有任何监听 | 启动上游，或更正端口 |
| `connection to the upstream timed out` | 在 [`socketConnectionTimeout`](configuration.md) 内没有连上 | 防火墙、路由、VPN 或必需的代理；或提高超时。仅因 `Host` 指向另一台服务器而被代理的请求，只等待一秒 |
| `upstream address could not be reached` | 到上游没有网络路由 | 地址，以及所需的网络、VPN 或代理 |
| `upstream proxy set by forwardHttpProxy could not be reached`（或 `forwardHttpsProxy`、`forwardSocksProxy`） | 无法连上上游代理；没有联系上游 | 启动该代理，或更正对应的属性 |
| `upstream closed the pooled keep-alive connection` | 上游在未应答请求的情况下关闭了一个被复用的连接，而该请求（例如 `POST`）服务器不会发送两次（`GET` 会在新连接上重发） | 把 [`forwardConnectionPoolIdleTimeoutMillis`](configuration.md) 设为低于上游的 keep-alive 超时，或关闭[连接池](configuration.md)；上游也可能为了拒绝某个请求而关闭，例如请求头过大 |
| `the forward's target is the address MockServer received the request on`（单独出现，或跟在另一原因之后） | 转发可能指向了服务器自己 | 把它指向真正的上游 |
| `MockServer ran out of local ports or open files` | 无法再打开连接，通常是因为某个转发指回了服务器 | 检查转发的主机和端口；否则减少并发转发，或调高打开文件数限制 |
| `TLS with the upstream failed` | TLS 握手失败 | [HTTPS 与 TLS](../../../guide/tls.md) |

来自上游的 HTTP/2 错误或无法解码的响应，也以同样的方式给出名称。响应体为空表示服务器无法归类的失败：
把 [`logLevel`](configuration.md) 设为 `TRACE` 即可看到它。MCP 工具 `explain_forward_failure`
向 AI 助手提供同样的原因（[MCP 工具](../../../guide/mcp-tools.md)）。

## 检索已记录的日志

服务器记录它所采取的每一步：创建的期望，[匹配](../../../guide/request-matchers.md)或未匹配的请求，运行的动作
（[响应](../../../guide/response-actions.md)、[转发](../../../guide/forward-actions.md)、回调、[错误](../../../guide/error-actions.md)），返回的响应，清除和重置。
代理时，`FORWARDED_REQUEST` 条目同时包含它发出的请求和得到的响应。

<!-- tabs -->

**Java**

```java
String[] all = client.retrieveLogMessagesArray(null);
String[] forItem42 = client.retrieveLogMessagesArray(request().withPath("/inventory/42"));
LogEntry[] entries = client.retrieveLogEntries(request().withPath("/inventory/42"));
```

**JavaScript**

```javascript
client.retrieveLogMessages({}).then(console.log);
client.retrieveLogMessages({path: "/inventory/42"}).then(console.log);
```

**Python**

```python
all_messages = client.retrieve_log_messages()
for_item_42 = client.retrieve_log_messages(HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS' -d '{"path": "/inventory/42"}'
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES' -d '{"path": "/inventory/42"}'
```

<!-- /tabs -->

消息按记录的顺序返回，为以 `------------------------------------` 行分隔的文本，或在使用 `format=LOG_ENTRIES` 时为带 `type` 的结构化条目。
不带匹配器或使用 `{}` 时，返回所有消息，包括 DNS 和二进制请求的；设置了任何字段的匹配器，则返回匹配请求的消息，
以及与任何请求都无关的消息。

## 检索指标

启用 [`metricsEnabled`](configuration.md) 后，服务器会统计请求、匹配、动作和 WebSocket 连接。
`PUT /mockserver/retrieve?type=METRICS` 以一个 JSON 对象返回这些计数（指标关闭时为 `{}`），
`GET /mockserver/metrics` 返回完整的 Prometheus 序列（[可观测性](../../../guide/observability.md)）。

<!-- tabs -->

**Java**

```java
String metrics = client.retrieveMetrics();
```

**JavaScript**

```javascript
client.retrieveMetrics().then(console.log);
```

**Python**

```python
metrics = client.retrieve_metrics()
```

**REST API**

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=METRICS'
```

<!-- /tabs -->

## 检索与更新配置

`GET /mockserver/configuration` 返回正在使用的配置；带若干属性的 `PUT` 会修改这些属性，其余保持不变
（[配置](configuration.md)）。

<!-- tabs -->

**Java**

```java
String configuration = client.retrieveConfiguration();
client.updateConfiguration("{\"logLevel\": \"DEBUG\", \"maxExpectations\": 5000}");
```

**JavaScript**

```javascript
client.retrieveConfiguration().then(console.log);
client.updateConfiguration({logLevel: "DEBUG", maxExpectations: 5000}).then(console.log);
```

**Python**

```python
configuration = client.retrieve_configuration()
client.update_configuration('{"logLevel": "DEBUG", "maxExpectations": 5000}')
```

**REST API**

```bash
curl -s -o /dev/null http://localhost:1080/mockserver/configuration
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevel": "DEBUG", "maxExpectations": 5000}'
```

<!-- /tabs -->

## 日志

与服务器的每次交互都会被记录，这往往是查明测试为何失败的最快办法。[日志级别](configuration.md)决定记录多少：

| 级别 | 增加 |
| --- | --- |
| `WARN` | 错误和问题 |
| `INFO` | 每次交互：创建的期望、匹配或未匹配的请求、清除、验证 |
| `DEBUG` | 每个匹配器的结果，例如哪个请求头匹配失败 |
| `TRACE` | 底层细节，以及通常不算作错误的失败；内容繁多，但在复杂的匹配器（JSON Schema）无法匹配时很有用 |

`OFF` 关闭日志：`-Dmockserver.logLevel=OFF` 或 `MOCKSERVER_LOG_LEVEL=OFF`。级别可以在服务器运行时更改
（[上文](#检索与更新配置)）。服务器写出的一切都遵循它：没有其他库的日志器需要调整，日志配置文件
（`logback.xml`、`java.util.logging` 属性）也不会被读取。`RUST_LOG` 按目标过滤控制台，
[`logLevelOverrides`](configuration.md)按类别设置级别。

### 命令行与容器中

```bash nocheck
mock-server run -p 1080 -l DEBUG
mock-server run -p 1080 -Dmockserver.logLevel=DEBUG
docker run -d --rm -p 1080:1080 -e MOCKSERVER_LOG_LEVEL=DEBUG quay.io/oxidestack/mock-server:9.2.1
```

`-logLevel DEBUG` 配合 `-serverPort 1080` 也可以。每条控制台日志行包含 UTC 时间戳、级别、目标和端口（[运维](operations.md)）。

### 在 Java 测试中

通过 [Java 启动器](../../../java-launcher.md)、[JUnit 4 规则](../../../guide/running.md)、[JUnit 5 扩展](../../../guide/running.md)和
[`ClientAndServer`](../../../guide/running.md)，服务器作为一个进程启动。它的日志就是它的控制台，启动器会把它复制到测试 JVM 的标准输出，
或追加到 `mockServer.log` 系统属性所指定的文件；它的级别是 `mockserver.logLevel`，与每个 `mockserver.*` 属性一样会被传递下去：

```text
-Dmockserver.logLevel=DEBUG -DmockServer.log=target/mock-server.log
```

在测试 JVM 中运行的客户端类通过 SLF4J 记录日志，所以由你项目的日志配置来配置它们：

- 项目中有 SLF4J 提供者（Logback、Log4j 2 的 `log4j-slf4j2-impl`、`slf4j-simple`）时，它们通过该提供者记录；
- 没有时，SLF4J 会打印 `No SLF4J providers were found`，它们什么也不记录。请添加一个提供者，例如
  `org.slf4j:slf4j-jdk14:2.0.17`，并照常配置（该提供者用 `-Djava.util.logging.config.file=...`）。

打包了依赖的 `-no-dependencies` 构件会在 JVM 内部启动服务器，不能与启动器配合使用。

### 原始网络流量

[`logRawNetworkTraffic`](configuration.md)被接受但不写出任何内容：要准确看到客户端发送了什么，
请检索[已记录的请求](#检索已记录的请求)或日志的 `LOG_ENTRIES`，或者在服务器之外用 `tcpdump` 或放在它前面的代理来抓取流量。

### 其他启动器

Maven 插件以及 `mockserver-node` npm 模块和 Grunt 任务启动的是另一个服务器，而不是这一个：请按[运行服务器](../../../guide/running.md)所述启动本服务器，
并用 `MOCKSERVER_LOG_LEVEL` 或 `-l` 设置其级别。
