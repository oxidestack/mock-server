# 混沌测试

<!-- languages:begin -->
[English](../../../guide/chaos-testing.md) · [Русский](../../ru/guide/chaos-testing.md) · **中文** · [Español](../../es/guide/chaos-testing.md)
<!-- languages:end -->
<!-- translation of docs/guide/chaos-testing.md: 71efcb996d54 -->

混沌测试会故意破坏一个依赖，让你看到代码在它失败时的表现：重试、降级、打开熔断器，或者向用户显示一条有用的消息。mock-server 可以破坏它给出的任何响应，无论是模拟的还是从真实服务转发的，
并且按真实服务出故障的方式来破坏：错误状态码、迟到的响应、被丢弃的连接、被截断或被弄乱的响应体、一点点渗出的响应体、限流、会自行恢复的中断。它还可以破坏整个主机、gRPC 服务和原始 TCP 连接，
把一次定时实验分成若干阶段运行，并告诉你服务级别目标是否得到满足。

本页的示例破坏一个库存服务，被测代码以 `GET /inventory/<sku>` 调用它，与[快速入门](../../../guide/getting-started.md)中相同；每一节使用各自的商品。

<!-- example-env: MOCKSERVER_SLO_TRACKING_ENABLED=true MOCKSERVER_METRICS_ENABLED=true -->

## 让少量请求失败，然后恢复

