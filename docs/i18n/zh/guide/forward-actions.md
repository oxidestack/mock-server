# 转发请求

<!-- languages:begin -->
[English](../../../guide/forward-actions.md) · [Русский](../../ru/guide/forward-actions.md) · **中文** · [Español](../../es/guide/forward-actions.md)
<!-- languages:end -->
<!-- translation of docs/guide/forward-actions.md: 2373b5509ce0 -->

转发动作把匹配的请求发往另一个服务，并返回该服务的回答。可以用它来模拟某个服务的部分端点而让其余端点访问真实服务，把请求指向另一个环境，或在途中修改请求或回答。本页涵盖原样转发、带修改的转发、通过模板转发，以及服务失败时的后备方案。

```mermaid
sequenceDiagram
    accTitle: 转发动作把请求传递给真实服务
    participant C as 被测代码
    participant M as mock-server
    participant R as inventory.svc:8080
    C->>M: GET /inventory/42
    Note over M: 带有转发动作的期望匹配
    M->>R: GET /inventory/42（如果动作要求，则经过修改）
    R-->>M: 200 OK
    M-->>C: 200 OK（如果动作要求，则经过修改）
```

示例把[快速入门](getting-started.md)中的库存请求发送给运行在 `inventory.svc:8080` 的真实库存服务。服务器会记录被转发的请求及其得到的响应，所以你可以像对待其他请求一样[验证](verification.md)和[检索](debugging.md)它们。

## 原样转发请求

`httpForward` 指明请求要发往的 `host`、`port` 和 `scheme`（`HTTP` 或 `HTTPS`，默认 `HTTP`）。请求保持不变地发出：方法、路径、查询、标头和主体都相同。

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.model.HttpForward;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/.*"))
    .forward(
        forward()
            .withHost("inventory.svc")
            .withPort(8080)
            .withScheme(HttpForward.Scheme.HTTP)
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ path: '/inventory/.*' })
  .forward({ host: 'inventory.svc', port: 8080, scheme: 'HTTP' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/.*")
).forward(
    HttpForward(host="inventory.svc", port=8080, scheme="HTTP")
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/.*" },
  "httpForward": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
}'
```

<!-- /tabs -->

给自己回答某个商品的期望设置更高的优先级，该商品就被模拟，而其他商品都交给真实服务（[匹配顺序](creating-expectations.md)）。如果转发的目标又指回本服务器，请求再次匹配到同一个转发，那么在 `forwardLoopMaxHops`（10）跳之后就会停止，并返回一个说明此事的错误响应（[配置](configuration.md)）。

没有任何期望匹配、且 `Host` 标头指明的主机不是本服务器的请求，会被代理到那个主机；无法解析的主机得到 `502`。把服务器作为代理运行，见[代理快速入门](proxy.md)。

## 修改请求或回答

`httpOverrideForwardedRequest` 转发一个被修改过的请求。它的 `requestOverride` 以请求匹配器字段的形式给出要替换的字段，用 `socketAddress` 指定发往何处；它的 `responseOverride` 给出要在回答中替换的字段。下面这个例子把库存请求发往服务的新路径，并给回答打上标记：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpOverrideForwardedRequest.forwardOverriddenRequest;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.model.SocketAddress;

mockServer
    .when(request().withPath("/inventory/42"))
    .forward(
        forwardOverriddenRequest(
            request()
                .withPath("/v2/stock/42")
                .withSocketAddress("inventory.svc", 8080, SocketAddress.Scheme.HTTP),
            response().withHeader("X-Served-By", "inventory-v2")
        )
    );
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .forward({
    requestOverride: {
      path: '/v2/stock/42',
      socketAddress: { host: 'inventory.svc', port: 8080, scheme: 'HTTP' },
    },
    responseOverride: { headers: { 'X-Served-By': ['inventory-v2'] } },
  });
```

**Python**

```python
from mockserver import HttpOverrideForwardedRequest, SocketAddress

mock_server.when(HttpRequest(path="/inventory/42")).forward(
    HttpOverrideForwardedRequest(
        request_override=HttpRequest(
            path="/v2/stock/42",
            socket_address=SocketAddress(host="inventory.svc", port=8080, scheme="HTTP"),
        ),
        response_override=HttpResponse(headers={"X-Served-By": ["inventory-v2"]}),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "path": "/v2/stock/42",
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "responseOverride": { "headers": { "X-Served-By": ["inventory-v2"] } }
  }
}'
```

<!-- /tabs -->

覆盖中没有提到的字段保留请求或回答原来的值；覆盖中指明的标头会替换同名的标头。没有 `socketAddress` 时，请求发往其 `Host` 标头指明的主机，所以覆盖也可以只改这个标头：`"headers": { "Host": ["inventory.svc:8080"] }`。在 JSON 中，`httpRequest` 和 `httpResponse` 可以作为 `requestOverride` 和 `responseOverride` 的别名使用。

### 添加、替换或移除部分内容

`requestModifier` 和 `responseModifier` 编辑请求和回答，而不是替换字段：它们可以 `add`、`replace` 和 `remove` 标头和 cookie（对请求还有查询参数），并用正则表达式和替换串重写请求的 `path`。`replace` 只修改请求或回答中已有的内容：不存在的名称不会被添加。

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "requestModifier": {
      "path": { "regex": "^/inventory/(.+)$", "substitution": "/v2/stock/$1" },
      "headers": {
        "add": { "X-Caller": ["checkout-tests"] },
        "replace": { "Authorization": ["Bearer test-token"] },
        "remove": ["Cookie"]
      },
      "queryStringParameters": { "add": { "warehouse": ["LON"] } }
    },
    "responseModifier": {
      "headers": { "remove": ["Set-Cookie"] }
    }
  }
}
```

先应用覆盖，再应用修改器，所以修改器可以编辑覆盖所设置的内容。

名称或值中含有回车、换行或 NUL 字节的请求头无法写入请求，否则该值会开启另一个请求头。转发会记录 ERROR `exception encoding request`，并且只发送请求行，不带任何请求头和请求体，与 MockServer 的做法一致。

### 根据真实回答构建回答

覆盖上的 `responseTemplate` 用 Velocity 或 Mustache 模板渲染回答，模板既能读取原始的 `request`，也能读取服务的 `response`（[响应模板](response-templates.md)）。它必须以 JSON 渲染出一个响应：

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "responseTemplate": {
      "templateType": "VELOCITY",
      "template": "{ \"statusCode\": $response.statusCode, \"headers\": { \"X-Requested-Path\": [ \"$!request.path\" ] }, \"body\": \"in stock: $!response.body\" }"
    }
  }
}
```

