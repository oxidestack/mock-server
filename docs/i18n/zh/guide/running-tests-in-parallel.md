# 并行运行测试

<!-- languages:begin -->
[English](../../../guide/running-tests-in-parallel.md) · [Русский](../../ru/guide/running-tests-in-parallel.md) · **中文** · [Español](../../es/guide/running-tests-in-parallel.md)
<!-- languages:end -->
<!-- translation of docs/guide/running-tests-in-parallel.md: 28362830e23f -->

同时针对同一个服务器运行的测试会互相看见对方：一个测试的期望（expectation）可能回答另一个测试的请求，一个测试的请求会计入另一个测试的验证，
一个测试里的重置会抹掉其他测试的准备工作。本页介绍让并行测试彼此隔离的三种方式，从最简单的到最省资源的。

本页的示例让一家商店的两个测试同时针对同一个库存模拟运行。测试 A 需要商品 42 有库存；测试 B 需要它售罄。

```mermaid
flowchart TD
    accTitle: 两个并行测试通过命名空间共享一个服务器
    accDescr: 每个测试的请求都带有自己的命名空间请求头，因此对同一路径，各自只看到属于自己的期望。
    A["测试 A 发送带命名空间 test-a 的 GET /inventory/42"] --> M[mock-server]
    B["测试 B 发送带命名空间 test-b 的 GET /inventory/42"] --> M
    M --> EA["test-a 的期望回答 inStock 3"]
    M --> EB["test-b 的期望回答 inStock 0"]
```

## 给每个测试一个独立的服务器

每个测试或每个测试工作进程一个服务器，就能把一切隔开：期望、记录的请求、时钟、存储。测试不需要任何改动，测试也可以随时重置自己的服务器。
一个服务器就是一个没有运行时需要启动的单一二进制文件（[启动时间](../../../guide/startup-time.md)），所以这是首选的默认做法：

- 配合 [Testcontainers](../../../guide/testcontainers.md)，每个测试类一个容器，端口由 Docker 选定；
- 配合二进制文件或镜像，测试运行器的每个工作进程一个（Gradle 和 Maven 的 fork、`pytest-xdist` 工作进程、Jest 工作进程），各自使用自己的端口，并把端口传给该工作进程的测试。

本页其余部分适用于测试必须共享一个服务器的情形：被测代码以一个固定地址部署，或者服务器为整个团队运行（[集中式部署](centralised-deployment.md)）。

## 通过命名空间共享服务器

**命名空间**（namespace）是期望上的一个标签。带命名空间的期望只回答 `X-MockServer-Namespace` 请求头恰好携带该标签的请求；不带命名空间的期望回答所有请求。
每个测试选择自己的标签，把它放在自己的期望上，并让被测代码发送它。

测试 A 在自己的命名空间 `test-a` 下设置商品 42 有库存：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.upsert(
    Expectation.when(request().withMethod("GET").withPath("/inventory/42"))
        .withNamespace("test-a")
        .thenRespond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"))
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  namespace: 'test-a',
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
});
```

**Python**

```python
from mockserver import MockServerClient, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        namespace="test-a",
        http_request=HttpRequest(method="GET", path="/inventory/42"),
        http_response=HttpResponse(body='{"sku": "42", "inStock": 3}'),
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "namespace": "test-a",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

测试 B 对同一路径做同样的事，在 `test-b` 下，没有库存：

```json expectation
{
  "namespace": "test-b",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 0}" }
}
```

现在每个测试的请求都得到自己的响应，而不带该请求头的请求两者都得不到：

```bash status=200,200,404
curl -s -i -H 'X-MockServer-Namespace: test-a' http://localhost:1080/inventory/42
curl -s -i -H 'X-MockServer-Namespace: test-b' http://localhost:1080/inventory/42
curl -s -i http://localhost:1080/inventory/42
```

