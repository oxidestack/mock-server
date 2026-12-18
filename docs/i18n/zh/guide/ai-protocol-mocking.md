# MCP 与 A2A 模拟

<!-- languages:begin -->
[English](../../../guide/ai-protocol-mocking.md) · [Русский](../../ru/guide/ai-protocol-mocking.md) · **中文** · [Español](../../es/guide/ai-protocol-mocking.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-protocol-mocking.md: a42a0a2beda5 -->

AI 应用很少只与模型对话。它会调用 MCP 服务器上的工具，通过 A2A 把工作委托给其他智能体，还会读取以服务器发送事件（server-sent events）流式返回或通过 WebSocket 推送的响应。为了测试它，服务器扮演这些协议中的另一端：一个带有你编排的工具的 MCP 服务器，一个带有你所选技能和响应的 A2A 智能体，一个按你设定的节奏发出的事件流。本页讲的是模拟*你的*应用所连接的服务器；服务器自身的 MCP 端点（让助手来操作它）见 [MCP 设置](mcp-setup.md)，而模拟模型提供商本身见 [LLM 响应模拟](llm-response-mocking.md)。

```mermaid
flowchart TD
    accTitle: 服务器在 AI 应用周围所扮演的角色
    A[你的 AI 应用] -->|POST /mcp tools/call| M[mock-server]
    A -->|GET /.well-known/agent.json, POST /a2a| M
    A -->|GET /inventory/42/changes, text/event-stream| M
    A -->|WebSocket /inventory/updates| M
```

示例围绕一个库存助手展开：一个智能体向名为 `inventory-tools` 的 MCP 服务器查询库存数量，把问题交给名为 `stock-agent` 的 A2A 智能体，并以流的形式关注库存变化。

这一切都由每个期望都具备的三种能力构建而成：按方法匹配 JSON-RPC 请求体，用回显请求 JSON-RPC id 的模板作答，以及以事件流或 WebSocket 消息作答。客户端中的 MCP 和 A2A 构建器会替你编写这些期望；REST API 标签页展示的则是期望本身。

## 模拟 MCP 服务器

你的应用连接到 `/mcp` 处的 MCP 服务器，列出它的工具并调用 `check_stock`。构建器接收服务器的名称、它的工具（带有输入模式，以及每个工具所返回的文本）、资源和提示词，并为每个协议方法创建一个期望：

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.McpMockBuilder.mcpMock;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mcpMock("/mcp")
    .withServerName("inventory-tools")
    .withServerVersion("1.0.0")
    .withTool("check_stock")
        .withDescription("Stock level of an item")
        .withInputSchema("{\"type\": \"object\", \"properties\": {\"sku\": {\"type\": \"string\"}}, \"required\": [\"sku\"]}")
        .respondingWith("3 in stock")
        .and()
    .withResource("inventory://warehouses")
        .withName("Warehouses")
        .withMimeType("application/json")
        .withContent("[\"east\", \"west\"]")
        .and()
    .withPrompt("restock_report")
        .withDescription("Summarise what needs restocking")
        .withArgument("warehouse", "Warehouse to report on", true)
        .respondingWith("user", "List the items below their reorder level.")
        .and()
    .applyTo(mockServer);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mcpMock('/mcp')
  .withServerName('inventory-tools')
  .withServerVersion('1.0.0')
  .withTool('check_stock')
    .withDescription('Stock level of an item')
    .withInputSchema('{"type": "object", "properties": {"sku": {"type": "string"}}, "required": ["sku"]}')
    .respondingWith('3 in stock')
    .and()
  .withResource('inventory://warehouses')
    .withName('Warehouses')
    .withMimeType('application/json')
    .withContent('["east", "west"]')
    .and()
  .withPrompt('restock_report')
    .withDescription('Summarise what needs restocking')
    .withArgument('warehouse', 'Warehouse to report on', true)
    .respondingWith('user', 'List the items below their reorder level.')
    .and()
  .applyTo();
```

**Python**

```python
from mockserver import MockServerClient, mcp_mock

mock_server = MockServerClient("localhost", 1080)

(
    mcp_mock("/mcp")
    .with_server_name("inventory-tools")
    .with_server_version("1.0.0")
    .with_tool("check_stock")
        .with_description("Stock level of an item")
        .with_input_schema('{"type": "object", "properties": {"sku": {"type": "string"}}, "required": ["sku"]}')
        .responding_with("3 in stock")
        .and_()
    .with_resource("inventory://warehouses")
        .with_name("Warehouses")
        .with_mime_type("application/json")
        .with_content('["east", "west"]')
        .and_()
    .with_prompt("restock_report")
        .with_description("Summarise what needs restocking")
        .with_argument("warehouse", "Warehouse to report on", True)
        .responding_with("user", "List the items below their reorder level.")
        .and_()
    .apply_to(mock_server)
)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/mcp", "body": { "type": "JSON_RPC", "method": "initialize" } },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"jsonrpc\": \"2.0\", \"id\": $!{request.jsonRpcRawId}, \"result\": {\"protocolVersion\": \"2025-06-18\", \"capabilities\": {\"tools\": {\"listChanged\": false}}, \"serverInfo\": {\"name\": \"inventory-tools\", \"version\": \"1.0.0\"}}}}"
    }
  },
  {
    "httpRequest": { "method": "POST", "path": "/mcp", "body": { "type": "JSON_RPC", "method": "notifications/initialized" } },
    "httpResponse": { "statusCode": 202 }
  },
  {
    "httpRequest": { "method": "POST", "path": "/mcp", "body": { "type": "JSON_RPC", "method": "ping" } },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"jsonrpc\": \"2.0\", \"id\": $!{request.jsonRpcRawId}, \"result\": {}}}"
    }
  },
  {
    "httpRequest": { "method": "POST", "path": "/mcp", "body": { "type": "JSON_RPC", "method": "tools/list" } },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"jsonrpc\": \"2.0\", \"id\": $!{request.jsonRpcRawId}, \"result\": {\"tools\": [{\"name\": \"check_stock\", \"description\": \"Stock level of an item\", \"inputSchema\": {\"type\": \"object\", \"properties\": {\"sku\": {\"type\": \"string\"}}, \"required\": [\"sku\"]}}]}}}"
    }
  },
  {
    "httpRequest": {
      "method": "POST",
      "path": "/mcp",
      "body": { "type": "JSON_PATH", "jsonPath": "$[?(@.method == '\''tools/call'\'' && @.params.name == '\''check_stock'\'')]" }
    },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"jsonrpc\": \"2.0\", \"id\": $!{request.jsonRpcRawId}, \"result\": {\"content\": [{\"type\": \"text\", \"text\": \"3 in stock\"}], \"isError\": false}}}"
    }
  },
  {
    "httpRequest": { "method": "POST", "path": "/mcp" },
    "priority": -1,
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"jsonrpc\": \"2.0\", \"id\": $!{request.jsonRpcRawId}, \"error\": {\"code\": -32601, \"message\": \"Method not found\"}}}"
    }
  }
]'
```

<!-- /tabs -->

REST 标签页详细写出了工具部分；资源和提示词遵循相同的模式（见下文）。现在 MCP 客户端会得到该工具的响应，并回显它自己的 JSON-RPC id：

```bash
curl -s http://localhost:1080/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "check_stock", "arguments": {"sku": "42"}}}'
```

```json
{
  "jsonrpc" : "2.0",
  "id" : 7,
  "result" : {
    "content" : [ {
      "type" : "text",
      "text" : "3 in stock"
    } ],
    "isError" : false
  }
}
```

### 构建器创建了什么

| 方法 | 匹配依据 | 响应内容 |
| --- | --- | --- |
| `initialize` | JSON-RPC 方法 | 协议版本（除非用 `withProtocolVersion` 设置，否则为 `2025-06-18`）、你所声明内容的能力、服务器的名称和版本 |
| `notifications/initialized` | JSON-RPC 方法 | `200` 和 `{}` |
| `ping` | JSON-RPC 方法 | 空结果 |
| `tools/list`、`resources/list`、`prompts/list` | JSON-RPC 方法 | 工具（名称、描述、输入模式）、资源（URI、名称、描述、MIME 类型）或提示词（名称、描述、参数） |
| `tools/call` | 针对 `method` 和 `params.name` 的 JSON 路径，每个工具一个 | 工具的文本作为 `content`，以及 `isError`：`respondingWith(text, true)` 会生成一个会失败的工具 |
| `resources/read` | 针对 `method` 和 `params.uri` 的 JSON 路径，每个资源一个 | 资源的内容及其 MIME 类型（默认为 `application/json`） |
| `prompts/get` | 针对 `method` 和 `params.name` 的 JSON 路径，每个提示词一个 | 提示词的消息，每条带有各自的角色 |

每个响应都是一个 Velocity 模板，它把请求的 id（`$!{request.jsonRpcRawId}`，数字或字符串）复制到响应中。`withToolsCapability()`、`withResourcesCapability()` 和 `withPromptsCapability()` 声明一项暂时没有任何内容的能力。当请求在其 `Content-Type` 中表明是 JSON 时（MCP 客户端就是如此），JSON 路径匹配器会把请求体按 JSON 读取。REST 标签页中最后一个优先级为 `-1` 的期望，会以 JSON-RPC 错误 `-32601` 响应所有其他方法，这一项构建器不会添加。

### 对照协议检查模拟

工具 [`run_mcp_contract_test`](mcp-tools.md) 检查 MCP 端点对核心方法的响应是否符合协议要求。针对 REST 标签页中的模拟、把 `toolName` 设为 `check_stock` 来运行，它会通过全部六项检查：`initialize`、`notifications/initialized`、`ping`、`tools/list`、对未知方法的拒绝，以及一次 `tools/call`。同一个工具也可以检查你自己构建的真实 MCP 服务器。

## 模拟 A2A 智能体

你的应用通过**智能体卡片**（agent card）找到该智能体，并以 JSON-RPC 调用的形式向它发送任务。构建器接收卡片的详细信息和技能、任务的默认响应，以及针对匹配某个模式的消息的响应：

<!-- tabs -->

**Java**

```java
import static org.mockserver.client.A2aMockBuilder.a2aMock;

