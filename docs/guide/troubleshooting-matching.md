# Troubleshooting matching

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/troubleshooting-matching.md) · [中文](../i18n/zh/guide/troubleshooting-matching.md) · [Español](../i18n/es/guide/troubleshooting-matching.md)
<!-- languages:end -->

A request that no expectation matches gets `404 Not Found`, and a request that the wrong expectation matches gets the
wrong answer. Either way the server can tell you why: which expectation came closest, which fields differ, and what to
change. This page shows where to ask, from the quickest look to the full record.

```mermaid
flowchart TD
    accTitle: Where to look when a request is answered wrongly
    accDescr: For a 404, read the hint header, then ask explainUnmatched; for a wrong answer, explain the request by its correlation id; before either, lint the expectations.
    Q{What went wrong?} -->|404 Not Found| H[Read x-mockserver-closest-match-hint on the 404]
    H --> U[PUT /mockserver/explainUnmatched, with suggested fixes]
    Q -->|another expectation answered| E[PUT /mockserver/explain?correlationId=...]
    Q -->|not sure the expectation can ever match| L[PUT /mockserver/lint]
```

The examples on this page follow an order service. The test expects the code under test to create an order for tenant
`green`:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "create-order",
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "headers": { "X-Tenant": ["green"] },
    "body": { "type": "JSON", "json": { "item": "42", "qty": 1 } }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-17\"}" }
}'
```

but the code under test sends this, and gets a `404`:

```bash status=404
curl -i -X POST http://localhost:1080/orders/ \
  -H 'X-Tenant: blue' -H 'Content-Type: application/json' \
  -d '{"item": "42", "qty": 1}'
```

## Start with the 404 itself

The `404` already names the closest expectation and its first difference, in the header
`x-mockserver-closest-match-hint`:

```text
HTTP/1.1 404 Not Found
x-mockserver-closest-match-hint: expectation create-order: path did not match (  string or regex match failed expected:     /orders    found:     /orders/ )
connection: keep-alive
content-length: 0
```

With `attachMismatchDiagnosticToResponse` on, the `404` also carries a JSON body with every field that differs, and a
header `x-mockserver-closest-match: fields differ: path`; it is off by default so that a `404` stays empty. The hint
itself can be turned off with `closestMatchHintEnabled=false` ([Configuration](configuration.md)).

Before you dig further, two quick checks rule out the most common causes:

- **Is the expectation still there?** One with a limited number of `times` is gone once used up, one with a
  `timeToLive` once expired, and a reset removes them all. List the active ones:
  `curl -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"`.
- **Did the request reach the server?** If it is not among the recorded requests, it went elsewhere: a wrong port or
  host in the code under test, or a proxy in between. List them:
  `curl -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS"`.

## Ask why recent requests matched nothing

`explainUnmatched` takes the requests that most recently got a `404` and, for each, lists the closest expectations
with every field that differs, a remediation hint per field and, when you ask for it, a suggested fix:

<!-- tabs -->

**Java**

```java
// the Java client has no call for this: use debugMismatch below, or the REST API
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const explanation = await mockServer.explainUnmatched({ limit: 5, suggestFixes: true });
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

explanation = mock_server.explain_unmatched(limit=5, suggest_fixes=True)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{ "limit": 5, "suggestFixes": true }'
```

<!-- /tabs -->

For the order, the answer (shortened here; `differences` holds the full text of every comparison) says that the path
and the tenant header differ, and how to change the expectation so that it matches:

```text
"closestExpectations" : [ {
  "expectationId" : "create-order",
  "matchedFieldCount" : 17,
  "totalFieldCount" : 19,
  "differingFieldCount" : 2,
  "differences" : { "path" : [ … ], "headers" : [ … ] },
  "remediation" : { "path" : "check the request path", … },
  "suggestedFix" : {
    "patch" : [
      { "op" : "test", "path" : "/httpRequest/path", "value" : "/orders" },
      { "op" : "replace", "path" : "/httpRequest/path", "value" : "/orders/" },
      { "op" : "test", "path" : "/httpRequest/headers/X-Tenant", "value" : [ "green" ] },
      { "op" : "replace", "path" : "/httpRequest/headers/X-Tenant", "value" : [ "blue" ] }
    ],
    "patchedFields" : [ "path", "headers" ],
    "unpatchedFields" : [ ],
    "matchesAfterPatch" : true
  }
} ]
```

