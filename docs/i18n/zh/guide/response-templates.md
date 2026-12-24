# 响应模板

<!-- languages:begin -->
[English](../../../guide/response-templates.md) · [Русский](../../ru/guide/response-templates.md) · **中文** · [Español](../../es/guide/response-templates.md)
<!-- languages:end -->
<!-- translation of docs/guide/response-templates.md: d02a48986317 -->

固定响应对每个匹配的请求都给出相同的回答。**响应模板**（response template）在请求到达时才构造响应，因此一个期望（expectation）就能回显路径中的 id、
返回请求体中指明的客户、生成一个新的订单号，或者把 `Expires` 头设为一小时之后。本页介绍如何编写模板、如何在使用前测试它，
以及模板可以读取的所有值和辅助对象（helper）。

```mermaid
flowchart TD
    accTitle: mock-server 如何用响应模板作答
    R[GET /products/42 到达] --> M[带 httpResponseTemplate 的期望匹配]
    M --> T[用请求和辅助对象渲染模板]
    T --> P{输出是有效的响应吗？}
    P -->|是| S[发送它]
    P -->|否，或模板失败| E[返回 500 并附上原因]
```

示例模拟一家商店的商品与订单服务。

## 回显请求中的值

期望通过 `httpResponseTemplate` 用模板作答：一个 `templateType`（`MUSTACHE` 或 `VELOCITY`）和 `template`，
模板的输出是一个以 JSON 写成的响应。下面这个对任意编号的 `GET /products/{sku}` 作答，并把该编号放进响应体。
`{sku}` 段声明在 `pathParameters` 下，这使它的值可供模板使用：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpTemplate.template;

import org.mockserver.client.MockServerClient;
import org.mockserver.model.HttpTemplate;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/products/{sku}")
            .withPathParameter("sku", "[0-9]+")
    )
    .respond(template(HttpTemplate.TemplateType.MUSTACHE, """
        {
          'statusCode': 200,
          'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
        }"""));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'GET',
    path: '/products/{sku}',
    pathParameters: { sku: ['[0-9]+'] },
  },
  httpResponseTemplate: {
    templateType: 'MUSTACHE',
    template: `{
      'statusCode': 200,
      'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
    }`,
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpTemplate

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/products/{sku}", path_parameters={"sku": ["[0-9]+"]})
).respond(
    HttpTemplate(
        template_type="MUSTACHE",
        template="""{
          'statusCode': 200,
          'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
        }""",
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": {
    "method": "GET",
    "path": "/products/{sku}",
    "pathParameters": { "sku": ["[0-9]+"] }
  },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ 'statusCode': 200, 'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' } }"
  }
}
EOF
```

<!-- /tabs -->

现在每个商品编号都有自己的回答：

```bash
curl -s http://localhost:1080/products/42
```

```text
{
  "sku" : "42",
  "name" : "Product 42"
}
```

模板的输出可以像这里一样使用单引号，也可以使用双引号。写成 JSON 对象的 `body` 会作为 JSON 发送，带 `Content-Type: application/json`；
写成字符串的 `body` 则按该文本发送。

## 根据请求体构造响应

模板可以读取请求体、生成值并设置响应头。下面这个对 `POST /orders` 返回 `201`、一个新的订单 id、
一个根据客户端所用地址构造的 `Location` 头，以及取自 JSON 请求体的客户：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "POST", "path": "/orders" },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "#set($id = \"$uuid\"){ 'statusCode': 201, 'headers': { 'Location': [ '$request.baseUrl/orders/$id' ] }, 'body': { 'id': '$id', 'customer': '$jsonPath.find(\"$.customer\")', 'status': 'PENDING' } }"
  }
}
EOF
```

```bash
curl -i -X POST http://localhost:1080/orders -d '{"customer": "c-1001", "items": [{"sku": "42", "qty": 2}]}'
```

```text
HTTP/1.1 201 Created
Location: http://localhost:1080/orders/3da98b2a-77e8-496a-ba0e-0f958e0d186f
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 100

{
  "id" : "3da98b2a-77e8-496a-ba0e-0f958e0d186f",
  "customer" : "c-1001",
  "status" : "PENDING"
}
```