a2aMock("/a2a")
    .withAgentName("stock-agent")
    .withAgentDescription("Answers stock questions for the shop")
    .withAgentVersion("1.0.0")
    .withAgentUrl("http://localhost:1080/a2a")
    .withSkill("check-stock")
        .withName("Check stock")
        .withDescription("How many of an item are in stock")
        .withTag("inventory")
        .withExample("How many of item 42 are left?")
        .and()
    .onTaskSend()
        .matchingMessage(".*item 7.*")
        .respondingWith("Item 7 is not sold here.", true)
        .and()
    .withDefaultTaskResponse("Item 42 has 3 in stock.")
    .withStreaming()
    .applyTo(mockServer);
```

**JavaScript**

```javascript
await mockServer.a2aMock('/a2a')
  .withAgentName('stock-agent')
  .withAgentDescription('Answers stock questions for the shop')
  .withAgentVersion('1.0.0')
  .withAgentUrl('http://localhost:1080/a2a')
  .withSkill('check-stock')
    .withName('Check stock')
    .withDescription('How many of an item are in stock')
    .withTag('inventory')
    .withExample('How many of item 42 are left?')
    .and()
  .onTaskSend()
    .matchingMessage('.*item 7.*')
    .respondingWith('Item 7 is not sold here.', true)
    .and()
  .withDefaultTaskResponse('Item 42 has 3 in stock.')
  .withStreaming()
  .applyTo();
