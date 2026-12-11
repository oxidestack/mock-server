# Drift detection

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/drift-detection.md) · [中文](../i18n/zh/guide/drift-detection.md) · [Español](../i18n/es/guide/drift-detection.md)
<!-- languages:end -->

A mock is a copy of what a service answered when someone wrote it down. When the service changes, a field renamed, a
number turned into a string, and the mock does not, your tests go on passing against an answer the service no longer
gives. mock-server notices this **drift** whenever it forwards a request to the real service for which you also have
a mocked answer: it compares the two and records every difference. A second check compares two sets of expectations
offline, for a build to fail on.

The examples follow an orders service. A test suite mocks `GET /orders/7`; the same server also forwards that request
to the live service:

```mermaid
sequenceDiagram
    accTitle: How drift is detected
    accDescr: A request is forwarded to the live service; mock-server compares its answer with the mocked answer for the same request and records the differences.
    participant C as Client
    participant M as mock-server
    participant S as Live orders service
    C->>M: GET /orders/7
    M->>S: GET /orders/7 (forwarded)
    S-->>M: 200, {"id": "7", "carrier": "DHL"}
    M-->>C: 200, the live answer
    Note over M: compared with the mocked answer {"id": 7, "eta": ...}, in the background
    C->>M: GET /mockserver/drift
    M-->>C: $.id integer became string, $.eta removed, $.carrier added
```

## See where the live service differs from your mocks

Drift is detected with nothing to configure. The server needs two expectations for the same request: one that
forwards it to the live service and answers, and one that answers it with a response, which is the mock being checked.
The forward needs the higher priority, so that it is the one that answers.

Here the mock was written when an order's `id` was a number and it had an `eta`; a third expectation stands in for
the live service on this page, answering the forwarded request as the service does today:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "order-7-mock",
    "httpRequest": { "method": "GET", "path": "/orders/7" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"], "X-Api-Version": ["1"] },
      "body": { "type": "JSON", "json": { "id": 7, "status": "shipped", "eta": "2026-12-03" } }
    }
  },
  {
    "id": "orders-forward",
    "priority": 10,
    "httpRequest": { "method": "GET", "path": "/orders/7" },
    "httpOverrideForwardedRequest": { "requestOverride": { "path": "/live/orders/7" } }
  },
  {
    "id": "orders-live",
    "httpRequest": { "path": "/live/orders/7" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"], "X-Api-Version": ["2"] },
      "body": { "type": "JSON", "json": { "id": "7", "status": "shipped", "carrier": "DHL" } }
    }
  }
]'
```

Send the request. It is forwarded, and the answer the client gets is the live one:

```bash
curl -s http://localhost:1080/orders/7
```

The comparison runs in the background, after the answer has gone, so it never slows a request down. Then ask what
it found:

<!-- tabs -->

**Java**

```java
String drift = mockServer.retrieveDrift();
```

**JavaScript**

```javascript
const { count, drifts } = await mockServer.retrieveDrift();
```

**Python**

```python
report = mock_server.retrieve_drift()
print(report["count"], report["drifts"])
```

**REST API**

```bash
sleep 1
curl -s http://localhost:1080/mockserver/drift
```

<!-- /tabs -->

```json
{
  "count" : 4,
  "drifts" : [ {
    "actualValue" : "string",
    "confidence" : 0.95,
    "driftType" : "SCHEMA_TYPE_CHANGED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "integer",
    "field" : "$.id"
  }, {
    "confidence" : 0.95,
    "driftType" : "SCHEMA_FIELD_REMOVED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "string",
    "field" : "$.eta"
  }, {
    "actualValue" : "string",
    "confidence" : 0.9,
    "driftType" : "SCHEMA_FIELD_ADDED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "field" : "$.carrier"
  }, {
    "actualValue" : "2",
    "confidence" : 0.85,
    "driftType" : "HEADER_CHANGED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "1",
    "field" : "header.x-api-version"
  } ]
}
```

Each record names the mock (`expectationId`) and the field. The mock `order-7-mock` needs `id` as a string, no `eta`,
and probably a `carrier`. A request that several mocks match is compared with each of them.

### Read the records

Narrow the list to one mock with `expectationId`; it then returns all of that mock's records, oldest first. Without
it, the list holds the most recent records first, `limit` of them (default `50`, at most `500`):

```bash
curl -s "http://localhost:1080/mockserver/drift?expectationId=order-7-mock"
```

```bash
curl -s "http://localhost:1080/mockserver/drift?limit=10"
```

The server keeps at most 1,000 records, in memory; past that, the oldest go first.

### Clear the records

<!-- tabs -->

**Java**

```java
mockServer.clearDrift();
```

**JavaScript**

```javascript
await mockServer.clearDrift();
```

**Python**

```python
mock_server.clear_drift()
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/drift/clear
```

<!-- /tabs -->

A reset of the server (`PUT /mockserver/reset`) clears them too.

## What counts as drift

| `driftType` | The live answer, compared with the mock | `confidence` |
| --- | --- | --- |
| `STATUS` | has another status | 1.0 |
| `SCHEMA_FIELD_ADDED` | has a JSON field the mock lacks | 0.9 |
| `SCHEMA_FIELD_REMOVED` | lacks a JSON field the mock has | 0.95 |
| `SCHEMA_TYPE_CHANGED` | has a JSON field of another type | 0.95 |
| `HEADER_ADDED` | has a header the mock lacks | 0.9 |
| `HEADER_REMOVED` | lacks a header the mock has | 0.9 |
| `HEADER_CHANGED` | has another value for a header | 0.85 |
| `PERFORMANCE` | is slower than the threshold ([below](#flag-a-slower-service)) | 0.8 |

Bodies are compared by shape, not by data: for the three `SCHEMA_` types, `expectedValue` and `actualValue` are JSON
types (`string`, `integer`, `number`, `boolean`, `object`, `array`), so `{"id": 7}` against `{"id": 8}` is no drift,
and against `{"id": "7"}` is `SCHEMA_TYPE_CHANGED`. Headers that differ on every answer (`date`, `x-request-id`,
`content-length`, `transfer-encoding`, `connection`, `keep-alive`, `server`) are not compared. A mock that names no
`Content-Type` while the service sends one gets a `HEADER_ADDED` for `header.content-type`.

## Get an alert when drift appears

Instead of asking, have the server send each drift to a URL as it is found: a CI job, a chat bot, an alerting
pipeline. Set these when the server starts:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.driftAlertWebhookEnabled=true \
  -Dmockserver.driftAlertWebhookUrl=https://hooks.example.com/mock-drift \
  -Dmockserver.driftAlertSeverityThreshold=WARNING
```

