# AI and MCP

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/ai-overview.md) · [中文](../i18n/zh/guide/ai-overview.md) · [Español](../i18n/es/guide/ai-overview.md)
<!-- languages:end -->

mock-server meets AI from three sides. An AI coding assistant can drive the server for you over the Model Context
Protocol (MCP); the server can stand in for the AI services your own code calls; and it can sit between an agent and
its model provider to record and measure what the agent sends. Each side works on its own, on the same port as
everything else, with nothing to install.

```mermaid
flowchart TD
    accTitle: The three ways mock-server works with AI
    accDescr: An assistant drives mock-server over MCP; mock-server answers your code as a fake LLM, MCP server or A2A agent; and it records an agent's real traffic to a provider.
    A[AI coding assistant] -->|POST /mockserver/mcp| M[mock-server]
    C[Your application or agent] -->|POST /v1/chat/completions| M
    M -->|mocked answer| C
    M -.->|forwarded and recorded| P[Real LLM provider]
```

## Let your assistant drive the server

Claude Code, Cursor, Windsurf, Cline, Continue and OpenCode connect to the endpoint `/mockserver/mcp` and then create
expectations, verify requests and explain failures when you ask in your own words.

| To | Read |
| --- | --- |
| connect your assistant to the server | [MCP setup](mcp-setup.md) |
| look up every tool, prompt and resource the endpoint offers | [MCP tools](mcp-tools.md) |
| have it find out why a call failed or a request did not match | [Debugging with AI](ai-debugging.md) |
| have it check traffic or a running service against an OpenAPI contract | [Contract verification with AI](ai-verification.md) |
| use the server from an assistant without MCP, through the REST API's OpenAPI document | [OpenAPI for AI](ai-openapi.md) |

## Stand in for AI services

Your tests should not depend on a model's mood, its price or its rate limits. The server answers in each provider's
own format, including streamed answers, tool calls and errors, and plays the other side of the agent protocols.

| To | Read |
| --- | --- |
| answer as OpenAI, Anthropic, Gemini, Bedrock, Azure OpenAI, Ollama and other providers | [LLM response mocking](llm-response-mocking.md) |
| be the MCP server or the A2A agent your application connects to | [MCP and A2A mocking](ai-protocol-mocking.md) |

## Watch and measure an agent

Put the server in front of the provider, and every prompt, tool call, streamed answer and token count your agent
exchanges is recorded, viewable in the dashboard and replayable in tests.

| To | Read |
| --- | --- |
| route an agent's calls through the server, see them, and replay them offline | [Inspecting agent traffic](ai-traffic-inspection.md) |
| find repeated tokens, deterministic tool calls and retries in what was recorded | [Agent optimisation](ai-optimisation.md) |

## Combining them

The three sides share one server and one store of expectations and recorded requests, so they combine. A typical
cycle: record an agent's real conversation with its provider once, save it as a fixture, replay it in CI with no key
and no network, and let your assistant write the expectations and verifications around it.

```mermaid
sequenceDiagram
    accTitle: Record an agent once, then replay it in CI
    participant D as Developer
    participant M as mock-server
    participant P as LLM provider
    D->>M: run the agent through the server
    M->>P: forward each call
    P-->>M: real answers, recorded
    D->>M: record_llm_fixtures
    M-->>D: a fixture file, secrets redacted
    Note over D,M: in CI
    D->>M: load_expectations_from_file
    M-->>D: the recorded answers, no provider needed
```

[Inspecting agent traffic](ai-traffic-inspection.md#record-once-replay-in-tests) walks through that cycle.

## Telling an assistant about the server

An assistant connected over MCP needs no briefing: the endpoint's answer to `initialize` carries instructions saying
which tool to use for what, and every tool describes its own parameters. For an assistant without MCP, give it the
REST API's OpenAPI document ([OpenAPI for AI](ai-openapi.md)). This documentation site publishes no `llms.txt` index.
