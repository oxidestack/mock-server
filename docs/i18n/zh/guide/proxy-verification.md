# 验证被代理的请求

<!-- languages:begin -->
[English](../../../guide/proxy-verification.md) · [Русский](../../ru/guide/proxy-verification.md) · **中文** · [Español](../../es/guide/proxy-verification.md)
<!-- languages:end -->
<!-- translation of docs/guide/proxy-verification.md: 19b751bf6023 -->

当 mock-server 代理你的代码发出的请求时，它会记录每次交互的两端：你的代码发送了什么，以及真实服务回答了什么。因此测试不只可以检查自己发出的调用：
还可以检查服务是否按预期回答，请求是否真的到达了服务而不是某个期望，以及调用的顺序是否正确。本页对[代理入门](proxy.md)中的订单服务进行验证，
它此时正在与真实的库存服务一起运行。

```mermaid
sequenceDiagram
    accTitle: 测试验证 mock-server 在代理期间记录的请求和响应
    participant T as 你的测试
    participant C as 订单服务
    participant M as mock-server
    participant I as 库存服务
    T->>C: 为商品 42 下单
    C->>M: GET /inventory/42
    M->>I: GET /inventory/42
    I-->>M: 200 OK
    M-->>C: 200 OK
    C->>M: POST /reservations
    M->>I: POST /reservations
    I-->>M: 201 Created
    M-->>C: 201 Created
    T->>M: PUT /mockserver/verify
    M-->>T: 202 Accepted，或 406 并说明差异
```

在示例中，订单服务检查了商品 42 的库存，然后预留了一件，即 `POST /reservations`，库存服务回答了 `200` 和 `201 Created`。

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-inventory", "httpRequest": {"method": "GET", "path": "/stand-in/inventory/42"}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-reservations", "httpRequest": {"method": "POST", "path": "/stand-in/reservations"}, "httpResponse": {"statusCode": 201, "reasonPhrase": "Created", "headers": {"Content-Type": ["application/json"]}, "body": "{\"reservation\": \"r-1001\", \"sku\": \"42\"}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-inventory", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-reservations", "httpRequest": {"path": "/reservations"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/reservations", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X POST http://localhost:1080/reservations -H 'Content-Type: application/json' -d '{"sku": "42", "quantity": 1}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"path": "/.*"}'
-->

## 验证你的代码发送的请求

被代理的请求与其他请求一样验证：一个请求 matcher，以及它应当到达的次数。订单服务应当恰好请求过一次商品 42：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    request().withMethod("GET").withPath("/inventory/42"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

`times` 接受 `atLeast`、`atMost` 或两者；`{ "atMost": 0 }` 用于检查某个请求从未到达。matcher 可以是期望能够匹配的任何内容，包括 OpenAPI 操作或期望的 id：
所有形式，以及验证服务器完全没有收到任何请求，见[验证](../../../guide/verification.md)。

## 检查请求是否到达了真实服务

当一部分请求被模拟、其余被代理时，一个匹配的请求可能由任一方回答。**disposition**（处置方式）只统计其中一种：`FORWARDED`，即服务器转发给某个服务的请求，
或 `MOCKED`，即由某个期望回答的请求。下面的检查确认库存检查请求发往了真实的库存服务：

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.Verification.verification;

import org.mockserver.verify.Disposition;

mockServer.verify(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1))
);
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

Node 和 Python 客户端没有 disposition；请发送 REST 请求。不带 disposition 时，每个匹配的请求都计入。disposition 适用于按请求 matcher 进行的验证；
按期望 id 的验证会忽略它，带响应 matcher 的验证，或统计 DNS 查询或二进制消息的验证，会被以 `400` 拒绝。验证失败时，摘要会说明有多少匹配的请求走了另一条路径：

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  1 recorded request matched but was forwarded, not mocked
```

## 验证服务的回答

加入响应 matcher `httpResponse` 后，验证统计的是录制的交互而不是请求：即响应匹配的交互，如果你同时给出了请求 matcher，则还要求请求也匹配。
下面的检查确认库存检查得到了 `200`，其正文具有订单服务所依赖的形状，即带有 `sku` 和非负整数 `inStock` 的 JSON 对象：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonSchemaBody.jsonSchema;

mockServer.verify(
    request().withMethod("GET").withPath("/inventory/42"),
    response()
        .withStatusCode(200)
        .withBodyMatching(jsonSchema(
            "{\"type\": \"object\", \"required\": [\"sku\", \"inStock\"],"
                + " \"properties\": {\"inStock\": {\"type\": \"integer\", \"minimum\": 0}}}"
        )),
    VerificationTimes.atLeast(1)
);
```

**JavaScript**

```javascript
await mockServer.verifyRequestAndResponse(
  { method: 'GET', path: '/inventory/42' },
  {
    statusCode: 200,
    body: {
      type: 'JSON_SCHEMA',
      jsonSchema: {
        type: 'object',
        required: ['sku', 'inStock'],
        properties: { inStock: { type: 'integer', minimum: 0 } },
      },
    },
  },
  1,
);
```

