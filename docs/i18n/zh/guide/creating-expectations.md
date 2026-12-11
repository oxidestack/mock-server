# 创建期望

<!-- languages:begin -->
[English](../../../guide/creating-expectations.md) · [Русский](../../ru/guide/creating-expectations.md) · **中文** · [Español](../../es/guide/creating-expectations.md)
<!-- languages:end -->
<!-- translation of docs/guide/creating-expectations.md: 1175383a18f1 -->

期望是服务器遵循的一条规则：当这样的请求到来时，做那件事。本页展示如何创建、限制、排序、标记和替换期望；它所链接的页面详细列出了所有请求匹配器和所有动作。
如果你还没有运行过服务器，请先阅读[入门](../../../guide/getting-started.md)。

```mermaid
flowchart TD
    accTitle: 期望的组成部分
    accDescr: 期望包含一个请求匹配器、一个动作，以及决定它何时生效、按什么顺序被尝试的设置。
    E[期望] --> M[请求匹配器：哪些请求]
    E --> A[动作：对它们做什么]
    E --> L[times 和 timeToLive：它保持生效多久]
    E --> P[priority 和 percentage：它何时胜出]
    E --> I[id、namespace、metadata：如何再次找到它]
```

本页的示例模拟[入门](../../../guide/getting-started.md)中的库存服务：被测代码通过 `GET /inventory/42` 询问商品 42 有多少库存。

## 创建期望

