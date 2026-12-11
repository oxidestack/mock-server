# 响应前后的动作

<!-- languages:begin -->
[English](../../../guide/before-and-after-actions.md) · [Русский](../../ru/guide/before-and-after-actions.md) · **中文** · [Español](../../es/guide/before-and-after-actions.md)
<!-- languages:end -->
<!-- translation of docs/guide/before-and-after-actions.md: 81efa9d452b3 -->

期望（expectation）回答请求，它也可以自己发送请求。**后置动作**（after-action）在响应发出之后发送请求（即 **webhook**）或调用回调：例如通知仓库有新订单、把流量复制到第二个服务、
通知多个系统。**前置动作**（before-action）在响应之前运行，可以把响应扣住，直到某个依赖作出应答，或在依赖无法连接时用 `502` 取代响应。

```mermaid
sequenceDiagram
    accTitle: 前置动作、响应和后置动作的顺序
    participant C as 被测代码
    participant M as mock-server
    participant F as 欺诈检查
    participant W as 仓库
    C->>M: POST /orders
    M->>F: 前置动作（响应等待）
    F-->>M: 任意应答
    M-->>C: 201 Created
    M->>W: 后置动作（无人等待）
```

示例以商店的订单服务为背景。每个 webhook 都发往 `localhost:1080`，即服务器本身，这样你无需任何其他东西即可运行它们，并用验证检查 webhook 是否送达。

## 响应之后通知另一个服务

`afterActions` 列出响应发出之后要做的事。这里新订单得到 `201` 的响应，并通知仓库。webhook 的 `Host` 头指明它发往何处：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.AfterAction.afterAction;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("POST").withPath("/orders"))
    .withAfterActions(
        afterAction().withHttpRequest(
            request()
                .withMethod("POST")
                .withPath("/warehouse/notifications")
                .withHeader("Host", "localhost:1080")
                .withBody("new order from {$request.body#/customer}")
        )
    )
    .respond(response().withStatusCode(201));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'POST', path: '/orders' },
  httpResponse: { statusCode: 201 },
  afterActions: [
    {
      httpRequest: {
        method: 'POST',
        path: '/warehouse/notifications',
        headers: { Host: ['localhost:1080'] },
        body: 'new order from {$request.body#/customer}',
      },
    },
  ],
});
```

**Python**

```python
from mockserver import MockServerClient, AfterAction, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/orders"),
        http_response=HttpResponse(status_code=201),
        after_actions=[
            AfterAction(
                http_request=HttpRequest(
                    method="POST",
                    path="/warehouse/notifications",
                    headers={"Host": ["localhost:1080"]},
                    body="new order from {$request.body#/customer}",
                )
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/orders" },
  "httpResponse": { "statusCode": 201 },
  "afterActions": [
    {
      "httpRequest": {
        "method": "POST",
        "path": "/warehouse/notifications",
        "headers": { "Host": ["localhost:1080"] },
        "body": "new order from {$request.body#/customer}"
      }
    }
  ]
}'
```

<!-- /tabs -->

也给仓库设一个期望，让它能应答，然后下一个订单：

```bash status=201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/warehouse/notifications" },
  "httpResponse": { "statusCode": 202 }
}'
curl -i -X POST http://localhost:1080/orders -d '{"customer": "c-1001"}'
```

订单立即得到 `201`，通知随后发出。片刻之后仓库收到了它，其中的客户取自订单的请求体：

```bash status=202
sleep 1
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/warehouse/notifications", "body": "new order from c-1001" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

后置动作从不改变或延迟响应：无论 webhook 的目标如何应答，或者根本连不上，客户端都已经拿到了响应。它的应答会被丢弃，失败会记入日志。多个后置动作彼此独立运行。

## 在 webhook 中使用请求中的值

webhook 的字段可以包含**运行时表达式**，服务器在发送前会把它们替换为触发该 webhook 的请求中的值：

