# OpenAPI

<!-- languages:begin -->
[English](../../../guide/openapi.md) · [Русский](../../ru/guide/openapi.md) · **中文** · [Español](../../es/guide/openapi.md)
<!-- languages:end -->
<!-- translation of docs/guide/openapi.md: 2ffb516d804a -->

当服务由 OpenAPI 规范描述时，你无需编写它的期望：把规范交给服务器，它会为每个操作创建一个期望，用规范中的示例或根据其模式生成的值来应答。同一份规范随后还能检查你的代码发送了什么，并测试真实服务是否仍然遵守它。SOAP 服务的 WSDL 为 SOAP 提供同样的起点。

```mermaid
flowchart TD
    accTitle: mock-server 如何处理 OpenAPI 规范
    S[orders.yaml] --> E[PUT /mockserver/openapi：每个操作一个期望]
    S --> V[请求匹配器：按操作验证、检索、清除]
    S --> C[PUT /mockserver/contractTest：测试运行中的服务]
    E --> A[GET /orders/1001 以示例应答]
```

示例使用一个小型订单服务的规范。它有两个操作：带两个命名示例的 `getOrder`，以及没有示例的 `createOrder`。

## 根据规范模拟服务

把规范保存为 `orders.yaml`，并作为 `specUrlOrPayload` 发送到 `PUT /mockserver/openapi`：

<!-- tabs -->

**Java**

```java
import static org.mockserver.mock.OpenAPIExpectation.openAPIExpectation;

import java.nio.file.Files;
import java.nio.file.Path;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.upsert(openAPIExpectation(Files.readString(Path.of("orders.yaml"))));
```

**JavaScript**

```javascript
const fs = require('fs');
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.openAPIExpectation({ specUrlOrPayload: fs.readFileSync('orders.yaml', 'utf8') });
```

**Python**

```python
from pathlib import Path

from mockserver import MockServerClient, OpenAPIExpectation

mock_server = MockServerClient("localhost", 1080)

mock_server.open_api_expectation(OpenAPIExpectation(spec_url_or_payload=Path("orders.yaml").read_text()))
```

**REST API**

```bash status=201
cat > orders.yaml <<'EOF'
openapi: 3.0.3
info:
  title: Orders
  version: "1.0"
paths:
  /orders/{orderId}:
    get:
      operationId: getOrder
      parameters:
        - { name: orderId, in: path, required: true, schema: { type: string } }
      responses:
        "200":
          description: the order
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
              examples:
                pending: { value: { id: "1001", status: PENDING } }
                shipped: { value: { id: "1001", status: SHIPPED } }
        "404":
          description: no such order
  /orders:
    post:
      operationId: createOrder
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [customer]
              properties:
                customer: { type: string }
      responses:
        "201":
          description: the new order
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
components:
  schemas:
    Order:
      type: object
      required: [id, status]
      properties:
        id: { type: string }
        status: { type: string, enum: [PENDING, PAID, SHIPPED] }
EOF
jq -n --rawfile spec orders.yaml '{ specUrlOrPayload: $spec }' \
  | curl -i -X PUT http://localhost:1080/mockserver/openapi --data-binary @-
```

<!-- /tabs -->

服务器返回 `201 Created`，附带它创建的两个期望。现在每个订单都得到第一个示例：

```bash
curl -s http://localhost:1080/orders/1001; echo
```

```text
{
  "id" : "1001",
  "status" : "PENDING"
}
```

`createOrder` 没有示例，所以它的响应体根据模式生成：每个字符串一个占位符，枚举取第一个值，数字取 `0`：

```bash
curl -s -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"customer": "c-1001"}'; echo
```

```text
{
  "id" : "some_string_value",
  "status" : "PENDING"
}
```

每个期望都按操作本身进行匹配，所以规范不允许的请求不会被匹配。缺少必填 `customer` 的新订单得到 `404`：

```bash status=404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"items": []}'
```

### 规范的来源

`specUrlOrPayload` 接受 YAML 或 JSON 格式的规范，形式可以是以下任一种：

| 形式 | 示例 |
| --- | --- |
| 文本本身，YAML 或 JSON，作为字符串 | `"openapi: 3.0.3\ninfo: ..."` |
| JSON 对象 | `{"openapi": "3.0.3", "info": {...}}` |
| `http` 或 `https` URL，带或不带 `.yaml`、`.json` 后缀 | `https://api.example.com/v3/api-docs` |
| 服务器所在机器上的文件 URL 或路径 | `file:/specs/orders.yaml`, `/specs/orders.yaml` |
| class path 位置，在 `mockServer.classPath` 的根下 | `specs/orders.yaml` |

