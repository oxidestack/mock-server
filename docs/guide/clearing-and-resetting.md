# Clearing and resetting

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/clearing-and-resetting.md) · [中文](../i18n/zh/guide/clearing-and-resetting.md) · [Español](../i18n/es/guide/clearing-and-resetting.md)
<!-- languages:end -->

Expectations and recorded requests stay on the server until you remove them. Between tests you usually want a clean
server, which is a **reset**. Sometimes you want less: drop one test's expectations and keep the shared ones, forget
the requests sent during the setup so that they do not count in a verification, or tidy up a long-running server
without disturbing anyone. That is a **clear**, narrowed by what it removes and by which expectations or requests it
applies to.

```mermaid
flowchart TD
    accTitle: Choosing between a reset and a clear
    accDescr: A reset empties the whole server; a clear removes expectations, recorded requests or both, all of them or only those a filter selects.
    S[What should go?] --> R{Everything, for the next test?}
    R -->|yes| RESET[PUT /mockserver/reset]
    R -->|no| T{Expectations, recorded requests, or both?}
    T -->|expectations| E["clear?type=expectations"]
    T -->|recorded requests| L["clear?type=log"]
    T -->|both| A["clear?type=all"]
    E --> F[narrowed by a request matcher, an id, a namespace, metadata or never used]
    L --> F
    A --> F
```

The examples on this page work on a catalogue's test suite that mocks two services: the inventory service, whose
expectations a team called `team-catalogue` owns, and the price service. Set them up:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "stock-42",
    "httpRequest": { "method": "GET", "path": "/inventory/42" },
    "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
    "metadata": { "owner": "team-catalogue", "tags": ["smoke"] }
  },
  {
    "id": "stock-7",
    "httpRequest": { "method": "GET", "path": "/inventory/7" },
    "httpResponse": { "body": "{\"sku\": \"7\", \"inStock\": 0}" },
    "metadata": { "owner": "team-catalogue" }
  },
  {
    "id": "price-42",
    "httpRequest": { "method": "GET", "path": "/prices/42" },
    "httpResponse": { "body": "{\"sku\": \"42\", \"price\": \"9.90\"}" }
  }
]'
```

and send a request to each, as the code under test would:

```bash
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/7
curl -s http://localhost:1080/prices/42
```

## Reset between tests

A reset empties the server: every expectation, every recorded request and log entry, and everything else a test can
set up (the full list is under [What a reset removes](#what-a-reset-removes)). Do it before each test, so that what one
test set up or sent cannot change another's result.

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.reset();
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.reset();
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.reset()
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '[{"id": "stock-42", "httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}, "metadata": {"owner": "team-catalogue", "tags": ["smoke"]}}, {"id": "stock-7", "httpRequest": {"method": "GET", "path": "/inventory/7"}, "httpResponse": {"body": "{\"sku\": \"7\", \"inStock\": 0}"}, "metadata": {"owner": "team-catalogue"}}, {"id": "price-42", "httpRequest": {"method": "GET", "path": "/prices/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"price\": \"9.90\"}"}}]'
curl -s http://localhost:1080/inventory/42
curl -s http://localhost:1080/inventory/7
curl -s http://localhost:1080/prices/42
-->

A reset answers `200` and takes no body; a body is ignored. On a server several suites share at once, do not reset:
clear your own expectations instead ([Running tests in parallel](running-tests-in-parallel.md)). The examples below
start again from the catalogue's expectations and requests above.

## Forget the requests, keep the expectations

`type=log` clears what the server recorded and leaves the expectations in place. A test that warms up the code under
test first can forget the warm-up's requests, so that only the requests of the test proper count in its
verifications:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.model.ClearType;

mockServer.clear(request(), ClearType.LOG);
```

**JavaScript**

```javascript
await mockServer.clear({}, 'LOG');
```

**Python**

```python
mock_server.clear(None, "log")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=log"
```

<!-- /tabs -->

The items stay answerable, but nothing has been recorded any more:

