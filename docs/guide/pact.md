# Pact contract import, export and verification

The server supports the complete [**Pact v3**](https://docs.pact.io/) contract-testing loop: **import** a contract to
generate stub expectations, **export** active expectations as a new contract, and **verify** that existing expectations
satisfy a contract. Each direction is a separate endpoint.

For how these endpoints fit into a full contract-testing workflow, with the OpenAPI contract-test endpoint
(`/mockserver/contractTest`), see [Contract testing](contract-testing.md). The [API reference](api.md) lists every
endpoint on this page.

## Pact import endpoint

Send a `PUT` request to `/mockserver/pact/import` with a Pact v3 consumer contract as the request body. The server
creates one expectation per interaction and answers `201 Created` with the created expectations as JSON.

This is the inverse of the export endpoint below: rather than producing a contract from active expectations, it
*creates* expectations from the contract, turning a published contract into a ready-to-use stub provider.

The same operation is also available at the generic import endpoint, `PUT /mockserver/import`, with the `?format=pact`
query parameter or by auto-detection (a body with a top-level `interactions` array is taken for Pact). [Importing
expectations](importing-expectations.md) covers the generic endpoint and its redaction options.

### How interactions become expectations

For each interaction, the importer builds:

- a request matcher from `request.method`, `request.path`, `request.query`, `request.headers` and `request.body`
- a response from `response.status`, `response.headers` and `response.body`

JSON request bodies are matched semantically (key order and whitespace do not matter). The expectation id is the
interaction's `description`, or `pact-<index>` when the description is blank (`pact-0` for the first interaction).
Importing the same contract again updates the existing expectations in place.

### Provider states

An interaction's provider state — its `providerState` (v2) or `providerStates` (v3) "given ..." precondition — is kept
on import. The created expectation is gated on a scenario named `pact-provider-state` whose required state is the
provider state's name, so the interaction only matches once that provider state has been *activated* ([Stateful
scenarios](stateful-scenarios.md) says how a scenario's state is set). Interactions without a provider state are not gated and always match.

