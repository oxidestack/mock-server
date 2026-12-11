# Importing expectations

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/importing-expectations.md) · [中文](../i18n/zh/guide/importing-expectations.md) · [Español](../i18n/es/guide/importing-expectations.md)
<!-- languages:end -->

You may already have the responses your tests need, in another shape: traffic a browser recorded as a HAR file, a
Postman collection with saved examples, a Pact contract, or the stubs of another mock server (WireMock, Mountebank,
Mockoon). `PUT /mockserver/import` turns any of them into expectations in one request, so you can start from what you
have and adjust the result, instead of writing every expectation by hand.

```mermaid
flowchart TD
    accTitle: How an import becomes expectations
    F[A HAR, Postman, Pact, WireMock, Mountebank or Mockoon document] --> I[PUT /mockserver/import]
    I --> D{Which format?}
    D -->|named by ?format=, or recognised from its shape| C[Convert each entry to an expectation]
    C --> R[Mask secrets]
    R --> E[201 Created, with the expectations it stored]
```

The examples import the inventory service of [Getting started](getting-started.md) from each format. Each one writes
the file it imports, so you can paste it as it is.

## Import traffic recorded as HAR

A browser's developer tools save the requests a page made as a HAR file (**Save all as HAR** in the network panel), and
so do many proxies. Each entry becomes one expectation that answers the recorded request with the recorded response:

```bash status=201
cat > inventory.har <<'EOF'
{
  "log": {
    "version": "1.2",
    "creator": { "name": "browser", "version": "1" },
    "entries": [
      {
        "request": {
          "method": "GET",
          "url": "https://shop.example.com/inventory/42?warehouse=north",
          "headers": [
            { "name": "Accept", "value": "application/json" },
            { "name": "X-Tenant", "value": "acme" }
          ],
          "queryString": [ { "name": "warehouse", "value": "north" } ]
        },
        "response": {
          "status": 200,
          "headers": [ { "name": "Content-Type", "value": "application/json" } ],
          "content": { "mimeType": "application/json", "text": "{\"sku\": \"42\", \"inStock\": 3}" }
        }
      }
    ]
  }
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/import --data-binary @inventory.har
```

The server answers `201 Created` with what it stored: a matcher for the method, path, query parameters and the
headers that identify the request (here `X-Tenant`, but not `Accept`), and the recorded response, its JSON body
written compactly:

```text
[ {
  "httpRequest" : {
    "method" : "GET",
    "path" : "/inventory/42",
    "queryStringParameters" : {
      "warehouse" : [ "north" ]
    },
    "headers" : {
      "X-Tenant" : [ "acme" ]
    }
  },
  "httpResponse" : {
    "statusCode" : 200,
    "headers" : {
      "Content-Type" : [ "application/json" ]
    },
    "body" : "{\"sku\":\"42\",\"inStock\":3}"
  },
  "id" : "har-f78611f95312",
  ...
} ]
```

The clients import a HAR in one call:

<!-- tabs -->

**Java**

```java
import java.nio.file.Files;
import java.nio.file.Path;

mockServer.importHar(Files.readString(Path.of("inventory.har")));
```

**JavaScript**

```javascript
const fs = require('fs');

await mockServer.importHar(fs.readFileSync('inventory.har', 'utf8'));
```

**Python**

```python
from pathlib import Path

mock_server.import_har(Path("inventory.har").read_text())
```

**REST API**

```bash
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/import?format=har" --data-binary @inventory.har
```

<!-- /tabs -->

What a HAR import keeps:

- **Request headers** that identify the request. Those that vary between calls or describe the connection are left
  out of the matcher: `Host`, `Date`, `User-Agent`, `Accept`, `Accept-Encoding`, `Cookie`, `Authorization`,
  `Connection`, `Content-Length`, `Referer`, `Origin`, trace headers, hop-by-hop headers and `Proxy-*` headers, among
  others.
- **Response headers**, except `Date`, `Transfer-Encoding`, `Content-Length`, `Connection`, `Set-Cookie`, `Server`,
  `Vary` and trace headers, among others.
- **The request body** (`postData.text`) in the matcher when it is under 4 KB; a larger one is left out, so the
  expectation matches whatever body comes.