```

**Python**

```python
from mockserver import a2a_mock

(
    a2a_mock("/a2a")
    .with_agent_name("stock-agent")
    .with_agent_description("Answers stock questions for the shop")
    .with_agent_version("1.0.0")
    .with_agent_url("http://localhost:1080/a2a")
    .with_skill("check-stock")
        .with_name("Check stock")
        .with_description("How many of an item are in stock")
        .with_tag("inventory")
        .with_example("How many of item 42 are left?")
        .and_()
    .on_task_send()
        .matching_message(".*item 7.*")
        .responding_with("Item 7 is not sold here.", True)
        .and_()
    .with_default_task_response("Item 42 has 3 in stock.")
    .with_streaming()
    .apply_to(mock_server)
)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "GET", "path": "/.well-known/agent.json" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"] },
      "body": {
        "name": "stock-agent",
        "description": "Answers stock questions for the shop",
        "version": "1.0.0",
        "url": "http://localhost:1080/a2a",
        "capabilities": { "streaming": true, "pushNotifications": false, "stateTransitionHistory": false },
        "skills": [
          { "id": "check-stock", "name": "Check stock", "description": "How many of an item are in stock",
            "tags": ["inventory"], "examples": ["How many of item 42 are left?"] }
        ]
      }
    }
  },
  {
    "httpRequest": {
      "method": "POST",
      "path": "/a2a",
      "body": { "type": "JSON_PATH", "jsonPath": "$[?(@.method == '\''tasks/send'\'' && @.params.message.parts[0].text =~ /.*item 7.*/)]" }
    },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"jsonrpc\": \"2.0\", \"id\": $!{request.jsonRpcRawId}, \"result\": {\"id\": \"task-1\", \"status\": {\"state\": \"failed\"}, \"artifacts\": [{\"parts\": [{\"type\": \"text\", \"text\": \"Item 7 is not sold here.\"}]}]}}}"
    }
  },
  {
    "httpRequest": { "method": "POST", "path": "/a2a", "body": { "type": "JSON_RPC", "method": "tasks/send" } },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"jsonrpc\": \"2.0\", \"id\": $!{request.jsonRpcRawId}, \"result\": {\"id\": \"task-1\", \"status\": {\"state\": \"completed\"}, \"artifacts\": [{\"parts\": [{\"type\": \"text\", \"text\": \"Item 42 has 3 in stock.\"}]}]}}}"
    }
  },
  {
    "httpRequest": { "method": "POST", "path": "/a2a", "body": { "type": "JSON_RPC", "method": "message/stream" } },
    "httpSseResponse": {
      "statusCode": 200,
      "events": [
        { "event": "message", "data": "{\"jsonrpc\": \"2.0\", \"id\": \"1\", \"result\": {\"taskId\": \"task-1\", \"kind\": \"status-update\", \"status\": {\"state\": \"working\"}, \"final\": false}}" },
        { "event": "message", "data": "{\"jsonrpc\": \"2.0\", \"id\": \"1\", \"result\": {\"taskId\": \"task-1\", \"kind\": \"artifact-update\", \"artifact\": {\"parts\": [{\"type\": \"text\", \"text\": \"Item 42 has 3 in stock.\"}]}}}" },
        { "event": "message", "data": "{\"jsonrpc\": \"2.0\", \"id\": \"1\", \"result\": {\"taskId\": \"task-1\", \"kind\": \"status-update\", \"status\": {\"state\": \"completed\"}, \"final\": true}}" }
      ],
      "closeConnection": true
    }
  },
  {
    "httpRequest": { "method": "POST", "path": "/a2a", "body": { "type": "JSON_RPC", "method": "tasks/cancel" } },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"jsonrpc\": \"2.0\", \"id\": $!{request.jsonRpcRawId}, \"result\": {\"id\": \"task-1\", \"status\": {\"state\": \"canceled\"}}}}"
    }
  }
]'
```

<!-- /tabs -->

之后客户端找到该智能体并向它发送任务：

```mermaid
sequenceDiagram
    accTitle: A2A 客户端发现被模拟的智能体并向它发送任务
    participant C as 你的应用
    participant M as mock-server
    C->>M: GET /.well-known/agent.json
    M-->>C: stock-agent 的卡片，技能 check-stock
    C->>M: POST /a2a tasks/send "How many of item 42 are left?"
    M-->>C: 任务已完成，"Item 42 has 3 in stock."
    C->>M: POST /a2a tasks/send "And item 7?"
    M-->>C: 任务失败，"Item 7 is not sold here."