被测代码必须转发这个请求头：在测试中把它设置到代码所用的客户端上，或者让代码把从测试收到的请求头传下去。该请求头的名称是配置属性 `matchNamespaceHeader`
（[配置](configuration.md)），因此你自己已有的请求头，比如租户 ID 或追踪 ID，也可以充当标签。

### 在命名空间内验证和清理

记录的请求不按命名空间划分：验证会统计所有测试的请求。把命名空间请求头放进验证的匹配器，它就只统计该测试的请求：

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": { "X-MockServer-Namespace": ["test-a"] }
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

测试结束时，它只移除自己的期望，不碰别人的。切勿在测试之间重置共享服务器：重置会移除所有测试的期望。

<!-- tabs -->

**Java**

```java
mockServer.clearByNamespace("test-a");
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?namespace=test-a"
```

<!-- /tabs -->

JavaScript 和 Python 客户端没有对应的调用；发送上面的请求即可。按命名空间清除只移除该命名空间的期望，即使带 `type=ALL` 也一样：记录的请求不属于命名空间，所以会保留。
命名空间也可以用清除请求的 `X-MockServer-Namespace` 请求头来传递，而不用查询参数；`PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` 接受同样的过滤条件，用来列出某个测试的期望。

测试 B 不受影响，而测试 A 的请求什么也找不到：

```bash status=200,404
curl -s -i -H 'X-MockServer-Namespace: test-b' http://localhost:1080/inventory/42
curl -s -i -H 'X-MockServer-Namespace: test-a' http://localhost:1080/inventory/42
```

## 通过每个请求中的某个值共享服务器

没有命名空间时，同样的隔离可以来自任何对测试唯一、并出现在被测代码发出的每个请求中的值：会话 cookie、关联 ID 请求头、路径中的客户 ID。
每个测试生成该值，例如一个 UUID，并在其期望和验证的每个请求匹配器中写明它。针对会话 `5f0c…` 的期望就不会匹配其他会话的请求：

```json expectation
{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "cookies": { "sessionId": "5f0c2a8e-1b7d-4c39-9e2a-0d6b1f3c7a42" }
  },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}
```

```bash
curl -s -b 'sessionId=5f0c2a8e-1b7d-4c39-9e2a-0d6b1f3c7a42' http://localhost:1080/inventory/42
```

通过期望 id 清理，或者通过带该值的请求匹配器清理（[清除与重置](clearing-and-resetting.md)）。

## 同一服务器上的并行测试仍然共享什么

命名空间和唯一值只隔离了期望。其余一切每个服务器只有一份，其上的并行测试必须不去碰它，或者就此达成一致：

- **记录的请求。** 所有人共用一份事件日志：不带测试自己的值或请求头的验证会统计其他测试的请求，而[调试](debugging.md)视图会把所有人的流量和失败的匹配混在一起显示。
  日志最多保留 `maxLogEntries` 条；在大量并行流量下，最旧的先被丢弃，带上限的验证（`never`、`atMost`、`exactly`）随后会失败，因为无法证明
  （[验证请求](../../../guide/verification.md)）。对长时间、繁忙的运行，请调高这个上限。
- **不带过滤条件的重置和清除**，它们会移除所有测试的期望和请求。
- **时钟**（[时钟控制](clock-control.md)）、**场景**（[有状态场景](../../../guide/stateful-scenarios.md)）、[CRUD 资源](crud-data-store.md)以及[文件存储](../../../guide/file-storage.md)。
- **宽泛的匹配器。** 没有命名空间的期望，或者只匹配 `path("/api")` 的期望，会回答所有测试的请求。请给每个测试的期望尽可能窄的匹配器。

只是偶尔失败的验证，通常出于三个原因之一：被测代码在后台发送请求，测试验证得太早（给验证设置 `timeout`，见[验证请求](../../../guide/verification.md)）；
其他测试的请求或重置介入了；或者日志丢弃了条目。服务器在处理请求时就记录它，所以你的测试已经拿到响应的请求，一定可以用来验证。
