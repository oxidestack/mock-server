# 隔离单个服务

<!-- languages:begin -->
[English](../../../guide/isolating-single-service.md) · [Русский](../../ru/guide/isolating-single-service.md) · **中文** · [Español](../../es/guide/isolating-single-service.md)
<!-- languages:end -->
<!-- translation of docs/guide/isolating-single-service.md: 5c8e034a191e -->

有时你想在自己的机器上、在调试器中运行一个服务，而它所调用的一切以及调用它的一切都留在共享环境里。mock-server 可以放在这个环境前面，按请求进行路由：发往你的服务的请求去你机器上的副本，其他所有请求继续送往该环境。本页先搭建这种配置，然后介绍运行模式，它决定没有任何规则匹配的请求会怎样。

## 环境设置

示例是一个单页网店。浏览器从一个 Web 服务器加载页面及其脚本，并通过它们调用两个服务：`/api/inventory/` 下的库存服务和 `/api/orders/` 下的订单服务。这三者都运行在 `shop-qa.example.com` 背后的共享测试环境中。你想调试库存服务：在你的机器上以端口 `8080` 运行它，其余的保持原样。

```mermaid
flowchart LR
    accTitle: mock-server 把一个服务路由到本地副本，其余路由到测试环境
    B[浏览器] --> M[localhost:1080 上的 mock-server]
    M -->|/api/inventory/...| L[你的调试器中的库存服务，localhost:8080]
    M -->|其余全部| Q[shop-qa.example.com:443]
    Q --> W[Web 服务器：页面和脚本]
    Q --> O[订单服务]
```

让浏览器指向 `http://localhost:1080` 而不是该环境，并给服务器两条转发规则。

## 把一个服务路由到你的机器

**转发动作**把匹配的请求送往另一个主机和端口，并把应答传回。两个期望（expectation）构成这些路由：一个通过 HTTP 把 `/api/inventory/` 转发到你的机器，另一个优先级较低，通过 HTTPS 把其余所有请求转发到该环境。优先级高的先被尝试，因此你的服务得到属于它的请求，兜底规则得到其余的请求。

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.matchers.TimeToLive;
import org.mockserver.matchers.Times;
import org.mockserver.model.HttpForward;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

// the inventory service: to the copy in your debugger
mockServer
    .when(request().withPath("/api/inventory/.*"), Times.unlimited(), TimeToLive.unlimited(), 10)
    .forward(forward().withHost("127.0.0.1").withPort(8080).withScheme(HttpForward.Scheme.HTTP));

// everything else: to the test environment
mockServer
    .when(request().withPath("/.*"))
    .forward(forward().withHost("shop-qa.example.com").withPort(443).withScheme(HttpForward.Scheme.HTTPS));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// the inventory service: to the copy in your debugger
await mockServer.mockAnyResponse({
  httpRequest: { path: '/api/inventory/.*' },
  httpForward: { host: '127.0.0.1', port: 8080, scheme: 'HTTP' },
  priority: 10,
});