```

```bash
curl -s http://localhost:1080/.well-known/agent.json | jq -r '.skills[0].id'
curl -s http://localhost:1080/a2a -H 'Content-Type: application/json' -d '{
  "jsonrpc": "2.0", "id": 1, "method": "tasks/send",
  "params": { "id": "task-1", "message": { "role": "user", "parts": [{ "type": "text", "text": "How many of item 42 are left?" }] } }
}' | jq -c .result
```

```text
check-stock
{"id":"task-1","status":{"state":"completed"},"artifacts":[{"parts":[{"type":"text","text":"Item 42 has 3 in stock."}]}]}
```

匹配 `.*item 7.*` 的消息会得到失败的任务；处理器按你添加它们的顺序尝试，先于默认响应。启用流式传输后，`message/stream` 会以三个事件作答：`working`、作为工件（artifact）的答案，以及带有 `final: true` 的 `completed`。

### 构建器创建了什么

| 请求 | 响应内容 |
| --- | --- |
| `GET /.well-known/agent.json`（用 `withAgentCardPath` 可以移动它） | 卡片：名称、描述、版本、URL（除非另行设置，为 `http://localhost/<path>`）、能力、技能 |
| 匹配某个处理器模式的 `tasks/send`（针对消息的第一个文本部分） | 该处理器的文本，任务为 `completed`，当处理器指明这是错误时为 `failed` |
| `tasks/send`、`tasks/get` | 默认响应，任务为 `completed` |
| `tasks/cancel` | 任务为 `canceled` |
| `message/stream`，配合 `withStreaming()`（旧名称用 `withStreamingMethod("tasks/sendSubscribe")`） | 状态和工件事件，以服务器发送事件的形式给出，每个都是一个 JSON-RPC 响应 |
| `tasks/pushNotificationConfig/set`，配合 `withPushNotifications(url)` | 配置，原样回显 |

