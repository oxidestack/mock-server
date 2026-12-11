# 有状态场景

<!-- languages:begin -->
[English](../../../guide/stateful-scenarios.md) · [Русский](../../ru/guide/stateful-scenarios.md) · **中文** · [Español](../../es/guide/stateful-scenarios.md)
<!-- languages:end -->
<!-- translation of docs/guide/stateful-scenarios.md: cc61d7b39eae -->

有些服务对同一个请求的应答会随时间变化：订单在付款之前处于待处理状态，支付提供商先失败两次然后成功，作业在启动几秒后完成。本页展示如何让
mock-server 做到同样的事，以便测试轮询、重试或遵循多步流程的代码。

有两种工具，可以组合使用：

- **场景（scenario）**是一个具名状态，期望（expectation）读取并改变它：期望可以只在某个状态下适用，并在应答时把场景移到另一个状态；
- 带有**多个应答**的期望对每个匹配的请求依次用其中的下一个应答，不需要任何场景。

示例围绕同一个订单 `1001`，经过一家商店的订单服务。在被测代码为它付款之前它处于待处理，然后是已付款，再然后是已发货：

```mermaid
stateDiagram-v2
    accTitle: 场景 Order1001 的状态
    accDescr: 场景从 Started 开始，发送付款时进入 Paid，计时器触发或测试将其移动时进入 Shipped。
    [*] --> Started
    Started --> Paid: POST /orders/1001/payment
    Paid --> Shipped: 计时器或测试
```

## 在一次请求之后以不同方式应答

给同一个流程的期望相同的 `scenarioName`。`scenarioState` 指明期望在哪个状态下适用；`newScenarioState` 指明期望应答时场景移到哪个状态。
每个场景都从状态 `Started` 开始。

这三个期望让 `GET /orders/1001` 在被测代码发送付款之前应答 `PENDING`，之后应答 `PAID`：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/orders/1001"))
    .withScenarioName("Order1001")
    .withScenarioState("Started")
    .respond(response().withBody("{\"id\": \"1001\", \"status\": \"PENDING\"}"));

mockServer
    .when(request().withMethod("POST").withPath("/orders/1001/payment"))
    .withScenarioName("Order1001")
    .withScenarioState("Started")
    .withNewScenarioState("Paid")
    .respond(response().withStatusCode(202));

mockServer
    .when(request().withMethod("GET").withPath("/orders/1001"))
    .withScenarioName("Order1001")
    .withScenarioState("Paid")
    .respond(response().withBody("{\"id\": \"1001\", \"status\": \"PAID\"}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse([
  {
    httpRequest: { method: 'GET', path: '/orders/1001' },
    httpResponse: { body: JSON.stringify({ id: '1001', status: 'PENDING' }) },
    scenarioName: 'Order1001',
    scenarioState: 'Started',
  },
  {
    httpRequest: { method: 'POST', path: '/orders/1001/payment' },
    httpResponse: { statusCode: 202 },
    scenarioName: 'Order1001',
    scenarioState: 'Started',
    newScenarioState: 'Paid',
  },
  {
    httpRequest: { method: 'GET', path: '/orders/1001' },
    httpResponse: { body: JSON.stringify({ id: '1001', status: 'PAID' }) },
    scenarioName: 'Order1001',
    scenarioState: 'Paid',
  },
]);
```

**Python**

```python
from mockserver import MockServerClient, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="GET", path="/orders/1001"),
        http_response=HttpResponse(body='{"id": "1001", "status": "PENDING"}'),
        scenario_name="Order1001",
        scenario_state="Started",
    ),
    Expectation(
        http_request=HttpRequest(method="POST", path="/orders/1001/payment"),
        http_response=HttpResponse(status_code=202),
        scenario_name="Order1001",
        scenario_state="Started",
        new_scenario_state="Paid",
    ),
    Expectation(
        http_request=HttpRequest(method="GET", path="/orders/1001"),
        http_response=HttpResponse(body='{"id": "1001", "status": "PAID"}'),
        scenario_name="Order1001",
        scenario_state="Paid",
    ),
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "GET", "path": "/orders/1001" },
    "httpResponse": { "body": "{\"id\": \"1001\", \"status\": \"PENDING\"}" },
    "scenarioName": "Order1001",
    "scenarioState": "Started"
  },
  {
    "httpRequest": { "method": "POST", "path": "/orders/1001/payment" },
    "httpResponse": { "statusCode": 202 },
    "scenarioName": "Order1001",
    "scenarioState": "Started",
    "newScenarioState": "Paid"
  },
  {
    "httpRequest": { "method": "GET", "path": "/orders/1001" },
    "httpResponse": { "body": "{\"id\": \"1001\", \"status\": \"PAID\"}" },
    "scenarioName": "Order1001",
    "scenarioState": "Paid"
  }
]'
```

<!-- /tabs -->

轮询订单，为它付款（服务器应答 `202`），再次轮询：

```bash
curl -s http://localhost:1080/orders/1001; echo
curl -s -o /dev/null -X POST http://localhost:1080/orders/1001/payment
curl -s http://localhost:1080/orders/1001; echo
```

```text
{"id": "1001", "status": "PENDING"}
{"id": "1001", "status": "PAID"}
```

付款期望只在 `Started` 下适用，因此第二次付款找不到期望而得到 `404`，就像重复付款在真实服务上会失败一样：

```bash status=404
curl -i -X POST http://localhost:1080/orders/1001/payment
```

随时向服务器询问场景处于什么状态：

```bash
curl -s http://localhost:1080/mockserver/scenario/Order1001
```

```text
{
  "scenarioName" : "Order1001",
  "currentState" : "Paid"
}
```

## 用下一个应答回答每次调用

带有 `httpResponses`（一个列表）而不是 `httpResponse` 的期望，对第一个匹配的请求用第一个应答，对第二个用第二个，依此类推。这不需要场景。
下面的支付提供商先以 `503` 失败两次，然后接受付款，这正是测试重试循环所需要的：

<!-- tabs -->

**Java**

```java
import java.util.List;

