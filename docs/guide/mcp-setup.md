# MCP setup

Let your AI coding assistant (Claude Code, Cursor, Windsurf, Cline, OpenCode) create mocks, verify calls, and debug
HTTP failures by asking in plain English — no client code, no glue. This page connects your assistant in one step.

## Prerequisites

You need a running mock-server. The quickest way to start one is its image:

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

Alternatively, see [Running the server](running.md) for the other ways to start it (the binary, Helm,
Testcontainers).

## MCP endpoint

The MCP server is available at the following URL on any running mock-server — no additional configuration is
required:

```text
http://localhost:1080/mockserver/mcp
```

The endpoint supports the **Streamable HTTP** transport as defined by the
[MCP specification](https://modelcontextprotocol.io/specification). If your server runs on a different host or port,
adjust the URL accordingly. It is on by default; [`mcpEnabled`](configuration.md#enable-mcp-endpoint) turns it off,
and it requires the same [control plane authentication](configuration.md#control-plane-authentication-configuration) as the REST API when that is configured.

A client opens a session with `initialize`, takes the `Mcp-Session-Id` header from the answer, sends the
`notifications/initialized` notification, and then calls tools on that session. An assistant does this for you; done by
hand with `curl`, it looks like this:

```bash
curl -s -D headers.txt -X POST "http://localhost:1080/mockserver/mcp" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
SESSION=$(grep -i '^mcp-session-id:' headers.txt | tr -d '\r' | sed 's/^[^:]*: //')
curl -s -X POST "http://localhost:1080/mockserver/mcp" \
  -H "Content-Type: application/json" -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
curl -s -X POST "http://localhost:1080/mockserver/mcp" \
  -H "Content-Type: application/json" -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | jq -r '.result.tools[].name'
```

The answer to `initialize` names the server `MockServer`, version `9.2.0`, as MockServer's own MCP endpoint does, so a
client configured for MockServer works unchanged.

## Configuring your AI assistant

Choose your AI coding assistant or client library below and follow the configuration instructions.

### Cursor

Create a `.cursor/mcp.json` file in your project root:

```json
{
  "mcpServers": {
    "mockserver": {
      "type": "streamable-http",
      "url": "http://localhost:1080/mockserver/mcp"
    }
  }
}
```

Restart Cursor to pick up the new configuration.

### Claude Code

Run the following command in your terminal:

```sh
claude mcp add --transport http mockserver http://localhost:1080/mockserver/mcp
```

Claude Code will detect the MCP server on the next conversation. (MockServer's page writes the transport as
`streamable-http`; Claude Code's own name for Streamable HTTP is `http`.)

### Windsurf

Create a `.windsurf/mcp.json` file in your project root:

```json
{
  "mcpServers": {
    "mockserver": {
      "type": "streamable-http",
      "url": "http://localhost:1080/mockserver/mcp"
    }
  }
}
```

Restart Windsurf to pick up the new configuration.

### Cline

Open Cline's MCP settings file — in VS Code, click the **MCP Servers** icon in the Cline panel, then **Configure MCP
Servers** to edit it — and add the server under `mcpServers`:

```json
{
  "mcpServers": {
    "mockserver": {
      "type": "streamable-http",
      "url": "http://localhost:1080/mockserver/mcp"
    }
  }
}
```

Cline will detect the new MCP server automatically.

### Continue

Add the following to your `.continue/config.yaml` file:

```yaml
mcpServers:
  - name: mockserver
    type: streamable-http
    url: http://localhost:1080/mockserver/mcp
```

Restart Continue to pick up the new configuration.

### OpenCode

Add the following to your `opencode.json` file:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "mockserver": {
      "type": "remote",
      "url": "http://localhost:1080/mockserver/mcp",
      "enabled": true
    }
  }
}
```

OpenCode will detect the new MCP server on the next session.

### Programmatic clients (LangChain, LangGraph, ...)

The assistants above are IDE and CLI tools configured through a file or command. You can also connect to the MCP
endpoint programmatically — for example from an agent built with LangChain or LangGraph using the
[`langchain-mcp-adapters`](https://github.com/langchain-ai/langchain-mcp-adapters) library. The same approach applies
to any MCP client library:

```python
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.prebuilt import create_react_agent

client = MultiServerMCPClient({
    "mockserver": {
        "transport": "streamable_http",
        "url": "http://localhost:1080/mockserver/mcp",
    }
})

# mock-server's MCP tools are now available to the agent
tools = await client.get_tools()
agent = create_react_agent(model, tools)
```

The agent can now create and list expectations, verify requests, retrieve recorded traffic, switch operating mode
(SIMULATE, SPY, CAPTURE), promote recorded traffic into mocks, and debug mismatches through the same MCP tools as the
IDE assistants above. This lets an agent both author mocks from scratch and "record then mock" a real API without
leaving the IDE.

## Quick test

Once configured, verify the integration by asking your AI assistant:

> *"Create a mock that returns 200 OK for GET /api/health"*

The assistant should use the [`create_expectation`](mcp-tools.md#create_expectation) MCP tool to configure the
expectation on your running server. You can check that it worked by running:

<!-- example-setup
SESSION=$(grep -i '^mcp-session-id:' headers.txt | tr -d '\r' | sed 's/^[^:]*: //')
curl -s -X POST "http://localhost:1080/mockserver/mcp" -H "Content-Type: application/json" -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_expectation","arguments":{"method":"GET","path":"/api/health","statusCode":200}}}' \
  | grep -q created
-->

```bash
curl -v http://localhost:1080/api/health
```

You should see a `200 OK` response.

## Next steps

- [MCP tools](mcp-tools.md) — full documentation of all available MCP tools, parameters, and example requests
- [Debugging with AI](ai-debugging.md) — workflows for using AI assistants to debug HTTP traffic
- [Contract verification with AI](ai-verification.md) — verify recorded traffic and run contract and resiliency tests
  against an OpenAPI spec
- [Inspecting agent traffic](ai-traffic-inspection.md) — inspect and record LLM and MCP traffic for debugging and
  deterministic replay
- [OpenAPI for AI](ai-openapi.md) — using the server's OpenAPI spec as a fallback for AI tools without MCP support

## AI integration — see also

- MCP setup (this page) — connect Claude Code, Cursor, Windsurf, Cline, or OpenCode to the server's built-in MCP
  endpoint
- [MCP tools](mcp-tools.md) — full documentation of all MCP tools, parameters, and resources
- [Debugging with AI](ai-debugging.md) — workflows for using AI assistants to debug HTTP traffic over MCP
- [Inspecting agent traffic](ai-traffic-inspection.md) — inspect and record LLM and MCP traffic for debugging and
  deterministic replay
- [Contract verification with AI](ai-verification.md) — verify recorded traffic and run contract and resiliency tests
  against an OpenAPI spec
- [OpenAPI for AI](ai-openapi.md) — use the server's OpenAPI spec as a fallback for AI tools without MCP support
- [MCP and A2A mocking](ai-protocol-mocking.md) — mock MCP servers and A2A agents your AI application depends on
- *LLM response mocking* — mock LLM API responses from OpenAI, Anthropic, Gemini, Bedrock, Azure OpenAI, and Ollama
  with provider-correct formatting, streaming, conversations, and chaos
- [Agent optimisation](ai-optimisation.md) — export a structured optimisation brief from captured LLM traffic covering
  both spend reduction and agent design

---

*Derived from MockServer's documentation, [MCP Setup - Connect AI Assistants](https://www.mock-server.com/mock_server/ai_mcp_setup.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
