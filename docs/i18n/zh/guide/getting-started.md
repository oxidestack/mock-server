# 快速入门

<!-- languages:begin -->
[English](../../../guide/getting-started.md) · [Русский](../../ru/guide/getting-started.md) · **中文** · [Español](../../es/guide/getting-started.md)
<!-- languages:end -->
<!-- translation of docs/guide/getting-started.md: 84a73803c118 -->

mock-server 替代你的代码所依赖的 HTTP 服务。你告诉它该回答什么，让你的代码指向它而不是真实服务，之后再询问它你的代码发送了什么。本页带你用 `curl` 然后从测试代码里把这个循环走一遍，大约十分钟。

mock-server 是 MockServer 的直接替代品：它在同一个端口上提供同样的 REST API，因此为 MockServer 制作的客户端库和 Testcontainers 模块无需改动即可使用（[从 MockServer 迁移](migrating.md)）。

```mermaid
sequenceDiagram
    accTitle: 测试分三步驱动 mock-server
    accDescr: 测试设置一个期望，运行被测代码，被测代码调用 mock-server，然后验证发送了什么。
    participant T as 你的测试
    participant M as mock-server
    participant C as 被测代码
    T->>M: PUT /mockserver/expectation
    M-->>T: 201 Created
    T->>C: 运行场景
    C->>M: GET /inventory/42
    M-->>C: 200 OK，库存数量
    T->>M: PUT /mockserver/verify
    M-->>T: 202 Accepted
```

本页的示例模拟一个库存服务：被测代码询问某件商品有多少库存，`GET /inventory/42`，并得到一个小的 JSON 文档。

## 启动服务器

运行镜像。服务器监听 `1080` 端口，既处理它所模拟的请求，也处理控制它的请求：

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

没有 Docker？请从本仓库构建二进制文件（[安装](installation.md)）并运行它：

```sh
target/release/mock-server run -p 1080
```

问问它是否就绪。它以 `200` 作答，并给出版本和监听的端口：

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

在你另行告知之前，服务器没有任何可用来回答的内容，所以每个请求都得到 `404 Not Found`：

```bash status=404
curl -i http://localhost:1080/inventory/1
```

[运行服务器](running.md)介绍了其他运行方式：Docker Compose、Helm、Testcontainers，以及通过 JUnit 和 Spring 集成从 Java 测试中运行。

## 告诉它该回答什么