从测试代码发送期望，或者把它作为 JSON 发送到 `PUT /mockserver/expectation`（**REST API** 标签页）。下面这个期望用库存数量响应每一个 `GET /inventory/42`：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(response().withStatusCode(200).withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ method: 'GET', path: '/inventory/42' })
  .respond({ statusCode: 200, body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

服务器返回 `201 Created`，并以 JSON 数组形式返回它存储的期望，每个都带有分配给它的 `id` 和填入的默认值。要一次创建多个，在一个请求中发送一个期望的 JSON 数组。
没有动作的期望会被 `400 Bad Request` 拒绝，并附带一条列出缺失内容的消息。

无论由哪个客户端发送，JSON 都是一样的，所以这些页面上的每个示例都可以用 `curl` 发送；[API 参考](api.md)介绍了端点，[客户端](../../../guide/clients.md)说明去哪里获取你所用语言的客户端。
没有某个字段的类型化设置方法的客户端，以 JSON 形式接受期望：JavaScript 中用 `mockAnyResponse({...})`，Python 中用
`upsert(Expectation.from_dict({...}))`。

## 选择它适用于哪些请求

`httpRequest` 部分是**请求匹配器**。你给出的每个字段都必须匹配；省略的字段匹配任何内容，所以 `{}` 匹配每一个请求。请求匹配器可以测试：

| 匹配对象 | 参见 |
| --- | --- |
| 方法、路径、路径参数、查询参数、头、Cookie | [请求匹配器](../../../guide/request-matchers.md) |
| 协议、TLS、客户端地址、JWT 的声明 | [请求匹配器](../../../guide/request-matchers.md) |
| 正文：文本、JSON、XML、模式、表单、文件上传、GraphQL | [匹配请求正文](body-matchers.md) |
| 若干匹配器之一，或 if/then/else | [请求匹配器](../../../guide/request-matchers.md) |
| OpenAPI 规范的某个操作 | [请求匹配器](../../../guide/request-matchers.md) |

同样的请求匹配器 JSON 在服务器接受它的所有地方选择请求：在期望中、在[验证](../../../guide/verification.md)中、在[检索已记录的请求](../../../guide/debugging.md)时，以及在[清除](clearing-and-resetting.md)时。

## 选择它做什么

期望的其余部分是它的**动作**，恰好是下面这些字段之一：

| 动作 | 字段 | 页面 |
| --- | --- | --- |
| 用你描述的响应作答 | `httpResponse` | [响应](../../../guide/response-actions.md) |
| 用模板根据请求构建的响应作答 | `httpResponseTemplate` | [响应模板](../../../guide/response-templates.md) |
| 把请求转发给真实服务 | `httpForward`、`httpOverrideForwardedRequest`、`httpForwardTemplate` | [转发请求](../../../guide/forward-actions.md) |
| 转发，并在服务失败时用后备响应作答 | `httpForwardWithFallback` | [转发请求](../../../guide/forward-actions.md) |
| 让你的测试代码或插件来决定 | `httpResponseObjectCallback`、`httpResponseClassCallback`，以及它们的转发形式 | [回调](callbacks.md) |
| 断开连接或发送不是 HTTP 的字节 | `httpError` | [错误与断开的连接](../../../guide/error-actions.md) |
| 像 LLM 提供商那样作答 | `httpLlmResponse` | [响应](../../../guide/response-actions.md) |
| 接受 WebSocket 并交换消息 | `httpWebSocketResponse` | [响应](../../../guide/response-actions.md) |
| 依次从一组响应中作答 | `httpResponses` | [有状态场景](../../../guide/stateful-scenarios.md) |

## 限制响应的次数和时长

默认情况下，只要服务器在运行，期望就会响应每一个匹配的请求。`times` 限制它响应的请求数；`timeToLive` 限制它保持生效的时间，从创建时算起。
两者之一耗尽后，该期望不再匹配，由[匹配顺序](#匹配顺序)中的下一个期望作答，没有下一个时返回 `404`。

这个期望响应接下来一分钟内关于商品 42 的前两个请求：

<!-- tabs -->

**Java**

```java
import java.util.concurrent.TimeUnit;
import org.mockserver.matchers.TimeToLive;
import org.mockserver.matchers.Times;

mockServer
    .when(
        request().withPath("/inventory/42"),
        Times.exactly(2),
        TimeToLive.exactly(TimeUnit.SECONDS, 60L)
    )
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withTimes(2)
  .withTimeToLive({ timeUnit: 'SECONDS', timeToLive: 60, unlimited: false })
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import Times, TimeToLive

mock_server.when(
    HttpRequest(path="/inventory/42"),
    times=Times.exactly(2),
    time_to_live=TimeToLive.exactly(60, "SECONDS"),
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=200,201
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "times": { "remainingTimes": 2 },
  "timeToLive": { "timeUnit": "SECONDS", "timeToLive": 60 }
}'
```

<!-- /tabs -->

第三个请求找不到生效的期望：

```bash status=200,200,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

## 匹配顺序

当有多个生效的期望匹配一个请求时，服务器取 `priority` 最高的那个；优先级相同时，取最先创建的。只有它作答，也只有它的 `times` 会记一次使用。

```mermaid
flowchart TD
    accTitle: 服务器如何选出响应请求的期望
    R[请求到达] --> C[取其命名空间中生效的期望和全局期望]
    C --> O[排序：priority 最高的在前，然后最旧的在前]
    O --> N{下一个期望匹配该请求吗？}
    N -->|否| N2{还有剩余的吗？}
    N2 -->|是| N
    N2 -->|否| X[404 Not Found，或代理该请求]
    N -->|是| PC{它的 percentage 允许这次作答吗？}
    PC -->|否| N2
    PC -->|是| A[执行它的动作并记一次使用]
```

两个匹配器相同的期望，第一个响应三次，第二个响应两次，会按这样的顺序响应五个请求：第一个、第一个、第一个、第二个、第二个。

### 默认响应

负的优先级把期望排在所有其他期望之后。配上能匹配一切的匹配器，它就会响应其他期望都不响应的请求，这里用 `503` 代替 `404`：

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {},
  "httpResponse": { "statusCode": 503, "body": "inventory is down" },
  "priority": -10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

商品 42 得到它的库存数量；其他所有请求得到默认响应：

```bash status=200,503
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/7
```

### 只响应一部分请求：`percentage`

`percentage`（`0` 到 `100`）让期望只响应它所匹配请求中的这一比例，对每个请求随机选择。它放过的请求落到匹配顺序中的下一个期望。省略它或设为 `100`
则响应每个请求；`0` 永不响应。把它用在有时会失败的依赖上：用下面的期望，关于商品 42 的请求大约每五个有一个得到 `503`，其余得到库存数量。

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withPercentage(20)
    .withPriority(10)
    .respond(response().withStatusCode(503));

mockServer
    .when(request().withPath("/inventory/42"))
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { statusCode: 503 },
  percentage: 20,
  priority: 10,
});
await mockServer
  .when({ path: '/inventory/42' })
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
from mockserver import Expectation

mock_server.upsert(Expectation(
    http_request=HttpRequest(path="/inventory/42"),
    http_response=HttpResponse(status_code=503),
    percentage=20,
    priority=10,
))
mock_server.when(HttpRequest(path="/inventory/42")).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "statusCode": 503 },
  "percentage": 20,
  "priority": 10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

需要发生固定次数然后停止的失败，用 `times` 限制（如[入门](../../../guide/getting-started.md)中那样），或用
[在若干次失败后恢复](../../../guide/response-actions.md)的响应。跨整个服务注入的故障见[混沌测试](chaos-testing.md)。

## 更改期望：按 id 更新

用某个生效期望已有的 `id` 创建的期望会替换那个期望，并保留它在匹配顺序中的位置；不带 `id` 创建的期望会得到一个新的随机 UUID。当测试需要更改某个期望时，请给期望指定你自己的 id，
例如商品 42 售罄的时候：

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withId("stock-42")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

// 稍后在测试中：相同的 id 会替换它
mockServer
    .when(request().withPath("/inventory/42"))
    .withId("stock-42")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 0}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withId('stock-42')
  .respond({ body: '{"sku": "42", "inStock": 3}' });

// 稍后在测试中：相同的 id 会替换它
await mockServer
  .when({ path: '/inventory/42' })
  .withId('stock-42')
  .respond({ body: '{"sku": "42", "inStock": 0}' });
```

**Python**

```python
mock_server.when(HttpRequest(path="/inventory/42")).with_id("stock-42").respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)

# 稍后在测试中：相同的 id 会替换它
mock_server.when(HttpRequest(path="/inventory/42")).with_id("stock-42").respond(
    HttpResponse(body='{"sku": "42", "inStock": 0}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 0}" }
}'
```

<!-- /tabs -->

服务器现在只有一个期望，商品 42 已经缺货：

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku": "42", "inStock": 0}
```

id 还可以用来移除某个期望（[清除与重置](clearing-and-resetting.md)），并在[仪表盘](../../../guide/dashboard.md)和日志中找到它。

## 在团队之间共享一个服务器：命名空间

带有 `namespace` 的期望只响应在 `X-MockServer-Namespace` 头中指明相同命名空间的请求（该头的名称由 `matchNamespaceHeader` 设置决定，见[配置](configuration.md)）。
没有命名空间的期望是**全局**的：它响应任何命名空间或没有命名空间的请求。没有该头的请求只由全局期望响应。空的或只有空格的命名空间等于没有命名空间。

这让多个测试套件可以共享一个服务器而不会响应彼此的请求：每个套件发送自己的头，并在自己的命名空间中创建期望。

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/42"))
    .withNamespace("checkout-tests")
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { body: '{"sku": "42", "inStock": 3}' },
  namespace: 'checkout-tests',
});
```

**Python**

```python
mock_server.upsert(Expectation(
    http_request=HttpRequest(path="/inventory/42"),
    http_response=HttpResponse(body='{"sku": "42", "inStock": 3}'),
    namespace="checkout-tests",
))
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "namespace": "checkout-tests"
}'
```

<!-- /tabs -->

只有该命名空间中的请求才能得到库存数量：

```bash status=200,404,404
curl -i -H 'X-MockServer-Namespace: checkout-tests' http://localhost:1080/inventory/42
curl -i -H 'X-MockServer-Namespace: search-tests' http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

之后每个套件可以只移除自己的期望和请求（[清除与重置](clearing-and-resetting.md)）；另见[并行运行测试](../../../guide/running-tests-in-parallel.md)。

## 给期望加标签：metadata

`metadata` 是你附加到期望上的一个标签 JSON 对象：负责人、测试名称、标签列表。服务器把它与期望一起存储，在你检索期望时返回它，在仪表盘中显示它，并把它写入持久化的期望文件；
它绝不会改变期望匹配哪些请求。键是字符串；值可以是任何 JSON。按期望的 id 只更改其 metadata，会就地更新它。

<!-- tabs -->

**Java**

```java
import java.util.List;

mockServer
    .when(request().withPath("/inventory/42"))
    .withMetadata("owner", "checkout-team")
    .withMetadata("tags", List.of("smoke", "inventory"))
    .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .withMetadata('owner', 'checkout-team')
  .withMetadata('tags', ['smoke', 'inventory'])
  .respond({ body: '{"sku": "42", "inStock": 3}' });
```

**Python**

```python
mock_server.when(HttpRequest(path="/inventory/42")).with_metadata(
    {"owner": "checkout-team", "tags": ["smoke", "inventory"]}
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "metadata": { "owner": "checkout-team", "tags": ["smoke", "inventory"] }
}'
```

<!-- /tabs -->

用查询参数 `metadataKey`、`metadataValue` 和 `metadataJsonPath`，按 metadata 检索或清除期望
（[清除与重置](clearing-and-resetting.md)、[日志与调试](../../../guide/debugging.md)）。Metadata 计入服务器为期望允许的内存：请保持它很小，绝不要在其中放入机密。
其他客户端也接受它：Go `.WithMetadataEntry(key, value)`、.NET `.WithMetadata(key, value)`、Ruby `.with_metadata(...)`、
Rust `.metadata_entry(key, value)`、PHP `->withMetadata([...])`。

## 随时间变化的响应

期望也可以对每个请求用不同的响应作答（`httpResponses`），或参与一个命名场景，由请求推进该场景的状态（`scenarioName`、`scenarioState`、`newScenarioState`）。
两者都在[有状态场景](../../../guide/stateful-scenarios.md)中介绍。在响应之前或之后发出的额外调用，例如 webhook，见[前置与后置动作](before-and-after-actions.md)。

## 参考

期望的字段，以 JSON 表示：

| 字段 | 内容 | 默认值 |
| --- | --- | --- |
| `httpRequest` | 请求匹配器（[请求匹配器](../../../guide/request-matchers.md)） | 匹配每个请求 |
| 一个动作字段 | 做什么（[选择它做什么](#选择它做什么)） | 必填 |
| `times` | `{ "remainingTimes": n }`，或 `{ "unlimited": true }` | 不限 |
| `timeToLive` | `{ "timeUnit": "SECONDS", "timeToLive": n }`；单位从 `NANOSECONDS` 到 `DAYS`，或 `{ "unlimited": true }` | 不限 |
| `priority` | 整数；越大越先尝试，负数排在默认的 `0` 之后 | `0` |
| `percentage` | `0` 到 `100`：它所响应的匹配请求的比例 | `100` |
| `id` | 它的标识；带有已有 id 的新期望会替换那一个 | 随机 UUID |
| `namespace` | 请求必须携带的 `X-MockServer-Namespace` 的值 | 无：全局 |
| `metadata` | 标签 JSON 对象 | 无 |
| `httpResponses`、`responseMode`、`scenarioName`、`scenarioState`、`newScenarioState` | 变化的响应（[有状态场景](../../../guide/stateful-scenarios.md)） | 无 |
| `beforeActions`、`afterActions` | 动作前后的额外调用（[前置与后置动作](before-and-after-actions.md)） | 无 |

设置这些字段的客户端方法：

| 字段 | Java | JavaScript | Python |
| --- | --- | --- | --- |
| `times`、`timeToLive`、`priority` | `when(request, Times, TimeToLive, priority)` | `.withTimes(n)`、`.withTimeToLive({...})`、`.withPriority(n)` | `when(request, times=, time_to_live=, priority=)` |
| `id` | `.withId(id)` | `.withId(id)` | `.with_id(id)` |
| `percentage` | `.withPercentage(n)` | JSON，`mockAnyResponse` | `Expectation(percentage=n)` |
| `namespace` | `.withNamespace(name)` | JSON，`mockAnyResponse` | `Expectation(namespace=name)` |
| `metadata` | `.withMetadata(key, value)`、`.withMetadata(map)` | `.withMetadata(key, value)`、`.withMetadata(object)` | `.with_metadata(key, value)`、`.with_metadata(dict)` |

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 不只按路径匹配 | [请求匹配器](../../../guide/request-matchers.md)、[匹配请求正文](body-matchers.md) |
| 塑造响应、让它变慢或把它断开 | [响应](../../../guide/response-actions.md)、[错误与断开的连接](../../../guide/error-actions.md) |
| 把请求传给真实服务 | [转发请求](../../../guide/forward-actions.md) |
| 找出某个请求为何没有匹配 | [排查匹配问题](../../../guide/troubleshooting-matching.md) |
| 检查你的代码发送了什么 | [验证](../../../guide/verification.md) |
| 从文件或 OpenAPI 规范加载期望 | [初始化期望](../../../guide/initializing-expectations.md)、[OpenAPI 和 WSDL](../../../guide/openapi.md) |