**混沌配置**（chaos profile）是期望上的一个 `chaos` 对象。它会改变期望的动作对其所匹配的请求所产生的响应。下面这个配置让对商品 42 的前两个请求返回 `503 Service Unavailable`，
`Retry-After` 为 5 秒，之后的每个请求都返回库存量，这正是带重试的客户端最终应当拿到的结果：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpChaosProfile.httpChaosProfile;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/42"))
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(1.0)
            .withFailRequestCount(2)
            .withRetryAfter("5")
    )
    .respond(
        response()
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: {
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
  chaos: { errorStatus: 503, errorProbability: 1.0, failRequestCount: 2, retryAfter: '5' },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/42")
).with_chaos(
    HttpChaosProfile(error_status=503, error_probability=1.0, fail_request_count=2, retry_after="5")
).respond(
    HttpResponse(
        headers={"Content-Type": ["application/json"]},
        body='{"sku": "42", "inStock": 3}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "failRequestCount": 2, "retryAfter": "5" }
}'
```

<!-- /tabs -->

```bash status=503,503,200
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

被注入的错误带有一个说明这一点的响应体：

```text
HTTP/1.1 503 Service Unavailable
content-type: application/json
Retry-After: 5
content-length: 73

{"error":{"type":"chaos_injected","message":"injected HTTP chaos error"}}
```

配置的每个字段都是可选的；[参考](#混沌配置字段)列出了全部字段。各客户端使用相同的字段：Java 中是 `httpChaosProfile().with<Field>(…)`，Python 中是
`HttpChaosProfile(<field_in_snake_case>=…)`，其他客户端则使用期望的 `chaos` 对象。

### 选择哪些请求失败

两个计数设定了一个匹配请求的**窗口**，故障只在窗口内发生；期望从 1 开始计算它的匹配次数：

| 请求 | 得到什么 |
| --- | --- |
| 第 1 到第 `succeedFirst` 个 | 正常响应 |
| 第 `succeedFirst` + 1 到第 `succeedFirst` + `failRequestCount` 个 | 故障，每个故障各自受其概率约束 |
| 之后 | 再次恢复正常响应 |

没有 `failRequestCount` 时，前 `succeedFirst` 个之后的每个请求都在窗口内；两者都没有时，每个请求都在窗口内。因此：

- **前 N 个失败，然后恢复**：`failRequestCount: N`；
- **成功 N 次，然后一直失败**：`succeedFirst: N`；
- **只让第 N 个请求失败**：`succeedFirst: N-1`，`failRequestCount: 1`。

本页的每种故障都遵守这个窗口，延迟也不例外。只需失败若干次的模拟响应，也可以使用响应自带的 `recoverAfter`（[创建期望](../../../guide/creating-expectations.md)）。

## 让一部分请求失败

`errorProbability` 是匹配的请求得到 `errorStatus` 而不是其响应的概率，取值 `0.0` 到 `1.0`：`1.0` 总是，`0.3` 约十分之三，`0.0` 从不。有 `errorStatus` 而没有
`errorProbability` 的配置，会让其窗口内的每个请求都失败。下面这个期望让对商品 17 的约 30% 请求返回 `503`，并告诉客户端等待 30 秒：

```json expectation
{
  "httpRequest": { "path": "/inventory/17" },
  "httpResponse": { "body": "{\"sku\": \"17\", \"inStock\": 0}" },
  "chaos": { "errorStatus": 503, "errorProbability": 0.3, "retryAfter": "30" }
}
```

`retryAfter` 只成为被注入错误的 `Retry-After` 请求头，可以是秒数或 HTTP 日期，最多 100 个字符。带 `errorProbability: 1.0` 的 `429` 代表每次调用都被限流的 API；若限流需要先放行若干次调用，
请使用[配额](#调用若干次后限流)。

期望自身的 `percentage` 决定它究竟多频繁地匹配；`errorProbability` 作用于它已匹配的请求。两者相乘：`percentage: 50` 加 `errorProbability: 0.5` 会让约四分之一的请求失败。

### 让结果可复现

小数概率会对每个请求随机抽取。设置 `seed` 后，每次都从该种子抽取，因此相同的种子和概率在每个请求、每次运行中都给出相同的决定：不能有不稳定性的测试可以据此固定结果。

```json expectation
{
  "httpRequest": { "path": "/inventory/18" },
  "httpResponse": { "body": "{\"sku\": \"18\", \"inStock\": 5}" },
  "chaos": {
    "errorStatus": 500,
    "errorProbability": 0.1,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 },
    "seed": 42
  }
}
```

无论种子是什么，`errorProbability` 为 `0.0` 都从不注入，为 `1.0` 则总是注入。若希望比例在请求之间变化，就不要设置种子。连接丢弃从由它派生的种子抽取，因此同样可复现。

## 延迟响应

`latency` 把每个匹配的响应（包括被注入的错误）延迟固定的时间。它叠加在动作自身的 `delay` 和服务器的 `globalResponseDelayMillis` 之上；比总和更短的套接字超时（`maxSocketTimeout`）会把它截断。
下面的配置让商品 19 耗时两秒：

```json expectation
{
  "httpRequest": { "path": "/inventory/19" },
  "httpResponse": { "body": "{\"sku\": \"19\", \"inStock\": 8}" },
  "chaos": { "latency": { "timeUnit": "MILLISECONDS", "value": 2000 } }
}
```

用它来观察客户端超时、沿调用链向下传递的截止时间，或者页面显示加载状态。会变化的延迟（均匀、对数正态、高斯）则是动作自身带分布的 `delay`（[创建期望](../../../guide/creating-expectations.md)）。

## 丢弃连接

`dropConnectionProbability` 在不写入任何响应的情况下关闭连接，就像服务器崩溃或网络故障那样；客户端看到连接被关闭而没有响应（`curl` 以退出码 52 结束，*Empty reply from server*）。
这是最严重的故障，并且最先决定：被丢弃的请求既没有错误也没有延迟。下面的配置丢弃约一半对商品 20 的请求：

```json expectation
{
  "httpRequest": { "path": "/inventory/20" },
  "httpResponse": { "body": "{\"sku\": \"20\", \"inStock\": 1}" },
  "chaos": { "dropConnectionProbability": 0.5 }
}
```

## 调用若干次后限流

**配额**（quota）是固定窗口内的计数器：窗口内前 `quotaLimit` 个匹配的请求得到响应，其余请求得到 `quotaErrorStatus`（默认 `429`）和 `retryAfter`，直到窗口结束。窗口从其第一个请求开始，
持续 `quotaWindowMillis`。下面的配置每分钟放行两次搜索：

```json expectation
{
  "httpRequest": { "path": "/inventory/search" },
  "httpResponse": { "body": "[]" },
  "chaos": { "quotaName": "inventory-account", "quotaLimit": 2, "quotaWindowMillis": 60000, "retryAfter": "60" }
}
```

```bash status=200,200,429
curl -i http://localhost:1080/inventory/search
curl -i http://localhost:1080/inventory/search
curl -i http://localhost:1080/inventory/search
```

```text
HTTP/1.1 429 Too Many Requests
content-type: application/json
Retry-After: 60

{"error":{"type":"quota_exceeded","message":"HTTP request quota exceeded"}}
```

- `quotaName` 相同的期望共享同一个计数器，就像对同一账户的多个端点的调用那样。
- `quotaName`、`quotaLimit` 和 `quotaWindowMillis` 三者缺一不可；缺少任何一个，就没有配额。
- 超出配额的请求总是得到配额的状态码：只有被丢弃的连接排在它之前。
- 使用计数窗口时，只有窗口内的请求才计入配额。
- 计数器属于服务器，由所有连接共享，重置会将其清零。

## 破坏响应体

这些故障保留状态码，破坏载荷，用来测试客户端如何解析它所收到的内容。它们不是随机抽取的：它们作用于计数窗口和中断窗口内的每个请求，只作用于真实的响应（被注入的错误保留自己的响应体），
且不作用于流式响应体。

### 截断或弄乱

`truncateBodyAtFraction` 保留响应体字节的开头那一部分（`0.5` 为前一半，`0.0` 为不保留）；`malformedBody: true` 附加一段损坏的 JSON 片段。两者同时设置时，先截断，再附加该片段。
`Content-Length` 随新的响应体而变，`Content-Type` 保持不变：

```json expectation
{
  "httpRequest": { "path": "/inventory/7" },
  "httpResponse": { "body": "{\"sku\": \"7\", \"inStock\": 12, \"warehouse\": \"north\"}" },
  "chaos": { "truncateBodyAtFraction": 0.5, "malformedBody": true }
}
```

```bash
curl -i http://localhost:1080/inventory/7
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-length: 47

{"sku": "7", "inStock": {"__chaos_malformed__":
```

### 一点一点渗出

`slowResponseChunkSize` 和 `slowResponseChunkDelay` 一起使用，按该字节数分块、块与块之间按该延迟，以分块传输编码发送响应体。与把整个响应扣住的 `latency` 不同，它让连接一直处于忙碌状态，
而这正是客户端读取超时的用武之地。只有块大小而没有延迟时，只是把响应体分块。下面的配置以每秒一个字节的速度发送商品 21 的响应体：

```json expectation
{
  "httpRequest": { "path": "/inventory/21" },
  "httpResponse": { "body": "{\"sku\": \"21\", \"inStock\": 4}" },
  "chaos": {
    "slowResponseChunkSize": 1,
    "slowResponseChunkDelay": { "timeUnit": "SECONDS", "value": 1 }
  }
}
```

### 返回 GraphQL 错误

GraphQL 服务器以 `200 OK` 和 `errors` 数组报告错误，所以状态码故障测不到 GraphQL 客户端的错误处理。`graphqlErrors: true` 把响应体替换为错误信封，类型为 `application/json`，状态码为 `200`：

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/graphql" },
  "httpResponse": { "body": "{\"data\":{\"item\":{\"sku\":\"42\",\"inStock\":3}}}" },
  "chaos": {
    "graphqlErrors": true,
    "graphqlErrorMessage": "inventory database unavailable",
    "graphqlErrorCode": "INTERNAL_SERVER_ERROR"
  }
}
```

```bash
curl -s -X POST http://localhost:1080/graphql -d '{"query": "{ item(sku: \"42\") { inStock } }"}'
```

```text
{"data":null,"errors":[{"message":"inventory database unavailable","extensions":{"code":"INTERNAL_SERVER_ERROR"}}]}
```

- `graphqlErrorMessage` 是 `errors[0].message`，默认为 `simulated GraphQL error`。
- `graphqlErrorCode` 是 `errors[0].extensions.code`；没有它就没有 `extensions`。客户端据以行动的代码，例如 `UNAUTHENTICATED`，可以测试那个分支。
- `graphqlNullifyData: false` 在原响应体是 JSON 时把它保留为 `data`，即数据旁边带着错误的部分成功；不是 JSON 的响应体则得到 `data: null`。
- 该信封取代截断和损坏的 JSON；缓慢渗出仍然对它生效。

## 会自行恢复的中断

`outageAfterMillis` 和 `outageDurationMillis` 设定一个时间窗口，从期望的第一个匹配请求算起：故障从其后 `outageAfterMillis` 起生效，直到再过 `outageDurationMillis`，
之前和之后的响应都是正常的。没有 `outageDurationMillis`，中断永不结束。请求只有同时处于时间窗口、计数窗口和自己的概率抽取之内，才会遇到故障。

时间是服务器可控的时钟（[时钟控制](../../../guide/clock-control.md)），所以测试可以不用等待就逐步走过中断。冻结时钟，然后为商品 30 设置一个从第一个请求之后一分钟开始、持续两分钟的中断：

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "freeze" }'
```

```json expectation
{
  "httpRequest": { "path": "/inventory/30" },
  "httpResponse": { "body": "{\"sku\": \"30\", \"inStock\": 2}" },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "outageAfterMillis": 60000, "outageDurationMillis": 120000 }
}
```

第一个请求启动中断的计时，并得到正常响应：

```bash status=200
curl -i http://localhost:1080/inventory/30
```

一分钟后，中断开始了：

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "advance", "durationMillis": 60000 }'
```

```bash status=503
curl -i http://localhost:1080/inventory/30
```

再过两分钟，它就结束了：

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "advance", "durationMillis": 120000 }'
```

```bash status=200
curl -i http://localhost:1080/inventory/30
```

## 逐步恶化

`degradationRampMillis` 让 `errorProbability` 和 `dropConnectionProbability` 从零开始，在期望第一个匹配请求之后的这么多毫秒内按直线上升到它们的值，然后保持不变。
`errorProbability: 1.0` 配十分钟的爬升时，起初没有请求失败，五分钟后约一半失败，十分钟后全部失败。这就是一个资源慢慢耗尽的依赖在告警和错误预算看来的样子。爬升同样遵循可控时钟；其他故障不爬升。

```json expectation
{
  "httpRequest": { "path": "/inventory/31" },
  "httpResponse": { "body": "{\"sku\": \"31\", \"inStock\": 6}" },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "degradationRampMillis": 600000 }
}
```

为本页的其余部分把时钟恢复原状：

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "reset" }'
```

## 破坏真实服务

转发期望上的配置会破坏真实服务的响应：mock-server 转发请求，收到服务的响应，并在传给调用方之前对它应用该配置。这让 mock-server 成为你的代码与依赖之间的**混沌代理**。
这里对真实库存服务的每个请求都被转发，30% 以 `503` 返回，所有响应都晚到半秒：

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpForward": { "host": "inventory.example.com", "port": 443, "scheme": "HTTPS" },
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.3,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
  }
}
```

被测代码调用 mock-server，mock-server 调用服务：用基础 URL、`HTTP_PROXY` 或 `proxyRemoteHost` 把代码指向它，或者用[透明代理](../../../guide/transparent-proxy.md)重定向其流量。
[Kubernetes 中的混沌代理](../../../guide/chaos-kubernetes.md)展示了在集群中的部署方式，[隔离单个服务](../../../guide/isolating-single-service.md)则介绍代理的总体设置。

有三种方式把故障放入被转发的流量：

- **带 `chaos` 配置的转发期望**，如上所示；
- **主机配置**，作用于发往该主机的每个转发期望（[见下文](#破坏对某个主机的每次调用)）；
- **TCP 混沌**，作用于连接本身（[见下文](#破坏连接本身)）。

没有任何期望匹配、直接透传到其主机的请求，不会得到 HTTP 故障。

### 配置在哪里生效

| 期望的动作 | `chaos` 是否生效 |
| --- | --- |
| `httpResponse` | 是 |
| `httpResponseTemplate` | 是 |
| 响应类回调（[回调插件](../../../callback-plugins.md)） | 是 |
| 响应对象回调 | 否 |
| `httpForward` | 是 |
| 转发模板 | 是 |
| 转发类回调（[回调插件](../../../callback-plugins.md)） | 是 |
| `httpOverrideForwardedRequest` | 是 |
| 带校验的转发 | 是 |
| 转发对象回调 | 否 |
| 无：没有匹配任何期望而被代理的请求 | 否 |
| `httpError` | 不适用：它本身就是故障 |

## 破坏对某个主机的每次调用

**主机配置**（host profile）作用于每个其请求的 `Host` 请求头指明该主机（不分大小写，任意端口）的转发期望，前提是该期望没有自己的 `chaos`。注册和删除它都不必改动期望，
这很适合已经在运行的部署：

```bash
curl -s -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "inventory.svc",
  "chaos": { "errorStatus": 503, "errorProbability": 0.3 },
  "ttlMillis": 600000
}'
```

```text
{
  "status" : "registered",
  "host" : "inventory.svc",
  "ttlMillis" : 600000
}
```

- 再次注册即可**替换**主机的配置；用 `{ "host": "inventory.svc", "remove": true }` **删除**它；用 `{ "clear": true }` 删除全部。重置服务器同样会删除它们。
- **`ttlMillis`** 让配置在注册后经过这么长时间自行删除：崩溃的实验不会让主机一直处于损坏状态。它按可控时钟计时。没有它，配置会一直保留到被删除。
- **`GET /mockserver/serviceChaos`** 列出各配置 `services`，以及每个配置剩余的时间 `ttlRemainingMillis`。
- **从期望的第一次匹配开始的窗口**，即计数窗口、中断窗口和恶化爬升，在主机配置中没有可供起算的期望。请把它用于不需要这些窗口的故障：错误、丢弃、延迟、响应体损坏、缓慢响应体、GraphQL 错误、配额。
- **客户端**有相同的调用：Java 中是 `setServiceChaos(host, chaos)`（或带 TTL 的版本）、`removeServiceChaos`、`clearServiceChaos`、`serviceChaosStatus`；Node 中名称相同；
  Python 中是 `set_service_chaos`、`remove_service_chaos`、`clear_service_chaos`、`service_chaos_status`。AI 助手使用 MCP 工具 `manage_service_chaos`，其 `action` 为
  `register`、`remove` 或 `clear`。
- **仪表盘**的 Chaos 标签页可以用错误状态码、错误概率、丢弃概率、延迟和 TTL 注册主机，列出带倒计时的配置，并删除它们（[仪表盘](../../../guide/dashboard.md)）。

[混沌编排器](chaos-orchestrators.md)展示了如何从 Chaos Toolkit、AWS FIS、Azure Chaos Studio 和 LitmusChaos 驱动这些调用。

### 在运行中修改主机配置

`PATCH /mockserver/serviceChaos` 只修改所给的字段，按 JSON 合并补丁（merge patch）处理，并保留配置的其余部分及其存活时间。提高正在运行的实验的错误率：

```bash
curl -s -X PATCH http://localhost:1080/mockserver/serviceChaos -d '{ "host": "inventory.svc", "chaos": { "errorProbability": 0.9 } }'
```

```text
{
  "status" : "patched",
  "host" : "inventory.svc",
  "chaos" : {
    "errorProbability" : 0.9,
    "errorStatus" : 503
  }
}
```

请求体需要 `host` 和至少含一个字段的 `chaos`。对没有配置的主机打补丁，会把这些字段注册为一个新配置，且没有存活时间；补丁绝不会改变存活时间。若要整体替换配置，请使用 `PUT`。

## 破坏连接本身

**TCP 混沌**作用于连接的字节，在它们被当作 HTTP 读取之前，所以它能做 HTTP 故障做不到的事：重置连接、永不关闭连接、限制连接速度，或者把数据切成小块。它像主机配置一样按主机注册，
路径为 `/mockserver/tcpChaos`，作用于该主机的每个连接，包括被转发和被代理的流量：

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{
  "host": "inventory.svc",
  "chaos": { "latencyMs": 250, "slicerChunkSize": 64 },
  "ttlMillis": 300000
}'
```

`GET /mockserver/tcpChaos` 在 `hosts` 下列出配置，并附 `ttlRemainingMillis`；`PATCH` 把字段合并进其中一个；`remove` 和 `clear` 的用法与主机配置相同，重置也一样。这些故障如下：

| 故障 | 字段 | 作用 |
| --- | --- | --- |
| 宕机 | `down: true` | 丢弃客户端发送的一切，就像服务已经消失 |
| 重置 | `resetPeer: true` | 在第一份数据到达时重置连接（TCP RST）；客户端看到 *connection reset*，经 TLS、`CONNECT` 或 SOCKS 隧道时也一样 |
| 限量 | `limitDataBytes` | 在收到这么多字节后关闭连接 |
| 切片 | `slicerChunkSize` | 把传入的数据切成这么多字节的小块 |
| 带宽 | `bandwidthBytesPerSec` | 按该速率依次放行传入的数据 |
| 延迟 | `latencyMs` | 把传入的数据依次延迟这么多毫秒；每个连接约保留 64 KiB，超出后服务器停止读取，因此快速的发送方会被 TCP 流量控制拖慢，约为每个延迟周期 64 到 128 KiB |
| 缓慢关闭 | `slowClose: true` | 把关闭连接延迟 2 秒 |
| 关闭时挂起 | `timeout: true` | 永不关闭连接，连接因此挂起 |

当一个配置含有多个故障时，先是 `down`，然后是 `resetPeer`、`limitDataBytes`、`slicerChunkSize`，带宽和延迟最后，并像真实链路那样组合：每一块数据在发送它所需的时间加上延迟之后到达。

### 在发送响应时失败

另有三种 TCP 故障作用于回程，即写出响应的时候，通过同一个端点设置：

| 故障 | 字段 | 作用 |
| --- | --- | --- |
| 响应后重置 | `resetMidResponse: true` | 发送响应，然后重置连接而不是干净地关闭它：客户端得到响应，并在继续读取或在该连接上发送下一个请求时遇到 *connection reset*（在 `Content-Length` 处停止读取的客户端可能注意不到）；经 TLS 和隧道时也一样 |
| 缓慢关闭 | `slowCloseDelay`（一个延迟） | 把响应之后关闭连接的时间延迟这么久 |
| HTTP/2 GOAWAY | `http2GoAway: true` | 在响应之前发送 GOAWAY 帧，使客户端不再在该连接上打开新的流；`http2GoAwayErrorCode`（默认 `0`）和 `http2GoAwayLastStreamId` 设置其字段。在 HTTP/1.1 上，则改为返回带 `Connection: close` 的 `503` |

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{ "host": "inventory.svc", "chaos": { "resetMidResponse": true } }'
```

它们作用于非流式的响应。响应后重置对[安全停止](#阻止过度的混沌)而言算作一次连接丢弃，除非 `connectionLifecycleAutoHaltCountsRst` 为 `false`；GOAWAY 和 `503` 不算。

在进入下一节之前，清理该主机的 TCP 和 HTTP 故障：

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{ "clear": true }'
curl -s -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "clear": true }'
```

## 破坏 gRPC 调用

对于服务器所模拟的 [gRPC](../../../guide/grpc.md) 服务，按服务设置的 **gRPC 混沌配置**会在调用照常处理之前，用 gRPC 状态、延迟、超出配额或损坏的 trailer 来回应调用。gRPC 客户端的重试、截止时间和熔断器是它自己的，
对 gRPC 状态而不是 HTTP 状态作出反应。下面的配置让对库存服务的 30% 调用以 `UNAVAILABLE` 失败，并把所有调用延迟 200 毫秒：

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpcChaos -d '{
  "service": "inventory.v1.InventoryService",
  "chaos": { "errorStatusCode": "UNAVAILABLE", "errorProbability": 0.3, "latencyMs": 200 }
}'
```

- 服务 `""` 保存一个配置，供所有没有自己配置的服务使用。
- `GET /mockserver/grpcChaos` 在 `services` 下列出配置（服务名为小写），配置有存活时间时附 `ttlRemainingMillis`；`PATCH`、`remove`、`clear`、`ttlMillis` 和重置的用法与主机配置相同。
- `abortAfterMessages` 在客户端流式调用发送了这么多条消息之后，以 `ABORTED` 回应它。
- `omitGrpcStatus: true` 完全不发送 `grpc-status` trailer，`corruptGrpcStatus: true` 则把 `malformed` 作为它的值发送：客户端应当把这次调用视为失败而不是成功。
- `customTrailers` 为故障添加你自己的 trailer，例如 `x-ratelimit-remaining: 0`。

这与健康服务的应答是分开的，后者由 `PUT /mockserver/grpc/health` 设置（[gRPC](../../../guide/grpc.md)），并决定就绪探针是否通过。[参考](#grpc-混沌配置字段)列出了每个字段。

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpcChaos -d '{ "clear": true }'
```

## 破坏 LLM 提供方

被模拟的 LLM 响应（`httpLlmResponse`，[LLM 响应模拟](../../../guide/llm-response-mocking.md)）有自己的、了解流式传输的混沌配置：带 `Retry-After` 的提供方错误、流在中途被截断、损坏的事件，以及配额。
下面这个被模拟的聊天补全 30% 的时候以 `529` 失败，在发送一半事件后截断它的流，包含一个损坏的事件，并允许每分钟 100 次调用：

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": { "text": "Item 42 has 3 in stock.", "streaming": true },
    "chaos": {
      "errorStatus": 529,
      "errorProbability": 0.3,
      "retryAfter": "2",
      "truncateMode": "MID_STREAM",
      "truncateAtFraction": 0.5,
      "malformedSse": true,
      "quotaName": "openai",
      "quotaLimit": 100,
      "quotaWindowMillis": 60000
    }
  }
}
```

被注入的错误具有提供方的错误形态。在 Java 中，该配置是一个传给 LLM 响应 `withChaos(…)` 的 `LlmChaosProfile`；其他客户端如上发送 `chaos` 对象，MCP 工具 `mock_llm_completion` 则把它作为 `chaos` 参数接收。
[参考](#llm-混沌配置字段)列出了每个字段。

## 像节点关闭那样排空服务器

`PUT /mockserver/preemption` 让服务器表现得像一个正在被排空的节点（Kubernetes 的排空，或被回收的竞价实例）：它拒绝新请求，让处理中的请求在一段时间内完成，并通知 HTTP/2 客户端离开。
它不会停止任何东西；控制面继续应答，所以你可以观察并撤销它。

```bash
curl -s -X PUT http://localhost:1080/mockserver/preemption -d '{ "mode": "both", "drainMillis": 30000, "ttlMillis": 60000 }'
```

此后新请求得到：

```bash status=503
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 503 Service Unavailable
connection: close
Retry-After: 30
content-type: application/json; charset=utf-8

{"error":"server is draining (simulated preemption); retry elsewhere"}
```

`GET /mockserver/preemption` 报告 `state`（`inactive`、`draining`、`drained`）、处理中的请求和剩余的排空时间。停止它：

```bash
curl -s -X DELETE http://localhost:1080/mockserver/preemption
```

| `mode` | 新的 HTTP/1.1 请求 | 新的 HTTP/2 请求 |
| --- | --- | --- |
| `reject503` | `503`、`Retry-After`、`Connection: close` | `503`、`Retry-After` |
| `goaway` | 照常处理 | 连接上的 GOAWAY；处理中的请求完成 |
| `both`（默认） | `503`、`Retry-After`、`Connection: close` | GOAWAY 以及 `503`、`Retry-After` |

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `mode` | `both` | 如上 |
| `drainMillis` | `stopDrainMillis` | 处理中的请求可以用多长时间完成；至多 `preemptionSimulationMaxDrainMillis`（24 小时） |
| `ttlMillis` | `0`，即无 | 经过这么长时间后自行结束模拟 |
| `lastStreamId` | 该连接的最后一个流 | GOAWAY 帧的最后一个流 id |

重置也会结束它。借助 [SLO 检查](#检查服务级别目标)，你可以断言负载均衡器把流量转到了别处，而没有消耗错误预算。

## 分阶段运行实验

**混沌实验**（chaos experiment）按定时的阶段应用主机配置：每个阶段在其持续时间内为若干主机设置配置，下一阶段把它们替换掉。最后一个阶段结束时，它的故障会被删除。
下面这个实验先让库存服务恶化一分钟，再丢弃它的连接 30 秒：

```bash
curl -s -X PUT http://localhost:1080/mockserver/chaosExperiment -d '{
  "name": "inventory-degradation",
  "stages": [
    {
      "durationMillis": 60000,
      "profiles": {
        "inventory.svc": { "errorStatus": 429, "errorProbability": 0.1, "latency": { "timeUnit": "MILLISECONDS", "value": 200 } }
      }
    },
    {
      "durationMillis": 30000,
      "profiles": { "inventory.svc": { "dropConnectionProbability": 1.0 } }
    }
  ]
}'
```

```text
{
  "status" : "started",
  "name" : "inventory-degradation",
  "stages" : 2,
  "loop" : false
}
```

设置 `"loop": true` 后，最后一个阶段之后它会从第一个阶段重新开始。同一时间只运行一个实验：启动另一个会停止正在运行的那个。在 Java 中，`startChaosExperiment(json)` 发送相同的请求体并返回应答；
遇到 `400` 时，它抛出带服务器消息的 `IllegalArgumentException`。混沌不需要任何设置来开启；唯一能拒绝它的是控制面认证（[控制面认证](../../../guide/control-plane-auth.md)）。

```mermaid
stateDiagram-v2
    accTitle: 混沌实验的状态
    [*] --> scheduled: startDelayMillis 或 cronSchedule
    [*] --> running: PUT /mockserver/chaosExperiment
    [*] --> aborted_baseline_unhealthy: 基线不成立
    scheduled --> running: 开始时间
    running --> completed: 最后一个阶段结束
    running --> stopped: DELETE
    scheduled --> stopped: DELETE
    running --> halted_by_auto_halt: 安全停止
    running --> halted_by_slo_breach: 某个目标被突破
    completed --> scheduled: 周期性
```

### 观察并停止它

`GET /mockserver/chaosExperiment` 返回它的 `status`（没有实验时为 `none`）、所处的阶段、该阶段剩余的时间、循环次数和定义：

```bash
curl -s http://localhost:1080/mockserver/chaosExperiment
```

`DELETE` 会停止它并删除它的故障；没有实验在运行时，什么也不做：

```bash
curl -s -X DELETE http://localhost:1080/mockserver/chaosExperiment
```

### 稍后启动

- `startDelayMillis` 在该延迟之后启动第一个阶段，最长 7 天。
- `cronSchedule` 在五字段 cron 表达式（`分 时 日 月 星期`）所指明的下一个时间启动它，使用服务器的时区，支持 `*`、范围（`9-17`）、列表（`0,30`）和步长（`0-59/5`）；星期 `0` 为星期日。
- 两者都设置时，取较晚的时间。

在此之前，实验不应用任何东西，并报告 `scheduled` 及 `startRemainingMillis`，`DELETE` 可以取消它。cron 实验只运行一次；设置 `"recurring": true` 后，每次运行完成后它会再为下一个时间重新安排，
而显式停止、安全停止或被突破的目标会让它永久结束。没有 `cronSchedule` 的 `recurring` 会被 `400` 拒绝。下面这个实验每晚两点演练一次事故：

```json
{
  "name": "nightly-inventory-incident",
  "cronSchedule": "0 2 * * *",
  "recurring": true,
  "stages": [
    { "durationMillis": 600000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.3 } } }
  ]
}
```

### 按目标判定通过或失败

有了 `sloCriteria`，实验会在自己的时间内检查[服务级别目标](#检查服务级别目标)，无需设置窗口：

- 如果某个目标在实验运行期间被突破，实验立即以 `halted_by_slo_breach` 停止，判定为 `FAIL`；
- 实验结束时，它的状态带有 `experimentVerdict`：`PASS`、`FAIL`（某个目标被突破，或被安全停止中止），或 `INCONCLUSIVE`（样本数少于 `minimumSampleCount`）。

如果同时设置了 `baselineWindowMillis`，它会先对此前这么长时间的流量检查同样的目标：若这些目标本来就不成立，它不会启动，这样已有的问题就不会被当成实验的影响。此时 `PUT` 返回 `400`，
`aborted_baseline_unhealthy: …`，并附基线的判定。两者都需要 `sloTrackingEnabled=true`。

```json
{
  "name": "inventory-resilience",
  "baselineWindowMillis": 60000,
  "stages": [
    { "durationMillis": 120000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.2 } } }
  ],
  "sloCriteria": {
    "minimumSampleCount": 20,
    "objectives": [
      { "sli": "ERROR_RATE", "comparator": "LESS_THAN", "threshold": 0.25 },
      { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 800 }
    ]
  }
}
```

### 分阶段设置 TCP 故障

阶段可以携带 `tcpProfiles`，即主机到 [TCP 混沌](#破坏连接本身)配置的映射，与 `profiles` 并用或取而代之，并以同样的方式在阶段边界设置和删除。只有带 `tcpProfiles` 的实验才会动 TCP 配置；
其他实验不会碰你手动注册的那些。

```json
{
  "name": "transport-then-application",
  "stages": [
    { "durationMillis": 60000, "tcpProfiles": { "inventory.svc": { "latencyMs": 250 } } },
    { "durationMillis": 60000, "tcpProfiles": { "inventory.svc": { "resetPeer": true } } },
    { "durationMillis": 60000, "profiles": { "inventory.svc": { "errorStatus": 503 } } }
  ]
}
```

### 查看过去的运行

`GET /mockserver/chaosExperiment/history` 列出最近 50 个已结束的实验，最新的在前，每个带有 `name`、`status`、`terminatedAtMillis`，设置了 `sloCriteria` 时还有 `verdict`；
周期性实验每运行一次留下一条记录。重置会将其清空。

```bash
curl -s http://localhost:1080/mockserver/chaosExperiment/history
```

### 按名称保存实验

**已保存的实验**（saved experiment）是以名称存储的定义，应用时才启动。已保存的实验在重置后依然存在，在集群中每个节点上都有。

```bash
curl -s -X PUT http://localhost:1080/mockserver/chaosExperiment/profiles/inventory-outage -d '{
  "stages": [
    { "durationMillis": 60000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.5 } } }
  ]
}'
curl -s -X POST http://localhost:1080/mockserver/chaosExperiment/apply/inventory-outage
curl -s -X DELETE http://localhost:1080/mockserver/chaosExperiment
```

`GET /mockserver/chaosExperiment/profiles` 列出名称，`GET …/profiles/{name}` 返回其中一个，`DELETE …/profiles/{name}` 删除它。应用不存在的名称会返回 `404`。
仪表盘的 Chaos 标签页会列出它们，把当前实验保存为其中一个，并应用或删除它们。

### 限制

| 限制 | 值 |
| --- | --- |
| 一个实验中的阶段数 | 50 |
| 一个阶段的持续时间 | 24 小时 |
| `baselineWindowMillis` | 24 小时 |
| `startDelayMillis` | 7 天 |
| 同时运行的实验数 | 1 |

## 检查服务级别目标

设置 `sloTrackingEnabled=true` 后，服务器会记录它转发的每个请求的延迟和结果，包括负载测试流量（[负载注入](../../../guide/load-injection.md)）。`PUT /mockserver/verifySLO` 针对这些记录的一个窗口检查各项目标，
并给出判定，其状态码让 CI 步骤无需读取响应体就能知道结果：

```bash
curl -s -X PUT http://localhost:1080/mockserver/verifySLO -d '{
  "name": "inventory-slo",
  "window": { "type": "LOOKBACK", "lookbackMillis": 60000 },
  "minimumSampleCount": 20,
  "upstreamHosts": ["inventory.svc"],
  "objectives": [
    { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 250.0 },
    { "sli": "ERROR_RATE", "comparator": "LESS_THAN_OR_EQUAL", "threshold": 0.01 }
  ]
}'
```

在本页的服务器上，没有向 `inventory.svc` 转发过任何东西，因此没有样本，判定为 `INCONCLUSIVE`，每个目标都带有各自的原因：

```text
{
  "name" : "inventory-slo",
  "objectiveResults" : [ {
    "comparator" : "LESS_THAN",
    "detail" : "no samples in window",
    "result" : "INCONCLUSIVE",
    "sli" : "LATENCY_P95",
    "threshold" : 250.0
  }, {
    "comparator" : "LESS_THAN_OR_EQUAL",
    "detail" : "no requests in window",
    "result" : "INCONCLUSIVE",
    "sli" : "ERROR_RATE",
    "threshold" : 0.01
  } ],
  "result" : "INCONCLUSIVE",
  "sampleCount" : 0,
  "windowFromEpochMillis" : 1796163004819,
  "windowToEpochMillis" : 1796163064819
}
```

当窗口内有样本时，每个目标都有它的 `observedValue` 和各自的 `result`。

| `result` | 状态码 | 含义 |
| --- | --- | --- |
| `PASS` | `200` | 每个目标在窗口内都得到满足 |
| `INCONCLUSIVE` | `200` | 样本数少于 `minimumSampleCount`，或某个目标无法计算 |
| `FAIL` | `406` | 至少有一个目标未得到满足 |
| — | `400` | 条件格式有误 |
| — | `403` | `sloTrackingEnabled` 已关闭 |

仪表盘的 SLO 面板会构建同样的条件，运行检查，并显示带有样本和违规项的判定。

## 阻止过度的混沌

**安全停止**（auto-halt）监视服务器注入了多少破坏性故障，当它们在 `chaosAutoHaltWindowMillis` 内达到 `chaosAutoHaltErrorThreshold` 时，它会：

1. 删除每个主机配置、gRPC 配置和 TCP 配置；
2. 以 `halted_by_auto_halt` 停止正在运行的实验；
3. 把指标 `mock_server_chaos_auto_halt_total` 加一，并记录一条包含计数、阈值和窗口的警告日志；
4. 清空自己的窗口，这样新的配置不会被立即停止。

期望上的 `chaos` 配置保持不变。它默认是关闭的：

```sh
docker run -d -p 1080:1080 \
  -e MOCKSERVER_CHAOS_AUTO_HALT_ENABLED=true \
  -e MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD=20 \
  -e MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS=30000 \
  quay.io/oxidestack/mock-server:9.2.1
```

| 故障 | 是否计数 |
| --- | --- |
| `error`，被注入的错误状态码 | 是 |
| `drop`，被丢弃的连接（以及响应后的重置） | 是 |
| `quota`，超出配额的请求 | 是 |
| `latency`、`slow`、`truncate`、`malformed`、`graphql` | 否：调用仍然得到响应 |

所以仅有延迟的实验永远不会被停止。该指标是了解安全停止状态的唯一途径；重置会把它归零。

## 观察故障

设置 `metricsEnabled=true` 后，`GET /mockserver/metrics` 按种类统计服务器已注入的故障：

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_http_chaos_injected_total'
```

| 指标 | 类型 | 统计什么 |
| --- | --- | --- |
| `mock_server_http_chaos_injected_total` | counter | 已注入的 HTTP 故障，按 `fault_type`：`drop`、`error`、`latency`、`truncate`、`malformed`、`slow`、`quota`、`graphql` |
| `mock_server_active_service_chaos` | gauge | 生效的主机配置，按其注入的 `fault_type`（含多种故障的配置在每一种下都计数）；随着配置被删除或到期回到 0 |
| `mock_server_chaos_auto_halt_total` | counter | 安全停止动作的次数 |

```text
# 五分钟内每秒的 error 故障数
rate(mock_server_http_chaos_injected_total{fault_type="error"}[5m])

# 仍有主机配置在生效
sum(mock_server_active_service_chaos) > 0

# 安全停止已经动作
mock_server_chaos_auto_halt_total > 0
```

- 启用 OTLP 指标导出时（[可观测性](../../../guide/observability.md)），gauge 会针对每种故障类型导出，counter 则针对 `drop`、`error` 和 `latency` 导出。
- TCP 混沌和 gRPC 混沌不计数。
- 仪表盘的 Metrics 视图有一个 *HTTP Chaos Faults* 部分，一旦其中任何一个有数据，就会显示每种故障类型的数字，以及 counter 和 gauge 的图表。它的期望编辑器有一个 *Inject fault / chaos* 开关，可以为期望添加配置，
  其期望列表会标出带有配置的期望。

## 在集群中

启用状态复制（[集中式部署](../../../guide/centralised-deployment.md)）后，主机配置、TCP 配置和 gRPC 配置在每个节点上都有：在一个节点上注册或删除，会在所有节点上生效或结束，它们的存活时间和重置也作用于所有节点。
已保存的实验同样会被复制。没有复制时，每个节点各自独立。

## 如何选择故障

对于被带有配置的期望所匹配、且处于其计数窗口和中断窗口之内的请求：

```mermaid
flowchart TD
    accTitle: 混沌配置决定匹配的请求得到什么的顺序
    R[窗口内的一个匹配请求] --> D{抽到丢弃？}
    D -->|是| X[关闭连接，不响应]
    D -->|否| Q{超出配额？}
    Q -->|是| QE[带 Retry-After 的 quotaErrorStatus]
    Q -->|否| E{抽到错误？}
    E -->|是| EE[带 Retry-After 的 errorStatus]
    E -->|否| A[动作的响应]
    A --> G{graphqlErrors？}
    G -->|是| GE[GraphQL 错误信封]
    G -->|否| B[截断，然后附加损坏的 JSON]
    QE --> L[加上延迟]
    EE --> L
    GE --> L
    B --> L
    L --> S[发送；若已设置则分成慢速块]
```

延迟作用于配置触及的每个响应，包括被注入的错误；只有被丢弃的连接没有延迟。

## 参考

### 混沌配置字段

| 字段 | 类型 | 含义 | 取值 |
| --- | --- | --- | --- |
| `errorStatus` | integer | 被注入错误的状态码 | 100–599 |
| `errorProbability` | number | 请求得到该错误的概率 | 0.0–1.0；无：每个请求 |
| `dropConnectionProbability` | number | 请求的连接被关闭且不响应的概率；先于其他一切决定 | 0.0–1.0 |
| `retryAfter` | string | 被注入错误或配额错误的 `Retry-After` | 秒数或 HTTP 日期，最多 100 个字符 |
| `latency` | delay | 加到配置触及的每个响应上 | `{ "timeUnit", "value" }` |
| `seed` | integer | 使概率抽取每次都相同 | 任意 long 整数 |
| `succeedFirst` | integer | 得到正常响应的最初那些匹配请求 | ≥ 0；无：0 |
| `failRequestCount` | integer | 其后得到故障的匹配请求 | ≥ 1；无：全部 |
| `outageAfterMillis` | integer | 故障在第一个匹配请求之后这么久开始 | ≥ 0；无：0 |
| `outageDurationMillis` | integer | 故障持续这么久，之后响应恢复正常 | ≥ 1；无：不结束 |
| `truncateBodyAtFraction` | number | 保留的响应体字节开头部分的比例 | 0.0–1.0 |
| `malformedBody` | boolean | 在响应体后附加损坏的 JSON | 无：`false` |
| `slowResponseChunkSize` | integer | 按这么多字节分块发送响应体 | ≥ 1 |
| `slowResponseChunkDelay` | delay | 块与块之间的延迟；与块大小配合使用 | |
| `quotaName` | string | 配额的计数器，由同名的期望共享 | |
| `quotaLimit` | integer | 一个窗口内允许的请求数 | ≥ 1 |
| `quotaWindowMillis` | integer | 固定窗口的长度，从其第一个请求算起 | ≥ 1 |
| `quotaErrorStatus` | integer | 超出配额时的状态码 | 100–599；无：`429` |
| `degradationRampMillis` | integer | 从第一个匹配请求起，在这么长时间内把两个概率从 0 提升上来 | ≥ 1 |
| `graphqlErrors` | boolean | 用 GraphQL 错误信封替换响应体，状态码 `200` | 无：`false` |
| `graphqlErrorMessage` | string | `errors[0].message` | 无：`simulated GraphQL error` |
| `graphqlErrorCode` | string | `errors[0].extensions.code` | 无：没有 `extensions` |
| `graphqlNullifyData` | boolean | `data: null`；`false` 则把 JSON 响应体保留为 `data` | 无：`true` |

响应体故障（`truncateBodyAtFraction`、`malformedBody`、`slowResponseChunk*`、`graphql*`）不是随机抽取的，只作用于动作自身的响应，并跳过流式响应体。

### gRPC 混沌配置字段

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `errorStatusCode` | string | 故障的 gRPC 状态，按名称；以 `200` 及该 `grpc-status` 发送 |
| `errorMessage` | string | 故障的 `grpc-message` |
| `errorProbability` | number | 调用得到故障的概率，0.0–1.0 |
| `seed` | integer | 使抽取每次都相同 |
| `latencyMs` | integer | 在每个响应之前增加的毫秒数 |
| `succeedFirst`、`failRequestCount` | integer | 计数窗口，与 HTTP 相同 |
| `quotaName`、`quotaLimit`、`quotaWindowMillis` | | 配额，与 HTTP 相同；超出配额的调用得到 `RESOURCE_EXHAUSTED` |
| `omitGrpcStatus` | boolean | 发送不带 `grpc-status` trailer 的故障；优先于 `corruptGrpcStatus` |
| `corruptGrpcStatus` | boolean | 发送 `grpc-status: malformed` |
| `customTrailers` | object | 添加到故障上的 trailer |
| `abortAfterMessages` | integer | 客户端流式调用发送了这么多条消息之后，以 `ABORTED`（或 `errorMessage`）回应 |

状态名称是 gRPC 的 17 个状态：`OK`、`CANCELLED`、`UNKNOWN`、`INVALID_ARGUMENT`、`DEADLINE_EXCEEDED`（4）、`NOT_FOUND`、`ALREADY_EXISTS`、`PERMISSION_DENIED`、`RESOURCE_EXHAUSTED`（8）、
`FAILED_PRECONDITION`、`ABORTED`（10）、`OUT_OF_RANGE`、`UNIMPLEMENTED`、`INTERNAL`（13）、`UNAVAILABLE`（14）、`DATA_LOSS`、`UNAUTHENTICATED`（16）。带编号的是弹性测试最常用的那些：
截止时间、配额、冲突、失败、中断和过期的凭据。

### LLM 混沌配置字段

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `errorStatus` | integer | 被注入的提供方错误的状态码，例如 `429`、`529` 或 `500`；除非设置了 `errorProbability`，否则每个请求都会出现 |
| `errorProbability` | number | 出现该错误的概率，每个响应抽取一次 |
| `retryAfter` | string | 被注入错误或配额错误的 `Retry-After` |
| `truncateMode` | string | `NONE`（默认），或 `MID_STREAM` 以中途截断事件流 |
| `truncateAtFraction` | number | 截断之前所发送事件的比例 |
| `malformedSse` | boolean | 发送一个损坏的事件 |
| `seed` | integer | 使抽取每次都相同 |
| `quotaName`、`quotaLimit`、`quotaWindowMillis` | | 由同名的响应共享的配额 |
| `quotaErrorStatus` | integer | 超出配额时的状态码；默认 `429` |

### SLO 条件

| 字段 | 含义 |
| --- | --- |
| `name` | 在应答中返回 |
| `window.type` | `LOOKBACK`：最近的 `lookbackMillis`，按可控时钟；`EXPLICIT`：从 `fromEpochMillis` 到 `toEpochMillis` |
| `minimumSampleCount` | 样本更少则为 `INCONCLUSIVE` |
| `upstreamHosts` | 只取这些主机的样本；无：全部 |
| `objectives` | 要得到 `PASS` 必须全部满足：每个都有 `sli`、`comparator`（`LESS_THAN`、`LESS_THAN_OR_EQUAL`）和 `threshold` |

| SLI | 阈值 |
| --- | --- |
| `LATENCY_P50`、`LATENCY_P95`、`LATENCY_P99` | 毫秒 |
| `ERROR_RATE` | 一个比例，0.0–1.0；错误指状态码为 500 及以上，或没有状态码 |

被转发的流量和负载测试流量按主机一起记录：用 `upstreamHosts` 或 `EXPLICIT` 窗口来收窄检查。重置会清空样本。

### 配置项

| 配置项 | 环境变量 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | `false` | 为 SLO 检查记录被转发的请求 |
| `sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | `600000` | 保留的最旧样本，相对于最新样本 |
| `sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | `50000` | 保留的最大样本数 |
| `chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | `false` | 开启安全停止 |
| `chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | `50` | 窗口内使混沌停止的破坏性故障数 |
| `chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | `60000` | 窗口的长度 |
| `connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | `true` | 为安全停止把响应后的重置计入 |
| `preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | `86400000` | 抢占可以请求的最长排空时间 |

### 端点

| 端点 | 作用 |
| --- | --- |
| `PUT`、`PATCH`、`GET /mockserver/serviceChaos` | 主机配置 |
| `PUT`、`PATCH`、`GET /mockserver/tcpChaos` | TCP 配置，按主机 |
| `PUT`、`PATCH`、`GET /mockserver/grpcChaos` | gRPC 配置，按服务 |
| `PUT`、`GET`、`DELETE /mockserver/preemption` | 排空模拟 |
| `PUT`、`GET`、`DELETE /mockserver/chaosExperiment` | 实验 |
| `GET /mockserver/chaosExperiment/history` | 已结束的实验 |
| `PUT`、`GET`、`DELETE /mockserver/chaosExperiment/profiles/{name}`、`GET …/profiles` | 已保存的实验 |
| `POST /mockserver/chaosExperiment/apply/{name}` | 启动已保存的实验 |
| `PUT /mockserver/verifySLO` | 检查目标 |

它们完整的请求和响应形态见 [API 参考](api.md)。

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 把 mock-server 放在集群中的服务之间 | [Kubernetes 中的混沌代理](../../../guide/chaos-kubernetes.md) |
| 从 Chaos Toolkit、AWS FIS、Azure Chaos Studio 或 LitmusChaos 运行实验 | [混沌编排器](chaos-orchestrators.md) |
| 在故障运行时发送负载 | [负载注入](../../../guide/load-injection.md) |
| 把真实流量重定向到 mock-server | [透明代理](../../../guide/transparent-proxy.md)、[透明拦截](../../../guide/transparent-interception.md) |
| 在测试中控制时间 | [时钟控制](../../../guide/clock-control.md) |
