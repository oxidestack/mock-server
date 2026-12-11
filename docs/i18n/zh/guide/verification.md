# 验证请求

<!-- languages:begin -->
[English](../../../guide/verification.md) · [Русский](../../ru/guide/verification.md) · **中文** · [Español](../../es/guide/verification.md)
<!-- languages:end -->
<!-- translation of docs/guide/verification.md: 009f60cd51bc -->

模拟某个服务的测试通常需要知道被测代码向它发送了什么：银行卡只扣了一次款，从未请求过退款，在收款之前先预留了库存。服务器会记录它收到的每一个请求，而**验证**（verification）就是询问已记录的请求中是否包含你期望的那些请求、是否达到你期望的次数，并且在你要求时，是否符合你期望的顺序。

```mermaid
flowchart TD
    accTitle: 服务器如何判定一次验证
    accDescr: 服务器统计匹配的已记录请求，把数量与期望的 times 比较，并返回 202 或 406；设置了超时时，它会先等待更多请求，之后才判定失败。
    V[PUT /mockserver/verify] --> C[统计匹配的已记录请求]
    C --> Q{数量在期望的 times 之内？}
    Q -->|是| A[202 Accepted]
    Q -->|否| W{超时时间还有剩余？}
    W -->|是，有请求到达| C
    W -->|否| F[406 Not Acceptable，附带已记录的内容]
```

本页的示例测试一个结账服务。为了下达订单 `o-17`，它先在库存服务中预留商品 42，再在支付服务中完成收款；mock-server 同时扮演这两个服务。先设置好这两个服务，并给支付期望一个 id，后面的示例会用到：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
    "httpResponse": { "statusCode": 200, "body": "{\"reserved\": 1}" }
  },
  {
    "id": "capture-payment",
    "httpRequest": { "method": "POST", "path": "/payments" },
    "httpResponse": { "statusCode": 201, "body": "{\"paymentId\": \"p-1\", \"status\": \"CAPTURED\"}" }
  }
]'
```

然后扮演结账服务的角色，就像被测代码下达订单时会做的那样：

```bash
curl -s -X POST http://localhost:1080/inventory/42/reserve \
  -H 'Content-Type: application/json' -d '{"orderId": "o-17", "qty": 1}'
curl -s -X POST http://localhost:1080/payments \
  -H 'Content-Type: application/json' -d '{"orderId": "o-17", "amount": "19.90"}'
```

## 检查请求是否已发送

给出一个请求匹配器，以及它应当匹配多少次。下面检查支付恰好完成了一次收款：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/payments"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// 至少一次，至多一次
await mockServer.verify({ method: 'POST', path: '/payments' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

mock_server.verify(
    HttpRequest(method="POST", path="/payments"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

成立的验证返回 `202 Accepted`。不成立的返回 `406 Not Acceptable`，并附带说明原因的消息（[读懂失败的验证](#读懂失败的验证)）；Java 客户端会抛出带有该消息的 `AssertionError`，Node 客户端以该消息拒绝（reject），Python 客户端则抛出 `MockServerVerificationError`。

匹配器可以是任何请求匹配器：方法、路径、查询参数、请求头、cookie、请求体（[创建期望](creating-expectations.md)中有全部说明）。下面这个检查支付携带了订单的 id，请求体按包含该字段的 JSON 来匹配：

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/payments",
    "body": { "type": "JSON", "json": { "orderId": "o-17" } }
  },
  "times": { "atLeast": 1 }
}'
```

**times** 表示允许多少个匹配的请求。在 REST API 中是 `atLeast` 和 `atMost`；省略其中一个表示该侧不设界限，省略 `times` 则表示恰好一次：