渲染出的内容若不是响应，则回答 `500` 并附上原因。

## 用模板构建被转发的请求

`httpForwardTemplate` 用 Velocity 或 Mustache 模板渲染要发送的请求，模板读取收到的请求。渲染出的请求发往其 `Host` 标头指明的主机或其 `socketAddress`。下面这个例子从每个路径中去掉 `/legacy` 前缀：

```json expectation
{
  "httpRequest": { "path": "/legacy/.*" },
  "httpForwardTemplate": {
    "templateType": "VELOCITY",
    "template": "{ \"method\": \"$!request.method\", \"path\": \"$!request.path.substring(7)\", \"headers\": { \"Host\": [ \"inventory.svc:8080\" ] } }",
    "responseOverride": { "headers": { "X-Rewritten": ["true"] } }
  }
}
```

转发模板也可以带有 `responseOverride` 和 `responseModifier`，按上述方式应用于回答，还可以带有 `delay`。`JAVASCRIPT` 模板需要 JavaScript 引擎，而本服务器没有：这样的期望回答 `500`。

## 延迟被转发的回答

每个转发动作都接受 `delay`，可以是固定值，也可以从分布中抽取，和[响应](response-actions.md)的一样，用来给真实服务增加延迟：

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
    },
    "delay": { "timeUnit": "MILLISECONDS", "distribution": { "type": "LOG_NORMAL", "median": 200, "p99": 800 } }
  }
}
```

## 服务失败时用后备回答

`httpForwardWithFallback` 像 `httpForward` 那样转发，并在服务返回 `fallbackOnStatusCodes` 中的某个状态码（默认：`500` 到 `599`）时，或者在 `fallbackOnTimeout`（默认 `true`）下服务无法连接或未及时作答时，用 `fallbackResponse` 作答。用它可以在服务时常宕机的情况下继续工作，或测试被测代码对缓存回答的处理。（重置会移除上面创建的转发，否则它们会先匹配。）

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpForwardWithFallback": {
    "httpForward": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" },
    "fallbackResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3, \"cached\": true}" },
    "fallbackOnStatusCodes": [502, 503, 504],
    "fallbackOnTimeout": true
  }
}'
```

从这里无法连接 `inventory.svc`，所以由后备回答：

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku": "42", "inStock": 3, "cached": true}
```

## 让代码来决定

转发也可以由你测试中的函数（闭包回调）或服务器加载的回调插件来决定：[回调](callbacks.md)。要向被转发的流量注入故障，见[混沌测试](chaos-testing.md)；要同时把请求的副本发送给其他服务，见[前置与后置动作](before-and-after-actions.md)。

## 参考

| 动作 | 字段 |
| --- | --- |
| `httpForward` | `host`、`port`、`scheme`（`HTTP`、`HTTPS`）、`delay` |
| `httpOverrideForwardedRequest` | 带 `socketAddress` 的 `requestOverride`（或 `httpRequest`）、`requestModifier`、`responseOverride`（或 `httpResponse`）、`responseModifier`、`responseTemplate`、`delay` |
| `httpForwardTemplate` | `templateType`（`VELOCITY`、`MUSTACHE`）、`template`、`responseOverride`、`responseModifier`、`delay` |
| `httpForwardWithFallback` | `httpForward`、`fallbackResponse`、`fallbackOnStatusCodes`、`fallbackOnTimeout`、`delay` |

修改器：

| 字段 | 内容 |
| --- | --- |
| `path` | `regex` 和 `substitution`（`$1` 表示第一个分组）；仅限请求 |
| `headers`、`cookies`、`queryStringParameters` | `add`（名称到值）、`replace`（名称到值）、`remove`（名称列表）；查询参数仅限请求 |
