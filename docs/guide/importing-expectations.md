# Importing expectations from HAR, Postman, Pact, WireMock, Mountebank and Mockoon

mock-server can import expectations directly from **HAR (HTTP Archive)** files, **Postman Collection v2.x** files,
**Pact v3 consumer contracts**, and — to migrate off another mock tool — **WireMock** stub mappings, **Mountebank**
imposters, and **Mockoon** environments. This lets you record real HTTP traffic, reuse existing collections, bootstrap
stubs from a published contract, or move your whole existing mock suite into mock-server without rewriting stubs by
hand.

**Note:** import is a server-side REST operation — all clients import by calling `PUT /mockserver/import` directly with
the document as the request body. The examples below use `curl`; any HTTP client (or the language client's raw request
method) sends the same request.

Common use cases:

- **Record-and-replay** — capture traffic with browser DevTools (Export HAR) or Postman, then import it to create a mock
  that replays the recorded responses
- **Migrate existing collections** — teams with an existing Postman collection can import their saved example responses
  into mock-server
- **Bootstrap mocks quickly** — import a HAR from staging traffic to get a working mock in seconds, then fine-tune
  individual expectations as needed
- **Replay a Pact contract** — import a Pact v3 consumer contract to create a stub provider that satisfies the contract
  without standing up the real service
- **Migrate off another mock tool** — convert an existing WireMock, Mountebank, or Mockoon stub suite into mock-server
  expectations in one request, with a warning for every construct that could not be mapped 1:1

## Import endpoint

Send a `PUT` request to `/mockserver/import` with the HAR or Postman JSON document as the request body. mock-server
creates one expectation per entry (HAR) or per saved example response (Postman) and returns `201 Created` with the
generated expectations as JSON.

Each imported HAR or Postman expectation's `id` is derived from the request it matches, not from the entry's position in
the file (as it was before 9.0.0). Re-importing the same file already updated its own expectations in place under the
old scheme too; what's fixed is a *different* file importing entries at the same positions — it no longer collides with,
and silently overwrites, the first file's expectations. If you re-import a file you already imported before upgrading to
9.0.0, clear the existing expectations once first, or you may end up with both the old position-keyed and new
request-keyed copies.

### Format detection

mock-server **auto-detects the format** from the JSON structure:

- If the body contains `log.entries`, it is treated as HAR
- If the body contains `info` and `item`, it is treated as a Postman Collection
- If the body contains a top-level `interactions` array, it is treated as a Pact v3 contract
- If the body contains a `mappings` array (or a stub with `request.urlPath`/`urlPattern` or a
  `response.fault`/`jsonBody`), it is treated as WireMock stubs
- If the body contains an `imposters` array (or `protocol` + `stubs`), it is treated as Mountebank imposters
- If the body contains a top-level `routes` array, it is treated as a Mockoon environment

You can also override auto-detection with the `format` query parameter:

| Query parameter | Value | Description |
| --- | --- | --- |
| `format` | `har` | Force HAR parsing |
| `format` | `postman` | Force Postman Collection parsing |
| `format` | `pact` | Force Pact v3 contract parsing |
| `format` | `wiremock` | Force WireMock stub-mapping parsing (see [Migrating from WireMock, Mountebank & Mockoon](#migrating-from-wiremock-mountebank--mockoon) ) |
| `format` | `mountebank` | Force Mountebank imposter parsing |
| `format` | `mockoon` | Force Mockoon environment parsing |
| `format` | `recording` | Reload a persisted recorded-traffic NDJSON archive (see [Reloading Recorded Traffic](#reloading-recorded-traffic) ). Unlike the other formats this does not create expectations — it re-loads recorded request/response pairs so they are retrievable like live in-memory recordings. Must be specified explicitly (NDJSON is never auto-detected). |
| `filesDirectory` | a directory path | WireMock imports only: the WireMock `__files` directory **on the machine running mock-server** , so stubs that use `bodyFileName` serve that file (see [WireMock stub mappings](#wiremock-stub-mappings) ) |

If auto-detection fails and no `format` parameter is provided, mock-server returns `400 Bad Request` with a message
suggesting you specify the format explicitly.

### Reloading recorded traffic

When [`persistRecordedRequestsToDisk`](configuration.md) is enabled, mock-server appends every recorded exchange (both
proxied and mocked request/response pairs) to a durable NDJSON archive at `persistedRecordedRequestsPath`. That archive
outlives in-memory log eviction and restarts. Reload it with `format=recording` so the exchanges become retrievable
exactly like live recordings via `PUT /mockserver/retrieve?type=REQUEST_RESPONSES`:

```bash nocheck
# reload the archive at the configured persistedRecordedRequestsPath
curl -v -X PUT "http://localhost:1080/mockserver/import?format=recording&source=disk"
```

<!-- example-setup
cat > recordedRequests.ndjson <<'FILE'
{"httpRequest":{"method":"GET","path":"/hello"},"httpResponse":{"statusCode":200,"body":"hi"}}
FILE
-->

```bash
# or supply an archive file in the request body
curl -v -X PUT "http://localhost:1080/mockserver/import?format=recording" \
    --data-binary @recordedRequests.ndjson
```

The first command needs a server started with `persistRecordedRequestsToDisk` and an archive on its disk; without one it
answers `400 Bad Request`, naming the path it looked for, so the example check runs only the second, with an archive of
one exchange.

Reload is idempotent — reloaded exchanges are not written back to the archive, so reloading the same file never grows
it. Sensitive-data redaction (below) applies to `recording` imports too.

**Crash recovery.** The archive is written in small batches of whole lines, so a hard crash can lose the last few KB of
recent lines and can leave a partially-written final line. Reload skips any malformed or truncated line (reporting how
many in the `x-mockserver-recorded-requests-skipped` response header) and still loads every intact exchange, so
`source=disk` reliably recovers a session after a crash. An empty archive simply reloads nothing (`201` with an empty
list).

**Note:** reloaded exchanges are recorded as *forwarded* requests, so an originally-mocked exchange counts as forwarded
if you later verify by disposition (forwarded vs mocked). This is an accepted limitation of the initial version.

**Insomnia is not a supported import format** — the recognised expectation formats are `har`, `postman`, `pact`,
`wiremock`, `mountebank`, and `mockoon`. Export from Insomnia as HAR, or convert to a Postman collection, then import
that instead.

## Migrating from WireMock, Mountebank & Mockoon

Moving off another mock tool? Send its stub definitions to `PUT /mockserver/import` and mock-server converts them into
expectations in one shot. Because these tools have constructs with no exact mock-server equivalent, the response body
for these three formats is a JSON object with **both** the imported expectations **and** a list of structured warnings —
every construct that could not be mapped 1:1 produces a warning instead of being silently dropped:

<!-- example-setup
cat > wiremock-mappings.json <<'FILE'
{
  "mappings": [
    {
      "request": { "method": "GET", "urlPath": "/users" },
      "response": { "status": 200, "jsonBody": [ { "id": 1, "name": "Ada" } ] }
    },
    {
      "request": { "method": "GET", "urlPath": "/time" },
      "response": { "status": 200, "body": "{{now}}", "transformers": [ "response-template" ] }
    }
  ]
}
FILE
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/import?format=wiremock" \
    --data-binary @wiremock-mappings.json

# 201 Created
# {
#   "expectations" : [ ... ],
#   "warnings" : [ {
#     "construct" : "response.transformers.response-template",
#     "detail" : "the template uses [{{now}}], which has no MockServer Mustache equivalent; the response is served verbatim",
#     "item" : "stub[1]"
#   } ]
# }
```

Here `wiremock-mappings.json` holds two stubs, the second a template that uses `{{now}}`:

```json
{
  "mappings": [
    {
      "request": { "method": "GET", "urlPath": "/users" },
      "response": { "status": 200, "jsonBody": [ { "id": 1, "name": "Ada" } ] }
    },
    {
      "request": { "method": "GET", "urlPath": "/time" },
      "response": { "status": 200, "body": "{{now}}", "transformers": [ "response-template" ] }
    }
  ]
}
```

Each warning has an `item` (which source stub/route it came from), a `construct` (the foreign feature), and a `detail`
explaining what happened. Review the warnings after a migration and add any missing matchers by hand. Secret redaction
(below) applies to these imports too.

### WireMock stub mappings

Accepts a single stub object, a `{ "mappings": [ ... ] }` export (from `GET /__admin/mappings` or a `mappings/`
directory), or a bare JSON array. Each WireMock construct maps onto the matching mock-server feature:

| WireMock | mock-server |
| --- | --- |
| `method`, `urlPath`, `urlPathPattern` / `urlPattern`, `url` | method, exact path, regex path, path + query parameters |
| `urlPathTemplate` (+ optional `pathParameters`) | a `/users/{id}` path with path parameter matchers; a name without a `pathParameters` entry matches any one path segment, as in WireMock |
| `queryParameters`, `headers` ( `equalTo`, `matches`, `contains`, `doesNotMatch`) | query parameter and header matchers |
| `bodyPatterns`: `equalToJson`, `matchesJsonPath`, `equalTo`, `contains`, `matches`, `binaryEqualTo` | JSON, JsonPath, exact, substring, regex and binary body matchers |
| `bodyPatterns`: `equalToXml` | XML body matcher (ignores whitespace, comments and element order) |
| `bodyPatterns`: `matchesXPath` (with `xPathNamespaces`, and an `equalTo` or `contains` result matcher) | XPath body matcher |
| `status`, `headers`, `body` / `base64Body` / `jsonBody` | response status, headers and body |
| `bodyFileName` | a file body read from the `filesDirectory` you pass on the import request |
| `fixedDelayMilliseconds`, `delayDistribution` ( `uniform`, `lognormal`, `fixed`) | a fixed delay, or a uniform or log-normal delay distribution (a log-normal keeps the same median and 99th percentile) |
| `chunkedDribbleDelay` | chunked response with a delay between chunks ( `connectionOptions` `chunkSize` / `chunkDelay`) |
| `transformers: ["response-template"]` | a Mustache response template, when the template only uses simple request references (see below) |
| `fault`: `EMPTY_RESPONSE` | the connection is closed without a response |
| `fault`: `MALFORMED_RESPONSE_CHUNK`, `RANDOM_DATA_THEN_CLOSE` | the same bytes WireMock sends are written, then the connection is closed (HTTP/1.1; over HTTP/2 the connection is just closed) |
| `fault`: `CONNECTION_RESET_BY_PEER` | the connection is reset with a TCP reset, so the client sees "connection reset by peer", using the [resetConnection](creating-expectations.md#reset-connection-error) error action |
| `proxyBaseUrl` | a forward to that host and port |
| `postServeActions` / `serveEventListeners` webhooks | [after-actions](before-and-after-actions.md) that send the webhook request, with its delay |
| `scenarioName`, `requiredScenarioState`, `newScenarioState` | mock-server scenarios (both tools start in `Started`) |
| `priority` | priority, inverted (WireMock 1 is the highest) |

**Response templates.** A stub with the `response-template` transformer becomes a mock-server Mustache template when
every `{{...}}` reference in its body and headers is one of: `request.method`, `request.path`, `request.body`,
`request.query.name`, `request.headers.name` (optionally with `.[n]` for a later value), `request.cookies.name`,
`request.path.name` for a `urlPathTemplate` stub, or `request.pathSegments.[n]` for a stub with an exact path.
Handlebars helpers (`{{now}}`, `{{jsonPath ...}}`, `{{#if}}` and the rest) and triple-brace `{{{...}}}` output are not
translated: the stub is then served with its body unchanged, and you get a warning listing the references to rewrite.
Request values are rendered inside mock-server's JSON response template, so a backslash in a referenced request value is
read as a JSON escape, and a value ending in a backslash stops the response rendering; the import warns about this for
every template that renders request values. Secret redaction applies to the template's headers and body as it does to
any other imported response. Without the transformer, WireMock serves `{{...}}` literally, and so does the import. (If
you ran WireMock with global templating turned on, add the transformer to each stub before importing.)

**Body files.** Pass the WireMock `__files` directory as `filesDirectory`, for example `PUT
/mockserver/import?format=wiremock&filesDirectory=/wiremock/__files`. The path is on the machine (or container) running
mock-server, so mount the directory there first. A file that is missing, or a name (or symbolic link) that points
outside the directory, gives a warning. The import can serve any file the server process can read from the directory you
name, so protect the control plane (see API security ([Control plane authentication](control-plane-auth.md))) wherever untrusted callers can
reach it. Without `filesDirectory`, each `bodyFileName` gives a warning and the stub has no body.

**Serving `__files` directly.** WireMock also serves files from `__files` when no stub matches a request. To do the
same, start mock-server with
[`staticFilesDirectory`](configuration.md) set to
that directory, for example `-Dmockserver.staticFilesDirectory=/wiremock/__files`: a `GET` or `HEAD` request that
matches no expectation is then answered with the file at its path, and a request for a missing file still gets a `404`.
Hidden files, folders and paths that would leave the directory are never served.

**Webhooks.** Webhook `{{originalRequest.method}}`, `{{originalRequest.headers.name}}`, `{{originalRequest.query.name}}`
and `{{jsonPath originalRequest.body '$.a.b'}}` references are translated. Any other reference is sent as written, with
a warning.

*Warned, not mapped:* cookie and `basicAuthCredentials` matchers, `multipartPatterns`, the result matcher of a
`matchesJsonPath` object, `equalToXml` placeholders, the lognormal `maxValue` cap, custom transformers and
`transformerParameters`, serve-event listeners other than `webhook`, stub `metadata`, and the per-stub `persistent` flag
(use the `persistExpectations` configuration property instead). A WireMock custom transformer or request filter can be
rewritten as a mock-server response transformer or request filter extension ([Extensions](extensions.md)), which applies to every
request or response rather than to chosen stubs.

### Mountebank imposters

Accepts a single imposter, a `{ "imposters": [ ... ] }` config, or a bare array. Only `http`/`https` imposters are
imported — `tcp`/`smtp` imposters are skipped with a warning. Mapping:

- **Predicates** — `equals`, `deepEquals`, `contains`, `matches`, `exists`, `startsWith`, `endsWith` over
  `method`/`path`/`query`/`headers`/`body` become request matchers (all predicates in a stub are combined).
- **Responses** — `is` becomes a response, `proxy` becomes a forward, `fault` becomes a connection error:
  `CONNECTION_RESET_BY_PEER` resets the connection with a TCP reset, and other faults close it. `_behaviors.wait`
  becomes a delay and `_behaviors.repeat` becomes a repeat count. Several `is` responses in one stub become a single
  cycling response.

*Warned, not mapped:* `tcp`/`smtp` imposters, compound `and`/`or`/`not` predicates, JavaScript `inject`, and
post-processing behaviours (`decorate`/`copy`/`lookup`/`shellTransform`).

### Mockoon environments

Import a Mockoon environment export (a JSON file with a top-level `routes` array). Mapping:

- **Route** — `method` and `endpoint` become the request matcher; Express-style `:param` segments become single-segment
  wildcards.
- **Response** — `statusCode`, `headers`, `body`, and `latency` (delay). Response `rules` (query/header/body targets)
  become extra request matchers, with descending priority so the route's response order is preserved and the `default`
  response acts as a catch-all.
- **Response mode** — `SEQUENTIAL` and `RANDOM` map to the matching mock-server cycling response mode.

*Warned, not mapped:* the `crud` route type, cookie/path rule targets, the `null`/`empty_array` rule operators,
`OR`-combined rules (only the first rule maps), file-backed bodies, data buckets, and Handlebars `{{...}}` templating
(served verbatim).

## Sensitive data redaction

mock-server automatically redacts sensitive values from imported files before creating expectations, so that credentials
captured in recorded traffic are not stored in your mock configuration.

**Headers redacted by default:** `Authorization`, `X-Api-Key`, `X-Auth-Token`, `Cookie`, `Set-Cookie`,
`Proxy-Authorization`, and similar credential-bearing headers. The header name is preserved in the generated expectation
but the value is replaced with a placeholder so the mock does not depend on a specific secret.

**JSON body fields redacted by default:** common secret field names such as `password`, `secret`, `token`, `api_key`,
`apiKey`, `access_token`, and `refresh_token` are replaced with a placeholder value in request and response bodies.

**Request body matchers.** In an imported request matcher, redaction masks the redacted JSON fields inside JSON, exact,
substring and binary body matchers. It replaces an XML body matcher, or a non-JSON body matcher, that contains a
redacted field name with a placeholder. For a WireMock `matchesXPath` with an `equalTo` or `contains` value, it masks
the value when the expression names a redacted field. A masked matcher matches only a request carrying the placeholder,
and the import warns about it. XPath, JsonPath and regex expressions, and exact or substring matchers that start with a
quoted string or a number followed by more text (such as `"api_key":"abc"`, which redaction reads as the single JSON
value `"api_key"`), are not redacted. The import warns about any of these that contains a redacted field name, so you
can check it holds no real secret.

If you need to disable redaction (for example when importing a file that contains only test credentials and you want
exact value matching), or to extend the set of redacted fields for your organisation, pass import options in the query
string:

| Query parameter | Description |
| --- | --- |
| `redactSensitiveData=false` | Disable all redaction; imported values are stored as-is |
| `additionalRedactedHeaders=X-My-Secret,X-Internal-Key` | Comma-separated list of extra header names to redact, in addition to the defaults |
| `additionalRedactedBodyFields=clientSecret,privateKey` | Comma-separated list of extra JSON body field names to redact, in addition to the defaults |

## Importing from HAR

Each entry in the HAR's `log.entries[]` array produces one expectation. The request matcher uses the method, path, and
query parameters from the recorded request. The response uses the recorded status code, headers, and body.

### Volatile header filtering

Not all recorded headers make sense in a mock expectation. mock-server automatically filters out **volatile headers**
that would over-constrain matching or produce stale responses:

- **Request headers excluded from matching:** `Host`, `Date`, `User-Agent`, `Accept`, `Accept-Encoding`, `Cookie`,
  `Authorization`, `Connection`, `Content-Length`, `Referer`, `Origin`, trace headers, every hop-by-hop header
  (`Keep-Alive`, `TE`, `Trailer`, `Transfer-Encoding`, `Upgrade`) and every `Proxy-*` header, and others
- **Response headers excluded:** `Date`, `Transfer-Encoding`, `Content-Length`, `Connection`, `Set-Cookie`, `Server`,
  `Vary`, trace headers, and others

Non-volatile headers (such as `Content-Type`) are preserved and included in the generated expectations.

### Request body handling

When a HAR entry has `postData.text`, it is included in the request matcher if the body is reasonably sized (under 4
KB). Larger request bodies are omitted from matching to keep expectations permissive.

### Consolidating a HAR into reusable mocks

A HAR captured from a browser or staging traffic often hits the same endpoint many times. By default mock-server creates
one expectation per entry. Add `consolidate=true` (and optionally `parameterize=true`) to `PUT
/mockserver/import?format=har&consolidate=true` to collapse those into a compact set of unlimited-use mocks — grouping
by request shape, inferring `/users/{id}` path parameters from varying id segments, stripping volatile request headers,
and sequencing differing responses for the same request. This is the same consolidation used by the proxy record &
replay ([Record and replay](record-and-replay.md)) flow.

### Base64 response bodies

HAR files sometimes encode response bodies as Base64 (indicated by `content.encoding: "base64"`). mock-server
automatically decodes these back to plain text for the generated response body.

Each language client has a typed `importHar` helper (`import_har` / `ImportHar`) that wraps `PUT
/mockserver/import?format=har` and returns the upserted expectations. Read the `traffic.har` file and pass its contents
to the helper. The REST API tab shows the equivalent raw request.

#### Import expectations from a HAR file

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;
import java.nio.file.Files;
import java.nio.file.Path;

MockServerClient client = new MockServerClient("localhost", 1080);
String harJson = Files.readString(Path.of("traffic.har"));
Expectation[] generatedExpectations = client.importHar(harJson);
// generatedExpectations holds the upserted expectations, one per HAR entry
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
var fs = require('fs');

var harJson = fs.readFileSync("traffic.har", "utf8");
mockServerClient("localhost", 1080).importHar(harJson).then(
    function (expectations) {
        console.log(expectations); // the upserted expectations, one per HAR entry
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
with open("traffic.har") as har:
    expectations = client.import_har(har.read())
# expectations holds the upserted expectations, one per HAR entry
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
expectations = client.import_har(File.read('traffic.har'))
# expectations holds the upserted expectations, one per HAR entry
```

**Go**

```go
import (
    "os"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
harJSON, _ := os.ReadFile("traffic.har")
expectations, _ := client.ImportHar(string(harJSON))
// expectations holds the upserted expectations, one per HAR entry
```

**.NET**

```csharp
using System.IO;
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var harJson = File.ReadAllText("traffic.har");
var expectations = client.ImportHar(harJson);
// expectations holds the upserted expectations, one per HAR entry
```

**Rust**

```rust
use mockserver_client::ClientBuilder;
use std::fs;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let har_json = fs::read_to_string("traffic.har").unwrap();
let expectations = client.import_har(&har_json).unwrap();
// expectations holds the upserted expectations, one per HAR entry
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$expectations = $client->importHar(file_get_contents('traffic.har'));
// $expectations holds the upserted expectations, one per HAR entry
```

**REST API**

<!-- example-setup
cat > traffic.har <<'FILE'
{
  "log": {
    "version": "1.2",
    "creator": { "name": "browser", "version": "1" },
    "entries": [
      {
        "request": {
          "method": "GET",
          "url": "https://api.example.com/users/42?expand=true",
          "headers": [ { "name": "Accept", "value": "application/json" } ],
          "queryString": [ { "name": "expand", "value": "true" } ]
        },
        "response": {
          "status": 200,
          "headers": [ { "name": "Content-Type", "value": "application/json" } ],
          "content": { "mimeType": "application/json", "text": "{\"id\":42,\"name\":\"Ada\"}" }
        }
      }
    ]
  }
}
FILE
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/import" \
  -H "Content-Type: application/json" \
  --data-binary @traffic.har
```

Or explicitly specify the format:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/import?format=har" \
  -H "Content-Type: application/json" \
  --data-binary @traffic.har
```

mock-server returns `201 Created` with the generated expectations as JSON.

<!-- /tabs -->

## Importing from Postman

mock-server supports Postman Collection v2.0 and v2.1 formats. Collections are walked recursively, so requests inside
folders are imported correctly.

For each request item that has **saved example responses** (the `response[]` array), one expectation is created per
example. Requests without saved examples are skipped (with a count logged), since there is no response to mock.

The Postman `url` field is handled whether it appears as a plain string or as the structured object format with `path[]`
and `query[]` arrays.

Each language client has a typed `importPostmanCollection` helper (`import_postman_collection` /
`ImportPostmanCollection`) that wraps `PUT /mockserver/import?format=postman` and returns the upserted expectations.
Read the `my-collection.postman_collection.json` file and pass its contents to the helper. The REST API tab shows the
equivalent raw request.

### Import expectations from a Postman Collection

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;
import java.nio.file.Files;
import java.nio.file.Path;

MockServerClient client = new MockServerClient("localhost", 1080);
String postmanJson = Files.readString(Path.of("my-collection.postman_collection.json"));
Expectation[] generatedExpectations = client.importPostmanCollection(postmanJson);
// generatedExpectations holds the upserted expectations, one per saved example response
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
var fs = require('fs');

var collectionJson = fs.readFileSync("my-collection.postman_collection.json", "utf8");
mockServerClient("localhost", 1080).importPostmanCollection(collectionJson).then(
    function (expectations) {
        console.log(expectations); // the upserted expectations, one per saved example response
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
with open("my-collection.postman_collection.json") as collection:
    expectations = client.import_postman_collection(collection.read())
# expectations holds the upserted expectations, one per saved example response
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
expectations = client.import_postman_collection(File.read('my-collection.postman_collection.json'))
# expectations holds the upserted expectations, one per saved example response
```

**Go**

```go
import (
    "os"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
collectionJSON, _ := os.ReadFile("my-collection.postman_collection.json")
expectations, _ := client.ImportPostmanCollection(string(collectionJSON))
// expectations holds the upserted expectations, one per saved example response
```

**.NET**

```csharp
using System.IO;
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var collectionJson = File.ReadAllText("my-collection.postman_collection.json");
var expectations = client.ImportPostmanCollection(collectionJson);
// expectations holds the upserted expectations, one per saved example response
```

**Rust**

```rust
use mockserver_client::ClientBuilder;
use std::fs;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let collection_json = fs::read_to_string("my-collection.postman_collection.json").unwrap();
let expectations = client.import_postman_collection(&collection_json).unwrap();
// expectations holds the upserted expectations, one per saved example response
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$expectations = $client->importPostmanCollection(file_get_contents('my-collection.postman_collection.json'));
// $expectations holds the upserted expectations, one per saved example response
```

**REST API**

<!-- example-setup
cat > my-collection.postman_collection.json <<'FILE'
{
  "info": {
    "name": "Users API",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "Get user",
      "request": { "method": "GET", "url": "https://api.example.com/users/42" },
      "response": [
        {
          "name": "found",
          "code": 200,
          "header": [ { "key": "Content-Type", "value": "application/json" } ],
          "body": "{\"id\":42,\"name\":\"Ada\"}"
        }
      ]
    }
  ]
}
FILE
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/import?format=postman" \
  -H "Content-Type: application/json" \
  --data-binary @my-collection.postman_collection.json
```

mock-server returns `201 Created` with the generated expectations as JSON.

<!-- /tabs -->

## Importing from a Pact v3 contract

mock-server accepts a [Pact v3](https://docs.pact.io/) consumer contract and generates one expectation per interaction.
This is the inverse of the Pact export ([Pact](pact.md)) endpoint: rather than producing a contract from active expectations, it
*creates* expectations directly from the contract, turning a published contract into a ready-to-use stub provider.

For each interaction, the importer builds:

- A request matcher from the interaction's `request` object (`method`, `path`, `query`, `headers`, `body`)
- A response from the interaction's `response` object (`status`, `headers`, `body`)

JSON request bodies are matched semantically (key-order and whitespace insensitive) rather than by exact string
equality.

The expectation ID is set to the interaction's `description` field, or `pact-<index>` when the description is blank.

### Pact matchingRules mapping

Pact v3 contracts carry optional `matchingRules.request` instructions that relax exact-equality matching. mock-server
translates them to matcher values:

| Pact rule | mock-server matcher value |
| --- | --- |
| `regex` | The supplied regex pattern (mock-server matches it as a regular expression) |
| `include` | `.*<value>.*` — a substring regex |
| `type` / `number` / `integer` / `decimal` / `boolean` | `.+` — any non-empty value (mock-server has no first-class type matcher for string fields) |
| Unrecognised rule / no rule | The concrete example value from the contract (exact match) |

Unrecognised rule types fall back to exact matching and are logged at DEBUG.

### Dedicated endpoint

A dedicated URL is also available for Pact-only imports; it behaves identically to `PUT /mockserver/import?format=pact`
but without needing the query parameter:

```text
PUT /mockserver/pact/import
```

Both the generic and dedicated endpoints accept the same [redaction query parameters](#sensitive-data-redaction) and
return `201 Created` with the generated expectations as JSON.

Each language client has a typed `pactImport` helper (`pact_import` / `PactImport`) that wraps the dedicated `PUT
/mockserver/pact/import` endpoint and returns the upserted expectations. Read the `consumer-provider.json` contract and
pass its contents to the helper. The REST API tab shows the equivalent raw request.

#### Import expectations from a Pact v3 contract

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import java.nio.file.Files;
import java.nio.file.Path;

MockServerClient client = new MockServerClient("localhost", 1080);
String pactJson = Files.readString(Path.of("consumer-provider.json"));
String generatedExpectations = client.pactImport(pactJson);
// generatedExpectations holds the upserted expectations as a JSON array string
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
var fs = require('fs');

var pactJson = fs.readFileSync("consumer-provider.json", "utf8");
mockServerClient("localhost", 1080).pactImport(pactJson).then(
    function (expectations) {
        console.log(expectations); // the upserted expectations, one per interaction
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
with open("consumer-provider.json") as pact:
    generated_expectations = client.pact_import(pact.read())
# generated_expectations holds the upserted expectations as a JSON array string
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
generated_expectations = client.pact_import(File.read('consumer-provider.json'))
# generated_expectations holds the upserted expectations as a JSON array string
```

**Go**

```go
import (
    "os"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
pactJSON, _ := os.ReadFile("consumer-provider.json")
expectations, _ := client.PactImport(string(pactJSON))
// expectations holds the upserted expectations, one per interaction
```

**.NET**

```csharp
using System.IO;
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var pactJson = File.ReadAllText("consumer-provider.json");
var expectations = client.PactImport(pactJson);
// expectations holds the upserted expectations, one per interaction
```

**Rust**

```rust
use mockserver_client::ClientBuilder;
use std::fs;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let pact_json = fs::read_to_string("consumer-provider.json").unwrap();
let expectations = client.pact_import(&pact_json).unwrap();
// expectations holds the upserted expectations, one per interaction
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$generatedExpectations = $client->pactImport(file_get_contents('consumer-provider.json'));
// $generatedExpectations holds the upserted expectations as a JSON array string
```

**REST API**

<!-- example-setup
cat > consumer-provider.json <<'FILE'
{
  "consumer": { "name": "consumer" },
  "provider": { "name": "provider" },
  "interactions": [
    {
      "description": "get user 42",
      "request": { "method": "GET", "path": "/users/42" },
      "response": {
        "status": 200,
        "headers": { "Content-Type": "application/json" },
        "body": { "id": 42, "name": "Ada" }
      }
    }
  ],
  "metadata": { "pactSpecification": { "version": "3.0.0" } }
}
FILE
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/import?format=pact" \
  -H "Content-Type: application/json" \
  --data-binary @consumer-provider.json
```

Or use the dedicated endpoint:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/pact/import" \
  -H "Content-Type: application/json" \
  --data-binary @consumer-provider.json
```

mock-server returns `201 Created` with the generated expectations as JSON.

<!-- /tabs -->

## What gets generated

Each imported HAR or Postman expectation is assigned a stable ID built from the source format and the request it matches
(e.g. `har-3f9a1c2b7d4e`, or `postman-get-users-3f9a1c2b7d4e` using the Postman request name). Re-importing the same
file updates the existing expectations in place rather than creating duplicates, and so does a file in which only the
responses changed. Importing a different file adds its expectations alongside the ones you already have; only an entry
for exactly the same request replaces the earlier one. When one file contains the same request more than once, the later
entries get `-2`, `-3`, … appended.

The generated expectations use **unlimited times** and **unlimited time-to-live**, so they will match repeatedly until
cleared or reset. You can modify individual expectations after import using the standard `PUT /mockserver/expectation`
endpoint.

## Error responses

| Status | Cause |
| --- | --- |
| 201 | Import succeeded; body contains the generated expectations as JSON |
| 400 | Empty body, invalid JSON, unrecognised format, or missing required structure ( `log.entries` for HAR, `info` / `item` for Postman, `interactions` array for Pact) |

## Related pages

- [Creating Expectations](creating-expectations.md) — the structure of each expectation you are importing: request
  matchers and response, forward, callback, and error actions
- [Initializing Expectations](initializing-expectations.md) — load expectations automatically at startup from a JSON
  file or initializer class
- [Persisting Expectations](persisting-expectations.md) — save expectations so they survive a restart
- Pact Export & Verification ([Pact](pact.md)) — export active expectations as a Pact v3 contract, or verify that expectations
  satisfy a contract

---

*Derived from MockServer's documentation, [Importing Expectations from HAR, Postman, Pact, WireMock, Mountebank & Mockoon](https://www.mock-server.com/mock_server/importing_expectations.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