```bash status=200,202
curl -s -i http://localhost:1080/inventory/42
curl -s -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

The verification sees exactly the one request sent after the clear. Cleared entries disappear from every retrieval,
verification and dashboard view at once. While `logLevel` is `INFO` or more detailed, they still keep their place in
the log, counted against `maxLogEntries` and `maxEventLogSizeInBytes`, until newer entries push them out as the oldest;
at `WARN` and above they are removed at once. A [reset](#reset-between-tests) removes everything at once, so resetting
is how a long-running server gives back the memory its recorded requests hold.

## Remove some expectations

Give a request matcher, and the clear applies to what matches it. With `type=expectations`, it removes the
expectations whose request matcher matches the one you give, and keeps the recorded requests. Item 7 is no longer
needed:

<!-- tabs -->

**Java**

```java
mockServer.clear(
    request().withPath("/inventory/7"),
    ClearType.EXPECTATIONS
);
```

**JavaScript**

```javascript
await mockServer.clear({ path: '/inventory/7' }, 'EXPECTATIONS');
```

**Python**

```python
from mockserver import HttpRequest

mock_server.clear(HttpRequest(path="/inventory/7"), "expectations")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{ "path": "/inventory/7" }'
```

<!-- /tabs -->

```bash status=404
curl -s -i http://localhost:1080/inventory/7
```

A matcher with `type=log` clears only the recorded requests it matches; with `type=all`, or no `type`, both. An empty
matcher (`{}`, or `request()` in Java) narrows nothing: it clears everything of that type, DNS, binary and negated
expectations included.

The matcher can also be an OpenAPI operation (`specUrlOrPayload` and `operationId`), which clears the expectations and
recorded requests of that operation; the clients take only HTTP request matchers here, so send it with the REST API.

## Remove one expectation by its id

An id selects one expectation, and its recorded requests too unless `type` says otherwise. The price service's mock
goes, with the request sent to it:

<!-- tabs -->

**Java**

```java
mockServer.clear("price-42");
```

**JavaScript**

```javascript
await mockServer.clearById('price-42', 'ALL');
```

**Python**

```python
mock_server.clear_by_id("price-42")
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "id": "price-42" }'
```

<!-- /tabs -->

An id no expectation has answers `400` with `No expectation found with id …`:

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "id": "price-43" }'
```

## Clearing by namespace (multi-tenancy)

An expectation can carry a **namespace**, so that it answers only the requests of one test or one team that shares the
server ([Running tests in parallel](running-tests-in-parallel.md)). `namespace=` on a clear removes that namespace's
expectations and nothing else:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"namespace": "team-checkout", "httpRequest": {"path": "/cart/17"}, "httpResponse": {"body": "{}"}}'
-->

<!-- tabs -->

**Java**

```java
mockServer.clearByNamespace("team-checkout");
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?namespace=team-checkout"
```

<!-- /tabs -->

Recorded requests have no namespace, so they stay, even with `type=all`. The namespace can also come as the
`X-MockServer-Namespace` header of the clear request (the header [`matchNamespaceHeader`](configuration.md) names);
the query parameter wins when both are there. The JavaScript and Python clients have no call for it: send the request
above. An empty `namespace=` answers `400` and clears nothing.

## Clearing by metadata or unused expectations

Two more filters select expectations by what you know about them rather than by the requests they match. They remove
expectations only and leave the recorded requests, even with `type=all`; with `type=log` they answer `400`.

### Clear by metadata

