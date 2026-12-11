# 清除与重置

<!-- languages:begin -->
[English](../../../guide/clearing-and-resetting.md) · [Русский](../../ru/guide/clearing-and-resetting.md) · **中文** · [Español](../../es/guide/clearing-and-resetting.md)
<!-- languages:end -->
<!-- translation of docs/guide/clearing-and-resetting.md: 4304b4a11bb1 -->

期望和已记录的请求会一直留在服务器上，直到你把它们删除。测试之间通常需要一台干净的服务器，这就是**重置**（reset）。有时你想做的更少：只删除某个测试的期望而保留共享的期望，
忘掉准备阶段发出的请求，使它们不计入验证，或者在不打扰任何人的情况下整理一台长期运行的服务器。这就是**清除**（clear），它可以按删除的内容、按作用的期望或请求进一步收窄。

```mermaid
flowchart TD
    accTitle: 在重置与清除之间选择
    accDescr: 重置清空整台服务器；清除删除期望、已记录的请求或两者，可以是全部，也可以只是过滤器选中的部分。
    S[该删除什么？] --> R{为下一个测试删除一切？}
    R -->|是| RESET[PUT /mockserver/reset]
    R -->|否| T{期望、已记录的请求，还是两者？}
    T -->|期望| E["clear?type=expectations"]
    T -->|已记录的请求| L["clear?type=log"]
    T -->|两者| A["clear?type=all"]
    E --> F[可用请求匹配器、id、命名空间、元数据或“从未被使用”来收窄]
    L --> F
    A --> F
```

本页的示例基于一个目录服务的测试套件，它模拟两个服务：库存服务（其期望归名为 `team-catalogue` 的团队所有）和价格服务。先把它们建起来：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "stock-42",
    "httpRequest": { "method": "GET", "path": "/inventory/42" },
    "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
    "metadata": { "owner": "team-catalogue", "tags": ["smoke"] }
  },
  {
    "id": "stock-7",
    "httpRequest": { "method": "GET", "path": "/inventory/7" },
    "httpResponse": { "body": "{\"sku\": \"7\", \"inStock\": 0}" },
    "metadata": { "owner": "team-catalogue" }
  },
  {
    "id": "price-42",
    "httpRequest": { "method": "GET", "path": "/prices/42" },
    "httpResponse": { "body": "{\"sku\": \"42\", \"price\": \"9.90\"}" }
  }
]'
```

然后像被测代码那样，对每个服务各发一个请求：

```bash
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/7
curl -s http://localhost:1080/prices/42
```

## 测试之间重置

重置会清空服务器：每个期望、每条已记录的请求和日志条目，以及测试能够设置的其他一切（完整列表见[重置会删除什么](#重置会删除什么)）。在每个测试之前执行它，
这样一个测试所设置或所发送的内容就不会改变另一个测试的结果。

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.reset();
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.reset();
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.reset()
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '[{"id": "stock-42", "httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}, "metadata": {"owner": "team-catalogue", "tags": ["smoke"]}}, {"id": "stock-7", "httpRequest": {"method": "GET", "path": "/inventory/7"}, "httpResponse": {"body": "{\"sku\": \"7\", \"inStock\": 0}"}, "metadata": {"owner": "team-catalogue"}}, {"id": "price-42", "httpRequest": {"method": "GET", "path": "/prices/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"price\": \"9.90\"}"}}]'
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/7
curl -s http://localhost:1080/prices/42
-->

重置返回 `200`，不接受请求体；请求体会被忽略。在多个测试套件同时共用的服务器上，不要重置，而是清除你自己的期望（[并行运行测试](../../../guide/running-tests-in-parallel.md)）。
下面的示例都从上面目录服务的期望和请求重新开始。

## 忘掉请求，保留期望

`type=log` 清除服务器记录的内容，期望保持原样。先对被测代码做预热的测试，可以忘掉预热时的请求，使其验证中只计入测试本身的请求：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.model.ClearType;

mockServer.clear(request(), ClearType.LOG);
```

**JavaScript**

```javascript
await mockServer.clear({}, 'LOG');
```

**Python**

```python
mock_server.clear(None, "log")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=log"
```

<!-- /tabs -->

这些期望仍然可以应答，但已经没有任何记录：