如果你没有指定，构建器的路径是 `/a2a`，默认响应是 `Task completed successfully`。使用 `withPushNotifications("http://localhost:9999/a2a/callback")` 时，卡片会显示 `pushNotifications: true`，并且每个 `tasks/send` 还会把已完成的任务发送到该 URL，同时仍然回应调用方。作为期望，它是一个指向 webhook 的覆盖式转发请求（override-forwarded request），并带有给调用方的响应模板：

```json
{
  "httpRequest": { "method": "POST", "path": "/a2a", "body": { "type": "JSON_RPC", "method": "tasks/send" } },
  "httpOverrideForwardedRequest": {
    "requestOverride": {
      "method": "POST",
      "path": "/a2a/callback",
      "socketAddress": { "host": "localhost", "port": 9999, "scheme": "HTTP" },
      "headers": { "Host": ["localhost:9999"], "Content-Type": ["application/json"] },
      "body": "{\"jsonrpc\": \"2.0\", \"result\": {\"id\": \"task-1\", \"status\": {\"state\": \"completed\"}}}"
    },
    "responseTemplate": {
      "templateType": "VELOCITY",
      "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"jsonrpc\": \"2.0\", \"id\": $!{request.jsonRpcRawId}, \"result\": {\"id\": \"task-1\", \"status\": {\"state\": \"completed\"}}}}"
    }
  }
}
```

## 匹配 JSON-RPC 调用