URL 或路径由服务器读取，而不是由客户端读取：在容器中，文件必须挂载进去。class path 位置在启动属性 `mockServer.classPath`（`MOCK_SERVER_CLASS_PATH`）中依次查找目录和 jar，然后是文件系统（[配置](configuration.md)）。

支持 OpenAPI 3.0 和 3.1，3.1 按其自身的构造读取：`$ref` 的同级关键字、作为列表的 `type`（`type: [string, "null"]`）以及顶层的 `webhooks`。

## 为每个操作选择响应

`operationsAndResponses` 指明要模拟哪些操作以及使用哪个响应。它的键是 `operationId`；值是状态码（`"200"`、`"404"`、`"default"`），或带有 `statusCode` 和要应答的 `exampleName` 的对象。未列出的操作会被略去。要让每个订单都以 `shipped` 示例应答：

```bash status=201
jq -n --rawfile spec orders.yaml \
  '{ specUrlOrPayload: $spec, operationsAndResponses: { getOrder: { statusCode: "200", exampleName: "shipped" } } }' \
  | curl -i -X PUT http://localhost:1080/mockserver/openapi --data-binary @-
```

```bash
curl -s http://localhost:1080/orders/1001; echo
```

```text
{
  "id" : "1001",
  "status" : "SHIPPED"
}
```

