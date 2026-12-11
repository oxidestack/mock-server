# Debugging with AI

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/ai-debugging.md) · [中文](../i18n/zh/guide/ai-debugging.md) · [Español](../i18n/es/guide/ai-debugging.md)
<!-- languages:end -->

A test failed: the code under test got a `404` where it expected a stock level, a verification says a request never
came, or a forwarded call came back `502`. With your assistant connected to the server ([MCP setup](mcp-setup.md)),
describe the failure in your own words; the assistant asks the server, which knows every request it received and
why it answered as it did, and reports the field that differs and the change that fixes it.

This page goes through the failures in turn: what to ask, which of the server's tools the assistant uses, and what
the server reports. Each tool has a REST endpoint too, and the examples show it, so that you can see the same answer
with `curl`.

```mermaid
flowchart TD
    accTitle: Which tool answers which failure
    F{What went wrong?} -->|got 404| U[explain_unmatched_requests]
    U --> S[suggest_expectation_fix]
    F -->|got the wrong answer| E[explain_request]
    F -->|verification failed| V[verify_request and retrieve_recorded_requests]
    F -->|forward got 502| W[explain_forward_failure]
    F -->|a setting seems ignored| C[diagnose_config]
```

The examples follow an inventory service, mocked as in [Getting started](getting-started.md): the server answers
`GET /inventory/42` with the stock level.

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}
```

## Why did my request get a 404?

The code under test asked for `/inventory/42/`, with a trailing slash, and got `404`:

```bash status=404
curl -i http://localhost:1080/inventory/42/
```

Ask:

> My test got a 404 from mock-server. Why?

The assistant calls [`explain_unmatched_requests`](mcp-tools.md#explain_unmatched_requests). It needs nothing from
you: the server lists the recent requests that matched no expectation, newest first, each with the expectations that
came closest, the fields that differ and a hint. The same report over REST:

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{"limit": 1}'
```

```json
{
  "unmatchedRequestCount": 1,
  "truncated": false,
  "unmatchedRequests": [
    {
      "method": "GET",
      "path": "/inventory/42/",
      "closestExpectations": [
        {
          "expectationPath": "/inventory/42",
          "expectationMethod": "GET",
          "matches": false,
          "matchedFieldCount": 18,
          "totalFieldCount": 19,
          "differingFieldCount": 1,
          "differences": {
            "path": ["  string or regex match failed expected:\n\n    /inventory/42\n\n   found:\n\n    /inventory/42/\n"]
          },
          "remediation": { "path": "check the request path" }
        }
      ],
      "totalExpectationsEvaluated": 1
    }
  ]
}
```

(Ids and timestamps are left out here and below.) The `404` itself carries the short version in a header, which is
worth a look before you ask anything:

```text
x-mockserver-closest-match-hint: expectation 96ae2af6-…: path did not match (…expected: /inventory/42 found: /inventory/42/ )
```

When you know the request but it never reached the server, or you want to try one out, the assistant uses
[`debug_request_mismatch`](mcp-tools.md#debug_request_mismatch) instead: you describe the request (method, path,
headers, body), and the server compares it with every active expectation. The MCP resource `mockserver://unmatched`
holds the same report as `explain_unmatched_requests`, for an assistant that reads resources.

## Fix the expectation

Ask:

> Fix my mock-server expectation so that GET /inventory/42/ matches. Show me the change first.