| 表达式 | 值 |
| --- | --- |
| `{$url}` | 请求的协议、`Host` 和路径，如 `http://localhost:1080/orders` |
| `{$request.method}` | 方法 |
| `{$request.path.sku}` | 路径参数 |
| `{$request.query.currency}` | 查询参数 |
| `{$request.header.X-Request-Id}` | 请求头 |
| `{$request.body#/customer}` | JSON 请求体的某个字段，按 [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) 取值 |

它们会在 webhook 的路径、请求头的值和请求体中被解析。缺失的值变为空文本。解析为绝对 URL 的路径，如 `{$request.body#/callbackUrl}`，还会设置 webhook 的主机和协议，
因此被测代码可以自己指定回调发往何处。这些就是 OpenAPI 回调的表达式（[OpenAPI](../../../guide/openapi.md)）。

### 用模板构建 webhook

如果需要的不只是填入值，例如 JSON 请求体、条件或生成的值，可以把 webhook 写成 `httpRequestTemplate`：一个 Mustache 或 Velocity
[响应模板](../../../guide/response-templates.md)，其输出就是整个请求，包括 `Host` 头。模板把触发请求作为 `request` 看到，并可使用所有辅助函数。收到一笔付款时，下面这个模板把它记入总账：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "httpResponse": { "statusCode": 201 },
  "afterActions": [
    {
      "httpRequestTemplate": {
        "templateType": "VELOCITY",
        "template": "{ 'method': 'POST', 'path': '/ledger/entries', 'headers': { 'Host': [ 'localhost:1080' ] }, 'body': { 'amount': '$!esc.java($jsonPath.find(\"$.amount\"))', 'bookedAt': '$!now_iso_8601' } }"
      }
    }
  ]
}
EOF
```

对于 `{"amount": "19.99"}` 的付款，总账收到 `{"amount": "19.99", "bookedAt": "..."}`。

- 执行失败的模板，或输出不是有效请求的模板，会被记入日志，并且不发送任何内容。
- 运行时表达式不会应用于模板生成的 webhook；模板自己读取请求。它只能看到请求，看不到客户端得到的响应。它自己的 `delay`、`responseOverride` 和
  `responseModifier` 会被忽略：请使用动作的 `delay`。
- 本服务器不运行 `JAVASCRIPT` 模板：它会失败，并且不发送任何内容。

> [!WARNING]
> 模板的输出会被解析为 webhook，因此未经转义写入其中的请求值可能添加字段，例如一个 `Host`，把 webhook 及其请求头中的任何凭据发往调用方选定的服务器。
> 在 Velocity 中，JSON 字符串内的值用 `$esc.java(...)` 转义，路径中的值用 `$esc.url(...)` 转义。Mustache 的 `{{ }}` 转义 HTML，
> 这能挡住引号，但挡不住结尾的反斜杠：对来自请求的值，请优先使用 Velocity。除非信任每一个调用方，否则不要用请求构建主机、端口或 URL；
> 在 webhook 目标可能来自请求的场合，请开启 `forwardProxyBlockPrivateNetworks`（[配置](configuration.md)）：它会拒绝私有、回环和链路本地地址。

## 响应之前等待依赖

发送 webhook 的前置动作会扣住响应，直到 webhook 得到应答。设置 `"failurePolicy": "FAIL_FAST"` 后，无法发送、或在 `timeout` 内得不到应答的
webhook 会用 `502 Bad Gateway` 取代响应。这里每次账户查询都先询问欺诈检查服务，两秒后放弃：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.AfterAction.beforeAction;

import org.mockserver.model.Delay;
import org.mockserver.model.FailurePolicy;

mockServer
    .when(request().withMethod("GET").withPath("/accounts/c-1001"))
    .withBeforeActions(
        beforeAction()
            .withHttpRequest(
                request()
                    .withMethod("GET")
                    .withPath("/fraud-check/c-1001")
                    .withHeader("Host", "localhost:1080")
            )
            .withTimeout(Delay.seconds(2))
            .withFailurePolicy(FailurePolicy.FAIL_FAST)
    )
    .respond(response().withBody("{\"customer\": \"c-1001\", \"status\": \"ACTIVE\"}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/accounts/c-1001' },
  httpResponse: { body: JSON.stringify({ customer: 'c-1001', status: 'ACTIVE' }) },
  beforeActions: [
    {
      httpRequest: { method: 'GET', path: '/fraud-check/c-1001', headers: { Host: ['localhost:1080'] } },
      timeout: { timeUnit: 'SECONDS', value: 2 },
      failurePolicy: 'FAIL_FAST',
    },
  ],
});
```

