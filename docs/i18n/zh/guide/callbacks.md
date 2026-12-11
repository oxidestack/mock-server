# 回调

<!-- languages:begin -->
[English](../../../guide/callbacks.md) · [Русский](../../ru/guide/callbacks.md) · **中文** · [Español](../../es/guide/callbacks.md)
<!-- languages:end -->
<!-- translation of docs/guide/callbacks.md: 75e3b9cf7049 -->

回调（callback）把匹配的请求交给代码，由代码决定响应：可以是测试中的一个函数，也可以是服务器加载的回调插件中的一个类。当固定响应、
[模板](../../../guide/response-templates.md)或[场景](../../../guide/stateful-scenarios.md)都无法表达响应时使用它，例如响应需要依赖测试自己保存的状态。

示例模拟 [快速入门](../../../guide/getting-started.md) 中的库存服务：`POST /inventory/42/reserve` 从库存中取走一件 42 号商品，库存数量由测试保存。

## 由测试中的函数响应

Java、JavaScript 和 Python 客户端可以把一个函数注册为动作。客户端向服务器打开一个 WebSocket，服务器通过它发送每个匹配的请求，并等待函数的响应：

```mermaid
sequenceDiagram
    accTitle: 闭包回调通过测试的 WebSocket 响应
    participant T as 你的测试（客户端）
    participant M as mock-server
    participant C as 被测代码
    T->>M: 打开回调 WebSocket
    T->>M: PUT /mockserver/expectation（动作：此 WebSocket）
    C->>M: POST /inventory/42/reserve
    M->>T: 通过 WebSocket 发送请求
    T-->>M: 201，来自你的函数
    M-->>C: 201 Created
```

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import java.util.concurrent.atomic.AtomicInteger;
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);
AtomicInteger stock = new AtomicInteger(3);

