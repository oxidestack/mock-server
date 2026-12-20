# 模拟 gRPC

<!-- languages:begin -->
[English](../../../guide/grpc.md) · [Русский](../../ru/guide/grpc.md) · **中文** · [Español](../../es/guide/grpc.md)
<!-- languages:end -->
<!-- translation of docs/guide/grpc.md: 0a9aeb56f9fb -->

mock-server 在它通常的端口上响应 gRPC 调用，依据用 JSON 编写的期望（expectation）。把你的服务的 proto 描述符交给它，它就会把每次调用的
protobuf 消息转换成 JSON，像匹配任何 HTTP 请求一样匹配它，并把你作为响应给出的 JSON 重新编码为 protobuf。一元调用、服务端流、客户端流和双向流都能工作，
真实的 gRPC 服务器提供的健康检查、服务器反射和 gRPC-Web 也一样。

```mermaid
sequenceDiagram
    accTitle: mock-server 如何响应 gRPC 调用
    accDescr: 客户端发送 protobuf 消息；mock-server 用已加载的描述符把它解码为 JSON，匹配一个期望，并把 JSON 响应重新编码为 protobuf。
    participant C as gRPC 客户端
    participant M as mock-server
    participant E as 期望
    C->>M: POST /inventory.v1.InventoryService/GetStock, protobuf
    M->>M: 用描述符解码：{"sku": "42"}
    M->>E: 匹配路径、请求头、JSON 请求体
    E-->>M: {"sku": "42", "inStock": 3}
    M-->>C: protobuf 消息，随后是 trailer grpc-status 0
```

本页的示例模拟一个库存服务。被测代码调用 `GetStock` 读取某件商品的库存，调用 `WatchStock` 跟踪它：

```proto
syntax = "proto3";
package inventory.v1;

service InventoryService {
  rpc GetStock (StockRequest) returns (StockLevel);
  rpc WatchStock (StockRequest) returns (stream StockLevel);
  rpc RecordCounts (stream Count) returns (CountSummary);
  rpc Reconcile (stream Count) returns (stream StockLevel);
}

message StockRequest { string sku = 1; }
message StockLevel { string sku = 1; int32 in_stock = 2; }
message Count { string sku = 1; int32 counted = 2; }
message CountSummary { int32 skus = 1; }
```

## 加载服务的描述符

服务器需要它所模拟的服务的已编译描述符。用 `protoc` 把 proto 文件编译成描述符集；`--include_imports` 会把它导入的文件放进同一个集合：

```sh
protoc --include_imports --descriptor_set_out=inventory.dsc inventory.proto
```

<!-- example-setup
printf '%s' 'Cv0DCg9pbnZlbnRvcnkucHJvdG8SDGludmVudG9yeS52MSIgCgxTdG9ja1JlcXVlc3QSEAoDc2t1GAEgASgJUgNza3UiOQoKU3RvY2tMZXZlbBIQCgNza3UYASABKAlSA3NrdRIZCghpbl9zdG9jaxgCIAEoBVIHaW5TdG9jayIzCgVDb3VudBIQCgNza3UYASABKAlSA3NrdRIYCgdjb3VudGVkGAIgASgFUgdjb3VudGVkIiIKDENvdW50U3VtbWFyeRISCgRza3VzGAEgASgFUgRza3VzMp0CChBJbnZlbnRvcnlTZXJ2aWNlEkAKCEdldFN0b2NrEhouaW52ZW50b3J5LnYxLlN0b2NrUmVxdWVzdBoYLmludmVudG9yeS52MS5TdG9ja0xldmVsEkQKCldhdGNoU3RvY2sSGi5pbnZlbnRvcnkudjEuU3RvY2tSZXF1ZXN0GhguaW52ZW50b3J5LnYxLlN0b2NrTGV2ZWwwARJBCgxSZWNvcmRDb3VudHMSEy5pbnZlbnRvcnkudjEuQ291bnQaGi5pbnZlbnRvcnkudjEuQ291bnRTdW1tYXJ5KAESPgoJUmVjb25jaWxlEhMuaW52ZW50b3J5LnYxLkNvdW50GhguaW52ZW50b3J5LnYxLlN0b2NrTGV2ZWwoATABYgZwcm90bzM=' | base64 -d > inventory.dsc
-->

