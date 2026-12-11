# 录制与回放

<!-- languages:begin -->
[English](../../../guide/record-and-replay.md) · [Русский](../../ru/guide/record-and-replay.md) · **中文** · [Español](../../es/guide/record-and-replay.md)
<!-- languages:end -->
<!-- translation of docs/guide/record-and-replay.md: 6b2f731bf8df -->

只需录制一次真实服务的回答，之后在服务关闭的情况下，让 mock-server 根据录制内容回答相同的请求。回放录制内容速度快、可离线工作，
并且无论服务或其数据发生什么变化，每次运行都给出相同的回答。由于录制内容是一组普通的期望，以 JSON 或你的客户端代码的形式存在，
你可以阅读它，在 API 变化时编辑它，并把它与测试一起纳入版本控制。

```mermaid
flowchart LR
    accTitle: 录制一次流量并把它作为期望回放
    A[把流量代理到真实服务] --> B[录制的请求和响应]
    B --> C[提升为活动期望]
    B --> D[获取为 JSON 或客户端代码]
    D --> E[在测试中或启动时加载]
    C --> F[在服务关闭时回放]
    E --> F
```

示例沿用[代理入门](proxy.md)中的订单服务：它向库存服务（这里是 `localhost:8081` 上的替身）请求商品 42。

<!-- example-env: MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY=/tmp -->

## 一次调用录制一个服务

告诉服务器真实服务在哪里，它就会把所有没有期望匹配的请求转发到那里，并记录请求和回答。带 `forwardUnmatchedTo` 的一次 retrieve 调用即可完成：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&forwardUnmatchedTo=http://localhost:8081"
```

该调用返回目前已录制的内容，即一个空列表。现在让被测代码或你的测试套件改为访问 `http://localhost:1080`，而不是服务本身。这里用对商品 42 的两次请求来代替
（示例检查时 8081 端口上没有服务，所以不会运行这个代码块）：

```bash nocheck
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/42
```

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{"proxyRemoteHost": ""}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "priority": 5, "httpRequest": {"path": "/inventory/.*", "headers": {"X-Stand-In": ["true"]}}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/.*"}, "httpOverrideForwardedRequest": {"httpRequest": {"headers": {"Host": ["localhost:1080"], "X-Stand-In": ["true"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "stand-in"}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "forward"}'
-->

每个经过的请求现在都是一个**录制的期望**：请求作为 matcher，服务的回答作为它的响应。把它们取出来：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS"
```

`forwardUnmatchedTo` 接受主机（`localhost`）、主机加端口（`localhost:8081`）或 URL（`https://api.example.com`，端口 443；`http://...`，端口 80）。
在连接之前，服务器会用与所有转发相同的私有网络和云元数据保护来检查该主机（[配置](configuration.md)）：被阻止的主机返回 `403`，格式错误的值返回 `400`，两者都不会改变任何内容。
开启控制面授权时，该调用需要有权修改期望的角色。

该调用会设置 `proxyRemoteHost` 和 `proxyRemotePort` 属性，所以服务器会持续转发未匹配的请求，直到你把它关闭；重置不会关闭它。录制够了就关掉：

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{ "proxyRemoteHost": "" }'
```

任何把服务器放进请求路径的方式都以同样方式录制：客户端的代理设置、端口转发，或转发动作（[配置被测系统](configuring-sut.md)）。

## 回放录制内容

### 提升为活动期望

一次调用就能把录制内容变成运行中服务器上的活动期望：

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/recordings/promote
```