// everything else: to the test environment
await mockServer.mockAnyResponse({
  httpRequest: { path: '/.*' },
  httpForward: { host: 'shop-qa.example.com', port: 443, scheme: 'HTTPS' },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward

mock_server = MockServerClient("localhost", 1080)

# the inventory service: to the copy in your debugger
mock_server.when(HttpRequest(path="/api/inventory/.*"), priority=10).forward(
    HttpForward(host="127.0.0.1", port=8080, scheme="HTTP")
)

# everything else: to the test environment
mock_server.when(HttpRequest(path="/.*")).forward(
    HttpForward(host="shop-qa.example.com", port=443, scheme="HTTPS")
)
```

**REST API**

```bash status=201
# the inventory service: to the copy in your debugger
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/api/inventory/.*" },
  "httpForward": { "host": "127.0.0.1", "port": 8080, "scheme": "HTTP" },
  "priority": 10
}'

# everything else: to the test environment
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/.*" },
  "httpForward": { "host": "shop-qa.example.com", "port": 443, "scheme": "HTTPS" }
}'
```

<!-- /tabs -->

两者在服务器运行期间都可以应答任意多次。每个请求在途中都会被记录，因此仪表盘（`/mockserver/dashboard`）显示浏览器向哪个服务发送了什么，测试也可以验证它（[验证被代理的请求](../../../guide/proxy-verification.md)）。控制面保持在 `/mockserver/`，绝不会被转发。

在创建规则之前，请像[快速开始](../../../guide/getting-started.md)中那样用镜像或二进制文件启动服务器：没有可以从 Node.js 脚本启动它的启动器。要路由更多服务，为每个路径前缀添加一条规则；要更换被调试的服务，清除它的规则（[清除与重置](clearing-and-resetting.md)）并添加另一条。

### 配置中的路由

同样的路由可以在启动时固定下来，不需要期望，即 [proxyPass 映射](configuration.md)：每条把一个路径前缀转发到一个目标 URL，第一个匹配的前缀生效，并且期望会先被尝试，因此测试仍然可以模拟单个调用。

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_PROXY_PASS='[{"pathPrefix": "/api/inventory/", "targetUri": "http://host.docker.internal:8080/api/inventory/"}, {"pathPrefix": "/", "targetUri": "https://shop-qa.example.com/"}]' \
  quay.io/oxidestack/mock-server:9.2.1
```

## 模拟部分调用，其余直接放行

每条路由一个转发期望，能准确说明每个请求去往何处。当大多数请求应当直接到达真实服务时，只为你想改变的调用编写期望，让服务器代理每个没有期望匹配的请求。它是否这样做，取决于**运行模式**：

| 模式 | 期望匹配的请求 | 没有任何匹配的请求 | 适用于 |
| --- | --- | --- | --- |
| `SIMULATE` | 得到期望的动作 | `404 Not Found` | 仅针对期望的测试 |
| `SPY` | 得到期望的动作 | 被代理到它所指明的主机并记录 | 模拟少数几个调用，其余放行 |
| `CAPTURE` | 得到期望的动作 | 被代理到它所指明的主机并记录 | 记录全部流量，通常不带期望，以便日后重放 |

`SPY` 和 `CAPTURE` 的行为相同；名称说明的是你打算做什么。三者都设置同一个属性 `attemptToProxyIfNoMatchingExpectation`，它默认开启，所以新服务器处于 `SPY` 模式。当请求指明另一个主机时，它作为代理请求（通过客户端的代理设置、`CONNECT` 隧道或 SOCKS）到达服务器；发给服务器自身的请求无处可去，在任何模式下都得到 `404`。端口转发（`proxyRemoteHost`）和 proxyPass 映射在任何模式下都会转发，包括 `SIMULATE`。

可以随时更改模式，无需重启：

<!-- tabs -->

**Java**

```java
import org.mockserver.mock.MockMode;

mockServer.setMode(MockMode.SIMULATE);
```

**JavaScript**

```javascript
await mockServer.setMode('SIMULATE');
```

**Python**

```python
from mockserver import MockMode

mock_server.set_mode(MockMode.SIMULATE)
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/mode?mode=SIMULATE"
```

<!-- /tabs -->

服务器以它现在所处的模式作答；未知的模式得到 `400`。可随时查询当前模式：

```bash
curl -s http://localhost:1080/mockserver/mode
```

```json
{"mode":"SIMULATE","proxyUnmatchedRequests":false}
```

`proxyUnmatchedRequests` 表示未匹配的请求是否被代理：在 `SPY` 和 `CAPTURE` 中为 `true`。只要该属性仍与之一致，`GET` 就报告最后设置的模式；`PUT /mockserver/configuration` 也可以改变该属性。`CAPTURE` 记录的内容会以期望的形式返回，可直接重放（[记录与重放](../../../guide/record-and-replay.md)）。