| Java `VerificationTimes` | Python `VerificationTimes` | JavaScript | REST API `times` |
| --- | --- | --- | --- |
| `once()` | `once()` | `verify(m, 1, 1)` | `{ "atLeast": 1, "atMost": 1 }`，或不写 `times` |
| `exactly(2)` | `exactly(2)` | `verify(m, 2, 2)` | `{ "atLeast": 2, "atMost": 2 }` |
| `atLeast(2)` | `at_least(2)` | `verify(m, 2)` | `{ "atLeast": 2 }` |
| `atMost(2)` | `at_most(2)` | `verify(m, 0, 2)` | `{ "atMost": 2 }` |
| `between(1, 3)` | `between(1, 3)` | `verify(m, 1, 3)` | `{ "atLeast": 1, "atMost": 3 }` |
| `never()` | `exactly(0)` | `verify(m, 0, 0)` | `{ "atMost": 0 }` |

## 检查请求从未发送

成功的结账不应该退款。验证退款时，不允许出现任何请求：

<!-- tabs -->

**Java**

```java
mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/payments/p-1/refund"),
    VerificationTimes.never()
);
```

**JavaScript**

```javascript
await mockServer.verify({ method: 'POST', path: '/payments/p-1/refund' }, 0, 0);
```

**Python**

```python
mock_server.verify(
    HttpRequest(method="POST", path="/payments/p-1/refund"),
    VerificationTimes.exactly(0),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments/p-1/refund" },
  "times": { "atMost": 0 }
}'
```

<!-- /tabs -->

要检查服务器**完全没有收到任何请求**，调用 `verifyZeroInteractions()`（Java 和 JavaScript）或 `verify_zero_interactions()`（Python）。在 REST API 中，它是一个空的请求匹配器（匹配每一个请求），并带上 `"atMost": 0`。在结账之后它当然会失败，因为服务器里有两个请求：

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {},
  "times": { "atMost": 0 }
}'
```

## 读懂失败的验证

问一问支付是否被收款了两次，就像一个过于急切地重试的结账服务会做的那样：

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "times": { "atLeast": 2 }
}'
```

消息分为三部分。开头是失败的内容和匹配器，`Request not found at least 2 times,
expected:<{ "method" : "POST", "path" : "/payments" }>`；然后是 `but was:<[ … ]>`，完整列出每个已记录的请求，包括请求头和请求体；最后是一份摘要：

```text
verification summary:
  expected at least 2 times but matched 1 time among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. POST /inventory/42/reserve differs in: path
```