Each drift at or above the threshold is sent as a `POST` with a JSON body:

```json
{
  "event" : "mockserver.drift.alert",
  "epochTimeMs" : 1796178540336,
  "severity" : "BREAKING",
  "drift" : {
    "actualValue" : "string",
    "confidence" : 0.95,
    "driftType" : "SCHEMA_TYPE_CHANGED",
    "epochTimeMs" : 1796178540335,
    "expectationId" : "order-7-mock",
    "expectedValue" : "integer",
    "field" : "$.id"
  }
}
```

The severities, from most to least severe, are `BREAKING`, `WARNING` and `INFORMATIONAL`; the default threshold,
`BREAKING`, sends the fewest. Without [semantic analysis](#have-an-llm-judge-each-drift), the severity follows the
type: a status change and a removed or retyped field are `BREAKING`, a removed or changed header and a slower service
`WARNING`, an added field or header `INFORMATIONAL`. The same drift (same mock, type and field) is sent at most once per `driftAlertCooldownMillis`
(default 60 seconds), so a drift that recurs on every request does not flood the endpoint. Sending is best effort: an
endpoint that fails or hangs affects neither detection nor any response.

## Have an LLM judge each drift

With a runtime LLM backend configured ([LLM response mocking](llm-response-mocking.md)), set
`driftSemanticAnalysisEnabled=true` and each drift record gains a `semanticSeverity` (`BREAKING`, `WARNING` or
`INFORMATIONAL`) and a one-sentence `semanticExplanation`, in the LLM's words, for example:

```json
{
  "driftType" : "SCHEMA_FIELD_REMOVED",
  "field" : "$.eta",
  "expectedValue" : "string",
  "semanticSeverity" : "BREAKING",
  "semanticExplanation" : "Clients that show a delivery date read eta, which the service no longer returns."
}
```

The server sends the LLM the drift and both bodies, with secrets redacted and each body cut to its first 200
characters. When the LLM is unavailable or fails, the record is stored without the two fields. Alerts then use the
LLM's severity.

## Flag a slower service

Set `driftResponseTimeThresholdMs` to a number of milliseconds, and the server keeps the last 100 response times of
each expectation and records a `PERFORMANCE` drift, with the field `p95_response_time_ms`, when their 95th percentile
exceeds it. `0`, the default, turns this off.

## Fail a build when expectations change

The checks above need live traffic. `PUT /mockserver/baseline/compare` compares two sets of expectations instead: a
`baseline` you committed, and a `current` set, or, without one, the server's active expectations. It answers `200` with
what was added, removed and changed:

```bash
curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d '{
  "baseline": [
    { "httpRequest": { "method": "GET", "path": "/orders/7/" },
      "httpResponse": { "statusCode": 200, "body": { "type": "JSON", "json": { "id": 7, "status": "shipped" } } } },
    { "httpRequest": { "method": "DELETE", "path": "/orders/7" },
      "httpResponse": { "statusCode": 204 } }
  ],
  "current": [
    { "httpRequest": { "method": "GET", "path": "/orders/7" },
      "httpResponse": { "statusCode": 200, "body": { "type": "JSON", "json": { "id": "7", "status": "pending" } } } },
    { "httpRequest": { "method": "POST", "path": "/orders" },
      "httpResponse": { "statusCode": 201 } }
  ]
}'
```

```json
{
  "added" : [ { "key" : "POST /orders" } ],
  "changed" : [ {
    "key" : "GET /orders/7",
    "responseDiffs" : [ {
      "actualValue" : "string",
      "diffType" : "CHANGED",
      "expectedValue" : "number",
      "field" : "response.body.id"
    } ]
  } ],
  "hasDrift" : true,
  "removed" : [ { "key" : "DELETE /orders/7" } ]
}
```

- **Pairing.** Expectations are paired by method and path: the method in capitals, one trailing slash dropped (`/`
  itself stays), so `GET /orders/7/` and `GET /orders/7` are one.
- **What differs.** A JSON field added or removed, or of another type; another status; a header added, removed or
  changed; any change in the request (method, path, headers, query parameters, body). Another value of the same JSON
  type is not drift, which is why `status` going from `shipped` to `pending` is not listed. A body that is not JSON is
  compared as text.
- **The answer.** `hasDrift` is `true` when anything differs. `added` and `removed` hold the `key` of each expectation;
  `changed` adds `requestDiffs` and `responseDiffs`, each difference with a `field`, a `diffType` (`ADDED`, `REMOVED`,
  `CHANGED`) and `expectedValue` and `actualValue`.
- **Errors.** A body that is empty, not JSON, or has no `baseline` array is refused with `400`:

  ```bash status=400
  curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d '{}'
  ```

In a pipeline, commit the expectations file beside the tests, run the suite against the server, then compare the
committed file with what the server holds and fail on drift:

```sh nocheck
jq '{ baseline: . }' baseline-expectations.json |
  curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d @- |
  jq -e '.hasDrift == false'
```

`jq -e` exits non-zero when the comparison found drift. The example check does not run this block, as it reads a file
of yours.

## Drift of a recorded LLM conversation

This page is about HTTP mocks. A recorded LLM conversation (a cassette) is checked against the live provider by the
MCP tool `detect_llm_drift` instead, which needs a runtime LLM backend and suits a scheduled pipeline rather than every
commit ([MCP tools](mcp-tools.md)).

## Reference

| Property | Default | Meaning |
| --- | --- | --- |
| `driftDetectionEnabled` | `true` | Compare forwarded answers with matching mocks. `false` skips the comparison and its small cost per request. |
| `driftSampleRate` | `1.0` | The share of forwarded answers compared, `0.0` to `1.0`. When answers arrive faster than they can be compared, the excess is skipped, counted by the metric `mock_server_dropped_drift_analyses`. |
| `driftResponseTimeThresholdMs` | `0` | The p95 response time above which a `PERFORMANCE` drift is recorded; `0` is off. |
| `driftSemanticAnalysisEnabled` | `false` | Have the LLM backend judge each drift. |
| `driftAlertWebhookEnabled` | `false` | Send each drift to `driftAlertWebhookUrl`. |
| `driftAlertWebhookUrl` | blank | Where alerts go; blank sends none. |
| `driftAlertSeverityThreshold` | `BREAKING` | The least severe drift that is sent. |
| `driftAlertCooldownMillis` | `60000` | How long the same drift waits before it is sent again. |

Each is set as an environment variable (`MOCKSERVER_DRIFT_SAMPLE_RATE` and so on), a `-Dmockserver.<name>=` option or a
line of the properties file ([Configuration](configuration.md)).

| Endpoint | Does |
| --- | --- |
| `GET /mockserver/drift` | lists drift records; `?expectationId=`, `?limit=` |
| `PUT /mockserver/drift/clear` | clears them, answering `{"status":"cleared"}` |
| `PUT /mockserver/baseline/compare` | compares two sets of expectations |

## Where to go next

| To | Read |
| --- | --- |
| check a service against its OpenAPI specification | [Contract testing](contract-testing.md) |
| record the live service and turn its answers into mocks | [Record and replay](record-and-replay.md) |
| export and verify Pact contracts | [Pact](pact.md) |