import org.mockserver.mock.ResponseMode;

mockServer
    .when(request().withMethod("POST").withPath("/payments"))
    .withResponseMode(ResponseMode.SWITCH)
    .withSwitchAfter(2)
    .respond(List.of(
        response().withStatusCode(503),
        response().withStatusCode(201).withBody("{\"paymentId\": \"p-77\"}")
    ));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { method: 'POST', path: '/payments' },
  httpResponses: [
    { statusCode: 503 },
    { statusCode: 201, body: JSON.stringify({ paymentId: 'p-77' }) },
  ],
  responseMode: 'SWITCH',
  switchAfter: 2,
});
```

**Python**

```python
from mockserver import ResponseMode

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/payments"),
        http_responses=[
            HttpResponse(status_code=503),
            HttpResponse(status_code=201, body='{"paymentId": "p-77"}'),
        ],
        response_mode=ResponseMode.SWITCH,
        switch_after=2,
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "httpResponses": [
    { "statusCode": 503 },
    { "statusCode": 201, "body": "{\"paymentId\": \"p-77\"}" }
  ],
  "responseMode": "SWITCH",
  "switchAfter": 2
}'
```

<!-- /tabs -->

前两次付款失败，之后的每一次都成功：

```bash status=503,503,201,201
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
```

`responseMode` 决定请求得到哪个应答：

| `responseMode` | 第 *n* 个请求得到 | 用途 |
| --- | --- | --- |
| `SEQUENTIAL`（默认） | 按顺序的各应答，然后再从第一个开始：有三个应答时，第 1、4、7 个请求得到第一个 | 交替出现的值、重复出现的页面 |
| `SWITCH` | 每个应答用于 `switchAfter` 个请求（默认 `1`），然后换下一个；最后一个此后一直使用 | 成功之前的失败、逐渐退化的服务 |
| `RANDOM` | 任意一个应答，概率相同 | 长时间运行的测试中的噪声 |
| `WEIGHTED` | 任意一个应答，概率与 `responseWeights` 中对应的条目成比例 | 一定比例的失败，例如五个请求中失败一个 |

使用 `SWITCH` 和三个应答时，`"switchAfter": 2` 把第一个应答给第 1 和第 2 个请求，第二个给第 3 和第 4 个请求，第三个给此后的每个请求。
没有 `responseMode` 时，同样的两个应答会交替出现：`503`、`201`、`503`、`201`。

要设定失败的比例，就给应答加权。权重是相对的：`[4, 1]` 和 `[80, 20]` 都让大约五个请求中失败一个。缺失的权重或小于 `1` 的权重按 `1` 计。

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/exchange-rates/EUR" },
  "httpResponses": [
    { "statusCode": 200, "body": "{\"currency\": \"EUR\", \"rate\": 1.08}" },
    { "statusCode": 504 }
  ],
  "responseMode": "WEIGHTED",
  "responseWeights": [4, 1]
}
```