- 当**没有**任何请求匹配时，摘要之前会有一段 `closest match diff:`，逐字段显示最接近的已记录请求与匹配器有何不同。
- 当匹配的请求太少时，会列出**最接近的请求**，它们从最近记录的 500 个请求中按不同字段的多少排序。其中会写出方法、路径、状态码和字段名，但绝不会写出请求头或请求体的值。
- 当记录的请求多于失败消息可以列出的数量（默认十个；要更改，请在验证中设置 `maximumNumberOfRequestToReturnInVerificationFailure`）时，中间部分只统计数量：`but was found 1 time among 2 total requests`。
- 匹配了**过多**请求的验证会这样说：`Request found 3 times but should have been found at most 2 times`。
- 等待过的验证（[等待后台发送的请求](#等待后台发送的请求)）会补充这段时间内到达了多少请求，`0 requests arrived after verification started`。

只要 `detailedVerificationFailures` 开启（默认即开启），就会有这份摘要（[配置](configuration.md)）。[排查匹配问题](troubleshooting-matching.md)会逐字段拆解一个没有匹配的请求。

## 按期望 id 检查

期望的 id 代表它的请求匹配器：按 id 验证，统计的是该期望应答或转发的请求。支付通过 `capture-payment` 完成了一次收款：

<!-- tabs -->

**Java**

```java
mockServer.verify("capture-payment", VerificationTimes.once());
```

**JavaScript**

```javascript
await mockServer.verifyById({ id: 'capture-payment' }, 1, 1);
```

**Python**

```python
# Python 客户端没有按期望 id 验证的调用：请使用 REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "expectationId": { "id": "capture-payment" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

在期望消失、用完或被清除之后，该 id 仍然有效，直到下一次重置：服务器会记住已删除期望的匹配器。服务器从未有过的 id，或者因达到 `maxExpectations` 而被逐出的期望的 id，会返回 `400` 和 `No expectation found with id …`。

## 按 OpenAPI 操作检查

当支付服务有 OpenAPI 规范时，按它的操作来验证，而不必自己写匹配器。如果请求对 `operationId` 所指的操作是有效请求，它就匹配；没有 `operationId` 时，只要对规范中的任一操作有效就匹配。规范可以是一个 URL、服务器能读取的文件，或者文档本身，就像这里这样：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.OpenAPIDefinition.openAPI;

mockServer.verify(
    openAPI("payments-api.yaml", "capturePayment"),
    VerificationTimes.once()
);
```

**JavaScript**

```javascript
await mockServer.verify(
  { specUrlOrPayload: 'payments-api.yaml', operationId: 'capturePayment' },
  1, 1,
);
```

**Python**

```python
# Python 客户端只验证 HTTP 请求匹配器：请使用 REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "specUrlOrPayload": {
      "openapi": "3.0.0",
      "info": { "title": "Payments", "version": "1" },
      "paths": {
        "/payments": { "post": { "operationId": "capturePayment", "responses": { "201": { "description": "captured" } } } },
        "/payments/{id}/refund": { "post": { "operationId": "refundPayment", "responses": { "200": { "description": "refunded" } } } }
      }
    },
    "operationId": "capturePayment"
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

规范中的 `servers` URL 会把它的路径放在每个操作的路径之前：对于 `"servers": [{ "url": "https://payments.example.com/v1" }]`，`capturePayment` 就是 `POST /v1/payments`。

## 检查响应

添加一个**响应匹配器**，验证统计的就是已记录的交互（exchange，即一个请求连同服务器给它的响应），而不是请求。这里的响应指期望和被转发请求的响应；服务器在没有任何匹配时返回的 `404` 不算在内。下面检查支付请求得到了成功的响应，并且支付已被收款：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

mockServer.verify(
    request().withPath("/payments"),
    response()
        .withStatusCodeRange("2XX")
        .withBodyMatching(json("{\"status\": \"CAPTURED\"}")),
    VerificationTimes.once()
);
```

**JavaScript**

```javascript
await mockServer.verifyRequestAndResponse(
  { path: '/payments' },
  { statusCodeRange: '2XX', body: { type: 'JSON', json: { status: 'CAPTURED' } } },
  1, 1,
);
```

**Python**

```python
mock_server.verify(
    HttpRequest(path="/payments"),
    VerificationTimes.once(),
    response=HttpResponse(status_code_range="2XX"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/payments" },
  "httpResponse": {
    "statusCodeRange": "2XX",
    "body": { "type": "JSON", "json": { "status": "CAPTURED" } }
  }
}'
```

<!-- /tabs -->

同时给出两个匹配器时，请求和响应必须属于同一次交互。省略请求匹配器，则不论请求是什么都统计响应：比如，结账过程中没有任何一次交互得到服务器错误（JavaScript 中用 `verifyResponse`，Java 中用 `verify(response, times)`）：

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpResponse": { "statusCodeRange": ">= 500" },
  "times": { "atMost": 0 }
}'
```

响应匹配器检验：

- **状态**：`statusCode` 表示一个状态码，`statusCodeRange` 表示一类（`2XX`、`5xx`）或一个比较（`>= 400`、`> 200`、`< 300`、`<= 204`、`== 201`）；范围优先于状态码；
- **原因短语**，可以是文本或正则表达式，开启 `matchExactCase` 时区分大小写；
- **请求头和 cookie**，与请求匹配器检验它们的方式相同：所列出的必须存在，其他的可以有；
- **响应体**，可使用请求匹配器所拥有的每一种请求体匹配器（JSON、JSON Schema、JSONPath、XML、XPath、正则表达式、子串，等等）及其选项。在 Java 中，`withBodyMatching(…)` 接受其中任何一种；以这种方式构建的响应只用于验证，不能由期望返回。带 `optional` 的请求体匹配器也能匹配没有响应体的响应。

失败的响应验证以 `Response not found …`（或 `Response found 2 times but should have been found at most once …`）开头，列出已记录的响应，其摘要按请求和状态指出每一个差一点就匹配的情形，例如 `1. GET /payments returned 500 differs in: response status`。

## 检查请求的顺序

**验证序列**（verification sequence）检查请求是否按给定顺序到达：每个匹配器都必须匹配到这样一个请求，它是在前一个匹配器所匹配的请求之后记录的。它们之间可以夹着其他请求。结账服务在收款之前先预留库存：

<!-- tabs -->

**Java**

```java
mockServer.verify(
    request().withPath("/inventory/42/reserve"),
    request().withPath("/payments")
);
```

**JavaScript**

```javascript
await mockServer.verifySequence(
  { path: '/inventory/42/reserve' },
  { path: '/payments' },
);
```

**Python**

```python
mock_server.verify_sequence(
    HttpRequest(path="/inventory/42/reserve"),
    HttpRequest(path="/payments"),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory/42/reserve" },
    { "path": "/payments" }
  ]
}'
```

<!-- /tabs -->

反过来的顺序会失败，摘要会指出哪一步没有找到，以及有一个匹配的请求来得太早：

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/payments" },
    { "path": "/inventory/42/reserve" }
  ]
}'
```