`limit` is how many recent unmatched requests to explain, 10 by default. Each request lists its closest expectations,
and the five closest get a `suggestedFix` when `suggestFixes` is `true`.

### Apply a suggested fix

Here the fix tells you something more useful than its patch: the code under test sends a trailing slash and the wrong
tenant, so the bug is probably in the code, not in the expectation. When the expectation is the one that is wrong:

- **In the [dashboard](dashboard.md)**, open **Explain Unmatched Requests**, choose **Preview Fix** beside an
  expectation, check the matcher before and after, and choose **Apply Fix**. The dashboard reads the expectation again
  first and refuses the fix if anything it changes has been edited since.
- **Yourself**: `patch` is a [JSON Patch](https://www.rfc-editor.org/rfc/rfc6902) of the expectation as
  `retrieve?type=ACTIVE_EXPECTATIONS` returns it. Apply it to that and send the result to `PUT /mockserver/expectation`,
  which updates the expectation with the same `id`. Each change is guarded by a `test` of the value it replaces (for an
  addition, of the object it adds to), so the patch fails if that part was edited meanwhile; other edits are kept.

What a fix changes:

- only the fields that differ. For headers, query parameters and cookies, only the entries the request contradicts
  are changed, or removed when the request does not send them. A JSON body matched on its listed fields (the default)
  has only the contradicted fields changed and the fields the request lacks removed, placeholders such as
  `${json-unit.any-string}` kept; a `STRICT` JSON body, or a body of another kind, is replaced by the request's.
- not what it cannot copy: a client certificate or JWT matcher, a body the log kept only part of (`maxLoggedBodyBytes`),
  a value the log redacts (`redactSecretsInLog`). These are listed in `unpatchedFields` with the reason, and
  `matchesAfterPatch` is then `false`.

A fix makes the expectation match *this* request, so it can turn a regular expression or a placeholder into a literal
value and match less than you meant. Read the preview before you apply it.

## Test a request without sending it

`debugMismatch` compares a request you describe with every active expectation, without sending it through the server
or recording it, and lists every difference for each:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

String report = mockServer.debugMismatch(
    request()
        .withMethod("POST")
        .withPath("/orders")
        .withHeader("X-Tenant", "blue")
);
```

**JavaScript**

```javascript
const report = await mockServer.debugMismatch({
  method: 'POST',
  path: '/orders',
  headers: { 'X-Tenant': ['blue'] },
});
```

**Python**

```python
from mockserver import HttpRequest

report = mock_server.debug_mismatch(
    HttpRequest(method="POST", path="/orders", headers={"X-Tenant": ["blue"]})
)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/debugMismatch -d '{
  "method": "POST",
  "path": "/orders",
  "headers": { "X-Tenant": ["blue"] }
}'
```

<!-- /tabs -->

With the path corrected, only the tenant is left (`differences` shortened):

```text
{
  "correlationId" : "…",
  "timestamp" : "…",
  "totalExpectations" : 1,
  "evaluatedExpectations" : 1,
  "closestMatch" : {
    "expectationId" : "create-order",
    "matchedFields" : 17,
    "totalFields" : 19
  },
  "results" : [ {
    "expectationId" : "create-order",
    "expectationPath" : "/orders",
    "expectationMethod" : "POST",
    "matches" : false,
    "matchedFieldCount" : 17,
    "totalFieldCount" : 19,
    "differences" : { "body" : [ … ], "headers" : [ … ] }
  } ]
}
```

The body differs too, since the request described here has none.

## Find out why another expectation answered

Sometimes a request gets an answer, but from the wrong expectation. Add two for an order lookup: tenant `gold` gets a
discount, with a higher priority, and any other tenant gets the plain order:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "gold-tenant",
    "priority": 10,
    "httpRequest": { "method": "GET", "path": "/orders/o-17", "headers": { "X-Tenant": ["gold"] } },
    "httpResponse": { "body": "{\"orderId\": \"o-17\", \"discount\": 10}" }
  },
  {
    "id": "any-tenant",
    "httpRequest": { "method": "GET", "path": "/orders/o-17" },
    "httpResponse": { "body": "{\"orderId\": \"o-17\"}" }
  }
]'
```