The assistant follows the server's ready-made prompt `fix_my_expectation`: it calls
[`suggest_expectation_fix`](mcp-tools.md#suggest_expectation_fix), which proposes, for each close expectation, a JSON
patch that would make it match, shows you the change, and only when you agree sends the patched expectation with
[`raw_expectation`](mcp-tools.md#raw_expectation), keeping its `id` so that it replaces the old one. The suggestion over
REST:

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{"limit": 1, "suggestFixes": true}' \
  | jq '.unmatchedRequests[0].closestExpectations[0].suggestedFix'
```

```json
{
  "patch": [
    { "op": "test", "path": "/httpRequest/path", "value": "/inventory/42" },
    { "op": "replace", "path": "/httpRequest/path", "value": "/inventory/42/" }
  ],
  "patchedFields": ["path"],
  "unpatchedFields": [],
  "matchesAfterPatch": true
}
```

The `test` before each change makes the patch fail if the expectation changed in the meantime. Whether the fix
belongs in the expectation or in the code under test is your call: here the slash is more likely a bug in the code.

## Why did it get the wrong answer?

Two expectations answer stock questions: a general one with a higher priority, and one for the east warehouse that
should say the item is out of stock there.

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/reset
-->

```bash status=201,200
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "GET", "path": "/inventory/.*" },
    "httpResponse": { "statusCode": 200, "body": "{\"inStock\": 3}" },
    "priority": 10
  },
  {
    "httpRequest": { "method": "GET", "path": "/inventory/42", "queryStringParameters": { "warehouse": ["east"] } },
    "httpResponse": { "statusCode": 200, "body": "{\"inStock\": 0}" }
  }
]'
curl -s "http://localhost:1080/inventory/42?warehouse=east"
```

The answer is `{"inStock": 3}`. Ask:

> Why did GET /inventory/42?warehouse=east get the general stock answer from mock-server?

The assistant finds the request's **correlation id**, the id that ties together everything the server logged about
one request, with [`retrieve_logs`](mcp-tools.md#retrieve_logs), and passes it to
[`explain_request`](mcp-tools.md#explain_request). The server says which expectation answers the request, why every
expectation ahead of it lost (fields that differ, another namespace, used up, a scenario state, a percentage), and
which ones it hides. Over REST:

```bash
ID=$(curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES" -d '{"path": "/inventory/42"}' \
  | jq -r 'map(select(.type == "RECEIVED_REQUEST")) | last | .correlationId')
curl -s -X PUT "http://localhost:1080/mockserver/explain?correlationId=$ID" | jq '.shadowedExpectations[0].explanation'
```

```text
"it also matches the request, but expectation 'e8c2bf52-…' is evaluated first because it has a higher priority (10 > 0)"
```

The fix is a higher priority for the east expectation, or a lower one for the general expectation. The explanation is
recomputed against the expectations as they are now, without using up any `times` or moving any scenario; the answer
says whether they changed since the request arrived, and what happened at the time (`atArrival`).

## Why did my verification fail?

Ask, naming the request the verification looked for:

> The verification of GET /inventory/7 failed. Did my code send the wrong request, or is the verification wrong?

The prompt `why_did_verify_fail` guides the assistant: it repeats the verification with
[`verify_request`](mcp-tools.md#verify_request) (or [`raw_verify`](mcp-tools.md#raw_verify) when it also matched
headers or a body), lists what arrived with [`retrieve_recorded_requests`](mcp-tools.md#retrieve_recorded_requests),
and checks the server is up with [`get_status`](mcp-tools.md#get_status) when nothing arrived at all. The failure
message ends with a summary of the closest requests:

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. GET /inventory/42/ differs in: path
    2. POST /inventory/42 differs in: method, path
```

The verification is evaluated against the requests recorded now, so it also counts any that arrived after your test's
own check. [Verification](verification.md) covers verifications themselves.

## Why did my forwarded request get a 502?

An expectation forwards `/payments/...` to a payment service that is not running, so the call gets `502 Bad Gateway`.
Ask:

> Why did my request to /payments/7 through mock-server get a 502?

The assistant calls [`explain_forward_failure`](mcp-tools.md#explain_forward_failure) (the prompt `why_forward_failed`
chains it with the forward expectation's target). The server keeps each failed forward with the cause it found:

```json
{
  "forwardFailureCount": 1,
  "forwardFailures": [
    {
      "method": "GET",
      "path": "/payments/7",
      "statusCode": 502,
      "forwardLoopSuspected": false,
      "reason": "upstream refused the connection: check the upstream is running and listening on the port forwarded to",
      "causeNamed": true
    }
  ]
}
```

It names TLS failures, HTTP/2 errors, names that do not resolve, refused and timed-out connections, missing routes,
exhausted local ports or files, an unreachable upstream proxy, and a forward that loops back to the server itself
(`forwardLoopSuspected`). Failed forwards are kept only at log level `INFO` or more detailed, which is the default.

## Did my setting take effect?

Ask:

> Is maxExpectations set on my mock-server, and where does its value come from?

[`diagnose_config`](mcp-tools.md#diagnose_config) lists every property set away from its default, with its value
and where it came from (`system-property`, `properties-file`, `environment-variable`, `runtime-set`), or, given a name,
every property matching it, defaults included. A misspelt `MOCKSERVER_...` variable shows up under `unrecognised`,
with the property it was probably meant to be. Credentials are always masked. The same data for every property:

```bash
curl -s http://localhost:1080/mockserver/config | jq '.[] | select(.name == "mockserver.maxExpectations")'
```

```json
{
  "name": "mockserver.maxExpectations",
  "value": "15000",
  "source": "default"
}
```

## Catch mistakes before a test runs

Two tools check what you are about to rely on:

- [`lint_expectations`](mcp-tools.md#lint_expectations) finds expectations that can never match or never answer: one
  hidden by an earlier one, `times` or a time to live of 0, a path without its leading slash, a misspelt method, a
  duplicate id. It checks the active expectations, or ones you pass it without storing them:

  ```bash
  curl -s -X PUT http://localhost:1080/mockserver/lint -d '[{
    "httpRequest": { "method": "GTE", "path": "inventory/42" },
    "httpResponse": { "statusCode": 200 }
  }]' | jq -c '.issues[] | {rule, message}'
  ```

  ```text
  {"rule":"PATH_MISSING_LEADING_SLASH","message":"never matches: request paths always start with /, so use \"/inventory/42\""}
  {"rule":"METHOD_TYPO","message":"\"GTE\" is not an HTTP method; did you mean GET?"}
  ```

- [`test_template`](mcp-tools.md#test_template) renders a response or forward template against a sample request
  without creating an expectation, and reports the line and column of an error, or a reference that rendered empty.

## Capture the real traffic

Sometimes the question is not why the server answered as it did but what the real service answers. Ask the assistant
to put the server in between:

> Forward everything under /prices/ to prices.example.com over HTTPS through mock-server, and record it.

It calls [`create_forward_expectation`](mcp-tools.md#create_forward_expectation); point the code under test at the
server, run the scenario, and ask:

> Show me the requests and responses to /prices/42. Why did the last one fail?

[`retrieve_request_responses`](mcp-tools.md#retrieve_request_responses) gives the assistant each request with the
response the real service sent, including its status, headers and body.

An LLM client is pointed at the server through its base URL, so that every model call is recorded. With LangChain:

```python
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(model="gpt-4o", base_url="http://localhost:1080/v1", api_key="sk-...")
```

and the expectation forwards `/v1/.*` to `api.openai.com`. A LangGraph agent makes its calls through the model objects
bound to its nodes, so the same setting covers it. A tool that cannot change its base URL goes through the server as
an HTTPS proxy instead ([Inspecting agent traffic](ai-traffic-inspection.md)).

## From recorded traffic to mocks

Once the real traffic is recorded, it can become the mocks, so the next run needs no real service:

> Turn what you recorded from /prices/ into mocks, and show me them before you add them.

The assistant calls [`create_expectations_from_recorded_traffic`](mcp-tools.md#create_expectations_from_recorded_traffic)
with `preview` set to `true`, shows you the expectations, and calls it again without `preview` to add them. Or it uses
[`promote_recordings`](mcp-tools.md#promote_recordings), which also masks secrets and merges repeated exchanges into
one reusable mock. To record without writing forward expectations first,
[`set_operating_mode`](mcp-tools.md#set_operating_mode) switches the whole server: `SPY` answers from the mocks and
forwards and records the rest, `CAPTURE` forwards and records everything, `SIMULATE` goes back to mocks only.

## The ready-made prompts

The server offers prompts, which an assistant shows as commands (in Claude Code, `/mcp__mock-server__fix_my_expectation`
and so on). Each tells the assistant which tools to call in which order, and asks it to answer in two parts: the facts
the server reported, each with the tool it came from, and then its own interpretation, so that you can tell the two
apart.

| Prompt | Arguments | For |
| --- | --- | --- |
| `debug_unmatched_request` | `method`, `path` | a request that got a 404 |
| `fix_my_expectation` | `method`, `path` | an expectation that should match a request and does not |
| `why_did_verify_fail` | `method`, `path` | a failed verification |
| `why_forward_failed` | `method`, `path` | a forward or proxied request that got a 502 |
| `create_mock_from_description` | `description` | an expectation from a sentence describing the endpoint |

[MCP tools](mcp-tools.md#prompts) has their steps in full.

## Asking well

- **Name the method and the path.** "Why did POST /inventory/42/reservations get a 404?" gives the assistant a filter;
  "my API is broken" does not.
- **Reset before you reproduce.** "Reset mock-server, then I'll run the test again" leaves only the run you are asking
  about in the log.
- **Ask for the facts first.** "Show me what mock-server returned before you suggest anything" keeps a guess from
  passing as the server's answer.
- **Verify the fix.** After a change, ask the assistant to verify the request it expects: "Verify that GET
  /inventory/42 was received exactly once."

[Troubleshooting matching](troubleshooting-matching.md) covers the same diagnostics without an assistant.
