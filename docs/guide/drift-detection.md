# Mock drift detection

Drift detection tells you when the real service a mock stands in for has changed and the mock has not: the server
compares the responses it forwards from the real service with the stubs you wrote for the same requests, and records
every difference it finds. This page covers what it detects, how to read and clear the records, the opt-in semantic
and performance analyses, and the offline baseline comparison for CI.

## What is mock drift?

Mock drift occurs when a real upstream service evolves (adding fields, changing response codes, modifying headers) but
the mock stubs used in your tests remain unchanged. This leads to tests that pass against stale stubs but fail against
the real service.

Drift detection compares forwarded (real) upstream responses against your stub expectations and flags structural
differences, giving you early warning that your mocks need updating.

## How it works

When the server forwards a request to an upstream service (in proxy mode) and there are also response-type stub
expectations matching the same request, it compares the real response against each matching stub and records any
structural drift. The analysis runs asynchronously and never slows down the response path.

**Structural** drift detection (status, schema and header differences) is automatic and requires no configuration —
simply have both forwarding expectations and response-type stub expectations for the same requests. The two
enrichments described later on this page are opt-in: [semantic drift analysis](#semantic-drift-analysis-llm-powered)
(LLM-powered severity classification) and [performance drift detection](#performance-drift-detection) each need to be
turned on with a configuration property.

For example, a stub for `/users/1` written when the user's `id` was a number and it had a `role`, a forward of the
same path (at a higher priority, so it is the one that answers) and, standing in for the real service on this page, an
expectation that answers the forwarded request the way the service answers today:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '[
  {
    "id" : "users-stub",
    "priority" : 0,
    "httpRequest" : { "path" : "/users/1" },
    "httpResponse" : {
      "statusCode" : 200,
      "headers" : { "x-api-version" : [ "1" ] },
      "body" : { "type" : "JSON", "json" : { "id" : 7, "role" : "admin" } }
    }
  },
  {
    "id" : "users-forward",
    "priority" : 10,
    "httpRequest" : { "path" : "/users/1" },
    "httpOverrideForwardedRequest" : { "requestOverride" : { "path" : "/real/users/1" } }
  },
  {
    "id" : "real-service",
    "httpRequest" : { "path" : "/real/users/1" },
    "httpResponse" : {
      "statusCode" : 200,
      "headers" : { "x-api-version" : [ "2" ] },
      "body" : { "type" : "JSON", "json" : { "id" : "7", "name" : "Ada" } }
    }
  }
]'
```

A request to `/users/1` is forwarded, and the real response compared with `users-stub`:

```bash
curl -v "http://localhost:1080/users/1"
```

## What is detected

| Drift type | Description | Confidence |
| --- | --- | --- |
| `STATUS` | HTTP status code differs between stub and real response | 1.0 |
| `SCHEMA_FIELD_ADDED` | JSON field present in real response but not in stub | 0.9 |
| `SCHEMA_FIELD_REMOVED` | JSON field present in stub but missing from real response | 0.95 |
| `SCHEMA_TYPE_CHANGED` | JSON field type changed (e.g. number became string) | 0.95 |
| `HEADER_ADDED` | HTTP header present in real response but not in stub | 0.9 |
| `HEADER_REMOVED` | HTTP header present in stub but missing from real response | 0.9 |
| `HEADER_CHANGED` | HTTP header value differs between stub and real response | 0.85 |
| `PERFORMANCE` | p95 response time exceeds the configured threshold | 0.8 |

For the three schema drift types, `expectedValue` and `actualValue` hold the field's JSON type (`string`, `integer`,
`number`, `boolean`, `object` or `array`) rather than its value, because schema drift compares the shape of the two
responses, not their data. For example, a stub returning `{"id": 7}` and a real API returning `{"id": "7"}` gives a
`SCHEMA_TYPE_CHANGED` drift for `$.id` with expected `integer` and actual `string`.

Non-semantic headers (`date`, `x-request-id`, `content-length`, `transfer-encoding`, `connection`, `keep-alive`,
`server`) are excluded from the comparison.

## Retrieving drift records

Use the `GET /mockserver/drift` endpoint to retrieve detected drifts:

```bash
curl "http://localhost:1080/mockserver/drift"
```

After the request above, it answers:

```json
{
  "count" : 5,
  "drifts" : [ {
    "actualValue" : "string",
    "confidence" : 0.95,
    "driftType" : "SCHEMA_TYPE_CHANGED",
    "epochTimeMs" : 1796140924924,
    "expectationId" : "users-stub",
    "expectedValue" : "integer",
    "field" : "$.id"
  }, {
    "confidence" : 0.95,
    "driftType" : "SCHEMA_FIELD_REMOVED",
    "epochTimeMs" : 1796140924924,
    "expectationId" : "users-stub",
    "expectedValue" : "string",
    "field" : "$.role"
  }, {
    "actualValue" : "string",
    "confidence" : 0.9,
    "driftType" : "SCHEMA_FIELD_ADDED",
    "epochTimeMs" : 1796140924924,
    "expectationId" : "users-stub",
    "field" : "$.name"
  }, {
    "actualValue" : "application/json; charset=utf-8",
    "confidence" : 0.9,
    "driftType" : "HEADER_ADDED",
    "epochTimeMs" : 1796140924924,
    "expectationId" : "users-stub",
    "field" : "header.content-type"
  }, {
    "actualValue" : "2",
    "confidence" : 0.85,
    "driftType" : "HEADER_CHANGED",
    "epochTimeMs" : 1796140924924,
    "expectationId" : "users-stub",
    "expectedValue" : "1",
    "field" : "header.x-api-version"
  } ]
}
```

The real service's `content-type` header is reported as added because the stub's response, as written, names none.

### Filtering

Filter by expectation id:

```bash
curl "http://localhost:1080/mockserver/drift?expectationId=users-stub"
```

Limit the number of results (default 50, max 500):

```bash
curl "http://localhost:1080/mockserver/drift?limit=10"
```

The `limit` parameter applies only to unfiltered queries (most recent first). When you filter by `expectationId`,
**all** matching records are returned, oldest first, and `limit` is ignored.

### Using a client library

Each of MockServer's client libraries has a typed method that retrieves the drift report and returns the parsed
`{ count, drifts }` result (or the raw report JSON, matching how that client returns other control-plane results):

<!-- tabs -->

**Java**

```java
String driftReport = new MockServerClient("localhost", 1080).retrieveDrift();
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).retrieveDrift().then(
    function (report) { console.log(report.count + " drift(s)", report.drifts); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient

report = MockServerClient("localhost", 1080).retrieve_drift()
print(report["count"], report["drifts"])
```

**Ruby**

```ruby
require 'mockserver-client'

report = MockServer::Client.new('localhost', 1080).retrieve_drift
puts report['count']
```

**Go**

```go
client := mockserver.New("localhost", 1080)
report, err := client.RetrieveDrift()
```

**.NET**

```csharp
var client = new MockServerClient("localhost", 1080);
string driftReport = client.RetrieveDrift();
```

**Rust**

```rust
let client = ClientBuilder::new("localhost", 1080).build()?;
let drift_report = client.retrieve_drift()?;
```

**PHP**

```php
$client = new \MockServer\MockServerClient('localhost', 1080);
$driftReport = $client->retrieveDrift();
```

<!-- /tabs -->

## Clearing drift records

To clear all recorded drifts:

```bash
curl -X PUT "http://localhost:1080/mockserver/drift/clear"
```

### Using a client library

Each client library has a typed method that clears all recorded drift:

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080).clearDrift();
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).clearDrift();
```

**Python**

```python
from mockserver import MockServerClient

MockServerClient("localhost", 1080).clear_drift()
```

**Ruby**

```ruby
require 'mockserver-client'

MockServer::Client.new('localhost', 1080).clear_drift
```

**Go**

```go
client := mockserver.New("localhost", 1080)
err := client.ClearDrift()
```

**.NET**

```csharp
var client = new MockServerClient("localhost", 1080);
client.ClearDrift();
```

**Rust**

```rust
let client = ClientBuilder::new("localhost", 1080).build()?;
client.clear_drift()?;
```

**PHP**

```php
$client = new \MockServer\MockServerClient('localhost', 1080);
$client->clearDrift();
```

<!-- /tabs -->

Drift records are also cleared when the server is reset with `PUT /mockserver/reset`.

## Storage

Drift records are kept in memory, at most 1,000 of them; when the store is full, the oldest records are dropped to make
room for new ones.

## Semantic drift analysis (LLM-powered)

When you have a runtime LLM backend configured ([Configuration](configuration.md)), you can turn on semantic drift
analysis to classify each structural drift as **BREAKING**, **WARNING** or **INFORMATIONAL**.

Enable it with:

```text
-Dmockserver.driftSemanticAnalysisEnabled=true
```

(or `MOCKSERVER_DRIFT_SEMANTIC_ANALYSIS_ENABLED=true`). The server then sends the drift details, with the stub's and
the real response's bodies (secrets redacted, each cut to its first 200 characters), to the configured LLM. The LLM classifies each drift and
gives a one-sentence explanation, added to the drift records as `semanticSeverity` and `semanticExplanation`.

Semantic analysis is best-effort: if the LLM is unavailable or returns an error, the drift records are stored with
their structural data only.

### Example response with semantic fields

```json
{
  "count": 1,
  "drifts": [
    {
      "expectationId": "abc-123",
      "driftType": "SCHEMA_FIELD_REMOVED",
      "field": "$.role",
      "expectedValue": "string",
      "confidence": 0.95,
      "epochTimeMs": 1717145600000,
      "semanticSeverity": "BREAKING",
      "semanticExplanation": "Removing the role field will break clients that depend on it for authorization"
    }
  ]
}
```

## Performance drift detection

The server can track response times per expectation and record a drift when the p95 (95th percentile) response time
exceeds a threshold. This helps detect performance regressions in upstream services.

Enable it by setting a threshold in milliseconds:

```text
-Dmockserver.driftResponseTimeThresholdMs=500
```

(or `MOCKSERVER_DRIFT_RESPONSE_TIME_THRESHOLD_MS=500`). When the p95 response time of any expectation exceeds 500 ms, a
`PERFORMANCE` drift record is added, its `field` `p95_response_time_ms`. The percentile is taken over a sliding window
of the last 100 response times of each expectation.

`0` (the default) turns performance drift detection off.

## Baseline traffic comparison

The `GET /mockserver/drift` endpoint detects drift from live forwarded traffic at run time. For offline CI use —
comparing a committed snapshot of expectations against the current set without running a proxy — use the baseline
compare endpoint.

Send a `PUT` request to `/mockserver/baseline/compare` with a JSON body holding a `baseline` array of expectations. The
server compares the baseline with a `current` array (if supplied) or with its own active expectations (if `current` is
left out), and answers `200` with a structured drift report.

### Request body

```jsonc
{
  "baseline": [ <expectations> ],
  "current":  [ <expectations> ]
}
```

The `current` field is optional. When left out, the server uses its active expectations — useful for checking whether
newly recorded traffic matches a committed baseline.

### Response body

```json
{
  "hasDrift": false,
  "added":   [],
  "removed": [],
  "changed": []
}
```

| Field | Description |
| --- | --- |
| `hasDrift` | `true` if any interaction was added, removed, or changed; `false` when the sets are structurally identical |
| `added` | Interactions present in `current` but not in `baseline` (new traffic shapes) |
| `removed` | Interactions present in `baseline` but not in `current` (dropped endpoints) |
| `changed` | Interactions present in both whose request fields or response structure differ |

Each entry in `added` and `removed` holds only the `key` (the matching key, below). Each entry in `changed` also
carries `requestDiffs` and `responseDiffs` arrays of field-level differences, each with a `field`, a `diffType`
(`ADDED`, `REMOVED` or `CHANGED`), and `expectedValue`/`actualValue`.

For example, a baseline with `GET /api/users/` and `DELETE /api/users`, compared with a current set in which the
user's `id` became a string, the `DELETE` is gone and a `POST` is new:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/baseline/compare" -d '{
  "baseline" : [
    { "httpRequest" : { "method" : "GET", "path" : "/api/users/" },
      "httpResponse" : { "statusCode" : 200, "body" : { "type" : "JSON", "json" : { "id" : 1, "name" : "a" } } } },
    { "httpRequest" : { "method" : "DELETE", "path" : "/api/users" },
      "httpResponse" : { "statusCode" : 204 } }
  ],
  "current" : [
    { "httpRequest" : { "method" : "GET", "path" : "/api/users" },
      "httpResponse" : { "statusCode" : 200, "body" : { "type" : "JSON", "json" : { "id" : "1", "name" : "b" } } } },
    { "httpRequest" : { "method" : "POST", "path" : "/api/users" },
      "httpResponse" : { "statusCode" : 201 } }
  ]
}'
```

answers:

```json
{
  "added" : [ { "key" : "POST /api/users" } ],
  "changed" : [ {
    "key" : "GET /api/users",
    "responseDiffs" : [ {
      "actualValue" : "string",
      "diffType" : "CHANGED",
      "expectedValue" : "number",
      "field" : "response.body.id"
    } ]
  } ],
  "hasDrift" : true,
  "removed" : [ { "key" : "DELETE /api/users" } ]
}
```

The different `name` is not drift (below), and `GET /api/users/` and `GET /api/users` are one interaction.

### Matching key

Interactions are correlated across the two sets by a stable key of `METHOD normalized-path`: the method is upper-cased,
and a single trailing slash is stripped from the path (but `/` is kept). For example, `GET /api/users/` and
`GET /api/users` share the key `GET /api/users`.

### What counts as drift

The comparison is **value-insensitive for JSON response bodies**: only structural differences are reported. A
different value at the same field with the same JSON type is not drift. These are:

- a new or removed JSON field in the response body
- a JSON type change at any field (e.g. `string` became `number`, `object` became `array`)
- a response status code change
- a header added, removed, or whose value changed
- a request field change (method, path, headers, query parameters, body)

Non-JSON response bodies fall back to an exact string comparison.

### CI usage pattern

A typical CI workflow: commit a baseline expectations file beside your tests. In CI, start the server, run your test
suite (which sets up expectations by recording or explicitly), then call `PUT /mockserver/baseline/compare` with the
committed baseline as `baseline` and no `current` (so the server uses its active expectations). If `hasDrift` is
`true`, fail the build:

```bash nocheck
curl -s -X PUT "http://localhost:1080/mockserver/baseline/compare" \
  -H "Content-Type: application/json" \
  -d "{\"baseline\": $(cat baseline-expectations.json)}" \
  | python3 -c "import sys,json; r=json.load(sys.stdin); sys.exit(1 if r['hasDrift'] else 0)"
```

(Not run by the example check: it reads your committed `baseline-expectations.json` and runs Python.)

### Response codes

| Status | Meaning |
| --- | --- |
| `200` | Comparison completed. Check `hasDrift` in the body to see whether the traffic shapes match. |
| `400` | Empty body, invalid JSON, or no `baseline` field. |

A body without `baseline` is refused:

```bash status=400
curl -v -X PUT "http://localhost:1080/mockserver/baseline/compare" -d '{}'
```

## Not the same as LLM cassette drift

The drift detection on this page is for **HTTP mock stubs** — it compares forwarded upstream responses with your stub
expectations while the server proxies live traffic. It is **separate** from the LLM-specific `detect_llm_drift` MCP
tool, a different mechanism: that tool *replays a recorded LLM cassette (fixture) against the live LLM provider* and
reports structural drift (new or removed fields, type changes) in the provider's responses. It needs a configured
runtime LLM backend and is meant for an opt-in or scheduled CI lane rather than the per-commit build. If you are
validating recorded LLM or MCP traffic against a real provider, use `detect_llm_drift` (*MCP tools*); for everything
else, use the `/mockserver/drift` endpoint documented here.

The [API reference](api.md) lists every endpoint on this page.

---

*Derived from MockServer's documentation, [Mock Drift Detection](https://www.mock-server.com/mock_server/drift_detection.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
