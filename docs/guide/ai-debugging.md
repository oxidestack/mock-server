# Debugging HTTP traffic with AI assistants

When an API call fails, ask your AI assistant to capture the real traffic and tell you why — it sets up the proxy,
retrieves the request and response, and pinpoints the mismatched header or status itself.

![AI-assisted debugging flow: the AI assistant proxies the request, records the exchange, retrieves the request and response, diagnoses the mismatch, and explains the fix](../../site/src/assets/upstream/mockserver_ai_debugging.png)

## Overview

The debugging workflow follows four steps:

1. [Set up a forwarding proxy](#step-1-set-up-a-forwarding-proxy) to capture traffic
2. [Send traffic through the server](#step-2-send-traffic-through-the-server)
3. [Retrieve recorded request-response pairs](#step-3-retrieve-recorded-traffic) for analysis
4. [Diagnose mismatches](#step-4-diagnose-mismatches) when requests don't match expectations

Throughout this workflow, your AI assistant — such as [Claude Code or OpenCode](mcp-setup.md), or any other
MCP-capable coding agent — uses the server's MCP tools to interact with it. You describe the problem in natural
language and the assistant handles the API calls.

## Step 1: set up a forwarding proxy

Ask your AI assistant to configure the server as a forwarding proxy. This records all traffic while passing requests
through to the real destination.

**Example prompt:**

> *"Set up MockServer to proxy all requests to /api/\* to api.example.com on port 443 over HTTPS"*

The AI assistant will use the [`create_forward_expectation`](mcp-tools.md#create_forward_expectation) tool:

```json
{
  "name": "create_forward_expectation",
  "arguments": {
    "path": "/api/.*",
    "host": "api.example.com",
    "port": 443,
    "scheme": "HTTPS"
  }
}
```

Now any request sent to `http://localhost:1080/api/...` will be forwarded to `https://api.example.com/api/...` and
both the request and response will be recorded.

## Step 2: send traffic through the server

Configure your application or test to send requests through the server instead of directly to the destination. This
typically means changing the base URL in your application configuration:

```sh
# Before (direct)
API_BASE_URL=https://api.example.com

# After (through mock-server)
API_BASE_URL=http://localhost:1080
```

For AI applications, point the LLM client's base URL at the server so every model call is recorded. The examples below
use LangChain and LangGraph, but the same approach works for any agent framework, LLM SDK, or HTTP client that lets you
override the base URL. They assume a forwarding proxy is already in place for the provider (step 1) — for example
forwarding `/v1/.*` to `api.openai.com` or `api.anthropic.com`.

### LangChain

LangChain chat model clients accept a base URL override — set it to the server:

```python
from langchain_openai import ChatOpenAI

# Route the model client through mock-server instead of calling the provider directly
llm = ChatOpenAI(
    model="gpt-4o",
    base_url="http://localhost:1080/v1",
    api_key="sk-...",
)
```

The same applies to other providers — for example
`ChatAnthropic(model="claude-sonnet-4-20250514", base_url="http://localhost:1080")`.

### LangGraph

A LangGraph graph makes its HTTP calls through the LangChain model objects bound to its nodes, so the same base URL
override applies. Configure the model before building the graph:

```python
from langchain_anthropic import ChatAnthropic
from langgraph.prebuilt import create_react_agent

model = ChatAnthropic(
    model="claude-sonnet-4-20250514",
    base_url="http://localhost:1080",
)

# Every model call made by the agent's nodes is now recorded by mock-server
agent = create_react_agent(model, tools=tools)
```

If your AI agent or SDK does not allow the base URL to be changed, use the server as an HTTPS proxy instead — see
[Inspecting agent traffic](ai-traffic-inspection.md).

Then run your application or test scenario as normal. The server will forward all requests and record the traffic.

## Step 3: retrieve recorded traffic

Ask your AI assistant to retrieve the recorded request-response pairs for analysis.

**Example prompt:**

> *"Show me all requests and responses to /api/payments"*

The assistant will use the [`retrieve_request_responses`](mcp-tools.md#retrieve_request_responses) tool to fetch the
recorded data, then present it in a readable format with analysis of status codes, response times, headers, and body
content.

## Step 4: diagnose mismatches

When a request doesn't match an expectation you've configured, the
[`debug_request_mismatch`](mcp-tools.md#debug_request_mismatch) tool provides detailed information about why the match
failed.

**Example prompt:**

> *"Why didn't my POST to /api/users match the mock I set up?"*

The assistant will use the tool to compare your request against active expectations and report the specific fields
that didn't match — such as a missing header, incorrect content type, or a path mismatch.

## Example AI prompts for common debugging scenarios

Here are practical prompts you can use with your AI assistant for common debugging tasks.

The server also ships ready-made MCP prompts for the commonest failures: `why_did_verify_fail`, `fix_my_expectation`,
`why_forward_failed` and `debug_unmatched_request`. Each tells your assistant which tools to call and asks it to keep
the facts the server reported apart from its own interpretation. See
[MCP prompts](mcp-tools.md#prompts-promptslist-and-promptsget).

### "Why is my API call returning 500?"

The assistant will:

1. Use `retrieve_request_responses` to find the failing request and its response
2. Analyse the response body for error details
3. Check whether the request matched a mock or was forwarded to a real server
4. Suggest fixes based on the error details

### "Show me all requests to /api/payments in the last 5 minutes"

The assistant will:

1. Use `retrieve_recorded_requests` filtered by the path
2. Present the requests in chronological order with method, headers, and body
3. Highlight any unusual patterns (for example repeated requests, missing headers)

### "Why didn't my request match the mock I set up?"

The assistant will:

1. Read the `mockserver://expectations` resource to see active expectations
2. Use `debug_request_mismatch` with the request details
3. Report exactly which fields mismatched (for example "expected content-type application/json but received
   text/plain")
4. Suggest corrections to either the expectation or the request

### "Set up a proxy to capture traffic between my service and the payment API"

The assistant will:

1. Use `create_forward_expectation` to set up forwarding
2. Confirm the proxy is active
3. Explain how to point your service at the server
4. Offer to retrieve and analyse the captured traffic after you run your test

### "Trace the full lifecycle of a specific request"

The assistant will:

1. Use the dedicated `retrieve_logs` tool to find recent log entries and identify the correlation ID for the request
   (or `raw_retrieve` with type `LOGS` for the full retrieve format)
2. Use `retrieve_logs` with the `correlationId` parameter to get all log entries for that specific request
3. Present the full lifecycle: request received → expectation matching attempts → match result → response returned
4. Highlight which expectations were compared and why each didn't match

This is particularly useful for intermittent failures where you need to understand exactly what happened for a specific
request.

### "Why was this request served by the wrong mock?"

The assistant will:

1. Use `retrieve_logs` to find the request and its correlation ID
2. Use [`explain_request`](mcp-tools.md#explain_request) with that correlation ID to see which expectation serves the
   request now, why each expectation checked before it was passed over (different fields, another namespace, used-up
   `Times`, scenario state, percentage), and which expectations it hides
3. Suggest a fix, such as raising a priority, correcting a header matcher or moving a scenario on

### "Did my configuration setting take effect?"

The assistant will use [`diagnose_config`](mcp-tools.md#diagnose_config) to list the settings changed from their
default and where each came from, or to look up one setting by name. A setting that is still at its default, or a name
that matches nothing, usually means a typo in the property or environment variable name.

Both tools return redacted output: `diagnose_config` always masks credentials, and `explain_request` masks credentials
quoted from your traffic when `redactSecretsInLog` is enabled.

### "Why did my forwarded request get a 502?"

The assistant will use [`explain_forward_failure`](mcp-tools.md#explain_forward_failure) to list the recent failed
forwards with the reason the server gave for each, such as a refused connection, a host name that does not resolve, a
TLS failure or a forward that points back at the server itself, and what to change.

### "Fix my mock so this request matches"

The assistant will use [`suggest_expectation_fix`](mcp-tools.md#suggest_expectation_fix) to get a ready-made patch for
each expectation that nearly matched a recent unmatched request, show you the change, and apply it with
`raw_expectation` only once you agree. [`lint_expectations`](mcp-tools.md#lint_expectations) finds expectations that can
never match, and [`test_template`](mcp-tools.md#test_template) checks a response template before you use it.

### "Why are my test requests getting 404s?"

After a failed test run where requests returned 404 (no matching expectation), the assistant can diagnose all
mismatches at once. The assistant will:

1. Use `explain_unmatched_requests` to retrieve all recent requests that matched no expectation
2. For each unmatched request, show the ranked closest expectations with field-level diffs
3. Provide actionable remediation hints such as "use method POST not GET", "add trailing slash", or "add missing
   header Authorization"
4. Suggest specific fixes to either the expectations or the test code

This is the fastest way to diagnose mismatches after a test failure. Unlike `debug_request_mismatch` (which requires you
to reconstruct the failing request), `explain_unmatched_requests` works from the server's own traffic log, so there is
nothing to reconstruct.

The tool is also available as a REST endpoint (`PUT /mockserver/explainUnmatched`) and as an MCP resource
(`mockserver://unmatched`):

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{"httpRequest":{"method":"POST","path":"/api/users"},"httpResponse":{"statusCode":201}}'
curl -s -o /dev/null "http://localhost:1080/api/users"
-->

```bash
curl -s -X PUT "http://localhost:1080/mockserver/explainUnmatched"
```

## Observe then mock: from live traffic to active expectations

Once you have recorded live traffic through a forwarding proxy (steps 1–3 above), you can convert that recorded
traffic into active mock expectations in a single step using
[`create_expectations_from_recorded_traffic`](mcp-tools.md#create_expectations_from_recorded_traffic). This "observe
then mock" workflow lets you point the server at a real API once, record the responses, and then switch to mocked
responses for repeatable offline testing.

**Example prompt:**

> *"Convert all the traffic you just recorded into mock expectations so I can run tests offline"*

The assistant will:

1. Use `create_expectations_from_recorded_traffic` with `preview=true` to show you the expectations that would be
   created
2. After your confirmation, call it again with `preview=false` to activate them
3. Optionally filter by method or path if you only want to mock a subset of the traffic

## Tips for effective AI-assisted debugging

- **Be specific about paths and methods.** Instead of "check my API calls", say "show me POST requests to
  /api/orders". This helps the assistant construct precise queries.
- **Start with `reset`.** Before a debugging session, ask the assistant to reset the server so you have a clean slate
  without noise from previous tests.
- **Use forwarding proxies for live debugging.** Rather than creating mock responses, set up forwarding to capture real
  traffic. This lets you see actual server responses.
- **Ask follow-up questions.** After the assistant shows you recorded traffic, ask questions like "why does request #3
  have a different response?" or "what's different about the headers on the failed request?"
- **Combine with verification.** After fixing an issue, ask the assistant to set up a `verify_request` check so you can
  confirm the fix works: "Verify that POST /api/orders is called exactly once with a valid Authorization header."

## Related pages

- [MCP setup](mcp-setup.md) — how to connect your AI assistant to the server
- [MCP tools](mcp-tools.md) — full documentation of all MCP tools
- [Inspecting agent traffic](ai-traffic-inspection.md) — use the server as an HTTPS proxy to inspect the raw LLM API
  and MCP calls your AI agent makes (prompts, tokens, tool calls, streamed responses)
- [Contract verification with AI](ai-verification.md) — verify recorded traffic and run contract and resiliency tests
  against an OpenAPI spec
- *Logging and debugging* — traditional (non-AI) debugging approaches
- [Troubleshooting matching](troubleshooting-matching.md) — step-by-step checklist, common pitfalls, and the debug
  mismatch endpoint

## AI integration — see also

- [MCP setup](mcp-setup.md) — connect Claude Code, Cursor, Windsurf, Cline, or OpenCode to the server's built-in MCP
  endpoint
- [MCP tools](mcp-tools.md) — full documentation of all MCP tools, parameters, and resources
- Debugging with AI (this page) — workflows for using AI assistants to debug HTTP traffic over MCP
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

*Derived from MockServer's documentation, [Debugging HTTP Traffic with AI Assistants](https://www.mock-server.com/mock_server/ai_debugging.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