A request from tenant `silver` gets no discount. Every request has a **correlation id** that its log entries share;
take this request's from its log entries, and ask the server to explain it:

```bash
curl -s -H 'X-Tenant: silver' http://localhost:1080/orders/o-17
ID=$(curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES" \
  -d '{ "path": "/orders/o-17" }' | jq -r 'map(select(.correlationId)) | .[0].correlationId')
curl -s -X PUT "http://localhost:1080/mockserver/explain?correlationId=$ID"
```

The clients call it `explain(correlationId)` (Java, JavaScript, Python). The answer, shortened:

```text
"atArrival" : { "outcome" : "MATCHED", "expectationId" : "any-tenant", "expectationStillStored" : true },
"sameOutcomeAsAtArrival" : true,
"matchedExpectation" : { "expectationId" : "any-tenant", "position" : 2, "priority" : 0, … },
"skippedExpectations" : [ {
  "expectationId" : "gold-tenant",
  "position" : 1,
  "priority" : 10,
  "reason" : "FIELDS_DIFFER",
  "explanation" : "the request differs on: headers",
  "differences" : { "headers" : [ … ] },
  "remediation" : { "headers" : "check request headers" }
} ],
"shadowedExpectations" : [ ]
```

The server checks the recorded request again against the expectations in the order it serves them, highest priority
first, then oldest, and reports:

- `matchedExpectation`: the one that would answer now, or none, with `closestExpectationId` naming the closest;
- `skippedExpectations`: every one checked before it, with the `reason` it was passed over, a plain `explanation`, and
  for differing fields the `differences` and `remediation` of `explainUnmatched`;
- `shadowedExpectations`: those further down that match too but are never reached;
- `atArrival`: what happened when the request arrived, `MATCHED` (with the id), `NO_MATCH`,
  `FORWARDED_WITHOUT_EXPECTATION`, `RESPONDED_WITHOUT_EXPECTATION` or `UNKNOWN`, and whether that is still the outcome
  (`sameOutcomeAsAtArrival`). A forward that failed with `502` adds `forwardFailure`, its reason;
- `expectationsChangedSince`: whether any expectation changed after the request arrived.

| `reason` | Why the expectation was passed over |
| --- | --- |
| `FIELDS_DIFFER` | one or more fields differ: method, path, headers, body, … |
| `NOT_OPERATOR` | its matcher is negated (`not`), and the request matches what is inside |
| `NAMESPACE` | it belongs to another [namespace](running-tests-in-parallel.md) |
| `INACTIVE` | its `times` are used up or its time to live is over |
| `SCENARIO_STATE` | its [scenario](stateful-scenarios.md) is in another state |
| `PERCENTAGE` | it matches, but answers only a share of requests |
| `CONVERSATION` | the request matches, but its LLM conversation does not |

The explanation is worked out when you ask, which costs the server nothing while it serves, and it reflects the
expectations, scenario states and remaining `times` as they are now: an expectation used up by this very request shows
as gone (`atArrival.expectationStillStored` is `false`). A body the log shortened (`maxLoggedBodyBytes`) is checked as
shortened, and `request.bodyTruncated` says so. Values are redacted as in the log. At most 500 expectations are
checked, and `truncated` says when the limit was reached. A correlation id the log does not hold (never seen, cleared,
or dropped once `maxLogEntries` was reached) answers `404`. In the [dashboard](dashboard.md), each request's group of log
messages has an **Explain** button with the same answer.

### A summary in plain words

With a [runtime LLM backend](configuration.md) configured and `llmExplainNarrationEnabled=true` on the server, add
`narrate=true` to `explain` or `explainUnmatched`, and the answer gains a `narration`, such as "expectation gold-tenant
wants `X-Tenant: gold` but the request sent `silver`, so the catch-all served it":

```text
"narration" : {
  "available" : true,
  "aiGenerated" : true,
  "label" : "AI-generated by the configured LLM and can be wrong; the other fields of this response are the deterministic facts",
  "provider" : "OPENAI",
  "model" : "gpt-4o-mini",
  "text" : "…"
}
```