然后用三种方式之一把描述符集交给服务器。第一种是把它**上传**到正在运行的服务器，适合整个测试套件只启动一个服务器的测试：

<!-- tabs -->

**Java**

```java
import java.nio.file.Files;
import java.nio.file.Path;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.uploadGrpcDescriptor(Files.readAllBytes(Path.of("inventory.dsc")));
```

**JavaScript**

```javascript
const fs = require('fs');
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.uploadGrpcDescriptor(fs.readFileSync('inventory.dsc'));
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

with open("inventory.dsc", "rb") as f:
    mock_server.upload_grpc_descriptor(f.read())
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/grpc/descriptors --data-binary @inventory.dsc
```

<!-- /tabs -->

服务器返回 `201` 和 `{"status":"loaded"}`，请求体为空时返回 `400`。另外两种方式在服务器启动时加载描述符：

- **启动时加载目录**：`grpcDescriptorDirectory` 指定一个目录，服务器启动时读取其中的 `.dsc` 和 `.desc` 文件。使用镜像时，挂载该目录：

  ```sh
  docker run --rm -p 1080:1080 \
    -v "$(pwd)/descriptors:/descriptors" \
    -e MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY=/descriptors \
    quay.io/oxidestack/mock-server:9.3.0
  ```

- **启动时编译 proto 文件**：`grpcProtoDirectory` 指定一个存放 `.proto` 文件的目录，服务器启动时用 `protoc` 编译它们。`protoc` 必须在 `PATH`
  中，或由 `grpcProtocPath` 指定。镜像里没有 `protoc`：配合镜像请加载已编译的描述符集，或挂载一个静态链接的 `protoc` 并用
  `MOCKSERVER_GRPC_PROTOC_PATH` 指定它。