```text
verification summary:
  step 2 of 2 not found in the 0 recorded requests after step 1 matched recorded request 2 of 2
  1 recorded request matched step 2 but came before step 1's match
```

序列也可以检查响应：`httpResponses` 按位置与 `httpRequests` 配对，一个步骤匹配的是请求和响应都匹配的交互。任一侧的 `null` 都匹配任何内容。在 Java 中是 `verify(verificationSequence().withRequests(…).withResponses(…))`，在 JavaScript 中是 `verifySequenceWithResponses([{ request,
response }, …])`，在 Python 中是 `verify_sequence(*requests, responses=[…])`：

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [
    { "path": "/inventory/42/reserve" },
    { "path": "/payments" }
  ],
  "httpResponses": [
    { "statusCode": 200 },
    { "statusCode": 201 }
  ]
}'
```

步骤也可以是期望 id，`"expectationIds": [{ "id": "…" }, …]`（Java 中是 `verify(String...)`，JavaScript 中是 `verifySequenceById`），也可以是 OpenAPI 操作，如[按 OpenAPI 操作检查](#按-openapi-操作检查)中所述。

## 等待后台发送的请求

被测代码从后台任务发出的请求，在测试进行验证时可能还没有到达服务器。给验证一个以毫秒为单位的 `timeout`，最大 60,000：每当有请求到达，服务器就再检查一次，验证一成立就返回 `202`，时间到了则返回 `406`。结账服务从队列中发送确认邮件：

<!-- example-setup
curl -s -X POST http://localhost:1080/notifications -d '{"orderId": "o-17", "template": "order-confirmed"}'
-->

<!-- tabs -->

**Java**

```java
import java.time.Duration;