**Python**

```python
from mockserver import Delay

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="GET", path="/accounts/c-1001"),
        http_response=HttpResponse(body='{"customer": "c-1001", "status": "ACTIVE"}'),
        before_actions=[
            AfterAction(
                http_request=HttpRequest(
                    method="GET", path="/fraud-check/c-1001", headers={"Host": ["localhost:1080"]}
                ),
                timeout=Delay(time_unit="SECONDS", value=2),
                failure_policy="FAIL_FAST",
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/accounts/c-1001" },
  "httpResponse": { "body": "{\"customer\": \"c-1001\", \"status\": \"ACTIVE\"}" },
  "beforeActions": [
    {
      "httpRequest": {
        "method": "GET",
        "path": "/fraud-check/c-1001",
        "headers": { "Host": ["localhost:1080"] }
      },
      "timeout": { "timeUnit": "SECONDS", "value": 2 },
      "failurePolicy": "FAIL_FAST"
    }
  ]
}'
```

<!-- /tabs -->

欺诈检查由服务器自己应答，所以查询成功。前置动作只看能否联系上依赖，不看其状态：即使这里欺诈检查因为没有对应的期望而得到 `404`，响应也照样放行。

```bash
curl -s http://localhost:1080/accounts/c-1001; echo
```

```text
{"customer": "c-1001", "status": "ACTIVE"}
```

欺诈检查服务宕机时，客户端得到 `502` 和说明原因的响应体。把第二个账户的检查指向一个没有任何程序监听的端口：

```bash status=201,502
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/accounts/c-2002" },
  "httpResponse": { "body": "{\"customer\": \"c-2002\", \"status\": \"ACTIVE\"}" },
  "beforeActions": [
    {
      "httpRequest": { "method": "GET", "path": "/fraud-check/c-2002", "headers": { "Host": ["localhost:1"] } },
      "failurePolicy": "FAIL_FAST"
    }
  ]
}'
curl -i http://localhost:1080/accounts/c-2002
```

`502` 的响应体中带有原因：

```text
before-action failed: Unable to connect to socket localhost/127.0.0.1:1
```

在 `timeout` 内得不到应答的 webhook 会在那时放弃，但其原因提到的是服务器的 `maxSocketTimeout`，而不是已经耗尽的 `timeout`。在默认设置下，
耗时超过上面两秒的欺诈检查会得到：

```text
before-action failed: Response was not received from MockServer after 20000 milliseconds, to wait longer please use "mockserver.maxSocketTimeout" system property or ConfigurationProperties.maxSocketTimeout(long milliseconds)
```

默认策略 `BEST_EFFORT` 会记录失败并照常响应。带有 `"blocking": false` 的前置动作在响应之前启动，但不被等待，这使它成为在响应之前发出的通知。

## 按顺序运行多个步骤

`steps` 用一个有序列表描述整个流水线，取代 `beforeActions`、动作和 `afterActions`。恰有一个步骤是 `responder`，它的动作就是响应；它之前的步骤像前置动作一样运行，
它之后的像后置动作一样运行。下面的退款先记入总账（总账无法连接时客户端得到 `502`），然后被接受，再通知仓库：