Metadata is the JSON object an expectation may carry ([Creating expectations](creating-expectations.md#label-expectations-metadata)). This clears
every expectation `team-catalogue` owns:

<!-- tabs -->

**Java**

```java
mockServer.clearByMetadata("owner", "team-catalogue");
```

**JavaScript**

```javascript
await mockServer.clearByMetadata('owner', 'team-catalogue');
```

**Python**

```python
mock_server.clear_by_metadata("owner", "team-catalogue")
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations&metadataKey=owner&metadataValue=team-catalogue"
```

<!-- /tabs -->

A JSONPath on the metadata selects by anything in it, such as a tag. Let `curl -G --data-urlencode` encode it:

```bash
curl -i -X PUT -G http://localhost:1080/mockserver/clear \
  --data-urlencode "type=expectations" \
  --data-urlencode "metadataJsonPath=\$.tags[?(@ == 'smoke')]"
```

### Clear the expectations never used

`unmatched=true` selects the expectations that have not matched a request since they were created or last changed:
the mocks a suite sets up and no longer needs. `clearUnmatchedExpectations()` in Java and JavaScript,
`clear_unmatched_expectations()` in Python:

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=expectations&unmatched=true"
```

### The filters

| Parameter | Selects the expectations whose |
| --- | --- |
| `metadataKey` | metadata has this key, with any value (`clearByMetadataKey` in the clients) |
| `metadataValue` | value under `metadataKey` equals this one, as text or as JSON: `42` matches the number 42 and the text `"42"`, `%22team-a%22` the text `team-a` |
| `metadataJsonPath` | metadata yields a result for this JSONPath |
| `unmatched` | `true`: never matched a request |

- **Combined**, with each other, with `namespace`, or with a request matcher or id in the body, an expectation goes
  only when it matches all of them.
- **Encode the values.** `%` is `%25`, `+` is `%2B` (a plain `+` is a space), `&` is `%26`, `#` is `%23` (an HTTP
  client drops everything from a plain `#`); `curl -G --data-urlencode` does it for you.
- **Guards.** An empty value (`metadataKey=` from an unset script variable), `unmatched=false` alone, a parameter given
  twice, one whose name starts with `metadata` or `unmatched` but is none of these (`metadata_key`), and a query string
  that cannot be decoded (`metadataValue=100%`) answer `400`, and nothing is cleared. The names are not case-sensitive.

> [!WARNING]
> Any other unknown parameter is ignored. A misspelt filter, `metaKey=owner`, leaves the clear unfiltered, and it
> removes every expectation of its type.

Values are taken as they are: a value starting with `!` or `?` is not a negated or optional matcher.

## What a reset removes

A reset, `PUT /mockserver/reset`, removes:

- every expectation, the scenario states and timers of [stateful scenarios](stateful-scenarios.md), and the remembered
  matchers that let you [verify by the id](verification.md#check-by-expectation-id) of a removed expectation;
- every recorded request, response and log entry;
- the [CRUD resources](crud-data-store.md) and the [file store](file-storage.md);
- what the control plane set up for other protocols and tools: the mocked identity providers ([OIDC](oidc-provider.md),
  [SAML](saml.md), [SCIM](scim.md)), [WebAssembly rules](wasm-rules.md), [chaos](chaos-testing.md) experiments and
  [load injection](load-injection.md) runs, [breakpoints](interactive-breakpoints.md), [drift](drift-detection.md)
  reports, rate limit counters and metrics.

It leaves the configuration and the [clock](clock-control.md): a frozen clock stays frozen. With
[persisted expectations](persisting-expectations.md) on, the file is rewritten without them.

A clear never touches anything but expectations and recorded requests.

## Reference

### `PUT /mockserver/clear`

| Part | Meaning |
| --- | --- |
| `type` query parameter | `all` (the default), `expectations` or `log`, in any case; anything else answers `400` |
| body | a request matcher (HTTP, OpenAPI, DNS or binary), or `{ "id": … }`; none to select everything |
| `namespace` query parameter or header | only that namespace's expectations |
| `metadataKey`, `metadataValue`, `metadataJsonPath`, `unmatched` | only the expectations selected as above |

The answer is `200` with no body, or `400` with the reason as text.

| | Expectations | Recorded requests and log |
| --- | --- | --- |
| `clear?type=expectations` | removed | kept |
| `clear?type=log` | kept | removed |
| `clear?type=all`, or no `type` | removed | removed |
| a namespace, metadata or `unmatched` filter | removed | kept |
| `reset` | removed | removed, with everything in [What a reset removes](#what-a-reset-removes) |

### The calls in each client

| To | Java | JavaScript | Python |
| --- | --- | --- | --- |
| reset | `reset()` | `reset()` | `reset()` |
| clear by matcher | `clear(request)`, `clear(request, ClearType)` | `clear(matcher, type)` | `clear(request, clear_type)` |
| clear by id | `clear(id)`, `clear(id, ClearType)` | `clearById(id, type)` | `clear_by_id(id)` |
| clear a namespace | `clearByNamespace(namespace)` | REST API | REST API |
| clear by metadata | `clearByMetadata(key, value)`, `clearByMetadataKey(key)`, `clear(request, ExpectationFilter)` | `clearByMetadata`, `clearByMetadataKey`, `clearWithFilter` | `clear_by_metadata`, `clear_by_metadata_key`, `clear(…, expectation_filter=…)` |
| clear the unused | `clearUnmatchedExpectations()` | `clearUnmatchedExpectations()` | `clear_unmatched_expectations()` |
