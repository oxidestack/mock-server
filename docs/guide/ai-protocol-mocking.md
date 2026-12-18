# MCP and A2A mocking

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/ai-protocol-mocking.md) · [中文](../i18n/zh/guide/ai-protocol-mocking.md) · [Español](../i18n/es/guide/ai-protocol-mocking.md)
<!-- languages:end -->

An AI application rarely talks only to a model. It calls tools on MCP servers, delegates work to other agents over
A2A, and reads answers streamed as server-sent events or pushed over a WebSocket. To test it, the server plays the
other side of each of these: an MCP server with the tools you script, an A2A agent with the skills and answers you
choose, a stream of events at the pace you set. This page is about mocking the servers *your* application connects to;
the server's own MCP endpoint, which lets an assistant drive it, is [MCP setup](mcp-setup.md), and mocking the model
providers themselves is [LLM response mocking](llm-response-mocking.md).

```mermaid
flowchart TD
    accTitle: What the server stands in for around an AI application
    A[Your AI application] -->|POST /mcp tools/call| M[mock-server]
    A -->|GET /.well-known/agent.json, POST /a2a| M
    A -->|GET /inventory/42/changes, text/event-stream| M
    A -->|WebSocket /inventory/updates| M
```

The examples follow a stock assistant: an agent that asks an MCP server called `inventory-tools` for stock levels,
hands questions to an A2A agent called `stock-agent`, and watches stock change as a stream.

All of it is built from three things every expectation can do: match a JSON-RPC body by its method, answer with a
template that echoes the request's JSON-RPC id, and answer with a stream of events or WebSocket messages. The
clients' MCP and A2A builders write those expectations for you; the REST API tabs show the expectations themselves.

## Mock an MCP server

Your application connects to an MCP server at `/mcp`, lists its tools and calls `check_stock`. The builders take the
server's name, its tools (with an input schema and the text each answers with), its resources and its prompts, and
create one expectation per protocol method:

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

The REST tab spells out the tool part; resources and prompts follow the same pattern (below). Now an MCP client gets
the tool's answer, with its own JSON-RPC id echoed:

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

### What the builders create

| Method | Matched by | Answers |
| --- | --- | --- |
| `initialize` | JSON-RPC method | the protocol version (`2025-06-18` unless set with `withProtocolVersion`), the capabilities of what you declared, the server's name and version |
| `notifications/initialized` | JSON-RPC method | `200` with `{}` |
| `ping` | JSON-RPC method | an empty result |
| `tools/list`, `resources/list`, `prompts/list` | JSON-RPC method | the tools (name, description, input schema), resources (URI, name, description, MIME type) or prompts (name, description, arguments) |
| `tools/call` | a JSON path on `method` and `params.name`, one per tool | the tool's text as `content`, and `isError`: `respondingWith(text, true)` makes a failing tool |
| `resources/read` | a JSON path on `method` and `params.uri`, one per resource | the resource's content, with its MIME type (`application/json` by default) |
| `prompts/get` | a JSON path on `method` and `params.name`, one per prompt | the prompt's messages, each with its role |

Every answer is a Velocity template that copies the request's id (`$!{request.jsonRpcRawId}`), a number or a string,
into the response. `withToolsCapability()`, `withResourcesCapability()` and `withPromptsCapability()` advertise a
capability with nothing in it yet. A JSON path matcher reads the body as JSON when the request says so in its
`Content-Type`, as MCP clients do. The REST tab's last expectation, with priority `-1`, answers every other method
with the JSON-RPC error `-32601`, which a builder does not add.

### Check the mock against the protocol

