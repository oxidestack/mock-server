# Pact

<!-- languages:begin -->
[English](../../../guide/pact.md) · [Русский](../../ru/guide/pact.md) · **中文** · [Español](../../es/guide/pact.md)
<!-- languages:end -->
<!-- translation of docs/guide/pact.md: 9f1616836b41 -->

[Pact](https://docs.pact.io/) 契约记录消费方对提供方的期望，每个请求对应一个交互。mock-server 能根据你的消费方测试已在使用的期望写出这样的契约，对照他人编写的契约检查自己的期望，也能把契约转换为期望，从而让提供方的契约代替提供方本身。三者都使用 Pact 规范 3.0.0。

示例围绕一家网店（消费方）展开，它从订单服务（提供方）读取订单：

```mermaid
flowchart TD
    accTitle: mock-server 周围的 Pact 契约
    accDescr: 消费方的测试针对期望运行，期望被导出为契约并发布到 broker；在提供方一侧，契约被对照期望验证，或导入为桩。
    E["GET /orders/7 的期望"] --> T["网店的测试在 mock-server 上通过"]
    T --> X["PUT /mockserver/pact：导出契约"]
    X --> B["Pact Broker"]
    B --> V["PUT /mockserver/pact/verify：这些期望是否遵守它？"]
    B --> I["PUT /mockserver/pact/import：据此为订单服务生成桩"]
```

## 从你的模拟导出契约

给每个期望一个读起来适合作为交互名称的 `id`；导出时会把它用作交互的 `description`：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/orders/7"))
    .withId("get order 7")
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody(json("{\"id\": 7, \"status\": \"shipped\"}"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  id: 'get order 7',
  httpRequest: { method: 'GET', path: '/orders/7' },
  httpResponse: {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: { type: 'JSON', json: { id: 7, status: 'shipped' } },
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/orders/7")
).with_id("get order 7").respond(
    HttpResponse(
        status_code=200,
        headers={"Content-Type": ["application/json"]},
        body={"type": "JSON", "json": {"id": 7, "status": "shipped"}},
    )
)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "get order 7",
  "httpRequest": { "method": "GET", "path": "/orders/7" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": { "type": "JSON", "json": { "id": 7, "status": "shipped" } }
  }
}'
```

<!-- /tabs -->

照常针对服务器运行网店的测试。测试通过后，导出契约，并指明消费方和提供方：

<!-- tabs -->

**Java**

```java
String contract = mockServer.pactExport("web-shop", "orders-service");
```

**JavaScript**

```javascript
const contract = await mockServer.pactExport('web-shop', 'orders-service');
```

**Python**

```python
contract = mock_server.pact_export("web-shop", "orders-service")
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/pact?consumer=web-shop&provider=orders-service"
```

<!-- /tabs -->

```json
{
  "consumer" : {
    "name" : "web-shop"
  },
  "provider" : {
    "name" : "orders-service"
  },
  "interactions" : [ {
    "description" : "get order 7",
    "request" : {
      "method" : "GET",
      "path" : "/orders/7"
    },
    "response" : {
      "status" : 200,
      "headers" : {
        "Content-Type" : [ "application/json" ]
      },
      "body" : {
        "id" : 7,
        "status" : "shipped"
      }
    }
  } ],
  "metadata" : {
    "pactSpecification" : {
      "version" : "3.0.0"
    }
  }
}
```

把这份 JSON 发布到你的 Pact Broker 或 PactFlow，订单团队就能据此验证他们的服务。没有 `consumer` 和 `provider` 时，名称就是 `consumer` 和 `provider`。通过服务器代理录制的期望（[录制与回放](../../../guide/record-and-replay.md)）与任何其他期望无异，因此契约可以从真实流量开始。

### 导出包含什么

导出为每个以响应（`httpResponse`，或 `httpResponses` 中的第一个）应答并按 HTTP 请求匹配的活动期望生成一个交互：

- **不包含：**转发、回调、渲染模板或返回错误的期望；匹配 OpenAPI 操作的期望；以及方法或路径被取反（`!DELETE`）的期望，Pact 中没有对应的肯定形式。
- **取反的请求头或查询值**会从其交互中省略；交互的其余部分照常导出。
- **描述**是期望的 `id`，除非它是自动生成的 UUID；此时描述为方法和路径，如 `GET /orders/[0-9]+`。
- **JSON 请求体**以 JSON 写出，而不是字符串。
- **作为模式的值。**每个值按给定内容写出。含有正则表达式字符（`.`、`*`、`[`、`\` 等）的值，还会在该交互的 `matchingRules` 中得到一条 `regex` 规则，JSON schema 的值则得到 `type` 规则（schema 指明时为 `integer`、`number` 或 `boolean`）。路径匹配器 `/orders/[0-9]+` 变为：

  ```json
  { "request": { "path": { "matchers": [ { "match": "regex", "regex": "/orders/[0-9]+" } ] } } }
  ```

- **提供方状态。**以场景 `pact-provider-state` 为条件的期望，会把该状态作为其交互的 `providerStates`（[提供方状态](#提供方状态)）。

## 对照契约检查你的模拟

在订单团队发布变更之前，他们可以询问网店测试所依赖的期望是否仍然遵守其契约。把契约发送到 `PUT /mockserver/pact/verify`：

<!-- tabs -->

**Java**

```java
String report = mockServer.pactVerify(contract);
```

**JavaScript**

```javascript
const report = await mockServer.pactVerify(contract);
console.log(report.verified);
```

**Python**

```python
import json

report = json.loads(mock_server.pact_verify(contract))
print(report["verified"])
```

**REST API**

```bash status=202
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{
  "consumer": { "name": "web-shop" },
  "provider": { "name": "orders-service" },
  "interactions": [ {
    "description": "get order 7",
    "request": { "method": "GET", "path": "/orders/7" },
    "response": { "status": 200, "body": { "status": "shipped", "id": 7 } }
  } ]
}'
```

<!-- /tabs -->

```json
{
  "verified" : true,
  "interactions" : [ {
    "description" : "get order 7",
    "verified" : true
  } ]
}
```

对每个交互，服务器构造它所描述的请求（方法、路径、查询、请求头、请求体），像对待真实请求一样找到第一个与之匹配的活动期望，并把该期望的响应与交互的响应进行比较：

- 状态必须相等；
- 交互的每个响应头都必须出现在响应中；也可以有其他响应头；
- 两边都能解析为 JSON 的请求体按 JSON 比较，因此键的顺序和空白不影响结果；其他的按文本比较。

所有交互都成立时，应答为 `202 Accepted`；有不成立的，应答为 `406 Not Acceptable`，并给出每一个不成立交互的原因。下面是模拟已偏离的契约：

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "id": "list orders",
  "httpRequest": { "method": "GET", "path": "/orders" },
  "httpForward": { "host": "localhost", "port": 9 }
}'
-->

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{
  "interactions": [
    { "description": "get order 7 as pending",
      "request": { "method": "GET", "path": "/orders/7" },
      "response": { "status": 200, "body": { "id": 7, "status": "pending" } } },
    { "description": "get order 7 with caching",
      "request": { "method": "GET", "path": "/orders/7" },
      "response": { "status": 200, "headers": { "Cache-Control": "no-store" } } },
    { "description": "cancel order 7",
      "request": { "method": "DELETE", "path": "/orders/7" },
      "response": { "status": 204 } },
    { "description": "list orders",
      "request": { "method": "GET", "path": "/orders" },
      "response": { "status": 200 } }
  ]
}'
```

```json
{
  "verified" : false,
  "interactions" : [ {
    "description" : "get order 7 as pending",
    "verified" : false,
    "reason" : "body mismatch: JSON bodies are not equal"
  }, {
    "description" : "get order 7 with caching",
    "verified" : false,
    "reason" : "header mismatch: expected header 'Cache-Control' not found in response"
  }, {
    "description" : "cancel order 7",
    "verified" : false,
    "reason" : "no matching expectation found"
  }, {
    "description" : "list orders",
    "verified" : false,
    "reason" : "unverifiable (non-static action) — only response expectations can be verified against a Pact contract"
  } ]
}
```

状态不同时的提示形如 `status code mismatch: expected 201 but was 200`。只有以响应应答的期望才能被验证；带响应序列的期望按其第一个响应比较。验证失败是一种应答，而不是错误：客户端返回报告而不是抛出异常。不是 JSON 的请求体，或没有交互的契约，会被以 `400` 拒绝：

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{ "id": "list orders" }'
-->

```bash status=400
curl -s -X PUT http://localhost:1080/mockserver/pact/verify -d '{ "interactions": [] }'
```

```text
{"error":"Pact contract must contain at least one interaction"}
```

## 根据契约为提供方生成桩

反过来，订单团队发布的契约也可以变成他们服务的桩：把它发送到 `PUT /mockserver/pact/import`，服务器为每个交互创建一个期望，并以 `201` 返回它们。

<!-- tabs -->

**Java**

```java
String expectations = mockServer.pactImport(contractFromBroker);
```

**JavaScript**

```javascript
const expectations = await mockServer.pactImport(contractFromBroker);
```

**Python**

```python
expectations = mock_server.pact_import(contract_from_broker)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/pact/import -d '{
  "consumer": { "name": "web-shop" },
  "provider": { "name": "orders-service" },
  "interactions": [
    { "description": "get any order",
      "request": { "method": "GET", "path": "/orders/7" },
      "response": { "status": 200, "body": { "id": 7, "status": "shipped" } },
      "matchingRules": {
        "request": { "path": { "matchers": [ { "match": "regex", "regex": "/orders/[0-9]+" } ] } }
      } },
    { "description": "order 8 has no invoice yet",
      "providerStates": [ { "name": "order 8 is not invoiced" } ],
      "request": { "method": "GET", "path": "/orders/8/invoice" },
      "response": { "status": 404, "body": { "error": "no invoice yet" } } }
  ],
  "metadata": { "pactSpecification": { "version": "3.0.0" } }
}'
```

<!-- /tabs -->

第一个交互的规则把它的路径变成了模式，所以任何订单号都能得到应答：

```bash
curl -s http://localhost:1080/orders/123
```

```text
{"id":7,"status":"shipped"}
```

同一份契约也可以发送到 `PUT /mockserver/import`，带不带 `?format=pact` 均可：顶层带有 `interactions` 数组的请求体会被当作 Pact 契约（[导入期望](importing-expectations.md)）。

### 交互如何变成期望

每个交互的 `request`（方法、路径、查询、请求头、请求体）成为请求匹配器，其 `response`（状态、响应头、响应体）成为响应。JSON 请求体按 JSON 匹配：键的顺序和空白不影响结果。期望的 `id` 是交互的 `description`；没有 `description` 时按位置取 `pact-0`、`pact-1` 等，因此再次导入契约会就地更新其期望。

交互的 `matchingRules.request` 中的规则会替换其示例值，作用于路径、查询参数或请求头：

| Pact 规则 | 该值变为 |
| --- | --- |
| `regex` | 规则中的模式 |
| `include` | 包含该值的模式：值为 `ul` 的 `include` 得到 `.*\Qul\E.*` |
| `type`、`number`、`integer`、`decimal`、`boolean` | `.+`，即任何非空值 |
| 其他任何规则，或没有规则 | 示例值本身 |

### 提供方状态

交互的提供方状态（Pact 3 中的 `providerStates`，Pact 2 中的 `providerState`）会被保留：其期望只在场景 `pact-provider-state` 处于该状态时才应答。在此之前，`GET /orders/8/invoice` 什么也匹配不到：

```bash status=404
curl -s http://localhost:1080/orders/8/invoice
```

像提供方测试的准备步骤那样，把提供方置于该状态，交互就会应答：

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/pact-provider-state -d '{ "state": "order 8 is not invoiced" }'
```

```bash status=404
curl -s http://localhost:1080/orders/8/invoice
```

```text
{"error":"no invoice yet"}
```

没有提供方状态的交互总是应答。只有交互的第一个提供方状态有效，因为场景在同一时刻只有一个状态。验证会在匹配每个交互之前设置它的状态，因此带提供方状态的契约可以端到端验证，导出时也会把这些状态写回（关于场景的更多内容见[有状态场景](../../../guide/stateful-scenarios.md)）。

### 契约中的机密

导入会隐藏看起来像凭据的内容，与 HAR 和 Postman 导入一样：`Authorization` 请求头以及 `password` 之类的请求体字段会变成 `***REDACTED***`。此时期望只匹配这段字面文本，因此对于匹配依赖此类值的交互，请通过 `PUT /mockserver/import?format=pact` 并带上 `?redactSensitiveData=false` 导入。[导入期望](importing-expectations.md)列出了所有选项。

## 参考

| 端点 | 请求体 | 应答 |
| --- | --- | --- |
| `PUT /mockserver/pact?consumer=&provider=` | 无 | `200` 及活动期望的契约 |
| `PUT /mockserver/pact/verify` | Pact 契约 | 所有交互成立时 `202`，有交互不成立时 `406`，两者都附报告；请求体不是 JSON 或没有交互时 `400` |
| `PUT /mockserver/pact/import` | Pact 契约 | `201` 及其创建的期望 |

每个客户端把它们封装为 `pactExport(consumer, provider)`、`pactVerify(contract)` 和 `pactImport(contract)`（Python 和 Ruby 中为 `pact_export`、`pact_verify`、`pact_import`；Go 和 .NET 中为 `PactExport` 等），契约以 JSON 字符串传入。`pactVerify` 的返回值因语言而异：Java、Python 和 Ruby 中是 JSON 字符串形式的报告；Node 中是解析后的报告；Go 中是 `(passed, report, err)`；Rust 中是带 `passed` 和 `report` 的 `PactVerification`；.NET 和 PHP 中是 `bool`。[API 参考](api.md)列出了所有端点。

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 改为对照 OpenAPI 契约测试 | [契约测试](contract-testing.md) |
| 了解真实服务何时不再与你的模拟匹配 | [漂移检测](../../../guide/drift-detection.md) |
| 从 HAR、Postman 和其他文件加载期望 | [导入期望](importing-expectations.md) |
