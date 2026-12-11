# Agent optimisation

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/ai-optimisation.md) · [中文](../i18n/zh/guide/ai-optimisation.md) · [Español](../i18n/es/guide/ai-optimisation.md)
<!-- languages:end -->

An agent that works can still pay for the same tokens again and again, ask a large model what a lookup would answer,
or retry work it already did. Once its calls to the model go through the server, the server reads them and reports
where the money and the reliability go: a grade, the spend it thinks is recoverable, and each finding with the change
that removes it. It computes all of it from the recorded traffic, with fixed rules; it never calls a model itself.

```mermaid
sequenceDiagram
    accTitle: From an agent's recorded calls to an optimisation brief
    participant A as Your agent
    participant M as mock-server
    participant P as LLM provider
    participant Y as You
    A->>M: POST /v1/chat/completions
    M->>P: forwarded (or answered by a mock)
    P-->>M: the answer, recorded with its tokens
    M-->>A: the answer
    Y->>M: GET /mockserver/llm/optimisationReport
    M-->>Y: grade, findings and fixes
```

The examples follow a stock assistant: an agent that answers "how many of item 42 are in stock?" with the help of a
model, a system prompt and two tools.

## Capture the agent's calls

Two kinds of traffic count, and they can be mixed:

- **Real calls**, forwarded or proxied to the provider. Route the agent through the server as
  [Inspecting agent traffic](ai-traffic-inspection.md) shows: as an HTTPS proxy, or with the agent's base URL
  pointed at the server.
- **Mocked calls**, answered by an LLM expectation ([LLM response mocking](llm-response-mocking.md)). Useful to try the
  report, or to measure a conversation you scripted.

The server recognises a call to a model by the provider's API path, whatever the host. Here three calls to a mocked
OpenAI model each send the same system prompt and the same two tools, of which the agent never uses either:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/reset
-->

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": { "text": "Item 42 has 3 in stock.", "usage": { "inputTokens": 1200, "outputTokens": 20 } }
  }
}'
for i in 1 2 3; do
  curl -s -o /dev/null http://localhost:1080/v1/chat/completions -H 'Content-Type: application/json' -d '{
    "model": "gpt-4o",
    "messages": [
      { "role": "system", "content": "You are the stock assistant of a hardware shop. Answer in one sentence and name the warehouse you checked." },
      { "role": "user", "content": "How many of item 42 are in stock?" }
    ],
    "tools": [
      { "type": "function", "function": { "name": "check_stock", "description": "Stock level of an item",
        "parameters": { "type": "object", "properties": { "sku": { "type": "string" } } } } },
      { "type": "function", "function": { "name": "get_price", "description": "Current price of an item",
        "parameters": { "type": "object", "properties": { "sku": { "type": "string" } } } } }
    ]
  }'
done
```

To measure a real agent instead, run it through the server with your own provider key. A headless OpenCode run is a
quick way to get a real session; it calls the provider, costs money and differs each time:

```sh nocheck
docker run -d --rm --name mock-server -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1 --proxy-setup
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
HTTPS_PROXY=http://localhost:1080 NODE_EXTRA_CA_CERTS=$PWD/mock-server-ca.pem \
  ANTHROPIC_API_KEY=... opencode run "Which files in this repository define HTTP handlers?"
```

It cannot run in the example check: it needs Docker, a key and the network. [Inspecting agent traffic](ai-traffic-inspection.md#run-it-without-a-person)
has the full script, the CA's handling and what `--proxy-setup` does.

## Get the brief

The **brief** is a Markdown document made to be pasted into any LLM: it opens with an instruction to the model to
act as a cost-optimisation expert, then holds everything that model needs to propose changes.

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=markdown" | sed -n '1,9p'
```

```text
> You are an LLM cost-optimisation expert. Below is a captured agent run that was proxied through MockServer. Identify concrete ways to reduce inference cost by (1) tightening or caching prompts, (2) moving deterministic logic out of the model into tools, and (3) moving logic into HTTP or MCP endpoints. For each opportunity, estimate the token and cost saving and show the change. Prioritise the highest-saving, lowest-risk changes first.

## Verdict

- Grade: F
- Grade F — an estimated 96% of spend ($0.01) is recoverable across 5 findings (3 medium, 2 low).
- Est. $0.0092 (96% of spend) / 2,400 tokens recoverable
- Cache hit rate: 0%
- One-shot rate: 33%
```

Its sections, in order:

1. the instruction to the model;
2. the **verdict**: grade, recoverable spend and tokens, cache hit rate, one-shot rate;
3. the **run summary**: providers, models, calls, input, output, cached and reasoning tokens, estimated cost, latency,
   tool calls;
4. a **table of the calls**: model, tokens, cost, latency, tools, finish reason. The latency of a forwarded call is the
   time the provider took, a stream's whole duration for a streamed one; it is `0` for a mocked call, or when the time
   could not be measured;
5. the **opportunities found**, each with its affected calls, the estimated saving, the recommendation and a fix;
6. an appendix of the **conversations and tool definitions**, masked, as the material for concrete edits.