列表应答的每个请求都消耗期望的一次 `times`，无论它得到哪个应答：带有 `"times": { "remainingTimes": 3 }` 的期望总共应答三个请求，
而不是三轮列表。

### 请求列表中的某一个应答

带有请求头 `x-mockserver-response-index` 的请求，无论处于何种模式，都得到列表中该索引处的应答（从 `0` 开始计数）。测试可以直接检查它对失败情形的处理：

```bash status=504
curl -i -H 'x-mockserver-response-index: 1' http://localhost:1080/exchange-rates/EUR
```

这样的请求不会推进列表：下一个不带该请求头的请求得到的仍是它本来就会得到的应答。负数、超出列表末尾或不是数字的索引会被忽略，请求按其他请求一样应答。
只有一个 `httpResponse` 的期望会忽略该请求头。

## 把值带入之后的应答

一个流程常常把值从一次调用传到下一次：被测代码用客户 id 创建购物车，之后读回购物车，期望得到相同的 id。第一个期望上的 `capture` 规则从它所匹配的请求中复制一个值；
之后期望上的应答模板用 `scenario.get` 读取它。

购物车通过 `POST /carts` 创建；规则从 JSON 请求体中捕获客户 id，命名为 `customer`：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.CaptureRule.capture;
import static org.mockserver.model.HttpTemplate.template;

import org.mockserver.model.CaptureRule;
import org.mockserver.model.HttpTemplate;

mockServer
    .when(request().withMethod("POST").withPath("/carts"))
    .withCapture(capture(CaptureRule.Source.jsonPath, "$.customer", "customer"))
    .respond(response().withStatusCode(201));

