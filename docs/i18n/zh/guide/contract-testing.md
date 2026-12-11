# 契约测试

<!-- languages:begin -->
[English](../../../guide/contract-testing.md) · [Русский](../../ru/guide/contract-testing.md) · **中文** · [Español](../../es/guide/contract-testing.md)
<!-- languages:end -->
<!-- translation of docs/guide/contract-testing.md: 225ba644fc90 -->

契约只有在双方都遵守时才有用。mock-server 以三种方式检查这一点：针对 OpenAPI 规范中的每个操作向正在运行的服务发送一个请求并检查回答；
用规范检查它已经见过的流量；以及支持由消费者编写的 Pact 契约。

| 你有 | 你想知道 | 使用 |
| --- | --- | --- |
| 一份 OpenAPI 规范和一个正在运行的服务 | 服务的回答是否符合规范？ | [依据规范测试服务](#依据规范测试服务) |
| 一份 OpenAPI 规范和已记录的流量 | 经过服务器的请求和回答是否遵循了它？ | [依据规范检查已记录的流量](#依据规范检查已记录的流量) |
| 一份 Pact 契约 | 我的模拟是否遵守它，或者它能否代替提供方？ | [Pact](../../../guide/pact.md) |

示例使用一个有两个操作的订单服务：`GET /orders/{id}` 和 `POST /orders`。

## 依据规范测试服务

`PUT /mockserver/contractTest` 接受规范和服务的基础 URL。对每个操作，它构造一个示例请求，发送出去，并依据该操作声明的响应检查回答：

```mermaid
sequenceDiagram
    accTitle: 一次契约测试的运行
    accDescr: 测试请求 mock-server 运行契约测试；mock-server 针对每个操作向服务发送一个示例请求，并返回一份报告。
    participant T as 你的测试或流水线
    participant M as mock-server
    participant S as 订单服务
    T->>M: PUT /mockserver/contractTest，spec 和 baseUrl
    M->>S: GET /orders/7
    S-->>M: 200，订单
    M->>S: POST /orders, {"sku": "42"}
    S-->>M: 404
    M-->>T: 200，报告：getOrder 通过，createOrder 失败
```

这里被测服务就是服务器本身，其中有一个期望（expectation）代替订单服务的 `GET /orders/{id}`，而 `POST /orders` 没有任何期望：

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/orders/{id}", "pathParameters": { "id": ["[0-9]+"] } },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"id\": 7, \"status\": \"shipped\"}"
  }
}'
```

把订单服务的规范保存为 `orders.yaml` 并运行测试。规范作为字符串放在请求正文中传递，这里由 `jq` 构造：

```bash
cat > orders.yaml <<'YAML'
openapi: 3.0.0
info: { title: Orders API, version: 1.0.0 }
paths:
  /orders/{id}:
    get:
      operationId: getOrder
      parameters:
        - { name: id, in: path, required: true, schema: { type: integer }, example: 7 }
      responses:
        "200":
          description: the order
          content:
            application/json:
              schema:
                type: object
                required: [id, status]
                properties: { id: { type: integer }, status: { type: string } }
  /orders:
    post:
      operationId: createOrder
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { sku: { type: string } }, example: { sku: "42" } }
      responses:
        "201": { description: created }
YAML
jq -n --rawfile spec orders.yaml '{ spec: $spec, baseUrl: "http://localhost:1080" }' |
  curl -s -X PUT http://localhost:1080/mockserver/contractTest -d @-
```

只要运行完成，回答就是 `200`；`allPassed` 说明服务是否遵守了契约：

```json
{
  "baseUrl" : "http://localhost:1080",
  "totalOperations" : 2,
  "passed" : 1,
  "failed" : 1,
  "allPassed" : false,
  "results" : [ {
    "operationId" : "getOrder",
    "method" : "GET",
    "path" : "/orders/{id}",
    "statusCodeReceived" : 200,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "createOrder",
    "method" : "POST",
    "path" : "/orders",
    "statusCodeReceived" : 404,
    "passed" : false,
    "validationErrors" : [ "response status code 404 not defined in OpenAPI spec for operation createOrder - defined response status codes are 201" ]
  } ]
}
```

在正文中加入 `"operationId": "getOrder"`，即可只运行一个操作。

### 在测试代码中

Java 客户端有 `contractTest(spec, baseUrl)` 和 `contractTest(spec, baseUrl, operationId)`，返回一个 `ContractReport`（`total()`、`passed()`、`failed()`、
`allPassed()`、`results()`）。每个 `ContractResult` 把错误分为 `requestErrors()` 和 `responseErrors()`，而 REST 报告只有一个 `validationErrors` 列表。
其他客户端没有辅助方法：以 JSON 形式发送请求。

<!-- tabs -->

**Java**

```java
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

MockServerClient.ContractReport report =
    mockServer.contractTest("https://orders.example.com/openapi.yaml", "https://orders.example.com");

for (MockServerClient.ContractResult result : report.results()) {
    System.out.println(result.method() + " " + result.path() + (result.passed() ? " passed" : " failed"));
    result.responseErrors().forEach(error -> System.out.println("  " + error));
}
assertTrue(report.allPassed());
```

**JavaScript**

```javascript
const response = await fetch('http://localhost:1080/mockserver/contractTest', {
  method: 'PUT',
  body: JSON.stringify({
    spec: 'https://orders.example.com/openapi.yaml',
    baseUrl: 'https://orders.example.com',
  }),
});
const report = await response.json();
for (const result of report.results) {
  console.log(result.method, result.path, result.passed ? 'passed' : 'failed', result.validationErrors);
}
```

**Python**

```python
import json
import urllib.request