The same brief comes from your assistant, through the tool
[`export_optimisation_report`](mcp-tools.md#export_optimisation_report), and from the dashboard's **LLM Optimise**
screen, which shows the verdict, the totals, the findings and the calls, and copies the brief or the verdict to the
clipboard or downloads the JSON.

## The verdict

The grade answers one question: how much of the spend could the findings save?

| Grade | Recoverable share of the spend |
| --- | --- |
| A | under 10% |
| B | 10% to 25%, or under 10% with a finding of high severity |
| C | 25% to 40% |
| D | 40% to 55% |
| F | over 55% |

The recoverable spend counts each call once, at the largest saving any finding gives it, so it never exceeds what the
run cost. It is an estimate from the server's price table, which can lag a provider's prices; read it as a direction.

Two rates head the report:

- **Cache hit rate**: the share of input tokens the provider served from its cache. Below 50% on a run that resends a
  prompt usually means caching is off.
- **One-shot rate**: the share of calls that are not retries. A call that repeats one of the three before it counts as
  a retry. Here the second and third calls repeat the first, so the rate is 33%.

## The findings

The server looks for nine patterns, and reports those it finds, most urgent first (severity and the number of calls
affected). The example finds five:

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq -r '.signals[] | "\(.severity) \(.id): \(.title)"'
```

```text
MEDIUM REPEATED_SYSTEM_PROMPT: Identical 27-token system prompt resent on all 3 calls
MEDIUM DUPLICATE_CONSECUTIVE_CALL: Duplicate consecutive calls detected (likely retries)
MEDIUM LOW_CACHE_HIT_RATE: Low cache hit rate (0%) on a repeated 54-token cacheable prefix
LOW MODEL_OVERSPEND: Over-powered model on 3 trivial calls (`gpt-4o` → `gpt-4.1-nano`)
LOW UNUSED_TOOL_SCHEMA: Unused tool schema re-sent on 3 calls (246 wasted tokens)
```

Five are about tokens and money; four are about how the agent is built, where the saving follows from a sounder
design.

| Finding | Kind | Severity | Found when | The fix |
| --- | --- | --- | --- | --- |
| `REPEATED_SYSTEM_PROMPT` | cost | high, or medium | the same system prompt goes out on two or more calls; high when it is 1,000 tokens or more and sent three times or more | prompt caching (for Anthropic, a `cache_control` snippet is given), or a retrieval tool for the static part |
| `LARGE_STATIC_CONTEXT_RESENT` | cost | high | a block of 2,000 tokens or more is resent on two or more calls | cache it, or fetch it with a tool when needed |
| `LOW_CACHE_HIT_RATE` | cost | high, or medium | a prefix is repeated, yet under 50% of input tokens hit the cache; high with 2,000 uncached tokens or more and under 20% hits | Anthropic: `cache_control: {type: ephemeral}` on the system block; OpenAI and Gemini cache a prefix by themselves when it stays byte-identical and first |
| `OUTPUT_TOKEN_BLOAT` | cost | low | a call's output is 1,500 tokens or more, or three times the run's median | `max_tokens`, or a stricter `response_format` or JSON schema |
| `MODEL_OVERSPEND` | cost | low | two or more calls give short answers (under 256 tokens) with no tools or reasoning, on a model at least 30% dearer than the provider's cheapest | the cheaper model, named in the fix |
| `DETERMINISTIC_TOOL_CALL` | design | medium | the same tool is called with the same arguments on two or more calls and gives the same result | call the endpoint directly and give the model the result; an expectation to stub it is given |
| `OVERSIZED_TOOL_RESULT` | design | medium | a tool returns 1,000 tokens or more, which every later turn resends | return only the fields the model needs |
| `UNUSED_TOOL_SCHEMA` | design | medium, or low | tools are defined on two or more calls and never called; medium when they waste 1,000 tokens or more over the run | remove them, or send them only to the turns that use them |
| `DUPLICATE_CONSECUTIVE_CALL` | reliability | medium | consecutive calls with the same path, model, message count, system prompt and input size | de-duplicate, and retry only transient errors, with backoff |

Each finding in the JSON has its `id`, `severity`, `title`, `detail`, `affectedCalls`, `estimatedSavingUsd`,
`estimatedWastedInputTokens`, `recommendation`, `urgency` and a `fix` (`summary`, `action` and a link to more).

## Move deterministic steps out of the model

`DETERMINISTIC_TOOL_CALL` and `UNUSED_TOOL_SCHEMA` ask whether a step belongs to the model at all.

- A tool always called with the same arguments, giving the same answer, is a lookup the model only relays: stock of
  the item the user named, a configuration value, today's opening hours. Call the endpoint from the agent's code and
  hand the model the result. The agent loses a model round trip, and with it the latency, the cost and the chance of a
  different choice. To test the new path, stub the endpoint with the expectation the fix gives.
- A tool defined on every call and never used costs tokens each time and is one more option for the model to take
  wrongly. Remove it, or send it only to the turns that may need it.

The report sees only the traffic. A call that was deterministic in this run may not be in every run, and the report
reads neither the agent's code nor its prompt files: treat a finding as a question to answer with what you know of the
agent.

## Compare two runs

After a change, compare the run before with the run after. `PUT /mockserver/llm/diffRuns` rebuilds each run's
conversation, normalises the prompts (whitespace, JSON key order, ids and timestamps), and reports the messages added,
removed or changed, the tool calls added or removed, and the change in tokens and cost:

```bash
curl -s -X PUT http://localhost:1080/mockserver/llm/diffRuns -d '{
  "before": { "session": "host:localhost" },
  "after": { "session": "host:localhost" }
}' | jq '{promptChanged, tokenDelta: .tokenDelta.inputTokensDelta}'
```

```json
{
  "promptChanged": false,
  "tokenDelta": 0
}
```

Each run is selected like the report, by `session`, `host` and `provider`. The calls above went to `localhost`, so
both are the session `host:localhost`, and nothing changed; a run proxied to OpenAI is `host:api.openai.com`.
[`diff_agent_runs`](mcp-tools.md#diff_agent_runs) shows a run whose system prompt changed. The server calls no model
here either, and masks text that looks like a credential.

## Export the data

The same report comes in other formats, chosen with `format`:

| `format` | What | Type |
| --- | --- | --- |
| `json` (the default) | the report: `session`, `totals`, `calls`, `signals`, `verdict`, `redaction` | `application/json` |
| `markdown` | the brief | `text/markdown` |
| `csv` | a row per call (provider, model, the four token counts, cost, latency, tool calls, finish reason), then the totals and the verdict | `text/csv` |
| `openai-evals` | a JSONL dataset: per call, `{"input": [...messages], "ideal": "...answer"}` | `application/x-ndjson` |
| `fine-tune` | a JSONL dataset: per call, `{"messages": [...]}` | `application/x-ndjson` |
| `promptfoo` | a promptfoo test suite, `{"tests": [...]}` | `application/json` |

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq .verdict
```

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

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=csv" | head -4
```

```text
index,provider,model,input_tokens,output_tokens,cached_input_tokens,reasoning_tokens,estimated_cost_usd,cost_is_estimated,latency_ms,tool_calls,finish_reason
0,OPENAI,gpt-4o,1200,20,0,0,0.003200,false,0,0,stop
1,OPENAI,gpt-4o,1200,20,0,0,0.003200,false,0,0,stop
2,OPENAI,gpt-4o,1200,20,0,0,0.003200,false,0,0,stop
```

The datasets turn recorded sessions into evaluations and fine-tuning data: the prompt from each request, the
expected answer from its response.

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=openai-evals" | head -1 | jq -c '.ideal'
```