询问服务器它认识哪些服务。每个方法都会列出其消息类型以及是否为流式：

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpc/services
```

```text
[ {
  "name" : "inventory.v1.InventoryService",
  "methods" : [ {
    "name" : "GetStock",
    "inputType" : "inventory.v1.StockRequest",
    "outputType" : "inventory.v1.StockLevel",
    "clientStreaming" : false,
    "serverStreaming" : false
  }, {
    "name" : "WatchStock",
    "inputType" : "inventory.v1.StockRequest",
    "outputType" : "inventory.v1.StockLevel",
    "clientStreaming" : false,
    "serverStreaming" : true
  }, ...
```

`PUT /mockserver/grpc/clear` 会移除所有已加载的描述符，无论它们是以哪种方式加载的。客户端有对应的调用：Java 和 JavaScript 中是
`retrieveGrpcServices()` 和 `clearGrpcDescriptors()`，Python 中是 `retrieve_grpc_services()` 和 `clear_grpc_descriptors()`。

## 响应一元调用

gRPC 调用以 `POST` 的形式到达 `/<package>.<Service>/<Method>`，其消息变成 JSON 请求体，字段名采用 proto 的 JSON 映射（`in_stock` 变成
`inStock`）。按路径和请求体匹配，并以响应消息的 JSON 作答：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/GetStock")
            .withBody(json("{\"sku\": \"42\"}"))
    )
    .respond(
        response()
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    path: '/inventory.v1.InventoryService/GetStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
  },
  httpResponse: {
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});
```

**Python**

```python
from mockserver import Body, HttpRequest, HttpResponse

mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/GetStock",
        body=Body.json({"sku": "42"}),
    )
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

<!-- /tabs -->

用 `grpcurl` 时不需要 proto 文件，因为它通过[反射](#服务器反射)向服务器查询，调用如下：

```sh nocheck
grpcurl -plaintext -d '{"sku": "42"}' localhost:1080 inventory.v1.InventoryService/GetStock
```

响应的状态默认为 `OK`：服务器在消息之后以 trailer 形式发送 `grpc-status: 0`；响应头是 `content-type: application/grpc` 和
`grpc-accept-encoding`。JSON 请求体匹配器的比较方式与 HTTP 相同：请求消息的字段比匹配器多时仍然匹配（[创建期望](creating-expectations.md)）。

服务器还会给它所匹配的请求添加请求头，所以你可以用它们代替路径来匹配：

| 请求头 | 值 |
| --- | --- |
| `x-grpc-service` | 完整的服务名，`inventory.v1.InventoryService` |
| `x-grpc-method` | 方法，`GetStock` |
| `x-grpc-original-content-type` | 调用的内容类型，`application/grpc` |
| `x-grpc-client-streaming` | `true`，出现在客户端流调用中 |

客户端发送的元数据，例如 `x-tenant-id`，就是普通的请求头：像匹配任何请求头一样匹配它。

### 让服务器自行构造消息

一个匹配到的、以 `OK` 作答但没有请求体的期望，会得到按描述符中响应类型构造的消息：字符串是 `"string"`，数字是 `0`，布尔值是 `true`，枚举取其第一个值，重复字段有一个元素，嵌套消息以同样方式构造，
`google.protobuf.Timestamp` 这类已知类型会得到有效的值。当测试需要一个格式正确的响应而不关心内容时使用它；你给出的请求体总是原样发送。

响应体为 JSON 数组时，每个元素作为一条消息发送，`[]` 表示完全没有消息：调用以其状态和空响应体结束。一元方法同样如此，因此模拟可以用零条、一条或多条消息来应答服务端流调用。响应类型为 `google.protobuf.Value` 或 `google.protobuf.ListValue` 时，它本身就被写成 JSON 数组，因此其响应体始终是一条消息。

## 返回错误

把 gRPC 状态设为响应头：`grpc-status` 填数字，或 `grpc-status-name` 填名称，另可加 `grpc-message`。服务器会把两者都移到 trailer 中。下面的例子对仓库里没有的商品返回 `NOT_FOUND`：

<!-- tabs -->

**Java**

```java
mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/GetStock")
            .withBody(json("{\"sku\": \"999\"}"))
    )
    .respond(
        response()
            .withHeader("grpc-status-name", "NOT_FOUND")
            .withHeader("grpc-message", "no item 999")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    path: '/inventory.v1.InventoryService/GetStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '999' }) },
  },
  httpResponse: {
    headers: { 'grpc-status-name': ['NOT_FOUND'], 'grpc-message': ['no item 999'] },
  },
});
```

**Python**

```python
mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/GetStock",
        body=Body.json({"sku": "999"}),
    )
).respond(
    HttpResponse(headers={"grpc-status-name": ["NOT_FOUND"], "grpc-message": ["no item 999"]})
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"999\"}" }
  },
  "httpResponse": {
    "headers": {
      "grpc-status-name": ["NOT_FOUND"],
      "grpc-message": ["no item 999"]
    }
  }
}'
```

<!-- /tabs -->

`grpc-message` 请写成纯文本：服务器会在传输时对它做百分号编码，因此重音字符、其他文字、换行和 `%` 都会按你写的样子到达客户端。

HTTP 状态不在 `2xx` 范围内、且自身没有 `grpc-status` 的响应，会作为 gRPC 错误发送，其请求体被丢弃，因为它不是该方法类型的消息：

| HTTP 状态 | gRPC 状态 |
| --- | --- |
| `400` | `INTERNAL` (13) |
| `401` | `UNAUTHENTICATED` (16) |
| `403` | `PERMISSION_DENIED` (7) |
| `404` | `UNIMPLEMENTED` (12) |
| `429`, `502`, `503`, `504` | `UNAVAILABLE` (14) |
| 其他 | `UNKNOWN` (2) |

`grpc-message` 会写出 HTTP 状态，例如 `MockServer returned HTTP 503`。你设置的 `grpc-status` 始终优先于 HTTP 状态。

没有任何期望匹配的调用会得到服务器的 `404`，因此以 `UNIMPLEMENTED` 失败，消息为 `MockServer returned HTTP 404 Not Found`：拼错的方法名，或与你的期望不符的描述符，在客户端表现为错误，而不会是凭空编出来的响应。

gRPC 状态码，备查：`OK` 0、`CANCELLED` 1、`UNKNOWN` 2、`INVALID_ARGUMENT` 3、`DEADLINE_EXCEEDED` 4、`NOT_FOUND` 5、`ALREADY_EXISTS` 6、
`PERMISSION_DENIED` 7、`RESOURCE_EXHAUSTED` 8、`FAILED_PRECONDITION` 9、`ABORTED` 10、`OUT_OF_RANGE` 11、`UNIMPLEMENTED` 12、`INTERNAL` 13、
`UNAVAILABLE` 14、`DATA_LOSS` 15、`UNAUTHENTICATED` 16。

### 截止时间与限制

- **截止时间。** 客户端的截止时间以 `grpc-timeout` 请求头到达。如果它在服务器写完响应之前到期，例如因为期望设置了更长的 `delay`，调用会以 `DEADLINE_EXCEEDED`
  结束，消息为 `deadline exceeded after 300ms`，迟到的响应被丢弃。在流中，服务器在截止时间处停止，不再发送后续消息。`grpc-timeout` 也是可以用来匹配的请求头。
- **消息大小。** 大于 `maxGrpcMessageSize`（默认 4 MiB）的请求消息会以 `RESOURCE_EXHAUSTED` 失败，消息形如
  `gRPC message size 6 exceeds maximum allowed 4`。
- **压缩。** 服务器读取 `identity` 和 `gzip`。用其他算法压缩的消息会以 `UNIMPLEMENTED` 失败，响应带有 `grpc-accept-encoding: identity, gzip`。

## 流式响应

对于服务端流方法，用 `grpcStreamResponse` 作答：按顺序给出消息，每条可带可选的延迟，以及结束时的状态。下面的例子立即发送商品 42 的库存，200 毫秒后再发送一次：

<!-- tabs -->

**Java**

```java
import static java.util.concurrent.TimeUnit.MILLISECONDS;
import static org.mockserver.model.Delay.delay;
import static org.mockserver.model.GrpcStreamResponse.grpcStreamResponse;

mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/WatchStock")
            .withBody(json("{\"sku\": \"42\"}"))
    )
    .respondWithGrpcStream(
        grpcStreamResponse()
            .withStatusName("OK")
            .withMessage("{\"sku\": \"42\", \"inStock\": 3}")
            .withMessage("{\"sku\": \"42\", \"inStock\": 2}", delay(MILLISECONDS, 200))
    );
```

**JavaScript**

```javascript
await mockServer.respondWithGrpcStream(
  {
    path: '/inventory.v1.InventoryService/WatchStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
  },
  {
    statusName: 'OK',
    messages: [
      { json: JSON.stringify({ sku: '42', inStock: 3 }) },
      { json: JSON.stringify({ sku: '42', inStock: 2 }), delay: { timeUnit: 'MILLISECONDS', value: 200 } },
    ],
  },
  { unlimited: true },
);
```

**Python**

```python
from mockserver import Delay, GrpcStreamMessage, GrpcStreamResponse

mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/WatchStock",
        body=Body.json({"sku": "42"}),
    )
).respond_with_grpc_stream(
    GrpcStreamResponse(
        status_name="OK",
        messages=[
            GrpcStreamMessage(json='{"sku": "42", "inStock": 3}'),
            GrpcStreamMessage(json='{"sku": "42", "inStock": 2}', delay=Delay(value=200)),
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/WatchStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "grpcStreamResponse": {
    "statusName": "OK",
    "messages": [
      { "json": "{\"sku\": \"42\", \"inStock\": 3}" },
      { "json": "{\"sku\": \"42\", \"inStock\": 2}",
        "delay": { "timeUnit": "MILLISECONDS", "value": 200 } }
    ]
  }
}'
```

<!-- /tabs -->

Node 客户端的 `respondWith…` 方法只响应一次，除非给出 `times`，所以才有 `{ unlimited: true }`。

要在发送若干消息后以错误结束流，把 `statusName` 设为状态码名称，把 `statusMessage` 设为文本：`"statusName": "UNAVAILABLE", "statusMessage": "warehouse offline"`
会先发送消息，再发送该状态。消息可以是[响应模板](response-templates.md)：设置 `"templateType": "VELOCITY"` 或 `"MUSTACHE"` 时，它的 `json`
会先针对请求渲染，因此 `"$!jsonPath.find('$.sku')"` 会回显所请求的商品。`grpcStreamResponse` 还接受响应的 `headers`、第一条消息之前的 `delay`
以及 `closeConnection`。

## 接收客户端的流

客户端流调用在客户端发完所有消息后才被匹配。此时请求体是这些消息组成的 JSON 数组，请求带有 `x-grpc-client-streaming: true`。`RecordCounts`
为每件商品发送一次盘点；下面的例子对任何此类调用都以一份汇总作答：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/RecordCounts"
  },
  "httpResponse": {
    "body": "{\"skus\": 2}"
  }
}'
```

统计了两件商品的调用，其记录下来的请求具有如下请求体，请求体匹配器或验证可以对它进行测试：

```text
[{
  "sku": "42",
  "counted": 3
},{
  "sku": "7",
  "counted": 5
}]
```

## 双向通信（双向流）

在 `grpcBidiStreamingEnabled` 为 `true` 之前，双向流是关闭的。没有它时，`grpcBidiResponse` 期望会返回 HTTP `501`，客户端将其视为 `UNKNOWN`。

`grpcBidiResponse` 随消息到达而作答，不等客户端结束：

- `messages` 在调用打开后立即发送；
- `rules` 对客户端的每条消息按顺序尝试，第一个其 `matchJson` 接受该消息的规则发送它的 `responses`。`matchJson` 接受与它相等的消息，或被它作为正则表达式整体匹配（跨行）的消息；
  开头的 `!` 表示取反。这里的消息是已解码消息的 JSON，格式与记录下来的请求相同（`"sku": "42"`，冒号后有一个空格）；
- 客户端关闭它这一侧后，服务器以 `statusName` 结束调用。

`Reconcile` 接收盘点，对商品 42 的每次盘点，用模板从盘点中取值，回复它现在记录的库存：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.GrpcBidiResponse.grpcBidiResponse;
import static org.mockserver.model.GrpcBidiRule.grpcBidiRule;
import static org.mockserver.model.GrpcStreamMessage.grpcStreamMessage;
import static org.mockserver.model.HttpTemplate.TemplateType.VELOCITY;

mockServer
    .when(
        request().withPath("/inventory.v1.InventoryService/Reconcile")
    )
    .respondWithGrpcBidi(
        grpcBidiResponse()
            .withStatusName("OK")
            .withRule(
                grpcBidiRule(".*\"sku\": \"42\".*")
                    .withResponse(
                        grpcStreamMessage("{\"sku\": \"42\", \"inStock\": $!jsonPath.find('$.counted')}")
                            .withTemplateType(VELOCITY)
                    )
            )
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory.v1.InventoryService/Reconcile' },
  grpcBidiResponse: {
    statusName: 'OK',
    rules: [{
      matchJson: '.*"sku": "42".*',
      responses: [{
        json: '{"sku": "42", "inStock": $!jsonPath.find(\'$.counted\')}',
        templateType: 'VELOCITY',
      }],
    }],
  },
});
```

**Python**

```python
from mockserver import GrpcBidiResponse, GrpcBidiRule

mock_server.when(
    HttpRequest(path="/inventory.v1.InventoryService/Reconcile")
).respond_with_grpc_bidi(
    GrpcBidiResponse(
        status_name="OK",
        rules=[
            GrpcBidiRule(
                match_json='.*"sku": "42".*',
                responses=[
                    GrpcStreamMessage(
                        json="""{"sku": "42", "inStock": $!jsonPath.find('$.counted')}""",
                        template_type="VELOCITY",
                    )
                ],
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory.v1.InventoryService/Reconcile" },
  "grpcBidiResponse": {
    "statusName": "OK",
    "rules": [ {
      "matchJson": ".*\"sku\": \"42\".*",
      "responses": [ {
        "json": "{\"sku\": \"42\", \"inStock\": $!jsonPath.find('\''$.counted'\'')}",
        "templateType": "VELOCITY"
      } ]
    } ]
  }
}'
```

<!-- /tabs -->

这里的模板针对客户端的消息渲染，因此它还可以用 `$scenario.set(...)` 推进一个[场景](stateful-scenarios.md)。模板需要主动启用，`VELOCITY` 和 `MUSTACHE`
是双向流所接受的引擎。

每条消息和每条规则的响应都可以有自己的 `delay`；它们按顺序发送，每条在自己的延迟之后。`grpcBidiResponse` 自身的 `delay` 会推迟响应头。调用会被记录，也可以像其他调用一样被验证；`times`
限制期望响应多少次调用。客户端未关闭它这一侧就离开时，期望会被释放。

## 检查代码发送了什么

gRPC 调用按其被匹配时的 JSON 请求记录，因此验证和检索无需改动即可使用。下面的例子验证被测代码请求过商品 42：

<!-- example-setup
curl -s -X POST http://localhost:1080/inventory.v1.InventoryService/GetStock -H 'content-type: application/grpc-web-text' -d 'AAAAAAQKAjQy'
-->

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withPath("/inventory.v1.InventoryService/GetStock")
        .withBody(json("{\"sku\": \"42\"}")),
    VerificationTimes.atLeast(1)
);
```

**JavaScript**

```javascript
await mockServer.verify({
  path: '/inventory.v1.InventoryService/GetStock',
  body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
}, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    HttpRequest(path="/inventory.v1.InventoryService/GetStock", body=Body.json({"sku": "42"})),
    VerificationTimes.at_least(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

## 二进制元数据

名称以 `-bin` 结尾的元数据携带字节，传输时用 base64 编码。服务器原样传递这类值：在匹配器和响应头中都请写成 base64 编码。字节 `01 02 03 04` 即 `AQIDBA==`。
对于 `-bin` 名称，匹配时忽略 `=` 填充，所以 `AQIDBA==` 与客户端实际发送的 `AQIDBA` 是同一个值。除此之外，`-bin` 值像任何请求头值一样比较：不区分大小写，
因此仅大小写不同的两个值会匹配，尽管它们解码出不同的字节。

## 从浏览器调用（gRPC-Web）

通过浏览器所用的变体 gRPC-Web 发起的调用，无需任何配置就能命中同样的期望。服务器接受 `application/grpc-web` 和 `application/grpc-web+proto`（分帧方式与 gRPC 相同），
以及请求体为 base64 的 `application/grpc-web-text` 和 `application/grpc-web-text+proto`，支持 HTTP/1.1 和 HTTP/2。响应把状态放在请求体末尾的 trailer 帧中，因为浏览器无法读取 HTTP/2 trailer。`grpcStreamResponse` 的响应方式相同：每条消息是一个帧（`-text` 类型的每个帧各自做 base64），最后一块是 trailer 帧。

这使得用 `curl` 发送一元调用很容易。`AAAAAAQKAjQy` 是商品 42 的已分帧 `StockRequest`，用 base64 表示：

```bash
curl -s -X POST http://localhost:1080/inventory.v1.InventoryService/GetStock \
  -H 'content-type: application/grpc-web-text' -d 'AAAAAAQKAjQy'
```

```text
AAAAAAYKAjQyEAOAAAAAEGdycGMtc3RhdHVzOiAwDQo=
```

解码后，那是 `StockLevel` 消息，`sku` 为 `42`，`inStock` 为 `3`，然后是 trailer 帧 `grpc-status: 0`。健康检查、反射和 gRPC [混沌](chaos-testing.md)在 gRPC-Web 上同样可用。
服务端流响应是例外：无论请求用的是哪种 gRPC-Web 类型，它都按普通 gRPC 流写出（`content-type: application/grpc`，消息帧原样输出，状态放在 HTTP trailer 中），没有 trailer 帧，`-text` 内容类型也不做 base64 编码。浏览器无法读取它，所以请通过 gRPC 测试流。

Connect 协议（`application/connect+proto`，connectrpc 使用）是另一种分帧方式，服务器不提供它。

## 把调用转发到真实服务器并记录

带转发的期望会把 gRPC 调用发给真实服务器，并返回其响应；作为[代理](proxy.md)运行的服务器对没有期望匹配的调用也是如此。服务器重新为请求分帧，通过 HTTP/2 发送，并解码响应：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;

mockServer
    .when(
        request().withPath("/inventory.v1.InventoryService/GetStock")
    )
    .forward(
        forward()
            .withHost("inventory.example.com")
            .withPort(50051)
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory.v1.InventoryService/GetStock' },
  httpForward: { host: 'inventory.example.com', port: 50051 },
});
```

**Python**

```python
from mockserver import HttpForward

mock_server.when(
    HttpRequest(path="/inventory.v1.InventoryService/GetStock")
).forward(
    HttpForward(host="inventory.example.com", port=50051)
)
```

**REST API**

```sh nocheck
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory.v1.InventoryService/GetStock" },
  "httpForward": { "host": "inventory.example.com", "port": 50051 }
}'
```

<!-- /tabs -->

REST 示例不会被本页的检查运行：它会把已模拟的 `GetStock` 替换为转发到一个不存在的主机。

加载了描述符后，每次转发的交互都会连同其路径、状态和消息以 JSON 形式记录下来。把记录检索为期望，之后加载它们，即可在没有真实服务器的情况下作答（[记录与重放](record-and-replay.md)）：

```sh nocheck
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON" \
  -d '{ "path": "/inventory.v1.InventoryService/GetStock" }' > recorded.json
curl -i -X PUT http://localhost:1080/mockserver/expectation -d @recorded.json
```

转发涵盖的范围：

- 一元请求和客户端流请求，一元响应和服务端流响应；双向流不会被转发；
- 没有描述符时，调用仍会被转发，但按二进制记录；
- 无论是否加载了描述符，gRPC 调用都会以带 `te: trailers` 的 HTTP/2 发往通过 TLS 访问的真实服务器，因此服务器的 `grpc-status` 会在 trailer 中到达客户端；明文的上游收到通过 HTTP/1.1 发送的调用，大多数 gRPC 服务器会拒绝它，同时服务器会记录一条警告。
- 没有消息的 `OK` 应答以请求体 `[]` 记录，并作为没有消息、带真实 `grpc-status` 的流转发和回放；没有消息的失败状态则记录为没有请求体。真实服务器为类型是 `google.protobuf.Value` 或 `google.protobuf.ListValue` 的方法发送多条消息时，JSON 数组无法保留消息数量，因此该调用被记录为一条消息，服务器会记录一条警告；
- 真实服务器的尾部元数据（`x-cost`、`-bin` 键）以 trailer 的形式到达客户端，并记录在响应的 `trailers` 下并以 trailer 回放，而不是作为响应头；`grpc-status` 和 `grpc-message` 仍留在记录的响应头中。`redactSecretsInLog` 和 `redactSecretsInRecordedExpectations` 会像遮蔽请求头一样遮蔽敏感的 trailer，例如 `x-api-key`；
- 请求头 `grpc-timeout` 和 `grpc-previous-rpc-attempts` 不会被记录，因此使用不同截止时间或重试次数回放的调用仍能匹配。

## 健康检查

服务器自己响应 gRPC 健康检查 `grpc.health.v1.Health/Check`：它不需要描述符，也不需要期望，且无法关闭，因此 Kubernetes 探针和客户端健康检查从一开始就能工作。

服务名为空的检查是服务器的整体状态，除非你更改，否则为 `SERVING`。对具名服务的检查在你注册该服务之前会以 `NOT_FOUND` 失败，所以拼错的名称永远不会显得健康。
注册库存服务，这里设为不在服务，以测试被测代码的反应：

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpc/health -d '{
  "service": "inventory.v1.InventoryService",
  "status": "NOT_SERVING"
}'
```

```text
{
  "status" : "registered",
  "service" : "inventory.v1.InventoryService",
  "servingStatus" : "NOT_SERVING"
}
```

`status` 是 `SERVING`、`NOT_SERVING`、`UNKNOWN` 和 `SERVICE_UNKNOWN` 之一。服务 `""` 设置整体状态，它只适用于空名称；具名服务不会继承它。`GET`
列出已设置的内容，整体状态显示为 `_default`：

```bash
curl -s http://localhost:1080/mockserver/grpc/health
```

```text
{
  "_default" : "SERVING",
  "inventory.v1.InventoryService" : "NOT_SERVING"
}
```

重置会清除所有注册。服务的故障，例如对其一部分调用返回 `UNAVAILABLE`、延迟或请求配额，属于[混沌](chaos-testing.md)配置，与健康状态分开设置。

## 服务器反射

服务器根据已加载的描述符响应反射协议 `grpc.reflection.v1.ServerReflection` 和 `v1alpha`，因此 `grpcurl`、`grpcui` 和 IDE 插件无需 proto 文件就能发现这些服务：

```sh nocheck
grpcurl -plaintext localhost:1080 list
grpcurl -plaintext localhost:1080 describe inventory.v1.InventoryService
grpcurl -plaintext localhost:1080 describe inventory.v1.StockLevel
```

反射会向任何能调用它的人展示已加载的服务。开启 `dataPlaneAuthenticationRequired`（[控制面认证](control-plane-auth.md)）时，它需要与被模拟方法相同的凭据
（`grpcurl -H 'authorization: Bearer <token>'`），没有凭据则返回 `UNAUTHENTICATED`；健康检查保持开放。

## 基于 HTTP/3 的 gRPC

开启 [HTTP/3](http3.md) 监听器后，一元、服务端流和双向流调用也能通过 QUIC 工作，状态放在尾部请求头中，并匹配同样的期望。双向流在那里同样需要 `grpcBidiStreamingEnabled`。

## 参考

| 属性 | 默认值 | 设置的内容 |
| --- | --- | --- |
| `grpcEnabled` | `true` | 是否解码并匹配 gRPC 调用；只有加载了描述符才会这样做。健康检查无论如何都会响应 |
| `grpcDescriptorDirectory` | 无 | 启动时读取的描述符集目录（`.dsc`、`.desc`） |
| `grpcProtoDirectory` | 无 | 启动时编译的 `.proto` 文件目录 |
| `grpcProtocPath` | `protoc` | `grpcProtoDirectory` 使用的编译器；仅在启动时设置，`PUT /mockserver/configuration` 会忽略它并给出警告 |
| `grpcBidiStreamingEnabled` | `false` | 双向流 |
| `maxGrpcMessageSize` | `4194304` | 允许的最大请求消息，单位为字节 |

每一项也都是环境变量（`MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY` 等）、系统属性和属性文件中的一行（[配置](configuration.md)）。

| 端点 | 作用 |
| --- | --- |
| `PUT /mockserver/grpc/descriptors` | 加载请求体中的描述符集；`201` |
| `PUT /mockserver/grpc/services` | 列出已加载的服务及其方法 |
| `PUT /mockserver/grpc/clear` | 移除所有已加载的描述符；`200` |
| `PUT /mockserver/grpc/health` | 设置某个服务的健康状态 |
| `GET /mockserver/grpc/health` | 列出已设置的健康状态 |

这些是控制面端点，因此适用[控制面认证](control-plane-auth.md)。

| 动作 | 适用于 | 字段 |
| --- | --- | --- |
| `httpResponse` | 一元方法和客户端流方法 | `body`（JSON 形式的消息）、`headers`（`grpc-status`、`grpc-status-name`、`grpc-message`、元数据）、`delay` |
| `grpcStreamResponse` | 服务端流方法 | `messages`（`json`、`delay`、`templateType`）、`statusName`、`statusMessage`、`headers`、`delay`、`closeConnection` |
| `grpcBidiResponse` | 双向方法 | `messages`、`rules`（`matchJson`、`responses`）、`statusName`、`statusMessage`、`headers`、`delay`、`closeConnection` |
