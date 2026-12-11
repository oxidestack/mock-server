# Configuración de MCP

<!-- languages:begin -->
[English](../../../guide/mcp-setup.md) · [Русский](../../ru/guide/mcp-setup.md) · [中文](../../zh/guide/mcp-setup.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/mcp-setup.md: d9fd8993b6db -->

Cada mock-server en ejecución sirve un endpoint del Model Context Protocol (MCP) en `/mockserver/mcp`, en el mismo puerto
que las simulaciones. Conecta tu asistente de programación con IA una sola vez y el asistente podrá crear expectativas,
verificar peticiones y explicar fallos cuando se lo pidas, con las herramientas del propio servidor. Esta página conecta un
asistente y comprueba que funciona.

```mermaid
sequenceDiagram
    accTitle: Un asistente abre una sesión MCP y llama a una herramienta
    participant A as Asistente de IA
    participant M as mock-server
    A->>M: POST /mockserver/mcp initialize
    M-->>A: 200, cabecera Mcp-Session-Id
    A->>M: notifications/initialized
    M-->>A: 202 Accepted
    A->>M: tools/call create_expectation
    M-->>A: 200, el id de la expectativa
```

## Inicia el servidor

Sirve cualquier forma de ejecutar el servidor ([Ejecutar el servidor](../../../guide/running.md)); el endpoint está activado por defecto:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

La dirección que debes darle a tu asistente es la del servidor seguida de `/mockserver/mcp`:

```text
http://localhost:1080/mockserver/mcp
```

Si el servidor se ejecuta en otro sitio, en otro puerto o detrás de TLS, cambia la dirección en consecuencia. El endpoint
habla el transporte **Streamable HTTP** de MCP, el que los asistentes llaman `http` o `streamable-http`.

## Conecta tu asistente

Elige tu asistente; el nombre del servidor en cada archivo, aquí `mock-server`, es solo la etiqueta que muestra el asistente.

### Claude Code

```sh
claude mcp add --transport http mock-server http://localhost:1080/mockserver/mcp
```

Claude Code encuentra las herramientas del servidor a partir de la siguiente conversación. `claude mcp list` muestra si se
ha conectado.

### Cursor

En el proyecto, crea `.cursor/mcp.json` y reinicia Cursor:

```json
{
  "mcpServers": {
    "mock-server": {
      "type": "streamable-http",
      "url": "http://localhost:1080/mockserver/mcp"
    }
  }
}
```

### Windsurf

El mismo archivo que el de Cursor, en `.windsurf/mcp.json`; reinicia Windsurf para cargarlo.

### Cline

En VS Code, abre el panel de Cline, elige **MCP Servers**, luego **Configure MCP Servers**, y añade el servidor al archivo
que se abre. Cline lo carga en cuanto se guarda el archivo:

```json
{
  "mcpServers": {
    "mock-server": {
      "type": "streamable-http",
      "url": "http://localhost:1080/mockserver/mcp"
    }
  }
}
```

### Continue

En `.continue/config.yaml`, y reinicia Continue:

```yaml
mcpServers:
  - name: mock-server
    type: streamable-http
    url: http://localhost:1080/mockserver/mcp
```

### OpenCode

En `opencode.json`; OpenCode se conecta en su siguiente sesión:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "mock-server": {
      "type": "remote",
      "url": "http://localhost:1080/mockserver/mcp",
      "enabled": true
    }
  }
}
```

### Un agente propio

Cualquier biblioteca cliente de MCP se conecta de la misma manera. Con
[`langchain-mcp-adapters`](https://github.com/langchain-ai/langchain-mcp-adapters) de LangChain, las herramientas del
servidor pasan a ser herramientas de un agente de LangGraph:

```python
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.prebuilt import create_react_agent

client = MultiServerMCPClient({
    "mock-server": {
        "transport": "streamable_http",
        "url": "http://localhost:1080/mockserver/mcp",
    }
})

tools = await client.get_tools()
agent = create_react_agent(model, tools)
```

El agente puede entonces simular una API, cambiar el servidor a grabar tráfico real, convertir lo grabado en simulaciones y
verificar lo que envió tu código, sin ningún código cliente tuyo de por medio.

## Comprueba que funciona

Pídele a tu asistente:

> Crea una simulación en mock-server que responda a GET /inventory/42 con 200 y el JSON {"sku": "42", "inStock": 3}.

Llama a la herramienta [`create_expectation`](../../../guide/mcp-tools.md), y el servidor ya responde a esa petición. El bloque de abajo
hace la misma llamada a mano, para que la petición posterior encuentre una expectativa aunque no haya ningún asistente
conectado:

<!-- example-setup
curl -s -D headers.txt -o /dev/null -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
-->

```bash
SESSION=$(grep -i '^mcp-session-id:' headers.txt | tr -d '\r' | sed 's/^[^:]*: //')
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_expectation","arguments":{
        "method":"GET","path":"/inventory/42",
        "responseBody":{"sku":"42","inStock":3},
        "responseHeaders":{"Content-Type":"application/json"}}}}'
```

Ahora la petición obtiene el nivel de stock:

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 24

{"sku":"42","inStock":3}
```