- Nothing goes to an LLM unless the server's operator sets `llmExplainNarrationEnabled` and the caller asks with
  `narrate=true`; a backend configured for other features is not enough. Nothing is sent while a request is served.
- The narration can be wrong; every other field is the server's own answer.
- Credentials are replaced with `***REDACTED***` before anything is sent, whatever `redactSecretsInLog` says:
  authorization headers, cookies, API keys, tokens, passwords, JWTs and passwords in URLs. Long values are shortened.
- The explanation always comes back. Without narration, without a backend, or when the LLM fails or takes longer than
  `llmRequestTimeoutMillis` plus two seconds, `narration` has `"available": false` and a `reason`. At most two
  narrations run at once; a third is answered at once with the reason.

## Read the log

Every request no expectation matched leaves a trail in the server's log, at the default level `INFO`: the request,
one "didn't match" entry per expectation compared, with the fields that differ under `because:`, and a closest
expectation. Retrieve the log entries about the order request:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{ "path": "/orders/" }'
```

The "didn't match" entry ends like this:

```text
 because:

  method matched
  path didn't match:

    string or regex match failed expected:

      /orders

     found:

      /orders/

  HINT: trailing slash mismatch - expected path has no trailing '/' but received path ends with '/'
```

- The fields are listed in the order they are compared, up to the first that differs; with `matchersFailFast=false`
  every field is listed. `debugMismatch` and `explainUnmatched` list all of them too.
- A **HINT** follows a difference the server recognises as a common mistake ([Common causes](#common-causes)).
- The closest-expectation entry names the expectation and how many of its fields matched, `matched 8/10 fields for
  request: …`.
- A request writes at most `maxLoggedMatchFailures` "didn't match" entries, 50 by default; every expectation is still
  compared, and the closest-expectation entry says how many entries were left out
  (`12 further did-not-match entries were not logged (maxLoggedMatchFailures)`). `-1` logs them all.
- With more than 1,000 expectations stored, an unmatched request is compared with those that share its method and path
  (and those whose method or path is not a plain value), and with at most 1,000 others, in the order they would be
  served. The closest-expectation entry then ends `only N of M expectations were checked, so a closer one may exist`.
- `detailedMatchFailures=false` leaves out the expected and found values.

In the [dashboard](dashboard.md), the "didn't match" entries are the pink ones; open one with **…** to see each field
green (matched) or red (did not). [Logging and debugging](debugging.md) covers the log levels and where the log goes.

## Retrieving logs by correlation ID

All the log entries about one request share its correlation id, so with the id you get exactly that request's story
among thousands. The dashboard shows it as a chip on each group of log entries (click it to copy); in the log entries
retrieved as JSON it is the field `correlationId`. Retrieve the entries of one request, as text or as structured
entries:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&correlationId=$(curl -s -X PUT \
  'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES' -d '{ "path": "/orders/" }' \
  | jq -r 'map(select(.correlationId)) | .[0].correlationId')"
```

`format=LOG_ENTRIES` gives each entry as a JSON object, its type, correlation id, `epochTime`, and the request and
response in full in `httpRequest` and `httpResponse`. Where its `message` and `arguments` mention that request or
response, they show the short form (`"POST /orders"`, `"201"`), so a large body is written once; a proxied request's
recorded `expectation` is written without bodies. For the full text of every message, retrieve the plain log.

| To | Java | JavaScript | Python | REST API |
| --- | --- | --- | --- | --- |
| the log as text | `retrieveLogMessages(request)` | `retrieveLogMessages(matcher)` | `retrieve_log_messages(request)` | `retrieve?type=LOGS` |
| structured entries | `retrieveLogEntries(request)` | REST API | REST API | `retrieve?type=LOGS&format=LOG_ENTRIES` |
| one request's entries | `retrieveLogsByCorrelationId(id)`, `retrieveLogEntriesByCorrelationId(id)` | REST API | REST API | `&correlationId=<id>` |
| entries in a time window | `retrieveLogEntries(request, fromEpochMillis, toEpochMillis)` | REST API, filtered on `epochTime` | REST API, filtered on `epochTime` | `format=LOG_ENTRIES`, filtered on `epochTime` |