mockServer
    .when(request().withMethod("POST").withPath("/inventory/42/reserve"))
    .respond(httpRequest ->
        stock.get() > 0
            ? response().withStatusCode(201).withBody("{\"inStock\": " + stock.decrementAndGet() + "}")
            : response().withStatusCode(409).withBody("{\"error\": \"sold out\"}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);
let stock = 3;

await mockServer.mockWithCallback(
  { method: 'POST', path: '/inventory/42/reserve' },
  (request) =>
    stock > 0
      ? { statusCode: 201, body: JSON.stringify({ inStock: --stock }) }
      : { statusCode: 409, body: '{"error": "sold out"}' }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)
stock = {"count": 3}

def reserve(request: HttpRequest) -> HttpResponse:
    if stock["count"] > 0:
        stock["count"] -= 1
        return HttpResponse(status_code=201, body=f'{{"inStock": {stock["count"]}}}')
    return HttpResponse(status_code=409, body='{"error": "sold out"}')

mock_server.when(
    HttpRequest(method="POST", path="/inventory/42/reserve")
).respond(reserve)
```

<!-- /tabs -->

函数以客户端的请求模型接收请求并返回响应；它还可以创建新的期望，因为它运行在你的测试中，客户端就在手边。回调的生命周期与客户端的
WebSocket 相同：测试进程结束后，期望就无人可问了。客户端保存的动作是一个指明其 WebSocket 的 `httpResponseObjectCallback`；仅靠 REST API 无法创建这样的动作。

服务器最多保留 `maxWebSocketExpectations` 个回调 WebSocket（默认 `1500`）；超出后最旧的会被替换（[配置](configuration.md)）。在 Java
客户端中，每个回调期望都有自己的 WebSocket 客户端，线程很少；如果单个回调负载很重，请在测试的 JVM 中调高
`webSocketClientEventLoopThreadCount`（`ConfigurationProperties.webSocketClientEventLoopThreadCount(n)`）。这是客户端的设置，服务器会忽略它。

## 修改转发的请求

函数也可以决定如何转发：它接收请求并返回要发送的请求；可选的第二个函数接收已发送的请求和返回的响应，并返回要给出的响应。

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/.*"))
    .forward(
        httpRequest -> request()
            .withPath(httpRequest.getPath().getValue().replace("/inventory/", "/v2/stock/"))
            .withHeader("Host", "inventory.svc:8080"),
        (httpRequest, httpResponse) -> httpResponse.withHeader("X-Served-By", "inventory-v2")
    );
```

**JavaScript**

```javascript
await mockServer.mockWithForwardCallback(
  { path: '/inventory/.*' },
  (request) => ({
    ...request,
    path: request.path.replace('/inventory/', '/v2/stock/'),
    headers: { ...request.headers, Host: ['inventory.svc:8080'] },
  })
);
```

**Python**

```python
def to_v2(request: HttpRequest) -> HttpRequest:
    return HttpRequest(
        method=request.method,
        path=request.path.replace("/inventory/", "/v2/stock/"),
        headers={"Host": ["inventory.svc:8080"]},
    )

def mark(request: HttpRequest, response: HttpResponse) -> HttpResponse:
    return HttpResponse(
        status_code=response.status_code,
        headers={"X-Served-By": ["inventory-v2"]},
        body=response.body,
    )

mock_server.when(HttpRequest(path="/inventory/.*")).forward(to_v2, mark)
```

<!-- /tabs -->

JavaScript 客户端只接受请求函数。对于不需要代码的修改，[覆盖或修饰器](../../../guide/forward-actions.md)更简单，也不需要保持连接打开。

## 由回调插件响应

类回调指定一个类，由服务器运行它。本服务器不运行 Java：这些类来自**回调插件**，即用 `mock-server-callback-sdk` 构建的原生或 WASM
模块，它们按名称导出类，因此期望的 JSON 指定类的方式与指定 Java 类相同：

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
  "httpResponseClassCallback": { "callbackClass": "com.example.inventory.ReserveCallback" }
}'
```

启动服务器时，把插件列在 `mockserver.callbackPlugins`（`MOCKSERVER_CALLBACK_PLUGINS`）中，文件或目录用 `:` 分隔。镜像已经读取 `/libs` 和
`/extensions`，因此挂载到那里的插件会被加载（静态镜像加载 WASM 插件，不加载原生插件）：

```bash nocheck
mock-server run -p 1080 -Dmockserver.callbackPlugins=inventory-callbacks.wasm
```

插件在启动时加载，每个都会在 stderr 上报告；加载失败的插件会被报告并跳过。没有任何插件导出的类名无法找到，期望所匹配的请求会得到 `404`，
如下例，其中没有加载任何插件：

```bash status=404
curl -i -X POST http://localhost:1080/inventory/42/reserve
```

| 动作 | 类实现 | 接收 | 返回 |
| --- | --- | --- | --- |
| `httpResponseClassCallback` | `ExpectationResponseCallback` | 请求 | 响应 |
| `httpForwardClassCallback` | `ExpectationForwardCallback` | 请求 | 要转发的请求 |
| `httpForwardClassCallback` | `ExpectationForwardAndResponseCallback` | 请求；然后是已发送的请求和响应 | 要转发的请求；然后是要给出的响应 |

在 Java 中，`.respond(callback("..."))` 和 `.forward(callback("..."))`（`HttpClassCallback.callback`）可创建它们；任何客户端都可以发送该
JSON。[回调插件](../../../callback-plugins.md)说明了如何编写和构建插件，以及回调的错误如何记入日志；用于 JVM 内测试的 Java 启动器以相同方式传入其插件
（[Java 启动器](../../../java-launcher.md)）。

## 参考

| 动作 | 创建方式 | 由谁响应 |
| --- | --- | --- |
| `httpResponseObjectCallback` | 客户端的函数回调（`respond(fn)`、`mockWithCallback`） | 你的函数，通过客户端的 WebSocket |
| `httpForwardObjectCallback` | 客户端的转发回调（`forward(fn)`、`mockWithForwardCallback`） | 你的函数，通过客户端的 WebSocket |
| `httpResponseClassCallback` | `{ "callbackClass": "..." }` | 回调插件的类 |
| `httpForwardClassCallback` | `{ "callbackClass": "..." }` | 回调插件的类 |

每个回调动作都接受 `delay`，可以是固定值，也可以是[按分布抽取](../../../guide/response-actions.md)。