**期望**（expectation）把一个请求匹配器与一个动作配成一对。匹配器说明它适用于哪些请求；动作说明如何处理这些请求，这里是用响应作答。这个期望用库存数量回答 `GET /inventory/42`。可以从测试代码发送它，也可以用 `curl`（**REST API** 标签页）：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/inventory/42")
    )
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(
        status_code=200,
        headers={"Content-Type": ["application/json"]},
        body='{"sku": "42", "inStock": 3}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42"
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

<!-- /tabs -->

服务器以 `201 Created` 作答，并附上它所存储的期望，现在带有 `id` 以及它填入的默认值：不限的 `times` 和 `timeToLive`，所以只要服务器还在运行，它就回答每个匹配的请求。现在这个请求得到了库存数量：

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 27

{"sku": "42", "inStock": 3}
```

匹配器能测试的远不止方法和路径：查询参数、标头、cookie，以文本、JSON、XML 或模式表示的主体，或者 OpenAPI 规范的某个操作。动作也可以把请求转发给真实服务、回调你的代码，或者断开连接。[创建期望](creating-expectations.md)介绍了每一种；[客户端](clients.md)说明了去哪里获取你所用语言的客户端。

## 让你的代码指向它

配置被测代码，让它在原本调用库存服务的地方调用 `http://localhost:1080`：配置中的基础 URL、环境变量，或你的测试设置的属性。所有被模拟服务的请求都发往同一个端口；请让每个服务的期望使用各自的路径，或者通过 `Host` 标头区分它们。

当被测代码无法重新配置时，例如地址固定在某个库里，服务器可以改为作为代理置于链路之中（[代理快速入门](proxy.md)）。

## 检查你的代码发送了什么

服务器会记录它收到的每个请求，无论是否有期望匹配它。**验证**（verification）询问已记录的请求是否包含你所期望的那些请求，次数也符合你的期望。这个验证检查被测代码恰好请求了一次商品 42：

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withMethod("GET")
        .withPath("/inventory/42"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
// 至少一次且至多一次
await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

成立的验证回答 `202 Accepted`，客户端正常返回。失败的验证回答 `406 Not Acceptable`，客户端以同样的消息失败。再来询问商品 7，代码从未请求过它：

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/7" },
  "times": { "atLeast": 1 }
}'
```

消息会指明期望的内容，列出收到的请求，并以最接近的请求及其差异字段的摘要结尾：

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. GET /inventory/42 differs in: path
    2. GET /inventory/1 differs in: path
```

要查看已记录的请求本身，可以检索它们，并用任意请求匹配器过滤：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/42" }'
```

[验证](verification.md)涵盖请求序列、验证服务器给出的响应，以及等待稍后到达的请求。

## 在测试之间重置

期望和已记录的请求会一直保留，直到你移除它们。请在每个测试之前重置服务器，这样一个测试的期望就不会回答另一个测试的请求，它的请求也不会计入另一个测试的验证：

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

客户端有同样的调用：Java 和 JavaScript 中是 `mockServer.reset()`，Python 中是 `mock_server.reset()`。重置之后，商品 42 又变成未知的了：

```bash status=404
curl -i http://localhost:1080/inventory/42
```

若只想移除部分期望或部分已记录的请求，请参阅[清除与重置](clearing-and-resetting.md)。整个测试套件共用一台服务器、在测试之间重置，比每个测试一台服务器快得多（[快速测试](fast-tests.md)）。

## 服务器如何选择回答

当多个期望匹配某个请求时，服务器选取 `priority` 最高的那个（除非你设置，否则为 `0`）；优先级相同时，选取最先创建的。次数 `times` 有限的期望在用完后就不再匹配，由该顺序中的下一个作答。当没有任何期望匹配时，服务器回答 `404 Not Found`，除非它被设置为把这类请求代理给真实服务（[代理快速入门](proxy.md)）。

```mermaid
flowchart TD
    accTitle: mock-server 如何选择对请求的回答
    R[请求到达] --> Q{是否有活动的期望与它匹配？}
    Q -->|是| P[取优先级最高的，然后是最早的]
    P --> A[执行它的动作并记一次使用]
    Q -->|否| N[回答 404 Not Found]
```

这样的顺序让故障很容易模拟。要测试库存服务短暂不可用时被测代码是否会重试，请添加一个只回答一次 `503` 的期望，其优先级高于正常回答的那个。两者都发送，如[告诉它该回答什么](#告诉它该回答什么)中那样：

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}
```

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 503 },
  "times": { "remainingTimes": 1 },
  "priority": 10
}
```

第一个请求得到 `503`，这个期望随之用尽；此后的每个请求都得到库存数量：

```bash status=503,200,200
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

按顺序给出的响应、随机失败的一部分请求，以及回答取决于之前请求的流程，见[创建期望](creating-expectations.md)和[有状态场景](stateful-scenarios.md)。

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 按标头、查询参数或主体匹配，并用转发或回调代替直接作答 | [创建期望](creating-expectations.md) |
| 在测试内部为每次测试运行启动一台服务器 | [Testcontainers](testcontainers.md) |
| 从 OpenAPI 规范创建期望，或在启动时从文件加载 | [OpenAPI 与 WSDL](openapi.md)、[初始化期望](initializing-expectations.md) |
| 录制真实服务的流量并回放 | [录制与回放](record-and-replay.md) |
| 找出请求为什么没有匹配 | [匹配问题排查](troubleshooting-matching.md) |
| 实时查看期望和请求 | [仪表板](dashboard.md) |
| 模拟 gRPC、GraphQL 或 LLM 提供方 | [gRPC](grpc.md)、[GraphQL](graphql.md)、[LLM 响应模拟](llm-response-mocking.md) |
| 更改端口、日志、内存限制或 TLS | [配置](configuration.md) |