这次导入替换了第一次，所以 `createOrder` 不再被模拟（[再次导入](#规范变化时再次导入)）。若设为 `"getOrder": "404"`，每个订单都会是未知的。

没有 `operationsAndResponses` 时，每个操作都被模拟，各自使用规范中的第一个响应及该响应的第一个示例。响应头同样根据其模式生成。

在 Java 中用 `openAPIExpectation(spec, Map.of("getOrder", "404"))` 或 `.withOperationsAndResponses(map)`；在 Python 中用 `OpenAPIExpectation(spec_url_or_payload=..., operations_and_responses={...})`；在 JavaScript 中用 `operationsAndResponses` 字段。

`contextPathPrefix`（Java 中为 `withContextPathPrefix`）把操作放在某个前缀之下：使用 `/api/v1` 时，`getOrder` 应答 `GET /api/v1/orders/1001`。

## 规范变化时再次导入

再次导入之前导入过的规范（来自同一个 URL 或文件）会更新其期望而不是添加副本，因此构建可以在每次运行时导入：

- 仍在规范中的操作用新的响应更新；
- 新操作被添加；
- 已不在规范中、或不再被 `operationsAndResponses` 选中的操作被移除；
- 其他所有期望保持不变。

每个生成的期望的 id 是 `openapi:<spec>:<operationId>`，其中 `<spec>` 是规范标题的小写形式（字母和数字以外的字符换成 `_`），再加 `_` 和按所给形式计算的规范 SHA-256 的 16 位十六进制数字：即其 URL 或路径，或内联发送的文本。本页的 `getOrder` 是 `openapi:orders_6143d3e892dfd0f2:getOrder`。因此，文本发生变化的内联规范是一份新规范，它的期望会添加在旧期望旁边；要原地更新，请通过 URL 或文件发送。

## 规范有问题时

无法读取的规范（YAML 或 JSON 语法错误，或不存在的 URL、文件或 class path 位置）会被以 `400` 拒绝，并指出位置：

```text
Unable to load API spec, 1 problem found:

  syntax error (1):
    - line 3, column 1: while scanning for the next token
      found character '\t(TAB)' that cannot start any token. (Do not use \t(TAB) for indentation)
       in 'reader', line 3, column 1:
          	title: x
          ^
      hint: YAML does not allow tabs for indentation: replace each tab with spaces
```

可以读取但违反 OpenAPI 规则的规范（未解析的 `$ref`、类型错误的值、缺少必填字段、重复的 `operationId`，或不以 `/` 开头的路径）仍会加载。服务器把其问题记为 `WARN`，`201` 带有头 `x-mockserver-openapi-load-problems`，其值为问题数。加上 `includeLoadProblems=true` 即可获取它们：响应体随即为 `{"expectations": [...], "loadProblems": [...]}`。

```bash status=201
sed 's|#/components/schemas/Order|#/components/schemas/Ordr|' orders.yaml > broken.yaml
jq -n --rawfile spec broken.yaml '{ specUrlOrPayload: $spec }' \
  | curl -s -X PUT "http://localhost:1080/mockserver/openapi?includeLoadProblems=true" --data-binary @- \
  | jq '.loadProblems[0]'
```

```text
{
  "specIndex": 0,
  "kind": "REF",
  "kindLabel": "unresolved or mistyped $ref",
  "location": "#/paths/~1orders~1{orderId}/get/responses/200/content/application~1json/schema/$ref",
  "description": "$ref target #/components/schemas/Ordr does not exist",
  "hint": "check that the $ref target exists (names are case-sensitive) and that any referenced file can be read"
}
```

`location` 是指向规范的 JSON 指针，`~1` 代表 `/`，`~0` 代表 `~`；它指明解析器所报告的最近的对象。`specIndex` 从 `0` 起计算请求中的规范序号。并非每条规则都会被检查：拼错的类型（如 `type: strin`）不会被报告。[仪表板](dashboard.md)的 OpenAPI 导入会列出同样的问题，MCP 工具 `create_expectation_from_openapi` 在 `loadProblems` 中最多返回其中 50 个，`loadProblemsNotShown` 统计其余的数量。

## 根据规范检查请求

规范中的一个操作就是一个请求匹配器，凡是接受匹配器的地方都可以用：期望、验证、检索或清除。下面验证被测代码至少创建了一个订单，且请求符合规范的定义：

```bash status=202
jq -n --rawfile spec orders.yaml \
  '{ httpRequest: { specUrlOrPayload: $spec, operationId: "createOrder" }, times: { atLeast: 1 } }' \
  | curl -i -X PUT http://localhost:1080/mockserver/verify --data-binary @-
```

没有 `operationId` 时，匹配器接受任何操作的请求。[创建期望](../../../guide/request-matchers.md)中给出了各客户端里的匹配器，[验证](../../../guide/verification.md)介绍验证。

## 根据规范测试运行中的服务

`PUT /mockserver/contractTest` 把规范变成对真实服务的测试：对每个操作，它根据规范的示例构造请求，发送到 `baseUrl`，并对照规范检查响应。这里的服务就是服务器本身，它依据同一规范进行模拟，所以每个操作都通过：

```bash
jq -n --rawfile spec orders.yaml '{ spec: $spec, baseUrl: "http://localhost:1080" }' \
  | curl -s -X PUT http://localhost:1080/mockserver/contractTest --data-binary @-
```

```text
{
  "baseUrl" : "http://localhost:1080",
  "totalOperations" : 2,
  "passed" : 2,
  "failed" : 0,
  "allPassed" : true,
  "results" : [ {
    "operationId" : "getOrder",
    "method" : "GET",
    "path" : "/orders/{orderId}",
    "statusCodeReceived" : 200,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "createOrder",
    "method" : "POST",
    "path" : "/orders",
    "statusCodeReceived" : 201,
    "passed" : true,
    "validationErrors" : [ ]
  } ]
}
```

请求体接受 `spec`（或 `specUrlOrPayload`）、`baseUrl`（其路径如果有，会作为每个操作路径的前缀），以及可选的 `operationId`（只测试一个操作）。失败的操作在 `validationErrors` 中列出原因，例如 `response body validation error: 1 error: - $: array found, object expected`。目标受 `forwardProxyBlockPrivateNetworks` 约束，与转发相同（[配置](configuration.md)）。在 Java 中，`mockServer.contractTest(spec, baseUrl)` 返回报告。[契约测试](contract-testing.md)对此有深入介绍。

## 发送规范定义的回调

带有 `callbacks` 的操作会获得一个后置动作，在响应发出之后发送每个回调请求，请求体根据回调的模式生成。回调 URL 是一个根据请求解析的运行时表达式，例如 `{$request.body#/callbackUrl}`（[前置与后置动作](before-and-after-actions.md)）：

```yaml
paths:
  /orders:
    post:
      operationId: createOrder
      # requestBody 和 responses 同上，另加 callbackUrl 属性
      callbacks:
        orderShipped:
          "{$request.body#/callbackUrl}":
            post:
              requestBody:
                content:
                  application/json:
                    schema:
                      type: object
                      properties:
                        event: { type: string }
              responses:
                "200":
                  description: received
```

以 `"callbackUrl": "http://localhost:8080/hooks/orders"` 提交的新订单得到 `201` 应答，随后跟着带 `{"event": "some_string_value"}` 的 `POST /hooks/orders`。针对响应的表达式（`{$response.body#/...}`）不会被解析：回调是根据请求构造的。无论规范以何种方式加载，包括在启动时，都会创建回调。

## 根据模式生成单个响应体

对于只需要一个逼真响应体的单个响应，整份规范就多余了：响应上的 `generateFromSchema` 接受字符串形式的 JSON Schema，服务器会在每次请求时生成符合它的响应体：

```bash status=201,200
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/customers/c-1001" },
  "httpResponse": {
    "generateFromSchema": "{\"type\": \"object\", \"required\": [\"id\", \"tier\"], \"properties\": {\"id\": {\"type\": \"string\"}, \"tier\": {\"type\": \"string\", \"enum\": [\"GOLD\", \"SILVER\"]}, \"orders\": {\"type\": \"array\", \"items\": {\"type\": \"integer\"}}}}"
  }
}'
curl -i http://localhost:1080/customers/c-1001
```

```text
{"id":"some_string_value","tier":"GOLD","orders":[0]}
```

生成器遵循 `type`、`required`、`enum`、`default`、数组和嵌套对象，按 OpenAPI 3.0 规则读取：3.0 没有的关键字（如 `const`）可能被忽略，并记录一行 `DEBUG` 日志。响应上的 `body` 优先于模式；无法读取的模式会使响应体为空，并被记入日志。在 Java 中是 `withGenerateFromSchema(schema)`；在 Python 中是 `with_generate_from_schema`；在 JavaScript 中是该字段。

## 根据 WSDL 模拟 SOAP 服务

`PUT /mockserver/wsdl` 接受 XML 形式的 WSDL 1.1 文档，并为每个端口的每个操作创建一个期望。每个期望匹配发往端口 `soap:address`（或 `soap12:address`）路径的 `POST`，并通过 `SOAPAction` 头（SOAP 1.1）、`Content-Type` 的 `action`（SOAP 1.2），或在没有声明动作时通过请求体中操作元素的名称，与其他操作区分开。每个期望以 `200` 应答，信封中是目标命名空间里的空 `<OperationResponse/>`：

```bash status=201,200
cat > stock.wsdl <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/stock" targetNamespace="http://example.com/stock" name="StockService">
  <message name="GetStockRequest"/>
  <message name="GetStockResponse"/>
  <portType name="StockPortType">
    <operation name="GetStock">
      <input message="tns:GetStockRequest"/>
      <output message="tns:GetStockResponse"/>
    </operation>
  </portType>
  <binding name="StockBinding" type="tns:StockPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetStock">
      <soap:operation soapAction="http://example.com/stock/GetStock"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="StockService">
    <port name="StockPort" binding="tns:StockBinding">
      <soap:address location="http://legacy.example.com/soap/stock"/>
    </port>
  </service>
</definitions>
EOF
curl -i -X PUT http://localhost:1080/mockserver/wsdl -H 'Content-Type: text/xml' --data-binary @stock.wsdl
curl -i -X POST http://localhost:1080/soap/stock -H 'Content-Type: text/xml' \
  -H 'SOAPAction: "http://example.com/stock/GetStock"' -d '<soapenv:Envelope/>'
```

```text
<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <GetStockResponse xmlns="http://example.com/stock"/>
  </soapenv:Body>
</soapenv:Envelope>
```

期望的 id 是 `<service>.<operation>`（`StockService.GetStock`）；用 `PUT /mockserver/expectation` 和该 id 把它的响应换成你自己的。解析 WSDL 时会拒绝 DOCTYPE 和外部实体。客户端的调用在 Java 和 JavaScript 中是 `wsdlExpectation(wsdl)`，在 Python 中是 `wsdl_expectation(wsdl)`。WSDL 不是请求匹配器，也没有针对它的契约测试。

## 参考

| 请求 | 请求体 | 应答 |
| --- | --- | --- |
| `PUT /mockserver/openapi` | `{"specUrlOrPayload", "operationsAndResponses"?, "contextPathPrefix"?}`，或它们的列表 | `201` 及期望；带 `includeLoadProblems=true` 时为 `{"expectations", "loadProblems"}` |
| `PUT /mockserver/contractTest` | `{"spec", "baseUrl", "operationId"?}` | `200` 及报告 |
| `PUT /mockserver/wsdl` | XML 形式的 WSDL | `201` 及期望 |

| 字段 | 含义 |
| --- | --- |
| `specUrlOrPayload` | 规范：文本、JSON 对象、URL、路径或 class path 位置 |
| `operationsAndResponses` | `operationId` → 状态码，或 `{"statusCode", "exampleName"}`；只包含这些操作 |
| `contextPathPrefix` | 每个操作的路径前缀 |
| `operationId` | 在请求匹配器中：要匹配的那一个操作 |

关于在启动时加载规范并在规范变化时重新加载，请参阅[初始化期望](initializing-expectations.md)。

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 在所有客户端中按操作匹配请求 | [创建期望](../../../guide/request-matchers.md) |
| 验证你的代码发送的请求 | [验证](../../../guide/verification.md) |
| 对照规范校验被代理的流量 | [契约测试](contract-testing.md) |
| 从 HAR、Postman 或 Pact 文件创建期望 | [导入期望](importing-expectations.md) |