MCP 和 A2A 都是 JSON-RPC 2.0，许多其他协议也是。`JSON_RPC` 请求体匹配器匹配请求体是对某个方法的 JSON-RPC 调用的请求，并且在使用 `paramsSchema` 时，仅当其 `params` 满足某个 JSON Schema 时才匹配。这里的预留请求需要 SKU 和不小于 1 的数量：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonRpcBody.jsonRpc;

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/rpc")
            .withBody(jsonRpc(
                "inventory.reserve",
                "{\"type\": \"object\", \"properties\": {\"sku\": {\"type\": \"string\"}, \"quantity\": {\"type\": \"integer\", \"minimum\": 1}}, \"required\": [\"sku\", \"quantity\"]}"
            ))
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{\"jsonrpc\": \"2.0\", \"id\": 5, \"result\": {\"reservationId\": \"r-1\"}}")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'POST',
    path: '/rpc',
    body: {
      type: 'JSON_RPC',
      method: 'inventory.reserve',
      paramsSchema: JSON.stringify({
        type: 'object',
        properties: { sku: { type: 'string' }, quantity: { type: 'integer', minimum: 1 } },
        required: ['sku', 'quantity'],
      }),
    },
  },
  httpResponse: {
    statusCode: 200,
    body: JSON.stringify({ jsonrpc: '2.0', id: 5, result: { reservationId: 'r-1' } }),
  },
});
```

**Python**

```python
from mockserver import HttpRequest, HttpResponse, JsonRpcBody

mock_server.when(
    HttpRequest(
        method="POST",
        path="/rpc",
        body=JsonRpcBody(
            method="inventory.reserve",
            params_schema='{"type": "object", "properties": {"sku": {"type": "string"}, "quantity": {"type": "integer", "minimum": 1}}, "required": ["sku", "quantity"]}',
        ),
    )
).respond(
    HttpResponse(status_code=200, body='{"jsonrpc": "2.0", "id": 5, "result": {"reservationId": "r-1"}}')
)
```

**REST API**

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/rpc",
    "body": {
      "type": "JSON_RPC",
      "method": "inventory.reserve",
      "paramsSchema": "{\"type\": \"object\", \"properties\": {\"sku\": {\"type\": \"string\"}, \"quantity\": {\"type\": \"integer\", \"minimum\": 1}}, \"required\": [\"sku\", \"quantity\"]}"
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": "{\"jsonrpc\": \"2.0\", \"id\": 5, \"result\": {\"reservationId\": \"r-1\"}}"
  }
}'
```

<!-- /tabs -->

带有两个参数的调用可以匹配；缺少 `quantity` 的调用不匹配，会得到 `404`：

```bash status=200,404
curl -s http://localhost:1080/rpc -d '{"jsonrpc": "2.0", "id": 5, "method": "inventory.reserve", "params": {"sku": "42", "quantity": 2}}'
curl -s http://localhost:1080/rpc -d '{"jsonrpc": "2.0", "id": 6, "method": "inventory.reserve", "params": {"sku": "42"}}'
```

若要像 JSON-RPC 服务器所必须的那样，用调用方自己的 id 作答，请使用响应模板和 `$!{request.jsonRpcRawId}`，就像上面的 MCP 和 A2A 示例那样。若要按参数的值而不是其形状来匹配，请使用 `JSON_PATH` 匹配器，`$[?(@.method == 'tools/call' && @.params.name == 'check_stock')]`。所有匹配器见[请求体匹配器](body-matchers.md)。

## 流式发送服务器发送事件

MCP 的 Streamable HTTP 传输、A2A 的流式传输以及大多数模型 API，都以**服务器发送事件**（SSE）的形式发送响应：一个类型为 `text/event-stream` 的响应保持打开，并逐个传递事件。`httpSseResponse` 以你列出的事件作答，每个事件可带有可选的 `event` 名称、`id`、`retry`、`comment` 和 `delay`。这里商品 42 的库存变化两次，间隔半秒，随后是一条备注：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpSseResponse.sseResponse;
import static org.mockserver.model.SseEvent.sseEvent;

import java.util.concurrent.TimeUnit;

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42/changes"))
    .respondWithSse(
        sseResponse()
            .withStatusCode(200)
            .withEvents(
                sseEvent().withEvent("stock").withData("{\"sku\": \"42\", \"inStock\": 3}").withId("1"),
                sseEvent().withEvent("stock").withData("{\"sku\": \"42\", \"inStock\": 2}").withId("2")
                    .withDelay(TimeUnit.MILLISECONDS, 500),
                sseEvent().withEvent("note").withData("line 1\nline 2").withId("3")
            )
            .withCloseConnection(true)
    );
