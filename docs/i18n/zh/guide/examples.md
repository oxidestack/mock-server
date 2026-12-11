# 示例

<!-- languages:begin -->
[English](../../../guide/examples.md) · [Русский](../../ru/guide/examples.md) · **中文** · [Español](../../es/guide/examples.md)
<!-- languages:end -->
<!-- translation of docs/guide/examples.md: dadf63d2cde6 -->

针对测试最常需要模拟的事情的简短配方，每个都是一组 `curl` 命令，可以对 `localhost:1080` 上的服务器直接粘贴运行（[快速入门](getting-started.md)会启动一个），之后是每种客户端的可运行示例程序所在之处。

这些配方模拟结账流程调用的两个服务：它先询问库存服务商品 42 是否有货，然后请订单服务为它预留。

```mermaid
sequenceDiagram
    accTitle: 这些配方所模拟的结账流程
    participant C as 结账（被测代码）
    participant M as mock-server
    C->>M: GET /inventory?sku=42
    M-->>C: 200, inStock 3
    C->>M: POST /orders {"sku": "42", "quantity": 2}
    M-->>C: 201, orderId 1001
```

## 针对查询参数返回 JSON

期望可以按查询参数匹配，并以 JSON 主体作答。主体以 `json` 给出时，服务器会带着 `Content-Type: application/json` 发送它：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory",
    "queryStringParameters": { "sku": ["42"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "json": { "sku": "42", "inStock": 3 } }
  }
}'
```

```bash
curl -i "http://localhost:1080/inventory?sku=42"
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 35

{
  "sku" : "42",
  "inStock" : 3
}
```

## 匹配 JSON 请求主体的字段

`JSON` 主体匹配器只比较它所指明的字段，忽略其余字段，所以无论数量是多少，这个期望都会匹配商品 42 的订单：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42" } }
  },
  "httpResponse": {
    "statusCode": 201,
    "body": { "json": { "orderId": "1001", "status": "reserved" } }
  }
}'
```

```bash status=201
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "42", "quantity": 2}'
```

另一件商品的订单什么也匹配不到，得到 `404`：

```bash status=404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "7", "quantity": 2}'
```

[创建期望](creating-expectations.md)介绍了匹配主体的所有其他方式：精确 JSON、JSON 模式、JSONPath、XML、XPath、正则表达式。

## 缓慢作答

`delay` 会把响应压住不发，用来测试被测代码的超时。商品 99 在半秒后作答：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/99" },
  "httpResponse": {
    "statusCode": 200,
    "body": { "json": { "sku": "99", "inStock": 0 } },
    "delay": { "timeUnit": "MILLISECONDS", "value": 500 }
  }
}'
```

```bash
time curl -i http://localhost:1080/inventory/99
```

断开的连接、对部分请求返回错误状态，以及随时间推移的降级，见[混沌测试](chaos-testing.md)。

## 检查调用的顺序

当已记录的请求按所列顺序包含它列出的那些请求时，序列验证就会通过。结账是先查库存再下订单，所以这个验证回答 `202 Accepted`：

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory" },
    { "path": "/orders" }
  ]
}'
```

相反的顺序没有发生，因此回答 `406 Not Acceptable`，并附上服务器收到的请求：

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/orders" },
    { "path": "/inventory" }
  ]
}'
```

[验证](verification.md)涵盖次数、响应，以及等待之后才到达的请求。

## 把期望变成测试代码

手工设置或从真实流量录制的期望，可以作为 Java 代码取回并粘贴到测试中：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=java" -d '{ "path": "/orders" }'
```

```text
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("POST")
                .withPath("/orders")
                .withBody(new JsonBody("{\n  \"sku\" : \"42\"\n}", JsonBodyMatchType.ONLY_MATCHING_FIELDS)),
        Times.unlimited(),
        TimeToLive.unlimited(),
        0
)
.withId("7029cd39-d534-4039-be9a-8e6786176c25")
.respond(
        response()
                .withStatusCode(201)
                .withBody("{\n  \"orderId\" : \"1001\",\n  \"status\" : \"reserved\"\n}")
);
```

`format=json` 以 JSON 给出同样的期望，可在启动时加载（[初始化期望](initializing-expectations.md)）。

## 每种客户端的示例程序

客户端库来自仓库 `mock-server/mockserver-monorepo`，其 [`examples/`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples) 目录收有可运行的程序，每个客户端或接口一个文件夹，每个文件夹都带有 `README.md`，说明它演示什么、需要什么以及预期的输出。它们与 `localhost:1080` 上的服务器通信：请先在那里启动本服务器。

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

`curl/`、`json/` 和 `chaos/` 中的脚本从 `MOCKSERVER_URL` 读取服务器地址；把它设为 `http://localhost:1080`。

| 文件夹 | 内容 |
| --- | --- |
| `curl/`、`json/` | shell 脚本及其发送的 JSON，REST API 的每项功能一个子文件夹：创建期望、所有匹配器、响应、转发、模板、错误、验证、检索、清除、OpenAPI、契约测试、Pact、有状态场景、GraphQL、gRPC 流、WebSocket、服务器发送事件、二进制主体、DNS、LLM、MCP 和 A2A |
| `java/`、`node/`、`python/`、`ruby/`、`go/`、`dotnet/`、`rust/`、`php/` | 各个客户端的用法：期望、验证、代理，部分客户端还有交互式断点、LLM 和 MCP 模拟；各有一个 `scenario/` 文件夹，演示有状态场景 |
| `postman/`、`bruno/` | REST API 集合（[API 集合](api-collections.md)） |
| `docker-compose/` | Compose 配置：基于 OpenAPI 的模拟、录制代理、校验代理、混沌代理、双向 TLS、持久化期望、初始化器，以及设置端口的各种方式；请为每个配置换上本服务器的镜像（[运行服务器](running.md)） |
| `kubernetes/` | 本地 k3d 集群，带有 Prometheus、OpenTelemetry Collector 和 Grafana，为负载场景的指标绘制图表（[负载注入](load-injection.md)）；请在其清单中设置本服务器的镜像 |
| `chaos/` | 在 HTTP、TCP、gRPC 和 LLM 层注入故障：延迟分布、带 `Retry-After` 的错误、固定种子的连接断开、渐变、可控时钟上的停机窗口、速率限制、TCP 重置与限速、gRPC 状态、被截断的流（[混沌测试](chaos-testing.md)） |
| `wasm/` | 编译为 WASM 的匹配规则，有 Rust 和 Go 版本（[WASM 规则](wasm-rules.md)） |

其中有几个需要本服务器以另一种方式完成的功能：

- **JavaScript 模板**（在 `template_response/` 和 `template_forward/` 中）需要 JavaScript 引擎，而本服务器没有；它们的 Velocity 版本可以运行。请用 Velocity 或 Mustache 编写这类模板（[响应模板](response-templates.md)）。
- **类回调**（`callback/`、`forward_class_callback/`）指明的是一个 Java 类。本服务器不加载 Java 类：回调是[回调插件](../../../callback-plugins.md)，原生或 WASM 的。
- **测试内部的服务器**（使用 `ClientAndServer`、JUnit 规则或扩展的 Java 示例）只有借助 [Java 启动器](running.md)取代 `mockserver-netty` 才会启动本服务器。通过 `mockserver-node` 启动其服务器的 Node 示例启动的是 Java 服务器：请自己启动本服务器。
- `kubernetes/` 的 **Grafana 仪表板**有 JVM 堆、垃圾回收和线程的面板，它们会保持为空：本服务器没有 JVM，而是导出标准的 `process_*` 序列（[可观测性](observability.md)）。