```bash status=200,202
curl -s -i http://localhost:1080/inventory/42
curl -s -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

验证恰好看到清除之后发出的那一个请求。被清除的条目会同时从所有检索、验证和仪表盘视图中消失。只要 `logLevel` 为 `INFO` 或更详细，它们仍在日志中占着位置，
计入 `maxLogEntries` 和 `maxEventLogSizeInBytes`，直到更新的条目把它们当作最旧的挤出去；在 `WARN` 及以上级别，它们会被立即删除。
[重置](#测试之间重置)会一次性删除全部内容，所以长期运行的服务器要归还已记录请求占用的内存，靠的就是重置。

## 删除部分期望

给出一个请求匹配器，清除就作用于与之匹配的内容。使用 `type=expectations` 时，它删除其请求匹配器与你所给匹配器相匹配的期望，并保留已记录的请求。商品 7 不再需要了：

<!-- tabs -->

**Java**

```java
mockServer.clear(
    request().withPath("/inventory/7"),
    ClearType.EXPECTATIONS
);
```

**JavaScript**

```javascript
await mockServer.clear({ path: '/inventory/7' }, 'EXPECTATIONS');
```

**Python**

```python
from mockserver import HttpRequest

mock_server.clear(HttpRequest(path="/inventory/7"), "expectations")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{ "path": "/inventory/7" }'
```

<!-- /tabs -->

```bash status=404
curl -s -i http://localhost:1080/inventory/7
```

匹配器配合 `type=log` 只清除与之匹配的已记录请求；配合 `type=all`，或不带 `type`，则两者都清除。空匹配器（`{}`，Java 中为 `request()`）不收窄任何东西：
它清除该类型的全部内容，包括 DNS、二进制和取反的期望。

匹配器也可以是一个 OpenAPI 操作（`specUrlOrPayload` 和 `operationId`），这会清除该操作的期望和已记录的请求；客户端在这里只接受 HTTP 请求匹配器，因此请用 REST API 发送。

## 按 id 删除一个期望

id 选中一个期望，并且除非 `type` 另有说明，也选中它已记录的请求。价格服务的模拟连同发给它的请求一起删除：

<!-- tabs -->

**Java**

```java
mockServer.clear("price-42");
```

**JavaScript**

```javascript
await mockServer.clearById('price-42', 'ALL');
```

**Python**

```python
mock_server.clear_by_id("price-42")
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "id": "price-42" }'
```

<!-- /tabs -->

没有任何期望拥有的 id 会返回 `400`，内容为 `No expectation found with id …`：

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "id": "price-43" }'
```

## 按命名空间清除（多租户）

期望可以带有**命名空间**（namespace），使它只应答共用该服务器的某个测试或某个团队的请求（[并行运行测试](../../../guide/running-tests-in-parallel.md)）。清除时的 `namespace=` 只删除该命名空间的期望，其他一概不动：

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"namespace": "team-checkout", "httpRequest": {"path": "/cart/17"}, "httpResponse": {"body": "{}"}}'
-->

<!-- tabs -->

**Java**

```java
mockServer.clearByNamespace("team-checkout");
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?namespace=team-checkout"
```

<!-- /tabs -->

已记录的请求没有命名空间，所以即使使用 `type=all` 也会保留。命名空间也可以通过清除请求的 `X-MockServer-Namespace` 请求头传入（该请求头的名称由
[`matchNamespaceHeader`](configuration.md) 指定）；两者同时存在时，以查询参数为准。JavaScript 和 Python 客户端没有对应的调用：请发送上面的请求。空的 `namespace=` 返回 `400`，且不清除任何内容。

## 按元数据或未使用的期望清除

另有两个过滤器，按你对期望的了解而不是按它们所匹配的请求来选择期望。它们只删除期望，保留已记录的请求，即使使用 `type=all` 也是如此；配合 `type=log` 则返回 `400`。

### 按元数据清除

元数据是期望可以携带的 JSON 对象（[创建期望](../../../guide/creating-expectations.md)）。下面清除 `team-catalogue` 拥有的每个期望：

<!-- tabs -->

**Java**

```java
mockServer.clearByMetadata("owner", "team-catalogue");
```

**JavaScript**

```javascript
await mockServer.clearByMetadata('owner', 'team-catalogue');
```

**Python**

```python
mock_server.clear_by_metadata("owner", "team-catalogue")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations&metadataKey=owner&metadataValue=team-catalogue"
```

<!-- /tabs -->

针对元数据的 JSONPath 可以按其中的任何内容选择，比如标签。让 `curl -G --data-urlencode` 来编码它：

```bash
curl -i -X PUT -G http://localhost:1080/mockserver/clear \
  --data-urlencode "type=expectations" \
  --data-urlencode "metadataJsonPath=\$.tags[?(@ == 'smoke')]"
```

### 清除从未使用的期望

