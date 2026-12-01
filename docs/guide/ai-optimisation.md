# AI agent optimisation

After proxying your AI agent's LLM calls through mock-server, you can export a structured **optimisation brief** — a
pre-framed Markdown document covering both spend reduction and agent design. It tells you where inference money is
wasted on redundant tokens, and where the architecture has reliability or design problems: tool calls that could bypass
the model entirely, bloated tool surfaces that give the model more opportunities to choose wrongly, and retry patterns
that repeat work unnecessarily.

The server analyses the captured traffic offline, computing nine deterministic optimisation signals along with token
counts and estimated USD costs from provider pricing tables. The signals fall into two categories: **cost and token
efficiency** (repeated system prompts, low cache-hit rates, output bloat, model overspend) and **process, reliability
and design** (deterministic tool calls that could be replaced by a direct endpoint, oversized tool results, unused tool
schemas, duplicate consecutive calls). **The server never calls an LLM itself** — every number in the report is
deterministic and computed locally from your captured traffic. A **verdict** (an A–F grade and a "$X recoverable"
headline) summarises the findings at a glance.

## How it works

1. [Start the server as a proxy and capture LLM traffic](#1-start-the-server-as-a-proxy-and-capture-traffic) —
   including [real traffic from a headless OpenCode run](#generate-real-traffic-with-opencode)
2. [Export the optimisation brief](#2-export-the-optimisation-brief) — through the dashboard, the MCP tool, or the
   REST endpoint
3. [Read the verdict](#3-the-verdict) — an instant A–F grade and "$X recoverable" headline, no LLM required
4. [Act on the detected opportunities](#4-the-nine-optimisation-signals) — nine signal types covering cost,
   reliability, and design, each mapped to a concrete lever

![LLM cost optimisation flow: proxy the AI agent's LLM calls, record the traffic, request a brief, analyse the traffic, and export the optimisation brief](../../site/src/assets/upstream/mockserver_llm_optimisation.png)

## 1. Start the server as a proxy and capture traffic

Any mock-server can act as an HTTPS proxy — no special mode is needed. See
[Inspecting agent traffic](ai-traffic-inspection.md) for the full setup, including how to trust the server's CA
certificate and configure standard environment variables for Node.js, Python, and other tools.

The quick start for local use:

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1

export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/path/to/mockserver-ca.pem   # Node.js tools
export SSL_CERT_FILE=/path/to/mockserver-ca.pem          # Python tools

# Now run your agent — its LLM calls are captured automatically
claude   # or: opencode, python my_agent.py, etc.
```

The server captures every LLM request and response pair (including SSE-streamed completions) in its event log, and
these are the source the optimisation report is built from. Both **proxied or forwarded** traffic (to a real provider)
and **mocked** LLM responses served by the server itself are analysed — so you can optimise against real captured runs
*or* against mocked conversations. LLM traffic is recognised by request shape (the provider's API path), so it works
regardless of the upstream host.

The examples on this page run against three calls to a mocked OpenAI chat completion, each resending the same system
prompt and two tool definitions, one of which is never called:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/reset"
-->

```bash
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {"method": "POST", "path": "/v1/chat/completions"},
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": {"text": "It is sunny in Paris.", "usage": {"inputTokens": 1200, "outputTokens": 20}}
  }
}'
for i in 1 2 3; do
  curl -s -o /dev/null -X POST "http://localhost:1080/v1/chat/completions" -H "Content-Type: application/json" -d '{
    "model": "gpt-4o",
    "messages": [
      {"role": "system", "content": "You are a weather assistant. Answer briefly and cite the source of every forecast you give."},
      {"role": "user", "content": "What is the weather in Paris?"}
    ],
    "tools": [
      {"type": "function", "function": {"name": "get_weather", "description": "Current weather for a city",
        "parameters": {"type": "object", "properties": {"city": {"type": "string"}}}}},
      {"type": "function", "function": {"name": "get_news", "description": "Latest headlines for a city",
        "parameters": {"type": "object", "properties": {"city": {"type": "string"}}}}}
    ]
  }'
done
```

### Generate real traffic with OpenCode

To analyse **your own** agent's real spend, proxy a headless [OpenCode](https://opencode.ai) run through the server,
pointed at a real provider.

**Heads-up:** this generates **real, non-deterministic** LLM traffic — it needs network access and **your own provider
API key**, and the captured run varies each time. Never commit or share API keys.

> [!WARNING]
> **Not in this server.** MockServer's repository ships a helper script, `mockserver-ui/scripts/demo-opencode-proxy.sh`,
> and an offline `npm run demo` dataset built to fire every signal; both start or seed MockServer itself and are not
> part of this project. The steps below do by hand what the script does, with this server's image.

```sh nocheck
# 1. Start the server as an HTTPS proxy with a unique, machine-local CA
#    (the default CA private key is public — never trust it for real traffic).
docker run -d --rm --name mock-server-proxy -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1 \
  -serverPort 1080 --proxy-setup

# 2. Copy the CA out of the server
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mockserver-ca.pem

# 3. Route OpenCode through the proxy and trust the CA
export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=$PWD/mockserver-ca.pem   # OpenCode is a Node.js tool
export SSL_CERT_FILE=$PWD/mockserver-ca.pem          # any Python helpers

# 4. Point OpenCode at a REAL provider with YOUR OWN API key, then run it headless
export OPENAI_API_KEY=sk-...            # or ANTHROPIC_API_KEY=sk-ant-...
opencode run "summarise the README and suggest one improvement"
```

This block is not run by the page's example check: it needs Docker, OpenCode and a provider key.

OpenCode's LLM calls are now captured by the server. Open the dashboard's **LLM Optimise** tab (immediately after
**Chaos** in the navigation bar), or fetch the report, to see signals computed from your real run:

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=markdown"
```

## 2. Export the optimisation brief

Three ways to export — choose whichever fits your workflow:

### Dashboard — LLM optimise screen

Open the dashboard (MockServer's UI, which the server's image serves) and click **LLM Optimise** in the navigation bar
(it sits immediately after **Chaos**):

```text
http://localhost:1080/mockserver/dashboard
```

![The dashboard's LLM Optimise screen: verdict, hero cards, and detected opportunities](../../site/src/assets/upstream/MockServerOptimise.png)

The LLM Optimise screen shows:

- A session picker — pick a single upstream host, or **All captured LLM traffic** (the default)
- A **verdict banner** — the grade letter (A–F, colour-coded) with the "$X recoverable (Y% of spend)" headline and a
  one-line rationale
- Hero cards — total estimated cost, input and output tokens, call count, average latency, **cache-hit rate**, and
  **one-shot rate**
- A **Detected Opportunities** panel listing each signal with a severity chip, estimated saving, and structured fix
  guidance
- A per-call table
- **Copy verdict** — copies a compact plain-text grade and fix summaries to the clipboard (built from the loaded JSON,
  no extra fetch)
- **Copy optimisation brief** — copies the full Markdown brief to the clipboard
- **Download bundle** — saves the structured JSON report

### MCP tool

If your AI agent is connected to the server's MCP control plane (see [MCP setup](mcp-setup.md)), use the
[`export_optimisation_report`](mcp-tools.md#export_optimisation_report) tool:

### Export Markdown brief via MCP

```json
{
  "method": "tools/call",
  "params": {
    "name": "export_optimisation_report",
    "arguments": {
      "format": "markdown"
    }
  }
}
```

Returns the full optimisation brief as Markdown text — paste it directly into any LLM.

### Export JSON bundle via MCP

```json
{
  "method": "tools/call",
  "params": {
    "name": "export_optimisation_report",
    "arguments": {
      "format": "json",
      "host": "api.openai.com"
    }
  }
}
```

Returns the structured `LlmOptimisationReport` JSON bundle. The optional `host` parameter filters to a single upstream
host.

### Export CSV via MCP

```json
{
  "method": "tools/call",
  "params": {
    "name": "export_optimisation_report",
    "arguments": {
      "format": "csv"
    }
  }
}
```

Returns the spreadsheet-friendly CSV (per-call table plus totals and verdict summary) in the `csv` field of the tool
result.

### REST endpoint

Call `GET /mockserver/llm/optimisationReport` directly. This is a control-plane endpoint; CORS is enabled so the
dashboard can call it even when the dashboard and control plane are on different hosts or ports.

### Markdown brief

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=markdown"
```

Returns `text/markdown; charset=utf-8` — the full optimisation brief, ready to paste into any LLM. For the traffic above,
it starts:

```text
> You are an LLM cost-optimisation expert. Below is a captured agent run that was proxied through MockServer. Identify concrete ways to reduce inference cost by (1) tightening or caching prompts, (2) moving deterministic logic out of the model into tools, and (3) moving logic into HTTP or MCP endpoints. For each opportunity, estimate the token and cost saving and show the change. Prioritise the highest-saving, lowest-risk changes first.

## Verdict

- Grade: F
- Grade F — an estimated 96% of spend ($0.01) is recoverable across 5 findings (3 medium, 2 low).
- Est. $0.0092 (96% of spend) / 2,400 tokens recoverable
- Cache hit rate: 0%
- One-shot rate: 33%
```

### JSON bundle

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq .verdict
```

Returns `application/json` — the `LlmOptimisationReport` bundle including session metadata (`session`), totals
(`totals`), the per-call breakdown (`calls`), detected signals (`signals`), the verdict (`verdict`) and redaction status
(`redaction`). The verdict for the traffic above:

```json
{
  "costIsEstimated": false,
  "grade": "F",
  "highCount": 0,
  "lowCount": 2,
  "mediumCount": 3,
  "rationale": "Grade F — an estimated 96% of spend ($0.01) is recoverable across 5 findings (3 medium, 2 low).",
  "savingFractionOfSpend": 0.9583,
  "totalEstimatedSavingUsd": 0.0092,
  "totalWastedInputTokens": 2400
}
```

### CSV export

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=csv"
```

Returns `text/csv; charset=utf-8` — a spreadsheet-friendly export with two sections: a per-call table (provider, model,
input, output, cached and reasoning tokens, estimated cost, latency, tool-call count, finish reason) and a totals and
verdict summary. Open it in a spreadsheet or feed it to a data pipeline. Its first lines for the traffic above:

```text
index,provider,model,input_tokens,output_tokens,cached_input_tokens,reasoning_tokens,estimated_cost_usd,cost_is_estimated,latency_ms,tool_calls,finish_reason
0,OPENAI,gpt-4o,1200,20,0,0,0.003200,false,0,0,stop
1,OPENAI,gpt-4o,1200,20,0,0,0.003200,false,0,0,stop
2,OPENAI,gpt-4o,1200,20,0,0,0.003200,false,0,0,stop
```

### Eval, fine-tune and promptfoo dataset export

```bash
# OpenAI-evals JSONL (one {"input":[...],"ideal":"..."} sample per line)
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=openai-evals"

# Chat fine-tune JSONL (one {"messages":[...]} conversation per line)
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=fine-tune"

# promptfoo test suite (a single {"tests":[...]} JSON document)
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=promptfoo"
```

Turn your captured LLM sessions into ready-to-use datasets for eval and fine-tune tooling. The prompt messages come from
each captured request and the expected or ideal answer from the captured response. **Redaction is on by default** —
every export runs through the server's redactor (`Authorization` and API-key headers, credential query parameters, and
any configured body fields) and masks obvious secret shapes (for example `sk-…`, AWS keys, bearer tokens) in message
text, so nothing sensitive leaks into a dataset. The JSONL formats are served as `application/x-ndjson`; promptfoo as
`application/json`.

### Diff two agent runs

```bash
curl -s -X PUT "http://localhost:1080/mockserver/llm/diffRuns" \
  -H "Content-Type: application/json" \
  -d '{
        "before": {"session": "host:localhost", "provider": "OPENAI"},
        "after":  {"session": "host:localhost", "provider": "OPENAI"}
      }'
```

Compare two recorded runs at the prompt level. The server reconstructs each run's conversation, normalises the prompts
(so whitespace, JSON key ordering, and volatile ids and timestamps don't show up as changes), and reports what changed:
message edits, additions and removals, tool calls added or removed, and the token and cost delta. Deterministic and
read-only — no LLM is called. Message text is masked for secret shapes. Select each run with the same `session`,
`host` and `provider` filter used by the report. (The calls above were sent to `localhost`, so their session is
`host:localhost`; a run proxied to OpenAI is `host:api.openai.com`.)

### Filtered by host or provider

```bash
# Only OpenAI traffic
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=markdown&host=api.openai.com"

# Only Anthropic traffic, JSON
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json&provider=ANTHROPIC"

# A specific named session
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=markdown&session=host%3Aapi.openai.com"
```

### Query parameters

| Parameter | Values | Default | Description |
| --- | --- | --- | --- |
| `format` | `json` \| `markdown` \| `csv` \| `openai-evals` \| `fine-tune` \| `promptfoo` | `json` | Output format. `markdown` returns the pre-framed optimisation brief; `json` returns the structured `LlmOptimisationReport` bundle; `csv` returns a per-call table plus a totals and verdict summary as `text/csv`; `openai-evals` and `fine-tune` export the captured sessions as JSONL datasets; `promptfoo` exports a promptfoo test-suite JSON document. All dataset exports are redacted by default. |
| `session` | grouping key string | all captured LLM traffic | Filter to one session. Sessions are grouped by isolation key (when LLM conversation expectations with session isolation are active) or by upstream `Host` header otherwise. Example: `host:api.openai.com`. |
| `host` | hostname string | all hosts | Filter to a single upstream host, for example `api.openai.com`. |
| `provider` | a provider name, such as `OPENAI`, `OPENAI_RESPONSES`, `ANTHROPIC`, `GEMINI`, `BEDROCK`, `AZURE_OPENAI` or `OLLAMA` | all providers | Filter to one LLM provider. The provider is detected from request paths. |

If no LLM traffic has been captured yet, the endpoint returns HTTP 200 with an empty report (JSON) or a brief that says
"no LLM traffic captured" (Markdown).

### What the Markdown brief looks like

The brief is structured in a fixed order so the downstream LLM can reason about it efficiently:

1. **Framing preamble** — tells the LLM it is an AI agent optimisation expert and what to do
2. **Verdict** — A–F grade, rationale, estimated recoverable spend and token count, cache-hit rate, one-shot rate
3. **Run summary** — provider(s), model(s), call count, token totals, estimated cost, latency, tool-call count,
   cache-hit rate, one-shot rate
4. **Per-call table** — one row per call: model, input and output tokens, cost, latency, tools, finish reason. For
   proxied or forwarded traffic the per-call `latencyMs` is the measured upstream round-trip time (full-stream duration
   for streaming responses). It is `0` when the upstream time could not be captured for that call, and for a mocked
   response, as above.
5. **Detected opportunities** — each detected signal as a section with title, detail, affected call indices, estimated
   saving, recommendation, and fix guidance (action, config snippet or example expectation, and a docs link where
   available)
6. **Conversations and tool definitions (appendix)** — redacted messages and tool schemas so the LLM has the raw
   material to propose concrete edits

Once you have the brief, paste it into any LLM. No additional context is needed.

## 3. The verdict

Every report includes a deterministic **verdict** — an A–F grade and a "$X recoverable" headline — computed from the
detected signals without any LLM call. The grade is your quick answer to "how much is there to fix here?"

| Grade | Meaning |
| --- | --- |
| **A** | <10% of spend is recoverable — well optimised |
| **B** | 10–25% recoverable — or the grade would be A but at least one HIGH-severity finding exists (the floor is B even when the dollar saving is near zero) |
| **C** | 25–40% recoverable |
| **D** | 40–55% recoverable |
| **F** | >55% recoverable — significant inefficiency detected |

The **"recoverable" figure** is an estimate of how much spend could be saved by acting on the detected signals. It is
calculated using *per-call MAX attribution*: each call's contribution is the maximum saving across all signals that
affect it (not a sum), so the total can never exceed the actual session spend. Treat it as a directional estimate, not
an invoice.

The rationale line explains the grade in plain English, for example: *"Grade C — an estimated 18% of spend ($1.42) is
recoverable across 3 findings (1 high, 2 medium)."*

### Session KPIs

Two headline metrics appear in the hero cards and run summary:

- **Cache hit rate** — the fraction of input tokens served from cache (`cachedInputTokens / inputTokens`). A rate below
  50% on a session with repeated prompts suggests caching is not enabled.
- **One-shot rate** — the fraction of calls that were *not* retries. A windowed retry detector (window of 3) identifies
  calls that duplicate a recent request; a low one-shot rate points to retry loops or duplicate request patterns worth
  de-duplicating. In the example above, the second and third calls repeat the first, so the one-shot rate is 33%.

## 4. The nine optimisation signals

The server analyses the captured calls and emits up to nine deterministic signals, sorted by urgency (a combination of
severity and how many calls are affected). Each signal names the problem, quantifies it in tokens and estimated USD,
and provides structured fix guidance — including a copy-paste config snippet or example expectation where relevant.
The example traffic above fires five of them: `REPEATED_SYSTEM_PROMPT`, `DUPLICATE_CONSECUTIVE_CALL` and
`LOW_CACHE_HIT_RATE` (medium), and `MODEL_OVERSPEND` and `UNUSED_TOOL_SCHEMA` (low).

The signals cover two complementary concerns:

- **Cost and token efficiency** — signals where spend can be reduced by caching, tightening prompts, or routing simpler
  work to a cheaper model.
- **Process, reliability and design** — signals where the agent's architecture is the problem: a step that does not
  need an LLM, a tool surface that is too wide, a tool that returns too much, or retries that repeat work. Fixing these
  makes the agent more predictable and robust; the cost saving is a consequence, not the headline.

The report lists signals in urgency order (severity × breadth). The **Category** column below shows which concern each
signal addresses — cost savings are immediate, but the process and design signals often have the larger long-term
impact on reliability.

| Signal | Category | Severity | What it detects | How to fix it |
| --- | --- | --- | --- | --- |
| `REPEATED_SYSTEM_PROMPT` | Cost | HIGH / MEDIUM | The same system prompt (identified by a fingerprint) is resent on two or more calls, re-paying for the same input tokens each turn. HIGH when the prompt is large (≥1,000 tokens) and repeated three or more times. | Enable [provider prompt caching](https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching), or move the static context into a retrieval tool so it is only fetched when needed. For Anthropic, the fix includes a ready-to-paste `cache_control` snippet. |
| `LARGE_STATIC_CONTEXT_RESENT` | Cost | HIGH | A large context block (≥2,000 tokens) is resent across two or more calls instead of being cached or retrieved on demand. | Move the large static context into a retrieval tool or enable prompt caching so it is sent once, not every turn. |
| `DETERMINISTIC_TOOL_CALL` | Design | MEDIUM | The same tool is called with the same arguments on two or more separate calls, returning the same result each time — meaning the LLM is an unnecessary intermediary for a deterministic lookup. The agent inherits sampling variance, latency and failure modes it does not need. | Replace the LLM-mediated step with a direct HTTP or MCP endpoint call and feed the result back deterministically. An example expectation is included in the fix guidance. See also [Migrating deterministic steps into tools](#migrating-deterministic-steps-into-tools) below. |
| `OVERSIZED_TOOL_RESULT` | Design | MEDIUM | A tool returned ≥1,000 tokens — a tool-design problem. The tool is returning a data dump instead of an answer, and those tokens are re-sent as input on every subsequent turn. | Trim or summarise the tool output before returning it to the model so only the relevant fields are sent. |
| `OUTPUT_TOKEN_BLOAT` | Cost | LOW | One or more calls produced far more output than the median (either ≥1,500 tokens absolute, or ≥3× the median output for the session). | Constrain output with `max_tokens` or a stricter `response_format` or JSON schema so the model returns only what is needed. A ready-to-paste config snippet is included. |
| `DUPLICATE_CONSECUTIVE_CALL` | Reliability | MEDIUM | Consecutive calls with a near-identical request shape (same path, model, message count, system prompt fingerprint, and input token count) suggest retries that re-pay for the same work. A correctness and robustness smell — the agent may be missing de-duplication or retrying unconditionally. | De-duplicate or cache identical requests, and only retry on genuine transient errors with backoff. |
| `LOW_CACHE_HIT_RATE` | Cost | HIGH / MEDIUM | The session has a repeated cacheable prompt prefix (same system-prompt fingerprint on two or more calls) but the cache-hit rate is below 50%. Fires only when there are tokens not yet being cached. HIGH when the un-cached token count is ≥2,000 and the cache-hit rate is below 20%; MEDIUM otherwise. | Enable prompt caching for the static prefix. For **Anthropic**, the fix provides a ready-to-paste `cache_control:{type:ephemeral}` snippet for the system block. For **OpenAI and Gemini**, automatic prefix caching applies — keep the static prefix byte-identical and place it first; do not interleave volatile content before it. |
| `MODEL_OVERSPEND` | Cost | LOW | Two or more calls produced short outputs (<256 tokens) with no tool calls and no reasoning tokens — "trivial" work — on a model whose blended rate is more than 30% above the provider's cheapest available model. | Switch those calls to the cheaper model. The fix names the specific model and saving percentage; for the example above, *"Over-powered model on 3 trivial calls (`gpt-4o` → `gpt-4.1-nano`)"*. |
| `UNUSED_TOOL_SCHEMA` | Design | MEDIUM / LOW | Tool definitions are sent in the `tools` array on two or more calls but never invoked anywhere in the session. A bloated tool surface costs tokens on every call and gives the model more chances to choose wrongly. MEDIUM when the total wasted tokens across the session is ≥1,000; LOW otherwise. | Remove the unused tool definitions from `tools`. The fix lists up to five unused tool names and the approximate token saving per call. |

## Migrating deterministic steps into tools

When `DETERMINISTIC_TOOL_CALL` or `UNUSED_TOOL_SCHEMA` fire, the underlying question is whether a step belongs inside
the model at all. The captured traffic is the evidence: if a tool call always returns the same result for the same
inputs, or if a tool in the schema is never called, these are signals that the tool surface or the call graph needs
rethinking.

**What to look for:** examine the tool names and argument patterns reported in the brief. A tool called repeatedly with
identical arguments is a candidate for a direct endpoint call — one that bypasses the model and feeds the result back
deterministically. A tool that appears in the schema but never in the call log is dead weight: it costs tokens on every
request and widens the surface the model can choose from, increasing the chance of an unexpected selection.

**What the server analyses:** the report works entirely from observed traffic. It does not read prompt files,
configuration, or any agent source. A `DETERMINISTIC_TOOL_CALL` finding tells you a step was deterministic in this
captured run — whether that is always true in production is a judgement only you can make from context. Treat the
signal as a prompt to investigate, not an automatic prescription.

**Acting on a finding:**

- For a deterministic lookup (weather, database read, config fetch) that is always routed through the model: replace
  the tool with a direct HTTP call in your agent code, and return the response to the model as a message rather than
  going through a tool call. The fix guidance in the brief includes an expectation you can use to stub the endpoint in
  tests.
- For an unused tool: remove its definition from the `tools` array in the request. This reduces input tokens on every
  call and narrows the model's decision space. If the tool is needed for some sub-tasks but not others, consider passing
  it conditionally rather than sending the full schema on every turn.

Cost savings follow from these changes, but the more important outcome is a more predictable agent: one that does not
depend on sampling to do something deterministic.

## Redaction

The optimisation report always strips sensitive headers before including them in either the JSON bundle or the
Markdown brief:

- `Authorization` (Bearer tokens, Basic auth)
- `x-api-key` / `api-key`
- `Cookie` / `Set-Cookie`
- `Proxy-Authorization`

Body fields are redacted according to the `fixtureBodyRedactFields` configuration property — the same setting used by
`record_llm_fixtures`. The report includes a `redaction` object describing what was stripped, so you know exactly what
the downstream LLM will not see:

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq -c .redaction
```

```json
{"applied":true,"redactedHeaders":["api-key","Authorization","Cookie","Proxy-Authorization","Set-Cookie","x-api-key"]}
```

Body content is not automatically redacted beyond the configured field list. Review the Markdown brief before pasting
it into an external LLM if your prompts or tool results contain sensitive data not covered by
`fixtureBodyRedactFields`.

## Configuration

| Property | Default | Description |
| --- | --- | --- |
| [`llmOptimisationMaxCalls`](configuration.md#llm-fixture-vcr-recording-and-replay) | `200` | Maximum number of captured LLM calls included in a single report. When the captured session exceeds this limit, only the most recent calls are analysed. Increase this for long agent runs; reduce it to keep the report size manageable when pasting into an LLM with a limited context window. |
| [`fixtureBodyRedactFields`](configuration.md#llm-fixture-vcr-recording-and-replay) | (empty) | Comma-separated list of JSON body field names to redact in the brief (in addition to the always-stripped sensitive headers). Reuses the same setting as `record_llm_fixtures`. |

## Current limitations

- **Observed traffic only** — the server analyses what it captured as a proxy. It has no access to your agent's source
  code, prompt files, or configuration. The `DETERMINISTIC_TOOL_CALL` signal, for example, tells you a tool call was
  deterministic in this run; whether that holds in all runs is something only you can determine. There is no mechanism
  for parsing or auditing prompt instruction files (sometimes called "skills" or "rules") directly — the signals are the
  observable evidence from traffic, and you act on them with knowledge of your own codebase.
- **Cost estimates** — costs are computed from the server's built-in provider pricing tables, which may lag provider
  price changes. The `costIsEstimated` field in the JSON bundle is `true` when the provider did not return real usage
  tokens and the server estimated them from the decoded text; it is `false` when the provider returned real usage data.
  Treat all cost figures as directional estimates.
- **Non-LLM traffic** — only traffic where the server can detect a supported LLM provider by API path shape is
  included — whether mocked or proxied. Other traffic is ignored.
- **Session grouping** — the optimisation report groups proxied LLM traffic by upstream host, so the dashboard's **LLM
  Optimise** session picker offers host-based sessions (and "All captured LLM traffic"). The `session` REST parameter
  accepts either the composite `host:<host>` key or the bare host.

## Related pages

- [Inspecting agent traffic](ai-traffic-inspection.md) — proxy setup, CA trust, and how traffic is captured
- [MCP setup](mcp-setup.md) — connect your AI agent to the server's MCP control plane to use the
  `export_optimisation_report` tool
- [MCP tools](mcp-tools.md) — full parameter documentation for `export_optimisation_report` and related tools
- *LLM response mocking* — mock LLM API responses for deterministic, offline testing
- [Configuration](configuration.md#llm-fixture-vcr-recording-and-replay) — `llmOptimisationMaxCalls` and
  `fixtureBodyRedactFields`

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
- Agent optimisation (this page) — export a structured optimisation brief from captured LLM traffic covering
  both spend reduction and agent design

---

*Derived from MockServer's documentation, [AI Agent Optimisation](https://www.mock-server.com/mock_server/ai_optimisation.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