mockServer
    .when(request().withMethod("GET").withPath("/carts/current"))
    .respond(template(
        HttpTemplate.TemplateType.VELOCITY,
        "{ \"statusCode\": 200, \"body\": { \"customer\": \"$!scenario.get('customer')\", \"items\": [] } }"
    ));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse([
  {
    httpRequest: { method: 'POST', path: '/carts' },
    capture: [{ source: 'jsonPath', expression: '$.customer', into: 'customer' }],
    httpResponse: { statusCode: 201 },
  },
  {
    httpRequest: { method: 'GET', path: '/carts/current' },
    httpResponseTemplate: {
      templateType: 'VELOCITY',
      template: '{ "statusCode": 200, "body": { "customer": "$!scenario.get(\'customer\')", "items": [] } }',
    },
  },
]);
```

**Python**

```python
from mockserver import CaptureRule, CaptureSource, HttpTemplate

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/carts"),
        capture=[CaptureRule(source=CaptureSource.JSON_PATH, expression="$.customer", into="customer")],
        http_response=HttpResponse(status_code=201),
    ),
    Expectation(
        http_request=HttpRequest(method="GET", path="/carts/current"),
        http_response_template=HttpTemplate(
            template_type="VELOCITY",
            template='{ "statusCode": 200, "body": { "customer": "$!scenario.get(\'customer\')", "items": [] } }',
        ),
    ),
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/carts" },
    "capture": [ { "source": "jsonPath", "expression": "$.customer", "into": "customer" } ],
    "httpResponse": { "statusCode": 201 }
  },
  {
    "httpRequest": { "method": "GET", "path": "/carts/current" },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{ \"statusCode\": 200, \"body\": { \"customer\": \"$!scenario.get('\''customer'\'')\", \"items\": [] } }"
    }
  }
]'
```

<!-- /tabs -->

为客户 `c-1001` 创建一个购物车，然后读回它：

```bash
curl -s -o /dev/null -X POST http://localhost:1080/carts -d '{"customer": "c-1001"}'
curl -s http://localhost:1080/carts/current
```

```text
{
  "customer" : "c-1001",
  "items" : [ ]
}
```

捕获规则指明值来自哪里（`source`）、如何在那里找到它（`expression`），以及保存它所用的名称（`into`）。来源有针对请求体的 `jsonPath` 和 `xpath`，
以及 `header`、`queryStringParameter`、`cookie` 和 `pathParameter`，它们的表达式是要读取的名称。找不到任何内容的规则，或空值，不会改变任何东西。

捕获到的值保存为以 `into` 命名的场景的状态，因此 `GET /mockserver/scenario/customer` 以 `c-1001` 作为 `currentState` 应答，而重置会忘掉它。
模板这样读取它：

| 模板 | 读取 | 写入 |
| --- | --- | --- |
| Velocity | `$!scenario.get('customer')` | `$scenario.set('Order1001', 'Paid')` |
| Mustache | `{{#scenario.get}}customer{{/scenario.get}}` | — |

对于没有人设置过的名称，`scenario.get` 给出 `Started`。Velocity 还有 `scenario.matches('Order1001', 'Paid')`，场景处于该状态时为 `true`，以及
`scenario.set`，可以在模板内部移动场景。JavaScript 模板不会被该服务器运行（其请求得到 `500`）：请用 Velocity 或 Mustache 读取捕获到的值。
模板引擎见[应答模板](response-templates.md)。

## 从你的测试中移动场景

测试可以不经被测代码发出请求，就把场景置于任何状态：让流程从中途开始，或让依赖在测试选定的时刻失败。把订单 `1001` 移到 `Shipped`
（第一个示例的期望对该状态一无所知，所以 `GET /orders/1001` 现在找不到任何期望）：

<!-- tabs -->

**Java**

```java
mockServer.scenario("Order1001").trigger("Shipped");
```

**JavaScript**

```javascript
await mockServer.scenario('Order1001').trigger('Shipped');
```

**Python**

```python
mock_server.scenario("Order1001").trigger("Shipped")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/Order1001/trigger -d '{ "newState": "Shipped" }'
```

<!-- /tabs -->

服务器以场景的新状态应答：

```text
{
  "scenarioName" : "Order1001",
  "currentState" : "Shipped"
}
```

### 稍后通过计时器移动

设置状态也可以安排下一个状态：场景现在进入 `state`，并在 `transitionAfterMs` 毫秒后移到 `nextState`。这可以模拟自行完成的工作，例如订单付款片刻之后货物离开仓库：

<!-- tabs -->

**Java**

```java
mockServer.scenario("Order1001").set("Paid", 500L, "Shipped");
```

**JavaScript**

```javascript
await mockServer.scenario('Order1001').set('Paid', { transitionAfterMs: 500, nextState: 'Shipped' });
```

**Python**

```python
mock_server.scenario("Order1001").set("Paid", transition_after_ms=500, next_state="Shipped")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/Order1001 \
  -d '{ "state": "Paid", "transitionAfterMs": 500, "nextState": "Shipped" }'
```

<!-- /tabs -->

订单现在已付款，半秒后发货：

```bash
curl -s http://localhost:1080/orders/1001; echo
sleep 1
curl -s http://localhost:1080/mockserver/scenario/Order1001
```

```text
{"id": "1001", "status": "PAID"}
{
  "scenarioName" : "Order1001",
  "currentState" : "Shipped"
}
```

只有当延迟结束时场景仍处于 `state`，计时器才会移动它：如果期间请求或测试已把它移到别处，计时器什么也不做。一个场景至多有一个计时器；再次设置会替换计时器，
重置会取消所有计时器。

## 让一个请求移动另一个流程

期望可以移动自己场景以外的场景。它的 `crossProtocolScenarios` 条目指明一个事件、一个场景和一个状态：事件发生时，场景移到该状态。这可以把被测代码分别驱动的两个流程连接起来，
例如仓库在收到发货单时发出订单 `1001`：

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/warehouse/dispatch-notes" },
  "httpResponse": { "statusCode": 202 },
  "crossProtocolScenarios": [
    {
      "trigger": "HTTP_REQUEST",
      "matchPattern": "/warehouse/dispatch-notes",
      "scenarioName": "Order1001",
      "targetState": "Shipped"
    }
  ]
}
```

| `trigger` | 事件 | 在其中查找 `matchPattern` |
| --- | --- | --- |
| `HTTP_REQUEST` | 此期望应答的请求 | 请求的路径 |
| `WEBSOCKET_CONNECT` | 服务器接受的 WebSocket 连接，无论是模拟的还是转发的 WebSocket | 连接的路径 |
| `DNS_QUERY`、`GRPC_REQUEST` | 被接受并保存，但永远不会触发：场景不会移动 | — |

当事件的标识符包含 `matchPattern` 时场景移动；没有模式时，每个这样的事件都会让场景移动。一个事件会移动所有为它注册的场景，无论来自哪个期望。注册会一直保留到服务器重置，
即使它的期望已被清除。在 Java 中，`withCrossProtocolScenario(...)` 添加一个条目，`CrossProtocolScenario.onHttpPath("/warehouse", "Order1001", "Shipped")` 构建它。

## 让会话互不干扰

一个场景在整个服务器上只有一个状态。当多个客户端同时运行相同的流程时，例如与模拟 LLM 的并发对话，每个都需要自己的状态：
[LLM 应答模拟](llm-response-mocking.md)按请求的某个请求头、查询参数或 cookie 为对话的场景设键，使每个会话各自经过各个状态。场景列表把这样的状态显示为 `name[value]`。

## 工作原理

- **状态。** 场景是一个名称加一个状态。没有人设置过的名称处于 `Started`；场景列表 `GET /mockserver/scenario` 只显示被设置过的名称。
- **匹配。** 同时带有 `scenarioName` 和 `scenarioState` 的期望，只有在场景处于该状态时才匹配请求；没有 `scenarioState` 时，场景不对它构成限制。
  在匹配的期望中，服务器照常挑选：`priority` 最高的，其次是最早的（[快速入门](../../../guide/getting-started.md)）。
- **移动。** 期望应答之后，场景移到它的 `newScenarioState`。有 `scenarioState` 时，只有场景仍处于该状态才会移动，所以同时到达的两个请求不会都移动它；
  没有 `scenarioState` 时，场景无论处于什么状态都会移动。
- **重置。** 重置会忘掉所有场景状态、捕获的值、计时器和跨协议注册。清除部分期望则保持状态不变。

## 参考

### 期望字段

| 字段 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `scenarioName` | 字符串 | 无 | 期望读取并移动的场景 |
| `scenarioState` | 字符串 | 无（任何状态） | 期望适用的状态 |
| `newScenarioState` | 字符串 | 无（不移动） | 期望应答之后场景移到的状态 |
| `httpResponses` | 应答列表，至少一个 | 无 | 供选择的应答，代替 `httpResponse` |
| `responseMode` | `SEQUENTIAL`、`RANDOM`、`WEIGHTED` 或 `SWITCH`（大写） | `SEQUENTIAL` | 如何从 `httpResponses` 中选择应答 |
| `switchAfter` | 整数 | `1` | 使用 `SWITCH` 时，每个应答回答多少个请求 |
| `responseWeights` | 整数列表，每个应答一个 | 各为 `1` | 使用 `WEIGHTED` 时，每个应答的相对权重 |
| `capture` | 捕获规则列表（或单个规则） | 无 | 从匹配的请求中复制的值 |
| `crossProtocolScenarios` | 条目列表 | 无 | 事件发生时要移动的场景 |

捕获规则有 `source`（`jsonPath`、`xpath`、`header`、`queryStringParameter`、`cookie`、`pathParameter`）、`expression` 和 `into`。请求头名称不区分大小写；
其他名称必须完全一致。跨协议条目有 `trigger`、`scenarioName`、`targetState`，以及可选的 `matchPattern`。

### 控制面

| 请求 | 请求体 | 应答 |
| --- | --- | --- |
| `GET /mockserver/scenario` | 无 | `{"scenarios": [{"scenarioName", "currentState"}, ...]}` |
| `GET /mockserver/scenario/{name}` | 无 | `{"scenarioName", "currentState"}` |
| `PUT /mockserver/scenario/{name}` | `{"state"}`，可附带 `"transitionAfterMs"` 和 `"nextState"` | 新状态，以及设置了计时器时的计时器 |
| `PUT /mockserver/scenario/{name}/trigger` | `{"newState"}` | 新状态 |

缺少必需字段的 `PUT` 应答 `400`，内容为 `{"error": "'state' field is required"}`（或 `'newState'`）。只有 `transitionAfterMs` 大于 `0` 且带有 `nextState` 时才会设置计时器。

| 客户端 | 列出 | 读取 | 设置 | 触发 |
| --- | --- | --- | --- | --- |
| Java | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, afterMs, next])` | `scenario(name).trigger(state)` |
| JavaScript | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, {transitionAfterMs, nextState}])` | `scenario(name).trigger(state)` |
| Python | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, transition_after_ms, next_state])` | `scenario(name).trigger(state)` |

[仪表盘](dashboard.md)显示每个场景、它经历过的状态以及与它绑定的期望，并且可以移动它。

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 根据请求或捕获到的值构造应答 | [应答模板](response-templates.md) |
| 检查被测代码是否按顺序发送了流程的每一步 | [验证](../../../guide/verification.md) |
| 为模拟 LLM 编排多轮对话 | [LLM 应答模拟](llm-response-mocking.md) |
| 改为在网络层让一定比例的请求失败 | [混沌测试](chaos-testing.md) |