```bash status=201,201,202
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/ledger/entries" },
  "httpResponse": { "statusCode": 201 }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/refunds" },
  "steps": [
    {
      "httpRequest": { "method": "POST", "path": "/ledger/entries", "headers": { "Host": ["localhost:1080"] } },
      "failurePolicy": "FAIL_FAST"
    },
    { "httpResponse": { "statusCode": 202, "body": "refund accepted" }, "responder": true },
    {
      "httpRequest": { "method": "POST", "path": "/warehouse/notifications", "headers": { "Host": ["localhost:1080"] } }
    }
  ]
}'
curl -i -X POST http://localhost:1080/refunds -d '{"order": "1001"}'
```

服务器会拒绝无法运行的步骤列表，返回 `400` 和原因，例如 `invalid expectation steps:
steps must contain exactly one step with responder=true, but none found`。规则如下：

- 恰有一个步骤带有 `"responder": true`，并且每个步骤恰有一个目标；
- webhook（`httpRequest`）不能是 responder；
- `httpError` 必须是唯一的步骤；
- `steps` 不能与 `beforeActions` 组合，也不能与期望顶层的响应动作组合；`afterActions` 可以，并在整个列表之后运行。

在 Java 客户端中，用 `withSteps(ExpectationStep...)` 设置列表，并用 `upsert()` 发送，而不是 `respond()`，后者会添加一个顶层动作；在 Python 中使用 `with_steps([...])`。

## 参考

### 动作

`beforeActions` 和 `afterActions` 各接受一个动作或一个列表。一个动作有一个目标，并可选地带有运行前的 `delay`。

| 目标 | 作用 |
| --- | --- |
| `httpRequest` | 发送 webhook，并解析运行时表达式 |
| `httpRequestTemplate` | 发送由 Mustache 或 Velocity 模板构建的 webhook |
| `httpClassCallback` | 调用回调插件导出的类（[回调](callbacks.md)） |
| `httpObjectCallback` | 回调通过 WebSocket 连接的客户端 |

前置动作还接受：

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `blocking` | `true` | 响应是否等待 webhook |
| `timeout` | 服务器的 `maxSocketTimeout` | 阻塞型 webhook 最多可以花多长时间，形如 `{"timeUnit": "SECONDS", "value": 2}` |
| `failurePolicy` | `BEST_EFFORT` | `FAIL_FAST` 在 webhook 失败时返回 `502`；`BEST_EFFORT` 记录日志并照常响应 |

只有 webhook 会阻塞：回调形式的前置动作总是在不让响应等待的情况下运行，即使标为阻塞也一样。webhook 在无法发送、连接失败或未能及时得到应答时视为失败；
返回的任何状态都算作应答。因目标是私有地址（开启 `forwardProxyBlockPrivateNetworks` 时）而被拒绝的 `FAIL_FAST` webhook 也视为失败。

### 步骤

一个步骤有一个目标，以及字段 `responder`、`delay`、`blocking`、`timeout` 和 `failurePolicy`（后三个用于 responder 之前的步骤）。

| 目标 | 可作 responder？ |
| --- | --- |
| `httpResponse` | 是 |
| `httpForward`、`httpOverrideForwardedRequest` | 是；作为旁路步骤时，转发请求的应答会被丢弃 |
| `httpClassCallback`、`httpObjectCallback` | 是 |
| `httpError` | 是，且必须是唯一的步骤 |
| `httpRequest` | 否；唯一可以阻塞的目标 |

### 事件顺序

1. 前置动作（或 responder 之前的步骤），按顺序执行。失败的 `FAIL_FAST` webhook 返回 `502`，动作不再运行。
2. 动作，写出响应。
3. 后置动作（或 responder 之后的步骤），在响应写出之后执行。第 1 步产生 `502` 之后，后置动作仍会运行；responder 之后的步骤则不会。

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 根据请求构建 webhook 或响应 | [响应模板](../../../guide/response-templates.md) |
| 检查 webhook 是否送达目标 | [验证](../../../guide/verification.md) |
| 根据 OpenAPI 规范回应回调 | [OpenAPI](../../../guide/openapi.md) |
| 把请求转发给真实服务而不是自己应答 | [创建期望](../../../guide/creating-expectations.md) |