request = urllib.request.Request(
    "http://localhost:1080/mockserver/contractTest",
    data=json.dumps({
        "spec": "https://orders.example.com/openapi.yaml",
        "baseUrl": "https://orders.example.com",
    }).encode(),
    method="PUT",
)
with urllib.request.urlopen(request) as response:
    report = json.load(response)
assert report["allPassed"], report["results"]
```

**REST API**

```sh nocheck
curl -s -X PUT http://localhost:1080/mockserver/contractTest -d '{
  "spec": "https://orders.example.com/openapi.yaml",
  "baseUrl": "https://orders.example.com"
}'
```

<!-- /tabs -->

这些示例指向的服务是示例检查无法访问的，所以它不运行它们。

### 请求是如何构造的

对每个操作，路径参数、查询参数、必需的请求头和正文取自规范中的 `example` 和 `examples` 值以及模式的默认值；没有这些时，根据模式的类型生成一个值。
既没有示例也没有默认值的路径参数会变成文本 `example`。当回答的状态是该操作声明过的状态，且正文符合该响应的模式时，操作即通过；验证器的消息原样复制到报告中。

### 请求与回答

| 字段 | 必需 | 含义 |
| --- | --- | --- |
| `spec` | 是 | 规范：一个 URL、服务器文件系统上的路径（不是调用方的），或规范文本本身（JSON 或 YAML）的字符串。也接受 `specUrlOrPayload`。用 JSON 对象代替则不会被读取。 |
| `baseUrl` | 是 | 被测服务监听的地址：`http://localhost:8080`。 |
| `operationId` | 否 | 只运行这个操作。 |

| 状态 | 含义 |
| --- | --- |
| `200` | 运行已完成；请读取 `allPassed`。 |
| `400` | 缺少 `spec` 或 `baseUrl`，或者规范无法解析。正文会说明是哪一种：`{"error":"request body must contain a \"baseUrl\" — the base URL of the service under test"}`。 |
| `403` | `baseUrl` 的主机被服务器的转发策略（`forwardProxyBlockPrivateNetworks`、`forwardProxyDeniedHosts`、`forwardProxyAllowedHosts`）阻止，与转发（forward）时相同。 |
| `503` | 服务器正在停止，没有开始运行。 |

## 依据规范检查已记录的流量

`PUT /mockserver/trafficValidate` 不发送任何东西。它取出服务器已记录的请求及其给出的响应（无论是模拟的还是代理的），在规范中找到每个请求对应的操作，
依据该操作的参数和正文模式检查请求，并依据其声明的响应检查响应。在一套测试之后，或在一次代理真实流量的会话之后运行它，就能知道线路上走过的内容是否遵循了契约。

清除服务器已记录的请求后，发送两个请求，一个是规范声明的，一个不是：

```bash
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=log"
curl -s -o /dev/null http://localhost:1080/orders/7
```

```bash status=404
curl -s -o /dev/null http://localhost:1080/orders/7/invoice
```

然后依据[上面](#依据规范测试服务)的 `orders.yaml` 检查它们：

```bash
jq -n --rawfile spec orders.yaml '{ spec: $spec }' |
  curl -s -X PUT http://localhost:1080/mockserver/trafficValidate -d @-
```

```json
{
  "totalRequests" : 2,
  "passed" : 1,
  "failed" : 1,
  "allPassed" : false,
  "results" : [ {
    "method" : "GET",
    "path" : "/orders/7",
    "matchedOperation" : "GET /orders/{id}",
    "passed" : true,
    "requestErrors" : [ ],
    "responseErrors" : [ ]
  }, {
    "method" : "GET",
    "path" : "/orders/7/invoice",
    "matchedOperation" : null,
    "passed" : false,
    "requestErrors" : [ "no matching operation found for GET /orders/7/invoice" ],
    "responseErrors" : [ ]
  } ]
}
```

正文只接受 `spec`，读取方式与契约测试相同；通过 URL 获取的规范受同样的转发策略约束。在 Java 中，`mockServer.trafficValidate(spec)` 返回同样的 `ContractReport`。

## 在每个请求到达时检查

上面两个端点是批量运行的。若要在每个请求到达的那一刻检查它，并对违反规范的请求返回错误，请用 OpenAPI 请求匹配器依据规范匹配请求，
或用 `--validate-openapi` 验证被代理的流量（[OpenAPI 和 WSDL](../../../guide/openapi.md)）。

## 来自消费者的契约：Pact

当契约由消费者以 Pact 文件的形式编写时，服务器改为依据它工作：

| 端点 | 作用 |
| --- | --- |
| `PUT /mockserver/pact` | 根据你的期望写出契约（`200`） |
| `PUT /mockserver/pact/verify` | 依据契约检查你的期望（遵守时返回 `202`，不遵守时返回 `406` 并附原因，正文不是契约时返回 `400`） |
| `PUT /mockserver/pact/import` | 把契约转换为期望（返回 `201` 和这些期望；无法读取的正文返回 `400`，消息为文本） |

消费者团队在其测试通过后导出契约并发布到 Pact Broker；提供方团队依据它验证自己的服务或自己的模拟；收到提供方契约的团队则导入它，以便为该提供方建立桩。
[Pact](../../../guide/pact.md) 逐步讲解每一步，包括匹配规则、提供方状态以及导出的内容。

## 接下来去哪里

| 目的 | 阅读 |
| --- | --- |
| 导出、验证和导入 Pact 契约 | [Pact](../../../guide/pact.md) |
| 找出真实服务在哪里偏离了你的模拟 | [漂移检测](../../../guide/drift-detection.md) |
| 根据 OpenAPI 规范模拟服务 | [OpenAPI 和 WSDL](../../../guide/openapi.md) |
| 服务器的所有端点 | [API 参考](api.md) |