mockServer.verify(
    request().withPath("/notifications"),
    VerificationTimes.once(),
    Duration.ofSeconds(5)
);
```

**JavaScript**

```javascript
// Node 客户端没有超时：重试验证，直到通过或达到你设定的上限
```

**Python**

```python
# Python 客户端没有超时：重试验证，直到通过或达到你设定的上限
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/notifications" },
  "times": { "atLeast": 1 },
  "timeout": 5000
}'
```

<!-- /tabs -->

序列以同样的方式接受 `timeout`。Java 客户端的 `verify(request, times, Duration)` 和 `verify(Verification, Duration)` 在客户端一侧等待，每隔一小段时间重新验证，直到验证成立或时间用完。

相反的问题，即某段时间内*没有*请求，在 Java 中是 `verifyNever`：一旦有匹配的请求到达它就失败，如果窗口期内一直没有则返回。这里它检查两秒内没有发出第二封邮件：

```java
mockServer.verifyNever(
    request().withPath("/notifications").withBody(json("{\"template\": \"order-cancelled\"}")),
    Duration.ofSeconds(2)
);
```

`verifyNever(Verification, Duration)` 接受一个完整的验证。没有超时时，验证查看的是当下已记录的请求，而服务器已应答的每个请求都已在其中，所以你的测试自己发送并得到响应的请求不需要等待。

## 转发还是模拟

当服务器把一部分请求[转发](proxy.md)给真实服务、而其余请求由自己应答时，验证可以只统计其中一种：`"disposition": "FORWARDED"` 统计它转发或代理的请求，`"MOCKED"` 统计由期望以响应作答的请求。不指定则两者都统计。假设结账的欺诈检查 `GET /fraud/check` 通过一个转发期望到达真实的欺诈检测服务：

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"path": "/fraud/check", "headers": {"!x-forwarded": [".*"]}}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/fraud/service", "headers": {"x-forwarded": ["yes"]}}}}'
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"path": "/fraud/service"}, "httpResponse": {"body": "clean"}}'
curl -s http://localhost:1080/fraud/check
-->

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.Verification.verification;

import org.mockserver.verify.Disposition;

mockServer.verify(
    verification()
        .withRequest(request().withPath("/fraud/check"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.once())
);
```

**JavaScript**

```javascript
// Node 客户端没有 disposition：请使用 REST API
```

**Python**