`unmatched=true` 选中自创建或上次修改以来没有匹配过任何请求的期望：即测试套件设置了却不再需要的模拟。Java 和 JavaScript 中是 `clearUnmatchedExpectations()`，
Python 中是 `clear_unmatched_expectations()`：

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations&unmatched=true"
```

### 过滤器

| 参数 | 选中的期望，其 |
| --- | --- |
| `metadataKey` | 元数据含有该键，值任意（客户端中为 `clearByMetadataKey`） |
| `metadataValue` | `metadataKey` 下的值等于它，按文本或 JSON 比较：`42` 匹配数字 42 和文本 `"42"`，`%22team-a%22` 匹配文本 `team-a` |
| `metadataJsonPath` | 元数据对该 JSONPath 有结果 |
| `unmatched` | `true`：从未匹配过请求 |

- **组合使用**：它们彼此之间、与 `namespace`、或与请求体中的请求匹配器或 id 组合时，期望只有同时满足全部条件才会被删除。
- **对值编码。** `%` 写作 `%25`，`+` 写作 `%2B`（裸 `+` 表示空格），`&` 写作 `%26`，`#` 写作 `%23`（HTTP 客户端会丢弃裸 `#` 及其后的所有内容）；
  `curl -G --data-urlencode` 会替你完成。
- **防护。** 空值（脚本变量未设置导致的 `metadataKey=`）、单独的 `unmatched=false`、重复给出的参数、名称以 `metadata` 或 `unmatched` 开头却不是上述任何一个的参数（`metadata_key`），
  以及无法解码的查询字符串（`metadataValue=100%`），都会返回 `400`，且不清除任何内容。名称不区分大小写。

> [!WARNING]
> 任何其他未知参数都会被忽略。拼错的过滤器 `metaKey=owner` 会让这次清除不带过滤，从而删除该类型的所有期望。

值按原样使用：以 `!` 或 `?` 开头的值不是取反或可选的匹配器。

## 重置会删除什么

重置，即 `PUT /mockserver/reset`，会删除：

- 每个期望、[有状态场景](../../../guide/stateful-scenarios.md)的场景状态和计时器，以及让你能够[按 id 验证](../../../guide/verification.md)已删除期望的、被记住的匹配器；
- 每条已记录的请求、响应和日志条目；
- [CRUD 资源](../../../guide/crud-data-store.md)和[文件存储](../../../guide/file-storage.md)；
- 控制面为其他协议和工具所做的设置：被模拟的身份提供方（[OIDC](../../../guide/oidc-provider.md)、[SAML](../../../guide/saml.md)、[SCIM](../../../guide/scim.md)）、[WebAssembly 规则](../../../guide/wasm-rules.md)、
  [混沌](chaos-testing.md)实验和[负载注入](../../../guide/load-injection.md)运行、[断点](../../../guide/interactive-breakpoints.md)、[漂移](../../../guide/drift-detection.md)报告、限流计数器和指标。

它保留配置和[时钟](../../../guide/clock-control.md)：被冻结的时钟仍然保持冻结。启用[期望持久化](../../../guide/persisting-expectations.md)时，文件会被改写为不含这些内容。

清除只会动期望和已记录的请求，绝不会碰其他任何东西。

## 参考

### `PUT /mockserver/clear`

| 部分 | 含义 |
| --- | --- |
| `type` 查询参数 | `all`（默认）、`expectations` 或 `log`，大小写均可；其他值返回 `400` |
| 请求体 | 请求匹配器（HTTP、OpenAPI、DNS 或二进制），或 `{ "id": … }`；不提供则选中全部 |
| `namespace` 查询参数或请求头 | 仅该命名空间的期望 |
| `metadataKey`、`metadataValue`、`metadataJsonPath`、`unmatched` | 仅按上文所述选中的期望 |

响应为不带响应体的 `200`，或以文本给出原因的 `400`。

| | 期望 | 已记录的请求和日志 |
| --- | --- | --- |
| `clear?type=expectations` | 删除 | 保留 |
| `clear?type=log` | 保留 | 删除 |
| `clear?type=all`，或不带 `type` | 删除 | 删除 |
| 命名空间、元数据或 `unmatched` 过滤器 | 删除 | 保留 |
| `reset` | 删除 | 删除，连同[重置会删除什么](#重置会删除什么)中的一切 |

### 各客户端中的调用

| 目的 | Java | JavaScript | Python |
| --- | --- | --- | --- |
| 重置 | `reset()` | `reset()` | `reset()` |
| 按匹配器清除 | `clear(request)`、`clear(request, ClearType)` | `clear(matcher, type)` | `clear(request, clear_type)` |
| 按 id 清除 | `clear(id)`、`clear(id, ClearType)` | `clearById(id, type)` | `clear_by_id(id)` |
| 清除命名空间 | `clearByNamespace(namespace)` | REST API | REST API |
| 按元数据清除 | `clearByMetadata(key, value)`、`clearByMetadataKey(key)`、`clear(request, ExpectationFilter)` | `clearByMetadata`、`clearByMetadataKey`、`clearWithFilter` | `clear_by_metadata`、`clear_by_metadata_key`、`clear(…, expectation_filter=…)` |
| 清除未使用的 | `clearUnmatchedExpectations()` | `clearUnmatchedExpectations()` | `clear_unmatched_expectations()` |
