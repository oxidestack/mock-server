# Simulación de MCP y A2A

<!-- languages:begin -->
[English](../../../guide/ai-protocol-mocking.md) · [Русский](../../ru/guide/ai-protocol-mocking.md) · [中文](../../zh/guide/ai-protocol-mocking.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/ai-protocol-mocking.md: a42a0a2beda5 -->

Una aplicación de IA rara vez habla solo con un modelo. Llama a herramientas de servidores MCP, delega trabajo en otros
agentes mediante A2A y lee respuestas transmitidas como server-sent events o enviadas por un WebSocket. Para probarla,
el servidor hace de la otra parte de cada uno de estos protocolos: un servidor MCP con las herramientas que usted
define, un agente A2A con las habilidades y respuestas que elija, un flujo de eventos al ritmo que establezca. Esta
página trata de simular los servidores a los que se conecta *su* aplicación; el propio endpoint MCP del servidor, que
permite a un asistente manejarlo, es [Configuración de MCP](mcp-setup.md), y simular los propios proveedores de modelos
es [Simulación de respuestas de LLM](llm-response-mocking.md).

```mermaid
flowchart TD
    accTitle: Lo que sustituye el servidor alrededor de una aplicación de IA
    A[Su aplicación de IA] -->|POST /mcp tools/call| M[mock-server]
    A -->|GET /.well-known/agent.json, POST /a2a| M
    A -->|GET /inventory/42/changes, text/event-stream| M
    A -->|WebSocket /inventory/updates| M
```

Los ejemplos siguen a un asistente de existencias: un agente que pide niveles de existencias a un servidor MCP llamado
`inventory-tools`, pasa preguntas a un agente A2A llamado `stock-agent` y observa cómo cambian las existencias como un
flujo.

Todo se construye con tres cosas que puede hacer cualquier expectativa: coincidir con un cuerpo JSON-RPC por su método,
responder con una plantilla que repite el id JSON-RPC de la solicitud y responder con un flujo de eventos o mensajes
WebSocket. Los constructores de MCP y A2A de los clientes escriben esas expectativas por usted; las pestañas de la API
REST muestran las expectativas en sí.

## Simular un servidor MCP

Su aplicación se conecta a un servidor MCP en `/mcp`, enumera sus herramientas y llama a `check_stock`. Los
constructores reciben el nombre del servidor, sus herramientas (con un esquema de entrada y el texto con que responde
cada una), sus recursos y sus prompts, y crean una expectativa por cada método del protocolo:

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

La pestaña REST detalla la parte de la herramienta; los recursos y los prompts siguen el mismo patrón (más abajo).
Ahora un cliente MCP recibe la respuesta de la herramienta, con su propio id JSON-RPC repetido:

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

### Lo que crean los constructores

| Método | Se identifica por | Responde |
| --- | --- | --- |
| `initialize` | método JSON-RPC | la versión del protocolo (`2025-06-18` salvo que se fije con `withProtocolVersion`), las capacidades de lo que haya declarado, el nombre y la versión del servidor |
| `notifications/initialized` | método JSON-RPC | `200` con `{}` |
| `ping` | método JSON-RPC | un resultado vacío |
| `tools/list`, `resources/list`, `prompts/list` | método JSON-RPC | las herramientas (nombre, descripción, esquema de entrada), los recursos (URI, nombre, descripción, tipo MIME) o los prompts (nombre, descripción, argumentos) |
| `tools/call` | una ruta JSON sobre `method` y `params.name`, una por herramienta | el texto de la herramienta como `content`, e `isError`: `respondingWith(text, true)` crea una herramienta que falla |
| `resources/read` | una ruta JSON sobre `method` y `params.uri`, una por recurso | el contenido del recurso, con su tipo MIME (`application/json` por defecto) |
| `prompts/get` | una ruta JSON sobre `method` y `params.name`, una por prompt | los mensajes del prompt, cada uno con su rol |

Cada respuesta es una plantilla Velocity que copia el id de la solicitud (`$!{request.jsonRpcRawId}`), un número o una
cadena, en la respuesta. `withToolsCapability()`, `withResourcesCapability()` y `withPromptsCapability()` anuncian una
capacidad sin nada todavía en ella. Un matcher de ruta JSON lee el cuerpo como JSON cuando la solicitud lo indica en su
`Content-Type`, como hacen los clientes MCP. La última expectativa de la pestaña REST, con prioridad `-1`, responde a
cualquier otro método con el error JSON-RPC `-32601`, que un constructor no añade.

### Comprobar el mock contra el protocolo

La herramienta [`run_mcp_contract_test`](mcp-tools.md) comprueba que un endpoint MCP responde a
los métodos básicos como quiere el protocolo. Ejecutada contra el mock de la pestaña REST, con `toolName` en
`check_stock`, supera las seis comprobaciones: `initialize`, `notifications/initialized`, `ping`, `tools/list`, el
rechazo de un método desconocido y un `tools/call`. La misma herramienta comprueba un servidor MCP real que haya
construido.

## Simular un agente A2A

Su aplicación encuentra al agente por su **tarjeta de agente** (agent card) y le envía tareas como llamadas JSON-RPC.
Los constructores reciben los datos de la tarjeta y sus habilidades, una respuesta predeterminada para las tareas y
respuestas para los mensajes que coinciden con un patrón:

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

Un cliente encuentra entonces al agente y le envía una tarea:

```mermaid
sequenceDiagram
    accTitle: Un cliente A2A descubre al agente simulado y le envía una tarea
    participant C as Su aplicación
    participant M as mock-server
    C->>M: GET /.well-known/agent.json
    M-->>C: tarjeta de stock-agent, habilidad check-stock
    C->>M: POST /a2a tasks/send "How many of item 42 are left?"
    M-->>C: tarea completada, "Item 42 has 3 in stock."
    C->>M: POST /a2a tasks/send "And item 7?"
    M-->>C: tarea fallida, "Item 7 is not sold here."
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

Un mensaje que coincide con `.*item 7.*` recibe en cambio la tarea fallida; los manejadores se prueban en el orden en
que los añade, antes de la respuesta predeterminada. Con el streaming activado, `message/stream` responde con tres
eventos: `working`, la respuesta como artefacto y `completed` con `final: true`.

### Lo que crean los constructores

| Solicitud | Responde |
| --- | --- |
| `GET /.well-known/agent.json` (`withAgentCardPath` para moverla) | la tarjeta: nombre, descripción, versión, URL (`http://localhost/<path>` salvo que se fije), capacidades, habilidades |
| `tasks/send` que coincide con el patrón de un manejador (sobre la primera parte de texto del mensaje) | el texto de ese manejador, la tarea `completed`, o `failed` cuando el manejador dice que es un error |
| `tasks/send`, `tasks/get` | la respuesta predeterminada, la tarea `completed` |
| `tasks/cancel` | la tarea `canceled` |
| `message/stream`, con `withStreaming()` (`withStreamingMethod("tasks/sendSubscribe")` para el nombre anterior) | los eventos de estado y de artefacto como server-sent events, cada uno una respuesta JSON-RPC |
| `tasks/pushNotificationConfig/set`, con `withPushNotifications(url)` | la configuración, repetida |

La ruta de los constructores es `/a2a` cuando no se da ninguna, y la respuesta predeterminada es
`Task completed successfully`. Con `withPushNotifications("http://localhost:9999/a2a/callback")`, la tarjeta dice
`pushNotifications: true`, y cada `tasks/send` envía además la tarea completada a esa URL sin dejar de responder al
llamante. Como expectativa, es una solicitud reenviada con sobrescritura (override-forwarded request) hacia el webhook
con una plantilla de respuesta para el llamante:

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

## Hacer coincidir una llamada JSON-RPC

MCP y A2A son JSON-RPC 2.0, y también lo son muchos otros protocolos. Un matcher de cuerpo `JSON_RPC` coincide con una
solicitud cuyo cuerpo es una llamada JSON-RPC a un método y, con `paramsSchema`, solo cuando sus `params` cumplen un
esquema JSON. Aquí una reserva necesita un SKU y una cantidad de al menos 1:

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

Una llamada con ambos parámetros coincide; una sin `quantity` no coincide y recibe `404`:

```bash status=200,404
curl -s http://localhost:1080/rpc -d '{"jsonrpc": "2.0", "id": 5, "method": "inventory.reserve", "params": {"sku": "42", "quantity": 2}}'
curl -s http://localhost:1080/rpc -d '{"jsonrpc": "2.0", "id": 6, "method": "inventory.reserve", "params": {"sku": "42"}}'
```

Para responder con el id del propio llamante, como debe hacer un servidor JSON-RPC, responda con una plantilla de
respuesta y `$!{request.jsonRpcRawId}`, como en los ejemplos de MCP y A2A anteriores. Para coincidir con el valor de un
parámetro en lugar de con su forma, use un matcher `JSON_PATH`,
`$[?(@.method == 'tools/call' && @.params.name == 'check_stock')]`. [Matchers de cuerpo](body-matchers.md) los tiene
todos.

## Transmitir server-sent events

El transporte Streamable HTTP de MCP, el streaming de A2A y la mayoría de las API de modelos envían sus respuestas como
**server-sent events** (SSE): una respuesta de tipo `text/event-stream` que permanece abierta y entrega eventos uno a
uno. Un `httpSseResponse` responde con los eventos que enumere, cada uno con un nombre `event`, `id`, `retry`, `comment` y `delay`
opcionales. Aquí las existencias del artículo 42 cambian dos veces, con medio segundo de diferencia, y luego sigue una
nota:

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

Los datos que ocupan varias líneas salen como varias líneas `data:`, como exige SSE. `closeConnection` termina el flujo
tras el último evento; sin ella, la conexión permanece abierta. `delay` en el propio `httpSseResponse` retrasa toda la
respuesta.

`closeDelay` es cuánto tiempo permanece abierto el flujo tras su último evento (o tras la cabecera, si no hay eventos)
antes de terminar, como un objeto `delay` como `{ "timeUnit": "SECONDS", "value": 10 }`. Sin él, el flujo termina justo
tras su último evento, lo que hace que la mayoría de los clientes SSE se reconecten de inmediato. `record_llm_fixtures`
lo fija en un flujo grabado completo, de modo que la reproducción termina cuando terminó la grabación.

`keepStreamOpen: true` mantiene el flujo abierto de forma indefinida: tras el último evento (o la cabecera) no se escribe nada más y `closeDelay` se ignora. El flujo termina cuando el cliente se va o cuando el servidor se detiene, como lo haría un backend que mantiene un flujo abierto sin fin, y un flujo de array JSON nunca recibe su corchete de cierre. Cuando el servidor se detiene como proceso, el flujo se corta junto con el resto de las conexiones.

Un `comment` se escribe antes de los demás campos del evento: dos puntos y luego cada línea del comentario tal como
está escrita, de modo que `"keep-alive"` envía `:keep-alive` y `" keep-alive"` envía `: keep-alive`. Un salto de línea
dentro de un comentario solo inicia otra línea de comentario. Los clientes ignoran los comentarios, así que un evento con
solo un comentario es un latido que mantiene viva la conexión y no entrega nada; conserva su `delay`. Con
`templateType` definido, el comentario se procesa como `data`.

**Eventos a partir de la solicitud.** Con `templateType` en `VELOCITY` o `MUSTACHE`, el `data` de cada evento es una
[plantilla de respuesta](response-templates.md) renderizada contra la solicitud, con todo lo que puede usar una plantilla
de respuesta: campos de la solicitud, rutas JSON, ayudantes, datos falsos, estado de escenario. Sin ello, los eventos
salen exactamente como están escritos. Este flujo nombra el artículo que se haya pedido:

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

Las plantillas `JAVASCRIPT` necesitan un motor de JavaScript, que este servidor no incluye; escriba las plantillas de
SSE y WebSocket en Velocity o Mustache.

## Enviar mensajes por un WebSocket

Un `httpWebSocketResponse` acepta la actualización a WebSocket y envía los mensajes que enumere, de texto o binarios
(base64), cada uno con un `delay` opcional. `subprotocol` se devuelve en el handshake, de modo que se conectan los
clientes que insisten en uno, como `graphql-transport-ws` o `graphql-ws` de GraphQL. Aquí, una suscripción GraphQL a
los cambios de existencias:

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

Un cliente que se conecta recibe `101 Switching Protocols` con `sec-websocket-protocol: graphql-transport-ws`, el
acuse de recibo, el cambio medio segundo después y un cierre. Igual que con SSE, `templateType` (`VELOCITY` o
`MUSTACHE`) renderiza cada mensaje de texto como una plantilla contra la solicitud de actualización; los mensajes
binarios se envían siempre tal cual. [GraphQL](graphql.md) trata de las suscripciones que responden solo a las
operaciones con las que coinciden.

## Adónde ir después

| Para | Lea |
| --- | --- |
| responder como un proveedor de LLM, con flujos y llamadas a herramientas incluidos | [Simulación de respuestas de LLM](llm-response-mocking.md) |
| dejar que un asistente cree y compruebe estos mocks por usted | [Herramientas MCP](mcp-tools.md) |
| registrar un servidor MCP o un agente reales y reproducirlo | [Inspección del tráfico de agentes](ai-traffic-inspection.md) |
| simular flujos gRPC o API orientadas a eventos | [gRPC](grpc.md), [AsyncAPI](asyncapi.md) |