**Python**

```python
mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.at_least(1),
    response=HttpResponse(
        status_code=200,
        body={
            "type": "JSON_SCHEMA",
            "jsonSchema": {
                "type": "object",
                "required": ["sku", "inStock"],
                "properties": {"inStock": {"type": "integer", "minimum": 0}},
            },
        },
    ),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "type": "JSON_SCHEMA",
      "jsonSchema": {
        "type": "object",
        "required": ["sku", "inStock"],
        "properties": { "inStock": { "type": "integer", "minimum": 0 } }
      }
    }
  },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

省略请求 matcher，就可以不论响应针对的是哪个请求而检查响应。状态码范围可以构成对整个运行的检查，例如订单服务调用的任何服务都没有返回服务器错误：

<!-- tabs -->

**Java**

```java
mockServer.verify(
    response().withStatusCodeRange("5XX"),
    VerificationTimes.exactly(0)
);
```

**JavaScript**

```javascript
await mockServer.verifyResponse({ statusCodeRange: '5XX' }, 0, 0);
```

**Python**

```python
mock_server.verify(
    times=VerificationTimes.exactly(0),
    response=HttpResponse(status_code_range="5XX"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpResponse": { "statusCodeRange": "5XX" },
  "times": { "atMost": 0 }
}'
```

<!-- /tabs -->

只有带有真实回答的交互才计入：期望给出的响应，以及服务通过代理返回的响应。服务器对没有任何匹配的请求给出的 `404` 不在其中。响应验证失败时，
返回 `406` 并附上 `Response not found ...`（或 `Response found 2 times but should have been found at most once ...`），列出录制的响应，并以最接近的几个结尾：

```text
verification summary:
  expected at least once but matched 0 times among 1 recorded response
  closest non-matching responses (fewest differing fields first):
    1. POST /reservations returned 201 differs in: response status
```

### 响应 matcher 可以检查什么

| 字段 | 匹配方式 |
| --- | --- |
| `statusCode` | 精确匹配：`200` |
| `statusCodeRange` | 一个类别，`2XX` 或 `5xx`（不区分大小写），或一个比较：`>= 400`、`> 200`、`< 300`、`<= 204`、`== 201`；优先于 `statusCode` |
| `reasonPhrase` | 文本或正则表达式；开启 `matchExactCase` 时区分大小写 |
| `headers` | 与请求相同：列出的标头必须存在，其他标头可以存在；可有多个值，用 `!` 否定其中一个 |
| `cookies` | 与请求相同：列出的 cookie 必须存在，其他 cookie 可以存在；用 `!` 否定其中一个 |
| `body` | 请求的任何正文 matcher：JSON、JSON Schema、JsonPath、XML、XML Schema、XPath、文本、正则表达式、表单、multipart、二进制，可带 `not`、`subString` 和 `matchType`；`optional` 正文也匹配没有正文的响应 |

在 Java 中，正文 matcher 通过 `withBodyMatching(...)` 加到响应上，例如 `response().withBodyMatching(regex("r-[0-9]+"))`；这样构造的响应可以用于验证，但期望不能返回它。
各个 matcher 见[正文 matcher](body-matchers.md)。

## 验证调用的顺序

**验证序列**（verification sequence）检查请求按给定顺序到达，每个至少一次，每个都在前一个之后。在 `httpRequests` 旁边给出 `httpResponses` 时，
每一步在同一次交互中检查一个请求及其响应，按位置配对：第一个请求配第一个响应。某一步的请求或响应可以留空，以匹配任意内容。

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.VerificationSequence.verificationSequence;

mockServer.verify(
    verificationSequence()
        .withRequests(
            request().withMethod("GET").withPath("/inventory/42"),
            request().withMethod("POST").withPath("/reservations")
        )
        .withResponses(
            response().withStatusCode(200),
            response().withStatusCode(201)
        )
);
```

**JavaScript**

```javascript
await mockServer.verifySequenceWithResponses([
  { request: { method: 'GET', path: '/inventory/42' }, response: { statusCode: 200 } },
  { request: { method: 'POST', path: '/reservations' }, response: { statusCode: 201 } },
]);
```

**Python**

```python
mock_server.verify_sequence(
    HttpRequest(method="GET", path="/inventory/42"),
    HttpRequest(method="POST", path="/reservations"),
    responses=[HttpResponse(status_code=200), HttpResponse(status_code=201)],
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "method": "GET", "path": "/inventory/42" },
    { "method": "POST", "path": "/reservations" }
  ],
  "httpResponses": [
    { "statusCode": 200 },
    { "statusCode": 201 }
  ]
}'
```

<!-- /tabs -->

失败的序列会说明它找不到哪一步，以及该步骤的请求是否来得太早，这通常意味着调用顺序不同。例如先请求预留，再请求库存检查：

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "method": "POST", "path": "/reservations" },
    { "method": "GET", "path": "/inventory/42" }
  ]
}'
```

```text
verification summary:
  step 2 of 2 not found in the 0 recorded requests after step 1 matched recorded request 2 of 2
  1 recorded request matched step 2 but came before step 1's match