The Java client's `retrieveLogsByCorrelationId` throws when the control plane answers `400` or more:
`IllegalArgumentException` for `400`, `AuthenticationException` for `401`, `ClientException` for any other.

## Linting expectations

Some expectations can never match, however the request is sent: one evaluated earlier catches every request this one
would match, a path lacks its leading `/`, `times` allows no match at all. **Lint** finds them before you debug a
`404`. It is advisory: it never refuses or changes an expectation. Lint two expectations without storing them:

```bash
curl -s -X PUT http://localhost:1080/mockserver/lint -d '[
  { "httpRequest": { "method": "GET", "path": "/orders/.*" }, "httpResponse": { "statusCode": 200 } },
  { "httpRequest": { "method": "GET", "path": "/orders/o-17" }, "httpResponse": { "statusCode": 404 } }
]'
```

The second can never answer, because the first is evaluated before it and matches every `GET /orders/o-17` (fields
shortened):

```text
"issues" : [ {
  "rule" : "SHADOWED",
  "severity" : "WARNING",
  "index" : 1,
  "summary" : "GET /orders/o-17",
  "message" : "never matches: GET /orders/.* is evaluated first (same priority, created earlier), matches every request this one matches, and never runs out (unlimited times, no time to live, scenario state or percentage); give this one a higher priority or make the other more specific",
  "relatedIndex" : 0,
  "relatedSummary" : "GET /orders/.*"
} ]
```

The answer also counts the issues by severity, and says whether the shadowing check stopped early. `index` is the
entry's place in the array you sent, from 0.

Lint runs in these places:

- **On demand**: `PUT /mockserver/lint` with an empty body checks the active expectations, shadowing included, and
  names each by `expectationId` and its `position` in the serving order (from 1). With expectations in the body it
  checks those without storing them. It only reads, so a client with the `read` role may call it.
- **When you create expectations**: they are stored all the same, but when a quick check of each one on its own finds
  a problem, the answer carries `x-mockserver-lint-warnings` with the number of problems, and each is logged as a
  `WARN`. This check does not look for shadowing.
- **When an initialization file loads** (`--init`), at the start and on every reload with `--watch`: every expectation
  is loaded, and the problems, shadowing within the file and an `id` repeated in it (the last entry wins) included,
  are logged as one `WARN` naming the file and the first 20. A reload with the same problems does not log them again.
- **In the [dashboard](dashboard.md)**: the **Lint** button of the active expectations lists the same findings, and a
  **Lint Warnings** badge appears when an expectation the dashboard creates has some.
- **On the command line**: `mock-server lint expectations.json` checks files with no server running
  ([Running the server](running.md)).
- **From an AI assistant**: the MCP tool `lint_expectations` ([MCP tools](mcp-tools.md)), as `explain_request`,
  `debug_request_mismatch` and `suggest_expectation_fix` give assistants the other answers on this page.

| Rule | What it finds |
| --- | --- |
| `SHADOWED` | an expectation evaluated earlier (higher priority, or the same and created earlier) matches every request this one matches and never runs out: give this one a higher priority, or make the other narrower |
| `TIMES_ZERO`, `TIME_TO_LIVE_ZERO`, `PERCENTAGE_ZERO` | `times`, `timeToLive` or `percentage` is 0, so it never answers |
| `UNREACHABLE_RESPONSES` | responses of a list that `times` never reaches: with `times` 2, the third is never sent |
| `PATH_MISSING_LEADING_SLASH` | `orders/o-17` instead of `/orders/o-17` |
| `PATH_INCLUDES_SCHEME_AND_HOST` | `https://shop.example.com/orders`: the path is matched without scheme and host |
| `PATH_INCLUDES_QUERY_STRING` | `/search?q=mug`: use `queryStringParameters` |
| `PATH_GLOB_WILDCARD` | `/orders/*`: paths are regular expressions, so `/orders/.*` |
| `PATH_TEMPLATE_WITHOUT_PATH_PARAMETERS` | `/orders/{id}` without `pathParameters`, which matches only the text `{id}` |
| `METHOD_TYPO`, `HEADER_NAME_TYPO` | a name close to a standard one: `GTE`, `Authorisation`, `content_type` |
| `STRICT_JSON_BODY_WITH_ARRAYS` | information only: `STRICT` JSON matching of arrays needs the same order and no extra items |
| `INVALID_EXPECTATION`, `DUPLICATE_ID` | in expectations you send or files: an entry that would be refused, or an `id` used twice, of which only the last is kept |