```python
# Python 客户端没有 disposition：请使用 REST API
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/fraud/check" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

支付是被模拟的，不是被转发的，所以就它提出同样的问题会失败，摘要会说明原因：`1 recorded request matched but was mocked, not forwarded`。

```bash status=406
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/payments" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1 }
}'
```

disposition 只适用于请求计数；带有响应匹配器或期望 id 的验证会忽略它。

## 一次报告所有失败

`verify` 在第一个失败的验证处停止。Java 客户端的 `verifyAll` 会运行传给它的每一个验证，并抛出一个列出所有失败的 `AssertionError`，这样一次测试运行就能看到所有问题：

```java
mockServer.verifyAll(
    verification().withRequest(request().withPath("/inventory/42/reserve")).withTimes(VerificationTimes.once()),
    verification().withRequest(request().withPath("/payments")).withTimes(VerificationTimes.once()),
    verification().withRequest(request().withPath("/notifications")).withTimes(VerificationTimes.once())
);
```

## DNS 查询和二进制消息

服务器也会记录它收到的 [DNS](dns.md) 查询和二进制消息，因此 DNS 或二进制请求匹配器可以验证它们，单独使用或作为序列的一个步骤：`verify(dnsRequest("payments.example.com."), once())`，或 `verify(binaryRequest(bytes), never())`。按 DNS 或二进制期望的 id 验证，统计它所应答的查询和消息。没有请求匹配器或只有空的 HTTP 匹配器的验证，只统计 HTTP 请求；带有响应匹配器或 disposition 的验证无法统计 DNS 查询或二进制消息：它会被以 `400` 和原因拒绝。

设置了 `maxLoggedBodyBytes` 时，二进制消息只记录前几个字节，所以请匹配这几个字节。开启 `redactSecretsInLog` 时，取回的二进制消息显示 `***REDACTED***`，但验证仍然匹配真实的字节和被脱敏请求头的真实值。在 Java 中，`retrieveRecordedRequestDefinitions(dnsRequest(…))` 取回 DNS 查询和二进制消息；`retrieveRecordedRequests` 只返回 HTTP 请求。

## 工作原理

- **记录什么。** 服务器在数据平面上收到的每个请求都会进入它的事件日志，无论它后来怎样：由期望应答、被转发、由 [CRUD 资源](crud-data-store.md)应答，或返回 `404`。对控制平面（`/mockserver/…`）的请求不会被记录。请求是在处理期间、响应发出之前被记录的。
- **验证能看到什么。** 自上次重置或清除日志（[清除与重置](clearing-and-resetting.md)）以来记录的请求，来自使用过该服务器的每一个测试。并行共用一个服务器的测试，靠各自请求所携带的内容来区分彼此的验证（[并行运行测试](running-tests-in-parallel.md)）。
- **能回溯多远。** 日志最多保存 `maxLogEntries` 条记录，最旧的先被丢弃（[配置](configuration.md)）。一旦有记录被丢弃，带上限的验证（`never`、`atMost`、`exactly`）就无法被证明，因为被丢弃的请求可能匹配过，于是验证失败并说明这一点；把 `failVerificationOnEvictedLog` 设为 `false`，可以让它按剩下的内容通过。
- **查看请求。** 若要查看记录的内容而不是对其断言，可以取回它：`PUT /mockserver/retrieve?type=REQUESTS`，以请求匹配器作为请求体，或在客户端中使用 `retrieveRecordedRequests`（[快速入门](../../../guide/getting-started.md)、[API 参考](api.md)）。

## 参考

### `PUT /mockserver/verify`

| 字段 | 含义 |
| --- | --- |
| `httpRequest` | 请求匹配器；也可以是 OpenAPI 匹配器（`specUrlOrPayload`、`operationId`）、DNS 或二进制匹配器 |
| `httpResponse` | 响应匹配器；此时验证统计的是交互 |
| `expectationId` | `{ "id": … }`，代替 `httpRequest`：该期望处理过的请求 |
| `times` | `atLeast` 和 `atMost`；省略时为恰好一次 |
| `disposition` | `FORWARDED` 或 `MOCKED`：只统计以该方式处理的请求 |
| `timeout` | 等待验证成立的毫秒数，最大 60,000；默认 `0` |
| `maximumNumberOfRequestToReturnInVerificationFailure` | 失败消息完整列出多少个已记录的请求；默认取同名配置属性的值，`10` |

### `PUT /mockserver/verifySequence`

| 字段 | 含义 |
| --- | --- |
| `httpRequests` | 请求匹配器，顺序即请求应当到达的顺序 |
| `httpResponses` | 响应匹配器，按位置与 `httpRequests` 配对；`null` 匹配任何内容 |
| `expectationIds` | `[{ "id": … }, …]`，代替 `httpRequests` |
| `timeout`、`maximumNumberOfRequestToReturnInVerificationFailure` | 与 `verify` 相同 |

### 应答

| 状态 | 含义 |
| --- | --- |
| `202 Accepted` | 验证成立；没有响应体 |
| `406 Not Acceptable` | 验证不成立；响应体以文本说明原因 |
| `400 Bad Request` | 验证无效（服务器无法读取的 JSON、未知的期望 id） |

### 各客户端中的调用

| 想要 | Java | JavaScript | Python |
| --- | --- | --- | --- |
| 统计请求 | `verify(request, times)` | `verify(matcher, atLeast, atMost)` | `verify(request, times)` |
| 按期望 id 统计 | `verify(id, times)` | `verifyById({ id }, atLeast, atMost)` | REST API |
| 统计交互 | `verify(request, response, times)`、`verify(response, times)` | `verifyRequestAndResponse`、`verifyResponse` | `verify(request, times, response=…)` |
| 完全没有请求 | `verifyZeroInteractions()` | `verifyZeroInteractions()` | `verify_zero_interactions()` |
| 检查顺序 | `verify(request, request, …)`、`verify(VerificationSequence)` | `verifySequence`、`verifySequenceWithResponses` | `verify_sequence(*requests, responses=…)` |
| 按期望 id 检查顺序 | `verify(id, id, …)` | `verifySequenceById` | REST API |
| 等待 | `verify(request, times, Duration)`、`verify(Verification, Duration)` | REST API 的 `timeout` | REST API 的 `timeout` |
| 某个窗口期内没有 | `verifyNever(request, Duration)` | — | — |
| 按 disposition | `verify(verification().withDisposition(…))` | REST API | REST API |
| 一次报告所有失败 | `verifyAll(Verification...)` | — | — |