```text
"Item 42 has 3 in stock."
```

`costIsEstimated` is `true` when the provider reported no token usage and the server counted the tokens from the text
itself.

## What is masked

Every format leaves out the values of `Authorization`, `x-api-key`, `api-key`, `Cookie`, `Set-Cookie` and
`Proxy-Authorization`, and of the JSON body fields named in `fixtureBodyRedactFields`. The datasets also mask text
shaped like a secret (`sk-…` keys, AWS keys, bearer tokens). The report says what it masked:

```bash
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=json" | jq -c .redaction
```

```json
{"applied":true,"redactedHeaders":["api-key","Authorization","Cookie","Proxy-Authorization","Set-Cookie","x-api-key"]}
```

Other text in prompts and tool results is left as it is. Read the brief before you paste it into an LLM outside your
organisation.

## Reference

`GET /mockserver/llm/optimisationReport` is a control plane endpoint, with CORS open so that a dashboard on another
host or port can call it. With no LLM traffic recorded, it answers `200` with an empty report, or a brief saying so.

| Query parameter | Meaning | Default |
| --- | --- | --- |
| `format` | `json`, `markdown`, `csv`, `openai-evals`, `fine-tune` or `promptfoo` | `json` |
| `session` | one session: `host:api.openai.com`, or the bare host; with conversation expectations isolated by session, their key | all LLM traffic |
| `host` | only calls to this host | all hosts |
| `provider` | only this provider, as the paths reveal it: `OPENAI`, `OPENAI_RESPONSES`, `ANTHROPIC`, `GEMINI`, `BEDROCK`, `AZURE_OPENAI`, `OLLAMA` and the others | all providers |

`PUT /mockserver/llm/diffRuns` takes `before` and `after`, each `{ "session", "host", "provider" }`, and an optional
`normalization`.

| Property | Default | Meaning |
| --- | --- | --- |
| [`llmOptimisationMaxCalls`](configuration.md) | `200` | the most recent calls a report reads; raise it for long runs, lower it to keep the brief within a model's context |
| [`fixtureBodyRedactFields`](configuration.md) | empty | JSON body fields masked here and in recorded fixtures, separated by commas |