Si el asistente dice que no tiene esa herramienta, es que no se conectó: comprueba la dirección, que el servidor esté en
ejecución y el log de MCP del asistente. [Depuración con IA](ai-debugging.md) tiene las indicaciones que probar a continuación.

## Habla con el endpoint a mano

Los asistentes lo hacen por ti; lo necesitas para automatizar el endpoint con scripts o para ver lo que ve un asistente. Una
sesión consta de tres pasos:

1. `initialize` abre una sesión. La respuesta lleva una cabecera `Mcp-Session-Id`; cada mensaje posterior la devuelve.
2. La notificación `notifications/initialized` completa la sesión (`202 Accepted`). Hasta entonces, todos los métodos salvo
   `ping` se rechazan.
3. Después `tools/list`, `tools/call`, `resources/*`, `prompts/*` y `sampling/createMessage`.

Abre una sesión y guarda su id en un archivo:

```bash
curl -s -D headers.txt -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}' \
  | jq '.result | {protocolVersion, serverInfo}'
grep -i '^mcp-session-id:' headers.txt | tr -d '\r' | sed 's/^[^:]*: //' > session.txt
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $(cat session.txt)" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
```

```text
{
  "protocolVersion": "2025-06-18",
  "serverInfo": {
    "name": "MockServer",
    "version": "9.2.0"
  }
}
```

Lista las herramientas:

```bash
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $(cat session.txt)" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | jq '.result.tools | length'
```

```text
46
```

Y termina la sesión cuando acabes:

```bash
curl -i -X DELETE http://localhost:1080/mockserver/mcp -H "Mcp-Session-Id: $(cat session.txt)"
```

[Herramientas MCP](../../../guide/mcp-tools.md) muestra cómo vuelve el resultado de una herramienta.

## Cómo se comporta el endpoint

| Qué | Cómo |
| --- | --- |
| Dirección | `/mockserver/mcp` en cada puerto en el que escucha el servidor, por HTTP/1.1, HTTP/2 y HTTP/3, en claro o con TLS |
| Transporte | Streamable HTTP: JSON-RPC 2.0 en un `POST`, respondido con un solo cuerpo JSON (sin flujo de eventos); `GET` responde `405`; `DELETE` con el id de la sesión la termina |
| Versiones del protocolo | `2025-06-18` (la más reciente), `2025-03-26` y `2024-11-05`; el servidor responde con la versión que pidió el cliente, o con `2025-06-18` cuando pidió otra |
| Resultados de herramientas | el resultado como texto JSON en `content`; desde `2025-06-18`, también como `structuredContent` |
| Sesiones | hasta 100 a la vez (abrir una más expulsa la usada hace más tiempo); una sesión inactiva durante una hora caduca. Un id de sesión ausente se responde con `400`, uno desconocido o caducado con `404`: empieza de nuevo con `initialize` |
| Lotes | un array JSON de mensajes se responde con un array de respuestas; `initialize` debe enviarse solo |
| Cómo se llama el servidor a sí mismo | `MockServer`, versión `9.2.0`, en `serverInfo` |
| Registro | los intercambios MCP no se registran como peticiones: nunca aparecen en las peticiones grabadas ni en las verificaciones |

## Desactívalo o protégelo

- **Desactivarlo:** pon [`mcpEnabled`](configuration.md) en `false` (`MOCKSERVER_MCP_ENABLED=false`), y `/mockserver/mcp` se
  sirve entonces como cualquier otra ruta, mediante las expectativas. HTTP/3 responde a MCP en cualquier caso.
- **Autenticación:** cuando la [autenticación del plano de control](control-plane-auth.md) está activada, el endpoint exige
  las mismas credenciales que la API REST (un JWT, un certificado de cliente u OIDC); sin ellas responde `401`.
- **Autorización:** con la autorización del plano de control activada, cada herramienta necesita un rol: las que solo leen
  (retrieve, verify, explain, lint, export) necesitan el rol de lectura, las demás el de modificación. Una herramienta que
  los roles de quien llama no permiten se rechaza con el error JSON-RPC `Forbidden for control plane`.
- **Navegadores:** una petición con un `Origin` que la política CORS del plano de control no permite se rechaza con `403`.

Algunas herramientas llegan fuera del servidor: las pruebas de contrato y de resiliencia envían peticiones a la dirección
que se les da, y las herramientas de fixtures leen y escriben archivos. Mantén el endpoint solo en localhost, o protégelo,
dondequiera que el servidor se ejecute en una máquina compartida ([Verificación de contratos con IA](ai-verification.md)).

## Dónde continuar

| Para | Lee |
| --- | --- |
| ver todas las herramientas, indicaciones y recursos, con sus parámetros | [Herramientas MCP](../../../guide/mcp-tools.md) |
| averiguar por qué falló una petición o no coincidió | [Depuración con IA](ai-debugging.md) |
| comprobar tráfico o un servicio frente a un contrato OpenAPI | [Verificación de contratos con IA](ai-verification.md) |
| grabar a través del servidor el tráfico LLM de un agente | [Inspección del tráfico de agentes](ai-traffic-inspection.md) |
| usar el servidor desde un asistente sin MCP | [OpenAPI para IA](ai-openapi.md) |