```

**JavaScript**

```javascript
await mockServer.respondWithSse(
  { method: 'GET', path: '/inventory/42/changes' },
  {
    statusCode: 200,
    events: [
      { event: 'stock', data: '{"sku": "42", "inStock": 3}', id: '1' },
      { event: 'stock', data: '{"sku": "42", "inStock": 2}', id: '2', delay: { timeUnit: 'MILLISECONDS', value: 500 } },
      { event: 'note', data: 'line 1\nline 2', id: '3' },
    ],
    closeConnection: true,
  }
);
```

**Python**

```python
from mockserver import Delay, HttpSseResponse, SseEvent

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42/changes")
).respond_with_sse(
    HttpSseResponse(
        status_code=200,
        events=[
            SseEvent(event="stock", data='{"sku": "42", "inStock": 3}', id="1"),
            SseEvent(event="stock", data='{"sku": "42", "inStock": 2}', id="2",
                     delay=Delay(time_unit="MILLISECONDS", value=500)),
            SseEvent(event="note", data="line 1\nline 2", id="3"),
        ],
        close_connection=True,
    )
)
```

**REST API**

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42/changes" },
  "httpSseResponse": {
    "statusCode": 200,
    "events": [
      { "event": "stock", "data": "{\"sku\": \"42\", \"inStock\": 3}", "id": "1" },
      { "event": "stock", "data": "{\"sku\": \"42\", \"inStock\": 2}", "id": "2", "delay": { "timeUnit": "MILLISECONDS", "value": 500 } },
      { "event": "note", "data": "line 1\nline 2", "id": "3" }
    ],
    "closeConnection": true
  }
}'
```

<!-- /tabs -->

```bash
curl -s -N http://localhost:1080/inventory/42/changes
```

```text
id: 1
event: stock
data: {"sku": "42", "inStock": 3}

id: 2
event: stock
data: {"sku": "42", "inStock": 2}

id: 3
event: note
data: line 1
data: line 2
```

跨多行的数据会按 SSE 的要求作为多个 `data:` 行发出。`closeConnection` 在最后一个事件之后结束流；不设置它，连接会保持打开。`httpSseResponse` 自身的 `delay` 会推迟整个响应。

`closeDelay` 指流在最后一个事件之后（没有事件时为响应头之后）保持打开多久再结束，取值为 `delay` 对象，例如 `{ "timeUnit": "SECONDS", "value": 10 }`。不设置时，流在最后一个事件之后立即结束，这会让大多数 SSE 客户端立刻重新连接。`record_llm_fixtures` 会为完整录制的流设置它，使回放与录制同时结束。

`keepStreamOpen: true` 让流一直保持打开：最后一个事件（或响应头）之后不再写入任何内容，`closeDelay` 被忽略。流在客户端离开或服务器停止时结束，就像一直不关闭流的后端那样；JSON 数组流永远不会写出结尾的方括号。服务器作为进程停止时，该流会与其他连接一起被切断。

`comment` 写在事件其他字段之前：一个冒号，后接注释的每一行（原样照写），因此 `"keep-alive"` 发送 `:keep-alive`，`" keep-alive"` 发送 `: keep-alive`。注释内的换行只会开始新的一行注释。客户端会忽略注释，所以只有注释的事件是一次心跳：它保持连接活跃，不派发任何事件，并保留自己的 `delay`。设置了 `templateType` 时，注释与 `data` 一样被渲染。