The shadowing check reports an expectation only when it can prove that the earlier one always wins, so it can miss a
case but never reports one that can still answer. It does not fetch OpenAPI specifications: OpenAPI entries are skipped
and counted (`openApiExpectationsSkipped`). It compares at most 100,000 pairs (`maxPairComparisons`) and stops a
regular expression that runs too long; `shadowCheckTruncated` is `true` when either limit was reached.

## Common causes

### A trailing slash

`/orders` does not match `/orders/`, as in the order example. Make the paths the same, or match both with a regular
expression, `/orders/?`. The log adds a **HINT** when the paths differ only by a trailing slash.

### A charset in Content-Type

Many clients send `Content-Type: application/json; charset=utf-8`; an expectation that requires `application/json`
does not match it. Leave the header out of the matcher (a header the matcher does not name may be anything), give the
whole value, or match it with a regular expression (`application/json.*`). The log adds a **HINT**:

```text
HINT: Content-Type base type 'application/json' matches but received value includes charset: 'application/json; charset=utf-8' - consider using a substring matcher or including the charset in the expectation
```

### A dot or another regular expression character in the path

A path is a regular expression, so `.`, `*`, `+`, `?`, `(`, `)`, `[` and `{` mean something. `/api/v1.0/orders` also
matches `/api/v1X0/orders`, since `.` matches any character; write `/api/v1\\.0/orders` in JSON for a literal dot. The
log adds a **HINT** when a path with an unescaped `.` does not match.

### A JSON body that is a string

A body given as a string is compared as a string: `"body": "{\"item\": \"42\"}"` does not match `{"item":"42"}`, which
differs in a space. Match JSON as JSON, `"body": { "type": "JSON", "json": { "item": "42" } }`, or `json(…)` in Java.

### How a JSON body matches

A JSON body matcher, by default (`ONLY_MATCHING_FIELDS`), requires the fields it lists and ignores the others the
request has. Arrays match in any order, and extra items in the request's array are allowed. A field the matcher lists
that the request lacks fails the match. For an exact comparison, set `"matchType": "STRICT"`.

### Case

Header names, and the values of headers, cookies and query parameters, match without regard to case. The method and
the path match without regard to case too, unless `matchExactCase` is on, which makes them exact. A string body is
compared exactly: `Hello` does not match `hello`.

### Encoded query parameters

Query parameters are decoded before they are compared: `?q=blue%20mug` and `?q=blue+mug` both match the value
`blue mug`.

## Reference

### Endpoints

| Call | What it answers |
| --- | --- |
| `PUT /mockserver/explainUnmatched` | the closest expectations for the latest unmatched requests; body `limit` (10), `suggestFixes`; `narrate=true` |
| `PUT /mockserver/debugMismatch` | every active expectation compared with the request in the body |
| `PUT /mockserver/explain?correlationId=<id>` | why that recorded request got the answer it did; `narrate=true`; `404` for an unknown id |
| `PUT /mockserver/lint` | the problems of the active expectations, or of those in the body |
| `PUT /mockserver/retrieve?type=LOGS` | the log; `format=LOG_ENTRIES`, `correlationId=<id>`, and a request matcher as the body |

### Properties

| Property | Default | What it does |
| --- | --- | --- |
| `closestMatchHintEnabled` | `true` | add `x-mockserver-closest-match-hint` to a `404` |
| `attachMismatchDiagnosticToResponse` | `false` | give a `404` a JSON body with the differences of the closest expectation |
| `detailedMatchFailures` | `true` | include expected and found values in "didn't match" entries |
| `maxLoggedMatchFailures` | `50` | "didn't match" entries logged per request; `-1` for all |
| `matchExactCase` | `false` | match the method and the path with case |
| `llmExplainNarrationEnabled` | `false` | allow `narrate=true` |
| `logLevel` | `INFO` | at `INFO` every match result is logged; `TRACE` adds the matchers' own detail |

[Configuration](configuration.md) says how to set them, at start-up or on a running server.