```

## 等待稍后到达的请求

在后台调用服务的代码，在测试进行验证时可能还没有发出请求。Java 客户端会替你等待：它以短暂的退避反复询问服务器，直到验证成立或时间用尽：

```java
import java.time.Duration;

// passes as soon as the request has arrived once; fails with the last answer after 5 seconds
mockServer.verify(
    request().withMethod("POST").withPath("/reservations"),
    VerificationTimes.once(),
    Duration.ofSeconds(5)
);

// fails as soon as a matching request arrives; passes when 2 seconds go by without one
mockServer.verifyNever(
    request().withMethod("DELETE").withPath("/reservations/.*"),
    Duration.ofSeconds(2)
);
```

两者也都接受完整的 `Verification`。它们是客户端自己对 `PUT /mockserver/verify` 的循环；使用其他客户端时，请以同样方式重试验证。服务器已经收到的请求对下一次验证可见，
因此重试等待的是你的代码，而不是服务器。

## 一次收集所有失败

`verify(...)` 会在第一个失败的验证处停止。Java 客户端的 `verifyAll(...)` 运行传给它的全部验证，并抛出一个列出所有失败的 `AssertionError`，
这样测试运行一次就能看到所有出错的地方：

```java
mockServer.verifyAll(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1)),
    verification()
        .withRequest(request().withMethod("POST").withPath("/reservations"))
        .withResponse(response().withStatusCode(201))
        .withTimes(VerificationTimes.exactly(1))
);
```

## 验证如何工作

服务器按到达顺序，把它收到的每个请求以及它给出或转发的每个响应保存在事件日志中。验证读取这份日志：

- **按请求 matcher**，它统计 matcher 匹配的已收到请求（带 disposition 时只统计 `FORWARDED` 或 `MOCKED` 的），并把计数与 `times` 比较。
- **带响应 matcher 时**，它统计响应匹配（若给出请求 matcher，则请求也匹配）的交互。
- **按期望 id**，它统计该期望回答过的请求。期望用完或被清除之后，id 仍然可用：服务器会记住已移除期望的 matcher，直到下次重置，数量最多
  `maxExpectations` 个，占用约为其可用内存的十六分之一，最旧的先丢弃；已过期的 id 会被以 `No expectation found with id ...` 拒绝。
- **作为序列**，它按顺序遍历日志，在上一步匹配之后寻找每一步。

验证成立时它返回 `202 Accepted`，不成立时返回 `406 Not Acceptable` 并附带消息。消息指出期望的是什么，并列出录制到的内容（最多
`maximumNumberOfRequestToReturnInVerificationFailure` 个请求，默认 `10`），然后给出最接近者的 `closest match diff:`。当 `detailedVerificationFailures` 开启
（默认）时，以 `verification summary:` 结尾：在多少条录制中匹配了多少次，最接近的不匹配请求或响应及其不同的字段（在最近的 500 条中排序），
有多少是在验证开始之后或等待期间到达的，以及如上所述的 disposition 和序列说明。它只给出方法、路径、状态码和字段名，绝不包含标头或正文的值。

DNS 查询和二进制消息也在日志中，所以 DNS 或二进制请求 matcher 可以验证它们，期望 id 会统计其 DNS 或二进制响应所回答的那些。空的请求 matcher 只统计 HTTP 请求。
设置 `maxLoggedBodyBytes` 后，二进制消息只保留前几个字节，因此请匹配这些字节；开启 `redactSecretsInLog` 后，获取到的消息显示 `***REDACTED***`，
而验证仍然匹配真实的字节和标头值。

### 共享服务器与并行测试

- 日志最多保存 `maxLogEntries` 条（由可用内存推算，最多 250,000），满了就丢弃最旧的。流量很大的长时间运行，可能在测试验证之前就把某个请求挤出日志；
  请提高上限，或在测试之间重置。`maxExpectations`（默认最多 15,000）以同样方式限制期望数量（[配置](configuration.md)）。
- 共用一个服务器的测试会看到彼此的请求。请给每个测试自己的路径、matcher 中自己的标头或查询参数，或自己的服务器；避免宽泛的 matcher，例如单独的 `/inventory/.*`。
  `clear` 或 `reset` 会影响服务器上的所有测试。可选方案见[并行运行测试](../../../guide/running-tests-in-parallel.md)。
- 调试验证时若想查看服务器录制了什么，请获取这些请求（[录制与回放](record-and-replay.md#获取录制的请求)）。