**根据请求生成事件。** 当 `templateType` 设为 `VELOCITY` 或 `MUSTACHE` 时，每个事件的 `data` 是针对请求渲染的[响应模板](response-templates.md)，响应模板可用的一切都可以使用：请求字段、JSON 路径、辅助函数、伪造数据、场景状态。不设置时，事件会原样发出。下面这个流会指出所请求的任何商品：

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/{sku}/watch", "pathParameters": { "sku": [".*"] } },
  "httpSseResponse": {
    "templateType": "VELOCITY",
    "events": [{ "event": "stock", "data": "{\"sku\": \"$!request.pathParameters[\"sku\"][0]\", \"inStock\": 3}" }],
    "closeConnection": true
  }
}'
```

```bash
curl -s -N http://localhost:1080/inventory/7/watch
```

```text
event: stock
data: {"sku": "7", "inStock": 3}
```

`JAVASCRIPT` 模板需要 JavaScript 引擎，而本服务器不包含它；请用 Velocity 或 Mustache 编写 SSE 和 WebSocket 模板。

## 通过 WebSocket 推送消息

`httpWebSocketResponse` 接受 WebSocket 升级，并发送你列出的消息，文本或二进制（base64），每条可带有可选的 `delay`。`subprotocol` 会在握手中返回，因此坚持要求某个子协议的客户端，例如 GraphQL 的 `graphql-transport-ws` 或 `graphql-ws`，也能连接。这里是对库存变化的 GraphQL 订阅：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpWebSocketResponse.webSocketResponse;
import static org.mockserver.model.WebSocketMessage.webSocketMessage;

mockServer
    .when(request().withMethod("GET").withPath("/inventory/updates"))
    .respondWithWebSocket(
        webSocketResponse()
            .withSubprotocol("graphql-transport-ws")
            .withMessage(webSocketMessage("{\"type\": \"connection_ack\"}"))
            .withMessage(webSocketMessage("{\"type\": \"next\", \"payload\": {\"data\": {\"stockChanged\": {\"sku\": \"42\", \"inStock\": 2}}}}")
                .withDelay(TimeUnit.MILLISECONDS, 500))
            .withCloseConnection(true)
    );
```

**JavaScript**

```javascript
await mockServer.respondWithWebSocket(
  { method: 'GET', path: '/inventory/updates' },
  {
    subprotocol: 'graphql-transport-ws',
    messages: [
      { text: '{"type": "connection_ack"}' },
      {
        text: '{"type": "next", "payload": {"data": {"stockChanged": {"sku": "42", "inStock": 2}}}}',
        delay: { timeUnit: 'MILLISECONDS', value: 500 },
      },
    ],
    closeConnection: true,
  }
);
```

**Python**

```python
from mockserver import HttpWebSocketResponse, WebSocketMessage

mock_server.when(
    HttpRequest(method="GET", path="/inventory/updates")
).respond_with_websocket(
    HttpWebSocketResponse(
        subprotocol="graphql-transport-ws",
        messages=[
            WebSocketMessage(text='{"type": "connection_ack"}'),
            WebSocketMessage(
                text='{"type": "next", "payload": {"data": {"stockChanged": {"sku": "42", "inStock": 2}}}}',
                delay=Delay(time_unit="MILLISECONDS", value=500),
            ),
        ],
        close_connection=True,
    )
)
```

**REST API**

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/updates" },
  "httpWebSocketResponse": {
    "subprotocol": "graphql-transport-ws",
    "messages": [
      { "text": "{\"type\": \"connection_ack\"}" },
      { "text": "{\"type\": \"next\", \"payload\": {\"data\": {\"stockChanged\": {\"sku\": \"42\", \"inStock\": 2}}}}",
        "delay": { "timeUnit": "MILLISECONDS", "value": 500 } }
    ],
    "closeConnection": true
  }
}'
```

<!-- /tabs -->

连接上来的客户端会得到带有 `sec-websocket-protocol: graphql-transport-ws` 的 `101 Switching Protocols`、确认消息、半秒后的变更，以及一次关闭。与 SSE 一样，`templateType`（`VELOCITY` 或 `MUSTACHE`）会针对升级请求把每条文本消息作为模板渲染；二进制消息始终原样发送。只对其匹配的操作作答的订阅见 [GraphQL](graphql.md)。

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 以 LLM 提供商的身份作答，包括流和工具调用 | [LLM 响应模拟](llm-response-mocking.md) |
| 让助手替你创建并检查这些模拟 | [MCP 工具](mcp-tools.md) |
| 记录真实的 MCP 服务器或智能体并回放 | [检查智能体流量](ai-traffic-inspection.md) |
| 模拟 gRPC 流或事件驱动的 API | [gRPC](grpc.md)、[AsyncAPI](asyncapi.md) |
