# OpenAPI specification for AI integration

mock-server's REST API is fully documented by an **OpenAPI 3.0 specification**. This specification can be used as a
fallback for AI tools that do not support the [Model Context Protocol (MCP)](mcp-setup.md), or as supplementary
reference material when working with any AI assistant. This page is about using the server's own OpenAPI spec as an
integration point for AI tools — if you want to verify your service's API spec or generate expectations from an
OpenAPI spec, see [Contract verification with AI](ai-verification.md).

## OpenAPI spec locations

The OpenAPI specification is available from two locations:

### From a running instance

Any running mock-server serves its OpenAPI specification at:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml | sed -n '1,7p'
```

This always reflects the exact API of the running server. The document is MockServer's own (its `info.title` is
`MockServer API`, its `info.version` `9.2.0`): this server implements MockServer's REST API, so MockServer's document
describes it. The [API reference](api.md) lists where this server's answers differ.

### Published specification

The specification is also in this repository, as
[`spec/mockserver/mockserver-openapi.yaml`](../../spec/mockserver/mockserver-openapi.yaml), the copy the server
serves. MockServer publishes its own at:

```text
https://www.mock-server.com/mockserver-openapi.yaml
```

And on SwaggerHub:

```text
https://app.swaggerhub.com/apis/jamesdbloom/mock-server-openapi
```

## Using with ChatGPT actions

You can configure a **Custom GPT** in ChatGPT to interact with mock-server using the OpenAPI specification. This
enables ChatGPT to create expectations, verify requests, and manage your server through the ChatGPT interface.

### Setup steps

1. Open [ChatGPT](https://chat.openai.com) and navigate to **My GPTs > Create a GPT**.
2. In the **Configure** tab, scroll down to **Actions** and click **Create new action**.
3. In the **Schema** field, paste the contents of the OpenAPI specification. You can retrieve it with:

   ```bash
   curl -s http://localhost:1080/mockserver/openapi.yaml
   ```

4. Set the **Server URL** to your server (for example `http://localhost:1080`).
5. Set **Authentication** to **None** (or configure it as appropriate if you have
   [control plane authentication](configuration.md#control-plane-authentication-configuration) enabled).
6. Save the GPT. You can now ask it to create mocks, verify requests, and manage the server.

**Note:** ChatGPT Actions require your server to be reachable from the internet. For local development, consider
using a tunnelling service or the [MCP integration](mcp-setup.md) instead.

## Using as LLM context

For AI assistants that don't support MCP or ChatGPT Actions, you can use the OpenAPI specification as reference
material by pasting it directly into a conversation.

### Steps

1. Download the specification:

   ```bash
   curl -s http://localhost:1080/mockserver/openapi.yaml > mockserver-openapi.yaml
   ```

2. Paste the specification content into your AI assistant's chat, or attach it as a file if your AI tool supports file
   uploads.
3. Ask the assistant to use the specification as a reference. For example:

   > *"Using the MockServer OpenAPI spec I've provided, write a curl command to create an expectation that returns a
   > 201 response for POST /api/users with a JSON body containing an id field."*

The AI assistant can then generate accurate API calls based on the specification, including correct endpoints, request
formats, and parameter types.

## MCP vs OpenAPI for AI integration

Both MCP and OpenAPI can be used to connect AI assistants to mock-server, but they have different strengths:

| Feature | MCP | OpenAPI |
| --- | --- | --- |
| **Communication** | Bidirectional, real-time | Reference-only (AI generates API calls) |
| **Tool invocation** | AI calls tools directly through the protocol | AI generates curl or HTTP commands for the user to execute |
| **Real-time state** | Resources provide live server state (expectations, requests, logs) | No live state — must manually query the API |
| **Setup complexity** | One-time configuration in your AI tool | Paste spec into each conversation or configure a ChatGPT Action |
| **AI tool compatibility** | Cursor, Claude Code, Windsurf, Cline, Continue, OpenCode | Any AI assistant (ChatGPT, Gemini, Copilot, etc.) |
| **Feedback loop** | AI receives tool results and can react immediately | AI generates commands; user must report results back |
| **Best for** | Interactive development and debugging workflows | One-off queries, AI tools without MCP support, documentation |

**Recommendation:** use [MCP](mcp-setup.md) when your AI tool supports it. The bidirectional communication enables a
much more interactive workflow where the AI can create expectations, check results, and iterate — all without you
having to copy and paste commands. Use OpenAPI as a fallback for AI tools that do not support MCP yet.

## Related pages

- [MCP setup](mcp-setup.md) — connect AI assistants over the Model Context Protocol
- [MCP tools](mcp-tools.md) — full documentation of all MCP tools
- *OpenAPI and WSDL* — how the server uses OpenAPI specs for request matching and expectation generation
- [Contract verification with AI](ai-verification.md) — verify recorded traffic and run contract and resiliency tests
  against an OpenAPI spec

## AI integration — see also

- [MCP setup](mcp-setup.md) — connect Claude Code, Cursor, Windsurf, Cline, or OpenCode to the server's built-in MCP
  endpoint
- [MCP tools](mcp-tools.md) — full documentation of all MCP tools, parameters, and resources
- [Debugging with AI](ai-debugging.md) — workflows for using AI assistants to debug HTTP traffic over MCP
- [Inspecting agent traffic](ai-traffic-inspection.md) — inspect and record LLM and MCP traffic for debugging and
  deterministic replay
- [Contract verification with AI](ai-verification.md) — verify recorded traffic and run contract and resiliency tests
  against an OpenAPI spec
- OpenAPI for AI (this page) — use the server's OpenAPI spec as a fallback for AI tools without MCP support
- [MCP and A2A mocking](ai-protocol-mocking.md) — mock MCP servers and A2A agents your AI application depends on
- *LLM response mocking* — mock LLM API responses from OpenAI, Anthropic, Gemini, Bedrock, Azure OpenAI, and Ollama
  with provider-correct formatting, streaming, conversations, and chaos
- [Agent optimisation](ai-optimisation.md) — export a structured optimisation brief from captured LLM traffic covering
  both spend reduction and agent design

---

*Derived from MockServer's documentation, [OpenAPI Specification for AI Integration](https://www.mock-server.com/mock_server/ai_openapi.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