- **A base64 response body** (`"encoding": "base64"`), decoded.

### Merge repeated requests

Recorded traffic often calls one endpoint many times. With `consolidate=true`, requests of the same shape become one
expectation: `parameterize=true` turns segments that vary, such as `/inventory/1`, `/inventory/2`, into a path
parameter (`/inventory/{id}`), and different responses to one request become a sequence
([Stateful scenarios](stateful-scenarios.md#answer-each-call-with-the-next-response)). This is the consolidation
[Record and replay](record-and-replay.md) uses.

```bash status=201
curl -i -X PUT "http://localhost:1080/mockserver/import?format=har&consolidate=true&parameterize=true" --data-binary @inventory.har
```

## Import a Postman collection

A Postman collection (v2.0 or v2.1) becomes one expectation per **saved example**: a request without one has no
response to give, and is skipped. Folders are walked, and the URL may be a string or Postman's object form.

```bash status=201,200
cat > inventory.postman_collection.json <<'EOF'
{
  "info": {
    "name": "Inventory",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "Stock",
      "item": [
        {
          "name": "Get item",
          "request": { "method": "GET", "url": "https://shop.example.com/inventory/7" },
          "response": [
            {
              "name": "out of stock",
              "code": 200,
              "header": [ { "key": "Content-Type", "value": "application/json" } ],
              "body": "{\"sku\": \"7\", \"inStock\": 0}"
            }
          ]
        }
      ]
    }
  ]
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/import --data-binary @inventory.postman_collection.json
curl -i http://localhost:1080/inventory/7
```

The clients' call is `importPostmanCollection(json)` in Java and JavaScript, `import_postman_collection(json)` in
Python.

## Stand in for a provider with its Pact contract

A Pact v3 contract lists the interactions a consumer expects of a provider. Importing it makes the server that
provider: each interaction becomes an expectation, whose id is the interaction's `description` (`pact-<index>` when it
has none). A JSON request body is matched as JSON, regardless of key order and spacing.

```bash status=201,404,200,200
cat > shop-inventory.json <<'EOF'
{
  "consumer": { "name": "shop" },
  "provider": { "name": "inventory" },
  "interactions": [
    {
      "description": "item 42 when sold out",
      "providerStates": [ { "name": "item 42 is sold out" } ],
      "request": { "method": "GET", "path": "/inventory/42", "query": { "warehouse": ["north"] } },
      "matchingRules": {
        "request": { "query": { "warehouse": { "matchers": [ { "match": "regex", "regex": "north|south" } ] } } }
      },
      "response": { "status": 200, "body": { "sku": "42", "inStock": 0 } }
    }
  ],
  "metadata": { "pactSpecification": { "version": "3.0.0" } }
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/pact/import --data-binary @shop-inventory.json
curl -i "http://localhost:1080/inventory/42?warehouse=south"
curl -i -X PUT http://localhost:1080/mockserver/scenario/pact-provider-state -d '{ "state": "item 42 is sold out" }'
curl -i "http://localhost:1080/inventory/42?warehouse=south"
```

- **Provider states.** An interaction with a provider state answers only while the scenario `pact-provider-state` is
  in that state, so a test sets the state the way a provider's state handler would. Above, the request gets `404`
  until the state is set, then the sold-out answer
  ([Stateful scenarios](stateful-scenarios.md#move-a-scenario-from-your-test)).
- **Matching rules** under the interaction's `matchingRules.request` (`path`, `query`, `header`) widen a value:

| Rule | The value matches |
| --- | --- |
| `regex` | the rule's regular expression |
| `include` | any value that contains the rule's value |
| `type`, `number`, `integer`, `decimal`, `boolean` | any value that is not empty |
| any other, or none | the example in the contract, exactly |

`PUT /mockserver/pact/import` takes only Pact; `PUT /mockserver/import?format=pact` does the same. The clients' call
is `pactImport(json)` in Java and JavaScript, `pact_import(json)` in Python. The reverse, a contract made from
expectations, is on [Pact](pact.md).

## Move a suite from WireMock, Mountebank or Mockoon

Send another mock server's stubs, and the server converts them. These three formats have features with no exact
counterpart here, so the answer is an object with the `expectations` it stored and a `warnings` list: every construct
it could not convert one-to-one is named there, rather than dropped without a word.

```bash status=201
cat > wiremock-mappings.json <<'EOF'
{
  "mappings": [
    {
      "request": { "method": "GET", "urlPath": "/inventory/42" },
      "response": { "status": 200, "jsonBody": { "sku": "42", "inStock": 3 } }
    },
    {
      "request": { "method": "GET", "urlPathTemplate": "/inventory/{sku}" },
      "response": { "status": 200, "body": "item {{request.path.sku}} at {{now}}", "transformers": ["response-template"] }
    }
  ]
}
EOF
curl -s -X PUT http://localhost:1080/mockserver/import --data-binary @wiremock-mappings.json | jq '.warnings'
```

```text
[
  {
    "construct": "response.transformers.response-template",
    "detail": "the template uses [{{now}}], which has no MockServer Mustache equivalent; the response is served verbatim",
    "item": "stub[1]"
  }
]
```

Each warning names the stub (`item`), the feature (`construct`) and what happened (`detail`). Read them after a move,
and add by hand what is missing.

### WireMock

The import takes one stub, a `{"mappings": [...]}` export (`GET /__admin/mappings`, or a `mappings/` directory's
content) or a bare array.

| WireMock | Becomes |
| --- | --- |
| `method`, `url`, `urlPath`, `urlPathPattern`, `urlPattern` | method; path and query parameters; exact path; regex path |
| `urlPathTemplate`, with `pathParameters` | a `/inventory/{sku}` path parameter; one without a `pathParameters` entry matches any single segment |
| `queryParameters`, `headers` with `equalTo`, `matches`, `contains`, `doesNotMatch` | query parameter and header matchers |
| `bodyPatterns`: `equalToJson`, `matchesJsonPath`, `equalTo`, `contains`, `matches`, `binaryEqualTo` | JSON, JsonPath, exact, substring, regex and binary body matchers |
| `bodyPatterns`: `equalToXml`; `matchesXPath` with `xPathNamespaces` and an `equalTo` or `contains` | an XML matcher that ignores whitespace, comments and element order; an XPath matcher |
| `status`, `headers`, `body`, `base64Body`, `jsonBody` | the response |
| `bodyFileName` | a file body from the `filesDirectory` given on the import |
| `fixedDelayMilliseconds`, `delayDistribution` (`fixed`, `uniform`, `lognormal`) | a delay, or a delay distribution; a log-normal one keeps its median and 99th percentile |
| `chunkedDribbleDelay` | a chunked response with a pause between chunks |
| `transformers: ["response-template"]` | a Mustache template, when it uses only simple references (below) |
| `fault`: `EMPTY_RESPONSE`; `MALFORMED_RESPONSE_CHUNK`, `RANDOM_DATA_THEN_CLOSE`; `CONNECTION_RESET_BY_PEER` | the connection closed without an answer; the same bytes, then closed (closed only, over HTTP/2); a TCP reset ([Creating expectations](error-actions.md#reset-the-connection)) |
| `proxyBaseUrl` | a forward to that host |
| `postServeActions`, `serveEventListeners` webhooks | [after-actions](before-and-after-actions.md), with their delay |
| `scenarioName`, `requiredScenarioState`, `newScenarioState` | a [scenario](stateful-scenarios.md), starting in `Started` |
| `priority` | `priority`, reversed: WireMock's `1` is the highest |

- **Templates.** A `response-template` stub becomes a Mustache template when every `{{...}}` in its body and headers
  is one of `request.method`, `request.path`, `request.body`, `request.query.<name>`, `request.headers.<name>` (with
  `.[n]` for a later value), `request.cookies.<name>`, `request.path.<name>` for a `urlPathTemplate` stub, or
  `request.pathSegments.[n]` for an exact path. Helpers such as `{{now}}`, `{{jsonPath ...}}` or `{{#if}}`, and
  triple braces, are not converted: the body is served as written, with a warning listing what to rewrite. A request
  value ending in a backslash breaks the rendered response, and the import warns of it for every template that
  renders request values. Without the transformer, `{{...}}` is served as written, as WireMock serves it.
- **Webhooks.** `{{originalRequest.method}}`, `{{originalRequest.headers.<name>}}`, `{{originalRequest.query.<name>}}`
  and `{{jsonPath originalRequest.body '$.a.b'}}` are converted; any other reference is sent as written, with a
  warning.
- **Body files.** Pass WireMock's `__files` directory, as it is on the machine running the server:
  `PUT /mockserver/import?format=wiremock&filesDirectory=/wiremock/__files`. A missing file, or a name or link that
  leads outside the directory, gives a warning; without `filesDirectory`, each `bodyFileName` gives one and the stub
  has no body. The import can serve any file the server can read in that directory, so protect the control plane
  ([Control plane authentication](control-plane-auth.md)) where untrusted callers reach it. To answer unmatched `GET`
  and `HEAD` requests from `__files` as WireMock does, start the server with `staticFilesDirectory` set to it
  ([Configuration](configuration.md)).
- **Warned, not converted:** cookie and `basicAuthCredentials` matchers, `multipartPatterns`, the result matcher of a
  `matchesJsonPath` object, `equalToXml` placeholders, the log-normal `maxValue` cap, custom transformers and
  `transformerParameters`, serve-event listeners other than webhooks, stub `metadata`, and `persistent` (use
  `persistExpectations`). A custom transformer or request filter can become an [extension](extensions.md), which
  applies to every request rather than to chosen stubs.

### Mountebank

The import takes one imposter, an `{"imposters": [...]}` configuration or a bare array; only `http` and `https`
imposters are imported, others are skipped with a warning.

- **Predicates** `equals`, `deepEquals`, `contains`, `matches`, `exists`, `startsWith` and `endsWith` on `method`,
  `path`, `query`, `headers` and `body` become one request matcher. They match case-sensitively here, and the import
  warns of it.
- **Responses:** `is` becomes a response, `proxy` a forward, `fault` a broken connection (`CONNECTION_RESET_BY_PEER`
  a TCP reset, others a close). `_behaviors.wait` becomes a delay, `_behaviors.repeat` a repeat count, and several `is`
  responses one expectation that answers with each in turn.
- **Warned, not converted:** `and`, `or` and `not` predicates, `inject`, and the behaviours `decorate`, `copy`,
  `lookup` and `shellTransform`.

### Mockoon

The import takes an environment export, with its top-level `routes`.

- A route's `method` and `endpoint` become the matcher; a `:param` segment matches any single segment.
- A response's `statusCode`, `headers`, `body` and `latency` become the response. Its `rules` (on the query, a header
  or the body) become matchers, with priorities that keep the route's order, so the `default` response catches the
  rest. `SEQUENTIAL` and `RANDOM` modes become a list of responses in that mode.
- **Warned, not converted:** `crud` routes, rules on cookies or the path, the `null` and `empty_array` operators,
  rules combined with `OR` (the first is kept), file bodies, data buckets, and `{{...}}` templating (served as
  written).

Insomnia is not a format the import reads: export from Insomnia as HAR, and import that.

## Reload recorded traffic

With `persistRecordedRequestsToDisk` on, the server appends every exchange it records to an NDJSON archive
([Initializing expectations](initializing-expectations.md#keep-expectations-across-restarts)). `format=recording`
loads such an archive back: the exchanges become recorded requests again, which you can retrieve and verify, rather
than expectations. Send the archive in the body:

```bash status=201,200
printf '%s\n' '{"httpRequest":{"method":"GET","path":"/inventory/42"},"httpResponse":{"statusCode":200,"body":"{\"sku\": \"42\", \"inStock\": 3}"}}' > recorded.ndjson
curl -i -X PUT "http://localhost:1080/mockserver/import?format=recording" --data-binary @recorded.ndjson
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/42" }'
```

or, with `source=disk` and no body, have the server read its own archive at `persistedRecordedRequestsPath`; without
one it answers `400`, naming the path it looked for.

- A line that is not a whole exchange, such as the last line after a crash, is skipped, and the
  `x-mockserver-recorded-requests-skipped` header counts them. An empty archive loads nothing.
- Reloaded exchanges are not written back to the archive, so reloading never grows it.
- They are recorded as forwarded, so a verification by disposition counts a mocked exchange as forwarded.
- The format is never guessed: name it.

## Keep secrets out of imported expectations

Recorded traffic carries credentials. The import masks them before it stores anything, with the value
`***REDACTED***`:

- **Headers** such as `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, `X-Api-Key` and `X-Auth-Token`
  keep their name, with the value masked.
- **JSON fields** such as `password`, `secret`, `token`, `api_key`, `apiKey`, `access_token` and `refresh_token`, in
  request and response bodies.
- **Body matchers:** the fields inside JSON, exact, substring and binary matchers are masked; an XML or other matcher
  that contains a masked field name is replaced as a whole. A masked matcher matches only a request that carries the
  mask, and the import warns of it. XPath, JsonPath and regex expressions, and exact or substring matchers that start
  with a quoted string or number followed by more text (`"api_key":"abc"`), are not masked; the import warns about
  any that names a masked field, so you can check it.

| Query parameter | Effect |
| --- | --- |
| `redactSensitiveData=false` | store everything as it is, for files holding only test credentials |
| `additionalRedactedHeaders=X-Tenant,X-Internal-Key` | mask these headers too |
| `additionalRedactedBodyFields=clientSecret,privateKey` | mask these JSON fields too |

Masking applies to every format, recordings included.

## How it works

**The format** is the `format` query parameter when you give one, else recognised from the document:

| The document has | Format |
| --- | --- |
| `log.entries` | `har` |
| `info` and `item` | `postman` |
| a top-level `interactions` array | `pact` |
| a `mappings` array, or a stub with `request.urlPath` or `urlPattern`, or `response.fault` or `jsonBody` | `wiremock` |
| an `imposters` array, or `protocol` and `stubs` | `mountebank` |
| a top-level `routes` array | `mockoon` |
| — | `recording`, only when named |

**Ids.** A HAR or Postman expectation's id comes from the format and the request it matches (`har-f78611f95312`, or
`postman-get-item-da9ffcdb71e1` with the Postman request's name). Importing the same file again updates its
expectations in place, also when only the responses changed; a different file adds its own, and replaces only an
entry for exactly the same request. A request that appears twice in one file gets `-2`, `-3` and so on. The other
formats number their entries (`wiremock-0`, `mountebank-0-0`, `mockoon-route-0-0`), except Pact, which uses the
description.

**Lifetime.** Imported expectations have unlimited `times` and `timeToLive`. Change one afterwards with
`PUT /mockserver/expectation` and its id.

**Errors.** The import answers `400` with a message for an empty body, a body that is not JSON, a format it cannot
recognise (`unable to auto-detect import format — use ?format=har, ...`), a `format` it does not know
(`unsupported import format: insomnia (supported formats: ...)`), or a document without the structure its format
needs.

## Reference

| Request | Answer |
| --- | --- |
| `PUT /mockserver/import` | `201` with the expectations stored; for WireMock, Mountebank and Mockoon, `{"expectations": [...], "warnings": [...]}`; for a recording, the exchanges loaded |
| `PUT /mockserver/pact/import` | `201` with the expectations stored from a Pact contract |

| Query parameter | Values |
| --- | --- |
| `format` | `har`, `postman`, `pact`, `wiremock`, `mountebank`, `mockoon`, `recording` |
| `consolidate`, `parameterize` | `true` to merge repeated HAR requests, and to turn varying segments into path parameters |
| `filesDirectory` | WireMock: the `__files` directory on the server's machine |
| `source` | `disk`: with `format=recording`, read the server's own archive |
| `redactSensitiveData`, `additionalRedactedHeaders`, `additionalRedactedBodyFields` | masking, above |

## Where to go next

| To | Read |
| --- | --- |
| load the imported expectations at every start | [Initializing expectations](initializing-expectations.md), with the answer of `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` saved to a file |
| record a real service's traffic through the server instead | [Record and replay](record-and-replay.md) |
| create expectations from an OpenAPI specification | [OpenAPI](openapi.md) |
| move a test suite, not only its stubs | [Moving from MockServer](migrating.md) |