`#set($id = "$uuid")` 保存一个生成的 id，因此响应头和响应体带的是同一个；`#set($id = $uuid)` 保存的是生成器，
每次使用 `$id` 都会得到新的 id。`$jsonPath.find` 读取 JSON 请求体的一个值；要读取更多内容，用 `$json.parse($!request.body)` 解析请求体并遍历它
（[Velocity](#velocity)）。

## 选择引擎

两种引擎看到的请求和辅助对象相同。区别在于它们允许多少逻辑：

| | Mustache | Velocity |
| --- | --- | --- |
| 一个值 | `{{ request.path }}` | `$!request.path` |
| 缺失的值 | 渲染为空 | 按原样渲染（`$request.pth`），除非写成 `$!request.pth` |
| 条件 | 值已设置或为真时渲染的区段 | `#if`、`#elseif`、`#else` |
| 循环 | 遍历列表的区段 | `#foreach`，范围 `[1..5]` |
| 变量、算术 | 无 | `#set($total = $qty * $price)` |
| 带参数的辅助对象 | 参数是区段的内容：`{{#strings.uppercase}}abc{{/strings.uppercase}}` | 调用：`$strings.uppercase('abc')` |
| 转义 | `{{ }}` 转义 HTML（`<` 变成 `&lt;`）；`{{{ }}}` 不转义 | 无 |

只放置值的模板选 Mustache，需要判断或计算的模板选 Velocity。

`JAVASCRIPT` 类型的模板会被接受，但本服务器不运行 JavaScript：匹配到它的请求会得到 `500`，内容为
`JAVASCRIPT response template failed: JavaScript response templates require the GraalJS engine,
which is not on the classpath.` 请用 Mustache 或 Velocity 编写模板。

JavaScript 模板目前没有计划；如果你需要，请在 [Ideas](https://github.com/oxidestack/mock-server/discussions/categories/ideas) 中提出或开一个
[issue](https://github.com/oxidestack/mock-server/issues)。

## 使用前先测试模板

`PUT /mockserver/template/test` 针对一个示例请求渲染模板，而不创建期望，并告诉你输出了什么或在哪里失败。它使用与实际服务相同的引擎和限制，
不改变任何场景状态，也不在事件日志中留下痕迹。试一个带拼写错误的模板：

```bash
curl -s -X PUT http://localhost:1080/mockserver/template/test --data-binary @- <<'EOF'
{
  "templateType": "VELOCITY",
  "template": "{ 'statusCode': 200, 'body': 'stock for $!request.queryStringParameters.sku[0] in $request.heders.host[0]' }",
  "request": { "method": "GET", "path": "/stock", "queryStringParameters": { "sku": ["42"] } }
}
EOF
```

```text
{
  "templateType" : "VELOCITY",
  "actionType" : "RESPONSE_TEMPLATE",
  "durationMillis" : 0,
  "valid" : true,
  "renderedResponse" : {
    "statusCode" : 200,
    "body" : "stock for 42 in $request.heders.host[0]"
  },
  "warnings" : [ {
    "message" : "$request.heders.host[0] did not resolve, so it was rendered as written (write $!{...} where a missing value should render nothing)",
    "line" : 1,
    "column" : 83
  } ]
}
```

请求体接受 `templateType`、`template`、可选的 `request`（期望的 `httpRequest`；没有它时，模板看到的是 `GET /`），
以及可选的 `actionType`：`RESPONSE_TEMPLATE`（默认）或 `FORWARD_TEMPLATE`，后者用于构造要转发的请求的模板。
路径参数来自期望的匹配器，因此试运行中没有路径参数：测试时请把值作为查询参数或请求头给出。

| 响应字段 | 含义 |
| --- | --- |
| `valid` | 输出是有效的响应（转发模板则是请求）时为 `true` |
| `renderedResponse`、`renderedRequest` | 模板生成的内容 |
| `renderedOutput` | 输出无效时的原始输出；此时 `error.validationErrors` 说明原因 |
| `error` | 模板失败的原因：引擎的 `message`，以及引擎提供时的 `line` 和 `column`（Mustache 提供行号） |
| `warnings` | 没有使模板失败的可能错误：按原样渲染的 Velocity 引用、解析为空的 Mustache 变量（最多 20 条）、试运行不会应用的 `scenario.set` |
| `timedOut` | 模板超出时间限制时为 `true` |
| `...Truncated` | 文本被截断时为 `true`：消息截到 8 KB，警告截到 1 KB，输出截到 64 KB |

同时最多运行两次试运行；第三次会得到 `429`。开启[控制面认证](control-plane-auth.md)时，试运行需要有权修改期望的角色，
因为它会运行你发送的模板。[仪表盘](dashboard.md)在期望编辑器的模板步骤中运行同样的测试，使用服务器收到的某个请求；
MCP 工具 `test_template` 则为 AI 助手运行它。

## 把模板放在文件里

较长的模板放在单独的文件里更容易编辑。`templateFile` 用来代替 `template` 指名该文件；文件先从类路径根目录读取（[配置](configuration.md)），
再从文件系统读取，相对于服务器运行所在的目录。两者都设置时，使用 `template`。

```json
{
  "httpRequest": { "method": "GET", "path": "/orders/{id}", "pathParameters": { "id": ["[0-9]+"] } },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "templateFile": "templates/order.vm"
  }
}
```

在服务器启动时加载的 JSON 文件中（[初始化期望](initializing-expectations.md)），内联写的模板是一个 JSON 字符串：其中的换行写成 `\n`。
`templateFile` 能让这类模板保持可读。

### 对响应体文件做模板渲染

响应体是文件（`"type": "FILE"`）的响应，可以把该文件作为模板渲染：在 body 中加上 `templateType`。
状态码和响应头保持原样；只渲染文件的内容。

```json
{
  "httpRequest": { "method": "GET", "path": "/orders/1001/receipt" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "type": "FILE",
      "filePath": "responses/receipt.json",
      "templateType": "MUSTACHE",
      "contentType": "application/json"
    }
  }
}
```

如果 `responses/receipt.json` 的内容是 `{ "order": "{{ request.path }}" }`，请求得到的是
`{ "order": "/orders/1001/receipt" }`。

### 根据请求选择文件

再加上 `"templatedFilePath": true`，文件路径本身也成为模板，用同一个引擎渲染，因此一个期望可以按请求提供不同的文件。
`GET /customers/alice` 得到 `responses/alice.json`：

```json
{
  "httpRequest": {
    "method": "GET",
    "path": "/customers/{name}",
    "pathParameters": { "name": ["[a-z0-9_-]+"] }
  },
  "httpResponse": {
    "body": {
      "type": "FILE",
      "filePath": "responses/{{ request.pathParameters.name.0 }}.json",
      "templateType": "MUSTACHE",
      "templatedFilePath": true,
      "contentType": "application/json"
    }
  }
}
```

在 Velocity 中，把路径写成 `responses/$!{request.pathParameters['name'][0]}.json`：花括号让表达式在 `.json` 之前结束。
在 Java 中是 `FileBody.file(path, MediaType.APPLICATION_JSON, TemplateType.MUSTACHE)
.withTemplatedFilePath(true)`；在 Python 中是 `Body.file(..., templated_file_path=True)`；在 JavaScript 中是 `templatedFilePath` 字段。

由于路径的一部分来自请求，服务器把它限制在一个目录之内：`filePath` 中第一个模板表达式之前的固定部分，取到其最后一个 `/`（上面是 `responses/`）。
以表达式开头，或者在表达式前只有 `/`、`./` 或 `C:/` 这样的盘符的路径会被拒绝。由请求提供的部分在以下情况下会被拒绝：

- 含有 `.` 或 `..` 段，以 `/` 开头，或含有空段（`//`）；
- 含有 `\`、`:` 或 `%`（Windows 路径、盘符、编码后的路径穿越）；
- 含有控制字符或行分隔字符；
- 通过符号链接指向该目录之外的文件。

被拒绝的路径，以及渲染后文件不存在的路径，都会得到 `500`；路径只记录在服务器端。
没有 `templatedFilePath` 时，`filePath` 按原样使用，即使其中含有 `{{` 或 `$`。使用模板化路径也会对文件内容做模板渲染，所以请用于文本文件。

文件响应体由一个专属的小线程池读取，所以慢磁盘只会拖慢这些响应。当等待中的读取超过 1000 个时，再来的一个会得到 `503` 和 `Retry-After: 1`，
并计入指标 `mock_server_overload_rejections`，其中 `reason="file_bodies"`。

## 用参数复用模板

模板可以携带 `parameters`，这是一个 JSON 对象，模板以 `parameters` 读取它。同一份模板文本于是可以服务多个期望，每个期望有各自的值。
值可以是文本、数字、布尔值、列表或对象。

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "GET", "path": "/promotions" },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ 'statusCode': 200, 'body': '{{ parameters.banner }}: {{#parameters.skus}}{{.}}{{^-last}}, {{/-last}}{{/parameters.skus}}' }",
    "parameters": { "banner": "Winter sale", "skus": ["42", "7"] }
  }
}
EOF
```

```bash
curl -s http://localhost:1080/promotions; echo
```

```text
Winter sale: 42, 7
```

Velocity 以 `$parameters.banner` 和 `$parameters.skus[0]` 读取它们。没有参数的模板没有 `parameters` 变量：
在 Velocity 中，缺失的值应渲染为空时请写 `$!parameters.banner`。模板不能修改自己的参数。参数在响应模板、转发模板、
被覆盖的转发的响应模板以及 webhook 模板中都有效。在 Java 中用 `.withParameter("banner", "Winter
sale")` 或 `.withParameters(map)` 设置；在 Python 中用 `parameters` 或 `with_parameter`；在 JavaScript 中用 `parameters` 字段。

## 模板必须生成什么

响应模板的输出是 JSON 形式的响应：期望的 `httpResponse` 的各个字段，例如 `statusCode`、`reasonPhrase`、`headers`、`cookies`、`body` 和 `delay`。
转发模板（`httpForwardTemplate`，[转发](creating-expectations.md)）以同样的方式生成请求：`method`、`path`、`headers`、`body` 以及 `httpRequest` 的其余字段。

当响应是流时，模板同样会渲染：带 `templateType` 的 `httpSseResponse` 或 `httpWebSocketResponse` 会针对请求渲染每个事件或消息，
gRPC 流式响应会渲染其中设置了模板的每条消息（[创建期望](creating-expectations.md)）。Webhook 和
[响应前后的动作](before-and-after-actions.md)用同样的引擎渲染它们的请求。

## 模板失败时

模板在无法解析、抛出异常、超出时间限制，或生成的输出不是有效响应时失败。请求随后得到 `500`，带有响应头 `x-mockserver-template-error: true`，
以及一段文本响应体，其中指出引擎并说明出了什么问题：

```text
MUSTACHE response template rendered output that is not a valid response: 1 error:
 - $.statusCode: string found, integer expected
```

解析或运行失败会给出引擎的消息，以及（如果引擎知道）问题在你模板中的位置：`at template
line 1, column 27`。日志会记录每次失败。

响应体可能引用模板的部分内容。如果你的 mock 的调用方不应看到它，请用 `templateFailureAsServerError=false` 启动服务器（[配置](configuration.md)）：
失败的响应模板随后得到 `404`，就像没有任何期望匹配一样；失败的转发模板得到 `502`。

**时间限制。** Velocity 模板在 `velocityTemplateExecutionTimeout` 毫秒后被停止（默认 `5000`；`0` 表示不限），
在每次 `#foreach` 迭代、宏调用、`#parse`、`#evaluate` 和 `#define` 块处检查。模板内部一次耗时很长的调用无法在中途停止，
而 Mustache 自身没有循环，因此没有限制（[配置](configuration.md)）。

## 参考

### 请求

每个模板都以 `request` 看到请求：

| 字段 | Mustache | Velocity | 说明 |
| --- | --- | --- | --- |
| 方法 | `{{ request.method }}` | `$!request.method` | |
| 路径 | `{{ request.path }}` | `$!request.path` | |
| 路径参数 | `{{ request.pathParameters.sku.0 }}` | `$!request.pathParameters.sku[0]` | 声明在匹配器的 `pathParameters` 中 |
| 路径正则分组 | `{{ request.pathGroups.1 }}` | `$!request.pathGroups[1]` | 路径匹配器是带分组的正则表达式时；`0` 是整个匹配 |
| 命名正则分组 | `{{ request.namedPathGroups.sku }}` | `$!request.namedPathGroups.sku` | 路径匹配器中的 `(?<sku>[0-9]+)` |
| 查询参数 | `{{ request.queryStringParameters.currency.0 }}` | `$!request.queryStringParameters.currency[0]` | |
| 请求头 | `{{ request.headers.host.0 }}` | `$!request.headers.host[0]` | 请求头名称不区分大小写；其他名称须完全一致 |
| cookie | `{{ request.cookies.session }}` | `$!request.cookies.session` | 每个名称一个值 |
| 请求体 | `{{ request.body }}` | `$!request.body` | 作为文本的请求体；二进制请求体为 base64 |
| base64 请求体 | `{{ request.bodyAsBase64 }}` | `$!request.bodyAsBase64` | 没有请求体时为空 |
| 表单字段 | `{{ request.formData.name.0 }}` | `$!request.formData.name[0]` | `application/x-www-form-urlencoded` 请求体 |
| multipart 部分 | `{{ request.parts.file.0.filename }}` | `$!request.parts.file[0].filename` | `multipart/form-data` 请求体 |
| 协议方案 | `{{ request.scheme }}` | `$!request.scheme` | TLS 上为 `https`，否则为 `http` |
| 主机、端口 | `{{ request.host }}`、`{{ request.port }}` | `$!request.host`、`$!request.port` | 来自 `Host` 头（HTTP/2 和 3 中是 `:authority`）；否则为本地地址 |
| 基础 URL | `{{ request.baseUrl }}` | `$!request.baseUrl` | 协议方案和 authority，例如 `http://shop.example.com` |
| 是否安全 | `{{ request.secure }}` | `$!request.secure` | TLS 上为 `true` |
| keep-alive | `{{ request.keepAlive }}` | `$!request.keepAlive` | |
| 远程地址 | `{{ request.remoteAddress }}` | `$!request.remoteAddress` | TCP 对端 |
| 客户端证书 | `{{ request.clientCertificateChain }}` | `$!request.clientCertificateChain` | 双向 TLS 时；每个证书都有 `issuerDistinguishedName`、`subjectDistinguishedName`、`serialNumber`、`signatureAlgorithmName`、`certificate` |
| 请求 id | `{{ request.id }}` | `$!request.id` | 服务器记录该请求时使用的 id |

- `host`、`port` 和 `baseUrl` 来自客户端设置的 `Host` 头：它们是客户端输入。
  `X-Forwarded-Host` 和 `X-Forwarded-Proto` 不会被读取，所以在终止 TLS 的代理之后，协议方案是 `http`。
- multipart 部分有 `name`、`filename`、`contentType`、`headers`、`body` 和 `bodyAsBase64`；名称可以重复。
  超过 10 MiB 的表单或 multipart 请求体、超过 1000 个表单字段或超过 100 个部分，会得到空的 map 和一条记录在日志中的警告，试运行会报告它；无法解码的请求体也是如此。
- 不带 `Content-Type` 发送且不是有效 UTF-8 的请求体按 base64 给出；发送 `charset` 才能以文本接收。
- 只有当模板读取这些字段时，服务器才会去计算它们。

`headers`、`pathParameters`、`queryStringParameters` 和 `formData` 这几个 map 每个名称保存一个值列表；`cookies` 保存一个值。
除了按名称查找，每个 map 还有 `entrySet`（带 `key` 和 `value` 的条目）、`values` 和 `keySet`：

```text
{{#request.headers.entrySet}}{{ key }}={{ value.0 }} {{/request.headers.entrySet}}
#foreach($name in $request.headers.keySet())$name #end
```

### 生成的值

| 变量 | 值 |
| --- | --- |
| `now_iso_8601` | 时间，形如 `2026-12-01T22:02:38.385516Z` |
| `now_epoch` | 时间，自 1970 年起的秒数 |
| `now_rfc_1123` | 时间，形如 `Tue, 1 Dec 2026 22:02:38 GMT` |
| `uuid` | 随机 UUID |
| `rand_int_10`、`rand_int_100` | 从 `0` 到 `9`，或到 `99` 的随机整数 |
| `rand_bytes_16`、`_32`、`_64`、`_128` | 相应数量的随机字节，base64 编码 |
| `hostname` | 环境变量 `HOSTNAME`，否则为机器名 |

每次使用都会得到新值。在 Velocity 中，`#set($id = "$uuid")` 保存一个值以便使用两次。时间来自服务器的时钟，测试可以冻结或拨动它（[时钟控制](clock-control.md)）。
`hostname` 是服务器的内部名称，例如 pod 名称：调用该期望的每个人都能看到它。

### 辅助对象

辅助对象是带方法的对象，在两种引擎中相同。Velocity 用参数调用方法：`$strings.uppercase('abc')`。Mustache 按名称调用不带参数的方法，`{{ dates.rfc1123 }}`；
辅助对象需要一个值时，从区段中读取，见下文。

#### `strings`

| 方法 | 结果 |
| --- | --- |
| `trim(s)`、`capitalize(s)`、`uppercase(s)`、`lowercase(s)` | `capitalize('hello')` → `Hello` |
| `urlEncode(s)`、`urlDecode(s)` | `urlEncode('a=b')` → `a%3Db` |
| `base64Encode(s)`、`base64Decode(s)` | `base64Encode('hello')` → `aGVsbG8=` |
| `substringBefore(s, sep)`、`substringAfter(s, sep)` | `substringAfter('a-b', '-')` → `b` |
| `length(s)`、`contains(s, part)` | `contains('hello', 'ell')` → `true` |
| `replace(s, target, replacement)` | `replace('hello', 'l', 'r')` → `herro` |

#### `jsonTransform`

处理 JSON 文本，例如 `$!request.body`。

| 方法 | 结果 |
| --- | --- |
| `merge(a, b)` | `merge('{"a":1}', '{"b":2}')` → `{"a":1,"b":2}`；`b` 的字段优先 |
| `field(json, name)` | `field('{"name":"test"}', 'name')` → `test` |
| `remove(json, name)` | `remove('{"a":1,"b":2}', 'a')` → `{"b":2}` |
| `arrayAdd(array, element)` | `arrayAdd('[1,2]', '3')` → `[1,2,3]` |
| `sort(array, field)` | `sort('[{"n":"b"},{"n":"a"}]', 'n')` → `[{"n":"a"},{"n":"b"}]` |
| `size(array)` | `size('[1,2,3]')` → `3` |
| `prettyPrint(json)` | 带缩进的 JSON |

#### `dates`

来自服务器时钟的当前时间，或者你传入的日期。不带日期时，方法针对当前时间，使用 UTC，并返回文本：

| 方法 | 结果 |
| --- | --- |
| `format(pattern)` | 以某个模式（`yyyy-MM-dd`）表示的当前时间，或 `iso`、`rfc1123`、`epochSeconds`、`epochMillis` |
| `plusSeconds(n)`、`plusMinutes(n)`、`plusHours(n)`、`plusDays(n)` 以及 `minus` 方法 | 偏移后的当前时间，ISO-8601 格式 |
| `epochSeconds()`、`epochMillis()`、`epochSecondsPlus(n)`、`epochSecondsMinus(n)` | 以 epoch 数值表示的当前时间 |
| `rfc1123()` | HTTP 日期格式的当前时间，用于 `Expires` 或 `Last-Modified` |

下面这些接受日期并返回日期，日期有自己的方法，因此调用可以链式进行：
`$dates.parse($!request.headers.date[0]).plusDays(1).startOfDay().rfc1123()`。

| 方法 | 示例 |
| --- | --- |
| `now()`、`now(zone)` | `$dates.now('Europe/London').format('HH:mm')` |
| `parse(date)`、`parse(text, pattern)`、`parse(text, pattern, zone)` | `parse('21/10/2026', 'dd/MM/yyyy')` → `2026-10-21T00:00:00Z` |
| `format(date, pattern)`、`format(date, pattern, zone)` | `format('2026-10-21T15:04:05Z', 'HH:mm', 'America/New_York')` → `11:04` |
| `offset(date, amount)` | `offset('2026-10-21T15:04:05Z', '-2 hours')` → `2026-10-21T13:04:05Z`；也支持 `P1D` 这样的时间段 |
| `truncate(date, truncation)` | `truncate('2026-10-21T15:04:05Z', 'firstDayOfNextMonth')` → `2026-11-01T00:00:00Z` |
| `withZone(date, zone)` | `withZone('2026-10-21T15:04:05Z', 'Asia/Tokyo')` → `2026-10-22T00:04:05+09:00` |
| `rfc1123(date)` | `rfc1123('2026-10-01T09:00:00Z')` → `Thu, 01 Oct 2026 09:00:00 GMT` |
| `epochSeconds(date)`、`epochMillis(date)` | `epochSeconds('2026-10-21T15:04:05Z')` → `1792595045` |

返回的日期拥有 `plusSeconds` … `plusYears` 和 `minus` 方法、`offset`、截断方法
`startOfSecond`、`startOfMinute`、`startOfHour`、`startOfDay`、`firstDayOfMonth`、`lastDayOfMonth`、
`firstDayOfNextMonth`、`firstDayOfYear`、`lastDayOfYear`、`firstDayOfNextYear` 和 `truncate(name)`，以及输出方法
`format`、`iso`、`rfc1123`、`epochSeconds`、`epochMillis`、`withZone`、`isBefore` 和 `isAfter`。

- 日期可以是 ISO-8601 文本（`2026-10-21T15:04:05Z`、`2026-10-21`；没有偏移量时按 UTC 读取）、RFC 1123 文本、
  epoch 秒或毫秒（小于 100,000,000,000 的是秒），或 `now`。其他文本需要它的
  [模式](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/time/format/DateTimeFormatter.html#patterns)，
  并且必须是真实存在的日期：`2026-02-30` 会失败。
- 时区可以是地区（`Europe/London`）、偏移量（`+01:00`）或 `UTC`。月份偏移超过月末时给出该月最后一天：1 月 31 日加一个月是 2 月 28 日。月份和星期名称是英文。
- 空的或无效的日期、模式、时区、偏移量或截断会使模板失败，消息中会列出可接受的内容。

Mustache 链式调用不带参数的方法，`{{ dates.now.startOfDay.rfc1123 }}`，并通过 `dates.render` 区段传递带选项的日期：
先是日期，然后是用 `|` 分隔的选项，按顺序应用，`format=` 放在最后：

```text
{{#dates.render}}now|offset=1 hours|format=rfc1123{{/dates.render}}
{{#dates.render}}2026-10-21T15:04:05Z|truncate=firstDayOfMonth|offset=-1 days{{/dates.render}}
```

选项有 `pattern=`（日期的书写方式）、`zone=`、`offset=`、`truncate=` 和 `format=`。第二行渲染出 `2026-09-30T00:00:00Z`，即上个月的最后一天。
渲染进该区段的值中含有 `|` 会使模板失败。

#### `calc`

| 方法 | 结果 |
| --- | --- |
| `randomInt(min, max)` | 从 `min` 到 `max` 的整数，两端都包含 |
| `randomDouble()`、`randomDouble(min, max)` | 从 `0.0` 到 `1.0` 的小数，或在给定范围内 |
| `abs(n)`、`min(a, b)`、`max(a, b)` | `max(3, 7)` → `7` |
| `round(n, places)`、`ceil(n)`、`floor(n)` | `round(3.14159, 2)` → `3.14`；`ceil(3.1)` → `4.0` |
| `format(n, pattern)` | `format(1234.5, '#,##0.00')` → `1,234.50` |

#### `faker`

来自 [DataFaker](https://www.datafaker.net/documentation/providers/) 的逼真的假数据：姓名、地址、互联网、公司、金融等等。

| Velocity | Mustache |
| --- | --- |
| `$faker.name().fullName()` | `{{ faker.name.fullName }}` |
| `$faker.internet().emailAddress()` | `{{ faker.internet.emailAddress }}` |
| `$faker.address().city()` | `{{ faker.address.city }}` |
| `$faker.number().numberBetween(1, 100)` | — |
| `$faker.locale('de-DE').name().fullName()` | `{{ faker.locale.de-DE.name.fullName }}` |

区域设置（locale）是语言（`de`），或语言加国家（`de-DE`、`pt-BR`）。没有数据的国家回退到其语言；没有数据的语言给出英文并记录一条警告，
所以取自 `Accept-Language` 的区域设置是安全的。`templateFakerSeed`（[配置](configuration.md)）让每次运行的值保持重复。

#### `crypto`、`regex`、`html`

| 方法 | 结果 |
| --- | --- |
| `crypto.md5(s)`、`sha1(s)`、`sha256(s)`、`sha512(s)` | 摘要，小写十六进制：`sha256('hello')` → `2cf24dba5f…9824` |
| `crypto.hmacSha256(key, data)` | 签名，小写十六进制 |
| `regex.matches(s, pattern)` | 模式在任意位置匹配时为 `true` |
| `regex.replaceAll(s, pattern, replacement)` | `replaceAll('foo123bar', '[0-9]+', 'NUM')` → `fooNUMbar`；`$1` 引用分组 |
| `regex.group(s, pattern, n)` | 第一个匹配的第 `n` 组：`group('user-42', 'user-([0-9]+)', 1)` → `42`；没有匹配时为空 |
| `html.escape(s)`、`html.unescape(s)` | `escape('<a> & <b>')` → `&lt;a&gt; &amp; &lt;b&gt;` |

这些方法带参数，因此适用于 Velocity。

#### `csv`、`xpath`、`yaml`

| 方法 | 结果 |
| --- | --- |
| `csv.parse(text)` | 字段的行：`parse('a,b\n1,2')` → `[[a, b], [1, 2]]` |
| `csv.row(list)` | 一行，需要时加引号：`row(['a', 'b,c'])` → `a,"b,c"` |
| `xpath.evaluate(xml, expression)` | `evaluate('<o><id>42</id></o>', '/o/id')` → `42`；两者之一无效时为空 |
| `xpath.formatXml(xml)` | 以两个空格缩进的 XML |
| `yaml.toJson(yaml)` | `toJson('name: Bob')` → `{"name":"Bob"}` |
| `yaml.parse(yaml, field)` | 顶层字段：`parse('name: Bob', 'name')` → `Bob`；对象或列表以 JSON 给出 |

XML 解析器拒绝 DOCTYPE 和外部实体。对于不是良构（well-formed）的文本、嵌套超过 256 层，或输出超过输入的四倍（且超过 64 KiB），
`formatXml` 会使模板失败。在 Mustache 中，`{{#xpath.formatXml}}{{{ request.body }}}{{/xpath.formatXml}}`，使用三重花括号，避免请求体先被转义。

#### `lists`

| 方法 | 结果 |
| --- | --- |
| `pickRandom(a, b, …)` 或 `pickRandom(list)` | 随机取一个值 |
| `array(a, b, …)` | 这些值组成的列表 |
| `arrayJoin(separator, a, b, …)` 或 `arrayJoin(separator, list)` | `arrayJoin(', ', $lists.array('a', 'b'))` → `a, b` |
| `range(from, to)` | `range(1, 3)` → `[1, 2, 3]`；`range(3, 1)` 倒数；边界可以是来自请求的文本 |

列表最多有 10,000 个值。在 Mustache 中，值是区段的内容，用 `|` 分隔：
`{{#lists.pickRandom}}red|green|blue{{/lists.pickRandom}}`、`{{#lists.arrayJoin}}, |a|b|c{{/lists.arrayJoin}}`（分隔符在前），
范围写在名称中：`{{#lists.range.1.5}}{{.}}{{/lists.range.1.5}}`。

#### `jwt`

`$jwt.generate()` 给出一个由服务器生成的密钥以 RS256 签名的 JWT，带有 subject、issuer、audience 和有效时间；
`$jwt.generate({'sub': 'c-1001'})` 设置你自己的 claim。`$jwt.jwks()` 给出用于验证它的密钥集。在 Mustache 中，`{{ jwt }}` 是令牌，`{{{ jwt.jwks }}}` 是密钥集。

#### `systemValue`

读取环境变量 `systemValue.env('APP_REGION')`，或系统属性 `systemValue.property('app.version')`；在 Mustache 中是
`{{#systemValue.env}}APP_REGION{{/systemValue.env}}`。只有 `templateSystemValueAllowList`（[配置](configuration.md)）中的名称会被读取，
可以是精确名称，也可以是以 `*` 结尾的前缀；该列表默认为空，任何其他名称都给出空值（并记录一条警告）。服务器自己的设置（`mockserver.*`、`MOCKSERVER_*`）
和 `javax.net.ssl` 的密码永远不会被读取。任何能创建期望、调用它或读取日志的人都能看到列出的值：切勿列出机密。

#### `scenario`

`$scenario.get('Order1001')` 读取场景的状态或捕获的值，`$scenario.set('Order1001', 'Paid')` 推进场景，`$scenario.matches('Order1001', 'Paid')` 测试它；
Mustache 有 `{{#scenario.get}}Order1001{{/scenario.get}}`（[有状态场景](stateful-scenarios.md)）。

#### `ext`

不可用：`ext` 下的辅助对象来自扩展，而扩展是 Java 类，本服务器不加载任何扩展（[差异](../../../divergences.md)）。

### Mustache

- `{{ name }}` 渲染一个值，做 HTML 转义；`{{{ name }}}` 按原样渲染。无法解析的名称渲染为空。
- `{{#name}} … {{/name}}` 是**区段**：对列表，每个元素渲染一次，元素作为上下文；对 `false`、空值或缺失的名称，完全不渲染；
  对其他任何值，渲染一次，以它为上下文。
- `{{^name}} … {{/name}}` 是**反向区段**：当名称缺失、为 false、为空或是空列表时渲染。
- 在列表内部：`{{.}}` 或 `{{ this }}` 是元素，`-first` 和 `-last` 在第一个和最后一个元素上为真，`-index` 从 `1` 开始计数。
- `{{#jsonPath}}$.items{{/jsonPath}}` 对 JSON 请求体求值一个 [JsonPath](https://github.com/json-path/JsonPath)；
  接下来的 `{{ jsonPathResult }}` 渲染单个结果，`{{#jsonPathResult}} … {{/jsonPathResult}}` 遍历列表。
- `{{#xPath}}/order/id{{/xPath}}` 渲染对 XML 请求体求值 XPath 得到的文本。

对于请求体 `{"customer": "c-1001", "items": [{"sku": "42", "qty": 2}, {"sku": "7", "qty": 1}]}`，这一行渲染出
`42x2, 7x1 for c-1001`：

```text
{{#jsonPath}}$.items{{/jsonPath}}{{#jsonPathResult}}{{sku}}x{{qty}}{{^-last}}, {{/-last}}{{/jsonPathResult}} for {{#jsonPath}}$.customer{{/jsonPath}}{{jsonPathResult}}
```

### Velocity

- `$name` 渲染一个值，无法解析的引用按原样渲染；`$!name` 把它渲染为空。
  `${name}` 和 `$!{name}` 在后面紧跟文本的地方结束名称。
- `#set($total = $qty * $price)` 设置变量；`+ - * / %` 是算术运算符。
- `#if(cond) … #elseif(cond) … #else … #end`，可用 `==`、`!=`、`<`、`>`、`&&`、`||` 和 `!`。
- `#foreach($item in $list) … #end`；其中可用 `$foreach.hasNext`、`$foreach.count`（从 1 起）和 `$foreach.index`（从 0 起）。`[1..5]` 是范围。
- `$jsonPath.find('$.customer')` 和 `$xPath.find('/order/id')` 读取请求体的一个值；路径或表达式不匹配时为空。
- 工具：`$json.parse(text)` 和 `$xml.parse(text)`（配合 `$xml.find(xpath)`）把请求体解析后便于遍历，
  `$math`（`$math.pow(2, 3)`、`$math.max(3, 10)`）、`$number.format('#0.0', $n)`、`$esc.html(s)`、
  `$display.truncate(s, n)`、`$collection` 和 `$date`。

下面这个模板对订单的每个商品输出一行，没有商品时返回 `400`：

```text
#set($order = $json.parse($!request.body))
#if($order.items.size() > 0)
{ 'statusCode': 200, 'body': '#foreach($item in $order.items)$item.sku x $item.qty#if($foreach.hasNext), #end#end' }
#else
{ 'statusCode': 400, 'body': 'an order needs at least one item' }
#end
```

### 安全

模板是任何能创建期望的人都可以发送的代码。它无法触及服务器内部：`velocityDisallowClassLoading` 默认为 `true`，设为 `false` 时服务器会发出警告并让 Velocity 模板继续运行在沙箱中，
因为没有可加载的 Java 类。`velocityDisallowedText` 和 `mustacheDisallowedText` 会拒绝包含你指定文本的模板
（[配置](configuration.md)）。
环境变量和系统属性无法触及，除非通过 [`systemValue`](#systemvalue)。若要彻底阻止不受信任的调用方创建模板化的期望，请开启[控制面认证](control-plane-auth.md)。

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 把一个请求中的值带入之后的模板 | [有状态场景](stateful-scenarios.md) |
| 在作答之前或之后发送一个由模板构造的请求 | [响应前后的动作](before-and-after-actions.md) |
| 冻结模板所见的时间 | [时钟控制](clock-control.md) |
| 设置时间限制和辅助对象的设置 | [配置](configuration.md) |