During [verification](#verifying-a-pact-contract) the server activates each interaction's provider state before
matching it, so a contract that uses provider states verifies end to end. Provider states also survive
[export](#pact-export-endpoint). Only the first provider state of an interaction gates matching (a scenario holds one
active state at a time).

### matchingRules mapping

Pact v3 `matchingRules.request` are translated to matcher values:

| Pact rule | Matcher value |
| --- | --- |
| `regex` | The supplied regex pattern |
| `include` | `.*<value>.*` (a substring regex, the value quoted: `include` of `ol` is `.*\Qol\E.*`) |
| `type` / `number` / `integer` / `decimal` / `boolean` | `.+` (any non-empty value) |
| Unrecognised / no rule | The concrete example value (exact match) |

A rule applies to the path, to a query parameter or to a header; the interaction's own values are the example values
the rule replaces.

### Sensitive data redaction

The redaction rules of HAR and Postman imports apply: credential-bearing headers (`Authorization`, for one) and common
secret body fields (`password`, for one) are replaced by `***REDACTED***` by default. Pass `?redactSensitiveData=false`
to import the values as they are. [Importing expectations](importing-expectations.md) lists the query parameters in full.

Each of MockServer's language clients has a typed `pactImport` helper (`pact_import` / `PactImport`) that wraps
`PUT /mockserver/pact/import` and returns the created expectations. Pass the Pact v3 contract as a JSON string. The
REST API tab shows the same request.

### Import a Pact v3 contract as expectations

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient client = new MockServerClient("localhost", 1080);
String generatedExpectations = client.pactImport("{" +
    "\"consumer\": {\"name\": \"frontend\"}," +
    "\"provider\": {\"name\": \"users-service\"}," +
    "\"interactions\": [{" +
    "  \"description\": \"get users\"," +
    "  \"request\": {\"method\": \"GET\", \"path\": \"/api/users\"}," +
    "  \"response\": {\"status\": 200, \"headers\": {\"content-type\": [\"application/json\"]}, \"body\": {\"users\": []}}" +
    "}]," +
    "\"metadata\": {\"pactSpecification\": {\"version\": \"3.0.0\"}}" +
    "}");
// generatedExpectations holds the upserted expectations as a JSON array string
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

var pact = {
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
        "description": "get users",
        "request": {"method": "GET", "path": "/api/users"},
        "response": {"status": 200, "headers": {"content-type": ["application/json"]}, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
};
mockServerClient("localhost", 1080).pactImport(JSON.stringify(pact)).then(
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
import json
from mockserver.client import MockServerClient

pact = {
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
        "description": "get users",
        "request": {"method": "GET", "path": "/api/users"},
        "response": {"status": 200, "headers": {"content-type": ["application/json"]}, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
}
client = MockServerClient("localhost", 1080)
generated_expectations = client.pact_import(json.dumps(pact))
# generated_expectations holds the upserted expectations as a JSON array string
```

**Ruby**

```ruby
require 'mockserver-client'
require 'json'

pact = {
    "consumer" => { "name" => "frontend" },
    "provider" => { "name" => "users-service" },
    "interactions" => [{
        "description" => "get users",
        "request" => { "method" => "GET", "path" => "/api/users" },
        "response" => { "status" => 200, "headers" => { "content-type" => ["application/json"] }, "body" => { "users" => [] } }
    }],
    "metadata" => { "pactSpecification" => { "version" => "3.0.0" } }
}

client = MockServer::Client.new('localhost', 1080)
generated_expectations = client.pact_import(pact.to_json)
# generated_expectations holds the upserted expectations as a JSON array string
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
pactJSON := `{
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
      "description": "get users",
      "request": {"method": "GET", "path": "/api/users"},
      "response": {"status": 200, "headers": {"content-type": ["application/json"]}, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
}`
expectations, _ := client.PactImport(pactJSON)
// expectations holds the upserted expectations, one per interaction
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var pactJson = @"{
    ""consumer"": {""name"": ""frontend""},
    ""provider"": {""name"": ""users-service""},
    ""interactions"": [{
      ""description"": ""get users"",
      ""request"": {""method"": ""GET"", ""path"": ""/api/users""},
      ""response"": {""status"": 200, ""headers"": {""content-type"": [""application/json""]}, ""body"": {""users"": []}}
    }],
    ""metadata"": {""pactSpecification"": {""version"": ""3.0.0""}}
}";
var expectations = client.PactImport(pactJson);
// expectations holds the upserted expectations, one per interaction
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let pact_json = r#"{
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
      "description": "get users",
      "request": {"method": "GET", "path": "/api/users"},
      "response": {"status": 200, "headers": {"content-type": ["application/json"]}, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
}"#;
let expectations = client.pact_import(pact_json).unwrap();
// expectations holds the upserted expectations, one per interaction
```

**PHP**

```php
use MockServer\MockServerClient;

$pactJson = <<<'JSON'
{
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
      "description": "get users",
      "request": {"method": "GET", "path": "/api/users"},
      "response": {"status": 200, "headers": {"content-type": ["application/json"]}, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
}
JSON;

$client = new MockServerClient('localhost', 1080);
$generatedExpectations = $client->pactImport($pactJson);
// $generatedExpectations holds the upserted expectations as a JSON array string
```

**REST API**

```bash status=201
curl -v -X PUT "http://localhost:1080/mockserver/pact/import" \
  -H "Content-Type: application/json" \
  -d '{
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
      "description": "get users",
      "request": {"method": "GET", "path": "/api/users"},
      "response": {"status": 200, "headers": {"content-type": ["application/json"]}, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
  }'
```

The server answers `201 Created` with the created expectations as JSON:

```json
[ {
  "httpRequest" : {
    "method" : "GET",
    "path" : "/api/users"
  },
  "httpResponse" : {
    "statusCode" : 200,
    "headers" : {
      "content-type" : [ "application/json" ]
    },
    "body" : "{\"users\":[]}"
  },
  "id" : "get users",
  "priority" : 0,
  "timeToLive" : {
    "unlimited" : true
  },
  "times" : {
    "unlimited" : true
  }
} ]
```

<!-- /tabs -->

## Pact export endpoint

Send a `PUT` request to `/mockserver/pact` to export the active response expectations as a Pact v3 consumer contract.

| Query parameter | Required | Default | Description |
| --- | --- | --- | --- |
| `consumer` | No | `consumer` | The consumer name written into the contract's `consumer.name` field. |
| `provider` | No | `provider` | The provider name written into the contract's `provider.name` field. |

The server answers `200` with the Pact contract as pretty-printed JSON.

## What gets exported

Only expectations with an HTTP request matcher and a **response action** (`httpResponse`, or the first of
`httpResponses`) are exported. Expectations with a forward, callback, template or error action have no Pact equivalent
and are skipped, as are those matching by an OpenAPI operation.

- Expectations whose **method or path is a negated matcher** (match anything *except*) are skipped — there is no
  positive Pact equivalent.
- **Negated header or query-parameter values** are left out of the exported interaction; the other values are
  included.
- **JSON bodies** are embedded as structured JSON in the interaction rather than as escaped strings.
- The **interaction description** is the expectation id when one was set that is not a UUID, otherwise `METHOD path`
  (e.g. `GET /api/users`).
- An expectation gated on the `pact-provider-state` scenario is exported with that state as the interaction's
  `providerStates`.
- The contract uses **Pact specification version 3.0.0**. Each value is written as its example value; a value that is
  a regex (it contains a regex metacharacter such as `.`, `*`, `[` or `\`) also gets a `regex` rule in the
  interaction's `matchingRules`, and a JSON-schema value a `type` rule (`integer`, `number` or `boolean` when the
  schema says so).

For example, a path matcher `/api/users/[0-9]+` is exported with
`"matchingRules": {"request": {"path": {"matchers": [{"match": "regex", "regex": "/api/users/[0-9]+"}]}}}`. (MockServer's
page says no matching rules are written; its 9.2.0 release writes these, as this server does.)

## Example

Given an active expectation that mocks `GET /api/users` (the one imported above), export a Pact contract for the
`frontend` consumer and the `users-service` provider.

Each language client has a typed `pactExport(consumer, provider)` helper (`pact_export` / `PactExport`) that wraps
`PUT /mockserver/pact` and returns the Pact v3 contract. The REST API tab shows the same request.

### Export Pact v3 consumer contract

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient client = new MockServerClient("localhost", 1080);
String pactContract = client.pactExport("frontend", "users-service");
// pactContract holds the Pact v3 contract as JSON
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

mockServerClient("localhost", 1080).pactExport("frontend", "users-service").then(
    function (pactContract) {
        console.log(pactContract); // the Pact v3 contract as JSON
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
pact_contract = client.pact_export("frontend", "users-service")
# pact_contract holds the Pact v3 contract as JSON
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
pact_contract = client.pact_export(consumer: 'frontend', provider: 'users-service')
# pact_contract holds the Pact v3 contract as JSON
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
pactContract, _ := client.PactExport("frontend", "users-service")
// pactContract holds the Pact v3 contract as JSON
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var pactContract = client.PactExport("frontend", "users-service");
// pactContract holds the Pact v3 contract as JSON
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let pact_contract = client.pact_export("frontend", "users-service").unwrap();
// pact_contract holds the Pact v3 contract as JSON
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$pactContract = $client->pactExport('frontend', 'users-service');
// $pactContract holds the Pact v3 contract as JSON
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/pact?consumer=frontend&provider=users-service"
```

The server answers `200` with the contract as JSON:

```json
{
  "consumer" : {
    "name" : "frontend"
  },
  "provider" : {
    "name" : "users-service"
  },
  "interactions" : [ {
    "description" : "get users",
    "request" : {
      "method" : "GET",
      "path" : "/api/users"
    },
    "response" : {
      "status" : 200,
      "headers" : {
        "content-type" : [ "application/json" ]
      },
      "body" : {
        "users" : [ ]
      }
    }
  } ],
  "metadata" : {
    "pactSpecification" : {
      "version" : "3.0.0"
    }
  }
}
```

<!-- /tabs -->

## Consumer-driven contract testing workflow

A typical workflow using the server with Pact:

1. **Mock the provider** — create expectations for each API endpoint your consumer calls. Give them ids that read well
   as Pact interaction descriptions ([Creating expectations](creating-expectations.md)).
2. **Run consumer tests** — run your consumer's test suite against the server. Tests pass because the server returns
   the expected responses.
3. **Export the contract** — call `PUT /mockserver/pact?consumer=my-consumer&provider=my-provider` to get the Pact JSON.
4. **Publish to Pact Broker** — publish the exported JSON to your Pact Broker or PactFlow instance so the provider team
   can verify against it.

Recordings made through the server's proxy ([Record and replay](record-and-replay.md)) can be exported too: once real traffic recorded
through the proxy is turned into response expectations, they are active expectations like any other and are exported
directly.

## Verifying a Pact contract

Send a `PUT` request to `/mockserver/pact/verify` with a Pact v3 contract as the request body. The server verifies
that its active expectations satisfy every interaction in the contract.

For each interaction, the server:

1. Builds an HTTP request from the interaction's `request` fields (method, path, query, headers, body).
2. Finds the first active expectation whose request matcher matches this request.
3. Compares the matched expectation's response with the interaction's expected `response`:
   - **Status code** must be equal.
   - **Headers** use subset matching — each header in the Pact response must be present in the expectation's
     response, but extra headers are allowed.
   - **Body** — if both bodies parse as JSON, they are compared structurally; otherwise as strings.

### Response codes

| HTTP status | Meaning |
| --- | --- |
| `202 Accepted` | All interactions verified. The response body is a JSON summary with `"verified": true`. |
| `406 Not Acceptable` | One or more interactions failed verification. The response body is a JSON summary with `"verified": false` and per-interaction failure reasons. |
| `400 Bad Request` | The request body is empty, not valid JSON, or holds no interactions. |

A contract with no interactions is refused:

```bash status=400
curl -v -X PUT "http://localhost:1080/mockserver/pact/verify" -d '{"interactions": []}'
```

with `{"error":"Pact contract must contain at least one interaction"}`.

### Result format

The JSON response body holds an overall `verified` flag and a per-interaction breakdown. With the expectation imported
above, and a forward for `GET /api/orders`:

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "id" : "orders-forward",
  "httpRequest" : { "method" : "GET", "path" : "/api/orders" },
  "httpForward" : { "host" : "localhost", "port" : 9 }
}'
-->

```bash status=406
curl -v -X PUT "http://localhost:1080/mockserver/pact/verify" -d '{
  "interactions": [
    { "description": "get users", "request": {"method": "GET", "path": "/api/users"},
      "response": {"status": 200, "body": {"users": []}} },
    { "description": "create user", "request": {"method": "POST", "path": "/api/users"},
      "response": {"status": 201} },
    { "description": "get orders", "request": {"method": "GET", "path": "/api/orders"},
      "response": {"status": 200} }
  ]
}'
```

```json
{
  "verified" : false,
  "interactions" : [ {
    "description" : "get users",
    "verified" : true
  }, {
    "description" : "create user",
    "verified" : false,
    "reason" : "no matching expectation found"
  }, {
    "description" : "get orders",
    "verified" : false,
    "reason" : "unverifiable (non-static action) — only response expectations can be verified against a Pact contract"
  } ]
}
```

A matched expectation whose response differs gives the difference as its reason, for example
`status code mismatch: expected 201 but was 200` or `body mismatch: JSON bodies are not equal`.

<!-- example-setup
curl -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{ "id" : "orders-forward" }'
-->

### Limitations

- Only expectations with a **static response action** (a single response or a response sequence) can be verified.
  Expectations with a forward, callback or template action fail verification with the reason
  *"unverifiable (non-static action)"*.
- For response sequences, verification compares with the **first response** of the sequence.

Each language client has a typed `pactVerify` helper (`pact_verify` / `PactVerify`) that wraps
`PUT /mockserver/pact/verify`. The server answers `202 Accepted` when every interaction verifies and
`406 Not Acceptable` otherwise — a failure is a normal outcome and does not raise. The return type reflects how each
language exposes that verdict: Java, Python and Ruby return the verification **report** string (read its `verified`
flag); Node returns the parsed report object; Go returns `(passed bool, report string, err error)`; Rust returns a
`PactVerification` with `passed` and `report` fields; and .NET and PHP return a `bool`. The REST API tab shows the same
request.

### Verify a Pact v3 contract

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient client = new MockServerClient("localhost", 1080);
String verificationReport = client.pactVerify("{" +
    "\"consumer\": {\"name\": \"frontend\"}," +
    "\"provider\": {\"name\": \"users-service\"}," +
    "\"interactions\": [{" +
    "  \"description\": \"get users\"," +
    "  \"request\": {\"method\": \"GET\", \"path\": \"/api/users\"}," +
    "  \"response\": {\"status\": 200, \"body\": {\"users\": []}}" +
    "}]," +
    "\"metadata\": {\"pactSpecification\": {\"version\": \"3.0.0\"}}" +
    "}");
// verificationReport holds the per-interaction verification result as JSON
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

var pact = {
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
        "description": "get users",
        "request": {"method": "GET", "path": "/api/users"},
        "response": {"status": 200, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
};
mockServerClient("localhost", 1080).pactVerify(JSON.stringify(pact)).then(
    function (report) {
        console.log("verified: " + report.verified); // report carries the per-interaction breakdown
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
import json
from mockserver.client import MockServerClient

pact = {
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
        "description": "get users",
        "request": {"method": "GET", "path": "/api/users"},
        "response": {"status": 200, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
}
client = MockServerClient("localhost", 1080)
report = client.pact_verify(json.dumps(pact))   # the verification report JSON string
verified = json.loads(report)["verified"]
```

**Ruby**

```ruby
require 'mockserver-client'
require 'json'

pact = {
    "consumer" => { "name" => "frontend" },
    "provider" => { "name" => "users-service" },
    "interactions" => [{
        "description" => "get users",
        "request" => { "method" => "GET", "path" => "/api/users" },
        "response" => { "status" => 200, "body" => { "users" => [] } }
    }],
    "metadata" => { "pactSpecification" => { "version" => "3.0.0" } }
}

client = MockServer::Client.new('localhost', 1080)
report = client.pact_verify(pact.to_json)        # the verification report JSON string
verified = JSON.parse(report)['verified']
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
pactJSON := `{
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
      "description": "get users",
      "request": {"method": "GET", "path": "/api/users"},
      "response": {"status": 200, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
}`
passed, report, err := client.PactVerify(pactJSON)
// passed == true when every interaction verified (202); report holds the report JSON
_ = report
_ = err
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var json = @"{
    ""consumer"": {""name"": ""frontend""},
    ""provider"": {""name"": ""users-service""},
    ""interactions"": [{
      ""description"": ""get users"",
      ""request"": {""method"": ""GET"", ""path"": ""/api/users""},
      ""response"": {""status"": 200, ""body"": {""users"": []}}
    }],
    ""metadata"": {""pactSpecification"": {""version"": ""3.0.0""}}
}";
bool verified = client.PactVerify(json);
// verified == true when every interaction verified (202), false otherwise (406)
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let pact_json = r#"{
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
      "description": "get users",
      "request": {"method": "GET", "path": "/api/users"},
      "response": {"status": 200, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
}"#;
let verification = client.pact_verify(pact_json).unwrap();
// verification.passed == true on 202, false on 406; verification.report holds the report JSON
```

**PHP**

```php
use MockServer\MockServerClient;

$pactJson = <<<'JSON'
{
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
      "description": "get users",
      "request": {"method": "GET", "path": "/api/users"},
      "response": {"status": 200, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
}
JSON;

$client = new MockServerClient('localhost', 1080);
$verified = $client->pactVerify($pactJson);
// $verified === true when every interaction verified (202), false otherwise (406)
```

**REST API**

```bash status=202
curl -v -X PUT "http://localhost:1080/mockserver/pact/verify" \
  -H "Content-Type: application/json" \
  -d '{
    "consumer": {"name": "frontend"},
    "provider": {"name": "users-service"},
    "interactions": [{
      "description": "get users",
      "request": {"method": "GET", "path": "/api/users"},
      "response": {"status": 200, "body": {"users": []}}
    }],
    "metadata": {"pactSpecification": {"version": "3.0.0"}}
  }'
```

If all interactions verify, the server answers `202`:

```json
{
  "verified" : true,
  "interactions" : [ {
    "description" : "get users",
    "verified" : true
  } ]
}
```

<!-- /tabs -->

## Full consumer-driven contract loop

With import, export and verify, the server supports the complete consumer-driven contract testing loop:

1. **Consumer side** — create expectations and run consumer tests against them.
2. **Export** — call `PUT /mockserver/pact` to export the contract.
3. **Provider side** — import the contract into a separate server with `PUT /mockserver/pact/import` to stub the
   provider, or call `PUT /mockserver/pact/verify` to verify that existing provider expectations satisfy the contract.
4. **Publish** — optionally publish the contract to a Pact Broker for cross-team visibility.

---

*Derived from MockServer's documentation, [Pact Contract Import, Export & Verification](https://www.mock-server.com/mock_server/pact_export.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
