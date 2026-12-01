# AI and MCP mocking

mock-server helps with AI in three distinct ways. Pick the mode that matches your goal:

| I want to… | Use |
| --- | --- |
| **Mode 1 — mock-server controlled by AI** (an AI coding assistant drives mock-server over MCP) | |
| Connect Claude Code, Cursor, Windsurf, Cline, or OpenCode to mock-server | [MCP setup](mcp-setup.md) |
| See all MCP tools my assistant can call (`create_expectation`, `verify_request`, etc.) | [MCP tools](mcp-tools.md) |
| Ask my assistant to capture traffic and explain why an API call failed | [Debugging with AI](ai-debugging.md) |
| Have my assistant verify recorded traffic or run contract and resiliency tests | [Contract verification with AI](ai-verification.md) |
| Use mock-server from an AI tool that does not support MCP (ChatGPT Actions, Copilot, etc.) | [OpenAPI for AI](ai-openapi.md) (REST fallback) |
| **Mode 2 — mock-server mocking AI services** (return fake LLM or agent-protocol responses) | |
| Mock OpenAI, Anthropic, Gemini, Bedrock, Azure OpenAI, or Ollama responses | *LLM response mocking* |
| Stand up a fake MCP server or A2A agent for my application to connect to | [MCP and A2A mocking](ai-protocol-mocking.md) |
| **Mode 3 — mock-server observing and optimising AI traffic** (proxy real API calls) | |
| Proxy and record my AI agent's real LLM calls (prompts, tokens, tool calls, streamed responses) | [Inspecting agent traffic](ai-traffic-inspection.md) |
| Analyse captured LLM traffic for both spend and agent design: detect repeated tokens, deterministic tool calls, bloated tool surfaces, and retry patterns | [Agent optimisation](ai-optimisation.md) |

![Three ways mock-server works with AI: an AI assistant controls the server over MCP; the server mocks AI services (fake LLM, MCP and A2A); and the server observes AI traffic as a transparent proxy](../../site/src/assets/upstream/mockserver_ai_overview.png)

The three modes are independent — you can use any combination of them. For example, you might use Mode 3 to capture
real LLM traffic during development, Mode 2 to replay it deterministically in CI, and Mode 1 to let your AI assistant
create the mock expectations for you.

## AI integration — see also

- [MCP setup](mcp-setup.md) — connect Claude Code, Cursor, Windsurf, Cline, or OpenCode to the server's built-in MCP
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
  both spend reduction and agent design: detect repeated tokens, deterministic tool calls that could bypass the model,
  bloated tool surfaces, and retry patterns

MockServer's website also publishes an `llms.txt`, a machine-readable index of its documentation for AI assistants;
this site does not publish one yet.

---

*Derived from MockServer's documentation, [AI & MCP Mocking with MockServer](https://www.mock-server.com/mock_server/ai_overview.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