The tool [`run_mcp_contract_test`](mcp-tools.md#run_mcp_contract_test) checks that an MCP endpoint answers the core
methods as the protocol wants. Run against the REST tab's mock, with `toolName` set to `check_stock`, it passes all
six checks: `initialize`, `notifications/initialized`, `ping`, `tools/list`, the refusal of an unknown method, and a
`tools/call`. The same tool checks a real MCP server you built.

## Mock an A2A agent

Your application finds the agent through its **agent card** and sends it tasks as JSON-RPC calls. The builders take
the card's details and skills, a default answer for tasks, and answers for messages that match a pattern:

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

A client then finds the agent and sends it a task:

```mermaid
sequenceDiagram
    accTitle: An A2A client discovers the mocked agent and sends it a task
    participant C as Your application
    participant M as mock-server
    C->>M: GET /.well-known/agent.json
    M-->>C: card of stock-agent, skill check-stock
    C->>M: POST /a2a tasks/send "How many of item 42 are left?"
    M-->>C: task completed, "Item 42 has 3 in stock."
    C->>M: POST /a2a tasks/send "And item 7?"
    M-->>C: task failed, "Item 7 is not sold here."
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

A message matching `.*item 7.*` gets the failed task instead; handlers are tried in the order you add them, before
the default answer. With streaming on, `message/stream` answers with three events: `working`, the answer as an
artifact, and `completed` with `final: true`.

### What the builders create

| Request | Answers |
| --- | --- |
| `GET /.well-known/agent.json` (`withAgentCardPath` to move it) | the card: name, description, version, URL (`http://localhost/<path>` unless set), capabilities, skills |
| `tasks/send` matching a handler's pattern (on the first text part of the message) | that handler's text, the task `completed`, or `failed` when the handler says it is an error |
| `tasks/send`, `tasks/get` | the default answer, the task `completed` |
| `tasks/cancel` | the task `canceled` |
| `message/stream`, with `withStreaming()` (`withStreamingMethod("tasks/sendSubscribe")` for the older name) | the status and artifact events as server-sent events, each a JSON-RPC response |
| `tasks/pushNotificationConfig/set`, with `withPushNotifications(url)` | the configuration, echoed |

The builders' path is `/a2a` when you give none, and the default answer `Task completed successfully`. With
`withPushNotifications("http://localhost:9999/a2a/callback")`, the card says `pushNotifications: true`, and each
`tasks/send` also posts the completed task to that URL while still answering the caller. As an expectation, that is an
override-forwarded request to the webhook with a response template for the caller:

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

## Match a JSON-RPC call

MCP and A2A are JSON-RPC 2.0, and so are many other protocols. A `JSON_RPC` body matcher matches a request whose body
is a JSON-RPC call to a method, and, with `paramsSchema`, only when its `params` meet a JSON Schema. Here a reservation
needs a SKU and a quantity of at least 1:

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

A call with both parameters matches; one without `quantity` does not, and gets `404`:

```bash status=200,404
curl -s http://localhost:1080/rpc -d '{"jsonrpc": "2.0", "id": 5, "method": "inventory.reserve", "params": {"sku": "42", "quantity": 2}}'
curl -s http://localhost:1080/rpc -d '{"jsonrpc": "2.0", "id": 6, "method": "inventory.reserve", "params": {"sku": "42"}}'
```

To answer with the caller's own id, as a JSON-RPC server must, answer with a response template and
`$!{request.jsonRpcRawId}`, as the MCP and A2A examples above do. To match on a parameter's value rather than its shape,
use a `JSON_PATH` matcher, `$[?(@.method == 'tools/call' && @.params.name == 'check_stock')]`.
[Body matchers](body-matchers.md) has every one.

## Stream server-sent events

MCP's Streamable HTTP transport, A2A's streaming and most model APIs send their answers as **server-sent events**
(SSE): a response of type `text/event-stream` that stays open and delivers events one by one. An `httpSseResponse`
answers with the events you list, each with an optional `event` name, `id`, `retry`, `comment` and `delay`. Here the stock of
item 42 changes twice, half a second apart, then a note follows:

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

Data spanning several lines goes out as several `data:` lines, as SSE requires. `closeConnection` ends the stream after
the last event; without it, the connection stays open. `delay` on the `httpSseResponse` itself holds back the whole
response.

`closeDelay` is how long the stream stays open after its last event (or after the head, when there are no events)
before it ends, as a `delay` object such as `{ "timeUnit": "SECONDS", "value": 10 }`. Without it the stream ends
right after its last event, which makes most SSE clients reconnect at once. `record_llm_fixtures` sets it on a complete
recorded stream, so the replay ends when the recording did.

`keepStreamOpen: true` keeps the stream open for good: nothing more is written after the last event (or the head), and
`closeDelay` is ignored. The stream ends when the client leaves or when the server stops, as a backend that holds a
stream open indefinitely would, and a JSON array stream never gets its closing bracket. When the server
stops as a process, the stream is cut with the rest of the connections.

A `comment` is written before the event's other fields: a colon, then each line of the comment exactly as written, so
`"keep-alive"` sends `:keep-alive` and `" keep-alive"` sends `: keep-alive`. A line break inside a comment only starts
another comment line. Clients ignore comments, so an event with nothing but a comment is a heartbeat that keeps the
connection warm and dispatches nothing; it keeps its `delay`. With `templateType` set, the comment is rendered like
`data`.

**Events from the request.** With `templateType` set to `VELOCITY` or `MUSTACHE`, each event's `data` is a
[response template](response-templates.md) rendered against the request, with everything a response template can use:
request fields, JSON paths, helpers, fake data, scenario state. Without it, events go out exactly as written. This
stream names whatever item was asked for:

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

`JAVASCRIPT` templates need a JavaScript engine, which this server does not include; write SSE and WebSocket templates
in Velocity or Mustache.

## Push messages over a WebSocket

An `httpWebSocketResponse` accepts the WebSocket upgrade and sends the messages you list, text or binary (base64),
each with an optional `delay`. `subprotocol` is returned in the handshake, so clients that insist on one, such as
GraphQL's `graphql-transport-ws` or `graphql-ws`, connect. Here a GraphQL subscription to stock changes:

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

A client that connects gets `101 Switching Protocols` with `sec-websocket-protocol: graphql-transport-ws`, the
acknowledgement, the change half a second later, and a close. As with SSE, `templateType` (`VELOCITY` or `MUSTACHE`)
renders each text message as a template against the upgrade request; binary messages are always sent as they are.
[GraphQL](graphql.md) covers subscriptions that answer only the operations they match.

## Where to go next

| To | Read |
| --- | --- |
| answer as an LLM provider, streams and tool calls included | [LLM response mocking](llm-response-mocking.md) |
| let an assistant create and check these mocks for you | [MCP tools](mcp-tools.md) |
| record a real MCP server or agent and replay it | [Inspecting agent traffic](ai-traffic-inspection.md#record-once-replay-in-tests) |
| mock gRPC streams or event-driven APIs | [gRPC](grpc.md), [AsyncAPI](asyncapi.md) |