服务器返回 `201 Created`，并附上它添加的期望。在此过程中它会屏蔽凭据（`Authorization` 标头和其他机密），合并重复的请求（`consolidate`），
并泛化易变的值（`parameterize`），详见[把录制内容变成可复用的期望](#把录制内容变成可复用的期望)；每个期望都可以回答任意多次。
加上 `?consolidate=false` 或 `?parameterize=false` 可以跳过某一步，把请求 matcher 作为请求体发送则只提升录制内容的一部分：

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/recordings/promote -d '{ "path": "/inventory/.*" }'
```

录制为 JSON 的请求体会按服务器看到的紧凑文本保存（`{"a":1}`），并按该文本匹配：用相同 JSON 但空白不同（`{ "a": 1 }`）重放的请求会得到 404。

现在服务可以撤掉了。商品 42 来自录制内容：

```bash
curl -i http://localhost:1080/inventory/42
```

### 与测试一起保存

要在另一次运行中回放，请保存录制内容并在那里加载。把它作为 JSON 取出：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON&consolidate=true" \
  -o inventory-recording.json
```

然后在启动时通过 `initializationJsonPath` 属性把该文件加载到服务器（[初始化期望](initializing-expectations.md)），或把它发送到接受列表的 `PUT /mockserver/expectation`。
不带 `consolidate` 时，每个录制的期望只回答一次（`"times": { "remainingTimes": 1 }`），顺序与请求被录制的顺序相同，这样就能完全按原样回放一次运行。

若想让录制内容随增长保存在磁盘上，请开启 `persistRecordedExpectations`：服务器每次转发请求时，都会把每个录制的期望写入
`persistedRecordedExpectationsPath`（默认 `persistedRecordedExpectations.json`），因此重启不会丢失任何内容（[配置](configuration.md)）。以同样的方式加载该文件。

## 把录制内容变成可复用的期望

按原样录制时，录制内容为每个请求保存一个一次性期望：对商品 42 的五十个请求就是五十个期望。retrieve 调用提供了一些选项，可把它变成紧凑的集合；
每个选项除非你加上否则都是关闭的，而且每个只改变调用返回的内容，不改变已录制的内容。

| 选项 | 作用 |
| --- | --- |
| `consolidate=true` | 每种请求形态一个期望，可回答任意多次。仅在路径中的 id 上不同的请求（`/inventory/42`、`/inventory/7`）合成一个 `/inventory/{id}` 期望；易变的请求标头（`Authorization`、`User-Agent`、追踪标头）从 matcher 中去掉；随时间得到不同回答的请求会把这些回答作为序列回放。 |
| `parameterize=true` | 另外把查询参数、标头和 JSON 正文中的易变值（UUID、长 id、时间戳、JWT、长令牌）变成正则表达式 matcher，使期望匹配下一个请求，而不只是录制的那个。短字符串、单词、布尔值和小数字保持原样。 |
| `repeatsAsScenarios=true` | 一个被多次录制且回答不同的请求（订单依次为 `pending`、`packed`、`shipped`）变成一个期望，按录制顺序回放这些回答，之后一直给出最后一个。只有当 matcher 包含的一切都相同（包括每个标头）时，请求才算相同；每次得到相同回答的请求保持原样，而每次调用都变化的响应标头（如 `Date`）会被忽略。 |
| `captureHeaders=X-Tenant,Accept` | 在每个 matcher 中只保留你指定的请求标头（不区分大小写）；`captureHeaders=` 则一个都不保留。配合 `repeatsAsScenarios` 时，只有这些标头用来区分请求，所以当客户端发送每次调用都变化的标头（`traceparent`、`x-request-id`）时，请把它们列出来。 |
| `extractBodiesLargerThan=1024` | 把大于该字节数的每个响应正文写入文件，并以指明该文件的文件正文作答，使带有大负载的录制内容仍然可读。 |

按需组合。被 `repeatsAsScenarios` 变成序列的请求，在 `consolidate` 下仍保持该序列。下面这个调用把录制的库存请求取为序列，仅按 `X-Tenant` 标头匹配，大正文放入文件：

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.RecordedExpectationsOptions.recordedExpectationsOptions;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

Expectation[] recorded = mockServer.retrieveRecordedExpectations(
    request().withPath("/inventory/.*"),
    recordedExpectationsOptions()
        .withRepeatsAsScenarios(true)
        .withCaptureHeaders("X-Tenant")
        .withExtractBodiesLargerThan(1024L)
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const recorded = await mockServer.retrieveRecordedExpectations(
  { path: '/inventory/.*' },
  { repeatsAsScenarios: true, captureHeaders: ['X-Tenant'], extractBodiesLargerThan: 1024 },
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, RecordedExpectationsOptions

mock_server = MockServerClient("localhost", 1080)

recorded = mock_server.retrieve_recorded_expectations(
    HttpRequest(path="/inventory/.*"),
    options=RecordedExpectationsOptions()
    .with_repeats_as_scenarios()
    .with_capture_headers("X-Tenant")
    .with_extract_bodies_larger_than(1024),
)
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&repeatsAsScenarios=true&captureHeaders=X-Tenant&extractBodiesLargerThan=1024" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### 文件中的正文

`extractBodiesLargerThan` 只写入 `recordedBodyFilesDirectory` 属性所指定的目录；调用本身不能选择其他目录，没有该属性时返回 `400`。每个文件以其内容的哈希命名
（如 `3f2a…9c.json`），因此同一正文只存储一次，同名文件会被复用或替换。一次调用最多写入 1,000 个文件和 256 MB，并且在 `maxFutureTimeout`（默认 90 秒）之后不再新建文件；
超出部分的正文仍保留在期望中。开启控制面授权时，该调用需要有权修改期望的角色。

> [!WARNING]
> 正文文件按录制时的原样保存响应，包括令牌和个人数据：`redactSecretsInRecordedExpectations` 屏蔽标头、cookie 和查询参数，但不屏蔽正文。
> 请保持该目录私有，并在分享或提交其中的文件之前先审阅。服务器从不删除它们，重置时也不会。
> 它们只对服务器运行时所用的用户可读，所以以另一个用户身份回放它们的服务器（例如在另一个容器中）需要先使它们可读。

### 适用于每次获取的设置

有两个属性无需查询参数，就对每次获取应用同样的整形：`deduplicateRecordedExpectations` 把仅在 id 路径段上不同的请求折叠为一个 `/inventory/{id}` 期望，
而 `templatizeRecordedValues` 则与之一起，像 `parameterize` 那样泛化易变的查询、标头和 JSON 正文值。两者默认都关闭（[配置](configuration.md)）。

### 录制会略去的标头

录制的期望从不按那些仅描述录制客户端如何连接的标头匹配：`Content-Length`、`Connection` 及其所指名的标头、`Keep-Alive`、`TE`、`Trailer`、`Transfer-Encoding`、`Upgrade`，
以及所有 `Proxy-*` 标头，例如 `curl -x` 发送的 `Proxy-Connection`。无论采用何种格式（提升、写入文件或持久化），它们都不会出现在任何录制的期望中，所以录制内容可以为另一个客户端回放。
`Host` 会保留，因此路径相同的两个服务的录制内容仍可区分；提升时它也会被去掉，这样直接调用 mock-server 的代码就能匹配被提升的期望。录制的请求本身保留每个标头。

## 把录制内容导出为代码

录制内容或活动期望可以作为客户端代码返回，可直接粘贴进测试：每个期望对应一次客户端调用，并带有所需的导入。设置 `format`：

| `format` | 对应的代码 |
| --- | --- |
| `java` | Java 客户端的 builder DSL |
| `javascript` | Node 客户端 `mockserver-client`（`mockAnyResponse`） |
| `python` | Python 客户端 `mockserver`（`upsert`） |
| `go` | Go 客户端（`Upsert`） |
| `csharp` | .NET 客户端 `MockServer.Client`（`Upsert`） |
| `ruby` | Ruby 客户端，`mockserver-client` gem（`upsert`） |
| `rust` | Rust 客户端，`mockserver-client` crate（`upsert`） |
| `php` | PHP 客户端 `mock-server/mockserver-client`（`upsertExpectation`） |
| `json` | 每个客户端和服务器都能读取的 JSON |

除 Java 外的每种语言都把期望的 JSON 嵌入客户端调用，因此代码可配合已发布的客户端工作，并创建相同的期望。`type=ACTIVE_EXPECTATIONS` 以同样方式导出活动期望。

<!-- tabs -->

**Java**

```java
import org.mockserver.model.Format;

String code = mockServer.retrieveRecordedExpectations(
    request().withPath("/inventory/42"),
    Format.JAVA
);
```

**JavaScript**

```javascript
const code = await mockServer.retrieveRecordedExpectationsAsCode('javascript', { path: '/inventory/42' });
```

**Python**

```python
code = mock_server.retrieve_recorded_expectations_as_code("python", HttpRequest(path="/inventory/42"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java" -d '{
  "path": "/inventory/42"
}'
```

<!-- /tabs -->

对于上面的录制内容，Java 格式给出：

```java
new MockServerClient("localhost", 1080)
.when(
        request()
                .withMethod("GET")
                .withPath("/inventory/42")
                .withHeaders(
                        new Header("Host", "localhost:1080"),
                        new Header("User-Agent", "curl/8.7.1"),
                        new Header("Accept", "*/*")
                )
                .withSecure(false)
                .withKeepAlive(true)
                .withProtocol(Protocol.HTTP_1_1),
        Times.once(),
        TimeToLive.unlimited(),
        0
)
.respond(
        response()
                .withStatusCode(200)
                .withReasonPhrase("OK")
                .withHeaders(
                        new Header("Content-Type", "application/json"),
                        new Header("x-mockserver-response-time-ms", "13")
                )
                .withBody("{\"sku\": \"42\", \"inStock\": 3}")
);
```

在[仪表盘](dashboard.md)中，**Library → Export** 提供相同的格式，每种都带有 **Copy as code**，并可根据录制的请求生成 Java、JavaScript、Python、Go、C#、Ruby 和 Rust 的验证代码。

## 获取录制的内容

服务器记录它收到的每个请求（无论被代理还是被期望匹配），以及它给出或转发的每个响应。三种获取类型按从旧到新的顺序读取它们，并按作为请求体发送的请求 matcher 过滤：

| `type` | 返回内容 | `format` |
| --- | --- | --- |
| `RECORDED_EXPECTATIONS` | 每个被代理或转发的请求及其响应，以期望的形式 | `json`（默认），以及上面的代码格式 |
| `REQUESTS` | 每个收到的请求 | `json`（默认）、`log_entries`、`curl` |
| `REQUEST_RESPONSES` | 每个收到的请求及其响应 | `json`（默认）、`log_entries`、`har`、`curl` |

[把录制内容变成可复用的期望](#把录制内容变成可复用的期望)中的选项适用于 `RECORDED_EXPECTATIONS`。

### 获取录制的期望

<!-- tabs -->

**Java**

```java
Expectation[] recorded = mockServer.retrieveRecordedExpectations(
    request().withMethod("GET").withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const recorded = await mockServer.retrieveRecordedExpectations({ method: 'GET', path: '/inventory/.*' });
```

**Python**

```python
recorded = mock_server.retrieve_recorded_expectations(HttpRequest(method="GET", path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{
  "method": "GET",
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### 获取录制的请求

<!-- tabs -->

**Java**

```java
import org.mockserver.model.HttpRequest;

HttpRequest[] requests = mockServer.retrieveRecordedRequests(
    request().withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const requests = await mockServer.retrieveRecordedRequests({ path: '/inventory/.*' });
```

**Python**

```python
recorded_requests = mock_server.retrieve_recorded_requests(HttpRequest(path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### 获取请求及其响应

<!-- tabs -->

**Java**

```java
import org.mockserver.model.LogEventRequestAndResponse;

LogEventRequestAndResponse[] exchanges = mockServer.retrieveRecordedRequestsAndResponses(
    request().withPath("/inventory/.*")
);
```

**JavaScript**

```javascript
const exchanges = await mockServer.retrieveRecordedRequestsAndResponses({ path: '/inventory/.*' });
```

**Python**

```python
exchanges = mock_server.retrieve_recorded_requests_and_responses(HttpRequest(path="/inventory/.*"))
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{
  "path": "/inventory/.*"
}'
```

<!-- /tabs -->

### 以 HAR 获取

[HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) 文件可以在浏览器开发者工具和其他 HTTP 工具中打开：

<!-- tabs -->

**Java**

```java
String har = mockServer.retrieveRecordedRequestsAndResponses(
    request().withPath("/inventory/.*"),
    Format.HAR
);
```

**JavaScript**

```javascript
const har = await mockServer.retrieveRecordedRequestsAndResponsesAsHar({ path: '/inventory/.*' });
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -d '{
  "path": "/inventory/.*"
}' -o inventory.har
```

<!-- /tabs -->

[调试被代理的流量](debugging-proxied-traffic.md)介绍了如何使用这些内容：仪表盘、用于回放单个请求的 `curl` 命令，以及每种格式包含什么。
