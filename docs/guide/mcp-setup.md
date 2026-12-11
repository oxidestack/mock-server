# MCP setup

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/mcp-setup.md) · [中文](../i18n/zh/guide/mcp-setup.md) · [Español](../i18n/es/guide/mcp-setup.md)
<!-- languages:end -->

Every running mock-server serves a Model Context Protocol (MCP) endpoint at `/mockserver/mcp`, on the same port as
the mocks. Connect your AI coding assistant to it once, and the assistant can create expectations, verify requests and
explain failures when you ask it to, with the server's own tools. This page connects an assistant and checks that it
works.

```mermaid
sequenceDiagram
    accTitle: An assistant opens an MCP session and calls a tool
    participant A as AI assistant
    participant M as mock-server
    A->>M: POST /mockserver/mcp initialize
    M-->>A: 200, Mcp-Session-Id header
    A->>M: notifications/initialized
    M-->>A: 202 Accepted
    A->>M: tools/call create_expectation
    M-->>A: 200, the expectation's id
```

## Start the server

Any way of running the server will do ([Running the server](running.md)); the endpoint is on by default:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

The address to give your assistant is the server's address followed by `/mockserver/mcp`:

```text
http://localhost:1080/mockserver/mcp
```

If the server runs elsewhere, on another port or behind TLS, change the address to match. The endpoint speaks MCP's
**Streamable HTTP** transport, the one assistants call `http` or `streamable-http`.

## Connect your assistant

Pick your assistant; the server's name in each file, `mock-server` here, is only the label the assistant shows.

### Claude Code

```sh
claude mcp add --transport http mock-server http://localhost:1080/mockserver/mcp
```

Claude Code finds the server's tools from the next conversation on. `claude mcp list` shows whether it connected.

### Cursor

In the project, create `.cursor/mcp.json`, then restart Cursor:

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

The same file as Cursor's, at `.windsurf/mcp.json`; restart Windsurf to load it.

### Cline

In VS Code, open the Cline panel, choose **MCP Servers**, then **Configure MCP Servers**, and add the server to the
file that opens. Cline loads it as soon as the file is saved:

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

In `.continue/config.yaml`, then restart Continue:

```yaml
mcpServers:
  - name: mock-server
    type: streamable-http
    url: http://localhost:1080/mockserver/mcp
```

### OpenCode

In `opencode.json`; OpenCode connects in its next session:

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

### An agent of your own

Any MCP client library connects the same way. With LangChain's
[`langchain-mcp-adapters`](https://github.com/langchain-ai/langchain-mcp-adapters), the server's tools become tools
of a LangGraph agent:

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

The agent can then mock an API, switch the server to recording real traffic, turn what it recorded into mocks and
verify what your code sent, with no client code of yours in between.

## Check that it works

Ask your assistant:

> Create a mock on mock-server that answers GET /inventory/42 with 200 and the JSON {"sku": "42", "inStock": 3}.

It calls the [`create_expectation`](mcp-tools.md#create_expectation) tool, and the server now answers that request.
The block below makes the same call by hand, so that the request after it finds an expectation even if no assistant is
connected:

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

Now the request gets the stock level:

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

If the assistant says it has no such tool, it did not connect: check the address, that the server is running, and
the assistant's MCP log. [Debugging with AI](ai-debugging.md) has the prompts to try next.

## Talk to the endpoint by hand

Assistants do this for you; you need it to script the endpoint, or to see what an assistant sees. A session takes
three steps:

1. `initialize` opens a session. The answer carries an `Mcp-Session-Id` header; every later message sends it back.
2. The notification `notifications/initialized` completes the session (`202 Accepted`). Until then, every method but
   `ping` is refused.
3. Then `tools/list`, `tools/call`, `resources/*`, `prompts/*` and `sampling/createMessage`.

Open a session and keep its id in a file:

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

List the tools:

```bash
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $(cat session.txt)" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | jq '.result.tools | length'
```

```text
46
```

And end the session when you are done:

```bash
curl -i -X DELETE http://localhost:1080/mockserver/mcp -H "Mcp-Session-Id: $(cat session.txt)"
```

[MCP tools](mcp-tools.md#call-a-tool-by-hand) shows how a tool's result comes back.

## How the endpoint behaves

| What | How |
| --- | --- |
| Address | `/mockserver/mcp` on every port the server listens on, over HTTP/1.1, HTTP/2 and HTTP/3, plain or TLS |
| Transport | Streamable HTTP: JSON-RPC 2.0 in a `POST`, answered with one JSON body (no event stream); `GET` answers `405`; `DELETE` with the session's id ends the session |
| Protocol versions | `2025-06-18` (the newest), `2025-03-26` and `2024-11-05`; the server answers with the version the client asked for, or `2025-06-18` when it asked for another |
| Tool results | the result as JSON text in `content`; from `2025-06-18` on, also as `structuredContent` |
| Sessions | up to 100 at a time (opening one more evicts the one used least recently); a session idle for an hour expires. A missing session id is answered `400`, an unknown or expired one `404`: start again with `initialize` |
| Batches | a JSON array of messages is answered with an array of answers; `initialize` must be sent alone |
| What the server calls itself | `MockServer`, version `9.2.0`, in `serverInfo` |
| Logging | MCP exchanges are not recorded as requests: they never appear in the recorded requests or in verifications |

## Turn it off, or protect it

- **Off:** set [`mcpEnabled`](configuration.md#enable-mcp-endpoint) to `false` (`MOCKSERVER_MCP_ENABLED=false`), and
  `/mockserver/mcp` is then served like any other path, by the expectations. HTTP/3 answers MCP regardless.
- **Authentication:** when [control plane authentication](control-plane-auth.md) is on, the endpoint requires the same
  credentials as the REST API (a JWT, a client certificate, or OIDC); without them it answers `401`.
- **Authorization:** with control plane authorization on, each tool needs a role: the tools that only read (retrieve,
  verify, explain, lint, export) need the read role, the others the mutate role. A tool the caller's roles do not
  allow is refused with the JSON-RPC error `Forbidden for control plane`.
- **Browsers:** a request carrying an `Origin` the control plane's CORS policy does not allow is refused with `403`.

Some tools reach outside the server: the contract and resiliency tests send requests to the address they are given,
and the fixture tools read and write files. Keep the endpoint to localhost, or protect it, wherever the server runs
on a shared machine ([Contract verification with AI](ai-verification.md#keep-the-endpoint-safe)).

## Where to go next

| To | Read |
| --- | --- |
| see every tool, prompt and resource, with its parameters | [MCP tools](mcp-tools.md) |
| find out why a request failed or did not match | [Debugging with AI](ai-debugging.md) |
| check traffic or a service against an OpenAPI contract | [Contract verification with AI](ai-verification.md) |
| record an agent's LLM traffic through the server | [Inspecting agent traffic](ai-traffic-inspection.md) |
| use the server from an assistant without MCP | [OpenAPI for AI](ai-openapi.md) |
