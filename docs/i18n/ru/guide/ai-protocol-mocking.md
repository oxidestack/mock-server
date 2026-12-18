# Имитация MCP и A2A

<!-- languages:begin -->
[English](../../../guide/ai-protocol-mocking.md) · **Русский** · [中文](../../zh/guide/ai-protocol-mocking.md) · [Español](../../es/guide/ai-protocol-mocking.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-protocol-mocking.md: a42a0a2beda5 -->

ИИ-приложение редко общается только с моделью. Оно вызывает инструменты на MCP-серверах, поручает работу другим агентам
по A2A и читает ответы, которые приходят потоком server-sent events или по WebSocket. Чтобы его протестировать, сервер
играет другую сторону каждого из этих протоколов: MCP-сервер с инструментами, которые вы описали, A2A-агента с навыками
и ответами, которые вы выбрали, поток событий в заданном вами темпе. Эта страница об имитации серверов, к которым
подключается *ваше* приложение; собственная конечная точка MCP сервера, через которую им управляет ассистент, описана в
разделе [Настройка MCP](mcp-setup.md), а имитация самих провайдеров моделей — в разделе
[Имитация ответов LLM](llm-response-mocking.md).

```mermaid
flowchart TD
    accTitle: Что подменяет сервер вокруг ИИ-приложения
    A[Ваше ИИ-приложение] -->|POST /mcp tools/call| M[mock-server]
    A -->|GET /.well-known/agent.json, POST /a2a| M
    A -->|GET /inventory/42/changes, text/event-stream| M
    A -->|WebSocket /inventory/updates| M
```

Примеры построены вокруг складского ассистента: агента, который запрашивает уровни запасов у MCP-сервера
`inventory-tools`, передаёт вопросы A2A-агенту `stock-agent` и следит за изменением запасов как за потоком.

Всё это строится из трёх возможностей, которые есть у любого ожидания: сопоставлять тело JSON-RPC по его методу,
отвечать шаблоном, который повторяет id JSON-RPC запроса, и отвечать потоком событий или сообщений WebSocket.
Построители в клиентах для MCP и A2A пишут эти ожидания за вас; вкладки REST API показывают сами ожидания.

## Имитация MCP-сервера

Ваше приложение подключается к MCP-серверу по адресу `/mcp`, перечисляет его инструменты и вызывает `check_stock`.
Построители принимают имя сервера, его инструменты (со схемой входа и текстом, которым отвечает каждый), его ресурсы и
подсказки и создают по одному ожиданию на каждый метод протокола:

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

Вкладка REST подробно показывает часть про инструмент; ресурсы и подсказки устроены по тому же образцу (ниже). Теперь
MCP-клиент получает ответ инструмента с повторённым собственным id JSON-RPC:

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

### Что создают построители

| Метод | Чем сопоставляется | Что отвечает |
| --- | --- | --- |
| `initialize` | метод JSON-RPC | версию протокола (`2025-06-18`, если не задана через `withProtocolVersion`), возможности объявленного вами, имя и версию сервера |
| `notifications/initialized` | метод JSON-RPC | `200` с `{}` |
| `ping` | метод JSON-RPC | пустой результат |
| `tools/list`, `resources/list`, `prompts/list` | метод JSON-RPC | инструменты (имя, описание, схема входа), ресурсы (URI, имя, описание, MIME-тип) или подсказки (имя, описание, аргументы) |
| `tools/call` | путь JSON по `method` и `params.name`, по одному на инструмент | текст инструмента как `content` и `isError`: `respondingWith(text, true)` делает инструмент, который завершается ошибкой |
| `resources/read` | путь JSON по `method` и `params.uri`, по одному на ресурс | содержимое ресурса с его MIME-типом (по умолчанию `application/json`) |
| `prompts/get` | путь JSON по `method` и `params.name`, по одному на подсказку | сообщения подсказки, каждое со своей ролью |

Каждый ответ — шаблон Velocity, который копирует id запроса (`$!{request.jsonRpcRawId}`), число или строку, в ответ.
`withToolsCapability()`, `withResourcesCapability()` и `withPromptsCapability()` объявляют возможность, в которой пока
ничего нет. Матчер по пути JSON читает тело как JSON, когда запрос сообщает об этом в `Content-Type`, как это делают
MCP-клиенты. Последнее ожидание на вкладке REST, с приоритетом `-1`, отвечает на любой другой метод ошибкой JSON-RPC
`-32601`; построитель его не добавляет.

### Проверка имитации по протоколу

Инструмент [`run_mcp_contract_test`](mcp-tools.md) проверяет, что конечная точка MCP отвечает на
основные методы так, как требует протокол. Запущенный против имитации с вкладки REST, с `toolName`, равным
`check_stock`, он проходит все шесть проверок: `initialize`, `notifications/initialized`, `ping`, `tools/list`, отказ
на неизвестный метод и `tools/call`. Тот же инструмент проверяет и настоящий MCP-сервер, который вы построили.

## Имитация A2A-агента

Ваше приложение находит агента по его **карточке агента** (agent card) и отправляет ему задачи как вызовы JSON-RPC.
Построители принимают данные карточки и навыки, ответ на задачи по умолчанию и ответы на сообщения, подходящие под
шаблон:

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

Затем клиент находит агента и отправляет ему задачу:

```mermaid
sequenceDiagram
    accTitle: A2A-клиент обнаруживает имитируемого агента и отправляет ему задачу
    participant C as Ваше приложение
    participant M as mock-server
    C->>M: GET /.well-known/agent.json
    M-->>C: карточка stock-agent, навык check-stock
    C->>M: POST /a2a tasks/send "How many of item 42 are left?"
    M-->>C: задача выполнена, "Item 42 has 3 in stock."
    C->>M: POST /a2a tasks/send "And item 7?"
    M-->>C: задача не удалась, "Item 7 is not sold here."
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

Сообщение, подходящее под `.*item 7.*`, получает вместо этого неудавшуюся задачу; обработчики проверяются в порядке
добавления, до ответа по умолчанию. При включённой потоковой передаче `message/stream` отвечает тремя событиями:
`working`, ответом как артефактом и `completed` с `final: true`.

### Что создают построители

| Запрос | Что отвечает |
| --- | --- |
| `GET /.well-known/agent.json` (`withAgentCardPath` переносит его) | карточку: имя, описание, версию, URL (`http://localhost/<path>`, если не задан), возможности, навыки |
| `tasks/send`, подходящий под шаблон обработчика (по первой текстовой части сообщения) | текст этого обработчика, задачу `completed` или `failed`, когда обработчик говорит, что это ошибка |
| `tasks/send`, `tasks/get` | ответ по умолчанию, задачу `completed` |
| `tasks/cancel` | задачу `canceled` |
| `message/stream`, при `withStreaming()` (`withStreamingMethod("tasks/sendSubscribe")` для прежнего имени) | события статуса и артефакта как server-sent events, каждое — ответ JSON-RPC |
| `tasks/pushNotificationConfig/set`, при `withPushNotifications(url)` | конфигурацию, повторённую в ответе |

Путь построителей — `/a2a`, если вы его не задали, а ответ по умолчанию — `Task completed successfully`. С
`withPushNotifications("http://localhost:9999/a2a/callback")` карточка сообщает `pushNotifications: true`, а каждый
`tasks/send` дополнительно отправляет выполненную задачу на этот URL, по-прежнему отвечая вызывающему. В виде ожидания
это переопределяющий пересылаемый запрос к вебхуку с шаблоном ответа для вызывающего:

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

## Сопоставление вызова JSON-RPC

MCP и A2A — это JSON-RPC 2.0, как и многие другие протоколы. Матчер тела `JSON_RPC` сопоставляет запрос, тело которого
является вызовом JSON-RPC указанного метода, а с `paramsSchema` ещё и только когда его `params` соответствуют схеме
JSON Schema. Здесь для резервирования нужны SKU и количество не меньше 1:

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

Вызов с обоими параметрами совпадает; вызов без `quantity` не совпадает и получает `404`:

```bash status=200,404
curl -s http://localhost:1080/rpc -d '{"jsonrpc": "2.0", "id": 5, "method": "inventory.reserve", "params": {"sku": "42", "quantity": 2}}'
curl -s http://localhost:1080/rpc -d '{"jsonrpc": "2.0", "id": 6, "method": "inventory.reserve", "params": {"sku": "42"}}'
```

Чтобы отвечать с id самого вызывающего, как должен JSON-RPC-сервер, отвечайте шаблоном ответа и
`$!{request.jsonRpcRawId}`, как в примерах MCP и A2A выше. Чтобы сопоставлять по значению параметра, а не по его форме,
используйте матчер `JSON_PATH`, `$[?(@.method == 'tools/call' && @.params.name == 'check_stock')]`. Все матчеры
описаны на странице [Матчеры тела](body-matchers.md).

## Потоки server-sent events

Транспорт Streamable HTTP в MCP, потоковая передача в A2A и большинство API моделей отправляют ответы как
**server-sent events** (SSE): ответ типа `text/event-stream`, который остаётся открытым и доставляет события одно за
другим. `httpSseResponse` отвечает перечисленными вами событиями, у каждого из которых могут быть имя `event`, `id`,
`retry`, `comment` и `delay`. Здесь запасы товара 42 меняются дважды с интервалом в полсекунды, затем следует заметка:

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

Данные из нескольких строк уходят несколькими строками `data:`, как требует SSE. `closeConnection` завершает поток
после последнего события; без него соединение остаётся открытым. `delay` на самом `httpSseResponse` задерживает весь
ответ.

`closeDelay` задаёт, как долго поток остаётся открытым после последнего события (или после заголовка, если событий
нет), прежде чем завершится; это объект `delay`, например `{ "timeUnit": "SECONDS", "value": 10 }`. Без него поток
завершается сразу после последнего события, из-за чего большинство SSE-клиентов тут же переподключаются.
`record_llm_fixtures` задаёт его для полностью записанного потока, так что воспроизведение заканчивается тогда же, когда
закончилась запись.

`keepStreamOpen: true` оставляет поток открытым насовсем: после последнего события (или заголовка) ничего больше не пишется, а `closeDelay` игнорируется. Поток заканчивается, когда клиент уходит или сервер останавливается, как у бэкенда, который держит поток открытым бесконечно; у потока JSON-массива закрывающей скобки не будет. Когда сервер останавливается как процесс, поток обрывается вместе с остальными соединениями.

`comment` пишется перед остальными полями события: двоеточие, затем каждая строка комментария ровно как задана, так что
`"keep-alive"` отправляет `:keep-alive`, а `" keep-alive"` отправляет `: keep-alive`. Перевод строки внутри комментария
лишь начинает ещё одну строку комментария. Клиенты комментарии игнорируют, поэтому событие только с комментарием, это
сигнал живости: он поддерживает соединение и ничего не доставляет; своё `delay` оно сохраняет. При заданном
`templateType` комментарий обрабатывается как `data`.

**События по запросу.** Если `templateType` равен `VELOCITY` или `MUSTACHE`, `data` каждого события — это
[шаблон ответа](response-templates.md), отображаемый по запросу, со всем, что может использовать шаблон ответа: поля
запроса, пути JSON, помощники, поддельные данные, состояние сценария. Без него события уходят в точности как написаны.
Этот поток называет тот товар, о котором спросили:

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

Шаблонам `JAVASCRIPT` нужен движок JavaScript, которого в этом сервере нет; шаблоны для SSE и WebSocket пишите на
Velocity или Mustache.

## Сообщения через WebSocket

`httpWebSocketResponse` принимает обновление до WebSocket и отправляет перечисленные вами сообщения, текстовые или
двоичные (base64), у каждого из которых может быть `delay`. `subprotocol` возвращается в рукопожатии, поэтому
подключаются и клиенты, настаивающие на нём, например `graphql-transport-ws` или `graphql-ws` из GraphQL. Здесь —
подписка GraphQL на изменения запасов:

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

Подключившийся клиент получает `101 Switching Protocols` с `sec-websocket-protocol: graphql-transport-ws`,
подтверждение, через полсекунды изменение и закрытие. Как и в SSE, `templateType` (`VELOCITY` или `MUSTACHE`)
отображает каждое текстовое сообщение как шаблон по запросу на обновление; двоичные сообщения всегда отправляются как
есть. Подписки, отвечающие только на подходящие им операции, описаны на странице [GraphQL](graphql.md).

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| отвечать как провайдер LLM, включая потоки и вызовы инструментов | [Имитация ответов LLM](llm-response-mocking.md) |
| поручить ассистенту создавать и проверять эти моки | [Инструменты MCP](mcp-tools.md) |
| записать настоящий MCP-сервер или агента и воспроизвести его | [Инспекция трафика агента](ai-traffic-inspection.md) |
| имитировать потоки gRPC или событийные API | [gRPC](grpc.md), [AsyncAPI](asyncapi.md) |
