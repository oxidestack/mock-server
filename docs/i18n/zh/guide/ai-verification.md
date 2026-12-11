# 用 AI 做契约验证

<!-- languages:begin -->
[English](../../../guide/ai-verification.md) · [Русский](../../ru/guide/ai-verification.md) · **中文** · [Español](../../es/guide/ai-verification.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-verification.md: 9000a84bf471 -->

你有一份 OpenAPI 契约、一个服务，以及一个编写或修改该服务的助手。服务器的三个 MCP 工具会带着证据告诉助手，服务是否遵守契约：一个检查服务器已记录的流量，一个为每个操作向服务发送正确的请求，另一个向它发送有问题的请求。助手可以在每次修改之后运行它们，就像你运行测试一样。

```mermaid
flowchart TD
    accTitle: 对照 OpenAPI 契约检查服务的三种方式
    S[OpenAPI 契约] --> P[verify_traffic_against_openapi]
    S --> C[run_contract_test]
    S --> R[run_resiliency_test]
    P -->|检查| T[服务器记录的流量]
    C -->|发送有效请求至| U[运行中的服务]
    R -->|发送无效请求至| U
```

| 检查 | 工具 | 是否发送请求？ | 回答的问题 |
| --- | --- | --- | --- |
| 已记录的流量 | [`verify_traffic_against_openapi`](../../../guide/mcp-tools.md#verify_traffic_against_openapi) | 否 | 经过服务器的请求和响应是否遵守了契约？ |
| 契约测试 | [`run_contract_test`](../../../guide/mcp-tools.md#run_contract_test) | 每个操作一个有效请求 | 服务对正确的请求，其响应是否符合契约所述？ |
| 韧性测试 | [`run_resiliency_test`](../../../guide/mcp-tools.md#run_resiliency_test) | 每个操作多个无效请求 | 服务是否会用 4xx 拒绝错误的输入？ |

## 契约

示例对照下面这份契约检查一个库存服务：读取某个商品的库存数量，以及预留其 1 到 10 之间的数量。

```yaml
openapi: 3.0.3
info:
  title: Inventory
  version: 1.0.0
paths:
  /inventory/{sku}:
    get:
      operationId: getStock
      parameters:
        - { name: sku, in: path, required: true, schema: { type: string }, example: "42" }
      responses:
        "200":
          description: The stock level
          content:
            application/json:
              schema:
                type: object
                required: [sku, inStock]
                properties:
                  sku: { type: string }
                  inStock: { type: integer, minimum: 0 }
              example: { sku: "42", inStock: 3 }
        "404":
          description: Unknown item
  /inventory/{sku}/reservations:
    post:
      operationId: reserveStock
      parameters:
        - { name: sku, in: path, required: true, schema: { type: string }, example: "42" }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [quantity]
              properties:
                quantity: { type: integer, minimum: 1, maximum: 10 }
            example: { quantity: 2 }
      responses:
        "201":
          description: Reserved
          content:
            application/json:
              schema:
                type: object
                required: [reservationId]
                properties:
                  reservationId: { type: string }
              example: { reservationId: r-1 }
        "400":
          description: Invalid quantity
```

每个工具都以 `specUrlOrPayload` 接收契约：可以是 URL、服务器可读取的文件路径，或 JSON 或 YAML 文本形式的契约本身。路径由服务器读取，因此当服务器运行在容器中时，文件必须位于容器内；助手始终可以改为传入文本。下面的示例把它保存为 `/specs/inventory.yaml`。

## 检查已记录的流量

当你的测试或应用已经通过服务器发送请求（经由转发期望或代理）时，服务器保存了每个请求及其得到的响应。你可以这样问：

> 检查 mock-server 记录的流量是否遵守 /specs/inventory.yaml 中的契约。

助手调用 `verify_traffic_against_openapi`。每一对已记录的请求与响应都会匹配到契约的某个操作，并按该操作校验其请求和响应：

```json
{
  "status": "non_conformant",
  "totalPairs": 3,
  "passed": 1,
  "failed": 2,
  "results": [
    {
      "method": "GET",
      "path": "/inventory/42",
      "matchedOperation": "GET /inventory/{sku}",
      "passed": true
    },
    {
      "method": "POST",
      "path": "/inventory/42/reservations",
      "matchedOperation": "POST /inventory/{sku}/reservations",
      "passed": false,
      "requestErrors": ["request body validation error: 1 error:\n - $.quantity: must have a maximum value of 10"],
      "responseErrors": ["response status code 404 not defined in OpenAPI spec for operation reserveStock - defined response status codes are 201, 400"]
    }
  ]
}
```

（已缩短为三个结果中的两个。）失败的一对会列出请求（`requestErrors`）和响应（`responseErrors`）各自的问题；没有问题的一方则不出现。这里被测代码请求预留 20，而契约不允许这样，并且得到了契约中未定义的状态。当所有请求对都通过时，`status` 为 `conformant`。`method` 和 `path` 可把检查缩小到一部分流量：

```json
{ "specUrlOrPayload": "/specs/inventory.yaml", "method": "POST", "path": "/inventory/42/reservations" }
```

这项检查两端都能抓到：你的代码发送了契约不允许的请求，以及真实服务（当服务器转发给它时）给出了契约不允许的响应。

## 测试运行中的服务

你刚刚修改了监听 `localhost:8080` 的服务。你可以这样问：

> 对照 /specs/inventory.yaml，对 localhost:8080 上我的服务运行一次契约测试。

`run_contract_test` 为每个操作构造一个请求，数据来自契约的示例、默认值，或根据模式（schema）生成的值：路径和查询参数、必需的请求头、请求体。它把每个请求发送给服务，并按该操作校验响应：状态、响应体模式和必需的响应头。

```json
{
  "status": "failures_detected",
  "totalOperations": 2,
  "passed": 1,
  "failed": 1,
  "results": [
    {
      "operationId": "getStock",
      "method": "GET",
      "path": "/inventory/{sku}",
      "statusCode": 200,
      "passed": false,
      "validationErrors": ["response body validation error: 1 error:\n - $.inStock: is missing but it is required"]
    },
    {
      "operationId": "reserveStock",
      "method": "POST",
      "path": "/inventory/{sku}/reservations",
      "statusCode": 201,
      "passed": true
    }
  ]
}
```

服务把库存数量放在了契约中没有的字段名下返回。所有操作都通过后，`status` 为 `all_passed`；`operationId` 可把测试限定在某一个操作。每个请求有 10 秒的时间等待响应。

如果先写好契约，这就为实现它的助手提供了一道护栏：它在每次修改后运行契约测试，并逐个处理仍然失败的操作。

## 测试它如何处理错误输入

你可以这样问：

> 对照 /specs/inventory.yaml，对 localhost:8080 上的 reserveStock 运行一次韧性测试。

`run_resiliency_test` 从同一个有效请求出发，以契约所允许的各种方式把它破坏：

| 变异 | 发送的内容 |
| --- | --- |
| `OMIT_REQUIRED_PATH_PARAM`、`OMIT_REQUIRED_QUERY_PARAM` | 缺少必需参数的请求 |
| `OMIT_REQUIRED_BODY_FIELD` | 缺少必需字段的请求体 |
| `TYPE_VIOLATION` | 类型错误的字段，例如在应为整数处给出字符串 |
| `NUMERIC_BOUNDARY_VIOLATION` | 在模式设置了 `minimum` 和 `maximum` 的地方，分别取低一位和高一位的值 |
| `STRING_LENGTH_BOUNDARY_VIOLATION` | 在模式设置了 `minLength` 和 `maxLength` 的地方，分别少一个字符和多一个字符 |
| `OVERSIZED_STRING_FIELD` | 在没有 `maxLength` 的字符串字段中放入 10,000 个字符 |
| `MALFORMED_JSON_BODY` | 不是 JSON 的请求体 |

4xx 范围内的响应为 `HANDLED`：服务拒绝了该输入。其他任何情况，包括 2xx、5xx、5 秒内没有响应或连接中断，都是 `UNEXPECTED`。下面这个服务接受了所有预留请求：

```json
{
  "status": "failures_detected",
  "totalMutations": 6,
  "handled": 1,
  "unexpected": 5,
  "operationSummaries": [
    { "operationId": "reserveStock", "method": "POST", "path": "/inventory/{sku}/reservations", "handled": 1, "unexpected": 5 }
  ],
  "results": [
    {
      "operationId": "reserveStock",
      "method": "POST",
      "path": "/inventory/{sku}/reservations",
      "mutationType": "NUMERIC_BOUNDARY_VIOLATION",
      "mutationDescription": "numeric boundary violation on field 'quantity' (maximum+1 = 11)",
      "statusCode": 201,
      "classification": "UNEXPECTED"
    }
  ]
}
```

（已缩短为六个结果中的一个。）预留 11 本应以 `400` 拒绝，却被接受了。当每个变异都被处理时，`status` 为 `all_handled`。你不必手写任何负面测试：契约已经说明了什么是无效的。

## 保护好端点的安全

`run_contract_test` 和 `run_resiliency_test` 会向给定的任何地址发送请求，`run_mcp_contract_test` 也是如此。这正是它们的用途，但这意味着，任何能调用 MCP 端点的人，都能让服务器向它能够访问的任何主机发送请求。如果服务器在你自己的机器之外也可访问：

- 开启[控制面认证](../../../guide/control-plane-auth.md)（JWT、mTLS 或 OIDC），MCP 端点与 REST API 一样需要它；
- 把控制面的端口放在防火墙或网络策略之后；
- 设置 [`forwardProxyBlockPrivateNetworks`](configuration.md)，这些工具就不会向回环地址、私有地址或云元数据地址发送任何内容：调用会返回一个指明被阻止地址的错误。

每次运行都会以 `INFO` 级别记录其目标，因此意外的出站流量会出现在服务器的日志中：

```text
MCP run_contract_test sending requests to external target:http://localhost:8080
```

## 不使用助手

同样的检查也可以通过 REST API 和 CI 运行：[契约测试](../../../guide/contract-testing.md)介绍了端点，[OpenAPI 与 WSDL](../../../guide/openapi.md)介绍了如何根据契约模拟服务。
